import crypto from 'node:crypto';
import { Pool, neonConfig } from '@neondatabase/serverless';
import { eq } from 'drizzle-orm';
import ws from 'ws';
import { type AppDatabase, getDb, isNeonConfigured } from '../config/database.js';
import { adminAuditLogs, appSettings, runtimePlatformConfigs } from '../database/schema/index.js';
import { setRuntimeJwtAccessSecret } from '../auth/authService.js';

export type SecretConfigKey =
  | 'DATABASE_URL'
  | 'DATABASE_URL_UNPOOLED'
  | 'JWT_ACCESS_SECRET'
  | 'JWT_REFRESH_SECRET'
  | 'PASSWORD_RESET_SECRET'
  | 'WG_AGENT_SHARED_SECRET'
  | 'SMTP_PASSWORD'
  | 'RESEND_API_KEY';

export type RotatableSecretKey =
  | 'JWT_ACCESS_SECRET'
  | 'JWT_REFRESH_SECRET'
  | 'PASSWORD_RESET_SECRET'
  | 'WG_AGENT_SHARED_SECRET';

export interface SecretStatusMetadata {
  configuredInEnv: boolean;
  configuredInDb: boolean;
  effectiveSource: 'db' | 'env' | 'unset';
  maskedPreview: string;
}

export interface RuntimePlatformConfigView {
  appUrl: string;
  apiDomain: string;
  secondaryAppUrl: string;
  secondaryApiDomain: string;
  supportedDomains: string[];
  androidPackageName: string;
  androidSha256CertFingerprint: string;
  assetLinksPreviewUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpFrom: string;
  updatedAt: string | null;
  secrets: Record<SecretConfigKey, SecretStatusMetadata>;
}

export interface EffectiveRuntimeSnapshot {
  appUrl: string;
  apiDomain: string;
  secondaryAppUrl: string;
  secondaryApiDomain: string;
  supportedOrigins: string[];
  androidPackageName: string;
  androidSha256CertFingerprint: string;
  wgAgentSharedSecret: string;
  jwtAccessSecret: string;
}

export const DEFAULT_PRIMARY_APP_URL = 'https://quickconnectcm.online';
export const DEFAULT_PRIMARY_API_DOMAIN = 'https://quickconnectcm.online/api';
export const DEFAULT_SECONDARY_APP_URL = 'https://quick-connect-cm-bmqv.vercel.app';
export const DEFAULT_SECONDARY_API_DOMAIN = 'https://quick-connect-cm-bmqv.vercel.app/api';

const ANDROID_PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const SHA256_FINGERPRINT_RE = /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/;

const CACHE_TTL_MS = 30_000;
let cachedSnapshot: { value: EffectiveRuntimeSnapshot; expiresAt: number } | null = null;

export function invalidateRuntimeConfigCache(): void {
  cachedSnapshot = null;
}

function getSealingKey(): Buffer {
  const seed =
    process.env.RUNTIME_CONFIG_MASTER_KEY?.trim() ||
    process.env.JWT_ACCESS_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    'quickconnect-cm-dev-sealing-key-fallback';
  return crypto.createHash('sha256').update(`qc-seal-v1:${seed}`).digest();
}

export function sealRuntimeSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  const key = getSealingKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function unsealRuntimeSecret(payload: string | null | undefined): string | null {
  if (!payload || !payload.startsWith('v1:')) return null;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSealingKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return plain || null;
  } catch {
    return null;
  }
}

export function maskSecretValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 2)}•••• (${trimmed.length} chars)`;
  }
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)} (${trimmed.length} chars)`;
}

export function maskPostgresUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const dbName = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/neondb';
    const sslMode = parsed.searchParams.get('sslmode');
    return `${parsed.protocol}//••••:••••@${parsed.host}${dbName}${sslMode ? `?sslmode=${sslMode}` : ''}`;
  } catch {
    return 'postgresql://••••:••••@masked-host/neondb';
  }
}

export function generateRandomHexSecret64(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function validateHttpsBaseUrl(raw: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`${fieldName} must be a valid URL.`);
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error(`${fieldName} must use https://.`);
  }
  return parsed.origin;
}

export function validateApiDomainUrl(raw: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`${fieldName} must be a valid URL.`);
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error(`${fieldName} must use https://.`);
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath || '/api'}`;
}

export function validatePostgresUrl(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('postgres://') && !trimmed.startsWith('postgresql://')) {
    throw new Error(`${fieldName} must begin with postgres:// or postgresql://`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${fieldName} is not a valid PostgreSQL connection string.`);
  }
  if (!parsed.hostname) {
    throw new Error(`${fieldName} is missing a database hostname.`);
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const sslMode = parsed.searchParams.get('sslmode');
  if (!isLocal && sslMode === 'disable') {
    throw new Error(`${fieldName} cannot disable TLS for remote Neon connections.`);
  }
  return trimmed;
}

export function parseAndroidFingerprints(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const list = trimmed
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  for (const fp of list) {
    if (!SHA256_FINGERPRINT_RE.test(fp)) {
      throw new Error(
        `Invalid ANDROID_SHA256_CERT_FINGERPRINT "${fp}". Expected 32 colon-separated hex bytes (e.g. AA:BB:CC:...).`,
      );
    }
  }
  return list;
}

function isEphemeralPreviewUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host.endsWith('.run.app') && host.startsWith('ais-');
  } catch {
    return false;
  }
}

function getEnvBaselineSnapshot(): EffectiveRuntimeSnapshot {
  const rawEnvAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  const appUrl =
    rawEnvAppUrl && !isEphemeralPreviewUrl(rawEnvAppUrl)
      ? rawEnvAppUrl
      : DEFAULT_PRIMARY_APP_URL;
  const rawEnvApiDomain = process.env.API_DOMAIN?.trim().replace(/\/+$/, '');
  const apiDomain =
    rawEnvApiDomain && !isEphemeralPreviewUrl(rawEnvApiDomain)
      ? rawEnvApiDomain
      : DEFAULT_PRIMARY_API_DOMAIN;
  const secondaryAppUrl = DEFAULT_SECONDARY_APP_URL;
  const secondaryApiDomain = DEFAULT_SECONDARY_API_DOMAIN;
  const envOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const origins = new Set<string>([
    DEFAULT_PRIMARY_APP_URL,
    'https://www.quickconnectcm.online',
    DEFAULT_SECONDARY_APP_URL,
    ...envOrigins,
  ]);
  for (const candidate of [appUrl, rawEnvAppUrl]) {
    try {
      if (candidate) origins.add(new URL(candidate).origin);
    } catch {
      // Ignore malformed env APP_URL in baseline fallback
    }
  }

  return {
    appUrl,
    apiDomain,
    secondaryAppUrl,
    secondaryApiDomain,
    supportedOrigins: Array.from(origins),
    androidPackageName: process.env.ANDROID_PACKAGE_NAME?.trim() || 'com.quickconnect.cm',
    androidSha256CertFingerprint: process.env.ANDROID_SHA256_CERT_FINGERPRINT?.trim() || '',
    wgAgentSharedSecret: process.env.WG_AGENT_SHARED_SECRET?.trim() || '',
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || '',
  };
}

export async function getEffectiveRuntimeSnapshotSafe(): Promise<EffectiveRuntimeSnapshot> {
  if (cachedSnapshot && cachedSnapshot.expiresAt > Date.now()) {
    return cachedSnapshot.value;
  }

  const baseline = getEnvBaselineSnapshot();
  if (!isNeonConfigured()) {
    cachedSnapshot = { value: baseline, expiresAt: Date.now() + CACHE_TTL_MS };
    return baseline;
  }

  try {
    const db = getDb();
    const [row] = await db
      .select()
      .from(runtimePlatformConfigs)
      .where(eq(runtimePlatformConfigs.id, 'default'))
      .limit(1);

    if (!row) {
      cachedSnapshot = { value: baseline, expiresAt: Date.now() + CACHE_TTL_MS };
      return baseline;
    }

    const dbJwtAccess = unsealRuntimeSecret(row.jwtAccessSecretEncrypted);
    if (dbJwtAccess) {
      setRuntimeJwtAccessSecret(dbJwtAccess);
    }

    const dbWgSecret = unsealRuntimeSecret(row.wgAgentSharedSecretEncrypted);
    const origins = new Set<string>(baseline.supportedOrigins);
    for (const candidate of [row.appUrl, row.secondaryAppUrl]) {
      try {
        if (candidate?.trim()) origins.add(new URL(candidate.trim()).origin);
      } catch {
        // Ignore invalid URL
      }
    }

    const resolved: EffectiveRuntimeSnapshot = {
      appUrl: row.appUrl?.trim().replace(/\/+$/, '') || baseline.appUrl,
      apiDomain: row.apiDomain?.trim().replace(/\/+$/, '') || baseline.apiDomain,
      secondaryAppUrl:
        row.secondaryAppUrl?.trim().replace(/\/+$/, '') || baseline.secondaryAppUrl,
      secondaryApiDomain:
        row.secondaryApiDomain?.trim().replace(/\/+$/, '') || baseline.secondaryApiDomain,
      supportedOrigins: Array.from(origins),
      androidPackageName: row.androidPackageName?.trim() || baseline.androidPackageName,
      androidSha256CertFingerprint:
        row.androidSha256CertFingerprint?.trim() || baseline.androidSha256CertFingerprint,
      wgAgentSharedSecret: dbWgSecret || baseline.wgAgentSharedSecret,
      jwtAccessSecret: dbJwtAccess || baseline.jwtAccessSecret,
    };

    cachedSnapshot = { value: resolved, expiresAt: Date.now() + CACHE_TTL_MS };
    return resolved;
  } catch {
    // Graceful cold-start fallback when migrations haven't been applied yet
    cachedSnapshot = { value: baseline, expiresAt: Date.now() + 5_000 };
    return baseline;
  }
}

export async function getAdminRuntimeConfigView(
  db: AppDatabase,
): Promise<RuntimePlatformConfigView> {
  const baseline = getEnvBaselineSnapshot();
  const [row] = await db
    .select()
    .from(runtimePlatformConfigs)
    .where(eq(runtimePlatformConfigs.id, 'default'))
    .limit(1);

  const buildSecretMeta = (
    envVal: string | undefined,
    encryptedDbVal: string | undefined,
    isUrl: boolean,
  ): SecretStatusMetadata => {
    const cleanEnv = envVal?.trim() || '';
    const unsealedDb = unsealRuntimeSecret(encryptedDbVal) || '';
    const configuredInEnv = Boolean(cleanEnv);
    const configuredInDb = Boolean(unsealedDb);
    const effectiveVal = unsealedDb || cleanEnv;
    const effectiveSource: 'db' | 'env' | 'unset' = configuredInDb
      ? 'db'
      : configuredInEnv
      ? 'env'
      : 'unset';

    return {
      configuredInEnv,
      configuredInDb,
      effectiveSource,
      maskedPreview: effectiveVal
        ? isUrl
          ? maskPostgresUrl(effectiveVal)
          : maskSecretValue(effectiveVal)
        : 'Not configured',
    };
  };

  const appUrl = row?.appUrl?.trim() || baseline.appUrl;
  const apiDomain = row?.apiDomain?.trim() || baseline.apiDomain;
  const secondaryAppUrl = row?.secondaryAppUrl?.trim() || baseline.secondaryAppUrl;
  const secondaryApiDomain = row?.secondaryApiDomain?.trim() || baseline.secondaryApiDomain;

  return {
    appUrl,
    apiDomain,
    secondaryAppUrl,
    secondaryApiDomain,
    supportedDomains: Array.from(new Set([appUrl, secondaryAppUrl])),
    androidPackageName: row?.androidPackageName?.trim() || baseline.androidPackageName,
    androidSha256CertFingerprint:
      row?.androidSha256CertFingerprint?.trim() || baseline.androidSha256CertFingerprint,
    assetLinksPreviewUrl: `${appUrl.replace(/\/+$/, '')}/.well-known/assetlinks.json`,
    smtpHost: row?.smtpHost?.trim() || process.env.SMTP_HOST?.trim() || '',
    smtpPort: row?.smtpPort ?? (Number(process.env.SMTP_PORT || 587) || 587),
    smtpUser: row?.smtpUser?.trim() || process.env.SMTP_USER?.trim() || '',
    smtpFrom:
      row?.smtpFrom?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      'QuickConnect CM <no-reply@quickconnectcm.online>',
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    secrets: {
      DATABASE_URL: buildSecretMeta(process.env.DATABASE_URL, row?.databaseUrlEncrypted, true),
      DATABASE_URL_UNPOOLED: buildSecretMeta(
        process.env.DATABASE_URL_UNPOOLED,
        row?.databaseUrlUnpooledEncrypted,
        true,
      ),
      JWT_ACCESS_SECRET: buildSecretMeta(
        process.env.JWT_ACCESS_SECRET,
        row?.jwtAccessSecretEncrypted,
        false,
      ),
      JWT_REFRESH_SECRET: buildSecretMeta(
        process.env.JWT_REFRESH_SECRET,
        row?.jwtRefreshSecretEncrypted,
        false,
      ),
      PASSWORD_RESET_SECRET: buildSecretMeta(
        process.env.PASSWORD_RESET_SECRET,
        row?.passwordResetSecretEncrypted,
        false,
      ),
      WG_AGENT_SHARED_SECRET: buildSecretMeta(
        process.env.WG_AGENT_SHARED_SECRET,
        row?.wgAgentSharedSecretEncrypted,
        false,
      ),
      SMTP_PASSWORD: buildSecretMeta(
        process.env.SMTP_PASSWORD,
        row?.smtpPasswordEncrypted,
        false,
      ),
      RESEND_API_KEY: buildSecretMeta(
        process.env.RESEND_API_KEY,
        row?.resendApiKeyEncrypted,
        false,
      ),
    },
  };
}

export async function getEffectiveEmailConfigSafe(): Promise<{
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  smtpFrom: string;
  resendApiKey: string;
}> {
  const envFallback = {
    smtpHost: process.env.SMTP_HOST?.trim() || '',
    smtpPort: Number(process.env.SMTP_PORT || 587) || 587,
    smtpUser: process.env.SMTP_USER?.trim() || '',
    smtpPassword: process.env.SMTP_PASSWORD?.trim() || '',
    smtpFrom:
      process.env.SMTP_FROM?.trim() || 'QuickConnect CM <no-reply@quickconnectcm.online>',
    resendApiKey: process.env.RESEND_API_KEY?.trim() || '',
  };
  if (!isNeonConfigured()) return envFallback;
  try {
    const db = getDb();
    const [row] = await db
      .select()
      .from(runtimePlatformConfigs)
      .where(eq(runtimePlatformConfigs.id, 'default'))
      .limit(1);
    if (!row) return envFallback;
    return {
      smtpHost: row.smtpHost?.trim() || envFallback.smtpHost,
      smtpPort: row.smtpPort || envFallback.smtpPort,
      smtpUser: row.smtpUser?.trim() || envFallback.smtpUser,
      smtpPassword: unsealRuntimeSecret(row.smtpPasswordEncrypted) || envFallback.smtpPassword,
      smtpFrom: row.smtpFrom?.trim() || envFallback.smtpFrom,
      resendApiKey: unsealRuntimeSecret(row.resendApiKeyEncrypted) || envFallback.resendApiKey,
    };
  } catch {
    return envFallback;
  }
}

export async function updateRuntimePlatformConfig(
  db: AppDatabase,
  actor: { userId: string; email: string },
  input: {
    appUrl?: string;
    apiDomain?: string;
    secondaryAppUrl?: string;
    secondaryApiDomain?: string;
    androidPackageName?: string;
    androidSha256CertFingerprint?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpFrom?: string;
    smtpPassword?: string;
    resendApiKey?: string;
    databaseUrl?: string;
    databaseUrlUnpooled?: string;
    jwtAccessSecret?: string;
    jwtRefreshSecret?: string;
    passwordResetSecret?: string;
    wgAgentSharedSecret?: string;
    clearSecretKeys?: SecretConfigKey[];
  },
): Promise<RuntimePlatformConfigView> {
  const [existing] = await db
    .select()
    .from(runtimePlatformConfigs)
    .where(eq(runtimePlatformConfigs.id, 'default'))
    .limit(1);

  const appUrl = input.appUrl !== undefined
    ? validateHttpsBaseUrl(input.appUrl, 'APP_URL')
    : existing?.appUrl || DEFAULT_PRIMARY_APP_URL;

  const apiDomain = input.apiDomain !== undefined
    ? validateApiDomainUrl(input.apiDomain, 'API_DOMAIN')
    : existing?.apiDomain || DEFAULT_PRIMARY_API_DOMAIN;

  const secondaryAppUrl = input.secondaryAppUrl !== undefined
    ? validateHttpsBaseUrl(input.secondaryAppUrl, 'Secondary APP_URL')
    : existing?.secondaryAppUrl || DEFAULT_SECONDARY_APP_URL;

  const secondaryApiDomain = input.secondaryApiDomain !== undefined
    ? validateApiDomainUrl(input.secondaryApiDomain, 'Secondary API_DOMAIN')
    : existing?.secondaryApiDomain || DEFAULT_SECONDARY_API_DOMAIN;

  let androidPackageName = existing?.androidPackageName || 'com.quickconnect.cm';
  if (input.androidPackageName !== undefined) {
    const pkg = input.androidPackageName.trim();
    if (!ANDROID_PACKAGE_RE.test(pkg)) {
      throw new Error('ANDROID_PACKAGE_NAME must be a valid Java/Android package (e.g. com.quickconnect.cm).');
    }
    androidPackageName = pkg;
  }

  let androidSha256CertFingerprint = existing?.androidSha256CertFingerprint || '';
  if (input.androidSha256CertFingerprint !== undefined) {
    const fps = parseAndroidFingerprints(input.androidSha256CertFingerprint);
    androidSha256CertFingerprint = fps.join(',');
  }

  const clearSet = new Set<SecretConfigKey>(input.clearSecretKeys ?? []);
  const changedFields: string[] = [];

  if (input.appUrl !== undefined) changedFields.push('APP_URL');
  if (input.apiDomain !== undefined) changedFields.push('API_DOMAIN');
  if (input.secondaryAppUrl !== undefined) changedFields.push('SECONDARY_APP_URL');
  if (input.secondaryApiDomain !== undefined) changedFields.push('SECONDARY_API_DOMAIN');
  if (input.androidPackageName !== undefined) changedFields.push('ANDROID_PACKAGE_NAME');
  if (input.androidSha256CertFingerprint !== undefined) {
    changedFields.push('ANDROID_SHA256_CERT_FINGERPRINT');
  }

  const resolveEncryptedField = (
    key: SecretConfigKey,
    submitted: string | undefined,
    existingSealed: string | undefined,
    validator: (val: string) => string,
  ): string => {
    if (clearSet.has(key)) {
      changedFields.push(`${key}:cleared`);
      return '';
    }
    const clean = submitted?.trim() ?? '';
    if (!clean) {
      return existingSealed || '';
    }
    const validated = validator(clean);
    changedFields.push(`${key}:updated`);
    return sealRuntimeSecret(validated);
  };

  const validateStrongSecret = (label: string) => (val: string) => {
    if (val.length < 32) {
      throw new Error(`${label} must be at least 32 characters long (64-char hex recommended).`);
    }
    return val;
  };

  const databaseUrlEncrypted = resolveEncryptedField(
    'DATABASE_URL',
    input.databaseUrl,
    existing?.databaseUrlEncrypted,
    (v) => validatePostgresUrl(v, 'DATABASE_URL'),
  );
  const databaseUrlUnpooledEncrypted = resolveEncryptedField(
    'DATABASE_URL_UNPOOLED',
    input.databaseUrlUnpooled,
    existing?.databaseUrlUnpooledEncrypted,
    (v) => validatePostgresUrl(v, 'DATABASE_URL_UNPOOLED'),
  );
  const jwtAccessSecretEncrypted = resolveEncryptedField(
    'JWT_ACCESS_SECRET',
    input.jwtAccessSecret,
    existing?.jwtAccessSecretEncrypted,
    validateStrongSecret('JWT_ACCESS_SECRET'),
  );
  const jwtRefreshSecretEncrypted = resolveEncryptedField(
    'JWT_REFRESH_SECRET',
    input.jwtRefreshSecret,
    existing?.jwtRefreshSecretEncrypted,
    validateStrongSecret('JWT_REFRESH_SECRET'),
  );
  const passwordResetSecretEncrypted = resolveEncryptedField(
    'PASSWORD_RESET_SECRET',
    input.passwordResetSecret,
    existing?.passwordResetSecretEncrypted,
    validateStrongSecret('PASSWORD_RESET_SECRET'),
  );
  const wgAgentSharedSecretEncrypted = resolveEncryptedField(
    'WG_AGENT_SHARED_SECRET',
    input.wgAgentSharedSecret,
    existing?.wgAgentSharedSecretEncrypted,
    validateStrongSecret('WG_AGENT_SHARED_SECRET'),
  );
  const smtpPasswordEncrypted = resolveEncryptedField(
    'SMTP_PASSWORD',
    input.smtpPassword,
    existing?.smtpPasswordEncrypted,
    (v) => v,
  );
  const resendApiKeyEncrypted = resolveEncryptedField(
    'RESEND_API_KEY',
    input.resendApiKey,
    existing?.resendApiKeyEncrypted,
    (v) => v,
  );

  const smtpHost =
    input.smtpHost !== undefined ? input.smtpHost.trim() : existing?.smtpHost || '';
  const smtpPort =
    input.smtpPort !== undefined ? Math.min(65535, Math.max(1, input.smtpPort)) : existing?.smtpPort || 587;
  const smtpUser =
    input.smtpUser !== undefined ? input.smtpUser.trim() : existing?.smtpUser || '';
  const smtpFrom =
    input.smtpFrom !== undefined
      ? input.smtpFrom.trim() || 'QuickConnect CM <no-reply@quickconnectcm.online>'
      : existing?.smtpFrom || 'QuickConnect CM <no-reply@quickconnectcm.online>';

  if (input.smtpHost !== undefined) changedFields.push('SMTP_HOST');
  if (input.smtpUser !== undefined) changedFields.push('SMTP_USER');

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(runtimePlatformConfigs)
      .values({
        id: 'default',
        appUrl,
        apiDomain,
        secondaryAppUrl,
        secondaryApiDomain,
        androidPackageName,
        androidSha256CertFingerprint,
        databaseUrlEncrypted,
        databaseUrlUnpooledEncrypted,
        jwtAccessSecretEncrypted,
        jwtRefreshSecretEncrypted,
        passwordResetSecretEncrypted,
        wgAgentSharedSecretEncrypted,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpFrom,
        smtpPasswordEncrypted,
        resendApiKeyEncrypted,
        updatedByUserId: actor.userId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: runtimePlatformConfigs.id,
        set: {
          appUrl,
          apiDomain,
          secondaryAppUrl,
          secondaryApiDomain,
          androidPackageName,
          androidSha256CertFingerprint,
          databaseUrlEncrypted,
          databaseUrlUnpooledEncrypted,
          jwtAccessSecretEncrypted,
          jwtRefreshSecretEncrypted,
          passwordResetSecretEncrypted,
          wgAgentSharedSecretEncrypted,
          smtpHost,
          smtpPort,
          smtpUser,
          smtpFrom,
          smtpPasswordEncrypted,
          resendApiKeyEncrypted,
          updatedByUserId: actor.userId,
          updatedAt: now,
        },
      });

    // Keep app_settings.api_domain aligned with configured primary API_DOMAIN
    await tx
      .insert(appSettings)
      .values({ id: 'default', apiDomain, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: { apiDomain, updatedAt: now },
      });

    // Audit log stores ONLY key names modified — never plaintext secrets
    await tx.insert(adminAuditLogs).values({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'RUNTIME_PLATFORM_CONFIG_UPDATED',
      targetType: 'runtime_platform_configs',
      targetId: 'default',
      detail: {
        appUrl,
        apiDomain,
        secondaryAppUrl,
        secondaryApiDomain,
        androidPackageName,
        changedFields,
      },
    });
  });

  if (clearSet.has('JWT_ACCESS_SECRET')) {
    setRuntimeJwtAccessSecret(null);
  } else if (input.jwtAccessSecret?.trim()) {
    setRuntimeJwtAccessSecret(input.jwtAccessSecret.trim());
  }

  invalidateRuntimeConfigCache();
  return getAdminRuntimeConfigView(db);
}

export async function rotateRuntimeSecret(
  db: AppDatabase,
  actor: { userId: string; email: string },
  key: RotatableSecretKey,
): Promise<{ key: RotatableSecretKey; generatedSecret: string; config: RuntimePlatformConfigView }> {
  const generatedSecret = generateRandomHexSecret64();
  const sealed = sealRuntimeSecret(generatedSecret);
  const now = new Date();

  const patch: Partial<typeof runtimePlatformConfigs.$inferInsert> = {
    updatedByUserId: actor.userId,
    updatedAt: now,
  };
  if (key === 'JWT_ACCESS_SECRET') patch.jwtAccessSecretEncrypted = sealed;
  if (key === 'JWT_REFRESH_SECRET') patch.jwtRefreshSecretEncrypted = sealed;
  if (key === 'PASSWORD_RESET_SECRET') patch.passwordResetSecretEncrypted = sealed;
  if (key === 'WG_AGENT_SHARED_SECRET') patch.wgAgentSharedSecretEncrypted = sealed;

  await db.transaction(async (tx) => {
    await tx
      .insert(runtimePlatformConfigs)
      .values({ id: 'default', ...patch })
      .onConflictDoUpdate({
        target: runtimePlatformConfigs.id,
        set: patch,
      });

    await tx.insert(adminAuditLogs).values({
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'RUNTIME_SECRET_ROTATED',
      targetType: 'runtime_platform_configs',
      targetId: key,
      detail: { rotatedKey: key, entropyBits: 256, length: 64 },
    });
  });

  if (key === 'JWT_ACCESS_SECRET') {
    setRuntimeJwtAccessSecret(generatedSecret);
  }

  invalidateRuntimeConfigCache();
  const config = await getAdminRuntimeConfigView(db);
  return { key, generatedSecret, config };
}

export async function testNeonConnectionUrl(rawConnectionString: string): Promise<{
  ok: boolean;
  latencyMs: number;
  host: string;
  database: string;
  error?: string;
}> {
  const validated = validatePostgresUrl(rawConnectionString, 'Connection URL');
  const parsed = new URL(validated);
  const host = parsed.host;
  const database = parsed.pathname.replace(/^\//, '') || 'neondb';

  neonConfig.webSocketConstructor =
    typeof WebSocket !== 'undefined' ? WebSocket : (ws as unknown as typeof WebSocket);
  const tempPool = new Pool({
    connectionString: validated,
    max: 1,
    connectionTimeoutMillis: 8000,
  });

  const started = performance.now();
  try {
    await tempPool.query('SELECT 1 AS ok');
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - started),
      host,
      database,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: -1,
      host,
      database,
      error: err instanceof Error ? err.message : 'Neon connection test failed',
    };
  } finally {
    await tempPool.end().catch(() => undefined);
  }
}

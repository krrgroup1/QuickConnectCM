import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Globe,
  KeyRound,
  Mail,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import {
  fetchRuntimeConfig,
  rotateRuntimeSecretApi,
  saveRuntimeConfig,
  testRuntimeDatabaseUrl,
  testRuntimeEmailDelivery,
} from '../lib/apiClient';
import type {
  NeonDbConnectionTestResult,
  RotatableSecretKey,
  RuntimePlatformConfigView,
  SecretConfigKey,
  TestEmailResult,
} from '../types/vpn';

const ROTATABLE_SECRET_LABELS: Array<{
  key: RotatableSecretKey;
  label: string;
  helper: string;
}> = [
  {
    key: 'JWT_ACCESS_SECRET',
    label: 'JWT_ACCESS_SECRET',
    helper: 'Signs 15-minute subscriber & admin access tokens (supports zero-downtime dual-key verification).',
  },
  {
    key: 'JWT_REFRESH_SECRET',
    label: 'JWT_REFRESH_SECRET',
    helper: 'Supports 30-day session refresh rotation tokens.',
  },
  {
    key: 'PASSWORD_RESET_SECRET',
    label: 'PASSWORD_RESET_SECRET',
    helper: 'Protects password reset & email verification cryptographic nonces.',
  },
  {
    key: 'WG_AGENT_SHARED_SECRET',
    label: 'WG_AGENT_SHARED_SECRET',
    helper: 'Authenticates Vercel/Netlify control plane calls to VPS WireGuard agent (/wg/peers, /wg/status).',
  },
];

export const RuntimePlatformConfigSection: React.FC = () => {
  const [config, setConfig] = useState<RuntimePlatformConfigView | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [appUrl, setAppUrl] = useState('https://quickconnectcm.online');
  const [apiDomain, setApiDomain] = useState('https://quickconnectcm.online/api');
  const [secondaryAppUrl, setSecondaryAppUrl] = useState('https://quick-connect-cm-bmqv.vercel.app');
  const [secondaryApiDomain, setSecondaryApiDomain] = useState(
    'https://quick-connect-cm-bmqv.vercel.app/api',
  );
  const [androidPackageName, setAndroidPackageName] = useState('com.quickconnect.cm');
  const [androidSha256CertFingerprint, setAndroidSha256CertFingerprint] = useState('');

  // Transactional email (SMTP / Resend) configuration
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('QuickConnect CM <noreply@quickconnectcm.online>');
  const [smtpPasswordInput, setSmtpPasswordInput] = useState('');
  const [resendApiKeyInput, setResendApiKeyInput] = useState('');
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<TestEmailResult | null>(null);

  // Write-only inputs for secret overrides (never prefilled with plaintext from GET)
  const [databaseUrlInput, setDatabaseUrlInput] = useState('');
  const [databaseUrlUnpooledInput, setDatabaseUrlUnpooledInput] = useState('');
  const [secretInputs, setSecretInputs] = useState<Record<RotatableSecretKey, string>>({
    JWT_ACCESS_SECRET: '',
    JWT_REFRESH_SECRET: '',
    PASSWORD_RESET_SECRET: '',
    WG_AGENT_SHARED_SECRET: '',
  });

  const [revealedSecrets, setRevealedSecrets] = useState<Partial<Record<RotatableSecretKey, string>>>(
    {},
  );
  const [rotatingKey, setRotatingKey] = useState<RotatableSecretKey | null>(null);
  const [testingDbKey, setTestingDbKey] = useState<'DATABASE_URL' | 'DATABASE_URL_UNPOOLED' | null>(
    null,
  );
  const [dbTestResult, setDbTestResult] = useState<NeonDbConnectionTestResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { config: loaded } = await fetchRuntimeConfig();
      setConfig(loaded);
      setAppUrl(loaded.appUrl);
      setApiDomain(loaded.apiDomain);
      setSecondaryAppUrl(loaded.secondaryAppUrl);
      setSecondaryApiDomain(loaded.secondaryApiDomain);
      setAndroidPackageName(loaded.androidPackageName);
      setAndroidSha256CertFingerprint(loaded.androidSha256CertFingerprint);
      setSmtpHost(loaded.smtpHost || '');
      setSmtpPort(loaded.smtpPort || 587);
      setSmtpUser(loaded.smtpUser || '');
      setSmtpFrom(loaded.smtpFrom || 'QuickConnect CM <noreply@quickconnectcm.online>');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load runtime platform configuration',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const handleSaveRuntime = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const { config: updated } = await saveRuntimeConfig({
        appUrl: appUrl.trim(),
        apiDomain: apiDomain.trim(),
        secondaryAppUrl: secondaryAppUrl.trim(),
        secondaryApiDomain: secondaryApiDomain.trim(),
        androidPackageName: androidPackageName.trim(),
        androidSha256CertFingerprint: androidSha256CertFingerprint.trim(),
        smtpHost: smtpHost.trim(),
        smtpPort: Number(smtpPort) || 587,
        smtpUser: smtpUser.trim(),
        smtpFrom: smtpFrom.trim(),
        databaseUrl: databaseUrlInput.trim() || undefined,
        databaseUrlUnpooled: databaseUrlUnpooledInput.trim() || undefined,
        jwtAccessSecret: secretInputs.JWT_ACCESS_SECRET.trim() || undefined,
        jwtRefreshSecret: secretInputs.JWT_REFRESH_SECRET.trim() || undefined,
        passwordResetSecret: secretInputs.PASSWORD_RESET_SECRET.trim() || undefined,
        wgAgentSharedSecret: secretInputs.WG_AGENT_SHARED_SECRET.trim() || undefined,
        smtpPassword: smtpPasswordInput.trim() || undefined,
        resendApiKey: resendApiKeyInput.trim() || undefined,
      });
      setConfig(updated);
      setDatabaseUrlInput('');
      setDatabaseUrlUnpooledInput('');
      setSmtpPasswordInput('');
      setResendApiKeyInput('');
      setSecretInputs({
        JWT_ACCESS_SECRET: '',
        JWT_REFRESH_SECRET: '',
        PASSWORD_RESET_SECRET: '',
        WG_AGENT_SHARED_SECRET: '',
      });
      setNoticeMsg(
        'Runtime domains, Digital Asset Links, transactional email, and encrypted secret overrides saved to Neon PostgreSQL.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update runtime configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmailTo.trim()) {
      setErrorMsg('Enter a recipient email address first.');
      return;
    }
    setTestingEmail(true);
    setEmailTestResult(null);
    setErrorMsg(null);
    try {
      const res = await testRuntimeEmailDelivery(testEmailTo.trim());
      setEmailTestResult(res);
    } catch (err) {
      setEmailTestResult({
        sent: false,
        provider: 'unconfigured',
        error: err instanceof Error ? err.message : 'Test email failed',
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleClearDbOverride = async (key: SecretConfigKey) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const { config: updated } = await saveRuntimeConfig({ clearSecretKeys: [key] });
      setConfig(updated);
      setNoticeMsg(`Cleared Neon DB override for ${key}; reverted to server environment variable.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to clear ${key}`);
    }
  };

  const handleRotateSecret = async (key: RotatableSecretKey) => {
    setRotatingKey(key);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const result = await rotateRuntimeSecretApi(key);
      setConfig(result.config);
      setRevealedSecrets((prev) => ({ ...prev, [key]: result.generatedSecret }));
      setNoticeMsg(
        `Generated & sealed a 64-char ${key}. Copy it below to sync Vercel, Netlify, or WireGuard VPS env vars.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to rotate ${key}`);
    } finally {
      setRotatingKey(null);
    }
  };

  const handleTestDbUrl = async (key: 'DATABASE_URL' | 'DATABASE_URL_UNPOOLED', url: string) => {
    if (!url.trim()) {
      setErrorMsg(`Paste a ${key} connection string first to verify Neon connectivity.`);
      return;
    }
    setTestingDbKey(key);
    setDbTestResult(null);
    setErrorMsg(null);
    try {
      const res = await testRuntimeDatabaseUrl(url.trim());
      setDbTestResult(res);
    } catch (err) {
      setDbTestResult({
        ok: false,
        latencyMs: -1,
        error: err instanceof Error ? err.message : 'Neon connection test failed',
      });
    } finally {
      setTestingDbKey(null);
    }
  };

  const envExportSnippet = [
    `APP_URL="${appUrl.trim()}"`,
    `API_DOMAIN="${apiDomain.trim()}"`,
    `CORS_ALLOWED_ORIGINS="${Array.from(
      new Set([
        appUrl.trim(),
        secondaryAppUrl.trim(),
        'https://quickconnectcm.online',
        'https://www.quickconnectcm.online',
        'https://quick-connect-cm-bmqv.vercel.app',
      ]),
    ).join(',')}"`,
    `ANDROID_PACKAGE_NAME="${androidPackageName.trim()}"`,
    `ANDROID_SHA256_CERT_FINGERPRINT="${androidSha256CertFingerprint.trim()}"`,
    `JWT_ACCESS_SECRET="${revealedSecrets.JWT_ACCESS_SECRET || '<existing-or-rotate-above>'}"`,
    `JWT_REFRESH_SECRET="${revealedSecrets.JWT_REFRESH_SECRET || '<existing-or-rotate-above>'}"`,
    `PASSWORD_RESET_SECRET="${revealedSecrets.PASSWORD_RESET_SECRET || '<existing-or-rotate-above>'}"`,
    `WG_AGENT_SHARED_SECRET="${revealedSecrets.WG_AGENT_SHARED_SECRET || '<existing-or-rotate-above>'}"`,
  ].join('\n');

  if (loading && !config) {
    return (
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 text-sm text-zinc-400">
        Loading Super Admin serverless runtime & secrets configuration...
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSaveRuntime}
      className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#F97316]" />
            <h2 className="text-base font-semibold text-white">
              Serverless Runtime, Dual Domains & Deployment Secrets (Super Admin)
            </h2>
          </div>
          <p className="text-xs text-zinc-400 max-w-3xl">
            Manage both <span className="font-mono text-zinc-200">https://quickconnectcm.online</span> and{' '}
            <span className="font-mono text-zinc-200">https://quick-connect-cm-bmqv.vercel.app</span>, Google Play TWA Digital Asset Links, Neon PostgreSQL connection strings, and 64-character cryptographic secrets encrypted at rest with AES-256-GCM.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadConfig()}
          className="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:border-zinc-700 inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Reload
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-xs font-mono">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="bg-emerald-950/30 border border-emerald-800/60 text-emerald-200 px-4 py-3 rounded-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* Dual Domain Presets & URLs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-white inline-flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-[#F97316]" /> Primary & Vercel Serverless Domains
          </h3>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setAppUrl('https://quickconnectcm.online');
                setApiDomain('https://quickconnectcm.online/api');
                setSecondaryAppUrl('https://quick-connect-cm-bmqv.vercel.app');
                setSecondaryApiDomain('https://quick-connect-cm-bmqv.vercel.app/api');
              }}
              className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-[#F97316]"
            >
              Primary: quickconnectcm.online
            </button>
            <button
              type="button"
              onClick={() => {
                setAppUrl('https://quick-connect-cm-bmqv.vercel.app');
                setApiDomain('https://quick-connect-cm-bmqv.vercel.app/api');
                setSecondaryAppUrl('https://quickconnectcm.online');
                setSecondaryApiDomain('https://quickconnectcm.online/api');
              }}
              className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-[#F97316]"
            >
              Primary: quick-connect-cm-bmqv.vercel.app
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Primary APP_URL</span>
            <input
              required
              value={appUrl}
              onChange={(e) => setAppUrl(e.target.value)}
              placeholder="https://quickconnectcm.online"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Primary API_DOMAIN</span>
            <input
              required
              value={apiDomain}
              onChange={(e) => setApiDomain(e.target.value)}
              placeholder="https://quickconnectcm.online/api"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Secondary / Vercel APP_URL</span>
            <input
              required
              value={secondaryAppUrl}
              onChange={(e) => setSecondaryAppUrl(e.target.value)}
              placeholder="https://quick-connect-cm-bmqv.vercel.app"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Secondary / Vercel API_DOMAIN</span>
            <input
              required
              value={secondaryApiDomain}
              onChange={(e) => setSecondaryApiDomain(e.target.value)}
              placeholder="https://quick-connect-cm-bmqv.vercel.app/api"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
        </div>
      </div>

      {/* Play Store TWA / Digital Asset Links */}
      <div className="space-y-3 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-white inline-flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-[#F97316]" /> Play Store TWA & Digital Asset Links
          </h3>
          <a
            href="/.well-known/assetlinks.json"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-mono text-[#F97316] hover:underline"
          >
            Inspect /.well-known/assetlinks.json
          </a>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">ANDROID_PACKAGE_NAME</span>
            <input
              required
              value={androidPackageName}
              onChange={(e) => setAndroidPackageName(e.target.value)}
              placeholder="com.quickconnect.cm"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">
              ANDROID_SHA256_CERT_FINGERPRINT (colon-hex, comma-separated for multiple keys)
            </span>
            <input
              value={androidSha256CertFingerprint}
              onChange={(e) => setAndroidSha256CertFingerprint(e.target.value)}
              placeholder="14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
        </div>
      </div>

      {/* Neon PostgreSQL Connection Configuration */}
      <div className="space-y-3 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-white inline-flex items-center gap-1.5">
            <Database className="w-4 h-4 text-[#F97316]" /> Neon Cloud PostgreSQL Connection Strings
          </h3>
          <span className="text-[11px] text-zinc-400">
            Stored encrypted; never exposed in plaintext after saving. Sync bootstrap env vars to Vercel/Netlify for initial cold starts.
          </span>
        </div>

        {dbTestResult && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs font-mono ${
              dbTestResult.ok
                ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                : 'bg-red-950/40 border-red-800/70 text-red-200'
            }`}
          >
            {dbTestResult.ok
              ? `Connected to ${dbTestResult.host}/${dbTestResult.database} in ${dbTestResult.latencyMs} ms`
              : `Connection failed: ${dbTestResult.error}`}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(
            [
              {
                key: 'DATABASE_URL' as const,
                value: databaseUrlInput,
                setValue: setDatabaseUrlInput,
                placeholder: 'postgresql://user:pass@ep-xxx-pooler.neon.tech/neondb?sslmode=require',
              },
              {
                key: 'DATABASE_URL_UNPOOLED' as const,
                value: databaseUrlUnpooledInput,
                setValue: setDatabaseUrlUnpooledInput,
                placeholder: 'postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require',
              },
            ] as const
          ).map((item) => {
            const meta = config?.secrets[item.key];
            return (
              <div
                key={item.key}
                className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-white">{item.key}</span>
                  <span className="text-[11px] font-mono text-zinc-400">
                    Active: {meta?.effectiveSource.toUpperCase() || 'ENV'} ·{' '}
                    {meta?.maskedPreview || 'Not configured'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={item.value}
                  onChange={(e) => item.setValue(e.target.value)}
                  placeholder={item.placeholder}
                  className="w-full bg-[#12161C] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-xs text-white"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={testingDbKey === item.key}
                    onClick={() => void handleTestDbUrl(item.key, item.value)}
                    className="px-2.5 py-1 rounded border border-zinc-700 text-xs text-zinc-200 hover:border-[#F97316]"
                  >
                    {testingDbKey === item.key ? 'Probing Neon...' : 'Test Connection'}
                  </button>
                  {meta?.configuredInDb && (
                    <button
                      type="button"
                      onClick={() => void handleClearDbOverride(item.key)}
                      className="text-xs text-zinc-400 hover:text-red-300"
                    >
                      Revert to Env
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cryptographic & WireGuard Agent Secrets */}
      <div className="space-y-3 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-white inline-flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-[#F97316]" /> Cryptographic & WireGuard VPS Secrets (64-Char)
          </h3>
          <span className="text-[11px] text-zinc-400">
            Click Generate & Rotate to create a cryptographically random 64-character hex secret.
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {ROTATABLE_SECRET_LABELS.map((item) => {
            const meta = config?.secrets[item.key];
            const revealed = revealedSecrets[item.key];
            return (
              <div
                key={item.key}
                className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-white">{item.label}</span>
                  <span className="text-[11px] font-mono text-zinc-400">
                    {meta?.effectiveSource.toUpperCase() || 'UNSET'} · {meta?.maskedPreview || 'Unset'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">{item.helper}</p>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={secretInputs[item.key]}
                  onChange={(e) =>
                    setSecretInputs((prev) => ({ ...prev, [item.key]: e.target.value }))
                  }
                  placeholder="Paste new 64-char hex secret override (leave blank to keep current)"
                  className="w-full bg-[#12161C] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-xs text-white"
                />
                {revealed && (
                  <div className="bg-emerald-950/30 border border-emerald-800/60 rounded p-2 space-y-1">
                    <div className="text-[10px] text-emerald-300 font-medium">
                      New 64-char secret (shown once — copy to Vercel / Netlify / VPS):
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <code className="text-[11px] font-mono text-white break-all">{revealed}</code>
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.key, revealed)}
                        className="px-2 py-1 rounded border border-emerald-700 text-[11px] text-emerald-200 shrink-0 inline-flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedKey === item.key ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={rotatingKey === item.key}
                    onClick={() => void handleRotateSecret(item.key)}
                    className="px-2.5 py-1 rounded border border-zinc-700 text-xs text-[#F97316] hover:border-[#F97316]"
                  >
                    {rotatingKey === item.key
                      ? 'Generating...'
                      : 'Generate & Rotate 64-Char Secret'}
                  </button>
                  {meta?.configuredInDb && (
                    <button
                      type="button"
                      onClick={() => void handleClearDbOverride(item.key)}
                      className="text-xs text-zinc-400 hover:text-red-300"
                    >
                      Revert to Env
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Transactional Email Alerts (SMTP / Resend API) */}
      <div className="space-y-3 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-white inline-flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-[#F97316]" /> Transactional Email Alerts (SMTP / Resend API)
          </h3>
          <span className="text-[11px] text-zinc-400">
            Powers real subscriber emails for expiring-soon warnings, plan expirations, and manual payment approvals.
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">SMTP_HOST</span>
            <input
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              placeholder="smtp.resend.com or mail.quickconnectcm.online"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">SMTP_PORT</span>
            <input
              type="number"
              value={smtpPort}
              onChange={(e) => setSmtpPort(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">SMTP_USER</span>
            <input
              value={smtpUser}
              onChange={(e) => setSmtpUser(e.target.value)}
              placeholder="resend or alerts@quickconnectcm.online"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">SMTP_FROM</span>
            <input
              value={smtpFrom}
              onChange={(e) => setSmtpFrom(e.target.value)}
              placeholder="QuickConnect CM <noreply@quickconnectcm.online>"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-white">SMTP_PASSWORD</span>
              <span className="text-[11px] font-mono text-zinc-400">
                {config?.secrets.SMTP_PASSWORD?.effectiveSource.toUpperCase() || 'UNSET'} ·{' '}
                {config?.secrets.SMTP_PASSWORD?.maskedPreview || 'Not configured'}
              </span>
            </div>
            <input
              type="password"
              autoComplete="new-password"
              value={smtpPasswordInput}
              onChange={(e) => setSmtpPasswordInput(e.target.value)}
              placeholder="Paste SMTP password override (write-only)"
              className="w-full bg-[#12161C] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-xs text-white"
            />
            {config?.secrets.SMTP_PASSWORD?.configuredInDb && (
              <button
                type="button"
                onClick={() => void handleClearDbOverride('SMTP_PASSWORD')}
                className="text-xs text-zinc-400 hover:text-red-300"
              >
                Revert to Env
              </button>
            )}
          </div>

          <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-white">RESEND_API_KEY (HTTPS Fallback)</span>
              <span className="text-[11px] font-mono text-zinc-400">
                {config?.secrets.RESEND_API_KEY?.effectiveSource.toUpperCase() || 'UNSET'} ·{' '}
                {config?.secrets.RESEND_API_KEY?.maskedPreview || 'Not configured'}
              </span>
            </div>
            <input
              type="password"
              autoComplete="new-password"
              value={resendApiKeyInput}
              onChange={(e) => setResendApiKeyInput(e.target.value)}
              placeholder="re_... (HTTPS API key if SMTP ports are blocked)"
              className="w-full bg-[#12161C] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-xs text-white"
            />
            {config?.secrets.RESEND_API_KEY?.configuredInDb && (
              <button
                type="button"
                onClick={() => void handleClearDbOverride('RESEND_API_KEY')}
                className="text-xs text-zinc-400 hover:text-red-300"
              >
                Revert to Env
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center pt-1">
          <input
            type="email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="Recipient email to verify expiration alerts (e.g. admin@quickconnectcm.online)"
            className="flex-1 bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-xs text-white"
          />
          <button
            type="button"
            disabled={testingEmail}
            onClick={() => void handleSendTestEmail()}
            className="px-4 py-2 rounded-lg border border-zinc-700 text-xs font-medium text-white hover:border-[#F97316] disabled:opacity-50"
          >
            {testingEmail ? 'Sending Test Alert...' : 'Send Test Expiry Email'}
          </button>
        </div>
        {emailTestResult && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs font-mono ${
              emailTestResult.sent
                ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                : 'bg-red-950/40 border-red-800/70 text-red-200'
            }`}
          >
            {emailTestResult.sent
              ? `Delivered via ${emailTestResult.provider.toUpperCase()} (ID: ${emailTestResult.messageId || 'ok'})`
              : `Email delivery failed (${emailTestResult.provider}): ${emailTestResult.error}`}
          </div>
        )}
      </div>

      {/* Sync Snippet & Save */}
      <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-200">
            Vercel / Netlify Environment Variable Sync Block
          </span>
          <button
            type="button"
            onClick={() => void handleCopy('env-sync', envExportSnippet)}
            className="px-2.5 py-1 rounded border border-zinc-700 text-xs text-zinc-300 hover:border-[#F97316] inline-flex items-center gap-1"
          >
            <Copy className="w-3 h-3" />
            {copiedKey === 'env-sync' ? 'Copied Block' : 'Copy Sync Env'}
          </button>
        </div>
        <pre className="text-[11px] font-mono text-zinc-400 overflow-x-auto whitespace-pre-wrap">
          {envExportSnippet}
        </pre>
      </div>

      <div className="flex items-center justify-end pt-2 border-t border-zinc-800/80">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Encrypting & Saving...' : 'Save Runtime & Domain Config'}
        </button>
      </div>
    </form>
  );
};

import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { getDb, isNeonConfigured } from '../config/database.js';
import {
  adminUsers,
  refreshTokens,
  securityEvents,
  userDevices,
  userProfiles,
  users,
  userSessions,
  userVerifications,
} from '../database/schema/index.js';

let devFallbackSecret: string | null = null;
let runtimeJwtAccessSecret: string | null = null;

export function setRuntimeJwtAccessSecret(secret: string | null): void {
  runtimeJwtAccessSecret = secret?.trim() || null;
}

export function isJwtConfigured(): boolean {
  return Boolean(runtimeJwtAccessSecret || process.env.JWT_ACCESS_SECRET?.trim());
}

function getJwtAccessCandidates(): string[] {
  const candidates: string[] = [];
  if (runtimeJwtAccessSecret) candidates.push(runtimeJwtAccessSecret);
  const envConfigured = process.env.JWT_ACCESS_SECRET?.trim();
  if (envConfigured && !candidates.includes(envConfigured)) {
    candidates.push(envConfigured);
  }
  return candidates;
}

function getJwtAccessSecret(): string {
  const candidates = getJwtAccessCandidates();
  if (candidates.length > 0) {
    return candidates[0];
  }
  const isServerless = Boolean(
    process.env.VERCEL ||
      process.env.NETLIFY ||
      process.env.AWS_LAMBDA_FUNCTION_NAME,
  );
  if (isServerless) {
    throw new Error('JWT_ACCESS_SECRET must be set in serverless deployment environment variables.');
  }
  if (!devFallbackSecret) {
    devFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return devFallbackSecret;
}

export interface AuthTokenClaims {
  sub: string;
  email: string;
  role: 'subscriber' | 'admin' | 'super_admin';
  sessionId?: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthTokenClaims;
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function hashPasswordArgon2id(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPasswordArgon2id(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}

export function signAccessToken(claims: AuthTokenClaims): string {
  return jwt.sign(claims, getJwtAccessSecret(), { expiresIn: '15m' });
}

export function verifyAccessToken(token: string): AuthTokenClaims {
  const candidates = getJwtAccessCandidates();
  if (candidates.length === 0) {
    return jwt.verify(token, getJwtAccessSecret()) as AuthTokenClaims;
  }
  let lastError: unknown;
  for (const secret of candidates) {
    try {
      return jwt.verify(token, secret) as AuthTokenClaims;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export function requireNeon(res: Response): boolean {
  if (!isNeonConfigured()) {
    res.status(503).json({
      error: 'Neon Cloud PostgreSQL DATABASE_URL is not configured.',
      setupRequired: true,
    });
    return false;
  }
  return true;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty Bearer token' });
    return;
  }
  try {
    req.auth = verifyAccessToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired access token' });
  }
}

export async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.auth) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.auth.role !== 'admin' && req.auth.role !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Administrator role required' });
    return;
  }
  if (!requireNeon(res)) return;
  try {
    const db = getDb();
    const [adminRow] = await db
      .select({ active: adminUsers.active, roleId: adminUsers.roleId })
      .from(adminUsers)
      .where(eq(adminUsers.userId, req.auth.sub))
      .limit(1);

    if (!adminRow?.active) {
      res.status(403).json({ error: 'Forbidden: Administrator role required' });
      return;
    }
    next();
  } catch (err) {
    console.error('Admin verification failed:', err);
    res.status(500).json({ error: 'Authorization check failed' });
  }
}

export async function requireSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.auth) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.auth.role !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Super Administrator role required' });
    return;
  }
  if (!requireNeon(res)) return;
  try {
    const db = getDb();
    const [adminRow] = await db
      .select({ active: adminUsers.active, roleId: adminUsers.roleId })
      .from(adminUsers)
      .where(eq(adminUsers.userId, req.auth.sub))
      .limit(1);

    const isSuper = Boolean(adminRow?.active) && adminRow?.roleId === 'super_admin';

    if (!isSuper) {
      res.status(403).json({ error: 'Forbidden: Super Administrator role required' });
      return;
    }
    next();
  } catch (err) {
    console.error('Super Admin verification failed:', err);
    res.status(500).json({ error: 'Authorization check failed' });
  }
}

export async function hasAnyAdminUser(): Promise<boolean> {
  if (!isNeonConfigured()) return false;
  const db = getDb();
  const res = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM admin_users WHERE active = TRUE`);
  const count = Number((res.rows[0] as { cnt?: number } | undefined)?.cnt || 0);
  return count > 0;
}

export async function issueSessionTokens(params: {
  userId: string;
  email: string;
  role: 'subscriber' | 'admin' | 'super_admin';
  deviceId?: string | null;
  userAgent?: string | null;
}): Promise<{ accessToken: string; refreshToken: string; sessionId: string }> {
  const db = getDb();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const [session] = await db
    .insert(userSessions)
    .values({
      userId: params.userId,
      deviceId: params.deviceId ?? null,
      userAgent: params.userAgent ?? null,
      expiresAt,
    })
    .returning({ id: userSessions.id });

  const rawRefresh = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashOpaqueToken(rawRefresh);
  await db.insert(refreshTokens).values({
    userId: params.userId,
    sessionId: session.id,
    tokenHash,
    expiresAt,
  });

  const accessToken = signAccessToken({
    sub: params.userId,
    email: params.email,
    role: params.role,
    sessionId: session.id,
  });

  return { accessToken, refreshToken: rawRefresh, sessionId: session.id };
}

export async function rotateRefreshToken(rawRefreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string;
  userId: string;
} | null> {
  const db = getDb();
  const tokenHash = hashOpaqueToken(rawRefreshToken);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, tokenHash),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date()),
        ),
      )
      .for('update')
      .limit(1);

    if (!existing) {
      return null;
    }

    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, existing.userId))
      .limit(1);

    if (!user || user.accountStatus !== 'active') {
      return null;
    }

    const nextRaw = crypto.randomBytes(48).toString('hex');
    const nextHash = hashOpaqueToken(nextRaw);
    const nextExpires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [inserted] = await tx
      .insert(refreshTokens)
      .values({
        userId: user.id,
        sessionId: existing.sessionId,
        tokenHash: nextHash,
        expiresAt: nextExpires,
      })
      .returning({ id: refreshTokens.id });

    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date(), replacedByTokenId: inserted.id })
      .where(eq(refreshTokens.id, existing.id));

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role as AuthTokenClaims['role'],
      sessionId: existing.sessionId ?? undefined,
    });

    return { accessToken, refreshToken: nextRaw, userId: user.id };
  });
}

export async function createVerificationToken(
  userId: string,
  purpose: 'email_verify' | 'password_reset',
  ttlMinutes = 30,
): Promise<string> {
  const db = getDb();
  const raw = crypto.randomBytes(32).toString('hex');
  await db.insert(userVerifications).values({
    userId,
    purpose,
    tokenHash: hashOpaqueToken(raw),
    expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
  });
  return raw;
}

export async function registerSubscriberAccount(params: {
  email: string;
  password: string;
  displayName: string;
  deviceFingerprint: string;
  deviceModel: string;
  androidSdk: number;
  appVersion: string;
  ipAddress?: string;
}) {
  const db = getDb();
  const passwordHash = await hashPasswordArgon2id(params.password);
  const normalizedEmail = params.email.trim().toLowerCase();

  return db.transaction(async (tx) => {
    const [createdUser] = await tx
      .insert(users)
      .values({
        email: normalizedEmail,
        passwordHash,
        role: 'subscriber',
        accountStatus: 'active',
        emailVerified: false,
      })
      .returning({ id: users.id, email: users.email, role: users.role });

    await tx.insert(userProfiles).values({
      userId: createdUser.id,
      displayName: params.displayName.trim(),
    });

    const [device] = await tx
      .insert(userDevices)
      .values({
        userId: createdUser.id,
        deviceFingerprint: params.deviceFingerprint,
        deviceModel: params.deviceModel,
        androidSdk: params.androidSdk,
        appVersion: params.appVersion,
      })
      .returning({ id: userDevices.id });

    await tx.insert(securityEvents).values({
      userId: createdUser.id,
      eventType: 'USER_REGISTERED',
      ipAddress: params.ipAddress ?? null,
      detail: `Registered subscriber ${normalizedEmail}`,
    });

    return { user: createdUser, deviceId: device.id };
  });
}

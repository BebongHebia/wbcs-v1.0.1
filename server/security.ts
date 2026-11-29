import crypto from 'node:crypto';
import type { UserRole } from '../src/shared/types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface SessionRecord {
  sessionId: string;
  userId: string;
  role: UserRole;
  issuedAt: number;
  lastActivityAt: number;
}

const activeSessions = new Map<string, SessionRecord>();

export function createSessionToken(userId: string, role: UserRole): { token: string; sessionId: string } {
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  activeSessions.set(sessionId, {
    sessionId,
    userId,
    role,
    issuedAt: now,
    lastActivityAt: now,
  });

  const payload = Buffer.from(JSON.stringify({ sid: sessionId, uid: userId, role, iat: now })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, sessionId };
}

export function verifySessionToken(
  token: string,
  timeoutMinutes: number
): SessionRecord | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sid: string;
      uid: string;
      role: UserRole;
    };
    const session = activeSessions.get(parsed.sid);
    if (!session || session.userId !== parsed.uid) return null;

    const now = Date.now();
    const maxIdleMs = Math.max(5, timeoutMinutes) * 60 * 1000;
    if (now - session.lastActivityAt > maxIdleMs) {
      activeSessions.delete(parsed.sid);
      return null;
    }

    session.lastActivityAt = now;
    return session;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  if (!token || !token.includes('.')) return;
  const [payloadB64] = token.split('.');
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as { sid?: string };
    if (parsed.sid) {
      activeSessions.delete(parsed.sid);
    }
  } catch {
    // Ignore malformed token on logout
  }
}

export function revokeUserSessions(userId: string): void {
  for (const [sid, session] of activeSessions.entries()) {
    if (session.userId === userId) {
      activeSessions.delete(sid);
    }
  }
}

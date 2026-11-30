import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserRole } from '../src/shared/types.ts';

export interface SessionRecord {
  sessionId: string;
  userId: string;
  role: UserRole;
  issuedAt: number;
  lastActivityAt: number;
}

interface PersistedSessionsFile {
  signingSecret: string;
  sessions: SessionRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SESSIONS_PATH = path.join(DATA_DIR, 'wbcs-sessions.json');

let persistedSecret: string | null = null;
const activeSessions = new Map<string, SessionRecord>();
let initialized = false;
let lastDiskWriteAt = 0;

function ensureLoaded(): void {
  if (initialized) return;
  initialized = true;
  try {
    if (fs.existsSync(SESSIONS_PATH)) {
      const raw = fs.readFileSync(SESSIONS_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedSessionsFile>;
      if (parsed.signingSecret && typeof parsed.signingSecret === 'string') {
        persistedSecret = parsed.signingSecret;
      }
      if (Array.isArray(parsed.sessions)) {
        for (const s of parsed.sessions) {
          if (s && s.sessionId && s.userId && s.role) {
            activeSessions.set(s.sessionId, s);
          }
        }
      }
    }
  } catch {
    // Ignore corrupted session store and regenerate cleanly
  }
  if (!persistedSecret) {
    persistedSecret = crypto.randomBytes(32).toString('hex');
    persistSessions();
  }
}

function persistSessions(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const payload: PersistedSessionsFile = {
      signingSecret: persistedSecret || crypto.randomBytes(32).toString('hex'),
      sessions: Array.from(activeSessions.values()),
    };
    const tmpPath = `${SESSIONS_PATH}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpPath, SESSIONS_PATH);
    lastDiskWriteAt = Date.now();
  } catch {
    // Ignore transient disk write failures
  }
}

function getSigningSecret(): string {
  ensureLoaded();
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (!persistedSecret) {
    persistedSecret = crypto.randomBytes(32).toString('hex');
    persistSessions();
  }
  return persistedSecret;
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

export function createSessionToken(userId: string, role: UserRole): { token: string; sessionId: string } {
  ensureLoaded();
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  activeSessions.set(sessionId, {
    sessionId,
    userId,
    role,
    issuedAt: now,
    lastActivityAt: now,
  });
  persistSessions();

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
  ensureLoaded();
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
      persistSessions();
      return null;
    }

    session.lastActivityAt = now;
    if (now - lastDiskWriteAt > 30000) {
      persistSessions();
    }
    return session;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  ensureLoaded();
  if (!token || !token.includes('.')) return;
  const [payloadB64] = token.split('.');
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as { sid?: string };
    if (parsed.sid) {
      activeSessions.delete(parsed.sid);
      persistSessions();
    }
  } catch {
    // Ignore malformed token on logout
  }
}

export function revokeUserSessions(userId: string): void {
  ensureLoaded();
  let removed = false;
  for (const [sid, session] of activeSessions.entries()) {
    if (session.userId === userId) {
      activeSessions.delete(sid);
      removed = true;
    }
  }
  if (removed) persistSessions();
}

export function revokeNonAdminSessions(): number {
  ensureLoaded();
  let removedCount = 0;
  for (const [sid, session] of activeSessions.entries()) {
    if (session.role !== 'Admin') {
      activeSessions.delete(sid);
      removedCount += 1;
    }
  }
  if (removedCount > 0) persistSessions();
  return removedCount;
}

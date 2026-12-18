import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface StoredAuthUser {
  username: string;
  displayName: string;
  role: string;
  email?: string;
  loginAt: string;
}

export interface ServerSessionRecord {
  token: string;
  user: StoredAuthUser;
  superAdminVerified: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface StorageBatchPayload {
  set?: Record<string, string>;
  remove?: string[];
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

const MAX_KEY_LENGTH = 180;
const MAX_VALUE_BYTES = 12 * 1024 * 1024; // 12 MB per key
const MAX_BATCH_OPS = 250;
const SAFE_KEY_PATTERN = /^[a-zA-Z0-9_.:@\-/]+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const AUTH_PASSWORD_HASHES_STORAGE_KEY = 'zsb_auth_password_hashes_v1';
const SERVER_INTERNAL_KEYS = new Set([AUTH_PASSWORD_HASHES_STORAGE_KEY]);

export function isServerInternalStorageKey(key: string): boolean {
  return SERVER_INTERNAL_KEYS.has(key);
}

/**
 * Resolves a storage file path strictly inside `baseDir`, blocking path traversal.
 */
export function resolveSafeStorePath(baseDir: string, filename: string): string {
  const normalizedBase = path.resolve(baseDir);
  if (!filename || typeof filename !== 'string' || filename.includes('\0')) {
    throw new Error('Invalid store filename.');
  }
  const resolved = path.resolve(normalizedBase, filename);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Store path escapes designated server data directory.');
  }
  return resolved;
}

/**
 * Validates a storage key against length, allowed character set, traversal, and prototype pollution.
 */
export function validateStorageKey(key: unknown): ValidationResult {
  if (typeof key !== 'string') {
    return { valid: false, error: 'Storage key must be a string.' };
  }
  const trimmed = key.trim();
  if (!trimmed || trimmed !== key) {
    return { valid: false, error: 'Storage key must be a non-empty trimmed string.' };
  }
  if (trimmed.length > MAX_KEY_LENGTH) {
    return { valid: false, error: `Storage key exceeds ${MAX_KEY_LENGTH} characters.` };
  }
  if (FORBIDDEN_KEYS.has(trimmed) || trimmed.includes('..')) {
    return { valid: false, error: 'Storage key contains forbidden sequence.' };
  }
  if (!SAFE_KEY_PATTERN.test(trimmed)) {
    return { valid: false, error: 'Storage key contains disallowed characters.' };
  }
  return { valid: true };
}

/**
 * Validates a storage value string and size ceiling.
 */
export function validateStorageValue(value: unknown): ValidationResult {
  if (typeof value !== 'string') {
    return { valid: false, error: 'Storage value must be a string.' };
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_VALUE_BYTES) {
    return { valid: false, error: 'Storage value exceeds maximum allowed size.' };
  }
  return { valid: true };
}

/**
 * Validates a batch mutation payload `{ set, remove }`.
 */
export function validateBatchPayload(body: unknown): {
  valid: boolean;
  error?: string;
  setEntries: Array<[string, string]>;
  removeKeys: string[];
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Batch payload must be a JSON object.', setEntries: [], removeKeys: [] };
  }

  const candidate = body as StorageBatchPayload;
  const setEntries: Array<[string, string]> = [];
  const removeKeys: string[] = [];

  if (candidate.set !== undefined) {
    if (!candidate.set || typeof candidate.set !== 'object' || Array.isArray(candidate.set)) {
      return { valid: false, error: 'Batch "set" must be an object.', setEntries: [], removeKeys: [] };
    }
    for (const [k, v] of Object.entries(candidate.set)) {
      const keyCheck = validateStorageKey(k);
      if (!keyCheck.valid) {
        return { valid: false, error: `Invalid key "${k}": ${keyCheck.error}`, setEntries: [], removeKeys: [] };
      }
      const valCheck = validateStorageValue(v);
      if (!valCheck.valid) {
        return { valid: false, error: `Invalid value for "${k}": ${valCheck.error}`, setEntries: [], removeKeys: [] };
      }
      setEntries.push([k, v]);
    }
  }

  if (candidate.remove !== undefined) {
    if (!Array.isArray(candidate.remove)) {
      return { valid: false, error: 'Batch "remove" must be an array of keys.', setEntries: [], removeKeys: [] };
    }
    for (const k of candidate.remove) {
      const keyCheck = validateStorageKey(k);
      if (!keyCheck.valid) {
        return { valid: false, error: `Invalid remove key: ${keyCheck.error}`, setEntries: [], removeKeys: [] };
      }
      removeKeys.push(k);
    }
  }

  if (setEntries.length + removeKeys.length > MAX_BATCH_OPS) {
    return {
      valid: false,
      error: `Batch exceeds maximum of ${MAX_BATCH_OPS} operations.`,
      setEntries: [],
      removeKeys: [],
    };
  }

  return { valid: true, setEntries, removeKeys };
}

/**
 * Atomic, serialized, server-side key-value datastore backed by a confined JSON file on disk.
 */
export class ServerKeyValueStore {
  private readonly baseDir: string;
  private readonly storePath: string;
  private readonly entries = new Map<string, string>();
  private updatedAt: string = new Date().toISOString();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(baseDir: string, filename: string = 'zsb-app-store.json') {
    this.baseDir = path.resolve(baseDir);
    this.storePath = resolveSafeStorePath(this.baseDir, filename);
    this.loadFromDiskSync();
  }

  private loadFromDiskSync(): void {
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      if (!fs.existsSync(this.storePath)) {
        return;
      }
      const raw = fs.readFileSync(this.storePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as {
        updatedAt?: string;
        entries?: Record<string, unknown>;
      };
      if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
        for (const [k, v] of Object.entries(parsed.entries)) {
          if (validateStorageKey(k).valid && typeof v === 'string') {
            this.entries.set(k, v);
          }
        }
      }
      if (typeof parsed?.updatedAt === 'string') {
        this.updatedAt = parsed.updatedAt;
      }
    } catch (err) {
      console.error('Failed to hydrate server datastore from disk; starting with empty store:', err);
    }
  }

  private enqueueDiskWrite(): Promise<void> {
    const snapshot = JSON.stringify({
      version: 1,
      updatedAt: this.updatedAt,
      entries: Object.fromEntries(this.entries.entries()),
    });

    const next = this.writeQueue.then(async () => {
      await fs.promises.mkdir(this.baseDir, { recursive: true });
      const nonce = crypto.randomBytes(6).toString('hex');
      const tmpName = `${path.basename(this.storePath)}.${process.pid}.${nonce}.tmp`;
      const tmpPath = resolveSafeStorePath(this.baseDir, tmpName);
      await fs.promises.writeFile(tmpPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, this.storePath);
    });

    // Keep queue chain alive even if a single write errors
    this.writeQueue = next.catch((err) => {
      console.error('Server datastore write error:', err);
    });

    return next;
  }

  public get(key: string): string | null {
    return this.entries.has(key) ? (this.entries.get(key) as string) : null;
  }

  public getAll(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.entries.entries()) {
      out[k] = v;
    }
    return out;
  }

  public getUpdatedAt(): string {
    return this.updatedAt;
  }

  public getKeyCount(): number {
    return this.entries.size;
  }

  public async set(key: string, value: string): Promise<string> {
    const keyCheck = validateStorageKey(key);
    if (!keyCheck.valid) throw new Error(keyCheck.error);
    const valCheck = validateStorageValue(value);
    if (!valCheck.valid) throw new Error(valCheck.error);

    this.entries.set(key, value);
    this.updatedAt = new Date().toISOString();
    await this.enqueueDiskWrite();
    return this.updatedAt;
  }

  public async delete(key: string): Promise<string> {
    const keyCheck = validateStorageKey(key);
    if (!keyCheck.valid) throw new Error(keyCheck.error);

    this.entries.delete(key);
    this.updatedAt = new Date().toISOString();
    await this.enqueueDiskWrite();
    return this.updatedAt;
  }

  public async applyBatch(
    setEntries: Array<[string, string]>,
    removeKeys: string[]
  ): Promise<string> {
    for (const [k, v] of setEntries) {
      this.entries.set(k, v);
    }
    for (const k of removeKeys) {
      this.entries.delete(k);
    }
    this.updatedAt = new Date().toISOString();
    await this.enqueueDiskWrite();
    return this.updatedAt;
  }

  public async clearAll(): Promise<string> {
    this.entries.clear();
    this.updatedAt = new Date().toISOString();
    await this.enqueueDiskWrite();
    return this.updatedAt;
  }
}

export const SESSION_COOKIE_NAME = 'zsb_server_session';
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Parses a raw Cookie header into a key-value map.
 */
export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name && !FORBIDDEN_KEYS.has(name)) {
      try {
        result[name] = decodeURIComponent(val);
      } catch {
        result[name] = val;
      }
    }
  }
  return result;
}

/**
 * Builds an HttpOnly session Set-Cookie header compatible with both HTTPS iframes
 * (SameSite=None; Secure; Partitioned) and local HTTP development (SameSite=Lax).
 */
export function buildSessionCookieHeader(
  token: string,
  options: { isSecure: boolean; maxAgeSeconds?: number }
): string {
  const maxAge = options.maxAgeSeconds ?? Math.floor(DEFAULT_SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (options.isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

/**
 * Verifies CSRF protection on cookie-authenticated state-changing requests.
 * Passes if caller supplies an Authorization Bearer header, our custom
 * `X-Requested-With: ZSB-Server-Store` header, or an Origin matching Host/X-Forwarded-Host.
 */
export function isValidCsrfHeaderCheck(headers: {
  authorization?: string;
  xRequestedWith?: string;
  origin?: string;
  host?: string;
  xForwardedHost?: string;
}): boolean {
  if (headers.authorization && headers.authorization.startsWith('Bearer ')) {
    return true;
  }
  if (headers.xRequestedWith === 'ZSB-Server-Store') {
    return true;
  }
  if (headers.origin) {
    try {
      const originHost = new URL(headers.origin).host.toLowerCase();
      const expectedHost = (headers.xForwardedHost || headers.host || '').split(',')[0].trim().toLowerCase();
      if (expectedHost && originHost === expectedHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Server-side session registry backed by atomic disk persistence so authenticated
 * users remain signed in across page refreshes and dev restarts without browser storage.
 */
export class ServerSessionManager {
  private readonly baseDir: string;
  private readonly sessionPath: string;
  private readonly sessions = new Map<string, ServerSessionRecord>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(baseDir: string, filename: string = 'zsb-sessions.json') {
    this.baseDir = path.resolve(baseDir);
    this.sessionPath = resolveSafeStorePath(this.baseDir, filename);
    this.loadFromDiskSync();
  }

  private loadFromDiskSync(): void {
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      if (!fs.existsSync(this.sessionPath)) return;
      const raw = fs.readFileSync(this.sessionPath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as { sessions?: ServerSessionRecord[] };
      const now = Date.now();
      if (Array.isArray(parsed?.sessions)) {
        for (const rec of parsed.sessions) {
          if (rec && typeof rec.token === 'string' && rec.user && rec.expiresAt > now) {
            this.sessions.set(rec.token, rec);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load server sessions; starting fresh:', err);
    }
  }

  private persist(): Promise<void> {
    const now = Date.now();
    const active = Array.from(this.sessions.values()).filter((s) => s.expiresAt > now);
    const payload = JSON.stringify({ sessions: active });

    const next = this.writeQueue.then(async () => {
      await fs.promises.mkdir(this.baseDir, { recursive: true });
      const nonce = crypto.randomBytes(6).toString('hex');
      const tmpName = `${path.basename(this.sessionPath)}.${process.pid}.${nonce}.tmp`;
      const tmpPath = resolveSafeStorePath(this.baseDir, tmpName);
      await fs.promises.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, this.sessionPath);
    });

    this.writeQueue = next.catch((err) => {
      console.error('Server session persist error:', err);
    });
    return next;
  }

  public async createSession(
    user: StoredAuthUser,
    ttlMs: number = DEFAULT_SESSION_TTL_MS
  ): Promise<ServerSessionRecord> {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const record: ServerSessionRecord = {
      token,
      user,
      superAdminVerified: false,
      createdAt: now,
      expiresAt: now + ttlMs,
    };
    this.sessions.set(token, record);
    await this.persist();
    return record;
  }

  public getSession(token: string | null | undefined): ServerSessionRecord | null {
    if (!token || typeof token !== 'string') return null;
    const rec = this.sessions.get(token);
    if (!rec) return null;
    if (rec.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      void this.persist();
      return null;
    }
    return rec;
  }

  public async setSuperAdminVerified(token: string, verified: boolean): Promise<boolean> {
    const rec = this.getSession(token);
    if (!rec) return false;
    rec.superAdminVerified = verified;
    await this.persist();
    return true;
  }

  public async revokeSession(token: string | null | undefined): Promise<void> {
    if (!token) return;
    if (this.sessions.delete(token)) {
      await this.persist();
    }
  }
}

export interface ServerResetAccountInfo {
  accountKey: string;
  username: string;
  displayName: string;
  email: string;
  role: string;
  isRootAdmin: boolean;
  source: 'team_member' | 'default_admin';
}

export interface ServerPasswordResetChallenge {
  id: string;
  account: ServerResetAccountInfo;
  code: string;
  confirmToken: string;
  createdAtMs: number;
  expiresAtMs: number;
  verified: boolean;
  verifiedAtMs?: number;
  used: boolean;
  usedAtMs?: number;
  attempts: number;
  maxAttempts: number;
}

const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * In-memory server-side manager for single-use password reset challenges.
 * Generates cryptographically random codes/tokens, enforces expiration and max attempts,
 * and ensures a password reset can only complete after server-verified confirmation.
 */
export class ServerPasswordResetManager {
  private readonly challenges = new Map<string, ServerPasswordResetChallenge>();

  private pruneExpired(nowMs: number): void {
    for (const [id, ch] of this.challenges.entries()) {
      if (ch.used || ch.expiresAtMs <= nowMs) {
        this.challenges.delete(id);
      }
    }
  }

  public createChallenge(
    account: ServerResetAccountInfo,
    nowMs: number = Date.now(),
    ttlMs: number = PASSWORD_RESET_TTL_MS
  ): ServerPasswordResetChallenge {
    this.pruneExpired(nowMs);
    const id = `reset-${nowMs}-${crypto.randomBytes(8).toString('hex')}`;
    const code = String(crypto.randomInt(100000, 1000000));
    const confirmToken = crypto.randomBytes(24).toString('hex');
    const challenge: ServerPasswordResetChallenge = {
      id,
      account,
      code,
      confirmToken,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      verified: false,
      used: false,
      attempts: 0,
      maxAttempts: PASSWORD_RESET_MAX_ATTEMPTS,
    };
    this.challenges.set(id, challenge);
    return challenge;
  }

  public verifyChallenge(
    resetId: string,
    input: { code?: string; token?: string },
    nowMs: number = Date.now()
  ): {
    valid: boolean;
    error?: string;
    challenge?: ServerPasswordResetChallenge;
  } {
    const ch = this.challenges.get(resetId);
    if (!ch || ch.used) {
      return { valid: false, error: 'Password reset session not found or already used. Please request a new code.' };
    }
    if (nowMs > ch.expiresAtMs) {
      this.challenges.delete(resetId);
      return { valid: false, error: 'Confirmation code has expired. Please request a new confirmation email.' };
    }
    if (ch.attempts >= ch.maxAttempts) {
      this.challenges.delete(resetId);
      return { valid: false, error: 'Maximum verification attempts exceeded. Please request a new confirmation email.' };
    }

    const tokenInput = typeof input.token === 'string' ? input.token.trim() : '';
    const codeInput = typeof input.code === 'string' ? input.code.replace(/\s+/g, '') : '';

    if (tokenInput) {
      if (timingSafeEqualString(tokenInput, ch.confirmToken)) {
        ch.verified = true;
        ch.verifiedAtMs = nowMs;
        return { valid: true, challenge: ch };
      }
      ch.attempts += 1;
      return { valid: false, error: 'Invalid email confirmation link. Please request a fresh confirmation email.' };
    }

    if (!codeInput) {
      return { valid: false, error: 'Please enter the 6-digit email confirmation code.' };
    }

    if (timingSafeEqualString(codeInput, ch.code)) {
      ch.verified = true;
      ch.verifiedAtMs = nowMs;
      return { valid: true, challenge: ch };
    }

    ch.attempts += 1;
    const remaining = Math.max(0, ch.maxAttempts - ch.attempts);
    if (remaining === 0) {
      this.challenges.delete(resetId);
    }
    return {
      valid: false,
      error:
        remaining > 0
          ? `Incorrect confirmation code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Incorrect confirmation code. Maximum attempts reached — please request a new email.',
    };
  }

  public consumeVerifiedChallenge(
    resetId: string,
    nowMs: number = Date.now()
  ): {
    valid: boolean;
    error?: string;
    account?: ServerResetAccountInfo;
  } {
    const ch = this.challenges.get(resetId);
    if (!ch || ch.used) {
      return { valid: false, error: 'Password reset session is invalid or has already been used.' };
    }
    if (nowMs > ch.expiresAtMs) {
      this.challenges.delete(resetId);
      return { valid: false, error: 'Verification session expired. Please send a new confirmation email.' };
    }
    if (!ch.verified) {
      return { valid: false, error: 'Email confirmation is required before resetting the password.' };
    }
    ch.used = true;
    ch.usedAtMs = nowMs;
    this.challenges.delete(resetId);
    return { valid: true, account: ch.account };
  }
}

const SCRYPT_KEY_LEN = 64;
const SIGNUP_USERNAME_PATTERN = /^[a-z0-9._-]+$/;
const SIGNUP_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESERVED_SIGNUP_USERNAMES = new Set([
  'admin',
  'administrator',
  'superadmin',
  'super_admin',
  'root',
  'system',
  'support',
  'sohel',
  'mizanur',
]);

/**
 * Hashes a password with a per-user random 16-byte salt using Node's built-in scrypt.
 */
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Constant-time verification of a password against a stored `scrypt$<salt>$<hash>` string.
 */
export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!password || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== SCRYPT_KEY_LEN * 2) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export interface ValidatedSignupData {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

export interface SignupValidationResult {
  valid: boolean;
  error?: string;
  data?: ValidatedSignupData;
}

/**
 * Validates public staff self-signup payloads on the server.
 * Ignores any client-supplied role/permissions; rejects reserved names and duplicates.
 */
export function validateSignupPayload(
  body: unknown,
  existingMembers: Array<{ username?: string; email?: string }>,
  reservedAliases: string[] = []
): SignupValidationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Invalid signup request payload.' };
  }

  const raw = body as Record<string, unknown>;
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const username = typeof raw.username === 'string' ? raw.username.trim().toLowerCase() : '';
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  const password = typeof raw.password === 'string' ? raw.password : '';
  const confirmPassword = typeof raw.confirmPassword === 'string' ? raw.confirmPassword : '';

  if (displayName.length < 2 || displayName.length > 80) {
    return { valid: false, error: 'Full name must be between 2 and 80 characters.' };
  }
  if (username.length < 3 || username.length > 32) {
    return { valid: false, error: 'Username must be between 3 and 32 characters.' };
  }
  if (!SIGNUP_USERNAME_PATTERN.test(username)) {
    return {
      valid: false,
      error: 'Username may only contain letters, numbers, dots, underscores, or hyphens.',
    };
  }
  if (!email || email.length > 120 || !SIGNUP_EMAIL_PATTERN.test(email)) {
    return { valid: false, error: 'Please enter a valid email address.' };
  }
  if (password.trim().length < 8 || password.length > 128) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (password !== confirmPassword) {
    return { valid: false, error: 'Password and confirm password do not match.' };
  }

  const reservedSet = new Set<string>(RESERVED_SIGNUP_USERNAMES);
  for (const alias of reservedAliases) {
    if (typeof alias === 'string' && alias.trim()) {
      reservedSet.add(alias.trim().toLowerCase());
    }
  }
  if (reservedSet.has(username) || reservedSet.has(email)) {
    return {
      valid: false,
      error: 'That username or email is reserved. Please choose another.',
    };
  }

  const duplicateUsername = existingMembers.find(
    (m) => typeof m.username === 'string' && m.username.trim().toLowerCase() === username
  );
  if (duplicateUsername) {
    return {
      valid: false,
      error: `Username "@${username}" is already registered. Please choose a different username.`,
    };
  }

  const duplicateEmail = existingMembers.find(
    (m) => typeof m.email === 'string' && m.email.trim().toLowerCase() === email
  );
  if (duplicateEmail) {
    return {
      valid: false,
      error: 'An account with this email address already exists. Try signing in instead.',
    };
  }

  return {
    valid: true,
    data: {
      displayName,
      username,
      email,
      password,
    },
  };
}

/**
 * Simple in-memory sliding-window rate limiter to protect public auth endpoints from abuse.
 */
export class SignupRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number = 10, windowMs: number = 15 * 60 * 1000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public allow(clientKey: string, nowMs: number = Date.now()): boolean {
    const key = clientKey || 'unknown';
    const cutoff = nowMs - this.windowMs;
    const prev = (this.hits.get(key) || []).filter((ts) => ts > cutoff);
    if (prev.length >= this.maxRequests) {
      this.hits.set(key, prev);
      return false;
    }
    prev.push(nowMs);
    this.hits.set(key, prev);
    return true;
  }
}



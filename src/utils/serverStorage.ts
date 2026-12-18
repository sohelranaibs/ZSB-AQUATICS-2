import type { AuthUser, CompanyProfile, PaymentRecord, PurchaseRecord, SupplierCreditRecord } from '../types/index.ts';
import type { AuthVerificationResult } from './auditLogger.ts';
import type { SupplierPortalSession } from './supplierPortal.ts';

export interface ServerStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
}

export interface PublicBrandingPayload {
  companyName?: string;
  logoUrl?: string;
  address?: string;
  mobiles?: string[];
  email?: string;
  website?: string;
  managingPartner?: string;
  partner?: string;
}

export interface SupplierServerLoginResult {
  valid: boolean;
  error?: string;
  session?: SupplierPortalSession;
  purchases?: PurchaseRecord[];
  payments?: PaymentRecord[];
  supplierCredits?: SupplierCreditRecord[];
  companyProfile?: Partial<CompanyProfile>;
}

const memoryEntries = new Map<string, string>();
const pendingSets = new Map<string, string>();
const pendingRemoves = new Set<string>();

let inMemorySessionToken: string | null = null;
let currentServerUser: AuthUser | null = null;
let currentSuperAdminVerified = false;
let publicBranding: PublicBrandingPayload | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightFlush: Promise<boolean> | null = null;
let listenersBound = false;

const authChangeListeners = new Set<() => void>();
const syncErrorListeners = new Set<(message: string) => void>();

function notifyAuthChange(): void {
  authChangeListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber error
    }
  });
}

function notifySyncError(message: string): void {
  syncErrorListeners.forEach((cb) => {
    try {
      cb(message);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function subscribeServerAuthChange(listener: () => void): () => void {
  authChangeListeners.add(listener);
  return () => {
    authChangeListeners.delete(listener);
  };
}

export function subscribeServerSyncError(listener: (message: string) => void): () => void {
  syncErrorListeners.add(listener);
  return () => {
    syncErrorListeners.delete(listener);
  };
}

function buildAuthHeaders(includeJsonContentType: boolean = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ZSB-Server-Store',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemorySessionToken) {
    headers['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  return headers;
}

/**
 * Flushes any pending set/remove mutations immediately to the server (`POST /api/storage/batch`).
 */
export async function flushPendingServerWrites(useKeepalive: boolean = false): Promise<boolean> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (pendingSets.size === 0 && pendingRemoves.size === 0) {
    return true;
  }

  if (typeof fetch === 'undefined') {
    pendingSets.clear();
    pendingRemoves.clear();
    return true;
  }

  // Only flush to server when authenticated
  if (!currentServerUser && !inMemorySessionToken) {
    return false;
  }

  const batchSet: Record<string, string> = {};
  for (const [k, v] of pendingSets.entries()) {
    batchSet[k] = v;
  }
  const batchRemove = Array.from(pendingRemoves.values());

  pendingSets.clear();
  pendingRemoves.clear();

  const runFlush = async (): Promise<boolean> => {
    try {
      const response = await fetch('/api/storage/batch', {
        method: 'POST',
        credentials: 'include',
        keepalive: useKeepalive,
        headers: buildAuthHeaders(true),
        body: JSON.stringify({
          set: Object.keys(batchSet).length > 0 ? batchSet : undefined,
          remove: batchRemove.length > 0 ? batchRemove : undefined,
        }),
      });
      if (!response.ok) {
        // Re-queue failed writes if user is still authenticated
        if (currentServerUser && response.status >= 500) {
          for (const [k, v] of Object.entries(batchSet)) {
            if (!pendingSets.has(k) && !pendingRemoves.has(k)) {
              pendingSets.set(k, v);
            }
          }
          for (const k of batchRemove) {
            if (!pendingSets.has(k)) {
              pendingRemoves.add(k);
            }
          }
        }
        if (response.status !== 401) {
          notifySyncError(`Server save failed (HTTP ${response.status}).`);
        }
        return false;
      }
      return true;
    } catch {
      if (currentServerUser) {
        for (const [k, v] of Object.entries(batchSet)) {
          if (!pendingSets.has(k) && !pendingRemoves.has(k)) {
            pendingSets.set(k, v);
          }
        }
        for (const k of batchRemove) {
          if (!pendingSets.has(k)) {
            pendingRemoves.add(k);
          }
        }
      }
      notifySyncError('Unable to reach server to save changes.');
      return false;
    }
  };

  const prev = inFlightFlush || Promise.resolve(true);
  const next = prev.then(() => runFlush());
  inFlightFlush = next;
  return next;
}

function scheduleServerFlush(): void {
  if (typeof window === 'undefined') return;
  if (!currentServerUser && !inMemorySessionToken) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPendingServerWrites(false);
  }, 60);
}

function bindLifecycleFlushListeners(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;

  const flushOnHide = () => {
    if (pendingSets.size > 0 || pendingRemoves.size > 0) {
      void flushPendingServerWrites(true);
    }
  };

  window.addEventListener('pagehide', flushOnHide);
  window.addEventListener('beforeunload', flushOnHide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushOnHide();
    }
  });
}

/**
 * Fetches all persisted key-value entries from the server into the in-memory store.
 */
export async function hydrateServerStorageFromServer(): Promise<boolean> {
  if (typeof fetch === 'undefined') return false;
  try {
    const response = await fetch('/api/storage/bootstrap', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: buildAuthHeaders(false),
    });
    if (!response.ok) return false;
    const payload = (await response.json()) as {
      entries?: Record<string, string>;
    };
    memoryEntries.clear();
    pendingSets.clear();
    pendingRemoves.clear();
    if (payload && payload.entries && typeof payload.entries === 'object') {
      for (const [k, v] of Object.entries(payload.entries)) {
        if (typeof v === 'string') {
          memoryEntries.set(k, v);
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs once before mounting React in `src/main.tsx`.
 * Checks for an active server session (HttpOnly cookie), loads public branding,
 * and hydrates the in-memory server store when authenticated.
 * Never reads or writes browser localStorage, sessionStorage, or IndexedDB.
 */
export async function bootstrapServerClient(): Promise<void> {
  bindLifecycleFlushListeners();
  if (typeof fetch === 'undefined') return;

  try {
    const [brandingRes, sessionRes] = await Promise.all([
      fetch('/api/public/branding', { credentials: 'include', cache: 'no-store' }).catch(() => null),
      fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' }).catch(() => null),
    ]);

    if (brandingRes && brandingRes.ok) {
      const b = (await brandingRes.json()) as { branding?: PublicBrandingPayload };
      if (b?.branding) {
        publicBranding = b.branding;
      }
    }

    if (sessionRes && sessionRes.ok) {
      const s = (await sessionRes.json()) as {
        authenticated?: boolean;
        user?: AuthUser | null;
        superAdminVerified?: boolean;
      };
      if (s?.authenticated && s.user) {
        currentServerUser = s.user;
        currentSuperAdminVerified = Boolean(s.superAdminVerified);
        await hydrateServerStorageFromServer();
      } else {
        currentServerUser = null;
        currentSuperAdminVerified = false;
        memoryEntries.clear();
      }
    }
  } catch {
    // Keep clean unauthenticated defaults if server is unreachable during boot
  }
}

export async function loginWithServer(
  usernameOrEmail: string,
  password: string
): Promise<AuthVerificationResult> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server authentication is unavailable in this environment.' };
  }
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify({ usernameOrEmail, password }),
    });
    const payload = (await response.json()) as {
      valid?: boolean;
      error?: string;
      user?: AuthUser;
      token?: string;
    };
    if (!response.ok || !payload.valid || !payload.user) {
      return {
        valid: false,
        error: payload.error || 'Authentication failed. Please check your credentials.',
      };
    }

    inMemorySessionToken = typeof payload.token === 'string' ? payload.token : null;
    currentServerUser = payload.user;
    currentSuperAdminVerified = false;
    await hydrateServerStorageFromServer();
    notifyAuthChange();

    return {
      valid: true,
      user: payload.user,
    };
  } catch {
    return {
      valid: false,
      error: 'Unable to connect to server for login. Please try again.',
    };
  }
}

export interface StaffSignupPayload {
  displayName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export async function signupWithServer(
  input: StaffSignupPayload
): Promise<AuthVerificationResult> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server registration is unavailable in this environment.' };
  }
  try {
    const response = await fetch('/api/auth/signup', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify(input),
    });
    const payload = (await response.json()) as {
      valid?: boolean;
      error?: string;
      user?: AuthUser;
      token?: string;
    };
    if (!response.ok || !payload.valid || !payload.user) {
      return {
        valid: false,
        error: payload.error || 'Registration failed. Please check your details and try again.',
      };
    }

    inMemorySessionToken = typeof payload.token === 'string' ? payload.token : null;
    currentServerUser = payload.user;
    currentSuperAdminVerified = false;
    await hydrateServerStorageFromServer();
    notifyAuthChange();

    return {
      valid: true,
      user: payload.user,
    };
  } catch {
    return {
      valid: false,
      error: 'Unable to connect to server to create your account. Please try again.',
    };
  }
}

export async function logoutFromServer(): Promise<void> {
  await flushPendingServerWrites(false);
  if (typeof fetch !== 'undefined') {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(false),
      });
    } catch {
      // Ignore network errors during logout
    }
  }
  inMemorySessionToken = null;
  currentServerUser = null;
  currentSuperAdminVerified = false;
  memoryEntries.clear();
  pendingSets.clear();
  pendingRemoves.clear();
  notifyAuthChange();
}

export async function verifySuperAdminOnServer(
  password: string
): Promise<{ valid: boolean; error?: string }> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server verification unavailable.' };
  }
  try {
    const response = await fetch('/api/auth/super-admin-verify', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(true),
      body: JSON.stringify({ password }),
    });
    const payload = (await response.json()) as { valid?: boolean; error?: string };
    if (response.ok && payload.valid) {
      currentSuperAdminVerified = true;
      return { valid: true };
    }
    return {
      valid: false,
      error: payload.error || 'Access Denied: Invalid Super Admin password.',
    };
  } catch {
    return { valid: false, error: 'Unable to reach server for Super Admin verification.' };
  }
}

export async function lockSuperAdminOnServer(): Promise<void> {
  currentSuperAdminVerified = false;
  if (typeof fetch !== 'undefined') {
    try {
      await fetch('/api/auth/super-admin-lock', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(false),
      });
    } catch {
      // Ignore
    }
  }
}

export async function loginSupplierOnServer(
  supplierName: string,
  password: string
): Promise<SupplierServerLoginResult> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server authentication unavailable.' };
  }
  try {
    const response = await fetch('/api/auth/supplier-login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify({ supplierName, password }),
    });
    const payload = (await response.json()) as SupplierServerLoginResult;
    if (!response.ok || !payload.valid) {
      return {
        valid: false,
        error: payload.error || 'Invalid supplier name or password.',
      };
    }
    return payload;
  } catch {
    return {
      valid: false,
      error: 'Unable to connect to server to verify supplier credentials.',
    };
  }
}

export interface ServerPasswordResetRequestResult {
  ok: boolean;
  error?: string;
  request?: {
    id: string;
    account: {
      accountKey: string;
      username: string;
      displayName: string;
      email: string;
      role: string;
      isRootAdmin: boolean;
      source: 'team_member' | 'default_admin';
    };
    code: string;
    confirmToken: string;
    createdAtMs: number;
    expiresAtMs: number;
    verified: boolean;
    used: boolean;
    attempts: number;
    maxAttempts: number;
    deliveryMode: 'smtp_email' | 'confirmation_inbox';
    messageId: string;
  };
}

export async function requestServerPasswordReset(
  identifier: string,
  origin: string
): Promise<ServerPasswordResetRequestResult> {
  if (typeof fetch === 'undefined') {
    return { ok: false, error: 'Server password reset is unavailable in this environment.' };
  }
  try {
    const response = await fetch('/api/auth/password-reset/request', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify({ identifier, origin }),
    });
    const payload = (await response.json()) as ServerPasswordResetRequestResult;
    if (!response.ok || !payload.ok || !payload.request) {
      return {
        ok: false,
        error: payload.error || 'No registered account matches that email or username.',
      };
    }
    return payload;
  } catch {
    return {
      ok: false,
      error: 'Unable to reach the server to send reset confirmation. Please try again.',
    };
  }
}

export async function verifyServerPasswordReset(
  resetId: string,
  input: { code?: string; token?: string }
): Promise<{ valid: boolean; error?: string; verifiedAtMs?: number; attempts?: number }> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server verification is unavailable.' };
  }
  try {
    const response = await fetch('/api/auth/password-reset/verify', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify({ resetId, code: input.code, token: input.token }),
    });
    const payload = (await response.json()) as {
      valid?: boolean;
      error?: string;
      verifiedAtMs?: number;
      attempts?: number;
    };
    if (!response.ok || !payload.valid) {
      return {
        valid: false,
        error: payload.error || 'Email confirmation verification failed.',
        attempts: payload.attempts,
      };
    }
    return {
      valid: true,
      verifiedAtMs: payload.verifiedAtMs,
      attempts: payload.attempts,
    };
  } catch {
    return {
      valid: false,
      error: 'Unable to reach the server to verify your confirmation code.',
    };
  }
}

export async function completeServerPasswordReset(
  resetId: string,
  newPassword: string,
  confirmPassword: string
): Promise<{ valid: boolean; error?: string }> {
  if (typeof fetch === 'undefined') {
    return { valid: false, error: 'Server password reset is unavailable.' };
  }
  try {
    const response = await fetch('/api/auth/password-reset/complete', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ZSB-Server-Store',
      },
      body: JSON.stringify({ resetId, newPassword, confirmPassword }),
    });
    const payload = (await response.json()) as { valid?: boolean; error?: string };
    if (!response.ok || !payload.valid) {
      return {
        valid: false,
        error: payload.error || 'Failed to save new password on the server.',
      };
    }
    // If the user is currently logged in, refresh server-hydrated mirror immediately
    if (currentServerUser || inMemorySessionToken) {
      await hydrateServerStorageFromServer();
    }
    return { valid: true };
  } catch {
    return {
      valid: false,
      error: 'Unable to reach the server to complete password reset.',
    };
  }
}

export function getInitialServerUser(): AuthUser | null {
  return currentServerUser;
}

export function getServerSuperAdminVerified(): boolean {
  return currentSuperAdminVerified;
}

export function getInitialPublicBranding(): PublicBrandingPayload | null {
  return publicBranding;
}

/**
 * Drop-in server-backed storage adapter that replaces `window.localStorage`.
 * All reads are served synchronously from the server-hydrated memory mirror,
 * and all writes persist directly to the Express server (`/api/storage/batch`).
 */
export const serverStorage: ServerStorageLike = {
  getItem(key: string): string | null {
    return memoryEntries.has(key) ? (memoryEntries.get(key) as string) : null;
  },
  setItem(key: string, value: string): void {
    const strValue = String(value);
    const existing = memoryEntries.get(key);
    if (existing === strValue) return;
    memoryEntries.set(key, strValue);
    pendingRemoves.delete(key);
    pendingSets.set(key, strValue);
    scheduleServerFlush();
  },
  removeItem(key: string): void {
    if (!memoryEntries.has(key) && !pendingSets.has(key)) return;
    memoryEntries.delete(key);
    pendingSets.delete(key);
    pendingRemoves.add(key);
    scheduleServerFlush();
  },
  clear(): void {
    const keys = Array.from(memoryEntries.keys());
    memoryEntries.clear();
    pendingSets.clear();
    keys.forEach((k) => pendingRemoves.add(k));
    scheduleServerFlush();
  },
};

/**
 * Test helper to inspect or seed the in-memory store in unit tests without network calls.
 */
export function __resetServerStorageForTests(initialEntries?: Record<string, string>): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  memoryEntries.clear();
  pendingSets.clear();
  pendingRemoves.clear();
  inMemorySessionToken = null;
  currentServerUser = null;
  currentSuperAdminVerified = false;
  if (initialEntries) {
    for (const [k, v] of Object.entries(initialEntries)) {
      memoryEntries.set(k, v);
    }
  }
}

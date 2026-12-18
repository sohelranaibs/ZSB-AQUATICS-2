import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import {
  buildPartnerAlertEmailContent,
  validatePartnerAlertPayload,
} from './src/utils/partnerNotifications.ts';
import type { PartnerAlertEmailPayload } from './src/utils/partnerNotifications.ts';
import {
  AUTH_PASSWORD_HASHES_STORAGE_KEY,
  SESSION_COOKIE_NAME,
  ServerKeyValueStore,
  ServerPasswordResetManager,
  ServerSessionManager,
  SignupRateLimiter,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPasswordScrypt,
  isServerInternalStorageKey,
  isValidCsrfHeaderCheck,
  parseCookieHeader,
  validateBatchPayload,
  validateSignupPayload,
  validateStorageKey,
  validateStorageValue,
  verifyPasswordScrypt,
} from './server/serverStore.ts';
import {
  DEFAULT_ADMIN_ACCOUNTS,
  authenticateUser,
  createAuditLogEntry,
} from './src/utils/auditLogger.ts';
import {
  DEFAULT_SUPER_ADMIN_PASSWORD,
  verifySuperAdminPassword,
} from './src/utils/superAdminAuth.ts';
import {
  DEFAULT_TEAM_MEMBERS,
  ROLE_PERMISSIONS,
  TEAM_MEMBERS_STORAGE_KEY,
  type TeamMember,
} from './src/utils/administration.ts';
import {
  applyResetPasswordToTeamMembers,
  findRegisteredAccountByIdentifier,
  validatePasswordResetNewPassword,
} from './src/utils/passwordReset.ts';
import {
  SUPPLIER_PORTAL_CREDENTIALS_STORAGE_KEY,
  type SupplierPortalCredential,
  normalizeSupplierPortalName as normalizeSupplierKey,
  authenticateSupplierPortal as verifySupplierPortalCredentialMatch,
} from './src/utils/supplierPortal.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVER_DATA_DIR = path.resolve(__dirname, 'server-data');
const serverStore = new ServerKeyValueStore(SERVER_DATA_DIR, 'zsb-app-store.json');
const sessionManager = new ServerSessionManager(SERVER_DATA_DIR, 'zsb-sessions.json');
const passwordResetManager = new ServerPasswordResetManager();
const signupRateLimiter = new SignupRateLimiter(10, 15 * 60 * 1000);

function getServerPasswordHashes(): Record<string, string> {
  const raw = serverStore.get(AUTH_PASSWORD_HASHES_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k.toLowerCase()] = v;
      }
      return out;
    }
  } catch {
    // Ignore corrupt map
  }
  return {};
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = '0.0.0.0';

app.set('trust proxy', 1);
app.use(express.json({ limit: '50mb' }));

function isRequestHttps(req: express.Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return req.secure || forwardedProto === 'https';
}

function extractSessionToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

function requireStaffSession(req: express.Request, res: express.Response) {
  const token = extractSessionToken(req);
  const session = sessionManager.getSession(token);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return null;
  }
  return session;
}

function requireCsrfOnMutation(req: express.Request, res: express.Response): boolean {
  const ok = isValidCsrfHeaderCheck({
    authorization: req.headers.authorization,
    xRequestedWith: typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'] : undefined,
    origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    host: typeof req.headers.host === 'string' ? req.headers.host : undefined,
    xForwardedHost: typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined,
  });
  if (!ok) {
    res.status(403).json({ ok: false, error: 'Cross-site mutation blocked.' });
    return false;
  }
  return true;
}

function getServerTeamMembers(): unknown[] | undefined {
  const raw = serverStore.get('zsb_team_members_v1');
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function getServerSuperAdminPassword(): string {
  const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (envPass) return envPass;
  const saved = serverStore.get('zsb_super_admin_password_v1');
  if (saved && saved.trim().length > 0) return saved.trim();
  return DEFAULT_SUPER_ADMIN_PASSWORD;
}

// Health check endpoints for Cloud Run and container liveness probes
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', storageMode: 'server_only', timestamp: new Date().toISOString() });
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', storageMode: 'server_only', timestamp: new Date().toISOString() });
});

// Public non-sensitive company branding for the login screen
app.get('/api/public/branding', (_req, res) => {
  let branding: Record<string, unknown> = {};
  const rawProfile = serverStore.get('zsb_company_profile_v1');
  if (rawProfile) {
    try {
      const parsed = JSON.parse(rawProfile) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        branding = {
          companyName: typeof parsed.companyName === 'string' ? parsed.companyName : undefined,
          logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl : undefined,
          address: typeof parsed.address === 'string' ? parsed.address : undefined,
          mobiles: Array.isArray(parsed.mobiles) ? parsed.mobiles : undefined,
          email: typeof parsed.email === 'string' ? parsed.email : undefined,
          website: typeof parsed.website === 'string' ? parsed.website : undefined,
          managingPartner: typeof parsed.managingPartner === 'string' ? parsed.managingPartner : undefined,
          partner: typeof parsed.partner === 'string' ? parsed.partner : undefined,
        };
      }
    } catch {
      // Fallback to default branding
    }
  }
  res.status(200).json({ ok: true, branding });
});

// Server-side authentication session check
app.get('/api/auth/session', (req, res) => {
  const session = sessionManager.getSession(extractSessionToken(req));
  if (!session) {
    res.status(200).json({ authenticated: false, user: null, superAdminVerified: false });
    return;
  }
  res.status(200).json({
    authenticated: true,
    user: session.user,
    superAdminVerified: session.superAdminVerified,
  });
});

// Server-side staff login (verifies scrypt hash-backed users first, then falls back to legacy/root accounts)
app.post('/api/auth/login', async (req, res) => {
  const body = (req.body || {}) as { usernameOrEmail?: unknown; password?: unknown };
  const usernameOrEmail = typeof body.usernameOrEmail === 'string' ? body.usernameOrEmail : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const cleanIdentifier = usernameOrEmail.trim().toLowerCase();

  const teamMembers = (getServerTeamMembers() as TeamMember[] | undefined) ?? DEFAULT_TEAM_MEMBERS;
  const passwordHashes = getServerPasswordHashes();
  const matchedMember = cleanIdentifier
    ? teamMembers.find(
        (m) =>
          (typeof m.username === 'string' && m.username.trim().toLowerCase() === cleanIdentifier) ||
          (typeof m.email === 'string' && m.email.trim().toLowerCase() === cleanIdentifier)
      )
    : undefined;

  if (matchedMember) {
    const hashKey = matchedMember.username.trim().toLowerCase();
    const storedHash = passwordHashes[hashKey];
    if (storedHash) {
      if (matchedMember.status === 'suspended') {
        res.status(401).json({
          valid: false,
          error: `Account "@${matchedMember.username}" is currently suspended. Please contact Super Admin.`,
        });
        return;
      }
      if (!password || !verifyPasswordScrypt(password, storedHash)) {
        res.status(401).json({
          valid: false,
          error: 'Invalid password. Please verify your account credentials.',
        });
        return;
      }

      const authUser = {
        username: matchedMember.username,
        displayName: matchedMember.displayName,
        role: matchedMember.role,
        email: matchedMember.email,
        loginAt: new Date().toISOString(),
      };
      const session = await sessionManager.createSession(authUser);
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(session.token, { isSecure: isRequestHttps(req) })
      );
      res.status(200).json({
        valid: true,
        user: session.user,
        token: session.token,
      });
      return;
    }
  }

  const verification = authenticateUser(
    usernameOrEmail,
    password,
    getServerSuperAdminPassword(),
    new Date().toISOString(),
    teamMembers
  );

  if (!verification.valid || !verification.user) {
    res.status(401).json({
      valid: false,
      error: verification.error || 'Authentication failed. Please check your credentials.',
    });
    return;
  }

  const session = await sessionManager.createSession(verification.user);
  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(session.token, { isSecure: isRequestHttps(req) })
  );
  res.status(200).json({
    valid: true,
    user: session.user,
    token: session.token,
  });
});

// Server-side staff self-signup (least-privilege Read Only role, scrypt-hashed password stored server-only)
app.post('/api/auth/signup', async (req, res) => {
  if (!requireCsrfOnMutation(req, res)) return;

  const clientIp =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.ip) || 'unknown';
  if (!signupRateLimiter.allow(clientIp)) {
    res.status(429).json({
      valid: false,
      error: 'Too many signup attempts. Please wait a few minutes and try again.',
    });
    return;
  }

  const currentMembers =
    (getServerTeamMembers() as TeamMember[] | undefined) ?? DEFAULT_TEAM_MEMBERS;
  const reservedAliases = DEFAULT_ADMIN_ACCOUNTS.flatMap((acc) => [
    acc.username,
    acc.email,
    ...acc.aliases,
  ]);

  const checked = validateSignupPayload(req.body, currentMembers, reservedAliases);
  if (!checked.valid || !checked.data) {
    res.status(400).json({
      valid: false,
      error: checked.error || 'Invalid signup information.',
    });
    return;
  }

  const { displayName, username, email, password } = checked.data;
  const nowIso = new Date().toISOString();

  try {
    // Strictly assign least-privileged role on self-signup; Super Admin may upgrade role later
    const newMember: TeamMember = {
      id: `team-signup-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      displayName,
      username,
      email,
      role: 'Read Only',
      status: 'active',
      permissions: [...ROLE_PERMISSIONS['Read Only']],
      createdAt: nowIso,
      lastLogin: nowIso,
      isRoot: false,
    };

    const nextMembers = [...currentMembers, newMember];
    const nextHashes = {
      ...getServerPasswordHashes(),
      [username]: hashPasswordScrypt(password),
    };

    let existingLogs: unknown[] = [];
    const rawLogs = serverStore.get('zsb_audit_logs_v1');
    if (rawLogs) {
      try {
        const parsed = JSON.parse(rawLogs);
        if (Array.isArray(parsed)) existingLogs = parsed;
      } catch {
        existingLogs = [];
      }
    }

    const auditRecord = createAuditLogEntry({
      action: 'AUTH',
      module: 'Authentication',
      entityId: 'AUTH-SIGNUP',
      summary: `New staff account "@${username}" (${displayName}) registered via Sign Up portal`,
      details: `Email: ${email} · Initial Role: Read Only · Password securely hashed on server`,
      actor: `${displayName} (Read Only)`,
      timestamp: nowIso,
    });

    await serverStore.applyBatch(
      [
        [TEAM_MEMBERS_STORAGE_KEY, JSON.stringify(nextMembers)],
        [AUTH_PASSWORD_HASHES_STORAGE_KEY, JSON.stringify(nextHashes)],
        ['zsb_audit_logs_v1', JSON.stringify([auditRecord, ...existingLogs].slice(0, 1000))],
      ],
      []
    );

    const authUser = {
      username: newMember.username,
      displayName: newMember.displayName,
      role: newMember.role,
      email: newMember.email,
      loginAt: nowIso,
    };

    const session = await sessionManager.createSession(authUser);
    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(session.token, { isSecure: isRequestHttps(req) })
    );
    res.status(201).json({
      valid: true,
      user: session.user,
      token: session.token,
    });
  } catch (err) {
    res.status(500).json({
      valid: false,
      error: err instanceof Error ? err.message : 'Failed to create account on server.',
    });
  }
});

// Server-side logout
app.post('/api/auth/logout', async (req, res) => {
  const token = extractSessionToken(req);
  await sessionManager.revokeSession(token);
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isRequestHttps(req)));
  res.status(200).json({ ok: true });
});

// Server-side Super Admin elevation gate (replaces browser sessionStorage)
app.post('/api/auth/super-admin-verify', async (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;
  if (!requireCsrfOnMutation(req, res)) return;

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const check = verifySuperAdminPassword(password, getServerSuperAdminPassword());
  if (!check.valid) {
    res.status(401).json({ valid: false, error: check.error });
    return;
  }
  await sessionManager.setSuperAdminVerified(session.token, true);
  res.status(200).json({ valid: true });
});

app.post('/api/auth/super-admin-lock', async (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;
  if (!requireCsrfOnMutation(req, res)) return;

  await sessionManager.setSuperAdminVerified(session.token, false);
  res.status(200).json({ ok: true });
});

// Server-side Supplier Statement Portal login (returns only that supplier's scoped records)
app.post('/api/auth/supplier-login', async (req, res) => {
  const supplierName = typeof req.body?.supplierName === 'string' ? req.body.supplierName : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  let credentials: SupplierPortalCredential[] = [];
  const rawCreds = serverStore.get(SUPPLIER_PORTAL_CREDENTIALS_STORAGE_KEY);
  if (rawCreds) {
    try {
      const parsed = JSON.parse(rawCreds);
      if (Array.isArray(parsed)) credentials = parsed;
    } catch {
      credentials = [];
    }
  }

  const check = await verifySupplierPortalCredentialMatch(supplierName, password, credentials);
  if (!check.valid) {
    res.status(401).json({ valid: false, error: check.error });
    return;
  }

  const normalizedTarget = normalizeSupplierKey(check.session.supplierName);
  const parseArray = (key: string): any[] => {
    const raw = serverStore.get(key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const allPurchases = parseArray('zsb_purchases_v8');
  const allPayments = parseArray('zsb_payments_v8');
  const allCredits = parseArray('zsb_supplier_credits_v6');

  const scopedPurchases = allPurchases.filter(
    (p) => normalizeSupplierKey(p?.supplierName || p?.description || '') === normalizedTarget
  );
  const scopedPayments = allPayments.filter(
    (p) => normalizeSupplierKey(p?.supplierName || p?.partyName || p?.description || '') === normalizedTarget
  );
  const scopedCredits = allCredits.filter(
    (c) => normalizeSupplierKey(c?.supplierName || '') === normalizedTarget
  );

  let companyProfile: Record<string, unknown> | undefined;
  const rawProfile = serverStore.get('zsb_company_profile_v1');
  if (rawProfile) {
    try {
      const parsed = JSON.parse(rawProfile) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        companyProfile = {
          companyName: typeof parsed.companyName === 'string' ? parsed.companyName : undefined,
          logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl : undefined,
          address: typeof parsed.address === 'string' ? parsed.address : undefined,
          mobiles: Array.isArray(parsed.mobiles) ? parsed.mobiles : undefined,
          email: typeof parsed.email === 'string' ? parsed.email : undefined,
          website: typeof parsed.website === 'string' ? parsed.website : undefined,
          currency: typeof parsed.currency === 'string' ? parsed.currency : undefined,
          managingPartner: typeof parsed.managingPartner === 'string' ? parsed.managingPartner : undefined,
          partner: typeof parsed.partner === 'string' ? parsed.partner : undefined,
        };
      }
    } catch {
      companyProfile = undefined;
    }
  }

  res.status(200).json({
    valid: true,
    session: check.session,
    purchases: scopedPurchases,
    payments: scopedPayments,
    supplierCredits: scopedCredits,
    companyProfile,
  });
});

// Server-only datastore API endpoints (all authenticated; server-internal auth hashes excluded)
app.get('/api/storage/bootstrap', (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;

  const allEntries = serverStore.getAll();
  const safeEntries: Record<string, string> = {};
  for (const [k, v] of Object.entries(allEntries)) {
    if (!isServerInternalStorageKey(k)) {
      safeEntries[k] = v;
    }
  }

  res.status(200).json({
    ok: true,
    storageMode: 'server_only',
    updatedAt: serverStore.getUpdatedAt(),
    keyCount: Object.keys(safeEntries).length,
    entries: safeEntries,
  });
});

app.put('/api/storage/item', async (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;
  if (!requireCsrfOnMutation(req, res)) return;

  const key = req.body?.key;
  const value = req.body?.value;
  const keyCheck = validateStorageKey(key);
  if (!keyCheck.valid) {
    res.status(400).json({ ok: false, error: keyCheck.error });
    return;
  }
  if (isServerInternalStorageKey(key)) {
    res.status(403).json({ ok: false, error: 'Protected server key cannot be modified directly.' });
    return;
  }
  const valCheck = validateStorageValue(value);
  if (!valCheck.valid) {
    res.status(400).json({ ok: false, error: valCheck.error });
    return;
  }

  try {
    const updatedAt = await serverStore.set(key, value);
    res.status(200).json({ ok: true, updatedAt });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save item on server.',
    });
  }
});

app.post('/api/storage/batch', async (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;
  if (!requireCsrfOnMutation(req, res)) return;

  const validated = validateBatchPayload(req.body);
  if (!validated.valid) {
    res.status(400).json({ ok: false, error: validated.error });
    return;
  }
  if (
    validated.setEntries.some(([k]) => isServerInternalStorageKey(k)) ||
    validated.removeKeys.some((k) => isServerInternalStorageKey(k))
  ) {
    res.status(403).json({ ok: false, error: 'Protected server key cannot be modified directly.' });
    return;
  }

  try {
    const updatedAt = await serverStore.applyBatch(validated.setEntries, validated.removeKeys);
    res.status(200).json({
      ok: true,
      updatedAt,
      savedCount: validated.setEntries.length,
      removedCount: validated.removeKeys.length,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to persist batch on server.',
    });
  }
});

app.delete('/api/storage/item', async (req, res) => {
  const session = requireStaffSession(req, res);
  if (!session) return;
  if (!requireCsrfOnMutation(req, res)) return;

  const key = typeof req.query.key === 'string' ? req.query.key : req.body?.key;
  const keyCheck = validateStorageKey(key);
  if (!keyCheck.valid) {
    res.status(400).json({ ok: false, error: keyCheck.error });
    return;
  }
  if (isServerInternalStorageKey(key)) {
    res.status(403).json({ ok: false, error: 'Protected server key cannot be deleted directly.' });
    return;
  }

  try {
    const updatedAt = await serverStore.delete(key);
    res.status(200).json({ ok: true, updatedAt });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to remove item on server.',
    });
  }
});

// Server-backed Password Reset flow (works cleanly even when signed out, persisting directly to serverStore)
app.post('/api/auth/password-reset/request', async (req, res) => {
  if (!requireCsrfOnMutation(req, res)) return;

  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier : '';
  const originInput = typeof req.body?.origin === 'string' ? req.body.origin.trim() : '';

  const teamMembers = (getServerTeamMembers() as TeamMember[] | undefined) ?? DEFAULT_TEAM_MEMBERS;
  const lookup = findRegisteredAccountByIdentifier(identifier, teamMembers);
  if (!lookup.found || !lookup.account) {
    res.status(404).json({
      ok: false,
      error: lookup.error || 'No registered account matches that email or username.',
    });
    return;
  }

  const challenge = passwordResetManager.createChallenge(lookup.account, Date.now());
  const safeOrigin = /^https?:\/\/[^/\s]+$/i.test(originInput)
    ? originInput.replace(/\/+$/, '')
    : `${isRequestHttps(req) ? 'https' : 'http'}://${req.headers.host || 'localhost:3000'}`;
  const confirmUrl = `${safeOrigin}/?tab=forget_password&reset_token=${encodeURIComponent(
    challenge.confirmToken
  )}&reset_id=${encodeURIComponent(challenge.id)}`;

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress =
    process.env.EMAIL_FROM?.trim() || 'ZSB AQUATICS Security <no-reply@zsbaquatics.com>';
  let deliveryMode: 'smtp_email' | 'confirmation_inbox' = 'confirmation_inbox';
  let messageId = `zsb-reset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  if (resendApiKey) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [challenge.account.email],
          subject: 'ZSB AQUATICS — Password Reset Email Confirmation',
          html: `
            <div style="font-family: Arial, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; border: 1px solid #cbd8e6; border-radius: 12px; overflow: hidden;">
              <div style="background: #273e56; color: #ffffff; padding: 18px 24px;">
                <h2 style="margin: 0; color: #fbbf24; font-weight: 800;">ZSB AQUATICS</h2>
                <p style="margin: 4px 0 0; font-size: 13px; color: #e2e8f0;">Password Reset Email Confirmation</p>
              </div>
              <div style="padding: 24px;">
                <p style="margin: 0 0 12px;">Hello ${escapeHtmlText(challenge.account.displayName)},</p>
                <p style="margin: 0 0 16px;">We received a request to reset your ZSB AQUATICS account password. Use the confirmation code below to authorize the reset:</p>
                <div style="background: #f8fafc; border: 1px solid #cbd8e6; border-radius: 8px; padding: 14px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 6px; font-family: monospace;">
                  ${escapeHtmlText(challenge.code)}
                </div>
                <p style="margin: 16px 0 0; font-size: 13px;">Or confirm directly using this link: <a href="${escapeHtmlText(confirmUrl)}">${escapeHtmlText(confirmUrl)}</a></p>
                <p style="margin: 14px 0 0; font-size: 12px; color: #64748b;">Code expires at: ${escapeHtmlText(new Date(challenge.expiresAtMs).toISOString())}</p>
              </div>
            </div>
          `,
        }),
      });
      if (response.ok) {
        const result = (await response.json()) as { id?: string };
        deliveryMode = 'smtp_email';
        if (result.id) messageId = result.id;
      }
    } catch (err) {
      console.error('External email dispatch failed; falling back to confirmation inbox:', err);
    }
  }

  res.status(200).json({
    ok: true,
    request: {
      id: challenge.id,
      account: challenge.account,
      // Only expose preview code/token when external SMTP delivery is not active
      code: deliveryMode === 'smtp_email' ? '' : challenge.code,
      confirmToken: deliveryMode === 'smtp_email' ? '' : challenge.confirmToken,
      createdAtMs: challenge.createdAtMs,
      expiresAtMs: challenge.expiresAtMs,
      verified: false,
      used: false,
      attempts: 0,
      maxAttempts: challenge.maxAttempts,
      deliveryMode,
      messageId,
    },
  });
});

app.post('/api/auth/password-reset/verify', (req, res) => {
  if (!requireCsrfOnMutation(req, res)) return;

  const resetId = typeof req.body?.resetId === 'string' ? req.body.resetId.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code : undefined;
  const token = typeof req.body?.token === 'string' ? req.body.token : undefined;

  if (!resetId) {
    res.status(400).json({ valid: false, error: 'Missing password reset session ID.' });
    return;
  }

  const result = passwordResetManager.verifyChallenge(resetId, { code, token }, Date.now());
  if (!result.valid || !result.challenge) {
    res.status(400).json({ valid: false, error: result.error || 'Verification failed.' });
    return;
  }

  res.status(200).json({
    valid: true,
    verifiedAtMs: result.challenge.verifiedAtMs,
    attempts: result.challenge.attempts,
  });
});

app.post('/api/auth/password-reset/complete', async (req, res) => {
  if (!requireCsrfOnMutation(req, res)) return;

  const resetId = typeof req.body?.resetId === 'string' ? req.body.resetId.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

  if (!resetId) {
    res.status(400).json({ valid: false, error: 'Missing password reset session ID.' });
    return;
  }

  const pwdCheck = validatePasswordResetNewPassword(newPassword, confirmPassword);
  if (!pwdCheck.valid || !pwdCheck.normalizedPassword) {
    res.status(400).json({ valid: false, error: pwdCheck.error || 'Invalid password.' });
    return;
  }

  const consumed = passwordResetManager.consumeVerifiedChallenge(resetId, Date.now());
  if (!consumed.valid || !consumed.account) {
    res.status(400).json({
      valid: false,
      error: consumed.error || 'Email confirmation is required before resetting the password.',
    });
    return;
  }

  try {
    const currentMembers =
      (getServerTeamMembers() as TeamMember[] | undefined) ?? DEFAULT_TEAM_MEMBERS;
    const applied = applyResetPasswordToTeamMembers(
      currentMembers,
      consumed.account,
      pwdCheck.normalizedPassword
    );

    const existingHashes = getServerPasswordHashes();
    const resetHashKey = consumed.account.username.trim().toLowerCase();
    const isHashBackedAccount = Boolean(existingHashes[resetHashKey]);
    const finalUpdatedMembers = isHashBackedAccount
      ? applied.updatedMembers.map((m) =>
          m.username.trim().toLowerCase() === resetHashKey
            ? { ...m, password: undefined }
            : m
        )
      : applied.updatedMembers;

    const setEntries: Array<[string, string]> = [
      [TEAM_MEMBERS_STORAGE_KEY, JSON.stringify(finalUpdatedMembers)],
    ];

    if (isHashBackedAccount) {
      setEntries.push([
        AUTH_PASSWORD_HASHES_STORAGE_KEY,
        JSON.stringify({
          ...existingHashes,
          [resetHashKey]: hashPasswordScrypt(pwdCheck.normalizedPassword),
        }),
      ]);
    }

    if (applied.shouldUpdateSuperAdminPassword) {
      setEntries.push(['zsb_super_admin_password_v1', pwdCheck.normalizedPassword]);
    }

    // Record server-side audit log entry for the reset
    let existingLogs: unknown[] = [];
    const rawLogs = serverStore.get('zsb_audit_logs_v1');
    if (rawLogs) {
      try {
        const parsed = JSON.parse(rawLogs);
        if (Array.isArray(parsed)) existingLogs = parsed;
      } catch {
        existingLogs = [];
      }
    }
    const auditRecord = createAuditLogEntry({
      action: 'AUTH',
      module: 'Authentication',
      entityId: 'FORGET-PASSWORD-RESET',
      summary: `Password reset via Email Confirmation for "${consumed.account.displayName}" (${consumed.account.email})`,
      details: `Account: @${consumed.account.username} · Saved directly to server`,
      actor: `${consumed.account.displayName} (${consumed.account.role})`,
    });
    setEntries.push([
      'zsb_audit_logs_v1',
      JSON.stringify([auditRecord, ...existingLogs].slice(0, 1000)),
    ]);

    await serverStore.applyBatch(setEntries, []);

    res.status(200).json({
      valid: true,
      account: consumed.account,
    });
  } catch (err) {
    res.status(500).json({
      valid: false,
      error: err instanceof Error ? err.message : 'Failed to save new password on server.',
    });
  }
});

interface ResetConfirmationEmailPayload {
  email?: string;
  displayName?: string;
  username?: string;
  code?: string;
  confirmToken?: string;
  confirmUrl?: string;
  expiresAtIso?: string;
}

app.post('/api/auth/send-reset-confirmation', async (req, res) => {
  const body = (req.body || {}) as ResetConfirmationEmailPayload;
  const recipientEmail = typeof body.email === 'string' ? body.email.trim() : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : 'Administrator';
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const confirmUrl = typeof body.confirmUrl === 'string' ? body.confirmUrl.trim() : '';
  const expiresAtIso = typeof body.expiresAtIso === 'string' ? body.expiresAtIso.trim() : '';

  if (!recipientEmail || !recipientEmail.includes('@') || !code) {
    res.status(400).json({
      ok: false,
      error: 'Valid recipient email and confirmation code are required.',
    });
    return;
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress =
    process.env.EMAIL_FROM?.trim() || 'ZSB AQUATICS Security <no-reply@zsbaquatics.com>';
  const messageId = `zsb-mail-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const sentAt = new Date().toISOString();

  if (resendApiKey) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipientEmail],
          subject: 'ZSB AQUATICS — Password Reset Email Confirmation',
          html: `
            <div style="font-family: Arial, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; border: 1px solid #cbd8e6; border-radius: 12px; overflow: hidden;">
              <div style="background: #273e56; color: #ffffff; padding: 18px 24px;">
                <h2 style="margin: 0; color: #fbbf24; font-weight: 800;">ZSB AQUATICS</h2>
                <p style="margin: 4px 0 0; font-size: 13px; color: #e2e8f0;">Password Reset Email Confirmation</p>
              </div>
              <div style="padding: 24px;">
                <p style="margin: 0 0 12px;">Hello ${displayName},</p>
                <p style="margin: 0 0 16px;">We received a request to reset your ZSB AQUATICS account password. Use the confirmation code below to authorize the reset:</p>
                <div style="background: #f8fafc; border: 1px solid #cbd8e6; border-radius: 8px; padding: 14px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 6px; font-family: monospace;">
                  ${code}
                </div>
                ${confirmUrl ? `<p style="margin: 16px 0 0; font-size: 13px;">Or confirm directly using this link: <a href="${confirmUrl}">${confirmUrl}</a></p>` : ''}
                ${expiresAtIso ? `<p style="margin: 14px 0 0; font-size: 12px; color: #64748b;">Code expires at: ${expiresAtIso}</p>` : ''}
              </div>
            </div>
          `,
        }),
      });

      if (response.ok) {
        const result = (await response.json()) as { id?: string };
        res.status(200).json({
          ok: true,
          mode: 'smtp_email',
          messageId: result.id || messageId,
          deliveredTo: recipientEmail,
          sentAt,
        });
        return;
      }
    } catch (err) {
      console.error('External email dispatch failed; falling back to local confirmation dispatch:', err);
    }
  }

  res.status(200).json({
    ok: true,
    mode: 'confirmation_inbox',
    messageId,
    deliveredTo: recipientEmail,
    sentAt,
  });
});

app.post('/api/notifications/partner-alert', async (req, res) => {
  const validation = validatePartnerAlertPayload(req.body);
  if (!validation.valid) {
    res.status(400).json({
      ok: false,
      error: validation.error || 'Invalid partner alert email payload.',
    });
    return;
  }

  const payload: PartnerAlertEmailPayload = {
    ...(req.body as PartnerAlertEmailPayload),
    recipients: validation.cleanRecipients,
  };

  const { subject, html, text } = buildPartnerAlertEmailContent(payload);
  const recipientEmails = validation.cleanRecipients.map((r) => r.email);

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress =
    process.env.EMAIL_FROM?.trim() || 'ZSB AQUATICS Security <no-reply@zsbaquatics.com>';
  const fallbackMessageId = `zsb-alert-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const sentAt = new Date().toISOString();

  if (resendApiKey) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: recipientEmails,
          subject,
          html,
          text,
        }),
      });

      if (response.ok) {
        const result = (await response.json()) as { id?: string };
        res.status(200).json({
          ok: true,
          mode: 'resend_email',
          provider: 'resend',
          messageId: result.id || fallbackMessageId,
          deliveredTo: recipientEmails,
          subject,
          sentAt,
        });
        return;
      }

      const errText = await response.text().catch(() => '');
      console.error(
        `Resend API returned HTTP ${response.status} for partner alert:`,
        errText
      );
      res.status(200).json({
        ok: true,
        mode: 'resend_error_fallback',
        provider: 'resend',
        errorDetail: `Resend API HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
        messageId: fallbackMessageId,
        deliveredTo: recipientEmails,
        subject,
        sentAt,
      });
      return;
    } catch (err) {
      console.error('Resend partner alert dispatch failed:', err);
      res.status(200).json({
        ok: true,
        mode: 'resend_error_fallback',
        provider: 'resend',
        errorDetail: err instanceof Error ? err.message : 'Network error calling Resend API',
        messageId: fallbackMessageId,
        deliveredTo: recipientEmails,
        subject,
        sentAt,
      });
      return;
    }
  }

  res.status(200).json({
    ok: true,
    mode: 'local_dispatch',
    provider: 'resend_unconfigured',
    messageId: fallbackMessageId,
    deliveredTo: recipientEmails,
    subject,
    sentAt,
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');
  const indexPath = path.resolve(distPath, 'index.html');
  const httpServer = http.createServer(app);

  let servedByVite = false;
  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const isHmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          port: PORT,
          ws: { server: httpServer },
          hmr: isHmrDisabled ? false : { server: httpServer },
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      servedByVite = true;
    } catch (viteErr) {
      if (!fs.existsSync(indexPath)) {
        throw viteErr;
      }
      console.warn('Vite dev server unavailable; falling back to static dist/ bundle.');
    }
  }

  if (!servedByVite && fs.existsSync(distPath)) {
    app.use(
      express.static(distPath, {
        maxAge: '1d',
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(indexPath);
    });
  } else if (!servedByVite) {
    app.get('*', (_req, res) => {
      res.status(200).send(`
        <!doctype html>
        <html>
          <head><title>ZSB AQUATICS</title></head>
          <body style="font-family: sans-serif; padding: 2rem; text-align: center;">
            <h2>ZSB AQUATICS - Business Control Center</h2>
            <p>Application is initializing. Please ensure "npm run build" has completed.</p>
          </body>
        </html>
      `);
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });

  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    httpServer.close(() => {
      console.log('HTTP server closed');
    });
  });

  process.on('SIGINT', () => {
    console.log('SIGINT signal received: closing HTTP server');
    httpServer.close(() => {
      console.log('HTTP server closed');
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

export default app;

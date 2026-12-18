import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ServerKeyValueStore,
  ServerPasswordResetManager,
  ServerSessionManager,
  isValidCsrfHeaderCheck,
  parseCookieHeader,
  resolveSafeStorePath,
  validateBatchPayload,
  validateStorageKey,
} from './serverStore.ts';

test('resolveSafeStorePath confines paths inside baseDir and rejects traversal', () => {
  const base = path.join(os.tmpdir(), 'zsb-safe-base-test');
  const ok = resolveSafeStorePath(base, 'zsb-store.json');
  assert.equal(ok, path.join(path.resolve(base), 'zsb-store.json'));

  assert.throws(() => resolveSafeStorePath(base, '../escape.json'));
  assert.throws(() => resolveSafeStorePath(base, '../../etc/passwd'));
  assert.throws(() => resolveSafeStorePath(base, ''));
});

test('validateStorageKey blocks prototype pollution, traversal, and illegal characters', () => {
  assert.equal(validateStorageKey('zsb_purchases_v8').valid, true);
  assert.equal(validateStorageKey('zsb_col_widths_v1:sohel@zsbaquatics.com').valid, true);

  assert.equal(validateStorageKey('__proto__').valid, false);
  assert.equal(validateStorageKey('constructor').valid, false);
  assert.equal(validateStorageKey('prototype').valid, false);
  assert.equal(validateStorageKey('../secret').valid, false);
  assert.equal(validateStorageKey('   ').valid, false);
  assert.equal(validateStorageKey('bad key with spaces').valid, false);
});

test('ServerKeyValueStore persists mutations atomically to disk and reloads cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zsb-store-test-'));
  try {
    const store1 = new ServerKeyValueStore(tmpDir, 'test-store.json');
    await store1.set('zsb_purchases_v8', JSON.stringify([{ id: 'p-1', amount: 1500 }]));
    await store1.applyBatch(
      [
        ['zsb_payments_v8', JSON.stringify([{ id: 'pm-1', amount: 500 }])],
        ['zsb_notes', 'hello'],
      ],
      []
    );
    await store1.delete('zsb_notes');

    // Reload from disk in a fresh instance to verify full durability
    const store2 = new ServerKeyValueStore(tmpDir, 'test-store.json');
    assert.equal(store2.get('zsb_notes'), null);
    assert.deepEqual(JSON.parse(store2.get('zsb_purchases_v8') || '[]'), [{ id: 'p-1', amount: 1500 }]);
    assert.deepEqual(JSON.parse(store2.get('zsb_payments_v8') || '[]'), [{ id: 'pm-1', amount: 500 }]);
    assert.equal(store2.getKeyCount(), 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ServerKeyValueStore serializes concurrent writes without corrupting JSON', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zsb-store-race-'));
  try {
    const store = new ServerKeyValueStore(tmpDir, 'race.json');
    await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        store.set(`zsb_key_${idx}`, JSON.stringify({ index: idx }))
      )
    );

    const reloaded = new ServerKeyValueStore(tmpDir, 'race.json');
    assert.equal(reloaded.getKeyCount(), 12);
    for (let i = 0; i < 12; i++) {
      assert.deepEqual(JSON.parse(reloaded.get(`zsb_key_${i}`) || '{}'), { index: i });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ServerSessionManager persists sessions, tracks superAdminVerified, and revokes cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zsb-session-test-'));
  try {
    const mgr1 = new ServerSessionManager(tmpDir, 'sessions.json');
    const created = await mgr1.createSession({
      username: 'sohel',
      displayName: 'Md. Sohel Rana',
      role: 'Super Admin',
      email: 'sohel@zsbaquatics.com',
      loginAt: new Date().toISOString(),
    });
    assert.equal(created.token.length, 64);
    assert.equal(created.superAdminVerified, false);

    await mgr1.setSuperAdminVerified(created.token, true);

    const mgr2 = new ServerSessionManager(tmpDir, 'sessions.json');
    const loaded = mgr2.getSession(created.token);
    assert.ok(loaded);
    assert.equal(loaded?.user.username, 'sohel');
    assert.equal(loaded?.superAdminVerified, true);

    await mgr2.revokeSession(created.token);
    assert.equal(mgr2.getSession(created.token), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateBatchPayload, parseCookieHeader, and CSRF check enforce expected rules', () => {
  const okBatch = validateBatchPayload({
    set: { zsb_a: '1', zsb_b: '2' },
    remove: ['zsb_c'],
  });
  assert.equal(okBatch.valid, true);
  assert.equal(okBatch.setEntries.length, 2);
  assert.equal(okBatch.removeKeys.length, 1);

  const badBatch = validateBatchPayload(JSON.parse('{"set":{"__proto__":"bad"}}'));
  assert.equal(badBatch.valid, false);
  const badBatchCtor = validateBatchPayload({ set: { constructor: 'bad' } });
  assert.equal(badBatchCtor.valid, false);

  const cookies = parseCookieHeader('foo=bar; zsb_server_session=abc123; theme=dark');
  assert.equal(cookies.zsb_server_session, 'abc123');

  assert.equal(isValidCsrfHeaderCheck({ authorization: 'Bearer tok' }), true);
  assert.equal(isValidCsrfHeaderCheck({ xRequestedWith: 'ZSB-Server-Store' }), true);
  assert.equal(
    isValidCsrfHeaderCheck({ origin: 'https://app.example.com', host: 'app.example.com' }),
    true
  );
  assert.equal(
    isValidCsrfHeaderCheck({ origin: 'https://evil.example.com', host: 'app.example.com' }),
    false
  );
});

test('ServerPasswordResetManager enforces verification, single-use consumption, attempts cap, and TTL', () => {
  const mgr = new ServerPasswordResetManager();
  const baseAccount = {
    accountKey: 'sohelranaibs@gmail.com',
    username: 'sohel',
    displayName: 'Md. Sohel Rana',
    email: 'sohelranaibs@gmail.com',
    role: 'Super Admin',
    isRootAdmin: true,
    source: 'team_member' as const,
  };

  const now = 1_700_000_000_000;
  const ch = mgr.createChallenge(baseAccount, now, 60_000);
  assert.equal(ch.code.length, 6);
  assert.equal(ch.confirmToken.length, 48);

  // Cannot complete before verifying
  assert.equal(mgr.consumeVerifiedChallenge(ch.id, now + 1000).valid, false);

  // Wrong code increments attempts
  const bad = mgr.verifyChallenge(ch.id, { code: '000000' }, now + 1000);
  assert.equal(bad.valid, false);

  // Correct code verifies
  const ok = mgr.verifyChallenge(ch.id, { code: ch.code }, now + 2000);
  assert.equal(ok.valid, true);

  // Single-use consumption succeeds once and fails on replay
  const firstConsume = mgr.consumeVerifiedChallenge(ch.id, now + 3000);
  assert.equal(firstConsume.valid, true);
  assert.equal(firstConsume.account?.email, 'sohelranaibs@gmail.com');
  assert.equal(mgr.consumeVerifiedChallenge(ch.id, now + 3500).valid, false);

  // Expired challenge is rejected
  const expCh = mgr.createChallenge(baseAccount, now, 5_000);
  assert.equal(mgr.verifyChallenge(expCh.id, { code: expCh.code }, now + 6_000).valid, false);

  // Exceeding max attempts invalidates the challenge
  const capCh = mgr.createChallenge(baseAccount, now, 60_000);
  for (let i = 0; i < 5; i++) {
    const wrong = capCh.code === '111111' ? '222222' : '111111';
    assert.equal(mgr.verifyChallenge(capCh.id, { code: wrong }, now + 1000 + i).valid, false);
  }
  assert.equal(mgr.verifyChallenge(capCh.id, { code: capCh.code }, now + 2000).valid, false);
});


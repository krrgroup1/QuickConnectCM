import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateNextIpv4FromCidr,
  isValidWireGuardPublicKey,
  renderClientTunnelConfig,
} from '../src/wireguard/wgManager.js';
import {
  hashPasswordArgon2id,
  signAccessToken,
  verifyAccessToken,
  verifyPasswordArgon2id,
} from '../src/auth/authService.js';

test('validates strict 32-byte Curve25519 base64 WireGuard public keys', () => {
  const validKey = Buffer.alloc(32, 7).toString('base64');
  assert.equal(isValidWireGuardPublicKey(validKey), true);
  assert.equal(isValidWireGuardPublicKey('short-key'), false);
  assert.equal(isValidWireGuardPublicKey(''), false);
});

test('allocates sequential IPv4 tunnel addresses without collisions', () => {
  const used = new Set(['10.8.0.2', '10.8.0.3']);
  const nextIp = allocateNextIpv4FromCidr('10.8.0.0/24', used);
  assert.equal(nextIp, '10.8.0.4');
});

test('returns null when subnet /24 pool is exhausted', () => {
  const used = new Set<string>();
  for (let i = 2; i <= 254; i += 1) {
    used.add(`10.8.0.${i}`);
  }
  assert.equal(allocateNextIpv4FromCidr('10.8.0.0/24', used), null);
});

test('rendered WireGuard client template never contains private keys', () => {
  const serverPub = Buffer.alloc(32, 9).toString('base64');
  const conf = renderClientTunnelConfig({
    assignedIp: '10.8.0.14',
    primaryDns: '1.1.1.1',
    secondaryDns: '9.9.9.9',
    mtu: 1280,
    serverPublicKey: serverPub,
    endpointHost: 'cm-dla-01.quickconnectcm.example',
    endpointPort: 51820,
    persistentKeepalive: 25,
  });
  assert.match(conf, /Address = 10\.8\.0\.14\/32/);
  assert.match(conf, /MTU = 1280/);
  assert.doesNotMatch(conf, /PrivateKey =/);
});

test('hashes and verifies passwords with Argon2id and signs/verifies access JWTs', async () => {
  const hash = await hashPasswordArgon2id('CameroonVpn2026!');
  assert.ok(hash.startsWith('$argon2id$'));
  assert.equal(await verifyPasswordArgon2id(hash, 'CameroonVpn2026!'), true);
  assert.equal(await verifyPasswordArgon2id(hash, 'wrong-password'), false);

  const token = signAccessToken({
    sub: '00000000-0000-0000-0000-000000000001',
    email: 'ops@quickconnectcm.example',
    role: 'super_admin',
  });
  const decoded = verifyAccessToken(token);
  assert.equal(decoded.email, 'ops@quickconnectcm.example');
  assert.equal(decoded.role, 'super_admin');
});

test('Vercel Express entry serves /api/v1/health and /api/v1/ip-check with runtime metadata', async () => {
  const { default: app } = await import('../../api/index.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const healthResp = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthResp.status, 200);
    const health = (await healthResp.json()) as {
      service: string;
      database: string;
      neonDriver: string;
      runtime: string;
    };
    assert.equal(health.service, 'quickconnect-cm-neon-api');
    assert.equal(health.database, 'neon-postgresql');
    assert.equal(health.neonDriver, '@neondatabase/serverless');
    assert.ok(['node', 'vercel', 'netlify'].includes(health.runtime));

    const aliasHealthResp = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://quickconnectcm.online' },
    });
    assert.equal(aliasHealthResp.status, 200);
    assert.equal(
      aliasHealthResp.headers.get('access-control-allow-origin'),
      'https://quickconnectcm.online',
    );
    const aliasHealth = (await aliasHealthResp.json()) as { service: string; database: string };
    assert.equal(aliasHealth.service, 'quickconnect-cm-neon-api');
    assert.equal(aliasHealth.database, 'neon-postgresql');

    const apiIndexResp = await fetch(`${baseUrl}/api`);
    assert.equal(apiIndexResp.status, 200);
    const apiIndex = (await apiIndexResp.json()) as {
      frontend: string;
      apiBase: string;
      health: string;
    };
    assert.equal(apiIndex.frontend, 'https://quickconnectcm.online');
    assert.equal(apiIndex.apiBase, 'https://quickconnectcm.online/api');
    assert.equal(apiIndex.health, 'https://quickconnectcm.online/api/health');

    const ipResp = await fetch(`${baseUrl}/api/v1/ip-check`);
    assert.equal(ipResp.status, 200);
    const ipData = (await ipResp.json()) as { observedIp: string; timestamp: string };
    assert.ok(typeof ipData.observedIp === 'string');
    assert.ok(ipData.timestamp.length > 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Netlify serverless-http handler normalizes /.netlify/functions/api prefix and serves /api/health', async () => {
  const { handler } = await import('../../netlify/functions/api.js');
  const result = (await handler(
    {
      httpMethod: 'GET',
      path: '/.netlify/functions/api/health',
      rawUrl: 'https://quickconnectcm.online/.netlify/functions/api/health',
      headers: {
        host: 'quickconnectcm.online',
        origin: 'https://quickconnectcm.online',
        'x-forwarded-for': '198.51.100.10',
      },
      multiValueHeaders: {},
      queryStringParameters: {},
      multiValueQueryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    } as never,
    {} as never,
  )) as { statusCode: number; body: string };

  assert.equal(result.statusCode, 200);
  const parsed = JSON.parse(result.body) as { service: string; database: string };
  assert.equal(parsed.service, 'quickconnect-cm-neon-api');
  assert.equal(parsed.database, 'neon-postgresql');
});

test('billing helpers enforce server-clock countdowns, promo pricing, currency conversion, and receipt limits', async () => {
  const {
    ALLOWED_RECEIPT_MIME_TYPES,
    MAX_RECEIPT_BYTES,
    computeRemainingClock,
    convertXafToCurrency,
    resolvePlanEffectivePriceXaf,
  } = await import('../src/services/subscriptionService.js');

  const future = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const clockSoon = computeRemainingClock(future, 48);
  assert.equal(clockSoon.isExpired, false);
  assert.equal(clockSoon.isExpiringSoon, true);
  assert.ok(clockSoon.daysRemaining >= 1 && clockSoon.daysRemaining <= 2);

  const past = new Date(Date.now() - 5000);
  const clockExpired = computeRemainingClock(past, 48);
  assert.equal(clockExpired.isExpired, true);
  assert.equal(clockExpired.remainingMs, 0);

  const promoActive = resolvePlanEffectivePriceXaf({
    priceXaf: 5000,
    promotionalPriceXaf: 3500,
    promotionalEndsAt: new Date(Date.now() + 86400_000),
  });
  assert.equal(promoActive, 3500);

  const promoExpired = resolvePlanEffectivePriceXaf({
    priceXaf: 5000,
    promotionalPriceXaf: 3500,
    promotionalEndsAt: new Date(Date.now() - 1000),
  });
  assert.equal(promoExpired, 5000);

  const fx = [
    { id: 'USD_XAF', baseCurrency: 'USD', quoteCurrency: 'XAF', rate: '615' },
    { id: 'EUR_XAF', baseCurrency: 'EUR', quoteCurrency: 'XAF', rate: '655.957' },
  ];
  assert.deepEqual(convertXafToCurrency(3000, 'XAF', fx), {
    expectedAmount: 3000,
    fxRateToXaf: 1,
  });
  assert.deepEqual(convertXafToCurrency(6150, 'USD', fx), {
    expectedAmount: 10,
    fxRateToXaf: 615,
  });

  assert.equal(MAX_RECEIPT_BYTES, 2 * 1024 * 1024);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('image/png'), true);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('image/jpeg'), true);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('image/webp'), true);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('application/pdf'), true);
  assert.equal(ALLOWED_RECEIPT_MIME_TYPES.has('text/html'), false);
});

test('Drizzle migration 0001 creates full billing schema and seed contains zero hardcoded payment numbers', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const migrationPath = path.resolve('backend/src/database/migrations/0001_complex_selene.sql');
  const seedPath = path.resolve('backend/src/database/seed.ts');

  assert.equal(fs.existsSync(migrationPath), true);
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  for (const table of [
    'subscription_tiers',
    'payment_methods',
    'payment_submissions',
    'payment_receipts',
    'subscription_approvals',
    'vpn_entitlements',
    'subscription_notifications',
    'notification_configs',
    'fx_exchange_rates',
    'subscription_audit_logs',
  ]) {
    assert.ok(migrationSql.includes(`"${table}"`), `Migration should reference table ${table}`);
  }
  assert.ok(
    migrationSql.includes('uq_active_pay_sub_ref'),
    'Migration should enforce duplicate active transaction reference index',
  );

  const seedSource = fs.readFileSync(seedPath, 'utf8');
  assert.match(seedSource, /enabled:\s*false/);
  assert.match(seedSource, /accountHolderName:\s*''/);
  assert.match(seedSource, /registeredNumber:\s*''/);
  assert.match(seedSource, /trialDurationDays:\s*7/);
});

test('RBAC guards reject unauthenticated, subscriber, and non-super-admin access to Super Admin billing endpoints', async () => {
  const { default: app } = await import('../../api/index.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const subscriberToken = signAccessToken({
      sub: '00000000-0000-0000-0000-000000000099',
      email: 'subscriber@quickconnectcm.online',
      role: 'subscriber',
    });
    const operatorAdminToken = signAccessToken({
      sub: '00000000-0000-0000-0000-000000000088',
      email: 'operator@quickconnectcm.online',
      role: 'admin',
    });

    const adminReadRoutes: Array<{ method: 'GET'; path: string }> = [
      { method: 'GET', path: '/api/v1/admin/tiers' },
      { method: 'GET', path: '/api/v1/admin/payment-methods' },
      { method: 'GET', path: '/api/v1/admin/payments/submissions' },
      { method: 'GET', path: '/api/v1/admin/trials/settings' },
      { method: 'GET', path: '/api/v1/admin/billing/reports' },
    ];

    for (const route of adminReadRoutes) {
      const unauthRes = await fetch(`${baseUrl}${route.path}`, { method: route.method });
      assert.equal(unauthRes.status, 401, `${route.method} ${route.path} should require auth`);

      const subRes = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${subscriberToken}` },
      });
      assert.equal(subRes.status, 403, `${route.method} ${route.path} should reject subscriber`);
    }

    const superAdminOnlyRoutes: Array<{ method: 'POST' | 'PUT'; path: string }> = [
      { method: 'POST', path: '/api/v1/admin/tiers' },
      { method: 'POST', path: '/api/v1/admin/plans' },
      { method: 'PUT', path: '/api/v1/admin/trials/settings' },
      { method: 'POST', path: '/api/v1/admin/payment-methods' },
      { method: 'PUT', path: '/api/v1/admin/fx-rates' },
      { method: 'POST', path: '/api/v1/admin/payments/submissions/sub_test/review' },
      { method: 'POST', path: '/api/v1/admin/entitlements/u_test/action' },
    ];

    for (const route of superAdminOnlyRoutes) {
      const unauthRes = await fetch(`${baseUrl}${route.path}`, { method: route.method });
      assert.equal(unauthRes.status, 401, `${route.method} ${route.path} should require auth`);

      const subRes = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${subscriberToken}` },
      });
      assert.equal(subRes.status, 403, `${route.method} ${route.path} should reject subscriber`);

      const opRes = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${operatorAdminToken}` },
      });
      assert.equal(opRes.status, 403, `${route.method} ${route.path} should reject non-super admin`);
    }

    const meUnauth = await fetch(`${baseUrl}/api/v1/billing/me`);
    assert.equal(meUnauth.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});



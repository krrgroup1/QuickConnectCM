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

    const cmsUsageAdminRoutes: Array<{ method: 'GET' | 'PUT' | 'POST'; path: string }> = [
      { method: 'GET', path: '/api/v1/admin/cms' },
      { method: 'PUT', path: '/api/v1/admin/cms' },
      { method: 'POST', path: '/api/v1/admin/articles' },
      { method: 'GET', path: '/api/v1/admin/usage/overview' },
      { method: 'POST', path: '/api/v1/admin/usage/user_test/grant-addon' },
      { method: 'POST', path: '/api/v1/admin/usage/user_test/reset' },
      { method: 'PUT', path: '/api/v1/admin/usage/user_test/policy' },
      { method: 'POST', path: '/api/v1/admin/addons' },
    ];

    for (const route of cmsUsageAdminRoutes) {
      const unauthRes = await fetch(`${baseUrl}${route.path}`, { method: route.method });
      assert.equal(unauthRes.status, 401, `${route.method} ${route.path} should require auth`);

      const subRes = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${subscriberToken}` },
      });
      assert.equal(subRes.status, 403, `${route.method} ${route.path} should reject subscriber`);

      if (route.method !== 'GET') {
        const opRes = await fetch(`${baseUrl}${route.path}`, {
          method: route.method,
          headers: { Authorization: `Bearer ${operatorAdminToken}` },
        });
        assert.equal(opRes.status, 403, `${route.method} ${route.path} should reject non-super admin`);
      }
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('usageService computes 500 GB + bonus + rollover allowances and hard_cap / throttle / unlimited states', async () => {
  const { computeUsageSummary } = await import('../src/services/usageService.js');
  const gb = 1024 * 1024 * 1024;

  const summary = computeUsageSummary({
    dataQuotaGb: 500,
    bonusDataGb: 25,
    rolloverBytes: 10 * gb,
    usedBytesTotal: 130 * gb,
    usedBytesUpload: 30 * gb,
    usedBytesDownload: 100 * gb,
    unlimitedData: false,
    throttled: false,
    throttleLimitMbps: 0,
    quotaEnforcementMode: 'hard_cap',
    lastSyncedAt: null,
  });

  assert.equal(summary.allowanceGb, 525);
  assert.equal(summary.rolloverGb, 10);
  assert.equal(summary.usedGb, 130);
  assert.equal(summary.remainingGb, 405);
  assert.equal(summary.quotaExceeded, false);

  const hardCapReached = computeUsageSummary({
    dataQuotaGb: 500,
    bonusDataGb: 0,
    rolloverBytes: 0,
    usedBytesTotal: 500 * gb,
    usedBytesUpload: 100 * gb,
    usedBytesDownload: 400 * gb,
    unlimitedData: false,
    throttled: false,
    throttleLimitMbps: 0,
    quotaEnforcementMode: 'hard_cap',
    lastSyncedAt: null,
  });
  assert.equal(hardCapReached.quotaExceeded, true);
  assert.equal(hardCapReached.percentUsed, 100);
  assert.equal(hardCapReached.remainingGb, 0);
  assert.equal(hardCapReached.quotaEnforcementMode, 'hard_cap');

  const throttled = computeUsageSummary({
    dataQuotaGb: 500,
    bonusDataGb: 0,
    rolloverBytes: 0,
    usedBytesTotal: 510 * gb,
    usedBytesUpload: 110 * gb,
    usedBytesDownload: 400 * gb,
    unlimitedData: false,
    throttled: true,
    throttleLimitMbps: 4,
    quotaEnforcementMode: 'throttle',
    lastSyncedAt: null,
  });
  assert.equal(throttled.quotaExceeded, true);
  assert.equal(throttled.throttled, true);
  assert.equal(throttled.throttleLimitMbps, 4);

  const unlimited = computeUsageSummary({
    dataQuotaGb: 0,
    bonusDataGb: 0,
    rolloverBytes: 0,
    usedBytesTotal: 900 * gb,
    usedBytesUpload: 200 * gb,
    usedBytesDownload: 700 * gb,
    unlimitedData: true,
    throttled: false,
    throttleLimitMbps: 0,
    quotaEnforcementMode: 'notify_only',
    lastSyncedAt: null,
  });
  assert.equal(unlimited.unlimitedData, true);
  assert.equal(unlimited.quotaExceeded, false);
});

test('Drizzle migration 0002, CMS 10-article seed defaults, and dynamic XML sitemap/robots builders work', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { DEFAULT_BLOG_ARTICLES, DEFAULT_POLICIES } = await import(
    '../src/database/cmsSeedDefaults.js'
  );
  const { buildDynamicSitemapXml, buildDynamicRobotsTxt } = await import(
    '../src/routes/cmsAndUsageRoutes.js'
  );

  const mig2Path = path.resolve('backend/src/database/migrations/0002_jazzy_lethal_legion.sql');
  assert.equal(fs.existsSync(mig2Path), true);
  const mig2Sql = fs.readFileSync(mig2Path, 'utf8');
  for (const tbl of ['site_configs', 'blog_articles', 'contact_messages', 'data_addon_packages']) {
    assert.ok(mig2Sql.includes(`"${tbl}"`), `Migration 0002 should contain ${tbl}`);
  }

  assert.equal(DEFAULT_BLOG_ARTICLES.length >= 10, true, 'Must include at least 10 educational articles');
  assert.match(DEFAULT_POLICIES.termsBody, /convert a 50 MB operator bundle into 500 GB/i);

  let selectCall = 0;
  const mockDb = {
    select: () => ({
      from: () => ({
        where: () => {
          selectCall += 1;
          if (selectCall % 2 === 1) {
            return {
              limit: async () => [
                {
                  sitemapEnabled: true,
                  seoCanonicalBaseUrl: 'https://quickconnectcm.online',
                  robotsTxtContent:
                    'User-agent: *\nAllow: /\nDisallow: /api/v1/admin/\nSitemap: https://quickconnectcm.online/sitemap.xml\n',
                },
              ],
            };
          }
          return {
            orderBy: async () =>
              DEFAULT_BLOG_ARTICLES.map((a) => ({ slug: a.slug, updatedAt: new Date() })),
          };
        },
      }),
    }),
  };

  const xml = await buildDynamicSitemapXml(mockDb as never);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<loc>https:\/\/quickconnectcm\.online\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/quickconnectcm\.online\/blog\/what-is-a-vpn-and-how-does-it-work<\/loc>/);

  const robots = await buildDynamicRobotsTxt(mockDb as never);
  assert.match(robots, /Sitemap: https:\/\/quickconnectcm\.online\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\/v1\/admin\//);
});

test('supports dual primary domains (quickconnectcm.online & quick-connect-cm-bmqv.vercel.app), runtime sealing, masking, and Super Admin RBAC', async () => {
  const {
    generateRandomHexSecret64,
    maskPostgresUrl,
    maskSecretValue,
    parseAndroidFingerprints,
    sealRuntimeSecret,
    unsealRuntimeSecret,
    validateHttpsBaseUrl,
    validatePostgresUrl,
  } = await import('../src/services/runtimeConfigService.js');

  const generated = generateRandomHexSecret64();
  assert.equal(generated.length, 64);
  assert.match(generated, /^[0-9a-f]{64}$/);

  const sealed = sealRuntimeSecret(generated);
  assert.ok(sealed.startsWith('v1:'));
  assert.equal(unsealRuntimeSecret(sealed), generated);

  const maskedSecret = maskSecretValue(generated);
  assert.ok(!maskedSecret.includes(generated));
  assert.match(maskedSecret, /••••••/);
  assert.match(maskedSecret, /\(64 chars\)/);

  const maskedDb = maskPostgresUrl(
    'postgresql://neon_user:super_secret_pw@ep-calm-rain-123.us-east-2.aws.neon.tech/neondb?sslmode=require',
  );
  assert.ok(!maskedDb.includes('super_secret_pw'));
  assert.ok(!maskedDb.includes('neon_user'));
  assert.match(maskedDb, /ep-calm-rain-123/);

  assert.equal(validateHttpsBaseUrl('https://quick-connect-cm-bmqv.vercel.app/', 'APP_URL'), 'https://quick-connect-cm-bmqv.vercel.app');
  assert.throws(() => validateHttpsBaseUrl('http://quickconnectcm.online', 'APP_URL'));
  assert.throws(() => validatePostgresUrl('mysql://bad-host/db', 'DATABASE_URL'));
  assert.deepEqual(
    parseAndroidFingerprints(
      '14:6d:e9:83:c5:73:06:50:d8:ee:b9:95:2f:34:fc:64:16:a0:83:42:e6:1d:be:a8:8a:04:96:b2:3f:cf:44:e5',
    ),
    ['14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5'],
  );

  const { default: app } = await import('../../api/index.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Dual-domain CORS & /api host resolution for quick-connect-cm-bmqv.vercel.app
    const vercelApiRes = await fetch(`${baseUrl}/api`, {
      headers: {
        Origin: 'https://quick-connect-cm-bmqv.vercel.app',
        'X-Forwarded-Host': 'quick-connect-cm-bmqv.vercel.app',
      },
    });
    assert.equal(vercelApiRes.status, 200);
    assert.equal(
      vercelApiRes.headers.get('access-control-allow-origin'),
      'https://quick-connect-cm-bmqv.vercel.app',
    );
    const vercelApiJson = (await vercelApiRes.json()) as {
      frontend: string;
      apiBase: string;
      appUrl: string;
      secondaryAppUrl: string;
      supportedDomains: string[];
    };
    assert.equal(vercelApiJson.frontend, 'https://quick-connect-cm-bmqv.vercel.app');
    assert.equal(vercelApiJson.apiBase, 'https://quick-connect-cm-bmqv.vercel.app/api');
    assert.ok(vercelApiJson.supportedDomains.includes('https://quickconnectcm.online'));
    assert.ok(vercelApiJson.supportedDomains.includes('https://quick-connect-cm-bmqv.vercel.app'));

    // RBAC protection on Super Admin runtime-config endpoints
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

    const runtimeRoutes: Array<{ method: 'GET' | 'PUT' | 'POST'; path: string }> = [
      { method: 'GET', path: '/api/v1/admin/runtime-config' },
      { method: 'PUT', path: '/api/v1/admin/runtime-config' },
      { method: 'POST', path: '/api/v1/admin/runtime-config/rotate-secret' },
      { method: 'POST', path: '/api/v1/admin/runtime-config/test-db' },
    ];

    for (const route of runtimeRoutes) {
      const unauth = await fetch(`${baseUrl}${route.path}`, { method: route.method });
      assert.equal(unauth.status, 401);

      const sub = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${subscriberToken}` },
      });
      assert.equal(sub.status, 403);

      const op = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${operatorAdminToken}` },
      });
      assert.equal(op.status, 403);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('generates real Developer API keys, validates SHA-256 timing-safe hashes, blocks SSRF webhooks, and signs HMAC payloads', async () => {
  const crypto = await import('node:crypto');
  const {
    assertSafeWebhookUrl,
    generateDeveloperClientId,
    generateDeveloperKeyPair,
    generateWebhookSecret,
    hashDeveloperSecretKey,
    signWebhookPayload,
    timingSafeEqualHex,
  } = await import('../src/services/developerApiService.js');

  const clientId = generateDeveloperClientId();
  assert.match(clientId, /^qc_app_[0-9a-f]{24}$/);

  const whsec = generateWebhookSecret();
  assert.match(whsec, /^whsec_[0-9a-f]{48}$/);

  const livePair = generateDeveloperKeyPair('live');
  assert.match(livePair.publicKeyId, /^qc_pk_live_[0-9a-f]{24}$/);
  assert.match(livePair.rawSecretKey, /^qc_sk_live_[0-9a-f]{64}$/);
  assert.match(livePair.rawHmacSigningSecret, /^qc_hmac_[0-9a-f]{48}$/);
  assert.equal(
    timingSafeEqualHex(hashDeveloperSecretKey(livePair.rawSecretKey), livePair.secretHash),
    true,
  );
  assert.equal(
    timingSafeEqualHex(hashDeveloperSecretKey('qc_sk_live_wrongkey'), livePair.secretHash),
    false,
  );

  const testPair = generateDeveloperKeyPair('sandbox');
  assert.match(testPair.publicKeyId, /^qc_pk_test_[0-9a-f]{24}$/);
  assert.match(testPair.rawSecretKey, /^qc_sk_test_[0-9a-f]{64}$/);

  // SSRF defense on developer webhook URLs
  await assert.rejects(() => assertSafeWebhookUrl('http://example.com/hook'), /HTTPS/i);
  await assert.rejects(() => assertSafeWebhookUrl('https://localhost/hook'), /private network/i);
  await assert.rejects(() => assertSafeWebhookUrl('https://127.0.0.1/hook'), /private network/i);
  await assert.rejects(() => assertSafeWebhookUrl('https://169.254.169.254/latest'), /private network/i);
  await assert.rejects(() => assertSafeWebhookUrl('https://10.0.0.12/hook'), /private network/i);
  await assert.rejects(() => assertSafeWebhookUrl('https://metadata.internal/hook'), /private network/i);

  const ts = 1775000000;
  const payload = JSON.stringify({ event: 'webhook.test', projectId: 'proj_1' });
  const sig = signWebhookPayload(whsec, ts, payload);
  const expectedHex = crypto.createHmac('sha256', whsec).update(`${ts}.${payload}`).digest('hex');
  assert.equal(sig, `t=${ts},v1=${expectedHex}`);
});

test('enforces authentication and RBAC on Developer Portal, Gateway, Test Email, and Cron expiration endpoints plus Drizzle migration 0004', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const migrationsDir = path.resolve('backend/src/database/migrations');
  const mig4File = fs.readdirSync(migrationsDir).find((f) => f.startsWith('0004_') && f.endsWith('.sql'));
  assert.ok(mig4File, 'Migration 0004_*.sql should exist');
  const mig4Path = path.join(migrationsDir, mig4File);
  assert.equal(fs.existsSync(mig4Path), true);
  const mig4Sql = fs.readFileSync(mig4Path, 'utf8');
  for (const tbl of [
    'developer_api_entitlements',
    'developer_projects',
    'developer_api_keys',
    'developer_api_usage_logs',
    'developer_api_peers',
  ]) {
    assert.ok(mig4Sql.includes(`"${tbl}"`), `Migration 0004 should create ${tbl}`);
  }
  assert.ok(mig4Sql.includes('"reminder_sent_at"'), 'Migration 0004 should add reminder_sent_at');
  assert.ok(mig4Sql.includes('"smtp_host"'), 'Migration 0004 should add smtp_host');

  const { default: app } = await import('../../api/index.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // CORS preflight allows X-API-Key, X-Cron-Secret, and Idempotency-Key for cross-origin client apps
    const preflightRes = await fetch(`${baseUrl}/api/v1/dev/whoami`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://quickconnectcm.online',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'X-API-Key, Content-Type',
      },
    });
    assert.equal(preflightRes.status, 204);
    const allowedHeaders = preflightRes.headers.get('access-control-allow-headers') || '';
    assert.match(allowedHeaders, /X-API-Key/i);
    assert.match(allowedHeaders, /X-Cron-Secret/i);
    assert.match(allowedHeaders, /Idempotency-Key/i);

    // External Developer API Gateway rejects missing / malformed API keys cleanly
    const whoamiMissing = await fetch(`${baseUrl}/api/v1/dev/whoami`);
    assert.equal(whoamiMissing.status, 401);

    const whoamiBadFormat = await fetch(`${baseUrl}/api/v1/dev/whoami`, {
      headers: { 'X-API-Key': 'not-a-valid-key' },
    });
    assert.equal(whoamiBadFormat.status, 401);

    // Subscriber Developer workspace requires JWT
    const devWsUnauth = await fetch(`${baseUrl}/api/v1/developer/workspace`);
    assert.equal(devWsUnauth.status, 401);

    // Cron endpoint requires CRON_SECRET / Vercel Cron / Admin auth
    const cronUnauth = await fetch(`${baseUrl}/api/v1/cron/expire-plans`);
    assert.equal(cronUnauth.status, 401);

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

    const devAdminRoutes: Array<{ method: 'GET' | 'POST'; path: string }> = [
      { method: 'GET', path: '/api/v1/admin/developer/overview' },
      { method: 'POST', path: '/api/v1/admin/developer/keys/key_test/revoke' },
      { method: 'POST', path: '/api/v1/admin/runtime-config/test-email' },
    ];

    for (const route of devAdminRoutes) {
      const unauth = await fetch(`${baseUrl}${route.path}`, { method: route.method });
      assert.equal(unauth.status, 401, `${route.method} ${route.path} should require auth`);

      const sub = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${subscriberToken}` },
      });
      assert.equal(sub.status, 403, `${route.method} ${route.path} should reject subscriber`);

      if (route.method !== 'GET') {
        const op = await fetch(`${baseUrl}${route.path}`, {
          method: route.method,
          headers: { Authorization: `Bearer ${operatorAdminToken}` },
        });
        assert.equal(
          op.status,
          403,
          `${route.method} ${route.path} should reject non-super admin`,
        );
      }
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Data Saver migration is idempotent and adblock-dns script stays scoped to wg0', async () => {
  const fs = await import('node:fs');
  const migrationSql = fs.readFileSync(
    'backend/src/database/migrations/0005_data_saver_mode.sql',
    'utf8',
  );
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "data_saver_default_enabled"/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "saver_keepalive_seconds"/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "saver_mtu"/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "block_ads_trackers_enabled"/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adblock_dns_primary"/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adblock_dns_secondary"/);

  const script = fs.readFileSync('infrastructure/wireguard/adblock-dns.sh', 'utf8');
  assert.match(script, /interface=\$\{WG_IFACE\}/);
  assert.match(script, /listen-address=\$\{WG_DNS_IP\}/);
  assert.match(script, /bind-interfaces/);
  assert.match(script, /except-interface=eth0/);
});

test('Free Unlimited VPN & AdSense migration is idempotent and /ads.txt never serves a fake pub ID', async () => {
  const fs = await import('node:fs');
  const migrationSql = fs.readFileSync(
    'backend/src/database/migrations/0006_free_unlimited_adsense.sql',
    'utf8',
  );
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "free_unlimited_vpn_enabled" boolean DEFAULT true NOT NULL/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adsense_enabled" boolean DEFAULT false NOT NULL/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adsense_client_id" text DEFAULT '' NOT NULL/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adsense_slot_header" text DEFAULT '' NOT NULL/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adsense_slot_article" text DEFAULT '' NOT NULL/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS "adsense_slot_footer" text DEFAULT '' NOT NULL/);

  const journal = JSON.parse(
    fs.readFileSync('backend/src/database/migrations/meta/_journal.json', 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(
    journal.entries.some((e) => e.idx === 6 && e.tag === '0006_free_unlimited_adsense'),
    'journal must include idx 6 0006_free_unlimited_adsense',
  );

  const { default: app } = await import('../../api/index.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const resp = await fetch(`http://127.0.0.1:${address.port}/ads.txt`);
    assert.equal(resp.status, 200);
    assert.match(resp.headers.get('content-type') || '', /text\/plain/);
    const body = await resp.text();
    assert.doesNotMatch(body, /^google\.com,\s*pub-0+/m);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Contact/MoMo migration 0007 is idempotent and editorial content meets AdSense depth & disclosures', async () => {
  const fs = await import('node:fs');
  const migrationSql = fs.readFileSync(
    'backend/src/database/migrations/0007_contact_momo_adsense_config.sql',
    'utf8',
  );
  for (const col of [
    'support_phone',
    'support_whatsapp',
    'momo_mtn_number',
    'momo_mtn_account_name',
    'momo_orange_number',
    'momo_orange_account_name',
    'momo_contact_instructions',
  ]) {
    assert.match(migrationSql, new RegExp(`ADD COLUMN IF NOT EXISTS "${col}" text DEFAULT '' NOT NULL`));
  }

  const journal = JSON.parse(
    fs.readFileSync('backend/src/database/migrations/meta/_journal.json', 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  assert.ok(
    journal.entries.some((e) => e.idx === 7 && e.tag === '0007_contact_momo_adsense_config'),
    'journal must include idx 7 0007_contact_momo_adsense_config',
  );

  const { DEFAULT_BLOG_ARTICLES, DEFAULT_POLICIES } = await import(
    '../src/database/cmsSeedDefaults.js'
  );
  assert.ok(DEFAULT_BLOG_ARTICLES.length >= 12, 'expected at least 12 original guides');
  for (const art of DEFAULT_BLOG_ARTICLES) {
    assert.ok(
      art.contentMarkdown.length >= 1800,
      `article ${art.slug} should have rich depth (got ${art.contentMarkdown.length} chars)`,
    );
  }
  assert.match(DEFAULT_POLICIES.privacyPolicyBody, /Google AdSense/);
  assert.match(DEFAULT_POLICIES.privacyPolicyBody, /adssettings\.google\.com/);
  assert.match(DEFAULT_POLICIES.privacyPolicyBody, /aboutads\.info/);
  assert.match(DEFAULT_POLICIES.cookiePolicyBody, /Google AdSense/);
});



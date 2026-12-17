import type {
  ActiveSubscriptionRow,
  AdminDeveloperOverviewResponse,
  AdminOverviewBundle,
  AdminUsageOverviewResponse,
  AuthSessionUser,
  BillingCatalogResponse,
  BillingReportsBundle,
  BlogArticle,
  BootstrapStatusResponse,
  ContactMessage,
  DataAddonPackage,
  DeveloperApiKeyView,
  DeveloperProjectView,
  DeveloperWorkspaceResponse,
  EntitlementUsageSummary,
  FxRateRow,
  GlobalSettingsBundle,
  HealthResponse,
  LiveTelemetryEvent,
  LiveVpsTelemetryResponse,
  NeonDbConnectionTestResult,
  NotificationConfigRow,
  PaymentMethodRow,
  PaymentSubmissionRow,
  PublicSitePayload,
  RotatableSecretKey,
  RuntimePlatformConfigView,
  SecretConfigKey,
  SiteConfig,
  SubscriptionAuditLogRow,
  SubscriptionPlan,
  SubscriptionTier,
  TestEmailResult,
  TrialPolicySettings,
  UserBillingMeResponse,
  VpnEntitlementRow,
  VpnServer,
} from '../types/vpn';

// Tokens remain strictly in JS memory (never persisted to localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;

export function clearSessionTokens(): void {
  inMemoryAccessToken = null;
  inMemoryRefreshToken = null;
}

export function setSessionTokens(accessToken: string, refreshToken: string): void {
  inMemoryAccessToken = accessToken;
  inMemoryRefreshToken = refreshToken;
}

async function parseErrorMessage(resp: Response): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: string };
    return data.error || `HTTP ${resp.status}`;
  } catch {
    return `HTTP ${resp.status}`;
  }
}

async function refreshAccessToken(): Promise<boolean> {
  if (!inMemoryRefreshToken) return false;
  const resp = await fetch('/api/v1/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: inMemoryRefreshToken }),
  });
  if (!resp.ok) {
    clearSessionTokens();
    return false;
  }
  const data = (await resp.json()) as { accessToken: string; refreshToken: string };
  setSessionTokens(data.accessToken, data.refreshToken);
  return true;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const buildHeaders = () => {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    return headers;
  };

  let resp = await fetch(path, { ...init, headers: buildHeaders() });
  if (resp.status === 401 && inMemoryRefreshToken) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      resp = await fetch(path, { ...init, headers: buildHeaders() });
    }
  }
  return resp;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const resp = await apiFetch(path, init);
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  return (await resp.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const resp = await fetch('/api/v1/health');
  return (await resp.json()) as HealthResponse;
}

export async function fetchBootstrapStatus(): Promise<BootstrapStatusResponse> {
  const resp = await fetch('/api/v1/auth/bootstrap-status');
  return (await resp.json()) as BootstrapStatusResponse;
}

export async function bootstrapFirstAdmin(input: {
  displayName: string;
  email: string;
  password: string;
}): Promise<AuthSessionUser> {
  const resp = await fetch('/api/v1/auth/bootstrap-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  const data = (await resp.json()) as {
    accessToken: string;
    refreshToken: string;
    user: AuthSessionUser;
  };
  setSessionTokens(data.accessToken, data.refreshToken);
  return data.user;
}

export async function loginAdmin(email: string, password: string): Promise<AuthSessionUser> {
  const user = await loginAccount(email, password);
  if (user.role !== 'admin' && user.role !== 'super_admin') {
    clearSessionTokens();
    throw new Error('Operator or Super Admin role required to access the admin console.');
  }
  return user;
}

export async function loginAccount(email: string, password: string): Promise<AuthSessionUser> {
  const resp = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  const data = (await resp.json()) as {
    userId: string;
    email: string;
    role: string;
    accessToken: string;
    refreshToken: string;
  };
  setSessionTokens(data.accessToken, data.refreshToken);
  return { id: data.userId, email: data.email, role: data.role };
}

export async function signupSubscriber(input: {
  displayName: string;
  email: string;
  password: string;
  carrierHint?: string;
  countryCode?: string;
}): Promise<AuthSessionUser> {
  const resp = await fetch('/api/v1/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  const data = (await resp.json()) as {
    userId: string;
    email: string;
    role: string;
    accessToken: string;
    refreshToken: string;
  };
  setSessionTokens(data.accessToken, data.refreshToken);
  return { id: data.userId, email: data.email, role: data.role };
}

export async function logoutAdmin(): Promise<void> {
  try {
    if (inMemoryAccessToken) {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    }
  } finally {
    clearSessionTokens();
  }
}

export function fetchAdminOverview(): Promise<AdminOverviewBundle> {
  return requestJson<AdminOverviewBundle>('/api/v1/admin/overview');
}

export function seedBaselineCatalog(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/v1/admin/seed', { method: 'POST' });
}

export function saveServerNode(payload: {
  id: string;
  locationId: string;
  name: string;
  tier: 'free' | 'premium';
  endpointHost: string;
  udpPort: number;
  altUdpPort?: number;
  managementUrl?: string | null;
  serverPublicKey: string;
  subnetCidr: string;
  capacity: number;
  bandwidthPolicyMbps: number;
  priority: number;
  mtu: number;
  persistentKeepalive: number;
  status: 'online' | 'offline' | 'maintenance' | 'unverified';
}): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/v1/admin/servers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteServerNode(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/v1/admin/servers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function probeServerNode(id: string): Promise<{
  reachable: boolean;
  latencyMs: number;
  message: string;
  status: string;
}> {
  return requestJson(`/api/v1/admin/servers/${encodeURIComponent(id)}/probe`, {
    method: 'POST',
  });
}

export function syncServerTelemetry(id: string): Promise<LiveVpsTelemetryResponse> {
  return requestJson<LiveVpsTelemetryResponse>(
    `/api/v1/admin/servers/${encodeURIComponent(id)}/sync-telemetry`,
    { method: 'POST' },
  );
}

export function renderWireGuardConfig(payload: {
  serverId: string;
  endpointHost: string;
  udpPort: number;
  subnetCidr: string;
  serverPublicKey: string;
  mtu: number;
  keepalive: number;
  primaryDns: string;
  secondaryDns: string;
}): Promise<{ wg0Conf: string; clientTemplate: string }> {
  return requestJson('/api/v1/admin/wireguard/render-config', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokePeer(peerId: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/v1/admin/peers/${encodeURIComponent(peerId)}/revoke`, {
    method: 'POST',
  });
}

export function updateUserAccountStatus(
  userId: string,
  accountStatus: 'active' | 'suspended',
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/v1/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ accountStatus }),
  });
}

export function resolveDiagnosticTicket(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/v1/admin/tickets/${encodeURIComponent(id)}/resolve`, {
    method: 'PATCH',
  });
}

export function saveGlobalSettings(settings: GlobalSettingsBundle): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/v1/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

// --- Subscriber & Public Billing APIs ---
export function fetchBillingCatalog(): Promise<BillingCatalogResponse> {
  return requestJson<BillingCatalogResponse>('/api/v1/billing/catalog');
}

export function fetchMyBilling(): Promise<UserBillingMeResponse> {
  return requestJson<UserBillingMeResponse>('/api/v1/billing/me');
}

export function fetchAvailableServersForUser(): Promise<{
  servers: VpnServer[];
  entitlement: VpnEntitlementRow;
}> {
  return requestJson('/api/v1/servers');
}

export function activateMyTrial(deviceFingerprint?: string): Promise<{
  trial: unknown;
  entitlement: VpnEntitlementRow;
}> {
  return requestJson('/api/v1/billing/trial/activate', {
    method: 'POST',
    body: JSON.stringify({ deviceFingerprint }),
  });
}

export function submitManualPaymentApi(payload: {
  planId: string;
  paymentMethodId: string;
  amount: number;
  currency: string;
  transactionReference: string;
  senderNumber: string;
  paymentDate: string;
  userNotes?: string;
  receipt?: { fileName: string; mimeType: string; base64Content: string } | null;
}): Promise<{ submission: PaymentSubmissionRow }> {
  return requestJson('/api/v1/billing/payments/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resubmitPaymentEvidence(
  submissionId: string,
  payload: {
    transactionReference?: string;
    senderNumber?: string;
    userNotes?: string;
    receipt?: { fileName: string; mimeType: string; base64Content: string } | null;
  },
): Promise<{ submission: PaymentSubmissionRow }> {
  return requestJson(`/api/v1/billing/payments/${encodeURIComponent(submissionId)}/resubmit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function markNotificationRead(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/billing/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

export function fetchReceiptPreview(receiptId: string): Promise<{
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  uploadedAt: string;
  dataUrl: string;
}> {
  return requestJson(`/api/v1/receipts/${encodeURIComponent(receiptId)}`);
}

// --- Super Admin Subscription, Tier, Trial, Payment Method & Approval APIs ---
export function fetchAdminTiers(): Promise<{ tiers: SubscriptionTier[] }> {
  return requestJson('/api/v1/admin/tiers');
}

export function createAdminTier(
  payload: Omit<SubscriptionTier, 'id' | 'updatedAt'> & { id?: string },
): Promise<{ tier: SubscriptionTier }> {
  return requestJson('/api/v1/admin/tiers', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateAdminTier(
  id: string,
  payload: Omit<SubscriptionTier, 'id' | 'updatedAt'>,
): Promise<{ tier: SubscriptionTier }> {
  return requestJson(`/api/v1/admin/tiers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminTier(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/admin/tiers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchAdminPlans(): Promise<{ plans: SubscriptionPlan[] }> {
  return requestJson('/api/v1/admin/plans');
}

export function createAdminPlan(
  payload: Partial<SubscriptionPlan> & {
    code: string;
    name: string;
    priceXaf: number;
    durationDays: number;
    dataQuotaGb: number;
    maxDevices: number;
    bandwidthLimitMbps: number;
  },
): Promise<{ plan: SubscriptionPlan }> {
  return requestJson('/api/v1/admin/plans', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateSubscriptionPlan(
  plan: Partial<SubscriptionPlan> & { id: string },
): Promise<{ ok: boolean; plan?: SubscriptionPlan }> {
  const { id, ...body } = plan;
  return requestJson(`/api/v1/admin/plans/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function updatePlanStatus(
  id: string,
  patch: { active?: boolean; archived?: boolean },
): Promise<{ plan: SubscriptionPlan }> {
  return requestJson(`/api/v1/admin/plans/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteAdminPlan(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/admin/plans/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchTrialSettings(): Promise<{ settings: TrialPolicySettings | null }> {
  return requestJson('/api/v1/admin/trials/settings');
}

export function saveTrialSettings(
  settings: TrialPolicySettings,
): Promise<{ settings: TrialPolicySettings }> {
  return requestJson('/api/v1/admin/trials/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export function extendUserTrial(
  userId: string,
  extendDays: number,
  reason: string,
): Promise<{ trial: unknown }> {
  return requestJson(`/api/v1/admin/trials/${encodeURIComponent(userId)}/extend`, {
    method: 'POST',
    body: JSON.stringify({ extendDays, reason }),
  });
}

export function revokeUserTrial(
  userId: string,
  reason: string,
): Promise<{ trial: unknown; revokedPeers: number }> {
  return requestJson(`/api/v1/admin/trials/${encodeURIComponent(userId)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function fetchPaymentMethods(): Promise<{ paymentMethods: PaymentMethodRow[] }> {
  return requestJson('/api/v1/admin/payment-methods');
}

export function createPaymentMethod(
  payload: Omit<PaymentMethodRow, 'id'> & { id?: string },
): Promise<{ paymentMethod: PaymentMethodRow }> {
  return requestJson('/api/v1/admin/payment-methods', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePaymentMethod(
  id: string,
  payload: Omit<PaymentMethodRow, 'id'>,
): Promise<{ paymentMethod: PaymentMethodRow }> {
  return requestJson(`/api/v1/admin/payment-methods/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deletePaymentMethod(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/admin/payment-methods/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchFxRates(): Promise<{ fxRates: FxRateRow[] }> {
  return requestJson('/api/v1/admin/fx-rates');
}

export function updateFxRates(
  rates: Array<{ baseCurrency: string; quoteCurrency: 'XAF'; rate: number }>,
): Promise<{ fxRates: FxRateRow[] }> {
  return requestJson('/api/v1/admin/fx-rates', {
    method: 'PUT',
    body: JSON.stringify({ rates }),
  });
}

export function fetchNotificationConfig(): Promise<{ config: NotificationConfigRow | null }> {
  return requestJson('/api/v1/admin/notifications/config');
}

export function saveNotificationConfig(
  config: Omit<NotificationConfigRow, 'id'>,
): Promise<{ config: NotificationConfigRow }> {
  return requestJson('/api/v1/admin/notifications/config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export function fetchPaymentSubmissions(filters?: {
  status?: string;
  methodId?: string;
  planId?: string;
  search?: string;
}): Promise<{ submissions: PaymentSubmissionRow[] }> {
  const qs = new URLSearchParams();
  if (filters?.status) qs.set('status', filters.status);
  if (filters?.methodId) qs.set('methodId', filters.methodId);
  if (filters?.planId) qs.set('planId', filters.planId);
  if (filters?.search) qs.set('search', filters.search);
  const q = qs.toString();
  return requestJson(`/api/v1/admin/payments/submissions${q ? `?${q}` : ''}`);
}

export function reviewPaymentSubmissionApi(
  submissionId: string,
  payload: {
    decision: 'approved' | 'rejected' | 'evidence_requested';
    verificationNotes?: string;
    rejectionReason?: string;
    additionalEvidencePrompt?: string;
  },
): Promise<{ submission: PaymentSubmissionRow }> {
  return requestJson(`/api/v1/admin/payments/submissions/${encodeURIComponent(submissionId)}/review`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminSubscriptions(): Promise<{ subscriptions: ActiveSubscriptionRow[] }> {
  return requestJson('/api/v1/admin/subscriptions');
}

export function grantAdminSubscription(payload: {
  userId: string;
  planId: string;
  durationDays?: number;
  reason?: string;
}): Promise<{ subscription: ActiveSubscriptionRow }> {
  return requestJson('/api/v1/admin/subscriptions/grant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function actionAdminSubscription(
  subscriptionId: string,
  payload: {
    action: 'activate' | 'renew' | 'extend' | 'suspend' | 'cancel' | 'change_plan';
    extendDays?: number;
    planId?: string;
    reason?: string;
  },
): Promise<{ subscription: ActiveSubscriptionRow; revokedPeers: number }> {
  return requestJson(`/api/v1/admin/subscriptions/${encodeURIComponent(subscriptionId)}/action`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminEntitlements(): Promise<{ entitlements: VpnEntitlementRow[] }> {
  return requestJson('/api/v1/admin/entitlements');
}

export function actionAdminEntitlement(
  userId: string,
  payload: { action: 'revoke' | 'restore' | 'reconcile' | 'retry_provision'; reason?: string },
): Promise<{ entitlement: VpnEntitlementRow; revokedPeers: number }> {
  return requestJson(`/api/v1/admin/entitlements/${encodeURIComponent(userId)}/action`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function sweepEntitlements(): Promise<{
  expiredTrials: number;
  expiredSubscriptions: number;
  revokedPeers: number;
  remindersSent: number;
}> {
  return requestJson('/api/v1/admin/entitlements/sweep', { method: 'POST' });
}

export function fetchBillingReports(): Promise<BillingReportsBundle> {
  return requestJson('/api/v1/admin/billing/reports');
}

export function fetchSubscriptionAuditLogs(): Promise<{ auditLogs: SubscriptionAuditLogRow[] }> {
  return requestJson('/api/v1/admin/billing/audit-logs');
}

/**
 * Connects to /api/v1/admin/stream using fetch ReadableStream + Bearer auth
 * so JWTs never appear in URL query strings, seamlessly reconnecting across
 * serverless SSE cycles (Vercel / Netlify).
 */
export function subscribeToAdminStream(
  onEvent: (data: LiveTelemetryEvent) => void,
  onStatus: (status: 'live' | 'reconnecting' | 'error') => void,
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;

  const connect = async () => {
    while (!stopped) {
      controller = new AbortController();
      try {
        const resp = await apiFetch('/api/v1/admin/stream', {
          headers: { Accept: 'text/event-stream' },
          signal: controller.signal,
        });
        if (!resp.ok || !resp.body) {
          onStatus('error');
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        onStatus('live');
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        let reconnectReason = 'cycle';

        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            const eventLine = lines.find((l) => l.startsWith('event:'));
            const dataLine = lines.find((l) => l.startsWith('data:'));
            const eventName = eventLine?.slice(6).trim() || 'message';
            if (eventName === 'telemetry' && dataLine) {
              try {
                const parsed = JSON.parse(dataLine.slice(5).trim()) as LiveTelemetryEvent;
                onEvent(parsed);
              } catch {
                // Ignore malformed partial frame
              }
            } else if (eventName === 'reconnect' && dataLine) {
              try {
                const parsed = JSON.parse(dataLine.slice(5).trim()) as { reason?: string };
                if (parsed.reason) reconnectReason = parsed.reason;
              } catch {
                // Ignore
              }
            }
          }
        }
        if (!stopped) {
          if (reconnectReason !== 'buffered-cycle') {
            onStatus('reconnecting');
          }
          await new Promise((r) => setTimeout(r, reconnectReason === 'buffered-cycle' ? 3000 : 800));
        }
      } catch {
        if (!stopped) {
          onStatus('reconnecting');
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }
  };

  void connect();

  return () => {
    stopped = true;
    controller?.abort();
  };
}

// --- Public Website, Blog, SEO & Contact ---
export async function fetchPublicSite(): Promise<PublicSitePayload> {
  const resp = await fetch('/api/v1/public/site');
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  return (await resp.json()) as PublicSitePayload;
}

export async function fetchPublicArticles(category?: string): Promise<{ articles: BlogArticle[] }> {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  const resp = await fetch(`/api/v1/public/articles${q}`);
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  return (await resp.json()) as { articles: BlogArticle[] };
}

export async function fetchPublicArticleBySlug(slug: string): Promise<{ article: BlogArticle }> {
  const resp = await fetch(`/api/v1/public/articles/${encodeURIComponent(slug)}`);
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  return (await resp.json()) as { article: BlogArticle };
}

export async function submitContactInquiry(payload: {
  name: string;
  email: string;
  carrier?: string;
  subject: string;
  message: string;
}): Promise<{ ok: boolean; id: string; message: string }> {
  const resp = await fetch('/api/v1/public/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp));
  }
  return (await resp.json()) as { ok: boolean; id: string; message: string };
}

// --- Subscriber 500 GB Data Metering & Add-ons ---
export function fetchMyUsageSummary(): Promise<{
  summary: EntitlementUsageSummary;
  addons: DataAddonPackage[];
}> {
  return requestJson('/api/v1/usage/summary');
}

export function requestAddonTopUp(
  addonId: string,
  payload: { transactionReference: string; notes?: string },
): Promise<{ ok: boolean; message: string }> {
  return requestJson(`/api/v1/billing/addons/${encodeURIComponent(addonId)}/request`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// --- Super Admin CMS, Blog, Contact Messages, Usage & Add-ons ---
export function fetchAdminCms(): Promise<{
  siteConfig: SiteConfig | null;
  articles: BlogArticle[];
  contactMessages: ContactMessage[];
  addons: DataAddonPackage[];
}> {
  return requestJson('/api/v1/admin/cms');
}

export function saveAdminCms(patch: Partial<SiteConfig>): Promise<{ ok: boolean; siteConfig: SiteConfig }> {
  return requestJson('/api/v1/admin/cms', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function createBlogArticle(
  payload: Omit<BlogArticle, 'id' | 'publishedAt' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<{ article: BlogArticle }> {
  return requestJson('/api/v1/admin/articles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateBlogArticle(
  id: string,
  payload: Omit<BlogArticle, 'id' | 'publishedAt' | 'createdAt' | 'updatedAt'>,
): Promise<{ article: BlogArticle }> {
  return requestJson(`/api/v1/admin/articles/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteBlogArticle(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/admin/articles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function updateContactMessageStatus(
  id: string,
  status: 'new' | 'in_progress' | 'resolved' | 'archived',
  adminNotes?: string,
): Promise<{ contactMessage: ContactMessage }> {
  return requestJson(`/api/v1/admin/contact-messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, adminNotes }),
  });
}

export function fetchAdminUsageOverview(): Promise<AdminUsageOverviewResponse> {
  return requestJson('/api/v1/admin/usage/overview');
}

export function grantUserExtraDataApi(
  userId: string,
  extraGb: number,
  reason: string,
): Promise<{ ok: boolean; summary: EntitlementUsageSummary }> {
  return requestJson(`/api/v1/admin/usage/${encodeURIComponent(userId)}/grant-addon`, {
    method: 'POST',
    body: JSON.stringify({ extraGb, reason }),
  });
}

export function resetUserUsagePeriodApi(
  userId: string,
  applyRollover: boolean,
  reason: string,
): Promise<{ ok: boolean; summary: EntitlementUsageSummary }> {
  return requestJson(`/api/v1/admin/usage/${encodeURIComponent(userId)}/reset`, {
    method: 'POST',
    body: JSON.stringify({ applyRollover, reason }),
  });
}

export function updateUserQuotaPolicyApi(
  userId: string,
  payload: { quotaEnforcementMode: 'hard_cap' | 'throttle' | 'notify_only'; throttleLimitMbps: number; dataQuotaGb?: number },
): Promise<{ ok: boolean; summary: EntitlementUsageSummary }> {
  return requestJson(`/api/v1/admin/usage/${encodeURIComponent(userId)}/policy`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function createDataAddonApi(
  payload: Omit<DataAddonPackage, 'id'> & { id?: string },
): Promise<{ addon: DataAddonPackage }> {
  return requestJson('/api/v1/admin/addons', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDataAddonApi(
  id: string,
  payload: Omit<DataAddonPackage, 'id'>,
): Promise<{ addon: DataAddonPackage }> {
  return requestJson(`/api/v1/admin/addons/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteDataAddonApi(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/v1/admin/addons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// --- Super Admin Runtime Platform, Dual Domains & Secrets Governance ---
export function fetchRuntimeConfig(): Promise<{ config: RuntimePlatformConfigView }> {
  return requestJson('/api/v1/admin/runtime-config');
}

export function saveRuntimeConfig(payload: {
  appUrl?: string;
  apiDomain?: string;
  secondaryAppUrl?: string;
  secondaryApiDomain?: string;
  androidPackageName?: string;
  androidSha256CertFingerprint?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpFrom?: string;
  databaseUrl?: string;
  databaseUrlUnpooled?: string;
  jwtAccessSecret?: string;
  jwtRefreshSecret?: string;
  passwordResetSecret?: string;
  wgAgentSharedSecret?: string;
  smtpPassword?: string;
  resendApiKey?: string;
  clearSecretKeys?: SecretConfigKey[];
}): Promise<{ ok: boolean; config: RuntimePlatformConfigView }> {
  return requestJson('/api/v1/admin/runtime-config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function rotateRuntimeSecretApi(key: RotatableSecretKey): Promise<{
  ok: boolean;
  key: RotatableSecretKey;
  generatedSecret: string;
  config: RuntimePlatformConfigView;
}> {
  return requestJson('/api/v1/admin/runtime-config/rotate-secret', {
    method: 'POST',
    body: JSON.stringify({ key }),
  });
}

export function testRuntimeDatabaseUrl(
  connectionString: string,
): Promise<NeonDbConnectionTestResult> {
  return requestJson('/api/v1/admin/runtime-config/test-db', {
    method: 'POST',
    body: JSON.stringify({ connectionString }),
  });
}

export function testRuntimeEmailDelivery(toEmail: string): Promise<TestEmailResult> {
  return requestJson('/api/v1/admin/runtime-config/test-email', {
    method: 'POST',
    body: JSON.stringify({ toEmail }),
  });
}

// --- Developer API Keys, Secrets & Client Projects Portal ---
export function fetchDeveloperWorkspace(): Promise<DeveloperWorkspaceResponse> {
  return requestJson('/api/v1/developer/workspace');
}

export function createDeveloperProjectApi(payload: {
  name: string;
  description?: string;
  webhookUrl?: string;
  allowedOrigins?: string[];
}): Promise<{ project: DeveloperProjectView; webhookSecret: string }> {
  return requestJson('/api/v1/developer/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDeveloperProjectApi(
  id: string,
  payload: {
    name?: string;
    description?: string;
    webhookUrl?: string;
    status?: 'active' | 'disabled';
  },
): Promise<{ project: DeveloperProjectView }> {
  return requestJson(`/api/v1/developer/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function rotateProjectWebhookSecretApi(projectId: string): Promise<{
  projectId: string;
  webhookSecret: string;
  webhookSecretPreview: string;
}> {
  return requestJson(`/api/v1/developer/projects/${encodeURIComponent(projectId)}/rotate-webhook-secret`, {
    method: 'POST',
  });
}

export function createDeveloperApiKeyApi(payload: {
  projectId: string;
  name: string;
  environment: 'live' | 'sandbox';
  scopes?: string[];
  expiresInDays?: number;
}): Promise<{
  key: DeveloperApiKeyView;
  secretKey: string;
  hmacSigningSecret: string;
}> {
  return requestJson('/api/v1/developer/keys', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function rotateDeveloperApiKeyApi(keyId: string): Promise<{
  revokedKeyId: string;
  key: DeveloperApiKeyView;
  secretKey: string;
  hmacSigningSecret: string;
}> {
  return requestJson(`/api/v1/developer/keys/${encodeURIComponent(keyId)}/rotate`, {
    method: 'POST',
  });
}

export function revokeDeveloperApiKeyApi(keyId: string): Promise<{ ok: boolean; id: string }> {
  return requestJson(`/api/v1/developer/keys/${encodeURIComponent(keyId)}`, {
    method: 'DELETE',
  });
}

export async function testDeveloperGatewayWhoami(rawSecretKey: string): Promise<Record<string, unknown>> {
  const resp = await fetch('/api/v1/dev/whoami', {
    headers: { 'X-API-Key': rawSecretKey.trim() },
  });
  const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(String(body.error || `Gateway returned HTTP ${resp.status}`));
  }
  return body;
}

export function fetchAdminDeveloperOverview(): Promise<AdminDeveloperOverviewResponse> {
  return requestJson('/api/v1/admin/developer/overview');
}

export function adminRevokeDeveloperKeyApi(
  keyId: string,
  reason: string,
): Promise<{ ok: boolean; key: DeveloperApiKeyView }> {
  return requestJson(`/api/v1/admin/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}


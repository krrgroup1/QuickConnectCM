import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Code2,
  CreditCard,
  Database,
  Globe,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
  Settings,
  Shield,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewPanel } from './components/OverviewPanel';
import { ServersPanel } from './components/ServersPanel';
import { PeersPanel } from './components/PeersPanel';
import { UsersAndBillingPanel } from './components/UsersAndBillingPanel';
import { ConfigAndDiagnosticsPanel } from './components/ConfigAndDiagnosticsPanel';
import { RepoExplorerPanel } from './components/RepoExplorerPanel';
import { WebsiteAndSeoAdminPanel } from './components/WebsiteAndSeoAdminPanel';
import { SubscriberPortal } from './components/SubscriberPortal';
import { PublicWebsite } from './components/public/PublicWebsite';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  bootstrapFirstAdmin,
  fetchAdminOverview,
  fetchBootstrapStatus,
  fetchHealth,
  loginAccount,
  logoutAdmin,
  seedBaselineCatalog,
  signupSubscriber,
  subscribeToAdminStream,
} from './lib/apiClient';
import type {
  AdminOverviewBundle,
  AuthSessionUser,
  BootstrapStatusResponse,
  HealthResponse,
  LiveTelemetryEvent,
} from './types/vpn';

type NavTab = 'overview' | 'servers' | 'peers' | 'billing' | 'cms' | 'config' | 'source';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'servers', label: 'Server Fleet', icon: Server },
  { id: 'peers', label: 'WireGuard Peers', icon: KeyRound },
  { id: 'billing', label: 'Users & Billing', icon: CreditCard },
  { id: 'cms', label: 'Website & SEO', icon: Globe },
  { id: 'config', label: 'Config & Diagnostics', icon: Settings },
  { id: 'source', label: 'Android & VPS Code', icon: Code2 },
];

function ConsoleApp() {
  const [bootStatus, setBootStatus] = useState<BootstrapStatusResponse | null>(null);
  const [apiHealth, setApiHealth] = useState<HealthResponse | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthSessionUser | null>(null);

  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(() => {
    const p = window.location.pathname.replace(/\/+$/, '');
    return p === '/login' || p === '/register' || p === '/admin';
  });
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(() =>
    window.location.pathname.replace(/\/+$/, '') === '/register' ? 'signup' : 'signin',
  );
  const [displayName, setDisplayName] = useState('');
  const [carrierHint, setCarrierHint] = useState('MTN Cameroon');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewBundle | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<LiveTelemetryEvent | null>(null);
  const [streamStatus, setStreamStatus] = useState<'live' | 'reconnecting' | 'error'>('reconnecting');
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const checkSystemReadiness = useCallback(async () => {
    setBootLoading(true);
    try {
      const [status, health] = await Promise.all([fetchBootstrapStatus(), fetchHealth()]);
      setBootStatus(status);
      setApiHealth(health);
    } catch {
      setBootStatus(null);
      setApiHealth(null);
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkSystemReadiness();
  }, [checkSystemReadiness]);

  const refreshAll = useCallback(async () => {
    if (!currentUser) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const bundle = await fetchAdminOverview();
      setOverview(bundle);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Neon workspace');
    } finally {
      setLoadingData(false);
    }
  }, [currentUser]);

  const isAdminSession =
    currentUser?.role === 'admin' || currentUser?.role === 'super_admin';

  useEffect(() => {
    if (!currentUser || !isAdminSession) return;
    void refreshAll();
    const unsubscribe = subscribeToAdminStream(
      (event) => {
        setLiveTelemetry(event);
      },
      (status) => {
        setStreamStatus(status);
      },
    );
    return unsubscribe;
  }, [currentUser, isAdminSession, refreshAll]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      if (bootStatus && !bootStatus.adminExists) {
        const user = await bootstrapFirstAdmin({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
        });
        setCurrentUser(user);
        setBootStatus({ neonConfigured: true, adminExists: true });
      } else if (authMode === 'signup') {
        const user = await signupSubscriber({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          carrierHint,
        });
        setCurrentUser(user);
      } else {
        const user = await loginAccount(email.trim(), password);
        setCurrentUser(user);
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setCurrentUser(null);
    setOverview(null);
    await checkSystemReadiness();
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#0B0D10] text-zinc-400 flex items-center justify-center text-sm">
        Connecting to QuickConnect CM Neon Control Plane...
      </div>
    );
  }

  // State 1: Neon DATABASE_URL not configured in environment yet
  if (!bootStatus || !bootStatus.neonConfigured) {
    return (
      <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-xl w-full bg-[#12161C] border border-zinc-800 rounded-xl p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#F97316]/15 border border-[#F97316]/40 flex items-center justify-center">
                <Database className="w-5 h-5 text-[#F97316]" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-white">QuickConnect CM</h1>
                <p className="text-xs text-zinc-400">Neon Cloud PostgreSQL Configuration Required</p>
              </div>
            </div>
            <span className="text-xs font-mono text-amber-400">SETUP_REQUIRED</span>
          </div>

          <p className="text-sm text-zinc-300 leading-relaxed">
            QuickConnect CM uses <strong className="text-white">Neon Cloud PostgreSQL</strong> exclusively via Drizzle ORM and Argon2id authentication. No local fallback database is permitted.
          </p>

          <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-4 space-y-2 text-xs font-mono text-zinc-300">
            <div className="text-zinc-400"># 1. Configure Secrets / .env</div>
            <div>DATABASE_URL="postgresql://user:pass@ep-...-pooler.neon.tech/neondb?sslmode=require"</div>
            <div>DATABASE_URL_UNPOOLED="postgresql://user:pass@ep-....neon.tech/neondb?sslmode=require"</div>
            <div className="text-zinc-400 pt-2"># 2. Apply Drizzle 48-table schema</div>
            <div>npm run db:migrate</div>
          </div>

          {apiHealth && (
            <div className="text-xs font-mono text-zinc-400 flex items-center justify-between border-t border-zinc-800 pt-4">
              <span>API Status: {apiHealth.service}</span>
              <span>Uptime: {apiHealth.uptimeSeconds}s</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void checkSystemReadiness()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] transition-colors inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> Re-check Neon Connection
          </button>
        </div>
      </div>
    );
  }

  // State 2: Neon connected, Drizzle migrations not applied yet
  if (bootStatus.migrationsRequired) {
    return (
      <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#12161C] border border-zinc-800 rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3">
            <Database className="w-5 h-5 text-[#F97316]" />
            <h1 className="text-lg font-semibold text-white">Apply Neon Drizzle Migrations</h1>
          </div>
          <p className="text-sm text-zinc-300">
            Neon is reachable, but the 48-table schema has not been migrated yet. Run the Drizzle migration command from the project root:
          </p>
          <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200">
            npm run db:migrate
          </pre>
          {bootStatus.error && (
            <p className="text-xs font-mono text-red-400 break-words">{bootStatus.error}</p>
          )}
          <button
            type="button"
            onClick={() => void checkSystemReadiness()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C]"
          >
            Verify Migration & Continue
          </button>
        </div>
      </div>
    );
  }

  // State 3: Public Website default OR Auth Sign-In / Sign-Up / First-Run Super Admin Bootstrap
  if (!currentUser) {
    const isFirstRunClaim = !bootStatus.adminExists;
    if (!showAuthScreen) {
      return (
        <PublicWebsite
          adminExists={bootStatus.adminExists}
          onOpenAuth={(mode) => {
            setAuthMode(mode);
            setAuthError(null);
            setShowAuthScreen(true);
          }}
        />
      );
    }

    return (
      <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex items-center justify-center p-6">
        <form
          onSubmit={handleAuthSubmit}
          className="max-w-md w-full bg-[#12161C] border border-zinc-800 rounded-xl p-8 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowAuthScreen(false)}
              className="text-zinc-400 hover:text-[#F97316]"
            >
              ← Back to QuickConnect CM Website
            </button>
            <PWAInstallButton />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#F97316]/15 border border-[#F97316]/40 flex items-center justify-center">
                <Shield className="w-5 h-5 text-[#F97316]" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-white">QuickConnect CM</h1>
                <p className="text-xs text-zinc-400">
                  {isFirstRunClaim
                    ? 'First-Run Super Admin Bootstrap (Neon)'
                    : authMode === 'signup'
                    ? 'Create Subscriber VPN Account'
                    : 'Admin Console & Subscriber Portal'}
                </p>
              </div>
            </div>
            <PWAInstallButton />
          </div>

          {!isFirstRunClaim && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0D10] border border-zinc-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setAuthError(null);
                }}
                className={`py-1.5 rounded-md font-medium transition-colors ${
                  authMode === 'signin' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError(null);
                }}
                className={`py-1.5 rounded-md font-medium transition-colors ${
                  authMode === 'signup' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Subscriber Sign Up
              </button>
            </div>
          )}

          <p className="text-sm text-zinc-300 leading-relaxed">
            {isFirstRunClaim
              ? 'Create the initial Super Administrator account in Neon Cloud PostgreSQL. This claim endpoint locks permanently once created.'
              : authMode === 'signup'
              ? 'Register for QuickConnect CM to start a 7-day free trial, select a plan, or submit MTN MoMo / Orange Money / international payments.'
              : 'Sign in with your Neon-backed Super Admin or Subscriber account (Argon2id + rotating JWT).'}
          </p>

          {authError && (
            <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-3.5 py-2.5 rounded-lg text-xs">
              {authError}
            </div>
          )}

          <div className="space-y-3 text-sm">
            {(isFirstRunClaim || authMode === 'signup') && (
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">
                  {isFirstRunClaim ? 'Operator Display Name' : 'Full Name'}
                </span>
                <input
                  required
                  minLength={2}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={isFirstRunClaim ? 'Lead Network Engineer' : 'Jean Dupont'}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3.5 py-2 text-white"
                />
              </label>
            )}
            {!isFirstRunClaim && authMode === 'signup' && (
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Primary Mobile Carrier</span>
                <select
                  value={carrierHint}
                  onChange={(e) => setCarrierHint(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3.5 py-2 text-white"
                >
                  <option value="MTN Cameroon">MTN Cameroon</option>
                  <option value="Orange Cameroon">Orange Cameroon</option>
                  <option value="Wi-Fi / Fiber">Wi-Fi / Fiber</option>
                  <option value="International">International</option>
                </select>
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@quickconnectcm.online"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3.5 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">
                Password {isFirstRunClaim || authMode === 'signup' ? '(10+ characters)' : ''}
              </span>
              <input
                type="password"
                required
                minLength={isFirstRunClaim || authMode === 'signup' ? 10 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3.5 py-2 text-white"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={authSubmitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] disabled:opacity-50 transition-colors"
          >
            {authSubmitting
              ? 'Authenticating...'
              : isFirstRunClaim
              ? 'Claim Super Admin & Seed Neon'
              : authMode === 'signup'
              ? 'Create Account & Continue'
              : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  if (!isAdminSession) {
    return <SubscriberPortal user={currentUser} onLogout={handleLogout} />;
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex flex-col lg:flex-row">
      {/* Sidebar Workspace Navigation */}
      <aside className="lg:w-64 shrink-0 bg-[#0E1116] border-b lg:border-b-0 lg:border-r border-zinc-800/80 flex flex-col justify-between">
        <div>
          <div className="h-16 px-5 border-b border-zinc-800/80 flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-[#F97316] shrink-0" />
            <span className="font-semibold tracking-tight text-white whitespace-nowrap">
              QuickConnect CM
            </span>
          </div>
          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#181D25] text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/50'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-[#F97316]' : 'text-zinc-500'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:flex p-4 border-t border-zinc-800/80 items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/src/assets/images/avatar_admin_operator_1797426642937.jpg"
              alt="QuickConnect CM operator portrait"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-zinc-700 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate uppercase">
                {currentUser.role}
              </div>
              <div className="text-[11px] text-zinc-400 truncate">{currentUser.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Sign out"
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-zinc-800/80 flex items-center justify-between gap-8">
          <div className="text-sm text-zinc-400 whitespace-nowrap truncate">
            QuickConnect CM <span className="mx-1.5 text-zinc-600">/</span>{' '}
            <span className="text-zinc-100 font-medium">{activeNavLabel}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loadingData}
              className="px-3.5 py-1.5 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-200 hover:border-zinc-700 whitespace-nowrap shrink-0"
            >
              {loadingData ? 'Syncing Neon...' : 'Refresh Data'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {loadError && (
            <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-xs font-mono break-words">
              {loadError}
            </div>
          )}

          {!overview && activeTab !== 'source' ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              Loading Neon operational workspace...
            </div>
          ) : (
            <>
              {activeTab === 'overview' && overview && (
                <OverviewPanel
                  overview={overview}
                  liveTelemetry={liveTelemetry}
                  streamStatus={streamStatus}
                  onSeedBaseline={async () => {
                    await seedBaselineCatalog();
                    await refreshAll();
                  }}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                />
              )}

              {activeTab === 'servers' && overview && (
                <ServersPanel
                  servers={overview.servers}
                  locations={overview.locations}
                  healthChecks={overview.healthChecks}
                  peers={overview.peers}
                  settings={overview.settings}
                  onRefresh={refreshAll}
                />
              )}

              {activeTab === 'peers' && overview && (
                <PeersPanel peers={overview.peers} onRefresh={refreshAll} />
              )}

              {activeTab === 'billing' && overview && (
                <UsersAndBillingPanel
                  currentUserRole={currentUser.role}
                  users={overview.users}
                  plans={overview.plans}
                  tiers={overview.tiers || []}
                  locations={overview.locations}
                  payments={overview.payments}
                  paymentSubmissions={overview.paymentSubmissions || []}
                  paymentMethods={overview.paymentMethods || []}
                  providers={overview.providers}
                  activeSubscriptions={overview.activeSubscriptions}
                  trials={overview.trials}
                  settings={overview.settings}
                  onRefresh={refreshAll}
                />
              )}

              {activeTab === 'cms' && overview && (
                <WebsiteAndSeoAdminPanel
                  siteConfig={overview.siteConfig ?? null}
                  articles={overview.articles || []}
                  contactMessages={overview.contactMessages || []}
                  onRefresh={refreshAll}
                />
              )}

              {activeTab === 'config' && overview && (
                <ConfigAndDiagnosticsPanel
                  currentUserRole={currentUser.role}
                  settings={overview.settings}
                  tickets={overview.tickets}
                  auditLogs={overview.auditLogs}
                  onRefresh={refreshAll}
                />
              )}
            </>
          )}

          {activeTab === 'source' && <RepoExplorerPanel />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ConsoleApp />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}

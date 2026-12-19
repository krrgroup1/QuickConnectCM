import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cookie,
  Database,
  Download,
  Globe2,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  Menu,
  MessageCircle,
  Phone,
  Radio,
  Server,
  Shield,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import {
  fetchPublicArticleBySlug,
  fetchPublicArticles,
  fetchPublicSite,
  submitContactInquiry,
} from '../../lib/apiClient';
import { PWAInstallButton } from '../PWAInstallButton';
import { QcVpnDeviceApp } from '../QcVpnDeviceApp';
import { SeoHead } from './SeoHead';
import { AdSenseSlot, ensureAdSenseScript } from './AdSenseSlot';
import type { BlogArticle, PublicSitePayload, SubscriptionPlan } from '../../types/vpn';

export type PublicPageRoute =
  | 'home'
  | 'about'
  | 'features'
  | 'servers'
  | 'pricing'
  | 'how-it-works'
  | 'android-app'
  | 'blog'
  | 'blog-article'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'refund';

interface PublicWebsiteProps {
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  adminExists: boolean;
}

const COOKIE_CONSENT_STORAGE_KEY = 'qcm_cookie_consent_v1';

function parsePathname(pathname: string): { page: PublicPageRoute; slug?: string } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return { page: 'home' };
  if (clean === '/about') return { page: 'about' };
  if (clean === '/features') return { page: 'features' };
  if (clean === '/servers') return { page: 'servers' };
  if (clean === '/pricing') return { page: 'pricing' };
  if (clean === '/how-it-works') return { page: 'how-it-works' };
  if (clean === '/android-app') return { page: 'android-app' };
  if (clean === '/blog') return { page: 'blog' };
  if (clean.startsWith('/blog/')) {
    return { page: 'blog-article', slug: decodeURIComponent(clean.slice('/blog/'.length)) };
  }
  if (clean === '/faq') return { page: 'faq' };
  if (clean === '/contact') return { page: 'contact' };
  if (clean === '/privacy') return { page: 'privacy' };
  if (clean === '/terms') return { page: 'terms' };
  if (clean === '/refund') return { page: 'refund' };
  return { page: 'home' };
}

function renderMarkdownBlocks(markdown: string): React.ReactNode[] {
  const blocks = markdown.split(/\n{2,}/);
  return blocks.map((block, idx) => {
    const trimmed = block.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('## ')) {
      return (
        <h2 key={idx} className="text-xl sm:text-2xl font-semibold text-white pt-4 font-['Plus_Jakarta_Sans']">
          {trimmed.slice(3)}
        </h2>
      );
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h3 key={idx} className="text-lg font-semibold text-white pt-2 font-['Plus_Jakarta_Sans']">
          {trimmed.slice(4)}
        </h3>
      );
    }
    if (trimmed.startsWith('- ')) {
      const items = trimmed
        .split('\n')
        .map((line) => line.replace(/^- /, '').trim())
        .filter(Boolean);
      return (
        <ul key={idx} className="space-y-2 pl-5 list-disc text-zinc-300 leading-relaxed">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={idx} className="text-zinc-300 leading-relaxed text-[15px] sm:text-base">
        {trimmed}
      </p>
    );
  });
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({ onOpenAuth, adminExists }) => {
  const [routeState, setRouteState] = useState<{ page: PublicPageRoute; slug?: string }>(() =>
    parsePathname(window.location.pathname),
  );
  const [data, setData] = useState<PublicSitePayload | null>(null);
  const [allArticles, setAllArticles] = useState<BlogArticle[]>([]);
  const [activeArticle, setActiveArticle] = useState<BlogArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState<'XAF' | 'USD' | 'EUR'>('XAF');
  const [pricingCategory, setPricingCategory] = useState<'all' | 'vpn_consumer' | 'developer_api'>(
    'all',
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [articleSearch, setArticleSearch] = useState('');

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactCarrier, setContactCarrier] = useState('MTN Cameroon');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactResult, setContactResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Cookie consent
  const [cookieAccepted, setCookieAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY) === 'accepted';
    } catch {
      return false;
    }
  });

  const navigate = useCallback((path: string) => {
    const clean = path.startsWith('/') ? path : `/${path}`;
    if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
    setRouteState(parsePathname(clean));
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setRouteState(parsePathname(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Support PWA protocol_handlers (web+qcvpn://...) and share_target (/contact?title=&text=&url=)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const proto = params.get('qcvpn');
    if (proto) {
      const cleaned = proto
        .replace(/^web\+qcvpn:\/?\/?/i, '')
        .replace(/^\/+/, '')
        .split(/[?#]/)[0]
        .toLowerCase();
      const allowedRoutes = new Set([
        'about',
        'features',
        'servers',
        'pricing',
        'how-it-works',
        'android-app',
        'blog',
        'faq',
        'contact',
        'privacy',
        'terms',
        'refund',
      ]);
      if (cleaned === 'login' || cleaned === 'portal' || cleaned === 'register') {
        onOpenAuth(cleaned === 'register' ? 'signup' : 'signin');
      } else if (allowedRoutes.has(cleaned)) {
        navigate(`/${cleaned}`);
      }
    }

    const sharedTitle = params.get('title')?.trim() || '';
    const sharedText = params.get('text')?.trim() || '';
    const sharedUrl = params.get('url')?.trim() || '';
    if (sharedTitle || sharedText || sharedUrl) {
      if (window.location.pathname.replace(/\/+$/, '') === '/contact') {
        if (sharedTitle) setContactSubject(sharedTitle.slice(0, 120));
        const combined = [sharedText, sharedUrl].filter(Boolean).join('\n\n');
        if (combined) setContactMessage(combined.slice(0, 2000));
      }
    }
  }, [navigate, onOpenAuth]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [sitePayload, articlesRes] = await Promise.all([
          fetchPublicSite(),
          fetchPublicArticles(),
        ]);
        if (!active) return;
        setData(sitePayload);
        setAllArticles(articlesRes.articles);
      } catch {
        // Keep partial graceful fallback empty state
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (routeState.page !== 'blog-article' || !routeState.slug) {
      setActiveArticle(null);
      return;
    }
    const slug = routeState.slug;
    const localHit = allArticles.find((a) => a.slug === slug) || null;
    if (localHit) setActiveArticle(localHit);
    void fetchPublicArticleBySlug(slug)
      .then((res) => setActiveArticle(res.article))
      .catch(() => {
        if (!localHit) setActiveArticle(null);
      });
  }, [routeState.page, routeState.slug, allArticles]);

  const site = data?.siteConfig || null;
  const plans = data?.plans || [];
  const addons = data?.addons || [];

  useEffect(() => {
    ensureAdSenseScript(site?.adsenseEnabled, site?.adsenseClientId);
  }, [site?.adsenseEnabled, site?.adsenseClientId]);

  const featured500Plan = useMemo(
    () =>
      plans.find((p) => p.code === '500gb_monthly' || p.dataQuotaGb === 500) ||
      plans.find((p) => p.priceXaf > 0) ||
      null,
    [plans],
  );

  const blogCategories = useMemo(() => {
    const cats = Array.from(new Set(allArticles.map((a) => a.category)));
    return ['ALL', ...cats];
  }, [allArticles]);

  const filteredArticles = useMemo(() => {
    return allArticles.filter((art) => {
      const catMatch = selectedCategory === 'ALL' || art.category === selectedCategory;
      const q = articleSearch.trim().toLowerCase();
      const textMatch =
        !q ||
        art.title.toLowerCase().includes(q) ||
        art.excerpt.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [allArticles, selectedCategory, articleSearch]);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactBusy(true);
    setContactResult(null);
    try {
      const res = await submitContactInquiry({
        name: contactName,
        email: contactEmail,
        carrier: contactCarrier,
        subject: contactSubject,
        message: contactMessage,
      });
      setContactResult({ ok: true, text: res.message });
      setContactSubject('');
      setContactMessage('');
    } catch (err) {
      setContactResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to send message right now.',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const acceptCookies = () => {
    try {
      localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, 'accepted');
    } catch {
      // Ignore storage failures
    }
    setCookieAccepted(true);
  };

  const formatPlanPrice = (plan: SubscriptionPlan) => {
    const val = plan.convertedPrices?.[currency] ?? plan.effectivePriceXaf ?? plan.priceXaf;
    if (val === 0) return 'FREE';
    return `${val.toLocaleString()} ${currency}`;
  };

  const routeCanonicalPath =
    routeState.page === 'home'
      ? '/'
      : routeState.page === 'blog-article' && routeState.slug
      ? `/blog/${routeState.slug}`
      : `/${routeState.page}`;

  return (
    <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex flex-col font-['DM_Sans']">
      <SeoHead
        routeKey={routeState.page === 'blog-article' ? 'blog' : routeState.page}
        canonicalPath={routeCanonicalPath}
        siteConfig={site}
        article={activeArticle}
      />

      {site?.announcementEnabled && site.announcementText && (
        <div className="bg-[#161B22] border-b border-zinc-800/80 px-4 py-2 text-center text-xs text-zinc-200">
          <span>{site.announcementText}</span>
          {site.announcementLink && (
            <button
              type="button"
              onClick={() => navigate(site.announcementLink)}
              className="ml-2 text-[#F97316] underline hover:text-orange-400"
            >
              Learn more
            </button>
          )}
        </div>
      )}

      {/* Top Bar Contract: Single-Row Navigation, 3 Clean Zones, No Pills Next to Brand */}
      <header className="sticky top-0 z-40 h-16 bg-[#0B0D10]/95 backdrop-blur border-b border-zinc-800/80">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <img src="/icon.svg" alt="QC VPN" className="w-8 h-8 rounded-full shrink-0" />
            <span className="font-semibold text-base tracking-tight text-white whitespace-nowrap font-['Plus_Jakarta_Sans']">
              {site?.siteName || 'QC VPN'}
            </span>
          </button>

          {/* Zone 2: Primary Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm">
            {[
              ['Features', '/features', 'features'],
              ['VPN Servers', '/servers', 'servers'],
              ['Pricing', '/pricing', 'pricing'],
              ['500 GB Package', '/how-it-works', 'how-it-works'],
              ['Guides', '/blog', 'blog'],
              ['Android App', '/android-app', 'android-app'],
            ].map(([label, path, key]) => {
              const active =
                routeState.page === key ||
                (key === 'blog' && routeState.page === 'blog-article');
              return (
                <button
                  key={path}
                  type="button"
                  onClick={() => navigate(path)}
                  className={`whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'text-white font-medium' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Auth Actions */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="text-sm text-zinc-300 hover:text-white whitespace-nowrap shrink-0 px-2 py-1"
            >
              {adminExists ? 'Sign In' : 'Admin Setup'}
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {site?.heroPrimaryCta || 'Get Started'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-zinc-800 text-zinc-300"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden bg-[#0E1116] border-b border-zinc-800 px-4 py-3 grid grid-cols-2 gap-2 text-sm">
            {[
              ['Features', '/features'],
              ['VPN Servers', '/servers'],
              ['Pricing', '/pricing'],
              ['500 GB Package', '/how-it-works'],
              ['Guides & Blog', '/blog'],
              ['Android App', '/android-app'],
              ['FAQ', '/faq'],
              ['Contact', '/contact'],
            ].map(([label, path]) => (
              <button
                key={path}
                type="button"
                onClick={() => navigate(path)}
                className="text-left px-3 py-2 rounded-lg text-zinc-300 hover:bg-zinc-800/60"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1">
        {loading && !data ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-24 text-center text-sm text-zinc-400">
            Loading QC VPN from Neon PostgreSQL...
          </div>
        ) : (
          <>
            {/* HOME VIEW */}
            {routeState.page === 'home' && (
              <>
                {/* Hero Section */}
                <section className="border-b border-zinc-800/70">
                  <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                    <div className="lg:col-span-7 space-y-6">
                      <div className="text-xs font-mono uppercase tracking-wider text-[#F97316]">
                        {site?.tagline || 'Private WireGuard VPN for Cameroon & Mobile'}
                      </div>
                      <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12] font-['Plus_Jakarta_Sans']">
                        {site?.heroHeadline || 'Private, steady internet wherever you connect.'}
                      </h1>
                      <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-2xl">
                        {site?.heroSubheadline ||
                          'QC VPN encrypts your connection on MTN Cameroon, Orange Cameroon, and public Wi-Fi with fast WireGuard keys and built-in ad-blocking Data Saver.'}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => onOpenAuth('signup')}
                          className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold transition-colors"
                        >
                          {site?.heroPrimaryCta || 'Get Started'}
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/android-app')}
                          className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-zinc-700 hover:border-zinc-500 text-zinc-100 text-sm font-medium transition-colors"
                        >
                          <Smartphone className="w-4 h-4 text-[#F97316]" />
                          {site?.heroSecondaryCta || 'Download Android App'}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/pricing')}
                          className="inline-flex items-center gap-1.5 px-3 py-3 text-sm text-zinc-300 hover:text-white"
                        >
                          {site?.heroTertiaryCta || 'Explore Plans'}
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-4 pt-6 border-t border-zinc-800/80 text-xs font-mono">
                        <div>
                          <div className="text-zinc-500 uppercase">Tunnel Protocol</div>
                          <div className="text-zinc-100 text-sm mt-1">WireGuard Curve25519</div>
                        </div>
                        <div>
                          <div className="text-zinc-500 uppercase">
                            {site?.freeUnlimitedVpnEnabled === false ? 'Flagship Allowance' : 'VPN Service Tier'}
                          </div>
                          <div className="text-white text-sm mt-1 tabular-nums">
                            {site?.freeUnlimitedVpnEnabled === false
                              ? `${data?.dataPolicy?.defaultPackageQuotaGb ?? 500} GB Quota`
                              : 'Free & Unlimited'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500 uppercase">Cameroon Profiles</div>
                          <div className="text-zinc-100 text-sm mt-1">MTN · Orange · Wi-Fi</div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-5">
                      <div className="bg-[#12161C] border border-zinc-800/90 rounded-xl overflow-hidden">
                        <img
                          src={site?.heroImageUrl || '/src/assets/images/hero_vpn_shield_1797512083562.jpg'}
                          alt="QC VPN WireGuard encryption shield"
                          className="w-full h-64 sm:h-80 object-cover"
                        />
                        <div className="p-4 border-t border-zinc-800/80 flex items-center justify-between text-xs font-mono text-zinc-400">
                          <span className="inline-flex items-center gap-1.5 text-emerald-400">
                            <Lock className="w-3.5 h-3.5" /> Hardware Keystore Isolated
                          </span>
                          <span>
                            MTU {data?.vpnDefaults?.defaultMtu ?? 1280} · Keepalive{' '}
                            {data?.vpnDefaults?.keepaliveSeconds ?? 25}s
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 500 GB Service Allowance & Cameroon Transparency Highlight */}
                <section className="border-b border-zinc-800/70 bg-[#0E1116]">
                  <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                    <div className="lg:col-span-5">
                      <div className="bg-[#12161C] border border-zinc-800 rounded-xl overflow-hidden">
                        <img
                          src="/src/assets/images/network_cameroon_bridge_1797512084358.jpg"
                          alt="Encrypted mobile connectivity across Cameroon"
                          className="w-full h-64 object-cover"
                        />
                        <div className="p-4 border-t border-zinc-800 space-y-1 text-xs font-mono">
                          <div className="text-zinc-400">DEFAULT TELEMETRY METERING</div>
                          <div className="text-white">
                            Thresholds: {data?.dataPolicy?.usageWarningThresholdsCsv || '75,90,100'}% alerts ·{' '}
                            {data?.dataPolicy?.defaultPackageQuotaGb ?? 500} GB package ceiling
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 space-y-4">
                      <div className="text-xs font-mono uppercase tracking-wider text-[#F97316]">
                        Real Plan Limits
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                        {site?.package500Title || '500 GB Monthly VPN Plan'}
                      </h2>
                      <p className="text-sm font-medium text-zinc-200">
                        {site?.package500Subtitle ||
                          'Real server-side traffic limits with live dashboard counters'}
                      </p>
                      <p className="text-sm text-zinc-300 leading-relaxed">
                        {site?.package500Description}
                      </p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        {site?.package500FairUseSummary}
                      </p>
                      <div className="bg-[#12161C] border border-amber-800/50 rounded-lg p-4 text-xs text-amber-200/95 leading-relaxed">
                        <strong className="text-amber-300">Honest data note:</strong>{' '}
                        {site?.package500CarrierDisclaimer}
                      </div>
                    </div>
                  </div>
                </section>

                <div className="max-w-7xl mx-auto px-4 sm:px-6">
                  <AdSenseSlot
                    enabled={site?.adsenseEnabled}
                    clientId={site?.adsenseClientId}
                    slotId={site?.adsenseSlotHeader}
                    format="horizontal"
                  />
                </div>

                {/* Features Grid */}
                <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8 border-b border-zinc-800/70">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono uppercase text-[#F97316]">Why People Use QC VPN</div>
                      <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                        Built for privacy, lighter data use, and everyday reliability
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/features')}
                      className="text-sm text-[#F97316] hover:underline inline-flex items-center gap-1"
                    >
                      All Technical Features <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {(site?.featuresJson || []).map((feat, i) => (
                      <div
                        key={i}
                        className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-2.5"
                      >
                        <div className="text-[11px] font-mono uppercase text-[#F97316]">
                          {feat.category}
                        </div>
                        <h3 className="text-base font-semibold text-white font-['Plus_Jakarta_Sans']">
                          {feat.title}
                        </h3>
                        <p className="text-sm text-zinc-400 leading-relaxed">{feat.description}</p>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Pricing Showcase (Top 4 Plans) */}
                <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8 border-b border-zinc-800/70">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono uppercase text-[#F97316]">
                        Simple Local Billing
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                        Clear Plans &amp; {data?.trialPolicy.trialDurationDays ?? 7}-Day Free Trial
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                        {(
                          [
                            ['all', 'All'],
                            ['vpn_consumer', 'VPN'],
                            ['developer_api', 'Developer API'],
                          ] as const
                        ).map(([cat, label]) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setPricingCategory(cat)}
                            className={`px-2.5 py-1 rounded text-xs font-medium ${
                              pricingCategory === cat ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                        {(['XAF', 'USD', 'EUR'] as const).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setCurrency(c)}
                            className={`px-3 py-1 rounded text-xs font-mono ${
                              currency === c ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                            }`}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                    {plans
                      .filter((p) => {
                        if (pricingCategory === 'all') return true;
                        if (pricingCategory === 'developer_api') {
                          return p.planCategory === 'developer_api' || p.planCategory === 'bundle';
                        }
                        return p.planCategory !== 'developer_api';
                      })
                      .slice(0, 4)
                      .map((plan) => (
                      <div
                        key={plan.id}
                        className={`bg-[#12161C] border rounded-xl p-6 flex flex-col justify-between space-y-5 ${
                          plan.dataQuotaGb === 500
                            ? 'border-[#F97316]/70'
                            : 'border-zinc-800/80'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-semibold text-white">{plan.name}</h3>
                              <div className="text-[11px] font-mono uppercase text-zinc-500">
                                {plan.planCategory === 'developer_api'
                                  ? 'DEVELOPER API'
                                  : plan.planCategory === 'bundle'
                                  ? 'VPN + API BUNDLE'
                                  : `${plan.billingPeriod} · ${
                                      plan.unlimitedData ? 'Unlimited' : `${plan.dataQuotaGb} GB`
                                    }`}
                              </div>
                            </div>
                            <span className="text-xs font-mono text-zinc-400">
                              {plan.durationDays === 0 ? 'FREE' : `${plan.durationDays}d`}
                            </span>
                          </div>
                          <div className="text-2xl font-bold font-mono tabular-nums text-white">
                            {formatPlanPrice(plan)}
                          </div>
                          <p className="text-xs text-zinc-400 leading-relaxed">{plan.description}</p>
                          <ul className="space-y-1.5 pt-2 border-t border-zinc-800/70 text-xs text-zinc-300">
                            <li>
                              Speed:{' '}
                              <span className="font-mono text-white">
                                {plan.unlimitedBandwidth ? 'Uncapped' : `${plan.bandwidthLimitMbps} Mbps`}
                              </span>
                            </li>
                            <li>
                              Devices:{' '}
                              <span className="font-mono text-white">
                                {plan.maxDevices} devices · {plan.maxSimultaneousConnections} conn
                              </span>
                            </li>
                            {(plan.apiMaxKeys || 0) > 0 && (
                              <li className="font-mono text-[#F97316]">
                                API: {plan.apiMaxProjects} proj · {plan.apiMaxKeys} keys ·{' '}
                                {(plan.apiMonthlyRequestLimit || 0).toLocaleString()} req/mo
                              </li>
                            )}
                            {plan.featuresJson.slice(0, 3).map((f) => (
                              <li key={f} className="text-zinc-400">
                                · {f}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenAuth('signup')}
                          className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition-colors"
                        >
                          {plan.priceXaf === 0 ? 'Start Free Account' : 'Select Plan & Pay'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Live Infrastructure & Target Locations */}
                <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-6 border-b border-zinc-800/70">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono uppercase text-[#F97316]">
                        Real Neon Fleet Registry
                      </div>
                      <h2 className="text-2xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                        Verified WireGuard Endpoints &amp; Planned Regions
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/servers')}
                      className="text-sm text-[#F97316] hover:underline inline-flex items-center gap-1"
                    >
                      View Server Status <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {(data?.onlineServers || []).length === 0 ? (
                    <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-3">
                      <div className="text-sm font-medium text-white">
                        No live WireGuard VPS endpoints are registered as online yet.
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed max-w-3xl">
                        QC VPN never displays simulated server nodes or synthetic ping metrics. Once an administrator registers a Debian/Ubuntu WireGuard VPS in Neon and runs a verified TCP health probe, live online locations appear here automatically. Planned rollout regions ({data?.plannedLocations.length ?? 0}):{' '}
                        <span className="font-mono text-zinc-300">
                          {(data?.plannedLocations || [])
                            .slice(0, 8)
                            .map((l) => `${l.countryCode}·${l.city}`)
                            .join(', ')}
                        </span>
                        .
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {data!.onlineServers.map((srv) => (
                        <div
                          key={srv.id}
                          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-4 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-[#F97316]">{srv.countryCode}</span>
                            <span className="text-emerald-400 uppercase">{srv.status}</span>
                          </div>
                          <div className="font-semibold text-white">{srv.city}, {srv.country}</div>
                          <div className="text-xs font-mono text-zinc-400">
                            {srv.name} · {srv.tier.toUpperCase()} · {srv.bandwidthPolicyMbps} Mbps
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* How It Works */}
                <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8 border-b border-zinc-800/70">
                  <div>
                    <div className="text-xs font-mono uppercase text-[#F97316]">Onboarding Flow</div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                      How QC VPN Works
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
                    {(site?.howItWorksJson || []).map((step) => (
                      <div
                        key={step.stepNumber}
                        className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-2"
                      >
                        <div className="text-xs font-mono text-[#F97316]">
                          STEP 0{step.stepNumber}
                        </div>
                        <h3 className="text-base font-semibold text-white">{step.title}</h3>
                        <p className="text-xs text-zinc-400 leading-relaxed">{step.description}</p>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Featured Educational Blog Articles */}
                <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8 border-b border-zinc-800/70">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono uppercase text-[#F97316]">
                        Knowledge Centre ({allArticles.length} Guides)
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                        VPN Privacy, Cameroon Networks &amp; WireGuard Guides
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/blog')}
                      className="text-sm text-[#F97316] hover:underline inline-flex items-center gap-1"
                    >
                      Browse All {allArticles.length} Guides <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {allArticles.slice(0, 3).map((art) => (
                      <article
                        key={art.id}
                        className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <img
                            src={art.coverImageUrl || '/src/assets/images/article_wireguard_crypto_1797512085510.jpg'}
                            alt={art.imageAltText}
                            className="w-full h-44 object-cover border-b border-zinc-800/70"
                          />
                          <div className="p-5 space-y-2">
                            <div className="text-[11px] font-mono text-[#F97316] uppercase">
                              {art.category} · {art.readingMinutes} min read
                            </div>
                            <h3 className="text-base font-semibold text-white leading-snug">
                              {art.title}
                            </h3>
                            <p className="text-xs text-zinc-400 leading-relaxed">{art.excerpt}</p>
                          </div>
                        </div>
                        <div className="px-5 pb-5">
                          <button
                            type="button"
                            onClick={() => navigate(`/blog/${art.slug}`)}
                            className="text-xs font-medium text-[#F97316] hover:underline inline-flex items-center gap-1"
                          >
                            Read Full Guide <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>

                {/* FAQ Accordion */}
                <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-6">
                  <div className="text-center space-y-2">
                    <div className="text-xs font-mono uppercase text-[#F97316]">FAQ</div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                      Frequently Asked Questions
                    </h2>
                  </div>
                  <div className="space-y-3">
                    {(site?.faqsJson || []).slice(0, 8).map((faq, idx) => {
                      const open = openFaqIdx === idx;
                      return (
                        <div
                          key={idx}
                          className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setOpenFaqIdx(open ? null : idx)}
                            className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 text-sm font-medium text-white"
                          >
                            <span>{faq.question}</span>
                            <ChevronDown
                              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                                open ? 'rotate-180 text-[#F97316]' : ''
                              }`}
                            />
                          </button>
                          {open && (
                            <div className="px-5 pb-4 text-xs sm:text-sm text-zinc-300 leading-relaxed border-t border-zinc-800/50 pt-3">
                              {faq.answer}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={() => navigate('/faq')}
                      className="text-xs text-[#F97316] hover:underline"
                    >
                      View All {(site?.faqsJson || []).length} Questions →
                    </button>
                  </div>
                  <AdSenseSlot
                    enabled={site?.adsenseEnabled}
                    clientId={site?.adsenseClientId}
                    slotId={site?.adsenseSlotFooter}
                    format="auto"
                  />
                </section>
              </>
            )}

            {/* ABOUT VIEW */}
            {routeState.page === 'about' && (
              <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-8">
                <div className="space-y-3 border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">About QC VPN</div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    {site?.aboutTitle}
                  </h1>
                  <p className="text-zinc-300 leading-relaxed">{site?.aboutBody}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {(site?.securityHighlightsJson || []).map((item, i) => (
                    <div key={i} className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-2">
                      <div className="text-xs font-mono text-[#F97316] uppercase">{item.category}</div>
                      <h2 className="font-semibold text-white">{item.title}</h2>
                      <p className="text-sm text-zinc-400 leading-relaxed">{item.description}</p>
                    </div>
                  ))}
                </div>
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-4">
                  <div className="text-xs font-mono uppercase text-[#F97316]">
                    Editorial Standards &amp; How We Stay Free
                  </div>
                  <h2 className="text-xl font-semibold text-white font-['Plus_Jakarta_Sans']">
                    Practical guides written from real network testing—never hype
                  </h2>
                  <div className="space-y-3 text-sm text-zinc-300 leading-relaxed">
                    <p>
                      Every guide in our Knowledge Centre is written to solve real problems faced by mobile users in Cameroon and beyond: keeping Wi-Fi browsing private in cafes and campuses, tuning WireGuard MTU 1280 for steady MTN and Orange handovers, and stretching prepaid data bundles with honest DNS ad blocking instead of risky cheat apps.
                    </p>
                    <p>
                      Personal QC VPN access is free and unlimited for active accounts who bring their own Wi-Fi or mobile data. To cover server hosting, security updates, and editorial maintenance without charging everyday users, public web pages and guides may display clearly labeled Google AdSense advertisements. We never inject advertisements inside your encrypted VPN tunnel.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('/blog')}
                      className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold"
                    >
                      Browse All {allArticles.length} Guides
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/contact')}
                      className="px-4 py-2 rounded-lg border border-zinc-700 hover:border-zinc-500 text-zinc-200 text-xs font-medium"
                    >
                      Contact Our Team
                    </button>
                  </div>
                </div>
                <AdSenseSlot
                  enabled={site?.adsenseEnabled}
                  clientId={site?.adsenseClientId}
                  slotId={site?.adsenseSlotFooter}
                  format="auto"
                />
              </section>
            )}

            {/* FEATURES VIEW */}
            {routeState.page === 'features' && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-10">
                <div className="space-y-2 border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">Technical Capabilities</div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    WireGuard VPN Security &amp; Cameroon Carrier Optimization
                  </h1>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {(site?.featuresJson || []).map((feat, i) => (
                    <div key={i} className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-3">
                      <div className="text-xs font-mono text-[#F97316] uppercase">{feat.category}</div>
                      <h2 className="text-lg font-semibold text-white">{feat.title}</h2>
                      <p className="text-sm text-zinc-400 leading-relaxed">{feat.description}</p>
                    </div>
                  ))}
                </div>
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-4">
                  <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                    <Radio className="w-4 h-4 text-[#F97316]" /> Cameroon Network Profiles Stored in Neon
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    {(data?.carriers || []).map((c) => (
                      <div key={c.id} className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-4 space-y-1">
                        <div className="text-white font-semibold">{c.carrierName}</div>
                        <div className="text-zinc-400">MCC {c.mcc} · MNC {c.mnc}</div>
                        <div className="text-[#F97316]">
                          MTU {c.recommendedMtu} · Keepalive {c.recommendedKeepaliveSec}s
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <AdSenseSlot
                  enabled={site?.adsenseEnabled}
                  clientId={site?.adsenseClientId}
                  slotId={site?.adsenseSlotFooter}
                  format="auto"
                />
              </section>
            )}

            {/* SERVERS VIEW */}
            {routeState.page === 'servers' && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8">
                <div className="space-y-2 border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">Live Fleet Registry</div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    VPN Server Infrastructure Status
                  </h1>
                  <p className="text-sm text-zinc-400">
                    Real-time query of verified online WireGuard nodes in Neon PostgreSQL.
                  </p>
                </div>

                {(data?.onlineServers || []).length === 0 ? (
                  <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-8 space-y-4">
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <Server className="w-5 h-5 text-[#F97316]" />
                      No Online WireGuard Nodes Currently Registered
                    </div>
                    <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
                      Administrators register real VPS instances in the Operations Console and verify TCP reachability before nodes become available to subscribers. Below are the configured deployment target regions.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {data!.onlineServers.map((srv) => (
                      <div key={srv.id} className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-2">
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-[#F97316]">{srv.countryCode}</span>
                          <span className="text-emerald-400 uppercase">{srv.status}</span>
                        </div>
                        <div className="text-lg font-semibold text-white">{srv.city}, {srv.country}</div>
                        <div className="text-xs font-mono text-zinc-400">
                          {srv.name} · Port {srv.udpPort} · {srv.tier.toUpperCase()} Tier
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-3">
                  <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                    <Globe2 className="w-4 h-4 text-[#F97316]" /> Planned Deployment Locations (
                    {data?.plannedLocations.length ?? 0})
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {(data?.plannedLocations || []).map((loc) => (
                      <div
                        key={loc.id}
                        className="bg-[#12161C] border border-zinc-800/80 rounded-lg p-3 text-xs"
                      >
                        <div className="font-mono text-[#F97316]">{loc.countryCode}</div>
                        <div className="text-white font-medium mt-0.5">{loc.city}</div>
                        <div className="text-zinc-500">{loc.country}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* PRICING VIEW */}
            {routeState.page === 'pricing' && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-12">
                <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-6">
                  <div>
                    <div className="text-xs font-mono uppercase text-[#F97316]">Pricing &amp; Quotas</div>
                    <h1 className="text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                      Subscription Plans, Tiers &amp; Extra Data Packages
                    </h1>
                    <p className="text-sm text-zinc-400 mt-1">
                      {site?.freeUnlimitedVpnEnabled === false
                        ? `Includes ${data?.trialPolicy.trialDurationDays ?? 7}-day eligible free trial (${data?.trialPolicy.trialDataQuotaGb ?? 25} GB) and the 500 GB Service Allowance Package.`
                        : 'Personal QC VPN access is free & unlimited (supported by ads on public pages; bring your own Wi-Fi or mobile data). Paid plans below cover optional Developer API access and priority bundles.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                      {(
                        [
                          ['all', 'All Plans'],
                          ['vpn_consumer', 'Consumer VPN'],
                          ['developer_api', 'Developer API & Bundles'],
                        ] as const
                      ).map(([cat, label]) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setPricingCategory(cat)}
                          className={`px-3 py-1 rounded text-xs font-medium ${
                            pricingCategory === cat ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                      {(['XAF', 'USD', 'EUR'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCurrency(c)}
                          className={`px-3 py-1 rounded text-xs font-mono ${
                            currency === c ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {plans
                    .filter((p) => {
                      if (pricingCategory === 'all') return true;
                      if (pricingCategory === 'developer_api') {
                        return p.planCategory === 'developer_api' || p.planCategory === 'bundle';
                      }
                      return p.planCategory !== 'developer_api';
                    })
                    .map((plan) => (
                    <div
                      key={plan.id}
                      className={`bg-[#12161C] border rounded-xl p-6 flex flex-col justify-between space-y-5 ${
                        plan.dataQuotaGb === 500 || plan.planCategory === 'developer_api'
                          ? 'border-[#F97316]'
                          : 'border-zinc-800'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex justify-between items-start gap-2">
                          <div>
                            <h2 className="text-lg font-semibold text-white">{plan.name}</h2>
                            <div className="text-xs font-mono text-zinc-500 uppercase">
                              {plan.planCategory === 'developer_api'
                                ? `DEVELOPER API · ${plan.billingPeriod}`
                                : plan.planCategory === 'bundle'
                                ? `VPN + API BUNDLE · ${plan.dataQuotaGb} GB`
                                : `${plan.billingPeriod} · ${
                                    plan.unlimitedData ? 'Unlimited' : `${plan.dataQuotaGb} GB Allowance`
                                  }`}
                            </div>
                          </div>
                          <span className="text-xs font-mono text-zinc-400">
                            {plan.durationDays === 0 ? 'FREE' : `${plan.durationDays} days`}
                          </span>
                        </div>
                        <div className="text-3xl font-bold font-mono tabular-nums text-white">
                          {formatPlanPrice(plan)}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{plan.description}</p>
                        {plan.fairUseNote && (
                          <div className="text-[11px] font-mono text-zinc-300 bg-[#0B0D10] border border-zinc-800 rounded p-2.5">
                            {plan.fairUseNote}
                          </div>
                        )}
                        <ul className="space-y-1.5 text-xs text-zinc-300 pt-2 border-t border-zinc-800/70">
                          <li>
                            Bandwidth: {plan.unlimitedBandwidth ? 'Uncapped' : `${plan.bandwidthLimitMbps} Mbps`}
                          </li>
                          <li>
                            Simultaneous: {plan.maxDevices} devices · {plan.maxSimultaneousConnections} connections
                          </li>
                          {(plan.apiMaxKeys || 0) > 0 && (
                            <li className="font-mono text-[#F97316]">
                              Developer API: {plan.apiMaxProjects} projects · {plan.apiMaxKeys} keys ·{' '}
                              {(plan.apiMonthlyRequestLimit || 0).toLocaleString()} req/mo ({plan.apiRateLimitPerMin} req/min)
                            </li>
                          )}
                          {plan.featuresJson.map((f) => (
                            <li key={f} className="text-zinc-400">· {f}</li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('signup')}
                        className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-medium"
                      >
                        Choose {plan.name}
                      </button>
                    </div>
                  ))}
                </div>

                {addons.length > 0 && (
                  <div className="space-y-4">
                    <h2 className="text-xl font-semibold text-white">Optional Extra Data Add-On Packages</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {addons.map((addon) => (
                        <div key={addon.id} className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-2">
                          <div className="text-sm font-semibold text-white">{addon.name}</div>
                          <div className="text-xl font-bold font-mono text-[#F97316]">
                            +{addon.extraDataGb} GB · {addon.priceXaf.toLocaleString()} XAF
                          </div>
                          <p className="text-xs text-zinc-400">{addon.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="bg-[#12161C] border border-amber-800/50 rounded-xl p-5 text-xs text-amber-200 leading-relaxed">
                  <strong>Important Transparency Notice:</strong> {site?.package500CarrierDisclaimer}
                </div>
              </section>
            )}

            {/* HOW IT WORKS / 500 GB VIEW */}
            {routeState.page === 'how-it-works' && (
              <section className="max-w-5xl mx-auto px-4 sm:px-6 py-16 space-y-10">
                <div className="space-y-3 border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">How QC VPN Works</div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    {site?.package500Title} &amp; End-to-End Tunnel Architecture
                  </h1>
                  <p className="text-zinc-300 leading-relaxed">{site?.package500Description}</p>
                </div>

                {featured500Plan && (
                  <div className="bg-[#12161C] border border-[#F97316]/60 rounded-xl p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                    <div>
                      <div className="text-xs font-mono text-zinc-400 uppercase">Default Allowance</div>
                      <div className="text-2xl font-bold font-mono text-white mt-1">
                        {featured500Plan.dataQuotaGb} GB
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-mono text-zinc-400 uppercase">Daily / Fair-Use Policy</div>
                      <div className="text-2xl font-bold font-mono text-white mt-1">
                        {featured500Plan.dailyQuotaGb || data?.dataPolicy?.fairUseDailyCapGb || 50} GB / day cap
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-mono text-zinc-400 uppercase">Alert Thresholds</div>
                      <div className="text-2xl font-bold font-mono text-[#F97316] mt-1">
                        {data?.dataPolicy?.usageWarningThresholdsCsv || '75,90,100'}%
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {(site?.howItWorksJson || []).map((step) => (
                    <div key={step.stepNumber} className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-2">
                      <div className="text-xs font-mono text-[#F97316]">STEP 0{step.stepNumber}</div>
                      <h2 className="text-lg font-semibold text-white">{step.title}</h2>
                      <p className="text-sm text-zinc-400 leading-relaxed">{step.description}</p>
                    </div>
                  ))}
                </div>

                <div className="bg-[#12161C] border border-amber-800/50 rounded-xl p-5 text-xs text-amber-200 leading-relaxed">
                  <strong>Carrier &amp; Sponsored Connectivity Policy:</strong> {site?.package500CarrierDisclaimer}
                </div>
              </section>
            )}

            {/* ANDROID APP VIEW */}
            {routeState.page === 'android-app' && (
              <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                  <div className="lg:col-span-7 space-y-6">
                    <div className="border-b border-zinc-800 pb-6 space-y-3">
                      <div className="text-xs font-mono uppercase text-[#F97316]">
                        Native Android WireGuard Client &amp; PWA
                      </div>
                      <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                        QC VPN for Android (v{site?.androidAppVersion || '1.0.0'})
                      </h1>
                      <p className="text-zinc-300 leading-relaxed">{site?.androidUpdateNotes}</p>
                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <a
                          href={site?.androidPlayStoreUrl || site?.androidApkDownloadUrl || '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-medium"
                        >
                          <Download className="w-4 h-4" />
                          {site?.androidPlayStoreUrl
                            ? 'Open Google Play Store'
                            : 'Download Android Client Package'}
                        </a>
                        <PWAInstallButton />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-3">
                        <h2 className="font-semibold text-white flex items-center gap-2">
                          <KeyRound className="w-4 h-4 text-[#F97316]" /> Verified Tunnel Security
                        </h2>
                        <p className="text-sm text-zinc-400 leading-relaxed">
                          The QC VPN Android client only displays green <strong>Connected</strong> once Android&apos;s <code className="text-zinc-200">VpnService</code> tunnel interface, WireGuard state (<code className="text-zinc-200">UP</code>), and an active cryptographic handshake are all verified simultaneously.
                        </p>
                        <div className="text-xs font-mono text-zinc-400">
                          Minimum Android SDK: API {site?.androidMinSdk ?? 26} (Android 8.0+)
                        </div>
                      </div>

                      <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-3">
                        <h2 className="font-semibold text-white flex items-center gap-2">
                          <Database className="w-4 h-4 text-[#F97316]" /> Play Store Data Safety Disclosure
                        </h2>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {site?.androidPrivacyDisclosures}
                        </p>
                        <ul className="space-y-1.5 text-xs text-zinc-300 pt-2 border-t border-zinc-800/70">
                          {(site?.androidDataSafetyJson || []).map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5">
                    <QcVpnDeviceApp
                      servers={data?.onlineServers ?? []}
                      site={site}
                      onOpenAuth={() => onOpenAuth('signin')}
                      framed={true}
                    />
                  </div>
                </div>
              </section>
            )}

            {/* BLOG INDEX VIEW */}
            {routeState.page === 'blog' && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8">
                <div className="space-y-3 border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">
                    Educational Knowledge Centre
                  </div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    Cameroon VPN, Mobile Security &amp; WireGuard Engineering Guides
                  </h1>
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <div className="flex flex-wrap gap-2">
                      {blogCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setSelectedCategory(cat)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            selectedCategory === cat
                              ? 'border-[#F97316] bg-[#F97316]/15 text-white'
                              : 'border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <input
                      type="search"
                      value={articleSearch}
                      onChange={(e) => setArticleSearch(e.target.value)}
                      placeholder="Search guides..."
                      className="bg-[#12161C] border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 w-full sm:w-72"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredArticles.map((art) => (
                    <article
                      key={art.id}
                      className="bg-[#12161C] border border-zinc-800 rounded-xl overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        <img
                          src={art.coverImageUrl}
                          alt={art.imageAltText}
                          className="w-full h-44 object-cover border-b border-zinc-800"
                        />
                        <div className="p-5 space-y-2">
                          <div className="text-[11px] font-mono uppercase text-[#F97316]">
                            {art.category} · {art.readingMinutes} min read
                          </div>
                          <h2 className="text-base font-semibold text-white">{art.title}</h2>
                          <p className="text-xs text-zinc-400 leading-relaxed">{art.excerpt}</p>
                        </div>
                      </div>
                      <div className="px-5 pb-5 flex items-center justify-between text-xs">
                        <span className="text-zinc-500">{art.authorName}</span>
                        <button
                          type="button"
                          onClick={() => navigate(`/blog/${art.slug}`)}
                          className="text-[#F97316] font-medium hover:underline inline-flex items-center gap-1"
                        >
                          Read Guide <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <AdSenseSlot
                  enabled={site?.adsenseEnabled}
                  clientId={site?.adsenseClientId}
                  slotId={site?.adsenseSlotArticle}
                  format="auto"
                />
              </section>
            )}

            {/* SINGLE BLOG ARTICLE VIEW */}
            {routeState.page === 'blog-article' && (
              <article className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-8">
                {!activeArticle ? (
                  <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-8 text-center space-y-4">
                    <div className="text-lg font-semibold text-white">Article not found</div>
                    <button
                      type="button"
                      onClick={() => navigate('/blog')}
                      className="text-sm text-[#F97316] hover:underline"
                    >
                      ← Back to Knowledge Centre
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-4">
                      <button
                        type="button"
                        onClick={() => navigate('/blog')}
                        className="text-xs font-mono text-zinc-400 hover:text-[#F97316]"
                      >
                        ← Guides / {activeArticle.category}
                      </button>
                      <h1 className="text-3xl sm:text-4xl font-bold text-white leading-tight font-['Plus_Jakarta_Sans']">
                        {activeArticle.title}
                      </h1>
                      <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-zinc-400">
                        <span>{activeArticle.authorName}</span>
                        <span>·</span>
                        <span>{activeArticle.readingMinutes} min read</span>
                        <span>·</span>
                        <span>{new Date(activeArticle.publishedAt).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <img
                      src={activeArticle.coverImageUrl}
                      alt={activeArticle.imageAltText}
                      className="w-full h-64 sm:h-80 object-cover rounded-xl border border-zinc-800"
                    />

                    <div className="space-y-4">{renderMarkdownBlocks(activeArticle.contentMarkdown)}</div>

                    <AdSenseSlot
                      enabled={site?.adsenseEnabled}
                      clientId={site?.adsenseClientId}
                      slotId={site?.adsenseSlotArticle}
                      format="fluid"
                    />

                    {activeArticle.internalLinksJson && activeArticle.internalLinksJson.length > 0 && (
                      <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-3">
                        <div className="text-xs font-mono uppercase text-[#F97316] flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5" /> Related QC VPN Guides
                        </div>
                        <div className="flex flex-wrap gap-3">
                          {activeArticle.internalLinksJson.map((lnk) => (
                            <button
                              key={lnk.slug}
                              type="button"
                              onClick={() => navigate(`/blog/${lnk.slug}`)}
                              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-zinc-800 hover:border-[#F97316] text-xs text-zinc-200"
                            >
                              {lnk.label} →
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="font-semibold text-white">Ready to secure your connection?</div>
                        <div className="text-xs text-zinc-400">
                          Start an eligible {data?.trialPolicy.trialDurationDays ?? 7}-day trial or explore the 500 GB Service Allowance Package.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('signup')}
                        className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold"
                      >
                        Create Account
                      </button>
                    </div>
                  </>
                )}
              </article>
            )}

            {/* FULL FAQ VIEW */}
            {routeState.page === 'faq' && (
              <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-6">
                <div className="border-b border-zinc-800 pb-6 space-y-2">
                  <div className="text-xs font-mono uppercase text-[#F97316] flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5" /> Support Knowledge Base
                  </div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    Frequently Asked Questions
                  </h1>
                </div>
                <div className="space-y-3">
                  {(site?.faqsJson || []).map((faq, idx) => (
                    <div key={idx} className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-2">
                      <div className="text-[11px] font-mono uppercase text-[#F97316]">{faq.category}</div>
                      <h2 className="text-base font-semibold text-white">{faq.question}</h2>
                      <p className="text-sm text-zinc-300 leading-relaxed">{faq.answer}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* CONTACT VIEW */}
            {routeState.page === 'contact' && (
              <section className="max-w-5xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-5 space-y-4">
                  <div className="text-xs font-mono uppercase text-[#F97316]">Get in Touch</div>
                  <h1 className="text-3xl font-bold text-white font-['Plus_Jakarta_Sans']">
                    Contact Support &amp; Carrier Partnerships
                  </h1>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Reach our network engineering and billing verification team directly. Inquiries are persisted safely in Neon PostgreSQL.
                  </p>
                  <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
                    {site?.contactEmail?.trim() && (
                      <div className="flex items-center gap-2 text-zinc-200">
                        <Mail className="w-4 h-4 text-[#F97316] shrink-0" />
                        <a href={`mailto:${site.contactEmail.trim()}`} className="hover:text-[#F97316]">
                          {site.contactEmail.trim()}
                        </a>
                      </div>
                    )}
                    {site?.supportPhone?.trim() && (
                      <div className="flex items-center gap-2 text-zinc-200">
                        <Phone className="w-4 h-4 text-[#F97316] shrink-0" />
                        <a href={`tel:${site.supportPhone.trim()}`} className="font-mono hover:text-[#F97316]">
                          {site.supportPhone.trim()}
                        </a>
                      </div>
                    )}
                    {site?.supportWhatsapp?.trim() && (
                      <div className="flex items-center gap-2 text-zinc-200">
                        <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                        <a
                          href={`https://wa.me/${site.supportWhatsapp.replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono hover:text-emerald-300"
                        >
                          WhatsApp: {site.supportWhatsapp.trim()}
                        </a>
                      </div>
                    )}
                    {site?.supportHours?.trim() && (
                      <div className="flex items-center gap-2 text-zinc-400">
                        <Wifi className="w-4 h-4 text-[#F97316] shrink-0" /> {site.supportHours}
                      </div>
                    )}
                    {site?.contactLocation?.trim() && (
                      <div className="flex items-center gap-2 text-zinc-400">
                        <Globe2 className="w-4 h-4 text-[#F97316] shrink-0" /> {site.contactLocation}
                      </div>
                    )}
                  </div>

                  {(site?.momoMtnNumber?.trim() || site?.momoOrangeNumber?.trim()) && (
                    <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
                      <div className="font-mono uppercase text-[11px] text-[#F97316]">
                        Mobile Money Verification Contacts
                      </div>
                      {site.momoMtnNumber?.trim() && (
                        <div className="space-y-0.5">
                          <div className="text-zinc-300 font-semibold">MTN Mobile Money</div>
                          <div className="font-mono text-white">{site.momoMtnNumber.trim()}</div>
                          {site.momoMtnAccountName?.trim() && (
                            <div className="text-zinc-400">{site.momoMtnAccountName.trim()}</div>
                          )}
                        </div>
                      )}
                      {site.momoOrangeNumber?.trim() && (
                        <div className="space-y-0.5 pt-2 border-t border-zinc-800/70">
                          <div className="text-zinc-300 font-semibold">Orange Money</div>
                          <div className="font-mono text-white">{site.momoOrangeNumber.trim()}</div>
                          {site.momoOrangeAccountName?.trim() && (
                            <div className="text-zinc-400">{site.momoOrangeAccountName.trim()}</div>
                          )}
                        </div>
                      )}
                      {site.momoContactInstructions?.trim() && (
                        <p className="text-zinc-400 leading-relaxed pt-2 border-t border-zinc-800/70">
                          {site.momoContactInstructions.trim()}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleContactSubmit}
                  className="lg:col-span-7 bg-[#12161C] border border-zinc-800 rounded-xl p-6 space-y-4 text-sm"
                >
                  {contactResult && (
                    <div
                      className={`px-4 py-3 rounded-lg text-xs border ${
                        contactResult.ok
                          ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                          : 'bg-red-950/40 border-red-800 text-red-200'
                      }`}
                    >
                      {contactResult.text}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-xs text-zinc-400">Full Name</span>
                      <input
                        required
                        minLength={2}
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-zinc-400">Email Address</span>
                      <input
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-xs text-zinc-400">Mobile Operator / Network</span>
                      <select
                        value={contactCarrier}
                        onChange={(e) => setContactCarrier(e.target.value)}
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      >
                        <option value="MTN Cameroon">MTN Cameroon</option>
                        <option value="Orange Cameroon">Orange Cameroon</option>
                        <option value="Wi-Fi / Fiber">Wi-Fi / Fiber</option>
                        <option value="Partnership / Business">Partnership / Business</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-zinc-400">Subject</span>
                      <input
                        required
                        minLength={3}
                        value={contactSubject}
                        onChange={(e) => setContactSubject(e.target.value)}
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs text-zinc-400">Message</span>
                    <textarea
                      required
                      minLength={10}
                      rows={5}
                      value={contactMessage}
                      onChange={(e) => setContactMessage(e.target.value)}
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={contactBusy}
                    className="px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-medium disabled:opacity-50"
                  >
                    {contactBusy ? 'Sending...' : 'Send Inquiry'}
                  </button>
                </form>
              </section>
            )}

            {/* LEGAL & POLICY VIEWS */}
            {(routeState.page === 'privacy' ||
              routeState.page === 'terms' ||
              routeState.page === 'refund') && (
              <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-8">
                <div className="border-b border-zinc-800 pb-6">
                  <div className="text-xs font-mono uppercase text-[#F97316]">
                    Compliance &amp; Legal Disclosure
                  </div>
                  <h1 className="text-3xl font-bold text-white mt-1 font-['Plus_Jakarta_Sans']">
                    {routeState.page === 'privacy'
                      ? 'Privacy Policy & Cookie Compliance'
                      : routeState.page === 'terms'
                      ? 'Terms of Service & Acceptable Use'
                      : 'Refund & Subscription Policy'}
                  </h1>
                </div>

                {routeState.page === 'privacy' && (
                  <div className="space-y-6">
                    <div className="space-y-4">
                      {renderMarkdownBlocks(site?.privacyPolicyBody || '')}
                    </div>
                    <div className="pt-4 border-t border-zinc-800 space-y-4">
                      {renderMarkdownBlocks(site?.cookiePolicyBody || '')}
                    </div>
                  </div>
                )}

                {routeState.page === 'terms' && (
                  <div className="space-y-6">
                    <div className="space-y-4">{renderMarkdownBlocks(site?.termsBody || '')}</div>
                    <div className="pt-4 border-t border-zinc-800 space-y-4">
                      {renderMarkdownBlocks(site?.acceptableUsePolicyBody || '')}
                    </div>
                  </div>
                )}

                {routeState.page === 'refund' && (
                  <div className="space-y-6">
                    <div className="space-y-4">
                      {renderMarkdownBlocks(site?.refundPolicyBody || '')}
                    </div>
                    <div className="pt-4 border-t border-zinc-800 space-y-4">
                      {renderMarkdownBlocks(site?.subscriptionPolicyBody || '')}
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {/* Editorial Footer */}
      <footer className="bg-[#0E1116] border-t border-zinc-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
          <div className="space-y-3 md:col-span-1">
            <div className="flex items-center gap-2 text-white font-semibold text-sm">
              <img src="/icon.svg" alt="QC VPN" className="w-6 h-6 rounded-full shrink-0" />
              <span>{site?.siteName || 'QC VPN'}</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">{site?.footerSummary}</p>
            <div className="text-zinc-500 font-mono">
              {[site?.contactLocation?.trim(), site?.contactEmail?.trim(), site?.supportPhone?.trim()]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-mono uppercase text-zinc-400">Platform</div>
            <div className="flex flex-col gap-1.5 text-zinc-300">
              <button type="button" onClick={() => navigate('/features')} className="text-left hover:text-[#F97316]">Features</button>
              <button type="button" onClick={() => navigate('/servers')} className="text-left hover:text-[#F97316]">VPN Servers</button>
              <button type="button" onClick={() => navigate('/pricing')} className="text-left hover:text-[#F97316]">Pricing &amp; 500 GB Plans</button>
              <button type="button" onClick={() => navigate('/android-app')} className="text-left hover:text-[#F97316]">Android App &amp; PWA</button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-mono uppercase text-zinc-400">Resources</div>
            <div className="flex flex-col gap-1.5 text-zinc-300">
              <button type="button" onClick={() => navigate('/about')} className="text-left hover:text-[#F97316]">About Us</button>
              <button type="button" onClick={() => navigate('/blog')} className="text-left hover:text-[#F97316]">Educational Guides</button>
              <button type="button" onClick={() => navigate('/faq')} className="text-left hover:text-[#F97316]">FAQ</button>
              <button type="button" onClick={() => navigate('/contact')} className="text-left hover:text-[#F97316]">Contact Support</button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-mono uppercase text-zinc-400">Legal &amp; Governance</div>
            <div className="flex flex-col gap-1.5 text-zinc-300">
              <button type="button" onClick={() => navigate('/privacy')} className="text-left hover:text-[#F97316]">Privacy &amp; Cookie Policy</button>
              <button type="button" onClick={() => navigate('/terms')} className="text-left hover:text-[#F97316]">Terms &amp; Acceptable Use</button>
              <button type="button" onClick={() => navigate('/refund')} className="text-left hover:text-[#F97316]">Refund &amp; Billing Policy</button>
              <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-[#F97316]">Sitemap XML</a>
              <a href="/robots.txt" target="_blank" rel="noreferrer" className="hover:text-[#F97316]">Robots.txt</a>
              <a href="/ads.txt" target="_blank" rel="noreferrer" className="hover:text-[#F97316]">Ads.txt</a>
            </div>
          </div>
        </div>

        <div className="border-t border-zinc-800/80 px-4 sm:px-6 py-4 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-zinc-500">
          <span>
            © {new Date().getFullYear()} {site?.structuredDataOrgName || 'QC VPN'}.{' '}
            {site?.adsenseDisclosureText}
          </span>
          <span className="font-mono">quickconnectcm.online</span>
        </div>
      </footer>

      {/* Cookie Consent Notice */}
      {site?.cookieConsentEnabled && !cookieAccepted && (
        <div className="fixed bottom-4 left-4 right-4 z-50 max-w-3xl mx-auto bg-[#12161C] border border-zinc-700 rounded-xl p-4 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div className="flex items-start gap-2.5 text-zinc-300 leading-relaxed">
            <Cookie className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
            <span>
              {site.cookieBannerText}{' '}
              <button
                type="button"
                onClick={() => navigate('/privacy')}
                className="text-[#F97316] underline"
              >
                Read Cookie Policy
              </button>
            </span>
          </div>
          <button
            type="button"
            onClick={acceptCookies}
            className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-medium whitespace-nowrap shrink-0"
          >
            Acknowledge
          </button>
        </div>
      )}
    </div>
  );
};

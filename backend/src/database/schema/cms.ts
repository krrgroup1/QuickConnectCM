import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export interface SiteNavLink {
  label: string;
  target: string;
  location: 'header' | 'footer' | 'both';
}

export interface SiteFeatureItem {
  title: string;
  description: string;
  category: string;
}

export interface SiteFaqItem {
  question: string;
  answer: string;
  category: string;
}

export interface SiteHowItWorksStep {
  stepNumber: number;
  title: string;
  description: string;
}

export interface PageSeoConfig {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage?: string;
}

export const siteConfigs = pgTable('site_configs', {
  id: text('id').primaryKey().default('default'),
  siteName: text('site_name').notNull().default('QuickConnect CM'),
  tagline: text('tagline').notNull().default('Encrypted WireGuard VPN for Cameroon & Beyond'),
  logoUrl: text('logo_url').notNull().default('/pwa-192x192.png'),
  announcementEnabled: boolean('announcement_enabled').notNull().default(false),
  announcementText: text('announcement_text').notNull().default(''),
  announcementLink: text('announcement_link').notNull().default(''),

  // Hero section
  heroHeadline: text('hero_headline')
    .notNull()
    .default('Your Privacy. Your Connection. Your Freedom.'),
  heroSubheadline: text('hero_subheadline')
    .notNull()
    .default(
      'Experience secure, encrypted internet connections with QuickConnect CM. Protect your traffic on mobile networks and public Wi-Fi with reliable WireGuard technology.',
    ),
  heroPrimaryCta: text('hero_primary_cta').notNull().default('Get Started'),
  heroSecondaryCta: text('hero_secondary_cta').notNull().default('Download Android App'),
  heroTertiaryCta: text('hero_tertiary_cta').notNull().default('Explore Plans'),
  heroImageUrl: text('hero_image_url')
    .notNull()
    .default('/src/assets/images/hero_vpn_shield_1797512083562.jpg'),
  heroVideoUrl: text('hero_video_url').notNull().default(''),

  // 500 GB Service Package section
  package500Title: text('package_500_title')
    .notNull()
    .default('500 GB Service Allowance Package'),
  package500Subtitle: text('package500_subtitle')
    .notNull()
    .default('Transparent VPN tunnel quota enforced directly by QuickConnect CM infrastructure'),
  package500Description: text('package_500_description')
    .notNull()
    .default(
      'Our 500 GB service package allocates up to 500 GB of encrypted WireGuard traffic across authorized QuickConnect CM servers during your subscription period. Real upload and download consumption is metered directly on our WireGuard nodes and synchronized to your account dashboard.',
    ),
  package500FairUseSummary: text('package_500_fair_use_summary')
    .notNull()
    .default(
      'Subject to configurable fair-use policies to preserve low latency for all Cameroon and global subscribers. Automated alerts notify you at 75%, 90%, and 100% of your subscription allowance.',
    ),
  package500CarrierDisclaimer: text('package_500_carrier_disclaimer')
    .notNull()
    .default(
      'Important transparency notice: A 500 GB QuickConnect CM allowance governs traffic carried through our VPN servers. It does not convert a 50 MB MTN Cameroon or Orange Cameroon mobile data bundle into 500 GB of free operator connectivity—standard mobile operator or Wi-Fi data charges remain applicable unless a separate sponsored-data agreement exists.',
    ),

  // Core sections JSON
  aboutTitle: text('about_title')
    .notNull()
    .default('Engineered for Cameroon Mobile Networks & Transparent Privacy'),
  aboutBody: text('about_body')
    .notNull()
    .default(
      'QuickConnect CM is operated with a clear engineering separation between account governance and encrypted WireGuard packet routing. Every cryptographic private key is generated on-device inside Android Hardware Keystore and never touches our cloud database. Connection optimizations such as configurable MTU and keepalive intervals keep sessions resilient across MTN Cameroon, Orange Cameroon, and public Wi-Fi hotspots.',
    ),
  featuresJson: jsonb('features_json').$type<SiteFeatureItem[]>().notNull().default([]),
  howItWorksJson: jsonb('how_it_works_json').$type<SiteHowItWorksStep[]>().notNull().default([]),
  securityHighlightsJson: jsonb('security_highlights_json').$type<SiteFeatureItem[]>().notNull().default([]),
  faqsJson: jsonb('faqs_json').$type<SiteFaqItem[]>().notNull().default([]),
  navigationItemsJson: jsonb('navigation_items_json').$type<SiteNavLink[]>().notNull().default([]),

  // Contact & Footer
  contactEmail: text('contact_email').notNull().default('support@quickconnectcm.online'),
  supportHours: text('support_hours').notNull().default('Monday – Saturday, 08:00 – 20:00 WAT'),
  contactLocation: text('contact_location').notNull().default('Douala, Cameroon'),
  socialLinksJson: jsonb('social_links_json')
    .$type<Array<{ label: string; url: string }>>()
    .notNull()
    .default([]),
  footerSummary: text('footer_summary')
    .notNull()
    .default(
      'QuickConnect CM provides WireGuard VPN security, transparent data allowances, and honest local billing across Cameroon and global endpoints.',
    ),

  // Android Application details
  androidAppVersion: text('android_app_version').notNull().default('1.0.0'),
  androidApkDownloadUrl: text('android_apk_download_url').notNull().default('/android/README.md'),
  androidPlayStoreUrl: text('android_play_store_url').notNull().default(''),
  androidUpdateNotes: text('android_update_notes')
    .notNull()
    .default(
      'Includes verified tunnel padlock indicator, real-time 500 GB usage sync, and MTN/Orange Cameroon handover resilience.',
    ),
  androidMinSdk: integer('android_min_sdk').notNull().default(26),
  androidPrivacyDisclosures: text('android_privacy_disclosures')
    .notNull()
    .default(
      'QuickConnect CM uses Android VpnService exclusively to establish an encrypted WireGuard tunnel to authorized servers. We do not log destination websites or DNS queries.',
    ),
  androidDataSafetyJson: jsonb('android_data_safety_json').$type<string[]>().notNull().default([]),

  // Legal, Compliance & Cookie Policies
  privacyPolicyBody: text('privacy_policy_body').notNull().default(''),
  termsBody: text('terms_body').notNull().default(''),
  refundPolicyBody: text('refund_policy_body').notNull().default(''),
  subscriptionPolicyBody: text('subscription_policy_body').notNull().default(''),
  acceptableUsePolicyBody: text('acceptable_use_policy_body').notNull().default(''),
  cookiePolicyBody: text('cookie_policy_body').notNull().default(''),
  cookieConsentEnabled: boolean('cookie_consent_enabled').notNull().default(true),
  cookieBannerText: text('cookie_banner_text')
    .notNull()
    .default(
      'We use essential session cookies and optional privacy-respecting analytics/advertising disclosures. Review our Cookie Policy anytime.',
    ),
  adsenseDisclosureText: text('adsense_disclosure_text')
    .notNull()
    .default(
      'Editorial content on QuickConnect CM may display Google AdSense advertisements in compliance with Google Publisher Policies. Paid VPN traffic and tunnel sessions are never injected with ads.',
    ),
  dataRetentionDays: integer('data_retention_days').notNull().default(90),

  // Global SEO & Metadata
  seoDefaultTitle: text('seo_default_title')
    .notNull()
    .default('QuickConnect CM — Secure WireGuard VPN & 500 GB Service Allowance'),
  seoDefaultDescription: text('seo_default_description')
    .notNull()
    .default(
      'Protect your privacy on MTN Cameroon, Orange Cameroon, and public Wi-Fi with QuickConnect CM WireGuard VPN and transparent 500 GB data packages.',
    ),
  seoCanonicalBaseUrl: text('seo_canonical_base_url')
    .notNull()
    .default('https://quickconnectcm.online'),
  seoOgImageUrl: text('seo_og_image_url')
    .notNull()
    .default('https://quickconnectcm.online/src/assets/images/hero_vpn_shield_1797512083562.jpg'),
  robotsTxtContent: text('robots_txt_content')
    .notNull()
    .default('User-agent: *\nAllow: /\nDisallow: /api/v1/admin/\nSitemap: https://quickconnectcm.online/sitemap.xml\n'),
  sitemapEnabled: boolean('sitemap_enabled').notNull().default(true),
  structuredDataOrgName: text('structured_data_org_name').notNull().default('QuickConnect CM'),
  pageSeoJson: jsonb('page_seo_json').$type<Record<string, PageSeoConfig>>().notNull().default({}),

  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const blogArticles = pgTable(
  'blog_articles',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    excerpt: text('excerpt').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    category: text('category').notNull().default('VPN Security'),
    authorName: text('author_name').notNull().default('QuickConnect CM Engineering Team'),
    coverImageUrl: text('cover_image_url')
      .notNull()
      .default('/src/assets/images/article_wireguard_crypto_1797512085510.jpg'),
    imageAltText: text('image_alt_text')
      .notNull()
      .default('QuickConnect CM WireGuard encryption illustration'),
    metaTitle: text('meta_title').notNull(),
    metaDescription: text('meta_description').notNull(),
    canonicalPath: text('canonical_path').notNull(),
    internalLinksJson: jsonb('internal_links_json')
      .$type<Array<{ label: string; slug: string }>>()
      .notNull()
      .default([]),
    readingMinutes: integer('reading_minutes').notNull().default(5),
    published: boolean('published').notNull().default(true),
    featured: boolean('featured').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_blog_articles_pub').on(t.published, t.publishedAt),
    index('idx_blog_articles_cat').on(t.category),
  ],
);

export const contactMessages = pgTable(
  'contact_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    carrier: text('carrier').notNull().default(''),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('new'),
    adminNotes: text('admin_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_contact_messages_status').on(t.status, t.createdAt)],
);

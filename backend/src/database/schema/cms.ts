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
  siteName: text('site_name').notNull().default('QC VPN'),
  tagline: text('tagline').notNull().default('Private WireGuard VPN for Cameroon & Mobile'),
  logoUrl: text('logo_url').notNull().default('/icon.svg'),
  announcementEnabled: boolean('announcement_enabled').notNull().default(false),
  announcementText: text('announcement_text').notNull().default(''),
  announcementLink: text('announcement_link').notNull().default(''),

  // Hero section
  heroHeadline: text('hero_headline')
    .notNull()
    .default('Private, steady internet wherever you connect.'),
  heroSubheadline: text('hero_subheadline')
    .notNull()
    .default(
      'QC VPN encrypts your connection on MTN Cameroon, Orange Cameroon, and public Wi-Fi with fast WireGuard keys and built-in ad-blocking Data Saver.',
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
    .default('500 GB Monthly VPN Plan'),
  package500Subtitle: text('package500_subtitle')
    .notNull()
    .default('Real server-side traffic limits with live dashboard counters'),
  package500Description: text('package_500_description')
    .notNull()
    .default(
      'The 500 GB plan covers up to 500 GB of encrypted WireGuard traffic across QC VPN servers each billing cycle. Every megabyte sent or received is counted directly on the server and shown in your account—no guesswork.',
    ),
  package500FairUseSummary: text('package_500_fair_use_summary')
    .notNull()
    .default(
      'Fair-use limits keep speeds steady for everyone. You get clear alerts at 75%, 90%, and 100% of your plan before anything pauses.',
    ),
  package500CarrierDisclaimer: text('package_500_carrier_disclaimer')
    .notNull()
    .default(
      'Straight talk on mobile data: QC VPN protects your traffic and blocks avoidable ads and trackers with Data Saver, so your bundle stretches further. It does not turn a 500 MB MTN or Orange bundle into unlimited free internet—regular carrier data charges still apply.',
    ),

  // Core sections JSON
  aboutTitle: text('about_title')
    .notNull()
    .default('Built for real mobile networks in Cameroon'),
  aboutBody: text('about_body')
    .notNull()
    .default(
      'We built QC VPN so everyday people on MTN Cameroon, Orange Cameroon, and cafe Wi-Fi can browse safely without slow legacy tunnels. Your private WireGuard key stays inside your phone’s Android Keystore and never leaves your device. Smart MTU and keepalive settings keep your session alive when you move between 3G, 4G, and Wi-Fi.',
    ),
  featuresJson: jsonb('features_json').$type<SiteFeatureItem[]>().notNull().default([]),
  howItWorksJson: jsonb('how_it_works_json').$type<SiteHowItWorksStep[]>().notNull().default([]),
  securityHighlightsJson: jsonb('security_highlights_json').$type<SiteFeatureItem[]>().notNull().default([]),
  faqsJson: jsonb('faqs_json').$type<SiteFaqItem[]>().notNull().default([]),
  navigationItemsJson: jsonb('navigation_items_json').$type<SiteNavLink[]>().notNull().default([]),

  // Contact & Footer
  contactEmail: text('contact_email').notNull().default(''),
  supportPhone: text('support_phone').notNull().default(''),
  supportWhatsapp: text('support_whatsapp').notNull().default(''),
  supportHours: text('support_hours').notNull().default('Monday – Saturday, 08:00 – 20:00 WAT'),
  contactLocation: text('contact_location').notNull().default('Douala, Cameroon'),
  momoMtnNumber: text('momo_mtn_number').notNull().default(''),
  momoMtnAccountName: text('momo_mtn_account_name').notNull().default(''),
  momoOrangeNumber: text('momo_orange_number').notNull().default(''),
  momoOrangeAccountName: text('momo_orange_account_name').notNull().default(''),
  momoContactInstructions: text('momo_contact_instructions').notNull().default(''),
  socialLinksJson: jsonb('social_links_json')
    .$type<Array<{ label: string; url: string }>>()
    .notNull()
    .default([]),
  footerSummary: text('footer_summary')
    .notNull()
    .default(
      'Free and unlimited WireGuard privacy with ad-blocking Data Saver, supported by transparent web ads and honest mobile data guidance.',
    ),

  // Android Application details
  androidAppVersion: text('android_app_version').notNull().default('1.0.0'),
  androidApkDownloadUrl: text('android_apk_download_url').notNull().default('/android/README.md'),
  androidPlayStoreUrl: text('android_play_store_url').notNull().default(''),
  androidUpdateNotes: text('android_update_notes')
    .notNull()
    .default(
      'Now includes the 500 MB Bundle Guard, one-tap Saver Preset (Ad-block DNS + Keepalive Off + MTU 1280), and smoother MTN/Orange handovers.',
    ),
  androidMinSdk: integer('android_min_sdk').notNull().default(26),
  androidPrivacyDisclosures: text('android_privacy_disclosures')
    .notNull()
    .default(
      'QC VPN uses Android VpnService solely to run an encrypted WireGuard tunnel to servers you pick. We never log the sites you visit or your DNS lookups.',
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
      'We use essential cookies to keep you signed in and may show privacy-safe notices for public guides. See our Cookie Policy for details.',
    ),
  adsenseDisclosureText: text('adsense_disclosure_text')
    .notNull()
    .default(
      'QC VPN is free and unlimited for users with their own Wi-Fi or mobile data, supported by Google AdSense ads on public web pages. We never inject ads inside your private VPN tunnel.',
    ),
  freeUnlimitedVpnEnabled: boolean('free_unlimited_vpn_enabled').notNull().default(true),
  adsenseEnabled: boolean('adsense_enabled').notNull().default(false),
  adsenseClientId: text('adsense_client_id').notNull().default(''),
  adsenseSlotHeader: text('adsense_slot_header').notNull().default(''),
  adsenseSlotArticle: text('adsense_slot_article').notNull().default(''),
  adsenseSlotFooter: text('adsense_slot_footer').notNull().default(''),
  dataRetentionDays: integer('data_retention_days').notNull().default(90),

  // Global SEO & Metadata
  seoDefaultTitle: text('seo_default_title')
    .notNull()
    .default('QC VPN — Private WireGuard VPN for Cameroon & Mobile'),
  seoDefaultDescription: text('seo_default_description')
    .notNull()
    .default(
      'Stay private on MTN Cameroon, Orange Cameroon, and Wi-Fi with QC VPN. Free and unlimited WireGuard VPN with ad-blocking Data Saver.',
    ),
  seoCanonicalBaseUrl: text('seo_canonical_base_url')
    .notNull()
    .default('https://quickconnectcm.online'),
  seoOgImageUrl: text('seo_og_image_url')
    .notNull()
    .default('https://quickconnectcm.online/og-image.jpg'),
  robotsTxtContent: text('robots_txt_content')
    .notNull()
    .default(
      'User-agent: *\nAllow: /\nDisallow: /api/v1/admin/\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nSitemap: https://quickconnectcm.online/sitemap.xml\n',
    ),
  sitemapEnabled: boolean('sitemap_enabled').notNull().default(true),
  structuredDataOrgName: text('structured_data_org_name').notNull().default('QC VPN'),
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
    authorName: text('author_name').notNull().default('QC VPN Engineering Team'),
    coverImageUrl: text('cover_image_url')
      .notNull()
      .default('/src/assets/images/article_wireguard_crypto_1797512085510.jpg'),
    imageAltText: text('image_alt_text')
      .notNull()
      .default('QC VPN WireGuard encryption illustration'),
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

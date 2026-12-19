import React, { useEffect } from 'react';
import type { BlogArticle, SiteConfig } from '../../types/vpn';

interface SeoHeadProps {
  routeKey: string;
  canonicalPath: string;
  siteConfig: SiteConfig | null;
  article?: BlogArticle | null;
  customTitle?: string;
  customDescription?: string;
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (!content) return;
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(url: string): void {
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export const SeoHead: React.FC<SeoHeadProps> = ({
  routeKey,
  canonicalPath,
  siteConfig,
  article,
  customTitle,
  customDescription,
}) => {
  useEffect(() => {
    const baseUrl = (siteConfig?.seoCanonicalBaseUrl || 'https://quickconnectcm.online').replace(/\/+$/, '');
    const pageSeo = siteConfig?.pageSeoJson?.[routeKey];

    const title =
      article?.metaTitle ||
      customTitle ||
      pageSeo?.title ||
      siteConfig?.seoDefaultTitle ||
      'QC VPN — Private WireGuard VPN for Cameroon & Mobile';

    const description =
      article?.metaDescription ||
      customDescription ||
      pageSeo?.description ||
      siteConfig?.seoDefaultDescription ||
      'Stay private on MTN Cameroon, Orange Cameroon, and Wi-Fi with QC VPN. Encrypted WireGuard, ad-blocking Data Saver, and honest 500 GB plans.';

    const path = article?.canonicalPath || pageSeo?.canonicalPath || canonicalPath || '/';
    const canonicalUrl = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const rawImage =
      article?.coverImageUrl ||
      pageSeo?.ogImage ||
      (siteConfig?.seoOgImageUrl && !siteConfig.seoOgImageUrl.includes('hero_vpn_shield_1797512083562.jpg')
        ? siteConfig.seoOgImageUrl
        : '/og-image.jpg');
    const ogImage = rawImage.startsWith('http') ? rawImage : `${baseUrl}${rawImage.startsWith('/') ? rawImage : `/${rawImage}`}`;

    document.title = title;
    setCanonicalLink(canonicalUrl);

    setMetaTag('name', 'description', description);
    setMetaTag('property', 'og:site_name', siteConfig?.siteName || 'QC VPN');
    setMetaTag('property', 'og:locale', 'en_CM');
    setMetaTag('property', 'og:title', title);
    setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('property', 'og:type', article ? 'article' : 'website');
    setMetaTag('property', 'og:image', ogImage);
    setMetaTag('name', 'twitter:card', 'summary_large_image');
    setMetaTag('name', 'twitter:title', title);
    setMetaTag('name', 'twitter:description', description);
    setMetaTag('name', 'twitter:image', ogImage);

    // JSON-LD Structured Data
    const orgSchema = {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: siteConfig?.structuredDataOrgName || 'QC VPN',
      url: baseUrl,
      email: siteConfig?.contactEmail || 'support@quickconnectcm.online',
      logo: `${baseUrl}/pwa-512x512.png`,
    };

    const appSchema = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: siteConfig?.siteName || 'QC VPN',
      applicationCategory: 'SecurityApplication',
      operatingSystem: 'Android, Web, PWA',
      url: baseUrl,
      softwareVersion: siteConfig?.androidAppVersion || '1.0.0',
      description,
    };

    const schemas: unknown[] = [orgSchema, appSchema];

    if (routeKey === 'faq' || routeKey === 'home') {
      const faqs = siteConfig?.faqsJson || [];
      if (faqs.length > 0) {
        schemas.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.slice(0, 12).map((f) => ({
            '@type': 'Question',
            name: f.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: f.answer,
            },
          })),
        });
      }
    }

    if (article) {
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: article.title,
        description: article.metaDescription || article.excerpt,
        image: ogImage,
        author: {
          '@type': 'Person',
          name: article.authorName,
        },
        publisher: {
          '@type': 'Organization',
          name: siteConfig?.structuredDataOrgName || 'QC VPN',
        },
        datePublished: article.publishedAt,
        dateModified: article.updatedAt || article.publishedAt,
        mainEntityOfPage: canonicalUrl,
      });
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
          { '@type': 'ListItem', position: 2, name: 'Guides', item: `${baseUrl}/blog` },
          { '@type': 'ListItem', position: 3, name: article.title, item: canonicalUrl },
        ],
      });
    }

    let script = document.getElementById('qcm-jsonld') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'qcm-jsonld';
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(schemas);
  }, [routeKey, canonicalPath, siteConfig, article, customTitle, customDescription]);

  return null;
};

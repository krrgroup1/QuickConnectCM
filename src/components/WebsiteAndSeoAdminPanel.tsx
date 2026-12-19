import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  Inbox,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  createBlogArticle,
  deleteBlogArticle,
  saveAdminCms,
  updateBlogArticle,
  updateContactMessageStatus,
} from '../lib/apiClient';
import type { BlogArticle, ContactMessage, SiteConfig } from '../types/vpn';

interface WebsiteAndSeoAdminPanelProps {
  siteConfig: SiteConfig | null;
  articles: BlogArticle[];
  contactMessages: ContactMessage[];
  onRefresh: () => Promise<void>;
}

type CmsSectionTab =
  | 'adsense_contacts'
  | 'branding'
  | 'sections'
  | 'blog'
  | 'seo'
  | 'legal_android'
  | 'inbox';

export const WebsiteAndSeoAdminPanel: React.FC<WebsiteAndSeoAdminPanelProps> = ({
  siteConfig,
  articles,
  contactMessages,
  onRefresh,
}) => {
  const [tab, setTab] = useState<CmsSectionTab>('adsense_contacts');
  const [draft, setDraft] = useState<SiteConfig | null>(siteConfig);
  const [featuresText, setFeaturesText] = useState('[]');
  const [faqsText, setFaqsText] = useState('[]');
  const [howItWorksText, setHowItWorksText] = useState('[]');
  const [dataSafetyText, setDataSafetyText] = useState('');
  const [pageSeoText, setPageSeoText] = useState('{}');

  const [editingArticle, setEditingArticle] = useState<Partial<BlogArticle> | null>(null);
  const [isNewArticle, setIsNewArticle] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(siteConfig);
    if (siteConfig) {
      setFeaturesText(JSON.stringify(siteConfig.featuresJson || [], null, 2));
      setFaqsText(JSON.stringify(siteConfig.faqsJson || [], null, 2));
      setHowItWorksText(JSON.stringify(siteConfig.howItWorksJson || [], null, 2));
      setDataSafetyText((siteConfig.androidDataSafetyJson || []).join('\n'));
      setPageSeoText(JSON.stringify(siteConfig.pageSeoJson || {}, null, 2));
    }
  }, [siteConfig]);

  const handleSaveSiteConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const parsedFeatures = JSON.parse(featuresText);
      const parsedFaqs = JSON.parse(faqsText);
      const parsedHowItWorks = JSON.parse(howItWorksText);
      const parsedPageSeo = JSON.parse(pageSeoText);
      const parsedSafety = dataSafetyText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      await saveAdminCms({
        ...draft,
        featuresJson: parsedFeatures,
        faqsJson: parsedFaqs,
        howItWorksJson: parsedHowItWorks,
        androidDataSafetyJson: parsedSafety,
        pageSeoJson: parsedPageSeo,
      });
      setNotice('Website, SEO & Compliance settings saved to Neon PostgreSQL.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save CMS settings (check JSON syntax)');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArticle) return;
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const payload = {
        slug: String(editingArticle.slug || '').trim().toLowerCase(),
        title: String(editingArticle.title || '').trim(),
        excerpt: String(editingArticle.excerpt || '').trim(),
        contentMarkdown: String(editingArticle.contentMarkdown || '').trim(),
        category: String(editingArticle.category || 'VPN Security').trim(),
        authorName: String(editingArticle.authorName || 'QC VPN Engineering Team').trim(),
        coverImageUrl:
          editingArticle.coverImageUrl || '/src/assets/images/article_wireguard_crypto_1797512085510.jpg',
        imageAltText: String(editingArticle.imageAltText || 'QC VPN guide illustration').trim(),
        metaTitle: String(editingArticle.metaTitle || editingArticle.title || '').trim(),
        metaDescription: String(editingArticle.metaDescription || editingArticle.excerpt || '').trim(),
        canonicalPath: editingArticle.canonicalPath || `/blog/${String(editingArticle.slug || '').trim().toLowerCase()}`,
        internalLinksJson: editingArticle.internalLinksJson || [],
        readingMinutes: Number(editingArticle.readingMinutes) || 5,
        published: editingArticle.published ?? true,
        featured: editingArticle.featured ?? false,
      };
      if (isNewArticle) {
        await createBlogArticle(payload);
        setNotice('Educational article published and synced with sitemap.xml.');
      } else if (editingArticle.id) {
        await updateBlogArticle(editingArticle.id, payload);
        setNotice('Article updated in Neon PostgreSQL.');
      }
      setEditingArticle(null);
      setIsNewArticle(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save article');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteArticle = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteBlogArticle(id);
      setNotice('Article deleted.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete article');
    }
  };

  const newUnreadMsgs = contactMessages.filter((m) => m.status === 'new').length;

  return (
    <div className="space-y-6">
      <div className="border-b border-zinc-800/80 pb-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Website CMS, Educational Blog &amp; SEO Governance
            </h1>
            <p className="text-sm text-zinc-400">
              Manage public website sections, 500 GB messaging, 10+ educational articles, dynamic sitemap/robots.txt, AdSense disclosures, Legal policies, and Android Store listing metadata.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <a
              href="/sitemap.xml"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-800 text-zinc-300 hover:border-[#F97316]"
            >
              sitemap.xml <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="/robots.txt"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-800 text-zinc-300 hover:border-[#F97316]"
            >
              robots.txt <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg self-start">
          {(
            [
              ['adsense_contacts', 'AdSense, Support & MoMo', Phone],
              ['branding', 'Hero & 500 GB Copy', Globe],
              ['sections', 'About, Features & FAQ', FileText],
              ['blog', `Blog Articles (${articles.length})`, FileText],
              ['seo', 'SEO, Sitemap & Robots', Globe],
              ['legal_android', 'Legal & Android App', ShieldCheck],
              ['inbox', `Contact Inbox${newUnreadMsgs > 0 ? ` (${newUnreadMsgs})` : ''}`, Inbox],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* BLOG MANAGER TAB */}
      {tab === 'blog' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              Published &amp; Draft Knowledge Articles ({articles.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewArticle(true);
                setEditingArticle({
                  slug: '',
                  title: '',
                  excerpt: '',
                  contentMarkdown: '## Overview\n\nWrite detailed educational guidance here.',
                  category: 'VPN Security',
                  authorName: 'QC VPN Engineering Team',
                  coverImageUrl: '/src/assets/images/article_wireguard_crypto_1797512085510.jpg',
                  imageAltText: 'QC VPN WireGuard guide illustration',
                  metaTitle: '',
                  metaDescription: '',
                  readingMinutes: 5,
                  published: true,
                  featured: false,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C]"
            >
              <Plus className="w-3.5 h-3.5" /> New Article
            </button>
          </div>

          {editingArticle && (
            <form
              onSubmit={handleSaveArticle}
              className="bg-[#12161C] border border-[#F97316]/60 rounded-xl p-6 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <h3 className="text-sm font-semibold text-white">
                  {isNewArticle ? 'Publish New Educational Article' : `Edit: ${editingArticle.title}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingArticle(null)}
                  className="text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Title</span>
                  <input
                    required
                    value={editingArticle.title || ''}
                    onChange={(e) => setEditingArticle({ ...editingArticle, title: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">URL Slug (lowercase hyphens)</span>
                  <input
                    required
                    value={editingArticle.slug || ''}
                    onChange={(e) => setEditingArticle({ ...editingArticle, slug: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Category</span>
                  <input
                    required
                    value={editingArticle.category || ''}
                    onChange={(e) => setEditingArticle({ ...editingArticle, category: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-zinc-400">Excerpt</span>
                <textarea
                  required
                  rows={2}
                  value={editingArticle.excerpt || ''}
                  onChange={(e) => setEditingArticle({ ...editingArticle, excerpt: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">Article Markdown Content</span>
                <textarea
                  required
                  rows={10}
                  value={editingArticle.contentMarkdown || ''}
                  onChange={(e) =>
                    setEditingArticle({ ...editingArticle, contentMarkdown: e.target.value })
                  }
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">SEO Meta Title</span>
                  <input
                    required
                    value={editingArticle.metaTitle || ''}
                    onChange={(e) =>
                      setEditingArticle({ ...editingArticle, metaTitle: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">SEO Meta Description</span>
                  <input
                    required
                    value={editingArticle.metaDescription || ''}
                    onChange={(e) =>
                      setEditingArticle({ ...editingArticle, metaDescription: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <div className="flex items-center gap-6">
                  <label className="inline-flex items-center gap-2 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={editingArticle.published ?? true}
                      onChange={(e) =>
                        setEditingArticle({ ...editingArticle, published: e.target.checked })
                      }
                      className="accent-[#F97316]"
                    />
                    Published (Indexed in sitemap.xml)
                  </label>
                  <label className="inline-flex items-center gap-2 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={editingArticle.featured ?? false}
                      onChange={(e) =>
                        setEditingArticle({ ...editingArticle, featured: e.target.checked })
                      }
                      className="accent-[#F97316]"
                    />
                    Featured on Homepage
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C]"
                >
                  {saving ? 'Saving...' : 'Save Article'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl divide-y divide-zinc-800/60">
            {articles.map((art) => (
              <div key={art.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white text-sm">{art.title}</span>
                    <span
                      className={`font-mono uppercase text-[10px] px-2 py-0.5 rounded border ${
                        art.published
                          ? 'border-emerald-800 text-emerald-300'
                          : 'border-zinc-700 text-zinc-400'
                      }`}
                    >
                      {art.published ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                  </div>
                  <div className="text-zinc-400 font-mono">
                    /blog/{art.slug} · {art.category} · {art.readingMinutes} min
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewArticle(false);
                      setEditingArticle(art);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteArticle(art.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-800 text-red-400 hover:border-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CONTACT MESSAGES INBOX TAB */}
      {tab === 'inbox' && (
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800 font-semibold text-sm text-white">
            Public Website Contact Submissions ({contactMessages.length})
          </div>
          {contactMessages.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-400">
              No inquiries submitted via /contact yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {contactMessages.map((msg) => (
                <div key={msg.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-white">{msg.subject}</span>{' '}
                      <span className="text-zinc-500">
                        · {msg.name} ({msg.email}) {msg.carrier ? `· ${msg.carrier}` : ''}
                      </span>
                    </div>
                    <select
                      value={msg.status}
                      onChange={async (e) => {
                        await updateContactMessageStatus(
                          msg.id,
                          e.target.value as ContactMessage['status'],
                        );
                        await onRefresh();
                      }}
                      className="bg-[#0B0D10] border border-zinc-700 rounded px-2 py-1 text-white font-mono"
                    >
                      <option value="new">new</option>
                      <option value="in_progress">in_progress</option>
                      <option value="resolved">resolved</option>
                      <option value="archived">archived</option>
                    </select>
                  </div>
                  <p className="text-zinc-300 leading-relaxed">{msg.message}</p>
                  <div className="text-[11px] font-mono text-zinc-500">
                    {new Date(msg.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SITE CONFIG FORM TABS (adsense_contacts, branding, sections, seo, legal_android) */}
      {draft && tab !== 'blog' && tab !== 'inbox' && (
        <form
          onSubmit={handleSaveSiteConfig}
          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-6 text-xs"
        >
          {tab === 'adsense_contacts' && (
            <div className="space-y-6">
              {/* Live Launch Readiness Checklist */}
              <div className="bg-[#0B0D10] border border-zinc-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      AdSense &amp; Live Contact Readiness
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Blank fields are hidden on the public site so zero placeholder details ever appear to visitors or AdSense reviewers.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono">
                    <a href="/ads.txt" target="_blank" rel="noreferrer" className="text-[#F97316] hover:underline">
                      /ads.txt →
                    </a>
                    <a href="/contact" target="_blank" rel="noreferrer" className="text-zinc-300 hover:text-white">
                      View /contact →
                    </a>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                  {[
                    {
                      label: 'AdSense Publisher ID',
                      ok: /^ca-pub-\d{10,20}$/.test((draft.adsenseClientId || '').trim()),
                    },
                    {
                      label: 'Live Support Email',
                      ok:
                        Boolean((draft.contactEmail || '').trim()) &&
                        (draft.contactEmail || '').trim().toLowerCase() !== 'support@quickconnectcm.online',
                    },
                    {
                      label: 'Support Phone / WhatsApp',
                      ok: Boolean((draft.supportPhone || '').trim() || (draft.supportWhatsapp || '').trim()),
                    },
                    {
                      label: 'Mobile Money Contact',
                      ok: Boolean((draft.momoMtnNumber || '').trim() || (draft.momoOrangeNumber || '').trim()),
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
                        item.ok
                          ? 'border-emerald-800/70 bg-emerald-950/30 text-emerald-200'
                          : 'border-amber-800/60 bg-amber-950/20 text-amber-200'
                      }`}
                    >
                      {item.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      )}
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Google AdSense & Free Unlimited Tier */}
              <div className="space-y-4 border-b border-zinc-800 pb-5">
                <h3 className="text-sm font-semibold text-white">
                  Google AdSense &amp; Free Unlimited VPN Tier
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="inline-flex items-start gap-2.5 text-zinc-200 cursor-pointer bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
                    <input
                      type="checkbox"
                      checked={draft.freeUnlimitedVpnEnabled ?? true}
                      onChange={(e) =>
                        setDraft({ ...draft, freeUnlimitedVpnEnabled: e.target.checked })
                      }
                      className="accent-[#F97316] mt-0.5"
                    />
                    <span>
                      <strong className="block text-xs text-white">
                        Enable Free &amp; Unlimited QC VPN
                      </strong>
                      <span className="text-[11px] text-zinc-400">
                        Active users get unlimited VPN access using their own Wi-Fi or mobile data.
                      </span>
                    </span>
                  </label>
                  <label className="inline-flex items-start gap-2.5 text-zinc-200 cursor-pointer bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
                    <input
                      type="checkbox"
                      checked={draft.adsenseEnabled ?? false}
                      onChange={(e) => setDraft({ ...draft, adsenseEnabled: e.target.checked })}
                      className="accent-[#F97316] mt-0.5"
                    />
                    <span>
                      <strong className="block text-xs text-white">
                        Enable Google AdSense Ads
                      </strong>
                      <span className="text-[11px] text-zinc-400">
                        Serves responsive ads on editorial/public pages only (never inside the VPN tunnel).
                      </span>
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="space-y-1">
                    <span className="text-zinc-400">Google AdSense Publisher ID</span>
                    <input
                      value={draft.adsenseClientId ?? ''}
                      onChange={(e) => setDraft({ ...draft, adsenseClientId: e.target.value })}
                      placeholder="ca-pub-XXXXXXXXXXXXXXXX"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Home / Banner Ad Unit Slot ID (optional)</span>
                    <input
                      value={draft.adsenseSlotHeader ?? ''}
                      onChange={(e) => setDraft({ ...draft, adsenseSlotHeader: e.target.value })}
                      placeholder="1234567890"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Blog &amp; In-Article Ad Unit Slot ID (optional)</span>
                    <input
                      value={draft.adsenseSlotArticle ?? ''}
                      onChange={(e) => setDraft({ ...draft, adsenseSlotArticle: e.target.value })}
                      placeholder="2345678901"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Footer / Secondary Ad Unit Slot ID (optional)</span>
                    <input
                      value={draft.adsenseSlotFooter ?? ''}
                      onChange={(e) => setDraft({ ...draft, adsenseSlotFooter: e.target.value })}
                      placeholder="3456789012"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                </div>
              </div>

              {/* Live Support Contact Details */}
              <div className="space-y-4 border-b border-zinc-800 pb-5">
                <div>
                  <h3 className="text-sm font-semibold text-white">Live Support Contact Details</h3>
                  <p className="text-[11px] text-zinc-400">
                    Shown cleanly on your Contact page and website footer. Leave any optional field blank to hide it.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label className="space-y-1">
                    <span className="text-zinc-400">Live Support Email</span>
                    <input
                      type="email"
                      value={draft.contactEmail ?? ''}
                      onChange={(e) => setDraft({ ...draft, contactEmail: e.target.value })}
                      placeholder="archinova360@gmail.com"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Support Phone Number</span>
                    <input
                      value={draft.supportPhone ?? ''}
                      onChange={(e) => setDraft({ ...draft, supportPhone: e.target.value })}
                      placeholder="+237 ..."
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">WhatsApp Support Number</span>
                    <input
                      value={draft.supportWhatsapp ?? ''}
                      onChange={(e) => setDraft({ ...draft, supportWhatsapp: e.target.value })}
                      placeholder="+237 ..."
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1 md:col-span-2">
                    <span className="text-zinc-400">Support Hours</span>
                    <input
                      value={draft.supportHours ?? ''}
                      onChange={(e) => setDraft({ ...draft, supportHours: e.target.value })}
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Operating City / Country</span>
                    <input
                      value={draft.contactLocation ?? ''}
                      onChange={(e) => setDraft({ ...draft, contactLocation: e.target.value })}
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                </div>
              </div>

              {/* Mobile Money Contact Details (Synced to Billing payment_methods) */}
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Mobile Money Contact Details (MTN MoMo &amp; Orange Money)
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Used on the Contact page and automatically synced to your manual Billing payment methods so you never enter them twice.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="space-y-1">
                    <span className="text-zinc-400">MTN MoMo Number</span>
                    <input
                      value={draft.momoMtnNumber ?? ''}
                      onChange={(e) => setDraft({ ...draft, momoMtnNumber: e.target.value })}
                      placeholder="+237 6XX XX XX XX"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">MTN MoMo Account Holder Name</span>
                    <input
                      value={draft.momoMtnAccountName ?? ''}
                      onChange={(e) => setDraft({ ...draft, momoMtnAccountName: e.target.value })}
                      placeholder="Registered account name"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Orange Money Number</span>
                    <input
                      value={draft.momoOrangeNumber ?? ''}
                      onChange={(e) => setDraft({ ...draft, momoOrangeNumber: e.target.value })}
                      placeholder="+237 6XX XX XX XX"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Orange Money Account Holder Name</span>
                    <input
                      value={draft.momoOrangeAccountName ?? ''}
                      onChange={(e) => setDraft({ ...draft, momoOrangeAccountName: e.target.value })}
                      placeholder="Registered account name"
                      className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-zinc-400">Mobile Money Payment / Support Instructions</span>
                  <textarea
                    rows={3}
                    value={draft.momoContactInstructions ?? ''}
                    onChange={(e) =>
                      setDraft({ ...draft, momoContactInstructions: e.target.value })
                    }
                    placeholder="Optional transfer instructions or verification steps shown alongside your live MoMo / Orange Money details."
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'branding' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Site Name</span>
                  <input
                    value={draft.siteName}
                    onChange={(e) => setDraft({ ...draft, siteName: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Brand Tagline</span>
                  <input
                    value={draft.tagline}
                    onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-zinc-400">Hero Headline</span>
                <input
                  value={draft.heroHeadline}
                  onChange={(e) => setDraft({ ...draft, heroHeadline: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">Hero Subheadline</span>
                <textarea
                  rows={2}
                  value={draft.heroSubheadline}
                  onChange={(e) => setDraft({ ...draft, heroSubheadline: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Primary CTA Label</span>
                  <input
                    value={draft.heroPrimaryCta}
                    onChange={(e) => setDraft({ ...draft, heroPrimaryCta: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Secondary CTA Label</span>
                  <input
                    value={draft.heroSecondaryCta}
                    onChange={(e) => setDraft({ ...draft, heroSecondaryCta: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Hero Banner Image URL</span>
                  <input
                    value={draft.heroImageUrl}
                    onChange={(e) => setDraft({ ...draft, heroImageUrl: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>

              <div className="pt-4 border-t border-zinc-800 space-y-3">
                <div className="font-semibold text-white">Announcement Banner</div>
                <label className="inline-flex items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={draft.announcementEnabled}
                    onChange={(e) => setDraft({ ...draft, announcementEnabled: e.target.checked })}
                    className="accent-[#F97316]"
                  />
                  Show top announcement strip
                </label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <input
                    value={draft.announcementText}
                    onChange={(e) => setDraft({ ...draft, announcementText: e.target.value })}
                    placeholder="Announcement text..."
                    className="bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                  <input
                    value={draft.announcementLink}
                    onChange={(e) => setDraft({ ...draft, announcementLink: e.target.value })}
                    placeholder="Target route e.g. /pricing"
                    className="bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-zinc-800 space-y-3">
                <div className="font-semibold text-white">500 GB Service Allowance Messaging</div>
                <input
                  value={draft.package500Title}
                  onChange={(e) => setDraft({ ...draft, package500Title: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
                <textarea
                  rows={3}
                  value={draft.package500Description}
                  onChange={(e) => setDraft({ ...draft, package500Description: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
                <textarea
                  rows={2}
                  value={draft.package500CarrierDisclaimer}
                  onChange={(e) =>
                    setDraft({ ...draft, package500CarrierDisclaimer: e.target.value })
                  }
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-amber-200"
                />
              </div>
            </div>
          )}

          {tab === 'sections' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Contact Email</span>
                  <input
                    value={draft.contactEmail}
                    onChange={(e) => setDraft({ ...draft, contactEmail: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Support Hours</span>
                  <input
                    value={draft.supportHours}
                    onChange={(e) => setDraft({ ...draft, supportHours: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Operating Location</span>
                  <input
                    value={draft.contactLocation}
                    onChange={(e) => setDraft({ ...draft, contactLocation: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-zinc-400">About Section Title</span>
                <input
                  value={draft.aboutTitle}
                  onChange={(e) => setDraft({ ...draft, aboutTitle: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">About Section Body</span>
                <textarea
                  rows={3}
                  value={draft.aboutBody}
                  onChange={(e) => setDraft({ ...draft, aboutBody: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">Features JSON</span>
                <textarea
                  rows={6}
                  value={featuresText}
                  onChange={(e) => setFeaturesText(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">FAQs JSON (12+ items supported)</span>
                <textarea
                  rows={8}
                  value={faqsText}
                  onChange={(e) => setFaqsText(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">How It Works Steps JSON</span>
                <textarea
                  rows={5}
                  value={howItWorksText}
                  onChange={(e) => setHowItWorksText(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
            </div>
          )}

          {tab === 'seo' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Default SEO Meta Title</span>
                  <input
                    value={draft.seoDefaultTitle}
                    onChange={(e) => setDraft({ ...draft, seoDefaultTitle: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Canonical Domain Base URL</span>
                  <input
                    value={draft.seoCanonicalBaseUrl}
                    onChange={(e) => setDraft({ ...draft, seoCanonicalBaseUrl: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-zinc-400">Default SEO Meta Description</span>
                <textarea
                  rows={2}
                  value={draft.seoDefaultDescription}
                  onChange={(e) => setDraft({ ...draft, seoDefaultDescription: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">OpenGraph Preview Image URL</span>
                  <input
                    value={draft.seoOgImageUrl}
                    onChange={(e) => setDraft({ ...draft, seoOgImageUrl: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Schema.org Organization Name</span>
                  <input
                    value={draft.structuredDataOrgName}
                    onChange={(e) =>
                      setDraft({ ...draft, structuredDataOrgName: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="inline-flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  checked={draft.sitemapEnabled}
                  onChange={(e) => setDraft({ ...draft, sitemapEnabled: e.target.checked })}
                  className="accent-[#F97316]"
                />
                Enable Dynamic Neon-Backed /sitemap.xml
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">robots.txt Directives</span>
                <textarea
                  rows={5}
                  value={draft.robotsTxtContent}
                  onChange={(e) => setDraft({ ...draft, robotsTxtContent: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-400">Per-Page SEO Overrides JSON</span>
                <textarea
                  rows={8}
                  value={pageSeoText}
                  onChange={(e) => setPageSeoText(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
            </div>
          )}

          {tab === 'legal_android' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="space-y-1">
                  <span className="text-zinc-400">Android App Version</span>
                  <input
                    value={draft.androidAppVersion}
                    onChange={(e) => setDraft({ ...draft, androidAppVersion: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">Play Store URL</span>
                  <input
                    value={draft.androidPlayStoreUrl}
                    onChange={(e) => setDraft({ ...draft, androidPlayStoreUrl: e.target.value })}
                    placeholder="https://play.google.com/store/apps/details?id=com.quickconnect.cm"
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400">APK / Package URL</span>
                  <input
                    value={draft.androidApkDownloadUrl}
                    onChange={(e) => setDraft({ ...draft, androidApkDownloadUrl: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-zinc-400">Android Data Safety Bullets (One per line)</span>
                <textarea
                  rows={4}
                  value={dataSafetyText}
                  onChange={(e) => setDataSafetyText(e.target.value)}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>

              <div className="pt-3 border-t border-zinc-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0D10] border border-zinc-800 rounded-lg px-4 py-3 text-[11px] text-zinc-400">
                  <span>
                    Configure your Google AdSense Publisher ID, Ad Unit Slot IDs, Free Unlimited VPN toggle, support phone/email, and Mobile Money contacts in the main tab.
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('adsense_contacts')}
                    className="font-mono text-[#F97316] hover:underline whitespace-nowrap"
                  >
                    Open AdSense, Support &amp; MoMo →
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={draft.cookieConsentEnabled}
                    onChange={(e) => setDraft({ ...draft, cookieConsentEnabled: e.target.checked })}
                    className="accent-[#F97316]"
                  />
                  Enable Public Cookie Consent Banner
                </label>
                <label className="block space-y-1">
                  <span className="text-zinc-400">AdSense / Publisher Disclosure</span>
                  <textarea
                    rows={2}
                    value={draft.adsenseDisclosureText}
                    onChange={(e) => setDraft({ ...draft, adsenseDisclosureText: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-zinc-400">Privacy Policy (Markdown)</span>
                  <textarea
                    rows={5}
                    value={draft.privacyPolicyBody}
                    onChange={(e) => setDraft({ ...draft, privacyPolicyBody: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-zinc-400">Terms of Service (Markdown)</span>
                  <textarea
                    rows={4}
                    value={draft.termsBody}
                    onChange={(e) => setDraft({ ...draft, termsBody: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-zinc-400">Refund Policy (Markdown)</span>
                  <textarea
                    rows={4}
                    value={draft.refundPolicyBody}
                    onChange={(e) => setDraft({ ...draft, refundPolicyBody: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-zinc-800 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
            >
              <Save className="w-4 h-4" /> {saving ? 'Saving to Neon...' : 'Save Website & SEO Changes'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

import nodemailer from 'nodemailer';
import { getEffectiveEmailConfigSafe, getEffectiveRuntimeSnapshotSafe } from './runtimeConfigService.js';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailSendResult {
  sent: boolean;
  provider: 'smtp' | 'resend' | 'unconfigured';
  messageId?: string;
  error?: string;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  bodyText: string;
  ctaLabel?: string;
  ctaPath?: string;
  senderNameOverride?: string;
  senderEmailOverride?: string;
}): Promise<EmailSendResult> {
  const toEmail = params.to.trim();
  if (!toEmail || !toEmail.includes('@')) {
    return { sent: false, provider: 'unconfigured', error: 'Invalid recipient email address' };
  }

  const [emailCfg, runtimeSnapshot] = await Promise.all([
    getEffectiveEmailConfigSafe(),
    getEffectiveRuntimeSnapshotSafe(),
  ]);

  const fromHeader =
    params.senderEmailOverride && params.senderEmailOverride.includes('@')
      ? `${params.senderNameOverride || 'QuickConnect CM'} <${params.senderEmailOverride.trim()}>`
      : emailCfg.smtpFrom;

  const baseAppUrl = (runtimeSnapshot.appUrl || 'https://quickconnectcm.online').replace(/\/+$/, '');
  const ctaUrl = params.ctaPath
    ? `${baseAppUrl}${params.ctaPath.startsWith('/') ? '' : '/'}${params.ctaPath}`
    : `${baseAppUrl}/login`;

  const html = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif; background:#0B0D10; color:#F4F4F5; padding:24px;">',
    '  <div style="max-width:560px; margin:0 auto; background:#12161C; border:1px solid #27272A; border-radius:12px; padding:24px;">',
    '    <div style="font-size:16px; font-weight:700; color:#F97316; margin-bottom:12px;">QuickConnect CM</div>',
    `    <h2 style="font-size:18px; color:#FFFFFF; margin:0 0 12px;">${escapeHtml(params.subject)}</h2>`,
    `    <p style="font-size:14px; line-height:1.6; color:#D4D4D8; white-space:pre-line;">${escapeHtml(params.bodyText)}</p>`,
    `    <div style="margin-top:20px;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block; background:#F97316; color:#FFFFFF; text-decoration:none; padding:10px 18px; border-radius:8px; font-size:14px; font-weight:600;">${escapeHtml(params.ctaLabel || 'Manage Subscription & Renew')}</a></div>`,
    `    <p style="font-size:11px; color:#71717A; margin-top:24px; border-top:1px solid #27272A; padding-top:12px;">QuickConnect CM · ${escapeHtml(baseAppUrl)} · Automatic billing & security notice</p>`,
    '  </div>',
    '</div>',
  ].join('\n');

  // 1. Prefer real SMTP transport via nodemailer when configured
  if (emailCfg.smtpHost && emailCfg.smtpUser && emailCfg.smtpPassword) {
    try {
      const transporter = nodemailer.createTransport({
        host: emailCfg.smtpHost,
        port: emailCfg.smtpPort || 587,
        secure: emailCfg.smtpPort === 465,
        auth: {
          user: emailCfg.smtpUser,
          pass: emailCfg.smtpPassword,
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      const info = await transporter.sendMail({
        from: fromHeader,
        to: toEmail,
        subject: params.subject,
        text: `${params.bodyText}\n\nRenew or manage your plan: ${ctaUrl}`,
        html,
      });
      return { sent: true, provider: 'smtp', messageId: info.messageId };
    } catch (err) {
      return {
        sent: false,
        provider: 'smtp',
        error: err instanceof Error ? err.message : 'SMTP delivery failed',
      };
    }
  }

  // 2. Fallback to Resend HTTPS API when RESEND_API_KEY is configured
  if (emailCfg.resendApiKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${emailCfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [toEmail],
          subject: params.subject,
          text: `${params.bodyText}\n\nRenew or manage your plan: ${ctaUrl}`,
          html,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return {
          sent: false,
          provider: 'resend',
          error: `Resend HTTP ${resp.status}: ${text.slice(0, 160)}`,
        };
      }
      const data = (await resp.json()) as { id?: string };
      return { sent: true, provider: 'resend', messageId: data.id };
    } catch (err) {
      return {
        sent: false,
        provider: 'resend',
        error: err instanceof Error ? err.message : 'Resend delivery failed',
      };
    }
  }

  return {
    sent: false,
    provider: 'unconfigured',
    error: 'Configure SMTP_HOST/SMTP_USER/SMTP_PASSWORD or RESEND_API_KEY in Super Admin -> Config & Diagnostics for live email delivery.',
  };
}

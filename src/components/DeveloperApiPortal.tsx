import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Code2,
  Copy,
  FolderPlus,
  KeyRound,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  createDeveloperApiKeyApi,
  createDeveloperProjectApi,
  fetchDeveloperWorkspace,
  revokeDeveloperApiKeyApi,
  rotateDeveloperApiKeyApi,
  rotateProjectWebhookSecretApi,
  testDeveloperGatewayWhoami,
  updateDeveloperProjectApi,
} from '../lib/apiClient';
import type { DeveloperWorkspaceResponse } from '../types/vpn';

interface DeveloperApiPortalProps {
  onJumpToPlans?: () => void;
}

interface RevealedVault {
  label: string;
  secretKey?: string;
  hmacSigningSecret?: string;
  webhookSecret?: string;
  publicKeyId?: string;
  clientId?: string;
}

export const DeveloperApiPortal: React.FC<DeveloperApiPortalProps> = ({ onJumpToPlans }) => {
  const [workspace, setWorkspace] = useState<DeveloperWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [vault, setVault] = useState<RevealedVault | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New Client Project form
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectWebhookUrl, setProjectWebhookUrl] = useState('');
  const [projectOriginsCsv, setProjectOriginsCsv] = useState('');

  // New API Key form
  const [keyProjectId, setKeyProjectId] = useState('');
  const [keyName, setKeyName] = useState('');
  const [keyEnv, setKeyEnv] = useState<'live' | 'sandbox'>('live');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'vpn:servers:read',
    'vpn:peers:write',
    'vpn:usage:read',
  ]);
  const [keyExpiresInDays, setKeyExpiresInDays] = useState('');

  // Live API Key Test Console
  const [testRawKey, setTestRawKey] = useState('');
  const [testDomain, setTestDomain] = useState<
    'https://quickconnectcm.online' | 'https://quick-connect-cm-bmqv.vercel.app'
  >('https://quickconnectcm.online');
  const [testResult, setTestResult] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchDeveloperWorkspace();
      setWorkspace(data);
      if (data.projects.length > 0) {
        setKeyProjectId((prev) => prev || data.projects[0].id);
      }
      if (data.availableScopes.length > 0 && selectedScopes.length === 0) {
        setSelectedScopes(data.availableScopes.slice(0, 3));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Developer API workspace');
    } finally {
      setLoading(false);
    }
  }, [selectedScopes.length]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const allowedOrigins = projectOriginsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await createDeveloperProjectApi({
        name: projectName.trim(),
        description: projectDescription.trim() || undefined,
        webhookUrl: projectWebhookUrl.trim() || undefined,
        allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : undefined,
      });
      setVault({
        label: `Client Project "${res.project.name}" Created`,
        clientId: res.project.clientId,
        webhookSecret: res.webhookSecret,
      });
      setProjectName('');
      setProjectDescription('');
      setProjectWebhookUrl('');
      setProjectOriginsCsv('');
      setKeyProjectId(res.project.id);
      setNoticeMsg(`Created client project ${res.project.name} (${res.project.clientId}).`);
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create client project');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleProjectStatus = async (projectId: string, currentStatus: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const nextStatus = currentStatus === 'active' ? 'disabled' : 'active';
      await updateDeveloperProjectApi(projectId, { status: nextStatus });
      setNoticeMsg(`Project status updated to ${nextStatus}.`);
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update project status');
    } finally {
      setBusy(false);
    }
  };

  const handleRotateWebhookSecret = async (projectId: string, name: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await rotateProjectWebhookSecretApi(projectId);
      setVault({
        label: `Webhook Secret Rotated for "${name}"`,
        webhookSecret: res.webhookSecret,
      });
      setNoticeMsg('Webhook signing secret rotated and stored encrypted.');
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rotate webhook secret');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyProjectId) {
      setErrorMsg('Create or select a client project first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const days = keyExpiresInDays.trim() ? Number(keyExpiresInDays) : undefined;
      const res = await createDeveloperApiKeyApi({
        projectId: keyProjectId,
        name: keyName.trim(),
        environment: keyEnv,
        scopes: selectedScopes,
        expiresInDays: days && days > 0 ? days : undefined,
      });
      setVault({
        label: `API Key "${res.key.name}" (${res.key.environment.toUpperCase()})`,
        publicKeyId: res.key.publicKeyId,
        secretKey: res.secretKey,
        hmacSigningSecret: res.hmacSigningSecret,
      });
      setTestRawKey(res.secretKey);
      setKeyName('');
      setKeyExpiresInDays('');
      setNoticeMsg('Real API Key & HMAC signing secret issued. Store them safely now.');
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setBusy(false);
    }
  };

  const handleRotateKey = async (keyId: string, name: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await rotateDeveloperApiKeyApi(keyId);
      setVault({
        label: `Rotated Credentials for "${name}"`,
        publicKeyId: res.key.publicKeyId,
        secretKey: res.secretKey,
        hmacSigningSecret: res.hmacSigningSecret,
      });
      setTestRawKey(res.secretKey);
      setNoticeMsg(`Previous key revoked; new credentials issued for ${name}.`);
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rotate API key');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await revokeDeveloperApiKeyApi(keyId);
      setNoticeMsg('API key permanently revoked.');
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke API key');
    } finally {
      setBusy(false);
    }
  };

  const handleTestKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testRawKey.trim()) return;
    setBusy(true);
    setTestResult(null);
    setErrorMsg(null);
    try {
      const result = await testDeveloperGatewayWhoami(testRawKey.trim());
      setTestResult(JSON.stringify(result, null, 2));
    } catch (err) {
      setTestResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : 'Gateway verification failed' },
          null,
          2,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && !workspace) {
    return (
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-8 text-sm text-zinc-400">
        Loading QuickConnect CM Developer API Keys &amp; Secrets Portal...
      </div>
    );
  }

  const ent = workspace?.entitlement;
  const isEnabled = ent?.status === 'enabled';
  const isExpired = ent?.status === 'expired';
  const quotaPct =
    ent && ent.monthlyRequestLimit > 0
      ? Math.min(100, Math.round((ent.monthlyRequestsUsed / ent.monthlyRequestLimit) * 100))
      : 0;

  const curlSnippet = `curl -X POST "${testDomain}/api/v1/dev/peers" \\
  -H "X-API-Key: ${testRawKey || 'qc_sk_live_YOUR_SECRET_KEY'}" \\
  -H "Content-Type: application/json" \\
  -d '{"serverId":"<server_uuid>","clientPublicKey":"<curve25519_base64>","externalUserId":"client_user_104"}'`;

  const tsSnippet = `const res = await fetch("${testDomain}/api/v1/dev/whoami", {
  headers: {
    "Authorization": "Bearer ${testRawKey || 'qc_sk_live_YOUR_SECRET_KEY'}",
    "Accept": "application/json"
  }
});
const payload = await res.json();`;

  return (
    <div className="space-y-6">
      {noticeMsg && (
        <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {noticeMsg}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* Lockout / Plan Status Banner */}
      {(!ent || !isEnabled) && (
        <div className="bg-red-950/40 border border-red-700/80 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertOctagon className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-red-200">
                {isExpired
                  ? 'Developer API Plan Expired — All Client API Keys & Projects Paused'
                  : 'Developer API Plan Required to Issue Real API Keys & Secrets'}
              </div>
              <p className="text-xs text-red-200/80 max-w-2xl">
                {isExpired
                  ? 'Automatic expiration stopped all external requests to /api/v1/dev/* (HTTP 403 SUBSCRIPTION_EXPIRED). Renew or upgrade a Developer API or Bundle plan to immediately re-activate your projects and API keys.'
                  : 'Subscribe to Developer Starter, Agency, or Enterprise API (or the 500 GB Pro + API Bundle) to unlock real cryptographic API keys, HMAC signing secrets, webhook endpoints, and WireGuard provisioning for your client apps.'}
              </p>
            </div>
          </div>
          {onJumpToPlans && (
            <button
              type="button"
              onClick={onJumpToPlans}
              className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shrink-0"
            >
              {isExpired ? 'Renew Developer API Plan' : 'View Developer API Plans'}
            </button>
          )}
        </div>
      )}

      {/* Entitlement Quota Summary */}
      {ent && (
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-mono uppercase text-[#F97316]">
                Developer API Gateway Entitlement
              </div>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                {ent.planId ? `Plan: ${ent.planId}` : 'No Active Developer API Plan'}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded text-xs font-mono uppercase border ${
                  isEnabled
                    ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                    : 'border-red-700/60 bg-red-950/40 text-red-300'
                }`}
              >
                {ent.status}
              </span>
              <button
                type="button"
                onClick={() => void loadWorkspace()}
                className="p-1.5 rounded-lg border border-zinc-800 text-zinc-300 hover:text-white"
                title="Refresh Developer Workspace"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
              <div className="text-zinc-500">Monthly Requests</div>
              <div className="text-white text-sm mt-0.5">
                {ent.monthlyRequestsUsed.toLocaleString()} / {ent.monthlyRequestLimit.toLocaleString()}
              </div>
            </div>
            <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
              <div className="text-zinc-500">Rate Limit</div>
              <div className="text-white text-sm mt-0.5">{ent.rateLimitPerMin} req/min</div>
            </div>
            <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
              <div className="text-zinc-500">Projects / Keys</div>
              <div className="text-white text-sm mt-0.5">
                {workspace?.projects.length || 0} / {ent.maxProjects} proj ·{' '}
                {workspace?.keys.filter((k) => k.status !== 'revoked').length || 0} / {ent.maxApiKeys}{' '}
                keys
              </div>
            </div>
            <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3">
              <div className="text-zinc-500">Plan Expiry</div>
              <div className="text-white text-sm mt-0.5">
                {ent.expiresAt ? new Date(ent.expiresAt).toLocaleDateString() : 'Not Active'}
              </div>
            </div>
          </div>

          {ent.monthlyRequestLimit > 0 && (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                <div
                  className={`h-full ${quotaPct >= 90 ? 'bg-red-500' : 'bg-[#F97316]'}`}
                  style={{ width: `${Math.max(2, quotaPct)}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                Allowed Scopes: {ent.allowedScopesCsv || 'none'}
              </div>
            </div>
          )}
        </div>
      )}

      {/* One-Time Credentials Reveal Vault */}
      {vault && (
        <div className="bg-emerald-950/30 border border-emerald-700/80 rounded-xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-mono uppercase text-emerald-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> One-Time Credentials Vault (Shown Once)
              </div>
              <h3 className="text-sm font-semibold text-white mt-0.5">{vault.label}</h3>
              <p className="text-xs text-emerald-200/80">
                Copy these production credentials now. Secret keys are SHA-256 hashed in Neon and cannot be displayed again after closing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVault(null)}
              className="px-2.5 py-1 rounded border border-emerald-700 text-xs text-emerald-200 hover:bg-emerald-900/40"
            >
              Dismiss
            </button>
          </div>

          <div className="space-y-2 text-xs font-mono">
            {vault.clientId && (
              <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-zinc-800 rounded px-3 py-2">
                <span className="text-zinc-400">CLIENT_ID:</span>
                <span className="text-white break-all flex-1">{vault.clientId}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('v_cid', vault.clientId!)}
                  className="text-emerald-300 inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedId === 'v_cid' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {vault.publicKeyId && (
              <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-zinc-800 rounded px-3 py-2">
                <span className="text-zinc-400">PUBLISHABLE_KEY:</span>
                <span className="text-white break-all flex-1">{vault.publicKeyId}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('v_pk', vault.publicKeyId!)}
                  className="text-emerald-300 inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedId === 'v_pk' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {vault.secretKey && (
              <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-emerald-800/70 rounded px-3 py-2">
                <span className="text-emerald-400">SECRET_API_KEY:</span>
                <span className="text-white break-all flex-1">{vault.secretKey}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('v_sk', vault.secretKey!)}
                  className="text-emerald-300 inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedId === 'v_sk' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {vault.hmacSigningSecret && (
              <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-zinc-800 rounded px-3 py-2">
                <span className="text-zinc-400">HMAC_SIGNING_SECRET:</span>
                <span className="text-white break-all flex-1">{vault.hmacSigningSecret}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('v_hmac', vault.hmacSigningSecret!)}
                  className="text-emerald-300 inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedId === 'v_hmac' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
            {vault.webhookSecret && (
              <div className="flex items-center justify-between gap-2 bg-[#0B0D10] border border-zinc-800 rounded px-3 py-2">
                <span className="text-zinc-400">WEBHOOK_SECRET:</span>
                <span className="text-white break-all flex-1">{vault.webhookSecret}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('v_wh', vault.webhookSecret!)}
                  className="text-emerald-300 inline-flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedId === 'v_wh' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Client Projects & Create Project Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreateProject}
          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <FolderPlus className="w-4 h-4 text-[#F97316]" /> New Client App / Project
          </div>
          <p className="text-zinc-400">
            Isolate credentials per client app or website. Generates a dedicated <code className="text-zinc-200">qc_app_...</code> client ID and <code className="text-zinc-200">whsec_...</code> webhook secret.
          </p>
          <label className="block space-y-1">
            <span className="text-zinc-400">Project Name</span>
            <input
              required
              minLength={2}
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. Douala Fintech Mobile App"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-400">Description (Optional)</span>
            <input
              value={projectDescription}
              onChange={(e) => setProjectDescription(e.target.value)}
              placeholder="Android client VPN integration"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-400">HTTPS Webhook URL (Optional)</span>
            <input
              type="url"
              value={projectWebhookUrl}
              onChange={(e) => setProjectWebhookUrl(e.target.value)}
              placeholder="https://api.clientdomain.com/webhooks/quickconnect"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-400">Allowed Origins (comma-separated)</span>
            <input
              value={projectOriginsCsv}
              onChange={(e) => setProjectOriginsCsv(e.target.value)}
              placeholder="https://app.clientdomain.com"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !isEnabled}
            className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-medium disabled:opacity-50"
          >
            Create Client Project
          </button>
        </form>

        {/* Client Projects List */}
        <div className="lg:col-span-2 bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
            <span className="font-semibold text-sm text-white">
              Your Client Projects ({workspace?.projects.length || 0})
            </span>
          </div>
          {(workspace?.projects || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-400">
              No client projects created yet. Create a project on the left once your Developer API plan is active.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {workspace!.projects.map((proj) => (
                <div key={proj.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-white text-sm">{proj.name}</span>
                      <span className="ml-2 font-mono text-zinc-400">{proj.clientId}</span>
                    </div>
                    <span
                      className={`font-mono uppercase px-2 py-0.5 rounded border ${
                        proj.status === 'active'
                          ? 'border-emerald-800/60 text-emerald-300 bg-emerald-950/30'
                          : 'border-amber-800/60 text-amber-300 bg-amber-950/30'
                      }`}
                    >
                      {proj.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  {proj.description && <p className="text-zinc-400">{proj.description}</p>}
                  <div className="font-mono text-zinc-400 flex flex-wrap gap-4">
                    <span>Webhook: {proj.webhookUrl || 'Not configured'}</span>
                    <span>Secret: {proj.webhookSecretPreview || 'Configured'}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy || !isEnabled}
                      onClick={() => void handleToggleProjectStatus(proj.id, proj.status)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316] disabled:opacity-50"
                    >
                      {proj.status === 'active' ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" /> Pause Project
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" /> Resume Project
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !isEnabled}
                      onClick={() => void handleRotateWebhookSecret(proj.id, proj.name)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316] disabled:opacity-50"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Rotate Webhook Secret
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Issue Real API Keys & Keys Inventory */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreateApiKey}
          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <KeyRound className="w-4 h-4 text-[#F97316]" /> Issue New API Key &amp; Secret
          </div>
          <label className="block space-y-1">
            <span className="text-zinc-400">Client Project</span>
            <select
              required
              value={keyProjectId}
              onChange={(e) => setKeyProjectId(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            >
              <option value="">Select project...</option>
              {(workspace?.projects || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.clientId})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-zinc-400">Key Label</span>
              <input
                required
                minLength={2}
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Production Backend"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-400">Environment</span>
              <select
                value={keyEnv}
                onChange={(e) => setKeyEnv(e.target.value as 'live' | 'sandbox')}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              >
                <option value="live">Live (qc_sk_live_)</option>
                <option value="sandbox">Sandbox (qc_sk_test_)</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-zinc-400">Optional Key Expiry (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={keyExpiresInDays}
              onChange={(e) => setKeyExpiresInDays(e.target.value)}
              placeholder="Tracks plan expiration by default"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <div className="space-y-1.5">
            <span className="text-zinc-400 block">Permission Scopes</span>
            <div className="flex flex-wrap gap-1.5">
              {(workspace?.availableScopes || []).map((scope) => {
                const checked = selectedScopes.includes(scope);
                return (
                  <label
                    key={scope}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer font-mono ${
                      checked
                        ? 'border-[#F97316] bg-[#F97316]/10 text-white'
                        : 'border-zinc-800 text-zinc-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedScopes((prev) =>
                          e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope),
                        )
                      }
                      className="accent-[#F97316]"
                    />
                    {scope}
                  </label>
                );
              })}
            </div>
          </div>
          <button
            type="submit"
            disabled={busy || !isEnabled || (workspace?.projects.length || 0) === 0}
            className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-medium disabled:opacity-50"
          >
            Generate Real API Key &amp; HMAC Secret
          </button>
        </form>

        <div className="lg:col-span-2 bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
            <span className="font-semibold text-sm text-white">
              Issued API Keys ({workspace?.keys.length || 0})
            </span>
          </div>
          {(workspace?.keys || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-400">
              No API keys issued yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {workspace!.keys.map((k) => (
                <div key={k.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-white">{k.name}</span>{' '}
                      <span className="font-mono text-[#F97316] uppercase">({k.environment})</span>
                    </div>
                    <span
                      className={`font-mono uppercase px-2 py-0.5 rounded border ${
                        k.status === 'active'
                          ? 'border-emerald-800/60 text-emerald-300 bg-emerald-950/30'
                          : k.status === 'paused_expired'
                          ? 'border-amber-800/60 text-amber-300 bg-amber-950/30'
                          : 'border-red-800/60 text-red-300 bg-red-950/30'
                      }`}
                    >
                      {k.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-zinc-400">
                    <div>Secret Key: {k.maskedSecretKey}</div>
                    <div>Publishable: {k.publicKeyId}</div>
                    <div>Requests: {k.requestCount.toLocaleString()}</div>
                    <div>
                      Last Used: {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {k.scopesJson.map((s) => (
                      <span
                        key={s}
                        className="px-2 py-0.5 rounded bg-[#0B0D10] border border-zinc-800 font-mono text-[11px] text-zinc-300"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                  {k.pausedReason && (
                    <div className="text-amber-300 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" /> {k.pausedReason}
                    </div>
                  )}
                  {k.status !== 'revoked' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy || !isEnabled}
                        onClick={() => void handleRotateKey(k.id, k.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316] disabled:opacity-50"
                      >
                        <RotateCw className="w-3.5 h-3.5" /> Rotate Key
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRevokeKey(k.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-800 text-red-400 hover:border-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live API Gateway Tester & Dual-Domain SDK Snippets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Code2 className="w-4 h-4 text-[#F97316]" /> Client Integration Snippets
            </div>
            <div className="inline-flex gap-1 bg-[#0B0D10] p-1 rounded border border-zinc-800">
              <button
                type="button"
                onClick={() => setTestDomain('https://quickconnectcm.online')}
                className={`px-2 py-0.5 rounded font-mono ${
                  testDomain === 'https://quickconnectcm.online'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400'
                }`}
              >
                quickconnectcm.online
              </button>
              <button
                type="button"
                onClick={() => setTestDomain('https://quick-connect-cm-bmqv.vercel.app')}
                className={`px-2 py-0.5 rounded font-mono ${
                  testDomain === 'https://quick-connect-cm-bmqv.vercel.app'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400'
                }`}
              >
                vercel.app
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-zinc-400">
              <span>Provision Client WireGuard Peer (cURL)</span>
              <button
                type="button"
                onClick={() => void handleCopy('curl', curlSnippet)}
                className="text-[#F97316] inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> {copiedId === 'curl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 font-mono text-[11px] text-zinc-300 overflow-x-auto whitespace-pre-wrap">
              {curlSnippet}
            </pre>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-zinc-400">
              <span>TypeScript / Fetch SDK Verification</span>
              <button
                type="button"
                onClick={() => void handleCopy('ts', tsSnippet)}
                className="text-[#F97316] inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> {copiedId === 'ts' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 font-mono text-[11px] text-zinc-300 overflow-x-auto whitespace-pre-wrap">
              {tsSnippet}
            </pre>
          </div>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="w-4 h-4 text-[#F97316]" /> Test Live API Key (GET /api/v1/dev/whoami)
          </div>
          <p className="text-zinc-400">
            Verify any issued <code className="text-zinc-200">qc_sk_live_...</code> or{' '}
            <code className="text-zinc-200">qc_sk_test_...</code> secret key against the real PostgreSQL gateway. Expired plans return HTTP 403 immediately.
          </p>
          <form onSubmit={handleTestKey} className="flex gap-2">
            <input
              value={testRawKey}
              onChange={(e) => setTestRawKey(e.target.value)}
              placeholder="Paste qc_sk_live_... secret key"
              className="flex-1 bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
            <button
              type="submit"
              disabled={busy || !testRawKey.trim()}
              className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-medium disabled:opacity-50"
            >
              Verify Key
            </button>
          </form>
          {testResult && (
            <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 font-mono text-[11px] text-emerald-300 overflow-x-auto max-h-56">
              {testResult}
            </pre>
          )}
        </div>
      </div>

      {/* Provisioned External Peers & Request Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-800/80 text-sm font-semibold text-white">
            External App WireGuard Peers ({workspace?.developerPeers.length || 0})
          </div>
          {(workspace?.developerPeers || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-400">
              No peers provisioned via /api/v1/dev/peers yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60 max-h-72 overflow-y-auto text-xs font-mono">
              {workspace!.developerPeers.map((dp) => (
                <div key={dp.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-white">{dp.externalUserId}</div>
                    <div className="text-zinc-500">IP {dp.assignedIp}</div>
                  </div>
                  <span
                    className={dp.status === 'active' ? 'text-emerald-400' : 'text-red-400'}
                  >
                    {dp.status.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-800/80 flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="w-4 h-4 text-[#F97316]" /> Recent Gateway Requests (
            {workspace?.usageLogs.length || 0})
          </div>
          {(workspace?.usageLogs || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-400">No gateway calls logged yet.</div>
          ) : (
            <div className="divide-y divide-zinc-800/60 max-h-72 overflow-y-auto text-xs font-mono">
              {workspace!.usageLogs.slice(0, 25).map((log) => (
                <div key={log.id} className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-zinc-300">
                      {log.method} {log.endpoint}
                    </span>
                    <div className="text-[11px] text-zinc-500">
                      {new Date(log.createdAt).toLocaleString()} · {log.latencyMs}ms
                    </div>
                  </div>
                  <span
                    className={
                      log.statusCode < 400
                        ? 'text-emerald-400'
                        : log.statusCode === 403
                        ? 'text-amber-400'
                        : 'text-red-400'
                    }
                  >
                    {log.statusCode}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

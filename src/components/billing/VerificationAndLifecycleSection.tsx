import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Eye,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  actionAdminEntitlement,
  actionAdminSubscription,
  fetchAdminEntitlements,
  fetchAdminSubscriptions,
  fetchBillingReports,
  fetchPaymentSubmissions,
  fetchReceiptPreview,
  grantAdminSubscription,
  reviewPaymentSubmissionApi,
  sweepEntitlements,
} from '../../lib/apiClient';
import type {
  ActiveSubscriptionRow,
  AdminUserRow,
  BillingReportsBundle,
  PaymentMethodRow,
  PaymentSubmissionRow,
  SubscriptionPlan,
  VpnEntitlementRow,
} from '../../types/vpn';

interface VerificationAndLifecycleSectionProps {
  mode: 'verification' | 'subscriptions' | 'entitlements' | 'reports';
  users: AdminUserRow[];
  plans: SubscriptionPlan[];
  paymentMethods: PaymentMethodRow[];
  isSuperAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export const VerificationAndLifecycleSection: React.FC<VerificationAndLifecycleSectionProps> = ({
  mode,
  users,
  plans,
  paymentMethods,
  isSuperAdmin,
  onRefresh,
}) => {
  const [submissions, setSubmissions] = useState<PaymentSubmissionRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [selectedSubm, setSelectedSubm] = useState<PaymentSubmissionRow | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [evidencePrompt, setEvidencePrompt] = useState('');
  const [receiptModal, setReceiptModal] = useState<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
    sha256Hash: string;
  } | null>(null);

  const [subsList, setSubsList] = useState<ActiveSubscriptionRow[]>([]);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantPlanId, setGrantPlanId] = useState(plans[1]?.id || plans[0]?.id || '');
  const [grantDays, setGrantDays] = useState('30');
  const [grantReason, setGrantReason] = useState('Super Admin manual activation');

  const [entitlements, setEntitlements] = useState<VpnEntitlementRow[]>([]);
  const [reports, setReports] = useState<BillingReportsBundle | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSectionData = async () => {
    setErrorMsg(null);
    try {
      if (mode === 'verification') {
        const res = await fetchPaymentSubmissions({
          status: statusFilter,
          methodId: methodFilter,
          search: searchFilter,
        });
        setSubmissions(res.submissions);
      } else if (mode === 'subscriptions') {
        const res = await fetchAdminSubscriptions();
        setSubsList(res.subscriptions);
      } else if (mode === 'entitlements') {
        const res = await fetchAdminEntitlements();
        setEntitlements(res.entitlements);
      } else if (mode === 'reports') {
        const res = await fetchBillingReports();
        setReports(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load billing records');
    }
  };

  useEffect(() => {
    void loadSectionData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, statusFilter, methodFilter]);

  const handleOpenReceipt = async (receiptId: string) => {
    setErrorMsg(null);
    try {
      const r = await fetchReceiptPreview(receiptId);
      setReceiptModal({
        fileName: r.fileName,
        mimeType: r.mimeType,
        dataUrl: r.dataUrl,
        sha256Hash: r.sha256Hash,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load receipt');
    }
  };

  const handleReview = async (decision: 'approved' | 'rejected' | 'evidence_requested') => {
    if (!selectedSubm) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await reviewPaymentSubmissionApi(selectedSubm.id, {
        decision,
        verificationNotes: reviewNotes,
        rejectionReason: decision === 'rejected' ? rejectReason : undefined,
        additionalEvidencePrompt: decision === 'evidence_requested' ? evidencePrompt : undefined,
      });
      setSelectedSubm(null);
      setReviewNotes('');
      setRejectReason('');
      setEvidencePrompt('');
      setNotice(`Submission updated: ${decision.replace('_', ' ')}`);
      await loadSectionData();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Review action failed');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'verification') {
    return (
      <div className="space-y-5">
        {notice && (
          <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-2.5 rounded-lg text-xs">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadSectionData();
            }}
            placeholder="Search reference, sender number, or email..."
            className="bg-[#12161C] border border-zinc-800 rounded-lg px-3.5 py-2 text-xs text-white sm:w-72"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#12161C] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending Verification</option>
            <option value="additional_evidence_requested">Evidence Requested</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="bg-[#12161C] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
          >
            <option value="">All Payment Methods</option>
            {paymentMethods.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadSectionData()}
            className="px-3 py-2 rounded-lg border border-zinc-800 text-xs text-zinc-200 hover:border-zinc-600 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Filter
          </button>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          {submissions.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-400">
              No manual payment submissions match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                    <th className="py-3 px-4 font-medium">Subscriber</th>
                    <th className="py-3 px-4 font-medium">Method & Reference</th>
                    <th className="py-3 px-4 font-medium">Plan & Amount</th>
                    <th className="py-3 px-4 font-medium">Receipts</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {submissions.map((s) => (
                    <tr key={s.id} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4">
                        <div className="text-white font-medium">{s.userEmail}</div>
                        <div className="text-zinc-500">Sender: {s.senderNumber}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-zinc-200">{s.paymentMethodName}</div>
                        <div className="font-mono text-[#F97316]">{s.transactionReference}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <div className="text-white">
                          {s.amount.toLocaleString()} {s.currency}
                        </div>
                        <div className="text-zinc-500">{s.planName}</div>
                      </td>
                      <td className="py-3 px-4">
                        {(s.receipts || []).length === 0 ? (
                          <span className="text-zinc-500">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {(s.receipts || []).map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => void handleOpenReceipt(r.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                              >
                                <Eye className="w-3 h-3" /> {r.fileName}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono uppercase">
                        <span
                          className={
                            s.status === 'approved'
                              ? 'text-emerald-400'
                              : s.status === 'rejected'
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }
                        >
                          {s.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSubm(s);
                            setReviewNotes(s.verificationNotes || '');
                            setRejectReason(s.rejectionReason || '');
                            setEvidencePrompt(s.additionalEvidencePrompt || '');
                          }}
                          className="px-3 py-1.5 rounded-lg border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Inspection & Super Admin Approval Panel */}
        {selectedSubm && (
          <div className="bg-[#12161C] border border-zinc-700 rounded-xl p-6 space-y-4 text-sm">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
              <div>
                <h3 className="font-semibold text-white">
                  Verify Manual Payment · {selectedSubm.transactionReference}
                </h3>
                <p className="text-xs text-zinc-400">
                  {selectedSubm.userEmail} · {selectedSubm.paymentMethodName} · Submitted{' '}
                  {new Date(selectedSubm.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSubm(null)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono bg-[#0B0D10] border border-zinc-800 rounded-lg p-4">
              <div>
                <div className="text-zinc-500">Submitted Amount</div>
                <div className="text-white text-sm">
                  {selectedSubm.amount.toLocaleString()} {selectedSubm.currency}
                </div>
                <div className="text-zinc-500">
                  Expected XAF: {selectedSubm.expectedAmountXaf.toLocaleString()} XAF
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Sender Phone / Account</div>
                <div className="text-white text-sm">{selectedSubm.senderNumber}</div>
                <div className="text-zinc-500">
                  Date: {new Date(selectedSubm.paymentDate).toLocaleDateString()}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">User Notes</div>
                <div className="text-zinc-200 font-sans">
                  {selectedSubm.userNotes || 'No notes provided'}
                </div>
              </div>
            </div>

            {isSuperAdmin &&
              selectedSubm.status !== 'approved' &&
              selectedSubm.status !== 'rejected' && (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <label className="space-y-1">
                      <span className="text-zinc-400">Verification Notes (Approval/Internal)</span>
                      <input
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="Matched MoMo statement..."
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-400">Rejection Reason (if rejecting)</span>
                      <input
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Transaction ID not found / underpaid..."
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-400">Additional Evidence Prompt</span>
                      <input
                        value={evidencePrompt}
                        onChange={(e) => setEvidencePrompt(e.target.value)}
                        placeholder="Upload clearer SMS screenshot..."
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-3 justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReview('evidence_requested')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-700 text-amber-300 text-xs hover:bg-amber-950/40 disabled:opacity-50"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Request Additional Evidence
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReview('rejected')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-800 text-red-300 text-xs hover:bg-red-950/40 disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" /> Reject Payment
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReview('approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve & Activate VPN Subscription
                    </button>
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Receipt Preview Modal */}
        {receiptModal && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6">
            <div className="max-w-2xl w-full bg-[#12161C] border border-zinc-700 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-zinc-800 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#F97316]" /> {receiptModal.fileName}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500">
                    SHA-256: {receiptModal.sha256Hash}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptModal(null)}
                  className="text-xs px-3 py-1 rounded border border-zinc-700 text-zinc-200"
                >
                  Close
                </button>
              </div>
              <div className="p-4 bg-[#0B0D10] max-h-[75vh] overflow-auto flex justify-center">
                {receiptModal.mimeType === 'application/pdf' ? (
                  <iframe
                    src={receiptModal.dataUrl}
                    title={receiptModal.fileName}
                    className="w-full h-[65vh] rounded border border-zinc-800"
                  />
                ) : (
                  <img
                    src={receiptModal.dataUrl}
                    alt={receiptModal.fileName}
                    className="max-w-full max-h-[65vh] rounded border border-zinc-800 object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'subscriptions') {
    return (
      <div className="space-y-6">
        {notice && (
          <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-2.5 rounded-lg text-xs">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        {isSuperAdmin && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!grantUserId || !grantPlanId) return;
              setBusy(true);
              setErrorMsg(null);
              try {
                await grantAdminSubscription({
                  userId: grantUserId,
                  planId: grantPlanId,
                  durationDays: Number(grantDays) || undefined,
                  reason: grantReason,
                });
                setNotice('Manual subscription activated & VPN entitlement provisioned.');
                await loadSectionData();
                await onRefresh();
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : 'Grant failed');
              } finally {
                setBusy(false);
              }
            }}
            className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="font-semibold text-sm text-white">
              Super Admin Manual Subscription Grant
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                required
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                className="bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              >
                <option value="">Select user account...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email}
                  </option>
                ))}
              </select>
              <select
                required
                value={grantPlanId}
                onChange={(e) => setGrantPlanId(e.target.value)}
                className="bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
                placeholder="Duration (days)"
                className="bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
              >
                Activate Subscription
              </button>
            </div>
            <input
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              placeholder="Audit reason..."
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            />
          </form>
        )}

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          {subsList.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-400">
              No subscription records found yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                    <th className="py-3 px-4 font-medium">User</th>
                    <th className="py-3 px-4 font-medium">Plan & Tier</th>
                    <th className="py-3 px-4 font-medium">Lifecycle Status</th>
                    <th className="py-3 px-4 font-medium">Expires</th>
                    {isSuperAdmin && <th className="py-3 px-4 font-medium text-right">Controls</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {subsList.map((s) => (
                    <tr key={s.id} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4 text-white">{s.userEmail || s.userId}</td>
                      <td className="py-3 px-4">
                        <div className="text-zinc-200">{s.planName || s.planId}</div>
                        <div className="text-zinc-500 font-mono">{s.tierName || s.tierId || '—'}</div>
                      </td>
                      <td className="py-3 px-4 font-mono uppercase">
                        <span
                          className={
                            s.status === 'active'
                              ? 'text-emerald-400'
                              : s.status === 'suspended' || s.status === 'payment_rejected'
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }
                        >
                          {s.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-zinc-300">
                        {new Date(s.expiresAt).toLocaleDateString()}
                        {s.clock ? ` (${s.clock.daysRemaining}d)` : ''}
                      </td>
                      {isSuperAdmin && (
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              void actionAdminSubscription(s.id, { action: 'renew', extendDays: 30, reason: 'Admin +30d renewal' })
                                .then(loadSectionData)
                                .then(onRefresh)
                            }
                            className="px-2 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                          >
                            +30d Renew
                          </button>
                          {s.status !== 'suspended' ? (
                            <button
                              type="button"
                              onClick={() =>
                                void actionAdminSubscription(s.id, { action: 'suspend', reason: 'Suspended by Super Admin' })
                                  .then(loadSectionData)
                                  .then(onRefresh)
                              }
                              className="px-2 py-1 rounded border border-zinc-800 text-amber-400 hover:border-amber-700"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void actionAdminSubscription(s.id, { action: 'activate', reason: 'Restored by Super Admin' })
                                  .then(loadSectionData)
                                  .then(onRefresh)
                              }
                              className="px-2 py-1 rounded border border-zinc-800 text-emerald-400 hover:border-emerald-700"
                            >
                              Activate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void actionAdminSubscription(s.id, { action: 'cancel', reason: 'Cancelled by Super Admin' })
                                .then(loadSectionData)
                                .then(onRefresh)
                            }
                            className="px-2 py-1 rounded border border-zinc-800 text-red-400 hover:border-red-700"
                          >
                            Cancel
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'entitlements') {
    return (
      <div className="space-y-5">
        {notice && (
          <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-2.5 rounded-lg text-xs">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#12161C] border border-zinc-800/80 rounded-xl p-4">
          <div className="flex items-center gap-2.5 text-xs text-zinc-300">
            <ShieldCheck className="w-4 h-4 text-[#F97316]" />
            <span>
              Authoritative server-side VPN entitlements enforced on every WireGuard peer provisioning & connection request.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              setBusy(true);
              try {
                const res = await sweepEntitlements();
                setNotice(
                  `Sweep completed: ${res.expiredTrials} trial(s) expired, ${res.expiredSubscriptions} subscription(s) expired, ${res.revokedPeers} peer(s) revoked.`,
                );
                await loadSectionData();
                await onRefresh();
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
            className="px-3.5 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C] disabled:opacity-50"
          >
            Run Expiration & Revocation Sweep
          </button>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          {entitlements.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-400">
              No user VPN entitlements provisioned yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                    <th className="py-3 px-4 font-medium">User</th>
                    <th className="py-3 px-4 font-medium">Source & Plan</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Limits</th>
                    {isSuperAdmin && <th className="py-3 px-4 font-medium text-right">Controls</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {entitlements.map((ent) => (
                    <tr key={ent.id} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4 text-white">{ent.userEmail || ent.userId}</td>
                      <td className="py-3 px-4">
                        <div className="font-mono uppercase text-zinc-200">
                          {ent.sourceType.replace(/_/g, ' ')}
                        </div>
                        <div className="text-zinc-500">
                          {ent.planName || ent.tierName || 'Baseline'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono uppercase">
                        <span
                          className={
                            ent.status === 'enabled'
                              ? 'text-emerald-400'
                              : ent.status === 'provisioning_failed'
                              ? 'text-amber-400'
                              : 'text-red-400'
                          }
                        >
                          {ent.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-zinc-300">
                        {ent.maxDevices} dev · {ent.maxConnections} conn ·{' '}
                        {ent.unlimitedBandwidth || ent.bandwidthLimitMbps === 0
                          ? 'Uncapped'
                          : `${ent.bandwidthLimitMbps} Mbps`}{' '}
                        · [{ent.allowedServerTiersCsv || 'none'}]
                      </td>
                      {isSuperAdmin && (
                        <td className="py-3 px-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() =>
                              void actionAdminEntitlement(ent.userId, { action: 'reconcile' })
                                .then(loadSectionData)
                            }
                            className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                          >
                            Reconcile
                          </button>
                          {ent.status === 'enabled' ? (
                            <button
                              type="button"
                              onClick={() =>
                                void actionAdminEntitlement(ent.userId, {
                                  action: 'revoke',
                                  reason: 'Manual access revocation',
                                }).then(loadSectionData)
                              }
                              className="px-2.5 py-1 rounded border border-zinc-800 text-red-400 hover:border-red-700"
                            >
                              Revoke Access
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void actionAdminEntitlement(ent.userId, { action: 'restore' })
                                  .then(loadSectionData)
                              }
                              className="px-2.5 py-1 rounded border border-zinc-800 text-emerald-400 hover:border-emerald-700"
                            >
                              Restore
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // mode === 'reports'
  if (!reports) {
    return <div className="py-8 text-center text-sm text-zinc-400">Loading billing analytics...</div>;
  }

  const s = reports.summary;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-1">
          <div className="text-xs text-zinc-400">Active Paid Subscriptions</div>
          <div className="text-2xl font-mono font-semibold text-white">
            {s.activePaidSubscriptions}
          </div>
          <div className="text-xs text-zinc-500 font-mono">
            {s.expiringWithin7Days} expiring in 7d · {s.expiredSubscriptions} expired
          </div>
        </div>
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-1">
          <div className="text-xs text-zinc-400">7-Day Trial Funnel</div>
          <div className="text-2xl font-mono font-semibold text-white">{s.activeTrials}</div>
          <div className="text-xs text-zinc-500 font-mono">
            {s.trialConversionRatePct}% conversion · {s.convertedTrials} converted · {s.expiredTrials} expired
          </div>
        </div>
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-1">
          <div className="text-xs text-zinc-400">Manual Payment Queue</div>
          <div className="text-2xl font-mono font-semibold text-white">{s.pendingPayments}</div>
          <div className="text-xs text-zinc-500 font-mono">
            {s.approvedPayments} approved · {s.rejectedPayments} rejected
          </div>
        </div>
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-1">
          <div className="text-xs text-zinc-400">Verified Revenue (XAF Eq.)</div>
          <div className="text-2xl font-mono font-semibold text-white">
            {s.totalRevenueXaf.toLocaleString()} XAF
          </div>
          <div className="text-xs text-zinc-500 font-mono">
            Renewal Rate: {s.renewalRatePct}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#F97316]" /> Revenue by Plan
          </h3>
          {reports.revenueByPlan.length === 0 ? (
            <div className="text-xs text-zinc-500 py-4">No approved revenue yet.</div>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              {reports.revenueByPlan.map((row) => (
                <div key={row.planId} className="flex justify-between border-b border-zinc-800/60 pb-2">
                  <span className="text-zinc-200">{row.planName}</span>
                  <span className="text-zinc-400">
                    {row.count} payments · {row.totalXaf.toLocaleString()} XAF
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#F97316]" /> Revenue by Payment Method
          </h3>
          {reports.revenueByMethod.length === 0 ? (
            <div className="text-xs text-zinc-500 py-4">No approved manual payments yet.</div>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              {reports.revenueByMethod.map((row) => (
                <div key={row.methodId} className="flex justify-between border-b border-zinc-800/60 pb-2">
                  <span className="text-zinc-200">{row.methodName}</span>
                  <span className="text-zinc-400">
                    {row.count} verified · {row.totalXaf.toLocaleString()} XAF
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800/80 text-sm font-semibold text-white">
          Subscription & Payment Audit Trail
        </div>
        {reports.recentAuditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-400">No subscription audit logs recorded yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-zinc-800/60">
                {reports.recentAuditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-zinc-200">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono text-zinc-400">
                      {log.entityType}/{log.entityId.slice(0, 14)}
                    </td>
                    <td className="py-2.5 px-4 text-zinc-300">{log.reason || '—'}</td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">{log.actorEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

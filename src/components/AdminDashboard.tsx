import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  IndianRupee,
  Lock,
  QrCode,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {Booking, Court, CourtId} from '../types/arena';
import {ARENA_HOURS, getCourtById, getSlotAvailability} from '../lib/availability';
import {formatDateISO, formatHourLabel, formatTimeRange} from '../lib/supabase';

interface AdminDashboardProps {
  courts: Court[];
  bookings: Booking[];
  onCreateBlock: (params: {
    court_id: CourtId;
    booking_date: string;
    hour: number;
    reason: string;
  }) => Promise<void>;
  onRemoveBlock: (bookingId: string) => Promise<void>;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onCheckInBooking: (bookingId: string) => Promise<void>;
  onUpdateCourtRates: (
    courtId: CourtId,
    offpeakRate: number,
    peakRate: number
  ) => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  courts,
  bookings,
  onCreateBlock,
  onRemoveBlock,
  onCancelBooking,
  onCheckInBooking,
  onUpdateCourtRates,
}) => {
  const today = formatDateISO(0);
  const tomorrow = formatDateISO(1);

  // Slot Lock Form State
  const [blockDate, setBlockDate] = useState(today);
  const [blockCourt, setBlockCourt] = useState<CourtId>('court-a');
  const [blockHour, setBlockHour] = useState<number>(14);
  const [blockReason, setBlockReason] = useState('Rain / Wet Netting Maintenance');
  const [blockFeedback, setBlockFeedback] = useState<string | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [isBlocking, setIsBlocking] = useState(false);

  // Hourly Pricing Editor State
  const [rateDrafts, setRateDrafts] = useState<Record<CourtId, {offpeak: string; peak: string}>>(() => {
    const map = {} as Record<CourtId, {offpeak: string; peak: string}>;
    courts.forEach((c) => {
      map[c.id] = {
        offpeak: String(c.hourly_rate_offpeak),
        peak: String(c.hourly_rate_peak),
      };
    });
    return map;
  });
  const [savingRateId, setSavingRateId] = useState<CourtId | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);

  // QR Verification State
  const [qrInput, setQrInput] = useState('');
  const [verifiedBookingId, setVerifiedBookingId] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [ledgerActionError, setLedgerActionError] = useState<string | null>(null);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

  // Metrics for Today
  const metrics = useMemo(() => {
    const todayActive = bookings.filter(
      (b) => b.booking_date === today && b.status !== 'cancelled' && b.status !== 'blocked'
    );
    const totalRevenue = todayActive.reduce((sum, b) => sum + b.total_amount, 0);
    const collectedRevenue = todayActive.reduce((sum, b) => sum + b.amount_collected, 0);
    const pendingRevenue = Math.max(0, totalRevenue - collectedRevenue);

    let bookedHalfHours = 0;
    todayActive.forEach((b) => {
      const startH = parseInt(b.start_time.slice(0, 2), 10);
      const endH = b.end_time.startsWith('23:59') ? 24 : parseInt(b.end_time.slice(0, 2), 10);
      const duration = Math.max(1, endH - startH);
      bookedHalfHours += b.court_id === 'full-ground' ? duration * 2 : duration;
    });
    const utilizationPct = Math.min(100, Math.round((bookedHalfHours / 36) * 100));

    return {
      totalRevenue,
      collectedRevenue,
      pendingRevenue,
      activeCount: todayActive.length,
      utilizationPct,
    };
  }, [bookings, today]);

  const handleLockSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBlockFeedback(null);
    setBlockError(null);

    const check = getSlotAvailability(bookings, blockDate, blockCourt, blockHour);
    if (check.status !== 'available') {
      setBlockError('Cannot lock: slot already has an active booking or maintenance lock.');
      return;
    }

    setIsBlocking(true);
    try {
      await onCreateBlock({
        court_id: blockCourt,
        booking_date: blockDate,
        hour: blockHour,
        reason: blockReason,
      });
      setBlockFeedback(`Locked ${getCourtById(blockCourt, courts).shortName} at ${formatHourLabel(blockHour)}.`);
    } catch (err) {
      setBlockError(err instanceof Error ? err.message : 'Failed to block slot.');
    } finally {
      setIsBlocking(false);
    }
  };

  const handleSaveCourtRate = async (courtId: CourtId) => {
    setRateError(null);
    const draft = rateDrafts[courtId];
    const offpeak = Number(draft?.offpeak);
    const peak = Number(draft?.peak);
    if (!Number.isFinite(offpeak) || !Number.isFinite(peak) || offpeak < 0 || peak < 0) {
      setRateError('Enter valid positive rupee values for off-peak and peak hourly rates.');
      return;
    }

    setSavingRateId(courtId);
    try {
      await onUpdateCourtRates(courtId, offpeak, peak);
    } catch (err) {
      setRateError(err instanceof Error ? err.message : 'Failed to update court rates.');
    } finally {
      setSavingRateId(null);
    }
  };

  const handleVerifyQr = (e: React.FormEvent) => {
    e.preventDefault();
    setQrError(null);
    const cleaned = qrInput.trim().toUpperCase();
    if (!cleaned) return;

    const found = bookings.find(
      (b) => b.split_code.toUpperCase() === cleaned && b.status !== 'blocked' && b.status !== 'cancelled'
    );
    if (!found) {
      setVerifiedBookingId(null);
      setQrError(`No active booking pass found for code "${cleaned}".`);
      return;
    }
    setVerifiedBookingId(found.id);
  };

  const handleLedgerAction = async (bookingId: string, action: 'checkin' | 'cancel') => {
    setLedgerActionError(null);
    setBusyBookingId(bookingId);
    try {
      if (action === 'checkin') {
        await onCheckInBooking(bookingId);
      } else {
        await onCancelBooking(bookingId);
      }
    } catch (err) {
      setLedgerActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyBookingId(null);
    }
  };

  const verifiedBooking = useMemo(
    () => bookings.find((b) => b.id === verifiedBookingId) ?? null,
    [bookings, verifiedBookingId]
  );

  const activeBlocks = useMemo(
    () => bookings.filter((b) => b.status === 'blocked'),
    [bookings]
  );

  const playerLedger = useMemo(
    () => bookings.filter((b) => b.status !== 'blocked'),
    [bookings]
  );

  return (
    <div className="space-y-6">
      {/* Top 4-Column Revenue & Utilization KPI Strip */}
      <section aria-label="Daily arena performance" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#4B5563]">Today&apos;s Revenue</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#111827] tabular-nums">
            ₹{metrics.totalRevenue.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-[#4B5563]">{metrics.activeCount} active bookings</div>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#4B5563]">Split Collected</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
            ₹{metrics.collectedRevenue.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 font-mono text-xs text-[#4B5563] tabular-nums">
            ₹{metrics.pendingRevenue.toLocaleString('en-IN')} pending at gate
          </div>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#4B5563]">Turf Utilization</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#111827] tabular-nums">
            {metrics.utilizationPct}%
          </div>
          <div className="mt-1 text-xs text-[#4B5563]">Across Court A &amp; Court B</div>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#4B5563]">Maintenance Locks</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
            {activeBlocks.length}
          </div>
          <div className="mt-1 text-xs text-[#4B5563]">Active slot holds</div>
        </div>
      </section>

      {/* Hourly Pricing Manager (Persisted to Supabase courts table) */}
      <section className="rounded-xl border border-[#E5E7EB] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <IndianRupee className="h-4 w-4 text-[#15803D]" />
          <h2 className="text-base font-bold text-[#111827]">Court Hourly Pricing (Supabase Live)</h2>
        </div>
        <p className="mt-1 text-xs text-[#4B5563]">
          Update off-peak (06 AM–04 PM) and peak (05 PM–11 PM) hourly rates. Changes immediately reflect on the player booking grid.
        </p>

        {rateError && (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-red-600">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{rateError}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {courts.map((court) => {
            const draft = rateDrafts[court.id] ?? {
              offpeak: String(court.hourly_rate_offpeak),
              peak: String(court.hourly_rate_peak),
            };
            return (
              <div
                key={court.id}
                className="rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] p-4 space-y-3"
              >
                <div>
                  <div className="text-sm font-bold text-[#111827]">{court.name}</div>
                  <div className="font-mono text-[11px] text-[#4B5563]">{court.dimensions_ft}</div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor={`offpeak-${court.id}`}
                      className="block text-[11px] font-medium text-[#4B5563]"
                    >
                      Off-Peak (₹/hr)
                    </label>
                    <input
                      id={`offpeak-${court.id}`}
                      type="number"
                      min={0}
                      step={50}
                      value={draft.offpeak}
                      onChange={(e) =>
                        setRateDrafts((prev) => ({
                          ...prev,
                          [court.id]: {...draft, offpeak: e.target.value},
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-[#111827] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`peak-${court.id}`}
                      className="block text-[11px] font-medium text-[#B45309]"
                    >
                      Peak (₹/hr)
                    </label>
                    <input
                      id={`peak-${court.id}`}
                      type="number"
                      min={0}
                      step={50}
                      value={draft.peak}
                      onChange={(e) =>
                        setRateDrafts((prev) => ({
                          ...prev,
                          [court.id]: {...draft, peak: e.target.value},
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-[#111827] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={savingRateId === court.id}
                  onClick={() => handleSaveCourtRate(court.id)}
                  className="w-full rounded-lg bg-[#15803D] py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingRateId === court.id ? 'Saving...' : 'Save Rates'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Middle 2-Column Split: QR Gate Check-In & Slot Maintenance Blocker */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* QR Entry Pass Verification */}
        <section className="lg:col-span-6 rounded-xl border border-[#E5E7EB] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-[#15803D]" />
            <h2 className="text-base font-bold text-[#111827]">QR Booking Verification &amp; Check-In</h2>
          </div>
          <p className="mt-1 text-xs text-[#4B5563]">
            Enter a booking ID (e.g., <span className="font-mono font-semibold text-[#111827]">TJ-XXXX</span>) to verify split settlement and check players in.
          </p>

          <form onSubmit={handleVerifyQr} className="mt-4 flex gap-2">
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Enter TJ-XXXX code"
              className="flex-1 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3.5 py-2 font-mono text-sm uppercase text-[#111827] focus:border-[#15803D] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F2937] transition-colors whitespace-nowrap cursor-pointer"
            >
              Verify Code
            </button>
          </form>

          {qrError && <p className="mt-3 text-xs font-medium text-red-600">{qrError}</p>}

          {verifiedBooking && (
            <div className="mt-4 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-bold text-[#15803D]">
                    {verifiedBooking.split_code}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-[#111827]">
                    {verifiedBooking.organizer_name} · {getCourtById(verifiedBooking.court_id, courts).name}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[#4B5563] tabular-nums">
                    {verifiedBooking.booking_date} ·{' '}
                    {formatTimeRange(verifiedBooking.start_time, verifiedBooking.end_time)}
                  </div>
                </div>

                {verifiedBooking.status === 'checked_in' ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                    <CheckCircle2 className="h-4 w-4" />
                    Checked In
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleLedgerAction(verifiedBooking.id, 'checkin')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Check In Players
                  </button>
                )}
              </div>

              <div className="mt-3 border-t border-[#E5E7EB] pt-2.5 flex items-center justify-between text-xs">
                <span className="text-[#4B5563]">Payment collected</span>
                <span className="font-mono font-bold text-[#111827] tabular-nums">
                  ₹{verifiedBooking.amount_collected.toLocaleString('en-IN')} / ₹
                  {verifiedBooking.total_amount.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Slot Maintenance / Rain Lock Console */}
        <section className="lg:col-span-6 rounded-xl border border-[#E5E7EB] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#B45309]" />
            <h2 className="text-base font-bold text-[#111827]">Block Slot for Maintenance / Rain</h2>
          </div>
          <p className="mt-1 text-xs text-[#4B5563]">
            Locking a half-court persists to Supabase and automatically blocks Full Ground for that hour.
          </p>

          <form onSubmit={handleLockSlot} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="block-date" className="block text-xs font-medium text-[#4B5563]">
                Date
              </label>
              <select
                id="block-date"
                value={blockDate}
                onChange={(e) => setBlockDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#111827] focus:border-[#15803D] focus:bg-white"
              >
                <option value={today}>Today ({today})</option>
                <option value={tomorrow}>Tomorrow ({tomorrow})</option>
              </select>
            </div>

            <div>
              <label htmlFor="block-court" className="block text-xs font-medium text-[#4B5563]">
                Court
              </label>
              <select
                id="block-court"
                value={blockCourt}
                onChange={(e) => setBlockCourt(e.target.value as CourtId)}
                className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#111827] focus:border-[#15803D] focus:bg-white"
              >
                <option value="court-a">Court A (Box Cricket)</option>
                <option value="court-b">Court B (5v5 Futsal)</option>
                <option value="full-ground">Full Ground (Both Halves)</option>
              </select>
            </div>

            <div>
              <label htmlFor="block-hour" className="block text-xs font-medium text-[#4B5563]">
                Time Slot
              </label>
              <select
                id="block-hour"
                value={blockHour}
                onChange={(e) => setBlockHour(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 font-mono text-xs font-medium text-[#111827] focus:border-[#15803D] focus:bg-white"
              >
                {ARENA_HOURS.map((h) => (
                  <option key={h} value={h}>
                    {formatHourLabel(h)} – {formatHourLabel(h + 1)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="block-reason" className="block text-xs font-medium text-[#4B5563]">
                Reason
              </label>
              <input
                id="block-reason"
                type="text"
                maxLength={100}
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-xs text-[#111827] focus:border-[#15803D] focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2 flex items-center justify-between gap-3 pt-1">
              <span className={`text-xs ${blockError ? 'text-red-600 font-medium' : 'text-[#4B5563]'}`}>
                {blockError || blockFeedback || 'Persisted directly to Supabase bookings table.'}
              </span>
              <button
                type="submit"
                disabled={isBlocking}
                className="rounded-lg bg-[#B45309] px-4 py-2 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {isBlocking ? 'Locking...' : 'Lock Slot'}
              </button>
            </div>
          </form>

          {activeBlocks.length > 0 && (
            <div className="mt-4 border-t border-[#E5E7EB] pt-3 space-y-2">
              <div className="text-xs font-semibold text-[#111827]">Active Maintenance Locks</div>
              {activeBlocks.map((blk) => (
                <div
                  key={blk.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-[#FAF9F6] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#111827]">
                      {getCourtById(blk.court_id, courts).shortName}
                    </span>
                    <span className="mx-1.5 text-[#9CA3AF]">·</span>
                    <span className="font-mono text-[#4B5563] tabular-nums">
                      {blk.booking_date} {formatTimeRange(blk.start_time, blk.end_time)}
                    </span>
                    <span className="mx-1.5 text-[#9CA3AF]">·</span>
                    <span className="text-[#4B5563]">{blk.block_reason}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveBlock(blk.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Unlock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Full-Width Booking Ledger Table (with real Check-In & Cancel actions) */}
      <section className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] px-5 py-4 sm:px-6">
          <h2 className="text-base font-bold text-[#111827]">Bookings Ledger &amp; Gate Control</h2>
          {ledgerActionError && (
            <span className="text-xs font-medium text-red-600">{ledgerActionError}</span>
          )}
        </div>

        {playerLedger.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#4B5563]">
            No player bookings recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E7EB] bg-[#FAF9F6] text-[#4B5563]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Pass ID</th>
                  <th className="px-4 py-3 font-semibold">Court</th>
                  <th className="px-4 py-3 font-semibold">Date &amp; Time</th>
                  <th className="px-4 py-3 font-semibold">Organizer</th>
                  <th className="px-4 py-3 font-semibold text-right">Collected / Total</th>
                  <th className="px-5 py-3 font-semibold text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {playerLedger.map((b) => {
                  const court = getCourtById(b.court_id, courts);
                  const paidCount = b.participants.filter((p) => p.paid_status === 'paid').length;
                  const totalPlayers = Math.max(1, b.participants.length);
                  const isCancelled = b.status === 'cancelled';

                  return (
                    <tr key={b.id} className={isCancelled ? 'bg-[#FAF9F6]/80 opacity-60' : 'hover:bg-[#FAF9F6]/60'}>
                      <td className="px-5 py-3.5 font-mono font-bold text-[#15803D] whitespace-nowrap">
                        {b.split_code}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#111827] whitespace-nowrap">
                        {court.name}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[#4B5563] tabular-nums whitespace-nowrap">
                        {b.booking_date} · {formatTimeRange(b.start_time, b.end_time)}
                      </td>
                      <td className="px-4 py-3.5 text-[#111827] whitespace-nowrap">
                        {b.organizer_name}{' '}
                        <span className="font-mono text-[#4B5563]">({paidCount}/{totalPlayers})</span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-right font-semibold text-[#111827] tabular-nums whitespace-nowrap">
                        ₹{b.amount_collected.toLocaleString('en-IN')} / ₹{b.total_amount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {isCancelled ? (
                          <span className="font-semibold text-[#6B7280]">Cancelled</span>
                        ) : b.status === 'checked_in' ? (
                          <span className="font-semibold text-[#15803D]">Checked In</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyBookingId === b.id}
                              onClick={() => handleLedgerAction(b.id, 'checkin')}
                              className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 font-semibold text-[#111827] hover:border-[#15803D] hover:text-[#15803D] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              Check In
                            </button>
                            <button
                              type="button"
                              disabled={busyBookingId === b.id}
                              onClick={() => handleLedgerAction(b.id, 'cancel')}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

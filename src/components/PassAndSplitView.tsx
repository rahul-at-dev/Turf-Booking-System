import React, {useEffect, useMemo, useState} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Lock,
  MessageCircle,
  Search,
  Ticket,
  Users,
} from 'lucide-react';
import type {Booking, Court, UserProfile} from '../types/arena';
import {getCourtById} from '../lib/availability';
import {formatTimeRange} from '../lib/supabase';

interface PassAndSplitViewProps {
  mode: 'passes' | 'splits';
  courts: Court[];
  userBookings: Booking[];
  allBookings: Booking[];
  sharedSplitBooking: Booking | null;
  currentProfile: UserProfile | null;
  isLoadingUserBookings: boolean;
  selectedBookingId: string | null;
  onSelectBooking: (id: string) => void;
  onLookupSplitCode: (code: string) => Promise<boolean>;
  onPayMyShare: (bookingId: string, participantId: string, payerName?: string) => Promise<void>;
  onOpenAuth: (message?: string) => void;
  onGoToBook: () => void;
}

export const PassAndSplitView: React.FC<PassAndSplitViewProps> = ({
  mode,
  courts,
  userBookings,
  allBookings,
  sharedSplitBooking,
  currentProfile,
  isLoadingUserBookings,
  selectedBookingId,
  onSelectBooking,
  onLookupSplitCode,
  onPayMyShare,
  onOpenAuth,
  onGoToBook,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [payingParticipantId, setPayingParticipantId] = useState<string | null>(null);
  const [payerName, setPayerName] = useState(currentProfile?.full_name ?? '');
  const [splitCodeQuery, setSplitCodeQuery] = useState('');
  const [splitLookupError, setSplitLookupError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  useEffect(() => {
    if (currentProfile?.full_name && !payerName) {
      setPayerName(currentProfile.full_name);
    }
  }, [currentProfile?.full_name, payerName]);

  // Build visible list depending on tab mode
  const visibleBookings = useMemo(() => {
    if (mode === 'passes') {
      return userBookings.filter((b) => b.status !== 'blocked' && b.status !== 'cancelled');
    }

    // In Team Splits: include any directly opened ?split=TJ-XXXX booking + current user's split bookings
    const list: Booking[] = [];
    const seen = new Set<string>();
    const addIfValid = (b: Booking | null) => {
      if (!b || b.status === 'blocked' || b.status === 'cancelled' || seen.has(b.id)) return;
      seen.add(b.id);
      list.push(b);
    };

    addIfValid(sharedSplitBooking);
    userBookings.filter((b) => b.player_count > 1).forEach(addIfValid);
    // If logged in as player with no split bookings yet, also surface any split booking currently selected
    if (selectedBookingId) {
      const match = allBookings.find(
        (b) => b.id === selectedBookingId || b.split_code === selectedBookingId
      );
      if (match && match.player_count > 1) addIfValid(match);
    }

    return list;
  }, [mode, userBookings, sharedSplitBooking, selectedBookingId, allBookings]);

  const activeBooking = useMemo(() => {
    if (selectedBookingId) {
      const match = visibleBookings.find(
        (b) => b.id === selectedBookingId || b.split_code === selectedBookingId
      );
      if (match) return match;
    }
    return visibleBookings[0] ?? null;
  }, [visibleBookings, selectedBookingId]);

  const handleCopySplitLink = async (booking: Booking) => {
    const shareUrl = `${window.location.origin}/?split=${booking.split_code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(booking.id);
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      const temp = document.createElement('input');
      temp.value = shareUrl;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
      setCopiedId(booking.id);
      setTimeout(() => setCopiedId(null), 2200);
    }
  };

  const handleSplitLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSplitLookupError(null);
    const cleaned = splitCodeQuery.trim().toUpperCase();
    if (!cleaned) return;

    const ok = await onLookupSplitCode(cleaned);
    if (!ok) {
      setSplitLookupError(`No active team split found for code "${cleaned}".`);
    } else {
      setSplitCodeQuery('');
    }
  };

  const handlePayShareClick = async (bookingId: string, participantId: string, nameOverride?: string) => {
    setPaymentError(null);
    setPayingParticipantId(participantId);
    try {
      await onPayMyShare(bookingId, participantId, nameOverride);
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Unable to record your share payment.');
    } finally {
      setPayingParticipantId(null);
    }
  };

  // User-scoped My Passes requires sign-in
  if (mode === 'passes' && !currentProfile) {
    return (
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-10 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-[#111827]">Sign in to view your entry passes</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4B5563]">
          Your booked QR passes and match history are private to your Tom &amp; Jerry Arena account.
        </p>
        <button
          type="button"
          onClick={() => onOpenAuth('Sign in to access your QR entry passes and bookings.')}
          className="mt-5 inline-flex items-center rounded-lg bg-[#15803D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#166534] transition-colors cursor-pointer"
        >
          Sign In / Sign Up
        </button>
      </div>
    );
  }

  if (mode === 'passes' && isLoadingUserBookings) {
    return (
      <div className="h-[320px] rounded-xl border border-[#E5E7EB] bg-white animate-pulse" />
    );
  }

  // Empty state for either mode (with split code lookup available on Team Splits)
  if (!activeBooking) {
    return (
      <div className="space-y-6">
        {mode === 'splits' && (
          <section className="rounded-xl border border-[#E5E7EB] bg-white p-5 sm:p-6">
            <h2 className="text-base font-bold text-[#111827]">Join a Team Split by Code</h2>
            <p className="mt-1 text-xs text-[#4B5563]">
              Have an invite link like <span className="font-mono font-semibold text-[#111827]">?split=TJ-XXXX</span>? Enter the split code below to view match details and pay your share.
            </p>
            <form onSubmit={handleSplitLookup} className="mt-3.5 flex max-w-md gap-2">
              <input
                type="text"
                value={splitCodeQuery}
                onChange={(e) => setSplitCodeQuery(e.target.value)}
                placeholder="Enter code (e.g. TJ-4821)"
                className="flex-1 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3.5 py-2 font-mono text-sm uppercase text-[#111827] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Open Split</span>
              </button>
            </form>
            {splitLookupError && (
              <p className="mt-2.5 text-xs font-medium text-red-600">{splitLookupError}</p>
            )}
          </section>
        )}

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]">
            {mode === 'splits' ? <Users className="h-6 w-6" /> : <Ticket className="h-6 w-6" />}
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#111827]">
            {mode === 'splits' ? 'No team splits open yet' : 'You have no booked passes yet'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4B5563]">
            {mode === 'splits'
              ? 'Open a teammate’s invite link (?split=TJ-XXXX) above, or book a slot with Split Bill enabled.'
              : 'Reserve a slot on Court A, Court B, or Full Ground to generate your scannable QR entry pass.'}
          </p>
          <button
            type="button"
            onClick={onGoToBook}
            className="mt-5 inline-flex items-center rounded-lg bg-[#15803D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#166534] transition-colors cursor-pointer"
          >
            Book a Slot
          </button>
        </div>
      </div>
    );
  }

  const activeCourt = getCourtById(activeBooking.court_id, courts);
  const paidCount = activeBooking.participants.filter((p) => p.paid_status === 'paid').length;
  const totalPlayers = Math.max(1, activeBooking.participants.length);
  const progressPct = Math.round((paidCount / totalPlayers) * 100);
  const nextPendingParticipant = activeBooking.participants.find((p) => p.paid_status === 'pending');
  const shareQuery = `?split=${activeBooking.split_code}`;
  const fullShareUrl = `${window.location.origin}/${shareQuery}`;
  const perPlayer =
    nextPendingParticipant?.share_amount ??
    activeBooking.participants[0]?.share_amount ??
    Math.ceil(activeBooking.total_amount / totalPlayers);

  const whatsappText = encodeURIComponent(
    `Hey team! Turf booked at Tom & Jerry Sports Arena (Pallipalayam, Erode).\n` +
      `Court: ${activeCourt.name}\n` +
      `Date: ${activeBooking.booking_date} · ${formatTimeRange(activeBooking.start_time, activeBooking.end_time)}\n` +
      `Booking ID: ${activeBooking.split_code}\n` +
      `Your share: ₹${perPlayer} (${paidCount}/${totalPlayers} paid)\n` +
      `Pay your share & view match pass: ${fullShareUrl}`
  );
  const whatsappUrl = `https://wa.me/?text=${whatsappText}`;

  const qrPayload = JSON.stringify({
    arena: 'Tom & Jerry Sports Arena',
    code: activeBooking.split_code,
    court: activeBooking.court_id,
    date: activeBooking.booking_date,
    time: `${activeBooking.start_time}-${activeBooking.end_time}`,
    organizer: activeBooking.organizer_name,
  });

  return (
    <div className="space-y-6">
      {/* Split Join Bar on Team Splits tab */}
      {mode === 'splits' && (
        <section className="rounded-xl border border-[#E5E7EB] bg-white px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-bold text-[#111827]">Open a Shared Split Link</div>
            <p className="text-xs text-[#4B5563]">
              Enter a teammate&apos;s booking code to pay your share directly.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <form onSubmit={handleSplitLookup} className="flex w-full sm:w-auto gap-2">
              <input
                type="text"
                value={splitCodeQuery}
                onChange={(e) => setSplitCodeQuery(e.target.value)}
                placeholder="TJ-XXXX"
                className="w-36 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs uppercase text-[#111827] focus:border-[#15803D] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:border-[#15803D] hover:text-[#15803D] transition-colors cursor-pointer whitespace-nowrap"
              >
                Load Split
              </button>
            </form>
            {splitLookupError && <span className="text-[11px] text-red-600">{splitLookupError}</span>}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left 4 Columns: Bookings / Splits List */}
        <div className="lg:col-span-4 rounded-xl border border-[#E5E7EB] bg-white overflow-hidden">
          <div className="border-b border-[#E5E7EB] px-5 py-4">
            <h2 className="text-base font-bold text-[#111827]">
              {mode === 'splits' ? 'Team Splits' : 'My Booked Passes'}
            </h2>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              {visibleBookings.length} booking{visibleBookings.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="divide-y divide-[#E5E7EB]">
            {visibleBookings.map((booking) => {
              const court = getCourtById(booking.court_id, courts);
              const paid = booking.participants.filter((p) => p.paid_status === 'paid').length;
              const total = Math.max(1, booking.participants.length);
              const isSelected = booking.id === activeBooking.id;

              return (
                <button
                  key={booking.id}
                  type="button"
                  onClick={() => onSelectBooking(booking.id)}
                  className={`w-full px-5 py-4 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#DCFCE7]/55' : 'bg-white hover:bg-[#FAF9F6]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#15803D] tabular-nums">
                      {booking.split_code}
                    </span>
                    <span className="text-xs font-medium text-[#4B5563]">
                      {booking.status === 'checked_in' ? 'Checked In' : 'Confirmed'}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-[#111827]">{court.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[#4B5563] tabular-nums">
                    <span>{booking.booking_date}</span>
                    <span>·</span>
                    <span>{formatTimeRange(booking.start_time, booking.end_time)}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <span className="text-[#4B5563]">{booking.organizer_name}</span>
                    <span className="font-mono font-semibold text-[#111827] tabular-nums">
                      {paid}/{total} Paid · ₹{booking.total_amount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                    <div
                      className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                      style={{width: `${Math.round((paid / total) * 100)}%`}}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 8 Columns: Crisp QR Entry Ticket + Live Team Split Tracker */}
        <div className="lg:col-span-8 space-y-6">
          {/* QR Entry Ticket Card */}
          <section className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4 sm:px-6">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#4B5563]">
                  <span className="font-mono font-bold text-[#15803D]">
                    {activeBooking.split_code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activeBooking.status === 'checked_in'
                      ? 'Verified at Gate'
                      : 'Ready for Gate Scan'}
                  </span>
                </div>
                <h2 className="mt-0.5 text-lg font-bold text-[#111827]">{activeCourt.name}</h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopySplitLink(activeBooking)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:border-[#15803D] transition-colors cursor-pointer"
                >
                  {copiedId === activeBooking.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#15803D]" />
                      <span>Copied Link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy {shareQuery}</span>
                    </>
                  )}
                </button>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WhatsApp Share</span>
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 p-5 sm:grid-cols-12 sm:p-6 items-center">
              <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FAF9F6] p-5">
                <div className="rounded-lg bg-white p-3 border border-[#E5E7EB]">
                  <QRCodeSVG
                    value={qrPayload}
                    size={156}
                    level="M"
                    fgColor="#111827"
                    bgColor="#FFFFFF"
                  />
                </div>
                <div className="mt-3 font-mono text-sm font-bold tracking-wider text-[#111827]">
                  {activeBooking.split_code}
                </div>
                <div className="mt-0.5 text-[11px] text-[#4B5563]">
                  Show QR at Pallipalayam turf gate
                </div>
              </div>

              <div className="sm:col-span-7 space-y-4">
                <dl className="grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs text-[#4B5563]">Date</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-[#111827] tabular-nums">
                      {activeBooking.booking_date}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#4B5563]">Time Window</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-[#111827] tabular-nums">
                      {formatTimeRange(activeBooking.start_time, activeBooking.end_time)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#4B5563]">Organizer</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#111827]">
                      {activeBooking.organizer_name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#4B5563]">Total Turf Fee</dt>
                    <dd className="mt-0.5 font-mono text-sm font-bold text-[#111827] tabular-nums">
                      ₹{activeBooking.total_amount.toLocaleString('en-IN')}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-[#E5E7EB] pt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#111827]">Shareable Split URL</span>
                    <span className="font-mono text-[#15803D]">/{shareQuery}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#4B5563]">
                    Venue: 195/12 Alampalayam, Pallipalayam, Erode, Tamil Nadu
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Live Team Split-Payment Tracker & Real "Pay My Share" Flow */}
          <section className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4 sm:px-6">
              <div>
                <h3 className="text-base font-bold text-[#111827]">
                  Team Split Progress ({paidCount}/{totalPlayers} Paid)
                </h3>
                <p className="mt-0.5 font-mono text-xs text-[#4B5563] tabular-nums">
                  ₹{activeBooking.amount_collected.toLocaleString('en-IN')} collected of ₹
                  {activeBooking.total_amount.toLocaleString('en-IN')} · {progressPct}% settled
                </p>
              </div>

              {!nextPendingParticipant && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Fully Settled</span>
                </span>
              )}
            </div>

            {/* Progress Bar */}
            <div className="border-b border-[#E5E7EB] bg-[#FAF9F6] px-5 py-3.5 sm:px-6">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#15803D] transition-all duration-300"
                  style={{width: `${progressPct}%`}}
                />
              </div>
            </div>

            {/* Teammate "Pay My Share" Action Bar */}
            {nextPendingParticipant && (
              <div className="border-b border-[#E5E7EB] bg-[#DCFCE7]/35 px-5 py-4 sm:px-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex-1">
                    <div className="text-xs font-bold text-[#111827]">
                      Settle Your Team Share (₹{nextPendingParticipant.share_amount.toLocaleString('en-IN')})
                    </div>
                    <p className="mt-0.5 text-xs text-[#4B5563]">
                      Enter your name and confirm payment to update the squad progress live in Supabase.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      maxLength={48}
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Your name"
                      className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#15803D] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={payingParticipantId !== null}
                      onClick={() =>
                        handlePayShareClick(
                          activeBooking.id,
                          nextPendingParticipant.id,
                          payerName.trim() || undefined
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>
                        {payingParticipantId === nextPendingParticipant.id
                          ? 'Updating...'
                          : `Pay My Share · ₹${nextPendingParticipant.share_amount.toLocaleString('en-IN')}`}
                      </span>
                    </button>
                  </div>
                </div>

                {paymentError && (
                  <div className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-700">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{paymentError}</span>
                  </div>
                )}
              </div>
            )}

            {/* Roster Table */}
            <div className="divide-y divide-[#E5E7EB]">
              {activeBooking.participants.map((participant, idx) => {
                const isPaid = participant.paid_status === 'paid';
                return (
                  <div
                    key={participant.id}
                    className="flex items-center justify-between gap-4 px-5 py-3 sm:px-6"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs text-[#6B7280] tabular-nums w-5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="truncate text-sm font-medium text-[#111827]">
                        {participant.player_name}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <span className="font-mono text-xs font-semibold text-[#111827] tabular-nums">
                        ₹{participant.share_amount.toLocaleString('en-IN')}
                      </span>

                      {isPaid ? (
                        <span className="w-[88px] text-right text-xs font-semibold text-[#15803D]">
                          Paid
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={payingParticipantId !== null}
                          onClick={() =>
                            handlePayShareClick(
                              activeBooking.id,
                              participant.id,
                              payerName.trim() || undefined
                            )
                          }
                          className="w-[88px] rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-xs font-semibold text-[#111827] hover:border-[#15803D] hover:text-[#15803D] disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {payingParticipantId === participant.id ? 'Saving...' : 'Pay Share'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

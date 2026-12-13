import React, {useEffect, useMemo, useState} from 'react';
import {AlertCircle, Check, Lock, Minus, Plus, Users} from 'lucide-react';
import type {Booking, Court, CourtId, UserProfile} from '../types/arena';
import {
  ARENA_HOURS,
  calculateMultiSlotPricing,
  getCourtById,
  getSlotAvailability,
  groupContiguousHours,
} from '../lib/availability';
import {formatDateISO, formatHourLabel, isPeakHour} from '../lib/supabase';

interface BookingPanelProps {
  courts: Court[];
  bookings: Booking[];
  currentProfile: UserProfile | null;
  onRequireAuth: (message: string) => void;
  selectedDate: string;
  onSelectDate: (dateISO: string) => void;
  selectedCourt: CourtId;
  onSelectCourt: (courtId: CourtId) => void;
  selectedHours: number[];
  onToggleHour: (hour: number) => void;
  onClearHours: () => void;
  onConfirmBooking: (payload: {
    organizerName: string;
    splitEnabled: boolean;
    playerCount: number;
  }) => Promise<void>;
  isSubmitting: boolean;
  errorMessage: string | null;
}

export const BookingPanel: React.FC<BookingPanelProps> = ({
  courts,
  bookings,
  currentProfile,
  onRequireAuth,
  selectedDate,
  onSelectDate,
  selectedCourt,
  onSelectCourt,
  selectedHours,
  onToggleHour,
  onClearHours,
  onConfirmBooking,
  isSubmitting,
  errorMessage,
}) => {
  const [organizerName, setOrganizerName] = useState(currentProfile?.full_name ?? '');
  const [splitEnabled, setSplitEnabled] = useState(true);
  const [playerCount, setPlayerCount] = useState(10);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (currentProfile?.full_name && !organizerName) {
      setOrganizerName(currentProfile.full_name);
    }
  }, [currentProfile?.full_name, organizerName]);

  const dateOptions = useMemo(() => {
    return Array.from({length: 7}, (_, idx) => {
      const iso = formatDateISO(idx);
      const d = new Date(`${iso}T00:00:00`);
      const dayShort = d.toLocaleDateString('en-IN', {weekday: 'short'});
      const dayNum = d.getDate();
      const label = idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : dayShort;
      return {iso, label, dayShort, dayNum};
    });
  }, []);

  const activeCourt = getCourtById(selectedCourt, courts);
  const pricing = useMemo(
    () => calculateMultiSlotPricing(selectedHours, activeCourt),
    [selectedHours, activeCourt]
  );

  const contiguousGroups = useMemo(() => groupContiguousHours(selectedHours), [selectedHours]);
  const perPlayerShare = useMemo(() => {
    if (pricing.totalAmount === 0) return 0;
    return Math.ceil(pricing.totalAmount / Math.max(2, playerCount));
  }, [pricing.totalAmount, playerCount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (selectedHours.length === 0) {
      setLocalError('Select at least one available hourly slot to continue.');
      return;
    }

    if (contiguousGroups.length > 1) {
      setLocalError('Please select consecutive hours for a single pass (e.g., 04:00 PM + 05:00 PM).');
      return;
    }

    if (!currentProfile) {
      onRequireAuth('Sign in or create an account to confirm your turf booking and receive your QR pass.');
      return;
    }

    const nameToUse = organizerName.trim() || currentProfile.full_name || 'Team Captain';
    await onConfirmBooking({
      organizerName: nameToUse,
      splitEnabled,
      playerCount: splitEnabled ? playerCount : 1,
    });
  };

  const courtChoices: Array<{id: CourtId; title: string; sub: string}> = [
    {id: 'court-a', title: 'Court A', sub: 'Box Cricket'},
    {id: 'court-b', title: 'Court B', sub: '5v5 Futsal'},
    {id: 'full-ground', title: 'Full Ground', sub: '7v7 Merged'},
  ];

  const displayedError = localError || errorMessage;

  return (
    <aside
      aria-label="Slot booking and split-payment checkout"
      className="rounded-xl border border-[#E5E7EB] bg-white lg:sticky lg:top-20"
    >
      <form onSubmit={handleSubmit}>
        {/* Header */}
        <div className="border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-[#111827]">
              Reserve Turf Slot
            </h2>
            <span className="font-mono text-xs text-[#4B5563] tabular-nums">
              {activeCourt.dimensions_ft}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#4B5563]">
            Instant confirmation · Half-pitch conflicts checked live
          </p>
        </div>

        {/* 1. Date Picker Strip */}
        <div className="border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111827]">Select Date</span>
            <span className="font-mono text-xs text-[#4B5563] tabular-nums">{selectedDate}</span>
          </div>
          <div className="mt-2.5 flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {dateOptions.map((opt) => {
              const isSelected = opt.iso === selectedDate;
              return (
                <button
                  key={opt.iso}
                  type="button"
                  onClick={() => onSelectDate(opt.iso)}
                  className={`flex min-w-[66px] flex-col items-center justify-center rounded-lg border px-2.5 py-2 text-center transition-colors shrink-0 cursor-pointer ${
                    isSelected
                      ? 'border-[#15803D] bg-[#15803D] text-white'
                      : 'border-[#E5E7EB] bg-[#FAF9F6] text-[#111827] hover:border-[#15803D]/50'
                  }`}
                >
                  <span className={`text-[11px] font-medium ${isSelected ? 'text-[#DCFCE7]' : 'text-[#4B5563]'}`}>
                    {opt.label}
                  </span>
                  <span className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                    {String(opt.dayNum).padStart(2, '0')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Court Configuration Selector */}
        <div className="border-b border-[#E5E7EB] px-5 py-4">
          <span className="text-xs font-semibold text-[#111827]">Court Configuration</span>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {courtChoices.map((choice) => {
              const isActive = selectedCourt === choice.id;
              return (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => onSelectCourt(choice.id)}
                  className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#15803D] bg-[#DCFCE7] text-[#111827]'
                      : 'border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <span className={`text-xs font-bold whitespace-nowrap ${isActive ? 'text-[#15803D]' : 'text-[#111827]'}`}>
                    {choice.title}
                  </span>
                  <span className="mt-0.5 text-[11px] text-[#4B5563] whitespace-nowrap">
                    {choice.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Hourly Time Slots Grid */}
        <div className="border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#111827]">
              Available Slots (Multi-select)
            </span>
            {selectedHours.length > 0 && (
              <button
                type="button"
                onClick={onClearHours}
                className="text-xs font-medium text-[#15803D] hover:underline cursor-pointer"
              >
                Clear ({selectedHours.length})
              </button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ARENA_HOURS.map((hour) => {
              const avail = getSlotAvailability(bookings, selectedDate, selectedCourt, hour);
              const isSelected = selectedHours.includes(hour);
              const peak = isPeakHour(hour);
              const rate = peak ? activeCourt.hourly_rate_peak : activeCourt.hourly_rate_offpeak;
              const disabled = avail.status !== 'available';

              let statusCaption = `₹${rate.toLocaleString('en-IN')}`;
              if (avail.status === 'booked') statusCaption = 'Booked';
              else if (avail.status === 'conflict') statusCaption = avail.conflictLabel;
              else if (avail.status === 'blocked') statusCaption = 'Locked';

              return (
                <button
                  key={hour}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setLocalError(null);
                    onToggleHour(hour);
                  }}
                  title={
                    avail.status === 'conflict'
                      ? `Unavailable: ${avail.conflictLabel}`
                      : avail.status === 'blocked'
                      ? `Unavailable: ${avail.reason}`
                      : `${formatHourLabel(hour)} — ₹${rate}/hr`
                  }
                  className={`relative flex min-h-[58px] flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    disabled
                      ? 'cursor-not-allowed border-[#E5E7EB] bg-[#FAF9F6] text-[#9CA3AF]'
                      : isSelected
                      ? 'cursor-pointer border-[#15803D] bg-[#15803D] text-white'
                      : 'cursor-pointer border-[#E5E7EB] bg-white text-[#111827] hover:border-[#15803D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                      {formatHourLabel(hour)}
                    </span>
                    {!disabled && peak && !isSelected && (
                      <span className="rounded-full bg-[#FEF3C7] px-1.5 py-0.2 text-[9px] font-bold text-[#B45309]">
                        PEAK
                      </span>
                    )}
                    {isSelected && <Check className="h-3.5 w-3.5 text-[#DCFCE7] shrink-0" />}
                  </div>

                  <span
                    className={`mt-1 truncate font-mono text-[11px] tabular-nums ${
                      disabled
                        ? avail.status === 'conflict'
                          ? 'text-[#B45309]/85 font-sans text-[10px] font-medium'
                          : 'text-[#6B7280] font-sans text-[10px]'
                        : isSelected
                        ? 'text-[#DCFCE7] font-medium'
                        : 'text-[#4B5563]'
                    }`}
                  >
                    {statusCaption}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#4B5563]">
            <span>
              Off-Peak: ₹{activeCourt.hourly_rate_offpeak.toLocaleString('en-IN')}/hr (06 AM–04 PM)
            </span>
            <span>·</span>
            <span className="text-[#B45309] font-medium">
              Peak: ₹{activeCourt.hourly_rate_peak.toLocaleString('en-IN')}/hr (05 PM–11 PM)
            </span>
          </div>
        </div>

        {/* 4. Organizer & Splitwise-Style Team Split Controls */}
        <div className="border-b border-[#E5E7EB] px-5 py-4 space-y-4">
          <div>
            <label htmlFor="organizer-name" className="block text-xs font-semibold text-[#111827]">
              Organizer / Team Name
            </label>
            <input
              id="organizer-name"
              type="text"
              maxLength={48}
              value={organizerName}
              onChange={(e) => setOrganizerName(e.target.value)}
              placeholder="e.g. Karthik Sundaram or Erode XI"
              className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] px-3 py-2 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#15803D] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Split Bill Toggle */}
          <div className="rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#15803D]" />
                <div>
                  <div className="text-xs font-bold text-[#111827]">Split Bill with Team</div>
                  <div className="text-[11px] text-[#4B5563]">
                    Generate live shareable link &amp; WhatsApp tracker
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={splitEnabled}
                aria-label="Toggle Split Bill with Team"
                onClick={() => setSplitEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  splitEnabled ? 'bg-[#15803D]' : 'bg-[#D1D5DB]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    splitEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {splitEnabled && (
              <div className="mt-3.5 border-t border-[#E5E7EB] pt-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#4B5563]">Number of Players</span>
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlayerCount((c) => Math.max(2, c - 1))}
                      disabled={playerCount <= 2}
                      aria-label="Decrease player count"
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#111827] hover:border-[#15803D] disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono text-sm font-bold text-[#111827] tabular-nums">
                      {playerCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlayerCount((c) => Math.min(14, c + 1))}
                      disabled={playerCount >= 14}
                      aria-label="Increase player count"
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#111827] hover:border-[#15803D] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={2}
                  max={14}
                  value={playerCount}
                  onChange={(e) => setPlayerCount(Number(e.target.value))}
                  aria-label="Select team size from 2 to 14 players"
                  className="mt-2.5 w-full accent-[#15803D] cursor-pointer"
                />

                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-[#4B5563]">Per-player share</span>
                  <span className="font-mono font-bold text-[#15803D] tabular-nums">
                    {pricing.totalAmount > 0
                      ? `₹${perPlayerShare.toLocaleString('en-IN')} / player`
                      : 'Select slots to calculate'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 5. Itemized Price Breakdown & Checkout CTA */}
        <div className="p-5">
          {pricing.items.length > 0 ? (
            <div className="mb-4 space-y-2">
              {pricing.items.map((item) => (
                <div
                  key={item.hour}
                  className="flex items-center justify-between text-xs text-[#4B5563]"
                >
                  <span className="flex items-center gap-2 font-mono tabular-nums">
                    <span>
                      {formatHourLabel(item.hour)} – {formatHourLabel(item.hour + 1)}
                    </span>
                    {item.isPeak ? (
                      <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 font-sans text-[10px] font-semibold text-[#B45309]">
                        Peak
                      </span>
                    ) : (
                      <span className="font-sans text-[10px] text-[#4B5563]">Off-Peak</span>
                    )}
                  </span>
                  <span className="font-mono font-semibold text-[#111827] tabular-nums">
                    ₹{item.rate.toLocaleString('en-IN')}
                  </span>
                </div>
              ))}

              <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-2.5">
                <div>
                  <div className="text-sm font-bold text-[#111827]">Total Payable</div>
                  {splitEnabled && (
                    <div className="font-mono text-[11px] text-[#15803D] tabular-nums">
                      ₹{pricing.totalAmount.toLocaleString('en-IN')} ÷ {playerCount} = ₹
                      {perPlayerShare.toLocaleString('en-IN')}/player
                    </div>
                  )}
                </div>
                <div className="font-mono text-xl font-bold text-[#111827] tabular-nums">
                  ₹{pricing.totalAmount.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          ) : (
            <p className="mb-4 text-xs text-[#4B5563]">
              Tap one or more consecutive time slots above to view the itemized peak &amp; off-peak breakdown.
            </p>
          )}

          {displayedError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayedError}</span>
            </div>
          )}

          {!currentProfile && selectedHours.length > 0 && (
            <div className="mb-3 flex items-center gap-2 text-xs text-[#4B5563]">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
              <span>Sign in required to confirm your reservation and issue a QR pass.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || selectedHours.length === 0}
            className="w-full min-h-[46px] rounded-lg bg-[#15803D] px-4 py-3 text-sm font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isSubmitting
              ? 'Confirming Slot...'
              : selectedHours.length === 0
              ? 'Select a Time Slot'
              : !currentProfile
              ? 'Sign In to Confirm Booking'
              : splitEnabled
              ? `Confirm & Split · ₹${perPlayerShare.toLocaleString('en-IN')} Now`
              : `Confirm Booking · ₹${pricing.totalAmount.toLocaleString('en-IN')}`}
          </button>
        </div>
      </form>
    </aside>
  );
};

import type {Booking, Court, CourtId, SlotAvailabilityState} from '../types/arena';
import {
  DEFAULT_COURTS,
  doCourtsConflict,
  getBookingHours,
  getHourlyRate,
  isPeakHour,
} from './supabase';

// Operating hours: 06:00 AM (6) through 11:00 PM (23) -> 18 hourly bookable slots
export const ARENA_HOURS: number[] = Array.from({length: 18}, (_, idx) => idx + 6);

export function getCourtById(courtId: CourtId, courts: Court[] = DEFAULT_COURTS): Court {
  return courts.find((c) => c.id === courtId) ?? DEFAULT_COURTS[0];
}

/**
 * Evaluates half-pitch & full-ground merging conflict logic for a given date, court, and hour.
 * - If Court A is booked at 18:00 -> Full Ground shows 'conflict' (Unavailable), Court B stays 'available'.
 * - If Full Ground is booked at 19:00 -> Both Court A and Court B show 'conflict' (Unavailable).
 */
export function getSlotAvailability(
  bookings: Booking[],
  dateISO: string,
  targetCourtId: CourtId,
  hour24: number
): SlotAvailabilityState {
  const activeForDate = bookings.filter(
    (b) => b.booking_date === dateISO && b.status !== 'cancelled'
  );

  // 1. Direct exact court match first
  for (const booking of activeForDate) {
    if (booking.court_id !== targetCourtId) continue;
    if (getBookingHours(booking).includes(hour24)) {
      if (booking.status === 'blocked') {
        return {
          status: 'blocked',
          booking,
          reason: booking.block_reason || 'Maintenance lock',
        };
      }
      return {status: 'booked', booking};
    }
  }

  // 2. Half-pitch / full-ground merged conflict check
  for (const booking of activeForDate) {
    if (booking.court_id === targetCourtId) continue;
    if (!doCourtsConflict(targetCourtId, booking.court_id)) continue;
    if (getBookingHours(booking).includes(hour24)) {
      if (booking.status === 'blocked') {
        const srcName = getCourtById(booking.court_id).shortName;
        return {
          status: 'blocked',
          booking,
          reason: `${srcName} locked (${booking.block_reason || 'Maintenance'})`,
        };
      }
      const conflictLabel =
        booking.court_id === 'full-ground'
          ? 'Full Ground booked'
          : `${getCourtById(booking.court_id).shortName} booked`;
      return {
        status: 'conflict',
        booking,
        conflictLabel,
      };
    }
  }

  return {status: 'available'};
}

export interface SlotBreakdownItem {
  hour: number;
  rate: number;
  isPeak: boolean;
}

export function calculateMultiSlotPricing(
  selectedHours: number[],
  court: Court
): {
  items: SlotBreakdownItem[];
  offPeakCount: number;
  peakCount: number;
  totalAmount: number;
} {
  const sorted = [...selectedHours].sort((a, b) => a - b);
  const items = sorted.map((hour) => ({
    hour,
    rate: getHourlyRate(hour, court),
    isPeak: isPeakHour(hour),
  }));
  const offPeakCount = items.filter((i) => !i.isPeak).length;
  const peakCount = items.filter((i) => i.isPeak).length;
  const totalAmount = items.reduce((sum, i) => sum + i.rate, 0);
  return {items, offPeakCount, peakCount, totalAmount};
}

/**
 * Groups selected hours into contiguous booking windows so non-adjacent selections
 * create clean booking spans (or validates contiguous blocks).
 */
export function groupContiguousHours(hours: number[]): Array<{startHour: number; endHour: number; hours: number[]}> {
  const sorted = [...hours].sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const groups: Array<{startHour: number; endHour: number; hours: number[]}> = [];
  let current = {startHour: sorted[0], endHour: sorted[0] + 1, hours: [sorted[0]]};

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === current.endHour) {
      current.endHour = sorted[i] + 1;
      current.hours.push(sorted[i]);
    } else {
      groups.push(current);
      current = {startHour: sorted[i], endHour: sorted[i] + 1, hours: [sorted[i]]};
    }
  }
  groups.push(current);
  return groups;
}

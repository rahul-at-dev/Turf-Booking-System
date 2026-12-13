import {createClient, type SupabaseClient, type User} from '@supabase/supabase-js';
import type {Booking, Court, CourtId, SplitParticipant, UserProfile} from '../types/arena';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const LOCAL_STORAGE_KEY = 'tj_sports_arena_data_v2';

export const DEFAULT_COURTS: Court[] = [
  {
    id: 'full-ground',
    name: 'Full Ground (7v7)',
    shortName: 'Full Ground',
    type: 'full_ground',
    parent_court_id: null,
    hourly_rate_offpeak: 600,
    hourly_rate_peak: 1200,
    dimensions_ft: '110 × 55 ft',
    sport_label: '7v7 Football & Full Box Cricket',
    capacity: 'Up to 14 players',
  },
  {
    id: 'court-a',
    name: 'Court A (Box Cricket)',
    shortName: 'Court A',
    type: 'half_court',
    parent_court_id: 'full-ground',
    hourly_rate_offpeak: 600,
    hourly_rate_peak: 1200,
    dimensions_ft: '55 × 55 ft',
    sport_label: 'Box Cricket (Turf Pitch + Stumps)',
    capacity: 'Up to 12 players',
  },
  {
    id: 'court-b',
    name: 'Court B (5v5 Futsal)',
    shortName: 'Court B',
    type: 'half_court',
    parent_court_id: 'full-ground',
    hourly_rate_offpeak: 600,
    hourly_rate_peak: 1200,
    dimensions_ft: '55 × 55 ft',
    sport_label: '5v5 Futsal (Pro Goalposts)',
    capacity: 'Up to 10 players',
  },
];

export function formatDateISO(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isPeakHour(hour24: number): boolean {
  return hour24 >= 17;
}

export function getHourlyRate(hour24: number, court?: Court): number {
  const offpeak = court?.hourly_rate_offpeak ?? 600;
  const peak = court?.hourly_rate_peak ?? 1200;
  return isPeakHour(hour24) ? peak : offpeak;
}

export function formatHourLabel(hour24: number): string {
  const normalized = hour24 % 24;
  const period = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${String(h12).padStart(2, '0')}:00 ${period}`;
}

export function formatTimeRange(startTime: string, endTime: string): string {
  const startH = parseInt(startTime.slice(0, 2), 10);
  const endH = parseInt(endTime.slice(0, 2), 10);
  return `${formatHourLabel(startH)} – ${formatHourLabel(endH)}`;
}

export function parseStartHour(timeStr: string): number {
  return parseInt(timeStr.slice(0, 2), 10);
}

export function getBookingHours(booking: Pick<Booking, 'start_time' | 'end_time'>): number[] {
  const startH = parseStartHour(booking.start_time);
  let endH = parseStartHour(booking.end_time);
  if (endH === 0 && startH > 0) endH = 24;
  if (booking.end_time.startsWith('23:59')) endH = 24;
  const hours: number[] = [];
  for (let h = startH; h < endH; h++) {
    hours.push(h);
  }
  return hours;
}

export function doCourtsConflict(a: CourtId, b: CourtId): boolean {
  if (a === b) return true;
  if (a === 'full-ground' || b === 'full-ground') return true;
  return false;
}

export function generateSplitCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `TJ-${num}`;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function buildParticipants(
  bookingId: string,
  organizerName: string,
  playerCount: number,
  totalAmount: number,
  initialPaidCount = 1,
  customNames?: string[]
): SplitParticipant[] {
  const baseShare = Math.floor(totalAmount / playerCount);
  const remainder = totalAmount - baseShare * playerCount;
  const nowIso = new Date().toISOString();

  return Array.from({length: playerCount}, (_, idx) => {
    const share = idx === 0 ? baseShare + remainder : baseShare;
    const label =
      idx === 0
        ? `${organizerName} (Organizer)`
        : customNames?.[idx] || `Teammate ${idx + 1}`;
    const isPaid = idx < initialPaidCount;
    return {
      id: makeUuid(),
      booking_id: bookingId,
      player_name: label,
      share_amount: share,
      paid_status: isPaid ? 'paid' : 'pending',
      paid_at: isPaid ? nowIso : null,
    };
  });
}

// ============================================================================
// Authentication & Profile RBAC (Supabase Auth + profiles table)
// ============================================================================

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables.'
    );
  }
  const {data, error} = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message || 'Unable to sign in. Please check your credentials.');
  }
  return data.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  fullName: string
): Promise<{user: User | null; needsEmailConfirmation: boolean}> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables.'
    );
  }
  const trimmedName = fullName.trim().slice(0, 64);
  const {data, error} = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        full_name: trimmedName,
      },
    },
  });
  if (error) {
    throw new Error(error.message);
  }
  return {
    user: data.user,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function signOutUser(): Promise<void> {
  if (!supabase) return;
  const {error} = await supabase.auth.signOut();
  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchUserProfile(user: User): Promise<UserProfile> {
  const fallbackName =
    (user.user_metadata?.full_name as string | undefined)?.trim() ||
    (user.email ? user.email.split('@')[0] : 'Player');
  const fallback: UserProfile = {
    id: user.id,
    email: user.email ?? '',
    full_name: fallbackName,
    role: 'player',
  };

  if (!supabase) return fallback;

  try {
    const {data, error} = await supabase
      .from('profiles')
      .select('id, full_name, email, role')
      .eq('id', user.id)
      .maybeSingle();

    if (error || !data) {
      return fallback;
    }

    return {
      id: String(data.id),
      email: String(data.email || user.email || ''),
      full_name: String(data.full_name || fallbackName),
      role: data.role === 'admin' ? 'admin' : 'player',
    };
  } catch {
    return fallback;
  }
}

// ============================================================================
// Data Mapping & Local Offline Cache (used when offline or unconfigured)
// ============================================================================

function mapBookingRows(
  bookingRows: Record<string, unknown>[],
  participantRows: SplitParticipant[]
): Booking[] {
  const byBooking = new Map<string, SplitParticipant[]>();
  for (const row of participantRows) {
    const list = byBooking.get(row.booking_id) ?? [];
    list.push(row);
    byBooking.set(row.booking_id, list);
  }

  return bookingRows.map((b) => ({
    id: String(b.id),
    user_id: b.user_id ? String(b.user_id) : null,
    court_id: b.court_id as CourtId,
    booking_date: String(b.booking_date),
    start_time: String(b.start_time).slice(0, 5),
    end_time: String(b.end_time).slice(0, 5),
    total_amount: Number(b.total_amount ?? 0),
    status: b.status as Booking['status'],
    split_code: String(b.split_code),
    player_count: Number(b.player_count ?? 1),
    amount_collected: Number(b.amount_collected ?? 0),
    organizer_name: String(b.organizer_name ?? 'Player'),
    block_reason: b.block_reason ? String(b.block_reason) : null,
    created_at: String(b.created_at ?? new Date().toISOString()),
    participants: byBooking.get(String(b.id)) ?? [],
  }));
}

interface LocalCache {
  courts: Court[];
  bookings: Booking[];
}

function readLocalCache(): LocalCache {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalCache;
      if (parsed && Array.isArray(parsed.courts) && Array.isArray(parsed.bookings)) {
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt local cache
  }
  return {courts: DEFAULT_COURTS, bookings: []};
}

function writeLocalCache(cache: LocalCache): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

// ============================================================================
// Core Supabase CRUD Operations
// ============================================================================

export interface ArenaDataResult {
  courts: Court[];
  bookings: Booking[];
  source: 'supabase' | 'local';
}

export async function fetchArenaData(): Promise<ArenaDataResult> {
  if (supabase) {
    const [courtsRes, bookingsRes, participantsRes] = await Promise.all([
      supabase.from('courts').select('*'),
      supabase
        .from('bookings')
        .select('*')
        .order('booking_date', {ascending: true})
        .order('start_time', {ascending: true}),
      supabase.from('split_participants').select('*').order('created_at', {ascending: true}),
    ]);

    if (!courtsRes.error && !bookingsRes.error && !participantsRes.error) {
      const remoteCourts: Court[] =
        courtsRes.data && courtsRes.data.length > 0
          ? DEFAULT_COURTS.map((dc) => {
              const match = courtsRes.data.find((rc: {id: string}) => rc.id === dc.id);
              if (!match) return dc;
              return {
                ...dc,
                name: match.name ?? dc.name,
                type: match.type ?? dc.type,
                parent_court_id: match.parent_court_id ?? dc.parent_court_id,
                hourly_rate_offpeak: Number(match.hourly_rate_offpeak ?? dc.hourly_rate_offpeak),
                hourly_rate_peak: Number(match.hourly_rate_peak ?? dc.hourly_rate_peak),
              };
            })
          : DEFAULT_COURTS;

      const remoteBookings = mapBookingRows(
        (bookingsRes.data ?? []) as Record<string, unknown>[],
        (participantsRes.data ?? []) as SplitParticipant[]
      );

      writeLocalCache({courts: remoteCourts, bookings: remoteBookings});
      return {courts: remoteCourts, bookings: remoteBookings, source: 'supabase'};
    }
  }

  const cached = readLocalCache();
  return {courts: cached.courts, bookings: cached.bookings, source: 'local'};
}

/**
 * Fetches bookings scoped strictly to the currently logged-in user (eq('user_id', userId)).
 */
export async function fetchUserBookings(userId: string): Promise<Booking[]> {
  if (!supabase) {
    const cached = readLocalCache();
    return cached.bookings.filter((b) => b.user_id === userId && b.status !== 'blocked');
  }

  const {data: bookingRows, error: bErr} = await supabase
    .from('bookings')
    .select('*')
    .eq('user_id', userId)
    .neq('status', 'blocked')
    .order('booking_date', {ascending: false})
    .order('start_time', {ascending: false});

  if (bErr || !bookingRows) {
    throw new Error(bErr?.message || 'Could not load your passes.');
  }

  if (bookingRows.length === 0) return [];

  const ids = bookingRows.map((b) => String(b.id));
  const {data: partRows, error: pErr} = await supabase
    .from('split_participants')
    .select('*')
    .in('booking_id', ids)
    .order('created_at', {ascending: true});

  if (pErr) {
    throw new Error(pErr.message);
  }

  return mapBookingRows(
    bookingRows as Record<string, unknown>[],
    (partRows ?? []) as SplitParticipant[]
  );
}

/**
 * Fetches a single booking + its split participants by shareable split_code (for ?split=TJ-XXXX).
 */
export async function fetchBookingBySplitCode(splitCode: string): Promise<Booking | null> {
  const sanitized = splitCode.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,16}$/.test(sanitized)) return null;

  if (!supabase) {
    const cached = readLocalCache();
    return cached.bookings.find((b) => b.split_code.toUpperCase() === sanitized) ?? null;
  }

  const {data: bookingRow, error: bErr} = await supabase
    .from('bookings')
    .select('*')
    .eq('split_code', sanitized)
    .maybeSingle();

  if (bErr || !bookingRow) return null;

  const {data: partRows} = await supabase
    .from('split_participants')
    .select('*')
    .eq('booking_id', String(bookingRow.id))
    .order('created_at', {ascending: true});

  const mapped = mapBookingRows(
    [bookingRow as Record<string, unknown>],
    (partRows ?? []) as SplitParticipant[]
  );
  return mapped[0] ?? null;
}

export interface CreateBookingInput {
  user_id: string;
  court_id: CourtId;
  booking_date: string;
  start_time: string;
  end_time: string;
  total_amount: number;
  player_count: number;
  organizer_name: string;
  split_enabled: boolean;
}

export async function createBookingRecord(
  input: CreateBookingInput,
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<{booking: Booking; bookings: Booking[]}> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY before booking.'
    );
  }

  const id = makeUuid();
  const split_code = generateSplitCode();
  const created_at = new Date().toISOString();
  const cleanOrganizer = input.organizer_name.trim().slice(0, 60) || 'Team Captain';

  const participants = input.split_enabled
    ? buildParticipants(id, cleanOrganizer, input.player_count, input.total_amount, 1)
    : [
        {
          id: makeUuid(),
          booking_id: id,
          player_name: `${cleanOrganizer} (Paid Full)`,
          share_amount: input.total_amount,
          paid_status: 'paid' as const,
          paid_at: created_at,
        },
      ];

  const amount_collected = participants.reduce(
    (sum, p) => sum + (p.paid_status === 'paid' ? p.share_amount : 0),
    0
  );

  const newBooking: Booking = {
    id,
    user_id: input.user_id,
    court_id: input.court_id,
    booking_date: input.booking_date,
    start_time: input.start_time,
    end_time: input.end_time,
    total_amount: input.total_amount,
    status: 'confirmed',
    split_code,
    player_count: input.split_enabled ? input.player_count : 1,
    amount_collected,
    organizer_name: cleanOrganizer,
    block_reason: null,
    created_at,
    participants,
  };

  const {error: bookingErr} = await supabase.from('bookings').insert({
    id: newBooking.id,
    user_id: newBooking.user_id,
    court_id: newBooking.court_id,
    booking_date: newBooking.booking_date,
    start_time: `${newBooking.start_time}:00`,
    end_time: `${newBooking.end_time}:00`,
    total_amount: newBooking.total_amount,
    status: newBooking.status,
    split_code: newBooking.split_code,
    player_count: newBooking.player_count,
    amount_collected: newBooking.amount_collected,
    organizer_name: newBooking.organizer_name,
  });

  if (bookingErr) {
    if (bookingErr.code === '23P01') {
      throw new Error('This time slot conflicts with an existing booking on the turf.');
    }
    throw new Error(bookingErr.message || 'Unable to save booking to Supabase.');
  }

  if (newBooking.participants.length > 0) {
    const {error: partErr} = await supabase.from('split_participants').insert(
      newBooking.participants.map((p) => ({
        id: p.id,
        booking_id: p.booking_id,
        player_name: p.player_name,
        share_amount: p.share_amount,
        paid_status: p.paid_status,
        paid_at: p.paid_at,
      }))
    );
    if (partErr) {
      throw new Error(partErr.message || 'Booking saved, but failed to create split roster.');
    }
  }

  const nextBookings = [newBooking, ...currentBookings];
  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return {booking: newBooking, bookings: nextBookings};
}

/**
 * Real teammate "Pay My Share" settlement against Supabase split_participants + bookings.amount_collected.
 */
export async function paySplitShare(
  bookingId: string,
  participantId: string,
  payerName: string | undefined,
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<Booking[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const cleanPayer = payerName?.trim().slice(0, 60) || undefined;
  const paidAt = new Date().toISOString();

  // First try atomic SECURITY DEFINER RPC (safe for unauthenticated teammates opening ?split=TJ-XXXX)
  const {data: rpcCollected, error: rpcErr} = await supabase.rpc('pay_split_share', {
    p_booking_id: bookingId,
    p_participant_id: participantId,
    p_payer_name: cleanPayer ?? null,
  });

  let updatedCollected: number | null =
    !rpcErr && typeof rpcCollected === 'number' ? rpcCollected : null;

  // Fallback direct table update if schema RPC was not yet deployed
  if (rpcErr) {
    const updatePayload: Record<string, unknown> = {
      paid_status: 'paid',
      paid_at: paidAt,
    };
    if (cleanPayer) {
      updatePayload.player_name = cleanPayer;
    }
    const {error: partErr} = await supabase
      .from('split_participants')
      .update(updatePayload)
      .eq('id', participantId)
      .eq('booking_id', bookingId);

    if (partErr) {
      throw new Error(partErr.message || 'Failed to update split payment status.');
    }

    const {data: allParts} = await supabase
      .from('split_participants')
      .select('share_amount, paid_status')
      .eq('booking_id', bookingId);

    if (allParts) {
      updatedCollected = allParts.reduce(
        (sum, row) => sum + (row.paid_status === 'paid' ? Number(row.share_amount) : 0),
        0
      );
      await supabase
        .from('bookings')
        .update({amount_collected: updatedCollected})
        .eq('id', bookingId);
    }
  }

  const nextBookings = currentBookings.map((b) => {
    if (b.id !== bookingId) return b;
    const nextParts = b.participants.map((p) =>
      p.id === participantId
        ? {
            ...p,
            paid_status: 'paid' as const,
            paid_at: paidAt,
            player_name: cleanPayer || p.player_name,
          }
        : p
    );
    const localCollected =
      updatedCollected ??
      nextParts.reduce((sum, p) => sum + (p.paid_status === 'paid' ? p.share_amount : 0), 0);
    return {
      ...b,
      amount_collected: localCollected,
      participants: nextParts,
    };
  });

  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return nextBookings;
}

// ============================================================================
// Admin Operations (Persisted directly to Supabase)
// ============================================================================

export async function createAdminBlock(
  params: {user_id: string; court_id: CourtId; booking_date: string; hour: number; reason: string},
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<Booking[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const id = makeUuid();
  const start_time = `${String(params.hour).padStart(2, '0')}:00`;
  const endHour = params.hour + 1;
  const end_time = endHour === 24 ? '23:59' : `${String(endHour).padStart(2, '0')}:00`;

  const blockBooking: Booking = {
    id,
    user_id: params.user_id,
    court_id: params.court_id,
    booking_date: params.booking_date,
    start_time,
    end_time,
    total_amount: 0,
    status: 'blocked',
    split_code: `BLK-${Math.floor(1000 + Math.random() * 9000)}`,
    player_count: 1,
    amount_collected: 0,
    organizer_name: 'Arena Admin',
    block_reason: params.reason.trim().slice(0, 120) || 'Maintenance / Rain Lock',
    created_at: new Date().toISOString(),
    participants: [],
  };

  const {error} = await supabase.from('bookings').insert({
    id: blockBooking.id,
    user_id: blockBooking.user_id,
    court_id: blockBooking.court_id,
    booking_date: blockBooking.booking_date,
    start_time: `${blockBooking.start_time}:00`,
    end_time: `${blockBooking.end_time}:00`,
    total_amount: 0,
    status: 'blocked',
    split_code: blockBooking.split_code,
    player_count: 1,
    amount_collected: 0,
    organizer_name: blockBooking.organizer_name,
    block_reason: blockBooking.block_reason,
  });

  if (error) {
    if (error.code === '23P01') {
      throw new Error('Cannot block slot: it overlaps an existing booking or lock.');
    }
    throw new Error(error.message || 'Failed to block slot in Supabase.');
  }

  const nextBookings = [blockBooking, ...currentBookings];
  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return nextBookings;
}

export async function removeAdminBlock(
  bookingId: string,
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<Booking[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const {error} = await supabase.from('bookings').delete().eq('id', bookingId);
  if (error) {
    throw new Error(error.message || 'Failed to remove maintenance block.');
  }

  const nextBookings = currentBookings.filter((b) => b.id !== bookingId);
  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return nextBookings;
}

export async function cancelBookingRecord(
  bookingId: string,
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<Booking[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const {error} = await supabase
    .from('bookings')
    .update({status: 'cancelled'})
    .eq('id', bookingId);

  if (error) {
    throw new Error(error.message || 'Failed to cancel booking.');
  }

  const nextBookings = currentBookings.map((b) =>
    b.id === bookingId ? {...b, status: 'cancelled' as const} : b
  );
  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return nextBookings;
}

export async function checkInBooking(
  bookingId: string,
  currentBookings: Booking[],
  currentCourts: Court[]
): Promise<Booking[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const {error} = await supabase
    .from('bookings')
    .update({status: 'checked_in'})
    .eq('id', bookingId);

  if (error) {
    throw new Error(error.message || 'Failed to check in booking.');
  }

  const nextBookings = currentBookings.map((b) =>
    b.id === bookingId ? {...b, status: 'checked_in' as const} : b
  );
  writeLocalCache({courts: currentCourts, bookings: nextBookings});
  return nextBookings;
}

export async function updateCourtRates(
  courtId: CourtId,
  hourly_rate_offpeak: number,
  hourly_rate_peak: number,
  currentCourts: Court[],
  currentBookings: Booking[]
): Promise<Court[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const offpeak = Math.max(0, Math.round(hourly_rate_offpeak));
  const peak = Math.max(0, Math.round(hourly_rate_peak));

  const {error} = await supabase
    .from('courts')
    .update({
      hourly_rate_offpeak: offpeak,
      hourly_rate_peak: peak,
    })
    .eq('id', courtId);

  if (error) {
    throw new Error(error.message || 'Failed to update court hourly rates.');
  }

  const nextCourts = currentCourts.map((c) =>
    c.id === courtId
      ? {...c, hourly_rate_offpeak: offpeak, hourly_rate_peak: peak}
      : c
  );
  writeLocalCache({courts: nextCourts, bookings: currentBookings});
  return nextCourts;
}

export function subscribeArenaChanges(onChange: () => void): () => void {
  if (!supabase) return () => {};

  const channel = supabase
    .channel('tj-arena-live-sync')
    .on('postgres_changes', {event: '*', schema: 'public', table: 'bookings'}, onChange)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'split_participants'}, onChange)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'courts'}, onChange)
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

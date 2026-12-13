export type CourtId = 'court-a' | 'court-b' | 'full-ground';

export type CourtType = 'half_court' | 'full_ground';

export interface Court {
  id: CourtId;
  name: string;
  shortName: string;
  type: CourtType;
  parent_court_id: CourtId | null;
  hourly_rate_offpeak: number;
  hourly_rate_peak: number;
  dimensions_ft: string;
  sport_label: string;
  capacity: string;
}

export type BookingStatus = 'confirmed' | 'blocked' | 'checked_in' | 'cancelled';

export type PaidStatus = 'paid' | 'pending';

export interface SplitParticipant {
  id: string;
  booking_id: string;
  player_name: string;
  share_amount: number;
  paid_status: PaidStatus;
  paid_at?: string | null;
}

export interface Booking {
  id: string;
  user_id?: string | null;
  court_id: CourtId;
  booking_date: string; // YYYY-MM-DD
  start_time: string;   // HH:MM (24h, e.g. "18:00")
  end_time: string;     // HH:MM (24h, e.g. "19:00")
  total_amount: number;
  status: BookingStatus;
  split_code: string;   // e.g. "TJ-4821"
  player_count: number;
  amount_collected: number;
  organizer_name: string;
  block_reason?: string | null;
  created_at: string;
  participants: SplitParticipant[];
}

export type SlotAvailabilityState =
  | { status: 'available' }
  | { status: 'booked'; booking: Booking }
  | { status: 'conflict'; booking: Booking; conflictLabel: string }
  | { status: 'blocked'; booking: Booking; reason: string };

export type AppTab = 'book' | 'passes' | 'splits' | 'admin';

export type UserRole = 'player' | 'admin';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

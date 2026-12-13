-- ============================================================================
-- Tom & Jerry Sports Arena — Supabase PostgreSQL Schema with Auth & RBAC
-- Location: 195/12 Alampalayam, Pallipalayam, Erode, Tamil Nadu
-- Paste this entire script into the Supabase SQL Editor and click "Run".
-- ============================================================================

-- 1. Enable btree_gist for exclusion constraints on scalar + range columns
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. User Profiles & Role-Based Access Control (RBAC)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper: Server-side RBAC check for RLS policies
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- Auto-create a 'player' profile on every Supabase Auth sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(COALESCE(NEW.email, ''), '@', 1)),
    COALESCE(NEW.email, ''),
    'player'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admin users from escalating their own role
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only arena admins may modify user roles.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_role_escalation
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- NOTE: To promote your own account to Arena Admin after signing up, run:
-- UPDATE public.profiles SET role = 'admin' WHERE email = 'your-email@example.com';

-- 3. Courts Table (Half-Pitch & Merged Full-Ground Hierarchy)
CREATE TABLE IF NOT EXISTS public.courts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('half_court', 'full_ground')),
  parent_court_id TEXT REFERENCES public.courts(id) ON DELETE SET NULL,
  hourly_rate_offpeak INTEGER NOT NULL DEFAULT 600 CHECK (hourly_rate_offpeak >= 0),
  hourly_rate_peak INTEGER NOT NULL DEFAULT 1200 CHECK (hourly_rate_peak >= 0),
  dimensions_ft TEXT NOT NULL DEFAULT '55 × 55 ft',
  sport_label TEXT NOT NULL DEFAULT 'Box Cricket',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.courts (id, name, type, parent_court_id, hourly_rate_offpeak, hourly_rate_peak, dimensions_ft, sport_label)
VALUES
  ('full-ground', 'Full Ground (7v7)', 'full_ground', NULL, 600, 1200, '110 × 55 ft', '7v7 Football & Full Box Cricket'),
  ('court-a', 'Court A (Box Cricket)', 'half_court', 'full-ground', 600, 1200, '55 × 55 ft', 'Box Cricket (Turf Pitch + Stumps)'),
  ('court-b', 'Court B (5v5 Futsal)', 'half_court', 'full-ground', 600, 1200, '55 × 55 ft', '5v5 Futsal (Pro Goalposts)')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  type = EXCLUDED.type,
  parent_court_id = EXCLUDED.parent_court_id;

-- 4. Bookings Table (User-scoped with auth.uid() & GiST conflict prevention)
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  court_id TEXT NOT NULL REFERENCES public.courts(id) ON DELETE RESTRICT,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  slot_range INT4RANGE GENERATED ALWAYS AS (
    int4range(
      (EXTRACT(HOUR FROM start_time)::INT * 60 + EXTRACT(MINUTE FROM start_time)::INT),
      (EXTRACT(HOUR FROM end_time)::INT * 60 + EXTRACT(MINUTE FROM end_time)::INT),
      '[)'
    )
  ) STORED,
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'blocked', 'checked_in', 'cancelled')),
  split_code TEXT NOT NULL UNIQUE,
  player_count INTEGER NOT NULL DEFAULT 1 CHECK (player_count BETWEEN 1 AND 14),
  amount_collected INTEGER NOT NULL DEFAULT 0 CHECK (amount_collected >= 0),
  organizer_name TEXT NOT NULL,
  block_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT valid_time_window CHECK (end_time > start_time),

  CONSTRAINT bookings_no_same_court_overlap EXCLUDE USING gist (
    court_id WITH =,
    booking_date WITH =,
    slot_range WITH &&
  ) WHERE (status IN ('confirmed', 'blocked', 'checked_in'))
);

-- Safe upgrade if bookings table already existed without user_id
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON public.bookings (user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_date_status ON public.bookings (booking_date, status);
CREATE INDEX IF NOT EXISTS idx_bookings_split_code ON public.bookings (split_code);

-- 5. Atomic Half-Pitch / Full-Ground Mutual Exclusion Table (btree_gist EXCLUDE)
CREATE TABLE IF NOT EXISTS public.booking_pitch_locks (
  id BIGSERIAL PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  physical_half_id TEXT NOT NULL REFERENCES public.courts(id) ON DELETE RESTRICT,
  booking_date DATE NOT NULL,
  slot_range INT4RANGE NOT NULL,

  CONSTRAINT booking_pitch_locks_no_half_full_conflict EXCLUDE USING gist (
    physical_half_id WITH =,
    booking_date WITH =,
    slot_range WITH &&
  )
);

CREATE OR REPLACE FUNCTION public.sync_booking_pitch_locks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_court_type TEXT;
  v_child_id TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM public.booking_pitch_locks WHERE booking_id = NEW.id;
  END IF;

  IF NEW.status NOT IN ('confirmed', 'blocked', 'checked_in') THEN
    RETURN NEW;
  END IF;

  SELECT type INTO v_court_type FROM public.courts WHERE id = NEW.court_id;

  IF v_court_type = 'full_ground' THEN
    FOR v_child_id IN
      SELECT id FROM public.courts WHERE parent_court_id = NEW.court_id
    LOOP
      INSERT INTO public.booking_pitch_locks (booking_id, physical_half_id, booking_date, slot_range)
      VALUES (NEW.id, v_child_id, NEW.booking_date, NEW.slot_range);
    END LOOP;
  ELSE
    INSERT INTO public.booking_pitch_locks (booking_id, physical_half_id, booking_date, slot_range)
    VALUES (NEW.id, NEW.court_id, NEW.booking_date, NEW.slot_range);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_booking_pitch_locks ON public.bookings;
CREATE TRIGGER trg_sync_booking_pitch_locks
AFTER INSERT OR UPDATE OF court_id, booking_date, start_time, end_time, status
ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION public.sync_booking_pitch_locks();

-- 6. Split Participants Table (Splitwise-Style Team Payment Tracking)
CREATE TABLE IF NOT EXISTS public.split_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  player_name TEXT NOT NULL,
  share_amount INTEGER NOT NULL CHECK (share_amount >= 0),
  paid_status TEXT NOT NULL DEFAULT 'pending' CHECK (paid_status IN ('paid', 'pending')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_split_participants_booking ON public.split_participants (booking_id);

-- Atomic RPC for teammates opening ?split=TJ-XXXX to pay their share cleanly
CREATE OR REPLACE FUNCTION public.pay_split_share(
  p_booking_id UUID,
  p_participant_id UUID,
  p_payer_name TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_collected INTEGER;
BEGIN
  UPDATE public.split_participants
  SET
    paid_status = 'paid',
    paid_at = NOW(),
    player_name = CASE
      WHEN p_payer_name IS NOT NULL AND length(trim(p_payer_name)) > 0
      THEN left(trim(p_payer_name), 60)
      ELSE player_name
    END
  WHERE id = p_participant_id
    AND booking_id = p_booking_id
    AND paid_status = 'pending';

  SELECT COALESCE(SUM(share_amount), 0)::INT
  INTO v_collected
  FROM public.split_participants
  WHERE booking_id = p_booking_id AND paid_status = 'paid';

  UPDATE public.bookings
  SET amount_collected = v_collected
  WHERE id = p_booking_id;

  RETURN v_collected;
END;
$$;

-- 7. Hardened Row Level Security (RLS) Policies
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_pitch_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.split_participants ENABLE ROW LEVEL SECURITY;

-- Profiles: Users read/update their own profile; Admins read all
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Courts: Anyone can read rates; ONLY Admins can update rates
DROP POLICY IF EXISTS "Public read courts" ON public.courts;
CREATE POLICY "Public read courts" ON public.courts
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins update courts" ON public.courts;
CREATE POLICY "Admins update courts" ON public.courts
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Bookings: Public read for live slot availability & split links;
-- Authenticated users insert their own bookings; Admins manage blocks/cancellations/check-ins
DROP POLICY IF EXISTS "Public read bookings" ON public.bookings;
CREATE POLICY "Public read bookings" ON public.bookings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated insert own bookings" ON public.bookings;
CREATE POLICY "Authenticated insert own bookings" ON public.bookings
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND (status = 'confirmed' OR public.is_admin())
  );

DROP POLICY IF EXISTS "Admins or owners update bookings" ON public.bookings;
CREATE POLICY "Admins or owners update bookings" ON public.bookings
  FOR UPDATE USING (public.is_admin() OR user_id = auth.uid());

DROP POLICY IF EXISTS "Admins delete blocks" ON public.bookings;
CREATE POLICY "Admins delete blocks" ON public.bookings
  FOR DELETE USING (public.is_admin());

-- Booking Pitch Locks: Read-only to clients (managed via SECURITY DEFINER trigger)
DROP POLICY IF EXISTS "Public read pitch locks" ON public.booking_pitch_locks;
CREATE POLICY "Public read pitch locks" ON public.booking_pitch_locks
  FOR SELECT USING (true);

-- Split Participants: Public read for ?split=TJ-XXXX; booking owner inserts;
-- payment settlement runs through pay_split_share RPC (plus owner/admin updates)
DROP POLICY IF EXISTS "Public read split_participants" ON public.split_participants;
CREATE POLICY "Public read split_participants" ON public.split_participants
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Booking owners insert split_participants" ON public.split_participants;
CREATE POLICY "Booking owners insert split_participants" ON public.split_participants
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Settle pending split share" ON public.split_participants;
CREATE POLICY "Settle pending split share" ON public.split_participants
  FOR UPDATE USING (paid_status = 'pending' OR public.is_admin());

-- 8. Enable Supabase Realtime for live split progress & schedule updates
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.bookings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.split_participants;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.courts;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

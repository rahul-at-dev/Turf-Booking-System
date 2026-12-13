import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  LogIn,
  LogOut,
  Shield,
  Ticket,
  Users,
} from 'lucide-react';
import type {AppTab, Booking, Court, CourtId, UserProfile} from './types/arena';
import {
  DEFAULT_COURTS,
  cancelBookingRecord,
  checkInBooking,
  createAdminBlock,
  createBookingRecord,
  fetchArenaData,
  fetchBookingBySplitCode,
  fetchUserBookings,
  fetchUserProfile,
  formatDateISO,
  formatHourLabel,
  paySplitShare,
  removeAdminBlock,
  signOutUser,
  subscribeArenaChanges,
  supabase,
  updateCourtRates,
} from './lib/supabase';
import {
  calculateMultiSlotPricing,
  getCourtById,
  getSlotAvailability,
  groupContiguousHours,
} from './lib/availability';
import {ArenaExplorer} from './components/ArenaExplorer';
import {VenueDetails} from './components/VenueDetails';
import {BookingPanel} from './components/BookingPanel';
import {PassAndSplitView} from './components/PassAndSplitView';
import {AdminDashboard} from './components/AdminDashboard';
import {AuthModal} from './components/AuthModal';
import {PWAInstallButton} from './components/PWAInstallButton';
import {OfflineIndicator} from './components/OfflineIndicator';

export default function App() {
  const [courts, setCourts] = useState<Court[]>(DEFAULT_COURTS);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [userBookings, setUserBookings] = useState<Booking[]>([]);
  const [sharedSplitBooking, setSharedSplitBooking] = useState<Booking | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingUserBookings, setIsLoadingUserBookings] = useState(false);

  // Real Supabase Auth & RBAC Profile State
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMessage, setAuthModalMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('book');
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDateISO(0));
  const [selectedCourt, setSelectedCourt] = useState<CourtId>('full-ground');
  const [selectedHours, setSelectedHours] = useState<number[]>([]);

  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const bookingPanelRef = useRef<HTMLDivElement | null>(null);
  const sharedSplitCodeRef = useRef<string | null>(null);

  const isAdmin = currentProfile?.role === 'admin';

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const openAuthModal = useCallback((message?: string) => {
    setAuthModalMessage(message ?? null);
    setAuthModalOpen(true);
  }, []);

  // Load user-scoped passes from Supabase (eq('user_id', userId))
  const refreshUserPasses = useCallback(async (userId: string) => {
    setIsLoadingUserBookings(true);
    try {
      const mine = await fetchUserBookings(userId);
      setUserBookings(mine);
    } catch {
      // Keep existing passes if temporarily offline
    } finally {
      setIsLoadingUserBookings(false);
    }
  }, []);

  // Refresh public schedule + courts + active shared split link
  const refreshArena = useCallback(async () => {
    const data = await fetchArenaData();
    setCourts(data.courts);
    setBookings(data.bookings);

    if (sharedSplitCodeRef.current) {
      const updatedSplit = await fetchBookingBySplitCode(sharedSplitCodeRef.current);
      if (updatedSplit) {
        setSharedSplitBooking(updatedSplit);
      }
    }
  }, []);

  // Initial load + ?split=TJ-XXXX deep-link + Realtime subscription
  useEffect(() => {
    let mounted = true;
    (async () => {
      const data = await fetchArenaData();
      if (!mounted) return;
      setCourts(data.courts);
      setBookings(data.bookings);
      setIsLoading(false);

      // Parse ?split=TJ-XXXX query param or /split/TJ-XXXX path
      const params = new URLSearchParams(window.location.search);
      const querySplit = params.get('split');
      const pathMatch = window.location.pathname.match(/^\/split\/([A-Za-z0-9-]+)/i);
      const rawCode = (querySplit || pathMatch?.[1] || '').trim().toUpperCase();

      if (rawCode && /^[A-Z0-9-]{4,16}$/.test(rawCode)) {
        sharedSplitCodeRef.current = rawCode;
        const found = await fetchBookingBySplitCode(rawCode);
        if (mounted && found) {
          setSharedSplitBooking(found);
          setSelectedBookingId(found.id);
          setActiveTab('splits');
        }
      }
    })();

    const unsubscribeRealtime = subscribeArenaChanges(() => {
      void refreshArena();
      if (currentProfile?.id) {
        void refreshUserPasses(currentProfile.id);
      }
    });

    return () => {
      mounted = false;
      unsubscribeRealtime();
    };
  }, [refreshArena, refreshUserPasses, currentProfile?.id]);

  // Real Supabase Auth Session & RBAC Profile Listener
  useEffect(() => {
    if (!supabase) return;
    let mounted = true;

    const syncSessionUser = async () => {
      if (!supabase) return;
      const {data} = await supabase.auth.getSession();
      const user = data.session?.user ?? null;
      if (!mounted) return;
      if (user) {
        const profile = await fetchUserProfile(user);
        if (!mounted) return;
        setCurrentProfile(profile);
        void refreshUserPasses(user.id);
      } else {
        setCurrentProfile(null);
        setUserBookings([]);
      }
    };

    void syncSessionUser();

    const {data: authSub} = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      if (!user) {
        setCurrentProfile(null);
        setUserBookings([]);
        return;
      }
      void (async () => {
        const profile = await fetchUserProfile(user);
        if (!mounted) return;
        setCurrentProfile(profile);
        void refreshUserPasses(user.id);
      })();
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, [refreshUserPasses]);

  // Strict RBAC guard: redirect non-admins away from Admin view immediately
  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin) {
      setActiveTab('book');
    }
  }, [activeTab, isAdmin]);

  const handleSelectTab = (tab: AppTab) => {
    if (tab === 'admin' && !isAdmin) {
      setActiveTab('book');
      return;
    }
    setActiveTab(tab);
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setCurrentProfile(null);
      setUserBookings([]);
      if (activeTab === 'admin') {
        setActiveTab('book');
      }
      showToast('Signed out.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  const handleSelectCourt = (courtId: CourtId) => {
    setSelectedCourt(courtId);
    setBookingError(null);
    setSelectedHours((prev) =>
      prev.filter((h) => getSlotAvailability(bookings, selectedDate, courtId, h).status === 'available')
    );
  };

  const handleSelectDate = (dateISO: string) => {
    setSelectedDate(dateISO);
    setSelectedHours([]);
    setBookingError(null);
  };

  const handleToggleHour = (hour: number) => {
    setBookingError(null);
    setSelectedHours((prev) =>
      prev.includes(hour) ? prev.filter((h) => h !== hour) : [...prev, hour].sort((a, b) => a - b)
    );
  };

  const handleConfirmBooking = async ({
    organizerName,
    splitEnabled,
    playerCount,
  }: {
    organizerName: string;
    splitEnabled: boolean;
    playerCount: number;
  }) => {
    if (!currentProfile) {
      openAuthModal('Sign in to confirm your turf booking and save your QR entry pass.');
      return;
    }

    setBookingError(null);
    const groups = groupContiguousHours(selectedHours);
    if (groups.length !== 1) {
      setBookingError('Please choose consecutive hourly slots for a single booking pass.');
      return;
    }

    const windowBlock = groups[0];
    for (const hr of windowBlock.hours) {
      const avail = getSlotAvailability(bookings, selectedDate, selectedCourt, hr);
      if (avail.status !== 'available') {
        setBookingError(`${formatHourLabel(hr)} is no longer available on this court.`);
        return;
      }
    }

    const activeCourt = getCourtById(selectedCourt, courts);
    const {totalAmount} = calculateMultiSlotPricing(windowBlock.hours, activeCourt);

    const start_time = `${String(windowBlock.startHour).padStart(2, '0')}:00`;
    const end_time =
      windowBlock.endHour === 24
        ? '23:59'
        : `${String(windowBlock.endHour).padStart(2, '0')}:00`;

    setIsSubmitting(true);
    try {
      const res = await createBookingRecord(
        {
          user_id: currentProfile.id,
          court_id: selectedCourt,
          booking_date: selectedDate,
          start_time,
          end_time,
          total_amount: totalAmount,
          player_count: splitEnabled ? playerCount : 1,
          organizer_name: organizerName,
          split_enabled: splitEnabled,
        },
        bookings,
        courts
      );
      setBookings(res.bookings);
      setUserBookings((prev) => [res.booking, ...prev]);
      setSelectedHours([]);
      setSelectedBookingId(res.booking.id);
      if (splitEnabled) {
        sharedSplitCodeRef.current = res.booking.split_code;
        setSharedSplitBooking(res.booking);
        window.history.replaceState(null, '', `/?split=${res.booking.split_code}`);
      }
      setActiveTab(splitEnabled ? 'splits' : 'passes');
      showToast(`Confirmed! Entry Pass ${res.booking.split_code} is ready.`);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to complete booking.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLookupSplitCode = async (code: string): Promise<boolean> => {
    const found = await fetchBookingBySplitCode(code);
    if (!found) return false;
    sharedSplitCodeRef.current = found.split_code;
    setSharedSplitBooking(found);
    setSelectedBookingId(found.id);
    window.history.replaceState(null, '', `/?split=${found.split_code}`);
    return true;
  };

  const handlePayMyShare = async (
    bookingId: string,
    participantId: string,
    payerName?: string
  ) => {
    const updated = await paySplitShare(bookingId, participantId, payerName, bookings, courts);
    setBookings(updated);

    const updatedMatch = updated.find((b) => b.id === bookingId);
    if (updatedMatch) {
      if (sharedSplitBooking?.id === bookingId) {
        setSharedSplitBooking(updatedMatch);
      }
      setUserBookings((prev) => prev.map((b) => (b.id === bookingId ? updatedMatch : b)));
    } else if (sharedSplitCodeRef.current) {
      const refetched = await fetchBookingBySplitCode(sharedSplitCodeRef.current);
      if (refetched) setSharedSplitBooking(refetched);
    }

    showToast('Share payment recorded.');
  };

  // Real Persisted Admin Actions (RBAC enforced in UI + Supabase RLS)
  const handleCreateBlock = async (params: {
    court_id: CourtId;
    booking_date: string;
    hour: number;
    reason: string;
  }) => {
    if (!isAdmin || !currentProfile) return;
    const updated = await createAdminBlock(
      {...params, user_id: currentProfile.id},
      bookings,
      courts
    );
    setBookings(updated);
    showToast('Slot locked in Supabase.');
  };

  const handleRemoveBlock = async (bookingId: string) => {
    if (!isAdmin) return;
    const updated = await removeAdminBlock(bookingId, bookings, courts);
    setBookings(updated);
    showToast('Maintenance lock removed.');
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!isAdmin) return;
    const updated = await cancelBookingRecord(bookingId, bookings, courts);
    setBookings(updated);
    setUserBookings((prev) =>
      prev.map((b) => (b.id === bookingId ? {...b, status: 'cancelled' as const} : b))
    );
    showToast('Booking cancelled and slot released.');
  };

  const handleCheckInBooking = async (bookingId: string) => {
    if (!isAdmin) return;
    const updated = await checkInBooking(bookingId, bookings, courts);
    setBookings(updated);
    setUserBookings((prev) =>
      prev.map((b) => (b.id === bookingId ? {...b, status: 'checked_in' as const} : b))
    );
    showToast('Players verified and checked in.');
  };

  const handleUpdateCourtRates = async (
    courtId: CourtId,
    offpeakRate: number,
    peakRate: number
  ) => {
    if (!isAdmin) return;
    const updatedCourts = await updateCourtRates(
      courtId,
      offpeakRate,
      peakRate,
      courts,
      bookings
    );
    setCourts(updatedCourts);
    showToast('Court hourly rates updated live.');
  };

  const mobilePricing = useMemo(() => {
    const court = getCourtById(selectedCourt, courts);
    return calculateMultiSlotPricing(selectedHours, court);
  }, [selectedCourt, courts, selectedHours]);

  // Admin navigation tab is strictly hidden unless profile.role === 'admin'
  const navItems = useMemo(() => {
    const items: Array<{
      id: AppTab;
      label: string;
      icon: React.ComponentType<{className?: string}>;
    }> = [
      {id: 'book', label: 'Book', icon: CalendarCheck2},
      {id: 'passes', label: 'My Passes', icon: Ticket},
      {id: 'splits', label: 'Team Splits', icon: Users},
    ];
    if (isAdmin) {
      items.push({id: 'admin', label: 'Admin', icon: Shield});
    }
    return items;
  }, [isAdmin]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#111827] flex flex-col">
      {/* Top Navigation Bar — Clean 3-Zone Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-4 sm:gap-6 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand Icon + Wordmark */}
          <button
            type="button"
            onClick={() => handleSelectTab('book')}
            className="inline-flex items-center gap-2.5 text-base sm:text-lg font-extrabold tracking-tight text-[#111827] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/assets/aistudio/Untitled_Design__5__ad91c1ec.png"
              alt="Tom & Jerry Arena logo"
              referrerPolicy="no-referrer"
              className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg object-cover border border-[#E5E7EB] shrink-0"
            />
            <span>Tom &amp; Jerry Arena</span>
          </button>

          {/* Zone 2: Desktop Single-Line Text Nav Links (Admin hidden for non-admins) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`relative py-4 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'font-semibold text-[#15803D]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#15803D]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Real Supabase Auth Controls + Optional PWA Install */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            {currentProfile ? (
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline-block max-w-[170px] truncate text-xs font-semibold text-[#111827]">
                  {currentProfile.full_name || currentProfile.email}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:border-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Subtle Toast Confirmation */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-16 right-4 z-50 flex items-center gap-2 rounded-lg border border-[#15803D]/30 bg-[#DCFCE7] px-4 py-2.5 text-xs font-semibold text-[#15803D]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main Content Container */}
      <main
        className={`mx-auto w-full max-w-[1360px] flex-1 px-4 pt-5 sm:px-6 lg:px-8 lg:pt-7 ${
          activeTab === 'book' && selectedHours.length > 0 ? 'pb-36 md:pb-12' : 'pb-24 md:pb-12'
        }`}
      >
        {/* Concise Editorial Page Header */}
        <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#111827] text-balance">
              {activeTab === 'book' && 'Indoor Cricket & Futsal Turf Booking'}
              {activeTab === 'passes' && 'My Entry Passes & QR Tickets'}
              {activeTab === 'splits' && 'Team Split-Payment Tracker'}
              {activeTab === 'admin' && isAdmin && 'Arena Operations & Slot Control'}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-[#4B5563]">
              {activeTab === 'book' &&
                '195/12 Alampalayam, Pallipalayam, Erode · Select Court A, Court B, or Full Ground'}
              {activeTab === 'passes' &&
                'Your personal confirmed bookings synced to your account'}
              {activeTab === 'splits' &&
                'Open a ?split=TJ-XXXX invite link to pay your share and track live team progress'}
              {activeTab === 'admin' &&
                isAdmin &&
                'Manage live Supabase hourly pricing, maintenance locks, booking cancellations, and gate check-ins'}
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 h-[460px] rounded-xl border border-[#E5E7EB] bg-white animate-pulse" />
            <div className="lg:col-span-5 h-[460px] rounded-xl border border-[#E5E7EB] bg-white animate-pulse" />
          </div>
        ) : activeTab === 'book' ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="lg:col-span-7 space-y-6">
              <ArenaExplorer
                selectedCourt={selectedCourt}
                onSelectCourt={handleSelectCourt}
                selectedDate={selectedDate}
                selectedHours={selectedHours}
                bookings={bookings}
              />
              <VenueDetails courts={courts} selectedCourt={selectedCourt} />
            </div>

            <div ref={bookingPanelRef} className="lg:col-span-5">
              <BookingPanel
                courts={courts}
                bookings={bookings}
                currentProfile={currentProfile}
                onRequireAuth={openAuthModal}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
                selectedCourt={selectedCourt}
                onSelectCourt={handleSelectCourt}
                selectedHours={selectedHours}
                onToggleHour={handleToggleHour}
                onClearHours={() => setSelectedHours([])}
                onConfirmBooking={handleConfirmBooking}
                isSubmitting={isSubmitting}
                errorMessage={bookingError}
              />
            </div>
          </div>
        ) : activeTab === 'passes' || activeTab === 'splits' ? (
          <PassAndSplitView
            mode={activeTab}
            courts={courts}
            userBookings={userBookings}
            allBookings={bookings}
            sharedSplitBooking={sharedSplitBooking}
            currentProfile={currentProfile}
            isLoadingUserBookings={isLoadingUserBookings}
            selectedBookingId={selectedBookingId}
            onSelectBooking={setSelectedBookingId}
            onLookupSplitCode={handleLookupSplitCode}
            onPayMyShare={handlePayMyShare}
            onOpenAuth={openAuthModal}
            onGoToBook={() => handleSelectTab('book')}
          />
        ) : isAdmin ? (
          <AdminDashboard
            courts={courts}
            bookings={bookings}
            onCreateBlock={handleCreateBlock}
            onRemoveBlock={handleRemoveBlock}
            onCancelBooking={handleCancelBooking}
            onCheckInBooking={handleCheckInBooking}
            onUpdateCourtRates={handleUpdateCourtRates}
          />
        ) : null}
      </main>

      {/* Desktop Quiet Footer */}
      <footer className="hidden md:block border-t border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between px-6 py-4 text-xs text-[#4B5563] lg:px-8">
          <span>Tom &amp; Jerry Sports Arena · 195/12 Alampalayam, Pallipalayam, Erode, Tamil Nadu</span>
          <span className="font-mono tabular-nums">110 × 55 ft Indoor Turf · Open 06:00 AM – 11:00 PM</span>
        </div>
      </footer>

      {/* Mobile Sticky Bottom Checkout Summary Bar */}
      {activeTab === 'book' && selectedHours.length > 0 && (
        <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-[#E5E7EB] bg-white px-4 py-2.5 md:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-mono text-sm font-bold text-[#111827] tabular-nums">
                ₹{mobilePricing.totalAmount.toLocaleString('en-IN')}{' '}
                <span className="font-sans text-xs font-normal text-[#4B5563]">
                  ({selectedHours.length} hr{selectedHours.length > 1 ? 's' : ''})
                </span>
              </div>
              <div className="truncate text-[11px] text-[#4B5563]">
                {getCourtById(selectedCourt, courts).name} · {selectedDate}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                bookingPanelRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'})
              }
              className="min-h-[40px] rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] shrink-0 cursor-pointer"
            >
              Checkout
            </button>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (3 cols for players, 4 cols only when profile.role === 'admin') */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E5E7EB] bg-white/95 backdrop-blur-sm pb-safe md:hidden"
      >
        <div className={`grid h-16 items-center ${isAdmin ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isActive ? 'text-[#15803D]' : 'text-[#4B5563]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className={`text-[10px] tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Supabase Sign In / Sign Up Modal */}
      <AuthModal
        isOpen={authModalOpen}
        contextMessage={authModalMessage}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalMessage(null);
        }}
        onSuccess={() => showToast('Signed in to Tom & Jerry Arena.')}
      />

      {/* Offline Status Banner */}
      <OfflineIndicator />
    </div>
  );
}

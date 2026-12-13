import React from 'react';
import {MapPin} from 'lucide-react';
import type {Court, CourtId} from '../types/arena';
import {getCourtById} from '../lib/availability';

interface VenueDetailsProps {
  courts: Court[];
  selectedCourt: CourtId;
}

export const VenueDetails: React.FC<VenueDetailsProps> = ({courts, selectedCourt}) => {
  const activeCourt = getCourtById(selectedCourt, courts);

  const specs = [
    {label: 'Total Turf Footprint', value: '110 × 55 ft (6,050 sq.ft)'},
    {label: 'Half-Court Split', value: 'Court A (55×55) · Court B (55×55)'},
    {label: 'Turf Surface', value: '50mm FIFA-grade monofilament + silica infill'},
    {label: 'Overhead Clearance', value: '35 ft clear steel truss roof, all-weather'},
    {label: 'Lighting Rig', value: 'Anti-glare 400W LED high-bay floodlights'},
    {label: 'Amenities', value: 'Chilled RO water, seating gallery, two-wheeler & car parking'},
  ];

  return (
    <section
      aria-label="Venue specifications and pricing"
      className="rounded-xl border border-[#E5E7EB] bg-white"
    >
      {/* Address & Editorial Overview */}
      <div className="border-b border-[#E5E7EB] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[#111827]">
              Tom &amp; Jerry Sports Arena
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-[#4B5563]">
              <MapPin className="h-4 w-4 shrink-0 text-[#15803D]" />
              <span>195/12 Alampalayam, Pallipalayam, Erode, Tamil Nadu 638008</span>
            </p>
          </div>
          <div className="font-mono text-xs text-[#4B5563] sm:text-right tabular-nums">
            <div className="font-semibold text-[#111827]">06:00 AM – 11:00 PM</div>
            <div className="mt-0.5">Open daily · Rain-proof</div>
          </div>
        </div>
      </div>

      {/* Live Pricing Schedule Strip (reflects Admin updates immediately) */}
      <div className="grid grid-cols-1 divide-y divide-[#E5E7EB] sm:grid-cols-2 sm:divide-x sm:divide-y-0 border-b border-[#E5E7EB]">
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#4B5563]">
              Morning &amp; Afternoon ({activeCourt.shortName})
            </span>
            <span className="text-xs font-medium text-[#15803D]">Off-Peak</span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold text-[#111827] tabular-nums">
              ₹{activeCourt.hourly_rate_offpeak.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#4B5563]">/ hour</span>
          </div>
          <p className="mt-1.5 font-mono text-xs text-[#4B5563] tabular-nums">
            06:00 AM – 04:00 PM slots
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#4B5563]">
              Evening Floodlights ({activeCourt.shortName})
            </span>
            <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309]">
              Peak Hour
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold text-[#111827] tabular-nums">
              ₹{activeCourt.hourly_rate_peak.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#4B5563]">/ hour</span>
          </div>
          <p className="mt-1.5 font-mono text-xs text-[#4B5563] tabular-nums">
            05:00 PM – 11:00 PM slots
          </p>
        </div>
      </div>

      {/* Architectural Spec List */}
      <div className="p-5 sm:p-6">
        <h3 className="text-sm font-bold text-[#111827]">Arena Specifications</h3>
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {specs.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-[#fbf7f2] bg-[#fcf9f5] shadow-[8px_2px_forestgreen] px-4 py-3.5"
            >
              <dt className="text-xs font-semibold text-[#522D00]">{item.label}</dt>
              <dd className="mt-1 text-sm font-bold text-[#1C1000]">{item.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-[#4B5563]">
          <strong className="font-semibold text-[#111827]">Smart Half-Pitch Conflict Protection:</strong>{' '}
          Booking Court A or Court B automatically holds Full Ground for that hour while leaving the opposite half open. Booking Full Ground reserves both halves together.
        </p>
      </div>
    </section>
  );
};

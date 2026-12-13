import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Grid3X3, Moon, Sun} from 'lucide-react';
import type {Booking, CourtId} from '../types/arena';
import {getCourtById, getSlotAvailability} from '../lib/availability';
import {formatHourLabel} from '../lib/supabase';

interface ArenaExplorerProps {
  selectedCourt: CourtId;
  onSelectCourt: (courtId: CourtId) => void;
  selectedDate: string;
  selectedHours: number[];
  bookings: Booking[];
}

interface DustParticle {
  u: number;
  v: number;
  z: number;
  speedU: number;
  speedZ: number;
  size: number;
  phase: number;
}

const CAMERA_PRESETS: Record<CourtId, {zoom: number; panU: number; panV: number}> = {
  'full-ground': {zoom: 1.0, panU: 0, panV: 0},
  'court-a': {zoom: 1.46, panU: -27.5, panV: 1},
  'court-b': {zoom: 1.46, panU: 27.5, panV: -1},
};

export const ArenaExplorer: React.FC<ArenaExplorerProps> = ({
  selectedCourt,
  onSelectCourt,
  selectedDate,
  selectedHours,
  bookings,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [showTruss, setShowTruss] = useState(true);
  const [nightMode, setNightMode] = useState(false);
  const [hoveredHalf, setHoveredHalf] = useState<'court-a' | 'court-b' | null>(null);

  // Refs synced for smooth 60fps requestAnimationFrame interpolation without tearing down loop
  const targetCourtRef = useRef<CourtId>(selectedCourt);
  const showTrussRef = useRef(showTruss);
  const nightModeRef = useRef(nightMode);
  const hoveredHalfRef = useRef<'court-a' | 'court-b' | null>(null);

  useEffect(() => {
    targetCourtRef.current = selectedCourt;
  }, [selectedCourt]);

  useEffect(() => {
    showTrussRef.current = showTruss;
  }, [showTruss]);

  useEffect(() => {
    nightModeRef.current = nightMode;
  }, [nightMode]);

  useEffect(() => {
    hoveredHalfRef.current = hoveredHalf;
  }, [hoveredHalf]);

  // Real-time occupancy snapshot for the active preview hour (first selected hour or 18:00 peak showcase)
  const previewHour = selectedHours.length > 0 ? selectedHours[0] : 18;
  const courtAStatus = useMemo(
    () => getSlotAvailability(bookings, selectedDate, 'court-a', previewHour),
    [bookings, selectedDate, previewHour]
  );
  const courtBStatus = useMemo(
    () => getSlotAvailability(bookings, selectedDate, 'court-b', previewHour),
    [bookings, selectedDate, previewHour]
  );

  const occupancyRef = useRef({aBusy: false, bBusy: false});
  useEffect(() => {
    occupancyRef.current = {
      aBusy: courtAStatus.status !== 'available',
      bBusy: courtBStatus.status !== 'available',
    };
  }, [courtAStatus.status, courtBStatus.status]);

  // Camera state stored in ref for inverse hit-testing on pointer move/click
  const camStateRef = useRef({
    zoom: CAMERA_PRESETS[selectedCourt].zoom,
    panU: CAMERA_PRESETS[selectedCourt].panU,
    panV: CAMERA_PRESETS[selectedCourt].panV,
    night: 0,
    truss: 1,
    highlightA: selectedCourt === 'court-a' || selectedCourt === 'full-ground' ? 1 : 0,
    highlightB: selectedCourt === 'court-b' || selectedCourt === 'full-ground' ? 1 : 0,
    scale: 4.5,
    cx: 360,
    cy: 220,
  });

  // Projection constants: isometric basis vectors
  const ISO_X_U = 0.86;
  const ISO_X_V = -0.82;
  const ISO_Y_U = 0.43;
  const ISO_Y_V = 0.45;
  const ISO_Y_Z = -0.92;

  const projectPoint = (
    u: number,
    v: number,
    z: number,
    cam: {zoom: number; panU: number; panV: number; scale: number; cx: number; cy: number}
  ) => {
    const du = u - cam.panU;
    const dv = v - cam.panV;
    const s = cam.scale * cam.zoom;
    return {
      x: cam.cx + (du * ISO_X_U + dv * ISO_X_V) * s,
      y: cam.cy + (du * ISO_Y_U + dv * ISO_Y_V + z * ISO_Y_Z) * s,
    };
  };

  // Inverse ground-plane projection (z = 0) for direct pointer clicking on Court A / Court B
  const screenToGround = (clientX: number, clientY: number): {u: number; v: number} | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = camStateRef.current;
    const s = cam.scale * cam.zoom;
    const rx = (sx - cam.cx) / s;
    const ry = (sy - cam.cy) / s;

    const det = ISO_X_U * ISO_Y_V - ISO_X_V * ISO_Y_U;
    if (Math.abs(det) < 1e-6) return null;
    const du = (rx * ISO_Y_V - ISO_X_V * ry) / det;
    const dv = (ISO_X_U * ry - rx * ISO_Y_U) / det;
    return {u: du + cam.panU, v: dv + cam.panV};
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = screenToGround(e.clientX, e.clientY);
    if (!pt) {
      setHoveredHalf(null);
      return;
    }
    if (pt.u >= -55 && pt.u <= 55 && pt.v >= -27.5 && pt.v <= 27.5) {
      setHoveredHalf(pt.u < 0 ? 'court-a' : 'court-b');
    } else {
      setHoveredHalf(null);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = screenToGround(e.clientX, e.clientY);
    if (!pt) return;
    if (pt.u >= -55 && pt.u <= 55 && pt.v >= -27.5 && pt.v <= 27.5) {
      const clickedCourt: CourtId = pt.u < 0 ? 'court-a' : 'court-b';
      onSelectCourt(clickedCourt);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const particles: DustParticle[] = Array.from({length: 28}, (_, i) => ({
      u: -52 + ((i * 39) % 104),
      v: -24 + ((i * 19) % 48),
      z: 3 + ((i * 11) % 24),
      speedU: 1.4 + (i % 4) * 0.45,
      speedZ: 0.4 + (i % 3) * 0.25,
      size: 1.1 + (i % 3) * 0.65,
      phase: i * 0.7,
    }));

    let width = container.clientWidth;
    let height = container.clientHeight;
    const updateSize = () => {
      if (!container || !canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth;
      height = container.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    let rafId = 0;
    let lastTs = performance.now();

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const mixColor = (c1: [number, number, number], c2: [number, number, number], t: number) => {
      const r = Math.round(lerp(c1[0], c2[0], t));
      const g = Math.round(lerp(c1[1], c2[1], t));
      const b = Math.round(lerp(c1[2], c2[2], t));
      return `rgb(${r}, ${g}, ${b})`;
    };

    const drawPoly = (
      pts: Array<{x: number; y: number}>,
      fill?: string | CanvasGradient,
      stroke?: string,
      lineWidth = 1
    ) => {
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    };

    const drawLine = (
      p1: {x: number; y: number},
      p2: {x: number; y: number},
      stroke: string,
      lineWidth = 1,
      dash?: number[]
    ) => {
      ctx.save();
      ctx.beginPath();
      if (dash) ctx.setLineDash(dash);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const elapsed = now / 1000;

      const cam = camStateRef.current;
      const preset = CAMERA_PRESETS[targetCourtRef.current];
      const damp = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dt);

      cam.zoom = lerp(cam.zoom, preset.zoom, damp);
      cam.panU = lerp(cam.panU, preset.panU, damp);
      cam.panV = lerp(cam.panV, preset.panV, damp);
      cam.night = lerp(cam.night, nightModeRef.current ? 1 : 0, damp);
      cam.truss = lerp(cam.truss, showTrussRef.current ? 1 : 0, damp);

      const targetA = targetCourtRef.current === 'court-a' ? 1 : hoveredHalfRef.current === 'court-a' ? 0.5 : 0;
      const targetB = targetCourtRef.current === 'court-b' ? 1 : hoveredHalfRef.current === 'court-b' ? 0.5 : 0;
      cam.highlightA = lerp(cam.highlightA, targetA, damp);
      cam.highlightB = lerp(cam.highlightB, targetB, damp);

      cam.scale = Math.min(width / 172, height / 106);
      cam.cx = width * 0.5;
      cam.cy = height * 0.56;

      const P = (u: number, v: number, z = 0) => projectPoint(u, v, z, cam);
      const n = cam.night;

      // 1. Background canvas enclosure (Warm daylight architectural vs Deep floodlit evening)
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, mixColor([244, 243, 238], [15, 23, 42], n));
      bgGrad.addColorStop(1, mixColor([250, 249, 246], [24, 34, 54], n));
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural grid lines on studio floor
      ctx.save();
      ctx.strokeStyle = n > 0.5 ? 'rgba(148,163,184,0.06)' : 'rgba(17,24,39,0.035)';
      ctx.lineWidth = 1;
      for (let gx = -90; gx <= 90; gx += 18) {
        drawLine(P(gx, -50, -1.5), P(gx, 50, -1.5), ctx.strokeStyle, 1);
      }
      for (let gy = -50; gy <= 50; gy += 16) {
        drawLine(P(-90, gy, -1.5), P(90, gy, -1.5), ctx.strokeStyle, 1);
      }
      ctx.restore();

      // 2. Concrete Arena Slab & Plinth Depth
      const slabPad = 5.5;
      const slabZ = -2.4;
      const c1 = P(-55 - slabPad, -27.5 - slabPad, 0);
      const c2 = P(55 + slabPad, -27.5 - slabPad, 0);
      const c3 = P(55 + slabPad, 27.5 + slabPad, 0);
      const c4 = P(-55 - slabPad, 27.5 + slabPad, 0);
      const b3 = P(55 + slabPad, 27.5 + slabPad, slabZ);
      const b4 = P(-55 - slabPad, 27.5 + slabPad, slabZ);
      const b2 = P(55 + slabPad, -27.5 - slabPad, slabZ);

      // Soft ground contact shadow
      drawPoly(
        [
          P(-55 - slabPad - 2, -27.5 - slabPad, slabZ - 0.6),
          P(55 + slabPad + 2, -27.5 - slabPad, slabZ - 0.6),
          P(55 + slabPad + 3, 27.5 + slabPad + 2, slabZ - 0.6),
          P(-55 - slabPad, 27.5 + slabPad + 2, slabZ - 0.6),
        ],
        n > 0.5 ? 'rgba(2,6,23,0.55)' : 'rgba(17,24,39,0.08)'
      );

      // Plinth front-left & front-right faces
      drawPoly([c4, c3, b3, b4], mixColor([209, 213, 219], [30, 41, 59], n));
      drawPoly([c3, c2, b2, b3], mixColor([186, 192, 200], [20, 29, 44], n));
      // Slab top surface
      drawPoly(
        [c1, c2, c3, c4],
        mixColor([229, 231, 235], [51, 65, 85], n),
        mixColor([203, 213, 225], [71, 85, 105], n),
        1
      );

      // 3. Back Perimeter Netting Walls (u = -55 and v = -27.5) drawn behind turf furniture
      const wallH = 21;
      const drawNetWall = (
        u1: number,
        v1: number,
        u2: number,
        v2: number,
        alpha: number,
        posts: number
      ) => {
        const p00 = P(u1, v1, 0);
        const p10 = P(u2, v2, 0);
        const p11 = P(u2, v2, wallH);
        const p01 = P(u1, v1, wallH);

        drawPoly(
          [p00, p10, p11, p01],
          n > 0.5 ? `rgba(148,163,184,${alpha * 0.16})` : `rgba(21,128,61,${alpha * 0.05})`
        );

        // Netting mesh lines
        const netColor = n > 0.5 ? `rgba(203,213,225,${alpha * 0.25})` : `rgba(100,116,139,${alpha * 0.24})`;
        for (let h = 3.5; h < wallH; h += 3.5) {
          drawLine(P(u1, v1, h), P(u2, v2, h), netColor, 0.65);
        }
        for (let i = 1; i < posts * 3; i++) {
          const t = i / (posts * 3);
          const uu = lerp(u1, u2, t);
          const vv = lerp(v1, v2, t);
          drawLine(P(uu, vv, 0), P(uu, vv, wallH), netColor, 0.55);
        }

        // Steel perimeter stanchion posts & top rail
        const postColor = mixColor([107, 114, 128], [148, 163, 184], n);
        for (let i = 0; i <= posts; i++) {
          const t = i / posts;
          const uu = lerp(u1, u2, t);
          const vv = lerp(v1, v2, t);
          drawLine(P(uu, vv, 0), P(uu, vv, wallH), postColor, 1.4);
        }
        drawLine(p01, p11, postColor, 1.5);
      };

      drawNetWall(-55, -27.5, 55, -27.5, 0.85, 6);
      drawNetWall(-55, -27.5, -55, 27.5, 0.8, 3);

      // 4. Striped Artificial Turf Surface (12 stripes across 110 ft)
      const stripeCount = 12;
      const stripeW = 110 / stripeCount;
      for (let i = 0; i < stripeCount; i++) {
        const u0 = -55 + i * stripeW;
        const u1 = u0 + stripeW;
        const isLightStripe = i % 2 === 0;
        const dayCol: [number, number, number] = isLightStripe ? [34, 146, 75] : [27, 129, 64];
        const nightCol: [number, number, number] = isLightStripe ? [22, 126, 62] : [18, 108, 52];

        drawPoly(
          [P(u0, -27.5, 0), P(u1, -27.5, 0), P(u1, 27.5, 0), P(u0, 27.5, 0)],
          mixColor(dayCol, nightCol, n)
        );
      }

      // 5. Floodlight Pools in Night Mode OR Animated Daylight Skylight Sweep
      ctx.save();
      ctx.beginPath();
      const tCorners = [P(-55, -27.5, 0), P(55, -27.5, 0), P(55, 27.5, 0), P(-55, 27.5, 0)];
      tCorners.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.clip();

      // Animated ambient light sweep across the turf stripes
      const sweepOffset = reducedMotion ? 0 : ((elapsed * 16) % 180) - 90;
      const sp1 = P(sweepOffset - 16, -32, 0);
      const sp2 = P(sweepOffset + 16, -32, 0);
      const sp3 = P(sweepOffset + 4, 32, 0);
      const sp4 = P(sweepOffset - 28, 32, 0);
      const sweepGrad = ctx.createLinearGradient(sp1.x, sp1.y, sp2.x, sp2.y);
      const sweepAlpha = n > 0.5 ? 0.1 : 0.14;
      sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
      sweepGrad.addColorStop(0.5, `rgba(255,253,240,${sweepAlpha})`);
      sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
      drawPoly([sp1, sp2, sp3, sp4], sweepGrad);

      // Night Mode overhead LED floodlight pools on turf
      if (n > 0.02) {
        const lampCoords = [
          [-34, -12],
          [-34, 12],
          [0, -12],
          [0, 12],
          [34, -12],
          [34, 12],
        ];
        for (const [lu, lv] of lampCoords) {
          const center = P(lu, lv, 0);
          const rad = 28 * cam.scale * cam.zoom;
          const pool = ctx.createRadialGradient(center.x, center.y, 2, center.x, center.y, rad);
          pool.addColorStop(0, `rgba(220, 252, 231, ${0.34 * n})`);
          pool.addColorStop(0.55, `rgba(134, 239, 172, ${0.12 * n})`);
          pool.addColorStop(1, 'rgba(22, 163, 74, 0)');
          ctx.fillStyle = pool;
          ctx.beginPath();
          ctx.ellipse(center.x, center.y, rad, rad * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Interactive Highlight tint on Court A / Court B
      if (cam.highlightA > 0.02) {
        drawPoly(
          [P(-55, -27.5, 0), P(0, -27.5, 0), P(0, 27.5, 0), P(-55, 27.5, 0)],
          `rgba(220, 252, 231, ${0.22 * cam.highlightA})`
        );
      }
      if (cam.highlightB > 0.02) {
        drawPoly(
          [P(0, -27.5, 0), P(55, -27.5, 0), P(55, 27.5, 0), P(0, 27.5, 0)],
          `rgba(220, 252, 231, ${0.22 * cam.highlightB})`
        );
      }

      // 6. Crisp Chalk Field Markings
      const chalk = n > 0.5 ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.88)';
      drawPoly([P(-53, -25.5, 0), P(53, -25.5, 0), P(53, 25.5, 0), P(-53, 25.5, 0)], undefined, chalk, 1.6);
      // Center divider line (Court A | Court B)
      drawLine(P(0, -25.5, 0), P(0, 25.5, 0), chalk, 1.8);

      // Center circle (sampled polygon in isometric space)
      const circlePts: Array<{x: number; y: number}> = [];
      for (let a = 0; a < 36; a++) {
        const theta = (a / 36) * Math.PI * 2;
        circlePts.push(P(Math.cos(theta) * 9.5, Math.sin(theta) * 9.5, 0));
      }
      drawPoly(circlePts, undefined, chalk, 1.4);

      // Court B (5v5 Futsal) Penalty Area & Kick-off spot
      drawPoly([P(53, -13, 0), P(38, -13, 0), P(38, 13, 0), P(53, 13, 0)], undefined, chalk, 1.4);
      drawPoly([P(53, -7, 0), P(46.5, -7, 0), P(46.5, 7, 0), P(53, 7, 0)], undefined, chalk, 1.2);
      // Court A outer 7v7 box markings
      drawPoly([P(-53, -13, 0), P(-39, -13, 0), P(-39, 13, 0), P(-53, 13, 0)], undefined, 'rgba(255,255,255,0.45)', 1.1);

      // 7. Court A — Box Cricket Pitch Strip (centered at u = -27.5, v = 0)
      drawPoly(
        [P(-44, -4.6, 0), P(-11, -4.6, 0), P(-11, 4.6, 0), P(-44, 4.6, 0)],
        mixColor([194, 178, 128], [161, 147, 102], n),
        'rgba(255,255,255,0.75)',
        1
      );
      // Bowling & batting popping creases
      drawLine(P(-40.5, -5.6, 0), P(-40.5, 5.6, 0), chalk, 1.4);
      drawLine(P(-14.5, -5.6, 0), P(-14.5, 5.6, 0), chalk, 1.4);
      // Center line divider drop-curtain indicator
      drawLine(P(0, -27.5, 0), P(0, 27.5, 0), 'rgba(255,255,255,0.35)', 1, [4, 4]);

      ctx.restore();

      // Active Court crisp emerald focus frame
      if (targetCourtRef.current === 'court-a') {
        drawPoly(
          [P(-55, -27.5, 0.2), P(0, -27.5, 0.2), P(0, 27.5, 0.2), P(-55, 27.5, 0.2)],
          undefined,
          '#15803D',
          2.6
        );
      } else if (targetCourtRef.current === 'court-b') {
        drawPoly(
          [P(0, -27.5, 0.2), P(55, -27.5, 0.2), P(55, 27.5, 0.2), P(0, 27.5, 0.2)],
          undefined,
          '#15803D',
          2.6
        );
      } else if (hoveredHalfRef.current === 'court-a') {
        drawPoly(
          [P(-55, -27.5, 0.2), P(0, -27.5, 0.2), P(0, 27.5, 0.2), P(-55, 27.5, 0.2)],
          undefined,
          'rgba(255,255,255,0.85)',
          2
        );
      } else if (hoveredHalfRef.current === 'court-b') {
        drawPoly(
          [P(0, -27.5, 0.2), P(55, -27.5, 0.2), P(55, 27.5, 0.2), P(0, 27.5, 0.2)],
          undefined,
          'rgba(255,255,255,0.85)',
          2
        );
      }

      // 8. 3D Isometric Blue Cricket Stumps on Court A (both batting & bowling ends)
      const drawStumps = (uPos: number) => {
        const stumpColor = '#2563EB'; // Crisp Royal Blue stumps
        const bailColor = '#93C5FD';
        const offsets = [-1.2, 0, 1.2];
        const h = 4.2;
        offsets.forEach((dv) => {
          drawLine(P(uPos, dv, 0), P(uPos, dv, h), stumpColor, 2.2);
        });
        drawLine(P(uPos, -1.2, h), P(uPos, 1.2, h), bailColor, 1.5);
      };
      drawStumps(-42.2);
      drawStumps(-12.8);

      // 9. 3D Isometric Futsal Goalposts (Court B + Far Court A for Full 7v7)
      const drawGoalpost = (uFront: number, uBack: number) => {
        const gHalfW = 6.2;
        const gH = 6.8;
        const postCol = '#FFFFFF';
        const netCol = 'rgba(255,255,255,0.42)';

        // Back & side netting fill
        drawPoly(
          [P(uBack, -gHalfW, 0), P(uBack, gHalfW, 0), P(uBack, gHalfW, gH), P(uBack, -gHalfW, gH)],
          'rgba(255,255,255,0.12)',
          netCol,
          0.9
        );
        drawPoly(
          [P(uFront, -gHalfW, 0), P(uBack, -gHalfW, 0), P(uBack, -gHalfW, gH), P(uFront, -gHalfW, gH)],
          'rgba(255,255,255,0.1)',
          netCol,
          0.9
        );
        drawPoly(
          [P(uFront, gHalfW, 0), P(uBack, gHalfW, 0), P(uBack, gHalfW, gH), P(uFront, gHalfW, gH)],
          'rgba(255,255,255,0.1)',
          netCol,
          0.9
        );
        // Net grid lines
        for (let nv = -gHalfW + 2; nv < gHalfW; nv += 2.1) {
          drawLine(P(uBack, nv, 0), P(uBack, nv, gH), netCol, 0.7);
          drawLine(P(uFront, nv, gH), P(uBack, nv, gH), netCol, 0.7);
        }
        // Goal frame posts & crossbar
        drawLine(P(uFront, -gHalfW, 0), P(uFront, -gHalfW, gH), postCol, 2.4);
        drawLine(P(uFront, gHalfW, 0), P(uFront, gHalfW, gH), postCol, 2.4);
        drawLine(P(uFront, -gHalfW, gH), P(uFront, gHalfW, gH), postCol, 2.6);
      };

      drawGoalpost(53, 55.8);
      drawGoalpost(-53, -55.8);

      // Court B central divider futsal goal (subtle ground markers when split)
      if (targetCourtRef.current === 'court-b') {
        drawGoalpost(2, -0.8);
      }

      // 10. Front Boundary Netting (ultra-subtle translucent so turf remains razor sharp)
      drawNetWall(55, -27.5, 55, 27.5, 0.28, 3);
      drawNetWall(-55, 27.5, 55, 27.5, 0.24, 6);

      // 11. Overhead Steel Truss Roof Wireframe & LED High-Bay Fixtures
      if (cam.truss > 0.02) {
        ctx.save();
        ctx.globalAlpha = cam.truss;
        const trussCol = mixColor([75, 85, 99], [148, 163, 184], n);
        const trussSubCol = mixColor([156, 163, 175], [100, 116, 139], n);
        const bays = [-55, -33, -11, 11, 33, 55];
        const eaveZ = wallH;
        const apexZ = 31;

        // Longitudinal steel purlins
        const purlinVs = [-27.5, -13.75, 0, 13.75, 27.5];
        purlinVs.forEach((pv) => {
          const pz = eaveZ + (1 - Math.abs(pv) / 27.5) * (apexZ - eaveZ);
          drawLine(P(-55, pv, pz), P(55, pv, pz), trussSubCol, 1);
        });

        // Arched Warren trusses at each bay
        bays.forEach((bu) => {
          const leftEave = P(bu, -27.5, eaveZ);
          const rightEave = P(bu, 27.5, eaveZ);
          const apex = P(bu, 0, apexZ);

          // Top chord (gable roof)
          drawLine(leftEave, apex, trussCol, 1.5);
          drawLine(apex, rightEave, trussCol, 1.5);
          // Bottom tie chord
          drawLine(leftEave, rightEave, trussSubCol, 1.1);

          // Internal diagonal web members
          const webPts = [-18, -9, 0, 9, 18];
          webPts.forEach((wv) => {
            const topZ = eaveZ + (1 - Math.abs(wv) / 27.5) * (apexZ - eaveZ);
            drawLine(P(bu, wv, eaveZ), P(bu, wv, topZ), trussSubCol, 0.85);
          });
        });

        // Suspended LED Floodlight Fixtures
        const fixtureBays = [-33, 0, 33];
        fixtureBays.forEach((fu) => {
          [-12, 12].forEach((fv) => {
            const fp = P(fu, fv, eaveZ + 1.5);
            // Light cone beams in Night Mode
            if (n > 0.08) {
              const gLeft = P(fu - 12, fv - 10, 0);
              const gRight = P(fu + 12, fv + 10, 0);
              const coneGrad = ctx.createLinearGradient(fp.x, fp.y, (gLeft.x + gRight.x) / 2, (gLeft.y + gRight.y) / 2);
              coneGrad.addColorStop(0, `rgba(240, 253, 244, ${0.28 * n})`);
              coneGrad.addColorStop(1, 'rgba(240, 253, 244, 0)');
              drawPoly([fp, gLeft, gRight], coneGrad);
            }
            // Fixture housing
            ctx.fillStyle = n > 0.5 ? '#FEF9C3' : '#374151';
            ctx.beginPath();
            ctx.ellipse(fp.x, fp.y, 4.2, 2.2, 0, 0, Math.PI * 2);
            ctx.fill();
            if (n > 0.3) {
              ctx.fillStyle = `rgba(254, 249, 195, ${0.45 * n})`;
              ctx.beginPath();
              ctx.arc(fp.x, fp.y, 8, 0, Math.PI * 2);
              ctx.fill();
            }
          });
        });

        ctx.restore();
      }

      // 12. Floating Ambient Dust / Light Motes
      if (!reducedMotion) {
        particles.forEach((pt) => {
          const u = ((pt.u + elapsed * pt.speedU + 55) % 110) - 55;
          const v = pt.v + Math.sin(elapsed * 0.7 + pt.phase) * 2.2;
          const z = 4 + ((pt.z + Math.cos(elapsed * pt.speedZ + pt.phase) * 3) % 22);
          const pos = P(u, v, z);
          const alpha = 0.2 + 0.25 * Math.sin(elapsed * 1.4 + pt.phase);
          ctx.fillStyle =
            n > 0.5
              ? `rgba(220, 252, 231, ${Math.max(0.05, alpha)})`
              : `rgba(255, 255, 255, ${Math.max(0.08, alpha * 1.25)})`;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // 13. On-Turf Court Identifier Labels & Dimension Callouts
      const drawPitchTag = (u: number, v: number, title: string, subtitle: string, active: boolean, busy: boolean) => {
        const pt = P(u, v, 0.8);
        ctx.save();
        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        const tw = Math.max(ctx.measureText(title).width, ctx.measureText(subtitle).width) + 22;
        const boxH = 34;
        const rx = pt.x - tw / 2;
        const ry = pt.y - boxH / 2;

        ctx.fillStyle = active
          ? 'rgba(21, 128, 61, 0.94)'
          : n > 0.5
          ? 'rgba(15, 23, 42, 0.84)'
          : 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = active
          ? '#DCFCE7'
          : busy
          ? '#F59E0B'
          : n > 0.5
          ? 'rgba(148,163,184,0.35)'
          : 'rgba(229,231,235,0.95)';
        ctx.lineWidth = active ? 1.5 : 1;

        ctx.beginPath();
        ctx.roundRect(rx, ry, tw, boxH, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = active ? '#FFFFFF' : n > 0.5 ? '#F8FAFC' : '#111827';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, pt.x, ry + 12);

        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = active ? '#DCFCE7' : busy ? '#D97706' : n > 0.5 ? '#94A3B8' : '#4B5563';
        ctx.fillText(subtitle, pt.x, ry + 24);
        ctx.restore();
      };

      drawPitchTag(
        -27.5,
        15,
        'Court A · Cricket',
        occupancyRef.current.aBusy ? 'Occupied @ slot' : '55 × 55 ft',
        targetCourtRef.current === 'court-a',
        occupancyRef.current.aBusy
      );

      drawPitchTag(
        27.5,
        15,
        'Court B · Futsal',
        occupancyRef.current.bBusy ? 'Occupied @ slot' : '55 × 55 ft',
        targetCourtRef.current === 'court-b',
        occupancyRef.current.bBusy
      );

      // Architectural Dimension Callout Lines along outer slab
      const dimCol = n > 0.5 ? 'rgba(203, 213, 225, 0.72)' : 'rgba(75, 85, 99, 0.78)';
      const dimStart = targetCourtRef.current === 'court-b' ? 0 : -55;
      const dimEnd = targetCourtRef.current === 'court-a' ? 0 : 55;
      const dimLabel = targetCourtRef.current === 'full-ground' ? '110 ft' : '55 ft';

      const d1 = P(dimStart, 36.5, 0);
      const d2 = P(dimEnd, 36.5, 0);
      drawLine(d1, d2, dimCol, 1);
      drawLine(P(dimStart, 34.5, 0), P(dimStart, 38.5, 0), dimCol, 1);
      drawLine(P(dimEnd, 34.5, 0), P(dimEnd, 38.5, 0), dimCol, 1);

      ctx.save();
      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = dimCol;
      ctx.textAlign = 'center';
      ctx.fillText(dimLabel, (d1.x + d2.x) / 2, (d1.y + d2.y) / 2 + 12);

      // Width dimension callout (55 ft)
      const w1 = P(64, -27.5, 0);
      const w2 = P(64, 27.5, 0);
      drawLine(w1, w2, dimCol, 1);
      drawLine(P(62, -27.5, 0), P(66, -27.5, 0), dimCol, 1);
      drawLine(P(62, 27.5, 0), P(66, 27.5, 0), dimCol, 1);
      ctx.fillText('55 ft', (w1.x + w2.x) / 2 + 22, (w1.y + w2.y) / 2 + 4);
      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, []);

  const activeCourt = getCourtById(selectedCourt);

  const tabs: Array<{id: CourtId; label: string}> = [
    {id: 'full-ground', label: 'Full Ground (7v7)'},
    {id: 'court-a', label: 'Court A (Box Cricket)'},
    {id: 'court-b', label: 'Court B (5v5 Futsal)'},
  ];

  return (
    <section
      aria-label="Interactive 2.5D Turf Arena Viewer"
      className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden"
    >
      {/* Top Camera / Angle Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3 sm:px-5">
        <div
          className="inline-flex items-center gap-1 rounded-lg bg-[#FAF9F6] p-1 border border-[#E5E7EB] overflow-x-auto no-scrollbar max-w-full"
          role="tablist"
          aria-label="Arena camera view"
        >
          {tabs.map((tab) => {
            const isActive = selectedCourt === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectCourt(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#15803D] text-white'
                    : 'text-[#4B5563] hover:text-[#111827] hover:bg-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="font-mono text-xs font-medium text-[#4B5563] tabular-nums whitespace-nowrap">
          {activeCourt.dimensions_ft}
        </div>
      </div>

      {/* 2.5D Isometric Canvas Viewport */}
      <div
        ref={containerRef}
        className="relative h-[320px] sm:h-[400px] lg:h-[430px] w-full select-none"
      >
        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoveredHalf(null)}
          onClick={handleCanvasClick}
          className={`block h-full w-full ${hoveredHalf ? 'cursor-pointer' : 'cursor-default'}`}
          aria-label="Interactive isometric view of Tom & Jerry Sports Arena. Click Court A or Court B to switch courts."
        />

        {/* In-Canvas Lighting & Structural Truss Controls */}
        <div className="absolute top-3 right-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTruss((v) => !v)}
            aria-pressed={showTruss}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              nightMode
                ? showTruss
                  ? 'border-slate-500 bg-slate-800/90 text-white'
                  : 'border-slate-700 bg-slate-900/75 text-slate-300 hover:text-white'
                : showTruss
                ? 'border-[#15803D] bg-[#DCFCE7] text-[#15803D]'
                : 'border-[#E5E7EB] bg-white/95 text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            <span>Roof Truss</span>
          </button>

          <button
            type="button"
            onClick={() => setNightMode((v) => !v)}
            aria-pressed={nightMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              nightMode
                ? 'border-amber-400/50 bg-slate-800/95 text-amber-200 hover:bg-slate-700'
                : 'border-[#E5E7EB] bg-white/95 text-[#111827] hover:border-[#111827]'
            }`}
          >
            {nightMode ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            <span>{nightMode ? 'Floodlights On' : 'Daylight Mode'}</span>
          </button>
        </div>

        {/* Bottom-left subtle architectural legend inside viewport */}
        <div
          className={`pointer-events-none absolute bottom-3 left-3 text-[11px] font-medium ${
            nightMode ? 'text-slate-300' : 'text-[#4B5563]'
          }`}
        >
          Click directly on Court A or Court B to inspect &amp; book
        </div>
      </div>

      {/* Unboxed Clean Metadata Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#E5E7EB] bg-[#FAF9F6]/70 px-4 py-3 text-xs text-[#4B5563] sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#111827]">{activeCourt.name}</span>
          <span aria-hidden="true">·</span>
          <span>{activeCourt.sport_label}</span>
          <span aria-hidden="true">·</span>
          <span>{activeCourt.capacity}</span>
        </div>
        <div className="font-mono text-[11px] tabular-nums">
          Live @ {formatHourLabel(previewHour)}:{' '}
          <span className={courtAStatus.status === 'available' ? 'text-[#15803D] font-semibold' : 'text-[#B45309] font-semibold'}>
            A {courtAStatus.status === 'available' ? 'Open' : 'Busy'}
          </span>
          {' / '}
          <span className={courtBStatus.status === 'available' ? 'text-[#15803D] font-semibold' : 'text-[#B45309] font-semibold'}>
            B {courtBStatus.status === 'available' ? 'Open' : 'Busy'}
          </span>
        </div>
      </div>
    </section>
  );
};

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  TATA_TRUCK_META,
  TataTruckGraphic,
  type TataTruckModel,
} from './TataTruckGraphic';

interface SpeedometerBootLoaderProps {
  /** Set true once initial dashboard data (or onboarding fallback) is ready to reveal. */
  isReady: boolean;
  /** Called once the boom burst and PTS-A Panchagrah reveal finish exiting. */
  onComplete: () => void;
  /** Brand text displayed in the burst flash reveal. */
  brandText?: string;
}

type LoaderPhase = 'loading' | 'peak' | 'burst' | 'exit';

const CX = 180;
const CY = 180;
const START_ANGLE = -135; // 7:30 clock position
const END_ANGLE = 135; // 4:30 clock position
const SWEEP_DEG = END_ANGLE - START_ANGLE; // 270deg
const MAIN_ARC_R = 134;
const INNER_ARC_R = 104;
const LED_SEGMENTS = 20;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  length: number;
  angle: number;
  spin: number;
  alpha: number;
  decay: number;
  color: string;
  kind: 'spark' | 'shard' | 'orb';
}

const BURST_COLORS = [
  '#ffffff',
  '#93c5fd',
  '#3b82f6',
  '#38bdf8',
  '#1d4ed8',
  '#f59e0b',
  '#ef4444',
  '#e2e8f0',
];

function createBurstParticles(cx: number, cy: number, count: number): BurstParticle[] {
  const particles: BurstParticle[] = [];
  for (let i = 0; i < count; i++) {
    const theta = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.24;
    const isOrb = i % 9 === 0;
    const isShard = !isOrb && i % 3 === 0;
    const speed = isOrb
      ? 1.8 + Math.random() * 4.2
      : isShard
        ? 5.2 + Math.random() * 11.5
        : 7.5 + Math.random() * 15.5;
    const color = BURST_COLORS[i % BURST_COLORS.length];

    particles.push({
      x: cx + Math.cos(theta) * (isOrb ? 8 : 34 + Math.random() * 42),
      y: cy + Math.sin(theta) * (isOrb ? 8 : 34 + Math.random() * 42),
      vx: Math.cos(theta) * speed,
      vy: Math.sin(theta) * speed,
      size: isOrb ? 4 + Math.random() * 5 : isShard ? 3.5 + Math.random() * 5.5 : 1.6 + Math.random() * 2.1,
      length: isOrb ? 0 : isShard ? 8 + Math.random() * 14 : 18 + Math.random() * 34,
      angle: theta,
      spin: (Math.random() - 0.5) * 0.22,
      alpha: 0.9 + Math.random() * 0.1,
      decay: isOrb ? 0.02 + Math.random() * 0.015 : 0.014 + Math.random() * 0.016,
      color,
      kind: isOrb ? 'orb' : isShard ? 'shard' : 'spark',
    });
  }
  return particles;
}

export function SpeedometerBootLoader({
  isReady,
  onComplete,
  brandText = 'PTS-A Panchagrah',
}: SpeedometerBootLoaderProps) {
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<LoaderPhase>('loading');
  // Randomize which side/end LPT 3118 and Signa 2518 appear on each load
  const [truckOrder] = useState<[TataTruckModel, TataTruckModel]>(() =>
    Math.random() < 0.5 ? ['lpt3118', 'signa2518'] : ['signa2518', 'lpt3118']
  );
  const isReadyRef = useRef(isReady);
  const onCompleteRef = useRef(onComplete);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    isReadyRef.current = isReady;
  }, [isReady]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // Precompute static dial tracks, ticks, and labels
  const dialGeometry = useMemo(() => {
    const outerTrack = describeArc(CX, CY, MAIN_ARC_R, START_ANGLE, END_ANGLE);
    const innerTrack = describeArc(CX, CY, INNER_ARC_R, START_ANGLE, END_ANGLE);
    const redlineTrack = describeArc(
      CX,
      CY,
      MAIN_ARC_R + 10,
      START_ANGLE + SWEEP_DEG * 0.84,
      END_ANGLE
    );
    const blueZoneTrack = describeArc(
      CX,
      CY,
      MAIN_ARC_R + 10,
      START_ANGLE,
      START_ANGLE + SWEEP_DEG * 0.82
    );

    const outerArcLength = 2 * Math.PI * MAIN_ARC_R * (SWEEP_DEG / 360);
    const innerArcLength = 2 * Math.PI * INNER_ARC_R * (SWEEP_DEG / 360);

    const ticks: {
      value: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      isMajor: boolean;
      isMid: boolean;
      isRedline: boolean;
    }[] = [];

    for (let v = 0; v <= 100; v += 2) {
      const angle = START_ANGLE + (v / 100) * SWEEP_DEG;
      const isMajor = v % 10 === 0;
      const isMid = !isMajor && v % 5 === 0;
      const outerR = MAIN_ARC_R - 7;
      const innerR = isMajor ? outerR - 14 : isMid ? outerR - 10 : outerR - 6;
      const p1 = polarToCartesian(CX, CY, outerR, angle);
      const p2 = polarToCartesian(CX, CY, innerR, angle);
      ticks.push({
        value: v,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        isMajor,
        isMid,
        isRedline: v >= 84,
      });
    }

    const labels: { value: number; x: number; y: number }[] = [];
    for (let v = 0; v <= 100; v += 20) {
      const angle = START_ANGLE + (v / 100) * SWEEP_DEG;
      const pos = polarToCartesian(CX, CY, MAIN_ARC_R - 36, angle);
      labels.push({ value: v, x: pos.x, y: pos.y });
    }

    return {
      outerTrack,
      innerTrack,
      redlineTrack,
      blueZoneTrack,
      outerArcLength,
      innerArcLength,
      ticks,
      labels,
    };
  }, []);

  // Main progress animation synced with real data readiness
  useEffect(() => {
    reducedMotionRef.current =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let current = 0;
    let peakTriggered = false;

    const minSweepMs = reducedMotionRef.current ? 320 : 1250;

    const tick = (now: number) => {
      const dt = Math.min(64, now - lastTime) / 1000;
      lastTime = now;
      const elapsed = now - startTime;

      if (isReadyRef.current && elapsed >= minSweepMs * 0.45) {
        // Punch briskly to 100% once data is actually ready
        const remaining = 100 - current;
        const speed = Math.max(46, remaining * 6.8);
        current = Math.min(100, current + speed * dt);
        if (current >= 99.65 && elapsed >= minSweepMs) {
          current = 100;
        }
      } else {
        // Realistic ignition rev curve waiting for sheet fetch
        const ceiling = isReadyRef.current ? 99.2 : 91;
        if (current < 42) {
          current += (38 + current * 0.45) * dt;
        } else if (current < 76) {
          current += Math.max(11, (82 - current) * 0.85) * dt;
        } else if (current < ceiling) {
          current += Math.max(2.6, (ceiling - current) * 0.55) * dt;
        } else if (!isReadyRef.current) {
          // Subtle live breathing oscillation while waiting on network
          current = ceiling + Math.sin(now / 260) * 1.1;
        }
        current = Math.min(isReadyRef.current ? 99.4 : 92.4, current);
      }

      setProgress(current);

      if (current >= 100 && !peakTriggered) {
        peakTriggered = true;
        setPhase(reducedMotionRef.current ? 'exit' : 'peak');
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Choreographed phase chain: peak -> burst -> exit -> unmount
  useEffect(() => {
    if (phase === 'peak') {
      const t = window.setTimeout(() => setPhase('burst'), 190);
      return () => window.clearTimeout(t);
    }
    if (phase === 'burst') {
      const t = window.setTimeout(() => setPhase('exit'), 1120);
      return () => window.clearTimeout(t);
    }
    if (phase === 'exit') {
      const t = window.setTimeout(() => onCompleteRef.current(), reducedMotionRef.current ? 180 : 420);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [phase]);

  // High-DPI radial boom particle explosion on canvas when hitting burst phase
  useEffect(() => {
    if (phase !== 'burst' || reducedMotionRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width / 2;
    const cy = height / 2;
    const particles = createBurstParticles(cx, cy, width < 640 ? 78 : 112);

    let rafId = 0;
    const render = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.alpha <= 0.01) continue;
        alive++;

        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.962;
        p.vy *= 0.962;
        p.vy += 0.045;
        p.angle += p.spin;
        p.alpha -= p.decay;

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);

        if (p.kind === 'spark') {
          const grad = ctx.createLinearGradient(-p.length, 0, 0, 0);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(1, p.color);
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-p.length, 0);
          ctx.lineTo(0, 0);
          ctx.stroke();
        } else if (p.kind === 'shard') {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(-p.length * 0.5, 0);
          ctx.lineTo(0, -p.size * 0.6);
          ctx.lineTo(p.length * 0.5, 0);
          ctx.lineTo(0, p.size * 0.6);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = p.color;
          ctx.shadowBlur = 14;
          ctx.shadowColor = p.color;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (alive > 0) {
        rafId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [phase]);

  const clamped = Math.max(0, Math.min(100, progress));
  const displayPct = Math.round(clamped);
  const needleAngle = START_ANGLE + (clamped / 100) * SWEEP_DEG;

  const outerOffset = dialGeometry.outerArcLength * (1 - clamped / 100);
  const innerOffset = dialGeometry.innerArcLength * (1 - clamped / 100);
  const activeSegments = Math.round((clamped / 100) * LED_SEGMENTS);
  const isRedline = clamped >= 84;
  const isBursting = phase === 'burst' || phase === 'exit';
  const isPeak = phase === 'peak';

  // Smooth ease-out approach curve for converging TATA trucks
  const approach = 1 - Math.pow(1 - clamped / 100, 2.4);
  const truckOpacity = isBursting ? 0 : 0.25 + approach * 0.75;
  const truckScale = isPeak ? 1.02 : 0.9 + approach * 0.1;

  // Desktop horizontal travel (px outward from speedometer bezel)
  const leftTruckX = isBursting ? -260 : isPeak ? 8 : -(1 - approach) * 280;
  const rightTruckX = isBursting ? 260 : isPeak ? -8 : (1 - approach) * 280;

  // Mobile vertical travel (px outward above/below speedometer bezel)
  const topTruckY = isBursting ? -180 : isPeak ? 6 : -(1 - approach) * 140;
  const bottomTruckY = isBursting ? 180 : isPeak ? -6 : (1 - approach) * 140;

  const [firstTruck, secondTruck] = truckOrder;
  const firstMeta = TATA_TRUCK_META[firstTruck];
  const secondMeta = TATA_TRUCK_META[secondTruck];

  const gaugeWrapperClass = isPeak
    ? 'animate-speedo-peak'
    : isBursting
      ? 'animate-speedo-boom pointer-events-none'
      : '';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${brandText} ${displayPct}%`}
      className={`no-print fixed inset-0 z-50 flex items-center justify-center overflow-hidden speedo-backdrop-grid select-none ${
        phase === 'exit' ? 'animate-speedo-exit pointer-events-none' : ''
      }`}
    >
      {/* Ambient radial energy glow behind gauge */}
      <div
        aria-hidden="true"
        className="absolute w-[420px] h-[420px] sm:w-[540px] sm:h-[540px] rounded-full pointer-events-none transition-opacity duration-300"
        style={{
          background: isRedline
            ? 'radial-gradient(circle, rgba(239,68,68,0.22) 0%, rgba(37,99,235,0.14) 38%, transparent 72%)'
            : 'radial-gradient(circle, rgba(59,130,246,0.24) 0%, rgba(30,64,175,0.09) 42%, transparent 74%)',
          opacity: phase === 'burst' || phase === 'exit' ? 0.3 : 0.9,
        }}
      />

      {/* Full-screen radial canvas particle explosion */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Dual expanding shockwave rings & light flash at 100% burst */}
      {(phase === 'burst' || phase === 'exit') && (
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
          <div
            className="absolute left-1/2 top-1/2 w-56 h-56 rounded-full border-2 border-sky-200/90 animate-speedo-shockwave"
            style={{
              boxShadow: '0 0 38px rgba(147, 197, 253, 0.85), inset 0 0 24px rgba(59, 130, 246, 0.5)',
            }}
          />
          <div
            className="absolute left-1/2 top-1/2 w-52 h-52 rounded-full border border-amber-300/75 animate-speedo-shockwave-2"
            style={{
              boxShadow: '0 0 26px rgba(245, 158, 11, 0.65)',
            }}
          />
          <div
            className="absolute inset-0 animate-speedo-flash"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.92) 0%, rgba(147,197,253,0.45) 26%, rgba(30,64,175,0) 64%)',
            }}
          />
        </div>
      )}

      {/* Subtle horizontal highway axis on desktop connecting approaching trucks */}
      <div
        aria-hidden="true"
        className="hidden md:block absolute inset-x-0 top-1/2 translate-y-[40px] lg:translate-y-[46px] xl:translate-y-[53px] h-[1px] pointer-events-none transition-opacity duration-300"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(148,163,184,0.16) 18%, rgba(96,165,250,0.34) 50%, rgba(148,163,184,0.16) 82%, transparent 100%)',
          opacity: isBursting ? 0 : 0.9,
        }}
      />

      {/* Desktop Left TATA Truck (approaches horizontally toward speedometer) */}
      <div
        aria-hidden="true"
        className="hidden md:flex flex-col items-center absolute top-1/2 right-[calc(50%+172px)] lg:right-[calc(50%+192px)] w-[215px] lg:w-[290px] xl:w-[335px] pointer-events-none"
        style={{
          transform: `translate3d(${leftTruckX.toFixed(1)}px, -50%, 0) scale(${truckScale.toFixed(3)})`,
          opacity: truckOpacity,
          transition: isBursting
            ? 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1), opacity 380ms ease-out'
            : isPeak
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
        }}
      >
        <TataTruckGraphic model={firstTruck} progress={clamped} highBeam={isPeak} className="w-full" />
        <div className="absolute -bottom-5 inset-x-0 flex items-center justify-center gap-2 text-[11px] font-mono tracking-[0.18em]">
          <span className="text-slate-400">TATA</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={`font-semibold ${firstMeta.accentClass}`}>{firstMeta.name}</span>
        </div>
      </div>

      {/* Desktop Right TATA Truck (mirrored facing inward toward speedometer) */}
      <div
        aria-hidden="true"
        className="hidden md:flex flex-col items-center absolute top-1/2 left-[calc(50%+172px)] lg:left-[calc(50%+192px)] w-[215px] lg:w-[290px] xl:w-[335px] pointer-events-none"
        style={{
          transform: `translate3d(${rightTruckX.toFixed(1)}px, -50%, 0) scale(${truckScale.toFixed(3)})`,
          opacity: truckOpacity,
          transition: isBursting
            ? 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1), opacity 380ms ease-out'
            : isPeak
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
        }}
      >
        <TataTruckGraphic
          model={secondTruck}
          progress={clamped}
          facingLeft
          highBeam={isPeak}
          className="w-full"
        />
        <div className="absolute -bottom-5 inset-x-0 flex items-center justify-center gap-2 text-[11px] font-mono tracking-[0.18em]">
          <span className="text-slate-400">TATA</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className={`font-semibold ${secondMeta.accentClass}`}>{secondMeta.name}</span>
        </div>
      </div>

      {/* Subtle vertical axis on mobile connecting top & bottom trucks toward center */}
      <div
        aria-hidden="true"
        className="md:hidden absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] pointer-events-none transition-opacity duration-300"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, rgba(148,163,184,0.16) 18%, rgba(96,165,250,0.34) 50%, rgba(148,163,184,0.16) 82%, transparent 100%)',
          opacity: isBursting ? 0 : 0.85,
        }}
      />

      {/* Mobile Top TATA Truck (nose & headlight beam pointed straight DOWN toward speedometer center) */}
      <div
        aria-hidden="true"
        className="flex md:hidden items-center justify-center absolute left-1/2 bottom-[calc(50%+130px)] sm:bottom-[calc(50%+162px)] w-[166px] h-[166px] sm:w-[196px] sm:h-[196px] pointer-events-none"
        style={{
          transform: `translate3d(-50%, ${topTruckY.toFixed(1)}px, 0) scale(${truckScale.toFixed(3)})`,
          opacity: truckOpacity,
          transition: isBursting
            ? 'transform 500ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms ease-out'
            : isPeak
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
        }}
      >
        <div
          className="w-[166px] sm:w-[196px] shrink-0"
          style={{ transform: 'rotate(90deg)' }}
        >
          <TataTruckGraphic model={firstTruck} progress={clamped} highBeam={isPeak} className="w-full" />
        </div>
        <div className="absolute left-[calc(50%+40px)] sm:left-[calc(50%+48px)] top-1/2 -translate-y-1/2 flex flex-col items-start whitespace-nowrap font-mono leading-tight">
          <span className="text-[9px] tracking-[0.2em] text-slate-400">TATA</span>
          <span className={`text-[11px] font-semibold tracking-[0.12em] ${firstMeta.accentClass}`}>
            {firstMeta.name}
          </span>
        </div>
      </div>

      {/* Mobile Bottom TATA Truck (nose & headlight beam pointed straight UP toward speedometer center) */}
      <div
        aria-hidden="true"
        className="flex md:hidden items-center justify-center absolute left-1/2 top-[calc(50%+144px)] sm:top-[calc(50%+174px)] w-[166px] h-[166px] sm:w-[196px] sm:h-[196px] pointer-events-none"
        style={{
          transform: `translate3d(-50%, ${bottomTruckY.toFixed(1)}px, 0) scale(${truckScale.toFixed(3)})`,
          opacity: truckOpacity,
          transition: isBursting
            ? 'transform 500ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms ease-out'
            : isPeak
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
        }}
      >
        <div
          className="w-[166px] sm:w-[196px] shrink-0"
          style={{ transform: 'rotate(-90deg)' }}
        >
          <TataTruckGraphic model={secondTruck} progress={clamped} highBeam={isPeak} className="w-full" />
        </div>
        <div className="absolute right-[calc(50%+40px)] sm:right-[calc(50%+48px)] top-1/2 -translate-y-1/2 flex flex-col items-end whitespace-nowrap font-mono leading-tight">
          <span className="text-[9px] tracking-[0.2em] text-slate-400">TATA</span>
          <span className={`text-[11px] font-semibold tracking-[0.12em] ${secondMeta.accentClass}`}>
            {secondMeta.name}
          </span>
        </div>
      </div>

      {/* Digital-Analog Speedometer Cluster */}
      <div className={`relative flex flex-col items-center justify-center ${gaugeWrapperClass}`}>
        <div className="relative w-[248px] h-[248px] sm:w-[318px] sm:h-[318px] md:w-[348px] md:h-[348px]">
          <svg
            viewBox="0 0 360 360"
            className="w-full h-full drop-shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="speedo-bezel-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#64748b" />
                <stop offset="28%" stopColor="#1e293b" />
                <stop offset="52%" stopColor="#94a3b8" />
                <stop offset="78%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#475569" />
              </linearGradient>

              <radialGradient id="speedo-face-grad" cx="50%" cy="42%" r="60%">
                <stop offset="0%" stopColor="#162033" />
                <stop offset="68%" stopColor="#0b1120" />
                <stop offset="100%" stopColor="#04070d" />
              </radialGradient>

              <linearGradient id="speedo-arc-grad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#1d4ed8" />
                <stop offset="48%" stopColor="#3b82f6" />
                <stop offset="74%" stopColor="#38bdf8" />
                <stop offset="88%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#ef4444" />
              </linearGradient>

              <linearGradient id="speedo-needle-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="26%" stopColor="#fb923c" />
                <stop offset="100%" stopColor="#dc2626" />
              </linearGradient>

              <radialGradient id="speedo-hub-grad" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="45%" stopColor="#334155" />
                <stop offset="100%" stopColor="#090d16" />
              </radialGradient>

              <filter id="speedo-glow" x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="4.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <filter id="speedo-needle-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer machined aluminum bezel */}
            <circle
              cx={CX}
              cy={CY}
              r={172}
              fill="none"
              stroke="url(#speedo-bezel-grad)"
              strokeWidth="6"
            />
            <circle
              cx={CX}
              cy={CY}
              r={164}
              fill="url(#speedo-face-grad)"
              stroke="#1e293b"
              strokeWidth="1.5"
            />

            {/* Subtle top glass reflection arc */}
            <path
              d={describeArc(CX, CY, 155, -58, 58)}
              fill="none"
              stroke="rgba(226, 232, 240, 0.14)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />

            {/* Thin zone indicator ring (cobalt / redline) */}
            <path
              d={dialGeometry.blueZoneTrack}
              fill="none"
              stroke="rgba(59, 130, 246, 0.25)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d={dialGeometry.redlineTrack}
              fill="none"
              stroke={isRedline ? 'rgba(239, 68, 68, 0.9)' : 'rgba(239, 68, 68, 0.42)'}
              strokeWidth="3"
              strokeLinecap="round"
            />

            {/* Recessed main sweep track */}
            <path
              d={dialGeometry.outerTrack}
              fill="none"
              stroke="rgba(30, 41, 59, 0.85)"
              strokeWidth="11"
              strokeLinecap="round"
            />

            {/* Dynamic glowing sweep progress arc */}
            <path
              d={dialGeometry.outerTrack}
              fill="none"
              stroke="url(#speedo-arc-grad)"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={dialGeometry.outerArcLength}
              strokeDashoffset={outerOffset}
              opacity={clamped > 0.5 ? 1 : 0}
              filter="url(#speedo-glow)"
            />

            {/* Inner crisp telemetry accent ring */}
            <path
              d={dialGeometry.innerTrack}
              fill="none"
              stroke="rgba(51, 65, 85, 0.45)"
              strokeWidth="1.5"
              strokeDasharray={dialGeometry.innerArcLength}
            />
            <path
              d={dialGeometry.innerTrack}
              fill="none"
              stroke={isRedline ? '#f59e0b' : '#60a5fa'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={dialGeometry.innerArcLength}
              strokeDashoffset={innerOffset}
              opacity={clamped > 0.5 ? 0.75 : 0}
            />

            {/* 51 precision radial ticks */}
            {dialGeometry.ticks.map((t) => {
              const lit = t.value <= clamped;
              const stroke = lit
                ? t.isRedline
                  ? '#ef4444'
                  : t.isMajor
                    ? '#f8fafc'
                    : '#60a5fa'
                : t.isRedline
                  ? 'rgba(239, 68, 68, 0.36)'
                  : 'rgba(100, 116, 139, 0.42)';
              return (
                <line
                  key={t.value}
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke={stroke}
                  strokeWidth={t.isMajor ? 2.6 : t.isMid ? 1.8 : 1.15}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Numeric dial scale labels */}
            {dialGeometry.labels.map((l) => {
              const lit = l.value <= clamped + 2;
              const isEnd = l.value === 100;
              return (
                <text
                  key={l.value}
                  x={l.x}
                  y={l.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={lit ? (isEnd ? '#fca5a5' : '#f1f5f9') : 'rgba(148, 163, 184, 0.52)'}
                  fontSize="12"
                  fontWeight={lit ? '700' : '500'}
                  fontFamily="var(--font-mono)"
                  className="tabular-nums"
                >
                  {l.value}
                </text>
              );
            })}

            {/* Subtle engraved dial badge near top center */}
            <text
              x={CX}
              y={114}
              textAnchor="middle"
              fill="rgba(148, 163, 184, 0.72)"
              fontSize="10.5"
              fontWeight="600"
              letterSpacing="0.22em"
              fontFamily="var(--font-sans)"
            >
              PTS-A
            </text>

            {/* Tapered illuminated analog needle */}
            <g transform={`rotate(${needleAngle.toFixed(2)} ${CX} ${CY})`}>
              {/* Soft shadow copy */}
              <polygon
                points={`${CX},${CY - 122} ${CX + 4.5},${CY + 14} ${CX - 4.5},${CY + 14}`}
                fill="rgba(0,0,0,0.45)"
                transform="translate(2, 4)"
              />
              {/* Main needle blade */}
              <polygon
                points={`${CX},${CY - 122} ${CX + 4},${CY + 18} ${CX - 4},${CY + 18}`}
                fill="url(#speedo-needle-grad)"
                filter="url(#speedo-needle-glow)"
              />
              {/* Crisp white tip highlight */}
              <line
                x1={CX}
                y1={CY - 120}
                x2={CX}
                y2={CY - 82}
                stroke="#ffffff"
                strokeWidth="1.4"
                strokeLinecap="round"
                opacity="0.95"
              />
            </g>

            {/* Center machined hub cap */}
            <circle cx={CX} cy={CY} r={19} fill="url(#speedo-hub-grad)" stroke="#475569" strokeWidth="1.5" />
            <circle
              cx={CX}
              cy={CY}
              r={12}
              fill="#0b1120"
              stroke={isRedline ? '#ef4444' : '#3b82f6'}
              strokeWidth="1.8"
            />
            <circle cx={CX} cy={CY} r={4.5} fill={isRedline ? '#f87171' : '#93c5fd'} />
          </svg>

          {/* Integrated recessed digital readout window */}
          <div className="absolute inset-x-0 bottom-[18px] sm:bottom-[28px] md:bottom-[34px] flex flex-col items-center pointer-events-none">
            <div className="flex items-baseline gap-0.5 leading-none">
              <span
                className={`font-mono tabular-nums text-[36px] sm:text-[46px] md:text-[52px] font-bold tracking-tight transition-colors duration-150 ${
                  isRedline
                    ? 'text-white drop-shadow-[0_0_16px_rgba(239,68,68,0.65)]'
                    : 'text-slate-50 drop-shadow-[0_0_14px_rgba(59,130,246,0.55)]'
                }`}
              >
                {displayPct}
              </span>
              <span className="font-mono text-sm sm:text-base md:text-lg font-semibold text-slate-400">
                %
              </span>
            </div>

            {/* 20-segment digital LED throttle bar */}
            <div className="mt-2 sm:mt-2.5 flex items-center gap-[2.5px] sm:gap-[3px]" aria-hidden="true">
              {Array.from({ length: LED_SEGMENTS }).map((_, i) => {
                const active = i < activeSegments;
                const segColor =
                  i >= 16
                    ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.75)]'
                    : i >= 13
                      ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.65)]'
                      : i >= 8
                        ? 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.6)]'
                        : 'bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.6)]';
                return (
                  <span
                    key={i}
                    className={`w-[4px] sm:w-[5px] md:w-[6px] h-[4.5px] sm:h-[5px] rounded-[1.5px] transition-colors duration-75 ${
                      active ? segColor : 'bg-slate-800'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          {/* Quiet clean word below gauge */}
          <p className="absolute -bottom-6 md:-bottom-7 inset-x-0 text-center text-[11px] sm:text-xs font-medium tracking-[0.22em] text-slate-400">
            {phase === 'peak' ? 'READY' : 'LOADING'}
          </p>
        </div>
      </div>

      {/* Explosive Brand Glimpse Reveal — PTS-A Panchagrah */}
      {(phase === 'burst' || phase === 'exit') && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
          <div className="w-44 sm:w-64 h-[1.5px] bg-gradient-to-r from-transparent via-blue-400 to-transparent animate-speedo-rule mb-5" />
          <h1
            className="text-3xl sm:text-5xl md:text-6xl font-bold tracking-tight speedo-brand-metallic drop-shadow-[0_0_32px_rgba(59,130,246,0.45)]"
            style={{ textWrap: 'balance' }}
          >
            {brandText}
          </h1>
          <div className="w-32 sm:w-48 h-[1px] bg-gradient-to-r from-transparent via-slate-300/80 to-transparent animate-speedo-rule mt-5" />
          <p className="mt-3.5 text-xs sm:text-sm font-medium tracking-[0.28em] text-sky-200/85 animate-speedo-sub">
            Workshop Dashboard
          </p>
        </div>
      )}
    </div>
  );
}

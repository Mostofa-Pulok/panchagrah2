import { useId } from 'react';

export type TataTruckModel = 'lpt3118' | 'signa2518';

interface TataTruckGraphicProps {
  model: TataTruckModel;
  /** Progress percentage 0..100 driving wheel spin and headlight intensity. */
  progress: number;
  /** Mirror horizontally so the truck faces left instead of right. */
  facingLeft?: boolean;
  /** Intensify headlights during peak/ready lock. */
  highBeam?: boolean;
  className?: string;
}

export const TATA_TRUCK_META: Record<
  TataTruckModel,
  { name: string; subtitle: string; accentClass: string }
> = {
  lpt3118: {
    name: 'LPT 3118',
    subtitle: 'TATA Cargo',
    accentClass: 'text-amber-300/90',
  },
  signa2518: {
    name: 'Signa 2518',
    subtitle: 'TATA Heavy',
    accentClass: 'text-sky-300/90',
  },
};

function Wheel({
  cx,
  cy,
  r,
  rotation,
  rimColor,
  hubColor,
}: {
  cx: number;
  cy: number;
  r: number;
  rotation: number;
  rimColor: string;
  hubColor: string;
}) {
  return (
    <g>
      {/* Tire shadow */}
      <ellipse cx={cx} cy={cy + r + 1.5} rx={r * 1.05} ry="3" fill="rgba(0,0,0,0.65)" />
      {/* Outer rubber tire */}
      <circle cx={cx} cy={cy} r={r} fill="#0b0f17" stroke="#1e293b" strokeWidth="1.4" />
      <circle cx={cx} cy={cy} r={r * 0.82} fill="none" stroke="#334155" strokeWidth="0.9" strokeDasharray="3 2.5" />
      {/* Steel wheel rim */}
      <circle cx={cx} cy={cy} r={r * 0.62} fill={rimColor} stroke="#0f172a" strokeWidth="1" />
      {/* Rotating lug bolts & spoke cross so spin is clearly visible */}
      <g transform={`rotate(${rotation.toFixed(1)} ${cx} ${cy})`}>
        <line
          x1={cx - r * 0.44}
          y1={cy}
          x2={cx + r * 0.44}
          y2={cy}
          stroke="#1e293b"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1={cx}
          y1={cy - r * 0.44}
          x2={cx}
          y2={cy + r * 0.44}
          stroke="#1e293b"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy - r * 0.34} r="1.4" fill="#f8fafc" opacity="0.7" />
        <circle cx={cx} cy={cy + r * 0.34} r="1.4" fill="#f8fafc" opacity="0.5" />
        <circle cx={cx - r * 0.34} cy={cy} r="1.4" fill="#f8fafc" opacity="0.55" />
        <circle cx={cx + r * 0.34} cy={cy} r="1.4" fill="#f8fafc" opacity="0.55" />
      </g>
      {/* Center axle hub */}
      <circle cx={cx} cy={cy} r={r * 0.25} fill={hubColor} stroke="#0f172a" strokeWidth="0.8" />
    </g>
  );
}

/**
 * Side-profile precision vector illustrations for TATA LPT 3118 and TATA Signa 2518.
 * Designed natively for the dark brushed-slate instrument splash stage with transparent edges,
 * live rotating wheels, and dynamic volumetric headlight beams facing the speedometer.
 */
export function TataTruckGraphic({
  model,
  progress,
  facingLeft = false,
  highBeam = false,
  className = '',
}: TataTruckGraphicProps) {
  const uid = useId().replace(/:/g, '');
  const clamped = Math.max(0, Math.min(100, progress));
  const wheelRotation = clamped * 16;
  const beamOpacity = highBeam ? 0.92 : 0.28 + (clamped / 100) * 0.52;

  return (
    <div
      className={`pointer-events-none select-none ${className}`}
      style={{ transform: facingLeft ? 'scaleX(-1)' : undefined }}
      aria-hidden="true"
    >
      {model === 'lpt3118' ? (
        <svg viewBox="0 0 430 156" className="w-full h-auto overflow-visible">
          <defs>
            <linearGradient id={`lpt-cab-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f59e0b" />
              <stop offset="48%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#92400e" />
            </linearGradient>
            <linearGradient id={`lpt-body-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="45%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
            <linearGradient id={`lpt-glass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.65" />
              <stop offset="45%" stopColor="#1e3a5f" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#0b1120" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id={`lpt-beam-${uid}`} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#fef08a" stopOpacity={beamOpacity} />
              <stop offset="42%" stopColor="#fbbf24" stopOpacity={beamOpacity * 0.4} />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`lpt-ground-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0" />
              <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#fef08a" stopOpacity="0.5" />
            </linearGradient>
          </defs>

          {/* Subtle motion ground line */}
          <line x1="0" y1="143" x2="365" y2="143" stroke={`url(#lpt-ground-${uid})`} strokeWidth="1.5" />

          {/* Dynamic halogen headlight volumetric cone toward speedometer */}
          <polygon
            points="335,102 428,68 428,136 335,118"
            fill={`url(#lpt-beam-${uid})`}
          />

          {/* Heavy chassis rail */}
          <rect x="20" y="109" width="310" height="11" rx="2" fill="#0f172a" stroke="#334155" strokeWidth="1" />

          {/* Fuel tank & air reservoir tanks */}
          <rect x="190" y="113" width="44" height="15" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
          <line x1="201" y1="113" x2="201" y2="128" stroke="#64748b" strokeWidth="1" />
          <line x1="223" y1="113" x2="223" y2="128" stroke="#64748b" strokeWidth="1" />

          {/* Long classic LPT 3118 cargo body */}
          <rect
            x="16"
            y="34"
            width="224"
            height="74"
            rx="2.5"
            fill={`url(#lpt-body-${uid})`}
            stroke="#475569"
            strokeWidth="1.2"
          />
          {/* Top crown/tarpaulin rail */}
          <path
            d="M 18 34 L 28 24 L 228 24 L 239 34"
            fill="#1e293b"
            stroke="#64748b"
            strokeWidth="1"
          />
          {/* Distinctive LPT amber & cream livery stripe */}
          <rect x="17" y="74" width="222" height="8" fill="#d97706" opacity="0.88" />
          <rect x="17" y="83" width="222" height="2.5" fill="#fef3c7" opacity="0.55" />

          {/* Vertical cargo side ribs */}
          {[42, 68, 94, 120, 146, 172, 198, 224].map((x) => (
            <line
              key={x}
              x1={x}
              y1="35"
              x2={x}
              y2="107"
              stroke="rgba(148,163,184,0.22)"
              strokeWidth="1.2"
            />
          ))}
          {/* Subtle rear marker light */}
          <rect x="13" y="99" width="4" height="8" rx="1" fill="#ef4444" />
          <rect x="13" y="38" width="3" height="6" rx="1" fill="#f59e0b" />

          {/* Classic upright boxy TATA LPT 3118 Cabin */}
          <path
            d="M 244 109 L 244 42 Q 244 33 254 33 L 312 33 Q 322 33 326 44 L 333 74 L 334 109 Z"
            fill={`url(#lpt-cab-${uid})`}
            stroke="#fde68a"
            strokeWidth="0.9"
          />
          {/* Iconic cab crown visor */}
          <path d="M 314 33 L 332 38 L 328 45 L 316 41 Z" fill="#78350f" />
          {/* Roof amber marker light */}
          <rect x="296" y="29" width="9" height="4" rx="1.5" fill="#fef08a" />

          {/* Front flat LPT windshield & side door window */}
          <path
            d="M 294 42 L 318 42 Q 322 42 324 50 L 328 69 L 294 69 Z"
            fill={`url(#lpt-glass-${uid})`}
            stroke="#0f172a"
            strokeWidth="1.2"
          />
          <rect
            x="253"
            y="43"
            width="35"
            height="26"
            rx="2"
            fill={`url(#lpt-glass-${uid})`}
            stroke="#0f172a"
            strokeWidth="1.2"
          />
          {/* Side mirror bracket */}
          <rect x="331" y="47" width="4.5" height="17" rx="1.5" fill="#0f172a" stroke="#64748b" strokeWidth="0.7" />
          <line x1="323" y1="49" x2="331" y2="49" stroke="#94a3b8" strokeWidth="1" />

          {/* Door seam & handle */}
          <path d="M 248 39 L 248 106 L 292 106 L 292 38" fill="none" stroke="rgba(120,53,15,0.65)" strokeWidth="1" />
          <rect x="255" y="79" width="11" height="3" rx="1" fill="#0f172a" />

          {/* White-ivory waist accent band on cab */}
          <rect x="245" y="74" width="87" height="5" fill="#fef3c7" opacity="0.5" />

          {/* LPT chrome slat grille & TATA nose badge */}
          <rect x="325" y="79" width="9" height="19" rx="1.2" fill="#0f172a" stroke="#94a3b8" strokeWidth="0.8" />
          <line x1="326" y1="84" x2="333" y2="84" stroke="#cbd5e1" strokeWidth="1" />
          <line x1="326" y1="89" x2="333" y2="89" stroke="#cbd5e1" strokeWidth="1" />
          <line x1="326" y1="94" x2="333" y2="94" stroke="#cbd5e1" strokeWidth="1" />

          {/* Heavy front steel bumper & twin bright headlamps */}
          <path d="M 314 103 L 339 103 L 339 119 L 312 119 Z" fill="#1e293b" stroke="#64748b" strokeWidth="1" />
          <rect x="332" y="106" width="6.5" height="9" rx="1.5" fill="#fef9c3" />
          <rect x="334" y="107.5" width="4" height="6" rx="1" fill="#ffffff" />

          {/* Rear & front wheel-arch fenders */}
          <path d="M 27 124 A 24 24 0 0 1 75 124" fill="none" stroke="#475569" strokeWidth="2.6" />
          <path d="M 79 124 A 24 24 0 0 1 127 124" fill="none" stroke="#475569" strokeWidth="2.6" />
          <path d="M 131 124 A 24 24 0 0 1 179 124" fill="none" stroke="#475569" strokeWidth="2.6" />
          <path d="M 263 124 A 24 24 0 0 1 311 124" fill="none" stroke="#78350f" strokeWidth="3" />

          {/* Authentic LPT 3118 4-axle heavy multi-axle stance */}
          <Wheel cx={51} cy={124} r={19} rotation={wheelRotation} rimColor="#94a3b8" hubColor="#d97706" />
          <Wheel cx={103} cy={124} r={19} rotation={wheelRotation} rimColor="#94a3b8" hubColor="#d97706" />
          <Wheel cx={155} cy={124} r={19} rotation={wheelRotation} rimColor="#64748b" hubColor="#b45309" />
          <Wheel cx={287} cy={124} r={19} rotation={wheelRotation} rimColor="#cbd5e1" hubColor="#f59e0b" />
        </svg>
      ) : (
        <svg viewBox="0 0 430 156" className="w-full h-auto overflow-visible">
          <defs>
            <linearGradient id={`sig-cab-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="48%" stopColor="#1d4ed8" />
              <stop offset="100%" stopColor="#1e3a8a" />
            </linearGradient>
            <linearGradient id={`sig-body-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#3b4d6b" />
              <stop offset="45%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
            <linearGradient id={`sig-glass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.72" />
              <stop offset="45%" stopColor="#0c4a6e" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0.98" />
            </linearGradient>
            <linearGradient id={`sig-beam-${uid}`} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity={beamOpacity} />
              <stop offset="40%" stopColor="#38bdf8" stopOpacity={beamOpacity * 0.44} />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`sig-ground-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0" />
              <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0.58" />
            </linearGradient>
          </defs>

          {/* Subtle motion ground line */}
          <line x1="0" y1="143" x2="365" y2="143" stroke={`url(#sig-ground-${uid})`} strokeWidth="1.5" />

          {/* Sharp LED projector headlight cone toward speedometer */}
          <polygon
            points="338,100 428,66 428,134 338,116"
            fill={`url(#sig-beam-${uid})`}
          />

          {/* Chassis rail frame */}
          <rect x="26" y="109" width="308" height="11" rx="2" fill="#0f172a" stroke="#334155" strokeWidth="1" />

          {/* Exhaust stack behind Signa cab */}
          <rect x="234" y="34" width="6" height="72" rx="2" fill="#64748b" stroke="#0f172a" strokeWidth="0.9" />
          <path d="M 234 34 Q 234 25 225 25" fill="none" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />

          {/* Heavy Signa 2518 ribbed steel tipper/cargo body */}
          <path
            d="M 24 38 L 226 38 L 226 108 L 36 108 Q 28 108 24 98 Z"
            fill={`url(#sig-body-${uid})`}
            stroke="#64748b"
            strokeWidth="1.2"
          />
          {/* Sloped Signa headboard shield extending over gap */}
          <path
            d="M 218 38 L 234 26 L 239 29 L 226 43 Z"
            fill="#334155"
            stroke="#94a3b8"
            strokeWidth="0.9"
          />
          {/* Diagonal steel structural ribs */}
          {[56, 90, 124, 158, 192].map((x) => (
            <line
              key={x}
              x1={x}
              y1="39"
              x2={x}
              y2="107"
              stroke="rgba(148,163,184,0.28)"
              strokeWidth="2.2"
            />
          ))}
          {/* Modern cobalt & ice-blue reflective accent band */}
          <rect x="29" y="88" width="196" height="6" fill="#2563eb" opacity="0.9" />
          <rect x="29" y="95" width="196" height="2" fill="#bae6fd" opacity="0.6" />
          <rect x="23" y="96" width="4" height="8" rx="1" fill="#ef4444" />

          {/* Side fuel & DEF tank assembly */}
          <rect x="176" y="113" width="54" height="16" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
          <rect x="181" y="116" width="14" height="10" rx="1.5" fill="#0f172a" />
          <line x1="205" y1="113" x2="205" y2="129" stroke="#94a3b8" strokeWidth="1.1" />

          {/* Modern Aerodynamic TATA Signa 2518 Cabin */}
          <path
            d="M 243 109 L 243 44 Q 243 29 260 27 L 304 26 Q 319 26 328 45 L 338 74 L 339 109 Z"
            fill={`url(#sig-cab-${uid})`}
            stroke="#93c5fd"
            strokeWidth="1"
          />
          {/* Aerodynamic roof fairing deflector */}
          <path
            d="M 244 36 Q 252 15 288 16 L 306 26 L 246 31 Z"
            fill="#1e40af"
            stroke="#60a5fa"
            strokeWidth="0.9"
          />
          {/* Sleek top LED clearance lamp */}
          <rect x="303" y="25" width="10" height="3.2" rx="1.2" fill="#bae6fd" />

          {/* Raked panoramic Signa windshield */}
          <path
            d="M 299 37 L 319 37 Q 325 37 328 47 L 333 67 L 299 67 Z"
            fill={`url(#sig-glass-${uid})`}
            stroke="#020617"
            strokeWidth="1.3"
          />
          {/* Chiseled Signa stepped side window */}
          <path
            d="M 253 40 L 291 40 L 291 67 L 263 67 L 253 59 Z"
            fill={`url(#sig-glass-${uid})`}
            stroke="#020617"
            strokeWidth="1.3"
          />
          {/* Aerodynamic dual-arm mirror */}
          <rect x="334" y="42" width="5.5" height="21" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="0.8" />
          <line x1="325" y1="45" x2="334" y2="45" stroke="#cbd5e1" strokeWidth="1" />

          {/* Modern sculpted cab character crease */}
          <path d="M 247 73 L 325 76 L 336 74" fill="none" stroke="#93c5fd" strokeWidth="1.2" opacity="0.7" />
          <rect x="256" y="79" width="13" height="3.2" rx="1.5" fill="#0f172a" />

          {/* Bold Signa black honeycomb front grille fascia */}
          <path
            d="M 326 75 L 338 75 L 340 101 L 326 101 Z"
            fill="#020617"
            stroke="#475569"
            strokeWidth="0.9"
          />
          <line x1="328" y1="81" x2="337" y2="81" stroke="#38bdf8" strokeWidth="1.4" />
          <line x1="328" y1="87" x2="338" y2="87" stroke="#64748b" strokeWidth="1" />
          <line x1="328" y1="93" x2="338" y2="93" stroke="#64748b" strokeWidth="1" />

          {/* Sculpted heavy Signa aero bumper + sharp angled LED DRL headlamp */}
          <path
            d="M 314 101 L 342 101 L 341 120 L 311 120 Z"
            fill="#0f172a"
            stroke="#64748b"
            strokeWidth="1"
          />
          <path
            d="M 332 104 L 340 103 L 340 112 L 332 113 Z"
            fill="#e0f2fe"
          />
          <line x1="331" y1="104" x2="340" y2="103" stroke="#38bdf8" strokeWidth="1.5" />

          {/* Heavy wheel-arch fenders */}
          <path d="M 48 124 A 24 24 0 0 1 96 124" fill="none" stroke="#475569" strokeWidth="2.8" />
          <path d="M 102 124 A 24 24 0 0 1 150 124" fill="none" stroke="#475569" strokeWidth="2.8" />
          <path d="M 263 124 A 24 24 0 0 1 311 124" fill="none" stroke="#2563eb" strokeWidth="3.2" />

          {/* Authentic Signa 2518 6x4 (10-wheeler) heavy stance */}
          <Wheel cx={72} cy={124} r={19} rotation={wheelRotation} rimColor="#94a3b8" hubColor="#2563eb" />
          <Wheel cx={126} cy={124} r={19} rotation={wheelRotation} rimColor="#94a3b8" hubColor="#2563eb" />
          <Wheel cx={287} cy={124} r={19} rotation={wheelRotation} rimColor="#cbd5e1" hubColor="#38bdf8" />
        </svg>
      )}
    </div>
  );
}

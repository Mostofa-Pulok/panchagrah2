interface HeaderExcavatorDioramaProps {
  /** 'sand' sits left of Scrap Count (truck leaves left). 'stone' sits right of Item Codes (truck leaves right). */
  variant: 'sand' | 'stone';
}

/**
 * Miniature Bangladeshi construction loading diorama embedded inside the header bar whitespace.
 * - Left ('sand'): Big golden sand mound, yellow-teal excavator scooping sand, festive red/yellow BD truck driving off left and returning empty.
 * - Right ('stone'): Big crushed river-stone mound, orange-blue excavator scooping stone, festive green/saffron BD truck driving off right and returning empty.
 * Pure compositor CSS animations (transform/opacity) — lightweight, zero JS timers, crisp at any DPR.
 */
export function HeaderExcavatorDiorama({ variant }: HeaderExcavatorDioramaProps) {
  const isSand = variant === 'sand';
  const uid = isSand ? 'bd-sand' : 'bd-stone';

  return (
    <div
      aria-hidden="true"
      className="no-print hidden lg:flex flex-1 min-w-[140px] max-w-[360px] h-14 items-end overflow-visible pointer-events-none select-none relative z-20"
      style={{
        // Mirror the right ('stone') diorama so the excavator always sits near the center nav
        // and the loaded truck drives all the way over the outer edge of the header.
        transform: isSand ? undefined : 'scaleX(-1)',
      }}
    >
      <svg
        viewBox="0 -10 260 64"
        preserveAspectRatio="xMaxYMax meet"
        className="w-full h-[54px] overflow-visible"
      >
        <defs>
          {/* Sand & Stone Mound Gradients */}
          {isSand ? (
            <>
              <linearGradient id={`${uid}-pile`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#e7d5b8" />
                <stop offset="48%" stopColor="#c9ab7e" />
                <stop offset="100%" stopColor="#9e7e56" />
              </linearGradient>
              <linearGradient id={`${uid}-pile-dark`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#9c7c52" />
                <stop offset="100%" stopColor="#6f5637" />
              </linearGradient>
            </>
          ) : (
            <>
              <linearGradient id={`${uid}-pile`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="50%" stopColor="#64748b" />
                <stop offset="100%" stopColor="#334155" />
              </linearGradient>
              <linearGradient id={`${uid}-pile-dark`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#475569" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
            </>
          )}

          {/* Excavator Cab Gradients */}
          <linearGradient id={`${uid}-exc`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={isSand ? '#facc15' : '#fb923c'} />
            <stop offset="100%" stopColor={isSand ? '#ca8a04' : '#c2410c'} />
          </linearGradient>

          {/* Festive Bangladeshi Truck Body Gradients */}
          <linearGradient id={`${uid}-cab`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={isSand ? '#ef4444' : '#10b981'} />
            <stop offset="100%" stopColor={isSand ? '#991b1b' : '#047857'} />
          </linearGradient>
          <linearGradient id={`${uid}-bed`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={isSand ? '#1d4ed8' : '#7e22ce'} />
            <stop offset="100%" stopColor={isSand ? '#1e3a8a' : '#581c87'} />
          </linearGradient>
        </defs>

        {/* Ground Road Surface extending all the way past the screen edges */}
        <line x1="-580" y1="51.5" x2="260" y2="51.5" stroke="#cbd5e1" strokeWidth="1.5" />
        <line
          x1="-580"
          y1="52.8"
          x2="260"
          y2="52.8"
          stroke="#94a3b8"
          strokeWidth="0.6"
          strokeDasharray="6 6"
        />

        {/* BIG MATERIAL MOUND (Right side near Excavator) */}
        <g>
          {/* Rear shoulder mound for abundant volume ("stup") */}
          <path
            d="M 196 51.5 Q 214 26 232 23 Q 248 25 259 51.5 Z"
            fill={`url(#${uid}-pile-dark)`}
          />
          {/* Main towering foreground mound */}
          <path
            d="M 205 51.5 Q 222 14 238 14 Q 251 14 260 44 L 260 51.5 Z"
            fill={`url(#${uid}-pile)`}
          />
          {/* Material texture details: Sand grains vs. Crushed Stone facets */}
          {isSand ? (
            <g opacity="0.8">
              <circle cx="226" cy="27" r="1.2" fill="#f3e9d8" />
              <circle cx="235" cy="21" r="1.3" fill="#e5d3b3" />
              <circle cx="243" cy="30" r="1.2" fill="#7d613f" />
              <circle cx="220" cy="39" r="1.1" fill="#efe2cb" />
              <circle cx="231" cy="36" r="1.2" fill="#8b6c46" />
              <circle cx="246" cy="41" r="1.2" fill="#e7d5b8" />
              <circle cx="238" cy="45" r="1" fill="#6f5637" />
              <circle cx="216" cy="47" r="1.1" fill="#f3e9d8" />
              <circle cx="252" cy="46" r="1.1" fill="#6b5031" />
              <path d="M 229 19 Q 238 15 245 24" fill="none" stroke="#f5ecdd" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
            </g>
          ) : (
            <g>
              <polygon points="227,26 233,22 238,26 234,30" fill="#e2e8f0" opacity="0.85" />
              <polygon points="236,18 242,17 245,22 238,23" fill="#f1f5f9" opacity="0.78" />
              <polygon points="219,35 226,31 230,36 223,40" fill="#94a3b8" />
              <polygon points="231,34 238,31 242,37 234,39" fill="#1e293b" opacity="0.65" />
              <polygon points="243,31 250,29 253,35 246,37" fill="#cbd5e1" opacity="0.8" />
              <polygon points="222,44 229,42 232,48 224,49" fill="#475569" />
              <polygon points="236,43 243,41 247,47 239,49" fill="#e2e8f0" opacity="0.7" />
              <polygon points="248,43 255,41 257,47 250,48" fill="#1e293b" opacity="0.65" />
            </g>
          )}
        </g>

        {/* ANIMATED BANGLADESHI TRUCK (drives in empty from left, fills up, drives out fading left) */}
        <g className={isSand ? 'bd-truck-cycle' : 'bd-truck-cycle-stone'}>
          {/* Dynamic rising heap INSIDE the truck bed as excavator pours */}
          <g className={isSand ? 'bd-cargo-fill' : 'bd-cargo-fill-stone'} style={{ transformOrigin: '104px 37px' }}>
            <path
              d="M 86 35 Q 99 20 112 22 Q 123 23 131 35 Z"
              fill={`url(#${uid}-pile)`}
            />
            {isSand ? (
              <g>
                <circle cx="101" cy="27" r="1.1" fill="#f3e9d8" />
                <circle cx="111" cy="25" r="1" fill="#7d613f" />
                <circle cx="119" cy="30" r="1" fill="#e5d3b3" />
              </g>
            ) : (
              <g>
                <polygon points="97,28 103,24 107,28 102,31" fill="#e2e8f0" opacity="0.85" />
                <polygon points="108,26 114,24 118,29 111,31" fill="#334155" opacity="0.75" />
                <polygon points="117,30 123,28 126,33 119,34" fill="#cbd5e1" opacity="0.8" />
              </g>
            )}
          </g>

          {/* Chassis frame */}
          <rect x="64" y="42" width="70" height="4.2" rx="1" fill="#1e293b" />

          {/* Colorful Bangladeshi painted cargo box */}
          <rect
            x="84"
            y="26"
            width="50"
            height="16.5"
            rx="1.2"
            fill={`url(#${uid}-bed)`}
            stroke={isSand ? '#facc15' : '#fbbf24'}
            strokeWidth="0.9"
          />
          {/* Ornate yellow & emerald Bangladeshi folk stripes on truck body */}
          <rect x="84.5" y="31.5" width="49" height="2.4" fill="#facc15" />
          <rect x="84.5" y="35.5" width="49" height="2" fill={isSand ? '#10b981' : '#f43f5e'} />
          {/* Decorative folk paint dots along side rail */}
          {[89, 95, 101, 107, 113, 119, 125, 130].map((dx) => (
            <circle key={dx} cx={dx} cy="28.7" r="1.05" fill="#fef08a" />
          ))}
          {[92, 102, 112, 122].map((vx) => (
            <line key={vx} x1={vx} y1="26" x2={vx} y2="42.5" stroke="rgba(255,255,255,0.28)" strokeWidth="0.7" />
          ))}

          {/* Festive painted Bangladeshi truck cab (facing LEFT toward exit) */}
          <path
            d="M 83 42.5 L 83 25 Q 83 22 79 22 L 69 22 Q 65 22 63 27 L 61 33 L 61 42.5 Z"
            fill={`url(#${uid}-cab)`}
            stroke="#facc15"
            strokeWidth="0.85"
          />
          {/* Iconic decorative crown ("taj") painted above BD truck windshield */}
          <path
            d="M 65 22 L 68 18 L 76 18 L 79 22 Z"
            fill={isSand ? '#facc15' : '#f43f5e'}
            stroke="#ffffff"
            strokeWidth="0.55"
          />
          <circle cx="72" cy="20" r="1" fill={isSand ? '#15803d' : '#fef08a'} />

          {/* Cab windshield & side window */}
          <path d="M 64 25 L 70 25 L 70 31.5 L 62.5 31.5 Z" fill="#bae6fd" stroke="#0f172a" strokeWidth="0.6" />
          <rect x="72" y="25" width="7.5" height="6.5" rx="0.8" fill="#bae6fd" stroke="#0f172a" strokeWidth="0.6" />

          {/* Ornamental cab waist band */}
          <rect x="61.5" y="34.5" width="21" height="2" fill="#fde047" />
          <rect x="61.5" y="36.5" width="21" height="1.3" fill={isSand ? '#16a34a' : '#3b82f6'} />

          {/* Chrome bumper & warm headlight */}
          <rect x="58.5" y="40.5" width="5" height="3.2" rx="0.8" fill="#e2e8f0" stroke="#475569" strokeWidth="0.5" />
          <circle cx="60.8" cy="39.3" r="1.4" fill="#fef08a" />

          {/* Rotating Wheels (front steer + twin rear drive) */}
          {[
            { cx: 69, cy: 46.5 },
            { cx: 108, cy: 46.5 },
            { cx: 122, cy: 46.5 },
          ].map((w) => (
            <g key={w.cx}>
              <circle cx={w.cx} cy={w.cy} r="5" fill="#0f172a" />
              <g className={isSand ? 'bd-wheel-spin' : 'bd-wheel-spin-stone'} style={{ transformOrigin: `${w.cx}px ${w.cy}px` }}>
                <circle cx={w.cx} cy={w.cy} r="2.7" fill={isSand ? '#facc15' : '#38bdf8'} stroke="#0f172a" strokeWidth="0.5" />
                <line x1={w.cx - 2.3} y1={w.cy} x2={w.cx + 2.3} y2={w.cy} stroke="#0f172a" strokeWidth="0.8" />
                <line x1={w.cx} y1={w.cy - 2.3} x2={w.cx} y2={w.cy + 2.3} stroke="#0f172a" strokeWidth="0.8" />
              </g>
              <circle cx={w.cx} cy={w.cy} r="0.9" fill="#ffffff" />
            </g>
          ))}
        </g>

        {/* EXCAVATOR (stationed between the truck bed & the big Sand/Stone mound) */}
        <g>
          {/* Steel Caterpillar Track Undercarriage */}
          <rect x="148" y="43.5" width="38" height="7.8" rx="3.9" fill="#1e293b" stroke="#475569" strokeWidth="0.8" />
          <circle cx="152.5" cy="47.4" r="2.2" fill="#94a3b8" />
          <circle cx="161" cy="47.4" r="1.4" fill="#64748b" />
          <circle cx="167" cy="47.4" r="1.4" fill="#64748b" />
          <circle cx="173" cy="47.4" r="1.4" fill="#64748b" />
          <circle cx="181.5" cy="47.4" r="2.2" fill="#94a3b8" />

          {/* Turntable ring */}
          <rect x="159" y="40.5" width="16" height="3.2" fill="#334155" />

          {/* Articulated Boom + Dipper Stick + Bucket (exact kinematic reach: pile x=216 <-> truck x=116) */}
          <g className={isSand ? 'bd-exc-boom' : 'bd-exc-boom-stone'} style={{ transformOrigin: '168px 30px' }}>
            {/* Main Boom: pivots straight up from (168,30) to (168,0) */}
            <path
              d="M 164.5 30 L 165.5 0 L 170.5 0 L 171.5 30 Z"
              fill={`url(#${uid}-exc)`}
              stroke="#1e293b"
              strokeWidth="0.8"
              strokeLinejoin="round"
            />
            {/* Hydraulic cylinder */}
            <line x1="163" y1="26" x2="163" y2="10" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" />
            <circle cx="168" cy="30" r="2.2" fill="#1e293b" />

            {/* Dipper Stick: pivots from tip of boom (168,0) outward 28px to (168,-28) */}
            <g className={isSand ? 'bd-exc-stick' : 'bd-exc-stick-stone'} style={{ transformOrigin: '168px 0px' }}>
              <path
                d="M 165.8 2 L 166.4 -27 L 169.6 -27 L 170.2 2 Z"
                fill={`url(#${uid}-exc)`}
                stroke="#1e293b"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
              <circle cx="168" cy="0" r="1.9" fill="#0f172a" />

              {/* Bucket: pivots from tip of stick (168,-27) */}
              <g className={isSand ? 'bd-exc-bucket' : 'bd-exc-bucket-stone'} style={{ transformOrigin: '168px -27px' }}>
                <path
                  d="M 168 -27 L 174 -31 L 175 -37 Q 167 -39 162 -33 Z"
                  fill="#334155"
                  stroke="#0f172a"
                  strokeWidth="0.75"
                />
                {/* Visible scooped sand / stone inside bucket */}
                <ellipse
                  className={isSand ? 'bd-bucket-load' : 'bd-bucket-load-stone'}
                  cx="168.5"
                  cy="-33"
                  rx="4.4"
                  ry="2.6"
                  fill={isSand ? '#c9ab7e' : '#94a3b8'}
                />
              </g>
            </g>
          </g>

          {/* Excavator Upper Body & Counterweight */}
          <path
            d="M 149 40.5 L 149 31 Q 149 28 153 28 L 183 28 Q 187 28 187 32 L 187 40.5 Z"
            fill={`url(#${uid}-exc)`}
            stroke="#1e293b"
            strokeWidth="0.85"
          />
          {/* Accent stripe matching BD vibrant machinery */}
          <rect x="150" y="34.5" width="36" height="2.4" fill={isSand ? '#0f766e' : '#1d4ed8'} />
          {/* Rear counterweight stripe */}
          <rect x="180" y="29" width="6.5" height="10.5" rx="1" fill="#1e293b" />
          <line x1="181" y1="33" x2="186" y2="33" stroke="#facc15" strokeWidth="1.2" />

          {/* Operator Glass Cab */}
          <path
            d="M 153 28 L 156 19.5 L 166 19.5 L 166 28 Z"
            fill="#bae6fd"
            stroke="#1e293b"
            strokeWidth="0.8"
          />
          <rect x="154.5" y="18.2" width="12.5" height="1.8" rx="0.8" fill="#1e293b" />
          {/* Tiny roof warning beacon */}
          <circle cx="161" cy="17" r="1.2" fill="#f59e0b" />
        </g>

        {/* POURING STREAM OF SAND / STONE DROPPING STRAIGHT INTO TRUCK BED (x≈112) */}
        <g className={isSand ? 'bd-pour-stream' : 'bd-pour-stream-stone'}>
          {isSand ? (
            <>
              <rect x="110" y="18" width="2.4" height="16" rx="1" fill="#c9ab7e" opacity="0.92" />
              <circle cx="107" cy="23" r="1.3" fill="#e5d3b3" />
              <circle cx="115" cy="26" r="1.2" fill="#8b6c46" />
              <circle cx="111" cy="30" r="1.4" fill="#d8be98" />
              <circle cx="106" cy="33" r="1.1" fill="#9e7e56" />
            </>
          ) : (
            <>
              <polygon points="108,19 113,17 114,22 109,23" fill="#cbd5e1" />
              <polygon points="105,25 110,23 111,27 106,28" fill="#64748b" />
              <polygon points="112,26 117,24 118,29 113,30" fill="#e2e8f0" />
              <polygon points="108,32 112,30 113,34 109,35" fill="#475569" />
            </>
          )}
        </g>
      </svg>
    </div>
  );
}

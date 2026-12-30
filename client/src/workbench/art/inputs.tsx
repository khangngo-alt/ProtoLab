const Leg = ({ x, y }: { x: number; y: number }) => <path d={`M${x} 0V${y}`} stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />;

/** The dial turns through 270 degrees, from lower left to lower right. */
export const SWEEP = 270;
export const DIAL = { x: 1, y: -2.7 };
export const Knob = ({ turn }: { turn: number }) => (
  <g>
    {[0, 10, 20].map((x) => <Leg key={x} x={x} y={-8} />)}
    <rect x="-11" y="-47" width="42" height="42" rx="4" fill="#2b62a8" stroke="#1c4377" />
    {Array.from({ length: 11 }, (_, i) => <path key={i} d="M10 -44.6V-46" transform={`rotate(${-135 + i * 27} 10 -27)`} stroke="#dbe7f5" strokeWidth="1.1" />)}
    <g data-dial style={{ cursor: "grab" }}>
      <circle cx="10" cy="-27" r="15.5" fill="#1d242b" stroke="#0d1115" />
      <g transform={`rotate(${-135 + turn * SWEEP} 10 -27)`}>
        <circle cx="10" cy="-27" r="12" fill="#e4e9ee" stroke="#98a4af" /><path d="M10 -38V-29" stroke="#c2353c" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    </g>
  </g>
);

export const Slide = ({ side }: { side: 0 | 1 }) => (
  <g>
    {[0, 10, 20].map((x) => <Leg key={x} x={x} y={-3} />)}
    <g data-slide style={{ cursor: "pointer" }}>
      <rect x="-8" y="-16" width="36" height="14" rx="1.5" fill="#aeb8c1" stroke="#77838e" />
      <rect x="0" y="-13" width="20" height="8" rx="1" fill="#1d242b" />
      <rect x={side ? 10.5 : 0.5} y="-12.5" width="9" height="7" rx="1" fill="#f2f5f7" stroke="#0d1115" strokeWidth=".6" />
      {[2.5, 4.5, 6.5].map((x) => <path key={x} d={`M${(side ? 10.5 : 0.5) + x} -11.2V-6.8`} stroke="#8d98a3" strokeWidth=".8" />)}
    </g>
  </g>
);

export const LightSensor = ({ light }: { light: number }) => (
  <g>
    <path d="M0 0L6 -8M20 0L14 -8" stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="10" cy="-14" r="10.5" fill="#d8b98a" stroke="#8f7143" />
    <path d="M4 -19H16C18 -19 18 -16 16 -16H4C2 -16 2 -13 4 -13H16C18 -13 18 -10 16 -10H5" fill="none" stroke="#b5432f" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="10" cy="-14" r="10.5" fill="#0b1016" opacity={0.6 * (1 - light)} />
  </g>
);

/** A 16-pin chip across the breadboard's gap. When it is turned round, its writing stays the right way up. */
export const AnalogChip = ({ flipped }: { flipped: boolean }) => (
  <g>
    {Array.from({ length: 8 }, (_, i) => <g key={i}><rect x={i * 10 - 1.8} y="-1.5" width="3.6" height="8" fill="#aab3bb" /><rect x={i * 10 - 1.8} y="23.5" width="3.6" height="8" fill="#aab3bb" /></g>)}
    <rect x="-5" y="4" width="80" height="22" rx="1.5" fill="#1d242b" stroke="#0d1115" />
    <path d="M-5 11.5A3.5 3.5 0 0 1 -5 18.5Z" fill="#0d1115" stroke="#59646e" strokeWidth=".6" /><circle cx="1" cy="22" r="1.3" fill="#59646e" />
    <g transform={flipped ? "rotate(180 35 15)" : undefined} fontFamily="var(--font-mono)" textAnchor="middle"><text x="35" y="14" fontSize="6.4" fill="#d5dce2">MCP3008</text><text x="35" y="20.6" fontSize="4.2" fill="#8b97a3">8 analog inputs</text></g>
  </g>
);

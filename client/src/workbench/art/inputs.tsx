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

/** Travel of the light slider, in drawing units from the part's origin. */
export const LIGHT_TRACK = { x: -14, w: 48, y: -40 };
export const LightSensor = ({ light }: { light: number }) => (
  <g>
    <path d="M0 0L6 -8M20 0L14 -8" stroke="#aab3bb" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="10" cy="-14" r="10.5" fill="#d8b98a" stroke="#8f7143" />
    <path d="M4 -19H16C18 -19 18 -16 16 -16H4C2 -16 2 -13 4 -13H16C18 -13 18 -10 16 -10H5" fill="none" stroke="#b5432f" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="10" cy="-14" r="10.5" fill="#0b1016" opacity={0.6 * (1 - light)} />
  </g>
);
/** Sets how bright it is around a sensor. Drawn above everything, so no part can cover it. */
export const LightSlider = ({ id, light }: { id: string; light: number }) => (
  <g data-light={id} style={{ cursor: "ew-resize" }}>
      <rect x={LIGHT_TRACK.x - 18} y={LIGHT_TRACK.y - 10} width={LIGHT_TRACK.w + 36} height="20" rx="10" fill="#1f262e" stroke="#38434f" />
      <path d={`M${LIGHT_TRACK.x} ${LIGHT_TRACK.y}h${LIGHT_TRACK.w}`} stroke="#38434f" strokeWidth="3" strokeLinecap="round" />
      <path d={`M${LIGHT_TRACK.x} ${LIGHT_TRACK.y}h${LIGHT_TRACK.w * light}`} stroke="#f5b83d" strokeWidth="3" strokeLinecap="round" />
      <path d="M-22.4 -44.2A4.6 4.6 0 1 0 -20.6 -37.6A5.2 5.2 0 0 1 -22.4 -44.2Z" fill="#9dabb9" />
      <circle cx="43" cy="-40" r="2.8" fill="#f5b83d" />
      {Array.from({ length: 8 }, (_, i) => <path key={i} d="M43 -44.4V-46" transform={`rotate(${i * 45} 43 -40)`} stroke="#f5b83d" strokeWidth="1.2" strokeLinecap="round" />)}
      <circle cx={LIGHT_TRACK.x + LIGHT_TRACK.w * light} cy={LIGHT_TRACK.y} r="5.5" fill="#f2f5f7" stroke="#0b0e11" />
    </g>
);

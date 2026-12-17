// Cover-off 3.5" hard drive "reading" the drawn ball. Presentation only: the values are already
// committed. One SVG; the platter spins via a single rAF writing one transform attribute, the arm seeks
// with CSS transitions. Every timer / frame is cleaned up on unmount.
import { useEffect, useMemo, useRef, useState } from 'react';
import { BallFace, type SymbolCfg } from '../Ball';
import { SymbolView } from '../SymbolView';
import { hddPlan, type DrawTimingT } from './drawSequence';

const W = 620;
const H = 520;
const C = { x: 250, y: 250 }; // platter centre
const R = 200; // platter radius
const P = { x: 538, y: 404 }; // actuator pivot
const L = 302; // pivot -> head
const R_IN = 66;
const R_OUT = 188;
const D = Math.hypot(C.x - P.x, C.y - P.y);
const BASE = (Math.atan2(C.y - P.y, C.x - P.x) * 180) / Math.PI;

/** arm rotation (deg) so that the head sits on track position t (0 = inner, 1 = outer; < 0 = parked) */
function armAngle(t: number): number {
  const r = t < 0 ? R + 24 : R_IN + t * (R_OUT - R_IN);
  const cos = Math.min(1, Math.max(-1, (D * D + L * L - r * r) / (2 * D * L)));
  return BASE + (Math.acos(cos) * 180) / Math.PI;
}

function headPos(deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: P.x + L * Math.cos(a), y: P.y + L * Math.sin(a) };
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`;
  return `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`;
}

const HEX = '0123456789ABCDEF';
function Scramble({ active }: { active: boolean }) {
  const [s, setS] = useState('');
  useEffect(() => {
    if (!active) return;
    const make = () => Array.from({ length: 24 }, () => HEX[(Math.random() * 16) | 0]).join('');
    setS(make());
    const iv = window.setInterval(() => setS(make()), 70);
    return () => clearInterval(iv);
  }, [active]);
  return (
    <span className="hdd-hex">
      {s.slice(0, 8)}
      <br />
      {s.slice(8, 16)}
      <br />
      {s.slice(16)}
    </span>
  );
}

export function HddDrive({ values, revealed, timing, sym, logo, gold }: { values: number[]; revealed: number; timing: DrawTimingT; sym: SymbolCfg; logo?: string; gold: boolean }) {
  const plan = useMemo(() => hddPlan(timing, values), [timing, values]);
  const sheen = useRef<SVGGElement>(null);
  const [track, setTrack] = useState(-1); // parked
  const [seekDur, setSeekDur] = useState(400);
  const [seekNo, setSeekNo] = useState(0);
  const [stream, setStream] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);

  // platter: spin up to speed, one transform attribute per frame
  useEffect(() => {
    let raf = 0;
    let angle = 0;
    let last = performance.now();
    const t0 = last;
    const spinUp = Math.max(200, plan.spinUp);
    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const p = Math.min(1, (now - t0) / spinUp);
      const omega = 0.08 + 1.05 * (1 - Math.pow(1 - p, 3)); // deg per ms
      angle = (angle + omega * dt) % 360;
      sheen.current?.setAttribute('transform', `rotate(${angle.toFixed(2)} ${C.x} ${C.y})`);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    setSpinning(true);
    return () => cancelAnimationFrame(raf);
  }, [plan]);

  // actuator seeks + data streams
  useEffect(() => {
    const ids: number[] = [];
    for (const s of plan.seeks)
      ids.push(
        window.setTimeout(() => {
          setSeekDur(s.dur);
          setTrack(s.track);
          setSeekNo((n) => n + 1);
        }, s.at),
      );
    for (const st of plan.streams) {
      ids.push(window.setTimeout(() => setStream(st.ball), st.from));
      ids.push(window.setTimeout(() => setStream((b) => (b === st.ball ? null : b)), st.to));
    }
    return () => ids.forEach(clearTimeout);
  }, [plan]);

  const deg = armAngle(track);
  const head = headPos(deg);
  const r = Math.hypot(head.x - C.x, head.y - C.y);
  const ha = Math.atan2(head.y - C.y, head.x - C.x);
  const current = Math.min(revealed, values.length - 1);
  const showBall = revealed > 0 && stream === null;
  const shownValue = values[Math.max(0, revealed - 1)];
  const busy = stream !== null || track >= 0;

  return (
    <div className={`hdd ${gold ? 'hdd-gold' : ''} ${spinning ? 'is-spinning' : ''}`}>
      <svg className="hdd-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <defs>
          <linearGradient id="hdd-metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--hdd-metal-1)" />
            <stop offset=".45" stopColor="var(--hdd-metal-2)" />
            <stop offset="1" stopColor="var(--hdd-metal-3)" />
          </linearGradient>
          <radialGradient id="hdd-platter" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="var(--hdd-platter-1)" />
            <stop offset=".55" stopColor="var(--hdd-platter-2)" />
            <stop offset=".93" stopColor="var(--hdd-platter-3)" />
            <stop offset="1" stopColor="var(--hdd-platter-edge)" />
          </radialGradient>
          <linearGradient id="hdd-sheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset=".5" stopColor="var(--hdd-sheen)" stopOpacity=".55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hdd-arm" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--hdd-arm-1)" />
            <stop offset="1" stopColor="var(--hdd-arm-2)" />
          </linearGradient>
          <filter id="hdd-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <clipPath id="hdd-disc"><circle cx={C.x} cy={C.y} r={R} /></clipPath>
        </defs>

        {/* chassis */}
        <rect x="4" y="4" width={W - 8} height={H - 8} rx="26" fill="url(#hdd-metal)" stroke="var(--hdd-edge)" strokeWidth="2" />
        <rect x="16" y="16" width={W - 32} height={H - 32} rx="18" fill="none" stroke="var(--hdd-groove)" strokeWidth="1.5" />
        {[[30, 30], [W - 30, 30], [30, H - 30], [W - 30, H - 30]].map(([x, y], i) => (
          <g key={i}><circle cx={x} cy={y} r="8" fill="var(--hdd-screw)" /><path d={`M${x - 4} ${y}H${x + 4}M${x} ${y - 4}V${y + 4}`} stroke="var(--hdd-screw-slot)" strokeWidth="1.6" /></g>
        ))}
        {/* platter well */}
        <circle cx={C.x} cy={C.y} r={R + 10} fill="var(--hdd-well)" />

        {/* platter */}
        <circle cx={C.x} cy={C.y} r={R} fill="url(#hdd-platter)" />
        <g clipPath="url(#hdd-disc)">
          {Array.from({ length: 14 }, (_, i) => (
            <circle key={i} cx={C.x} cy={C.y} r={R_IN + ((R_OUT - R_IN) * i) / 13} fill="none" stroke="var(--hdd-track)" strokeWidth="1" />
          ))}
          <g ref={sheen} className="hdd-sheen">
            <path d={`M${C.x} ${C.y} L${C.x + R} ${C.y - 70} A ${R} ${R} 0 0 1 ${C.x + R} ${C.y + 70} Z`} fill="url(#hdd-sheen)" />
            <path d={`M${C.x} ${C.y} L${C.x - R} ${C.y + 40} A ${R} ${R} 0 0 1 ${C.x - R} ${C.y - 40} Z`} fill="url(#hdd-sheen)" opacity=".55" />
            <path d={`M${C.x} ${C.y} L${C.x + 30} ${C.y - R} A ${R} ${R} 0 0 1 ${C.x + 90} ${C.y - R + 10} Z`} fill="url(#hdd-sheen)" opacity=".35" />
          </g>
          {/* track + sector under the head */}
          {track >= 0 && (
            <g key={seekNo} className="hdd-hit">
              <circle cx={C.x} cy={C.y} r={r} fill="none" stroke="var(--accent)" strokeWidth="2.5" opacity=".75" filter="url(#hdd-glow)" />
              <path d={arcPath(C.x, C.y, r, ha - 0.32, ha + 0.32)} fill="none" stroke="var(--accent-2)" strokeWidth="9" strokeLinecap="round" opacity=".9" filter="url(#hdd-glow)" />
            </g>
          )}
        </g>
        <circle cx={C.x} cy={C.y} r={R} fill="none" stroke="var(--hdd-platter-rim)" strokeWidth="2" />

        {/* spindle hub */}
        <circle cx={C.x} cy={C.y} r="50" fill="url(#hdd-metal)" stroke="var(--hdd-edge)" strokeWidth="2" />
        <circle cx={C.x} cy={C.y} r="30" fill="var(--hdd-hub)" />
        {Array.from({ length: 6 }, (_, i) => {
          const a = (i * Math.PI) / 3;
          const x = C.x + 40 * Math.cos(a);
          const y = C.y + 40 * Math.sin(a);
          return <circle key={i} cx={x} cy={y} r="4.5" fill="var(--hdd-screw)" stroke="var(--hdd-screw-slot)" strokeWidth="1" />;
        })}
        <circle cx={C.x} cy={C.y} r="9" fill="var(--hdd-screw)" />

        {/* data trace: pivot -> readout */}
        <path d={`M ${P.x} ${P.y - 44} V 300 L ${P.x - 10} 290 V 228`} className={`hdd-trace ${stream !== null ? 'on' : ''}`} fill="none" />

        {/* actuator arm */}
        <g className="hdd-arm" style={{ transform: `rotate(${deg}deg)`, transformOrigin: `${P.x}px ${P.y}px`, transformBox: 'view-box', transition: `transform ${seekDur}ms cubic-bezier(.35, 0, .15, 1)` }}>
          <path d={`M ${P.x} ${P.y - 22} L ${P.x + L - 30} ${P.y - 7} L ${P.x + L - 4} ${P.y - 4} L ${P.x + L - 4} ${P.y + 4} L ${P.x + L - 30} ${P.y + 7} L ${P.x} ${P.y + 22} Z`} fill="url(#hdd-arm)" stroke="var(--hdd-edge)" strokeWidth="1.2" />
          <path d={`M ${P.x + 40} ${P.y} H ${P.x + L - 20}`} className={`hdd-arm-trace ${stream !== null ? 'on' : ''}`} />
          <rect x={P.x + L - 10} y={P.y - 6} width="14" height="12" rx="2" fill="var(--hdd-head)" />
          <circle cx={P.x + L - 3} cy={P.y} r="3" className={`hdd-headlight ${busy ? 'on' : ''}`} />
        </g>
        {/* pivot + voice coil */}
        <path d={`M ${P.x - 10} ${P.y + 18} L ${P.x + 52} ${P.y + 70} L ${P.x + 70} ${P.y + 30} Z`} fill="var(--hdd-coil)" opacity=".8" />
        <circle cx={P.x} cy={P.y} r="34" fill="url(#hdd-metal)" stroke="var(--hdd-edge)" strokeWidth="2" />
        <circle cx={P.x} cy={P.y} r="12" fill="var(--hdd-screw)" />

        {/* activity LED */}
        <circle cx={W - 44} cy={H - 44} r="7" className={`hdd-led ${busy ? 'busy' : ''}`} />
        <text x={W - 60} y={H - 38} textAnchor="end" className="hdd-led-label">ACT</text>
      </svg>

      {/* label sticker (event logo from the app's own brand assets) */}
      <div className="hdd-label">
        {logo && <SymbolView item={{ id: 'logo', label: '', image: logo }} className="hdd-label-logo" badge={false} />}
        <span>BINGO DRIVE</span>
      </div>

      {/* readout */}
      <div className={`hdd-readout ${stream !== null ? 'reading' : ''} ${showBall ? 'resolved' : ''}`}>
        <div className="hdd-readout-head">READ · {String(current + 1).padStart(2, '0')}/{String(values.length).padStart(2, '0')}</div>
        <div className="hdd-readout-body">
          {showBall ? (
            <span key={shownValue} className="ball hdd-readout-ball" style={{ width: 112, height: 112, fontSize: '1.12px' }}>
              <span className="ball-shell" />
              <span className="ball-hub"><BallFace cfg={sym} value={shownValue} /></span>
              <span className="ball-gloss" />
            </span>
          ) : (
            <Scramble active={stream !== null} />
          )}
        </div>
      </div>
    </div>
  );
}

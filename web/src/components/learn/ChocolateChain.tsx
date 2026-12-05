"use client";
import Link from "next/link";
import { useEffect, useReducer, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { gameReducer, initialGame, stageOf, MIA_REWARD, type GameState } from "@/lib/shared/chocolateGame";

/* ---------- Scene geometry (SVG user units) ---------- */
const ALEX = { x: 380, y: 92 };
const MIA = { x: 150, y: 285 };
const SAM = { x: 610, y: 285 };
const MIA_BOX = { x: 268, y: 318 };
const SAM_BOX = { x: 492, y: 318 };
const ROBIN = { x: 52, y: 292 };
const INSPECTOR = { x: 300, y: 196 };
const CHOCS = [{ x: 118, y: 352 }, { x: 150, y: 352 }, { x: 182, y: 352 }];

type Tone = { shirt: string; skin: string; hair: string };
const PEOPLE: Record<string, Tone> = {
  alex: { shirt: "#8a6a3f", skin: "#e8c4a0", hair: "#3b2a1e" },
  mia: { shirt: "#7fa48a", skin: "#c99a74", hair: "#2a1d16" },
  sam: { shirt: "#7f9db8", skin: "#f0cfb0", hair: "#6b4a2e" },
  robin: { shirt: "#c58f5b", skin: "#a8774f", hair: "#1f1712" },
  inspector: { shirt: "#5d6a72", skin: "#e2b893", hair: "#9a9a9a" },
};

function Person({ x, y, tone, label, apron, cap, hidden }: { x: number; y: number; tone: Tone; label: string; apron?: boolean; cap?: boolean; hidden?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} className={hidden ? "cg-hidden" : "cg-person"} aria-hidden="true">
      <ellipse cx="0" cy="44" rx="20" ry="4" fill="#000" opacity="0.07" />
      <path d="M-17 42 C-17 18 -12 10 0 10 C12 10 17 18 17 42 Z" fill={tone.shirt} />
      {apron ? <path d="M-9 20 H9 V40 H-9 Z" fill="#f4f0e8" opacity="0.9" /> : null}
      <circle cx="0" cy="-4" r="12" fill={tone.skin} />
      <path d="M-12 -6 C-12 -18 12 -18 12 -6 C8 -12 -8 -12 -12 -6 Z" fill={tone.hair} />
      {cap ? <path d="M-13 -10 H13 V-14 C13 -20 -13 -20 -13 -14 Z" fill="#242824" /> : null}
      <circle cx="-4" cy="-3" r="1.3" fill="#242824" />
      <circle cx="4" cy="-3" r="1.3" fill="#242824" />
      <path d="M-3.5 3 Q0 5.5 3.5 3" stroke="#242824" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      <text y="62" textAnchor="middle" className="cg-name">{label}</text>
    </g>
  );
}

function Chocolate({ x, y, state }: { x: number; y: number; state: "ok" | "damaged" | "fixed" }) {
  return (
    <g transform={`translate(${x} ${y})`} className={state === "fixed" ? "cg-pop" : undefined}>
      <rect x="-11" y="-7" width="22" height="14" rx="3" fill="#6b3f26" />
      <rect x="-7" y="-7" width="14" height="14" fill={state === "damaged" ? "#d9cfc0" : "#e9d9a8"} stroke={state === "damaged" ? "#9b2c22" : "#a38a59"} strokeWidth="1" strokeDasharray={state === "damaged" ? "2 2" : undefined} />
      {state === "damaged" ? <path d="M-6 -5 L-1 0 L-5 4 M2 -6 L6 -1" stroke="#9b2c22" strokeWidth="1.2" fill="none" /> : null}
    </g>
  );
}

function Shop({ x, y, name, color }: { x: number; y: number; name: string; color: string }) {
  return (
    <g transform={`translate(${x - 48} ${y + 2})`} aria-hidden="true">
      <rect x="0" y="18" width="96" height="50" rx="3" fill="#fff" stroke="#c9cfc8" />
      <path d="M-4 18 L8 2 H88 L100 18 Z" fill={color} />
      <path d="M8 2 L14 18 M24 2 L28 18 M40 2 L42 18 M56 2 L56 18 M72 2 L70 18 M88 2 L84 18" stroke="#fff" strokeWidth="1.5" opacity="0.7" />
      <text x="48" y="86" textAnchor="middle" className="cg-caption">{name}</text>
    </g>
  );
}

function RewardBox({ x, y, coins, locked, open, label, active }: { x: number; y: number; coins: number; locked: boolean; open: boolean; label: string; active?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <rect x="-34" y="-30" width="68" height="52" rx="5" fill="#eaf0f5" fillOpacity="0.45" stroke={active ? "#1f4e79" : "#8f9892"} strokeWidth={active ? 2 : 1.4} />
      <g className={open ? "cg-lid-open" : undefined}>
        <rect x="-37" y="-36" width="74" height="8" rx="3" fill="#ffffff" fillOpacity="0.7" stroke="#8f9892" />
      </g>
      {Array.from({ length: coins }, (_, i) => (
        <circle key={i} className="cg-coin-in" style={{ animationDelay: `${i * 70}ms` }} cx={-22 + (i % 5) * 11} cy={8 - Math.floor(i / 5) * 11} r="5" fill="#d4b26a" stroke="#a38a59" />
      ))}
      {locked ? (
        <g className="cg-lock" transform="translate(0 -12)">
          <path d="M-5 -2 V-6 A5 5 0 0 1 5 -6 V-2" stroke="#242824" strokeWidth="1.8" fill="none" />
          <rect x="-7" y="-2" width="14" height="11" rx="2" fill="#242824" />
          <circle cx="0" cy="3" r="1.6" fill="#d4b26a" />
        </g>
      ) : null}
      <text y="40" textAnchor="middle" className="cg-caption">{label}</text>
    </g>
  );
}

function Bubble({ x, y, text, w = 170 }: { x: number; y: number; text: string; w?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="cg-bubble" aria-hidden="true">
      <rect x={-w / 2} y="-22" width={w} height="26" rx="6" fill="#fff" stroke="#c9cfc8" />
      <path d="M-6 4 L0 12 L6 4" fill="#fff" stroke="#c9cfc8" />
      <path d="M-5 3.5 H5" stroke="#fff" strokeWidth="2" />
      <text y="-5" textAnchor="middle" className="cg-bubble-text">{text}</text>
    </g>
  );
}

const STAGES = [
  { title: "Everything is connected", text: "Both shops depend on the same chocolate maker." },
  { title: "Make a promise", text: "Mia promises a reward to whoever fixes a future problem. Sam makes his own promise with his own reward." },
  { title: "A problem occurs", text: "The rewards are locked. Nobody can take them until the agreed rules are met. Now Alex finds a problem with the wrappers." },
  { title: "The helper fixes it", text: "Mia's promise is now active. Sam's promise is still waiting for Mia's promise to finish." },
  { title: "Check and reward", text: "The helper has completed the work, but the reward is still locked. The inspector must check it first." },
  { title: "The chain reaction", text: "The promise has been fulfilled. The helper receives the agreed reward." },
];

export function ChocolateChain() {
  const [s, dispatch] = useReducer(gameReducer, initialGame);
  const [showMap, setShowMap] = useState(false);
  const stage = stageOf(s.phase);
  const live = useRef<HTMLParagraphElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  // Stage 6 continues by itself: the signal travels, then Sam's promise activates.
  useEffect(() => {
    if (s.phase !== "rewardReleased") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => dispatch({ type: "ACTIVATE_CHAIN" }), reduce ? 300 : 2600);
    return () => clearTimeout(t);
  }, [s.phase]);

  useEffect(() => {
    if (showMap) mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [showMap]);

  const narration = s.phase === "chainActivated"
    ? "One completed promise automatically enables the next promise. Sam's reward stays locked until Sam's own conditions are met."
    : STAGES[stage - 1].text;

  return (
    <div className="cg">
      <div className="cg-label">Interactive Educational Simulation: No Real Funds</div>
      <div className="cg-stage-head">
        <span className="small muted">Stage {stage} of 6</span>
        <h3>{s.phase === "chainActivated" ? "One problem. Connected promises. Coordinated actions." : STAGES[stage - 1].title}</h3>
      </div>
      <Scene s={s} dispatch={dispatch} />
      <p ref={live} className="cg-narration" aria-live="polite">{narration}</p>
      {s.message ? <p className="small" role="alert" style={{ color: "var(--warn)" }}>{s.message}</p> : null}

      {s.phase === "promise" || s.phase === "funded" || s.phase === "problemReported" ? (
        <div className="wit cg-promise" aria-label="Mia's promise">
          <div className="wit-row when"><span className="wit-key">WHEN</span><span>the chocolate maker has a problem,</span></div>
          <div className="wit-row if"><span className="wit-key">IF</span><span>a helper fixes it and the inspector approves,</span></div>
          <div className="wit-row then"><span className="wit-key">THEN</span><span>give the helper ten coins.</span></div>
        </div>
      ) : null}

      <div className="row cg-actions">
        {s.phase === "connected" ? <button className="btn btn-primary" onClick={() => dispatch({ type: "CONTINUE" })}>Continue</button> : null}
        {s.phase === "promise" ? <button className="btn btn-primary" onClick={() => dispatch({ type: "LOCK_REWARD" })}>Lock the Reward</button> : null}
        {s.phase === "funded" ? <button className="btn btn-primary" onClick={() => dispatch({ type: "REPORT_PROBLEM" })}>Report the Problem</button> : null}
        {s.phase === "problemReported" ? (
          <>
            <button className="btn btn-primary" onClick={() => dispatch({ type: "FIX_ALL" })}>Fix the Chocolates</button>
            <span className="small muted">Or drag the new wrapper onto each chocolate, or fix them one at a time:</span>
            {s.wrappers.map((w, i) => (
              <button key={i} className="btn btn-secondary btn-sm" disabled={w !== "damaged"} onClick={() => dispatch({ type: "FIX_ONE", index: i })}>
                {w === "damaged" ? `Fix chocolate ${i + 1}` : `Chocolate ${i + 1} fixed`}
              </button>
            ))}
          </>
        ) : null}
        {s.phase === "repaired" ? <button className="btn btn-primary" onClick={() => dispatch({ type: "APPROVE" })}>Approve the Fix</button> : null}
        {s.phase === "rewardReleased" ? <span className="small muted">A signal is travelling to Sam&apos;s shop…</span> : null}
        {s.phase === "chainActivated" ? (
          <>
            <button className="btn btn-secondary" onClick={() => { dispatch({ type: "RESET" }); setShowMap(false); }}>Play Again</button>
            <button className="btn btn-gold" onClick={() => setShowMap(true)} aria-expanded={showMap}>See How This Relates to Blockchain</button>
            <Link className="btn btn-primary" href="/overview">Explore the Real Dashboard</Link>
          </>
        ) : null}
        {s.phase !== "connected" && s.phase !== "chainActivated" ? (
          <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: "RESET" })}>Start over</button>
        ) : null}
      </div>

      {s.phase === "chainActivated" && showMap ? (
        <div ref={mapRef} className="table-wrap" style={{ marginTop: "1rem" }}>
          <table className="data">
            <caption className="sr-only">How the mini-game maps to the real project</caption>
            <thead><tr><th scope="col">Mini-game example</th><th scope="col">Actual project concept</th></tr></thead>
            <tbody>
              {[
                ["Chocolate maker (Alex)", "Upstream library (Library A)"],
                ["Mia's shop", "Project B"],
                ["Sam's shop", "Project C"],
                ["Damaged wrappers", "Critical software release or vulnerability"],
                ["Helper (Robin)", "Open-source contributor"],
                ["Inspector", "Authorised maintainer (a trusted person, not the contract, judges the fix)"],
                ["Locked reward box", "Smart contract escrow"],
                ["Game coins", "Testnet bounty funds (test tokens with no value)"],
                ["Promise", "WHEN / IF / THEN commitment"],
                ["Signal to Sam", "Dependent commitment activation"],
              ].map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function Scene({ s, dispatch }: { s: GameState; dispatch: (a: { type: "FIX_ONE"; index: number }) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const stage = stageOf(s.phase);
  const showRobin = stage >= 4;
  const showInspector = stage >= 5;

  const toSvg = (e: RPointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const onDrop = (p: { x: number; y: number }) => {
    const idx = CHOCS.findIndex((c, i) => s.wrappers[i] === "damaged" && Math.hypot(c.x - p.x, c.y - p.y) < 22);
    if (idx >= 0) dispatch({ type: "FIX_ONE", index: idx });
  };

  return (
    <svg ref={svgRef} viewBox="0 0 760 420" className="cg-scene" role="img"
      aria-label={`Stage ${stage}. Alex the chocolate maker supplies Mia's shop and Sam's shop.`}
      onPointerMove={(e) => drag && setDrag(toSvg(e))}
      onPointerUp={(e) => { if (drag) { onDrop(toSvg(e)); setDrag(null); } }}
      onPointerLeave={() => setDrag(null)}
    >
      <rect width="760" height="420" fill="#faf7f0" />
      <path d="M0 382 H760" stroke="#ede4d4" strokeWidth="2" />
      {/* Supply paths */}
      <path id="cg-path-mia" d={`M ${ALEX.x} ${ALEX.y + 50} Q 250 170 ${MIA.x} ${MIA.y - 20}`} className="cg-path" />
      <path id="cg-path-sam" d={`M ${ALEX.x} ${ALEX.y + 50} Q 510 170 ${SAM.x} ${SAM.y - 20}`} className="cg-path" />
      {/* Chocolate deliveries (stage 1) */}
      {stage === 1 ? (
        <>
          <g className="cg-deliver cg-deliver-mia"><Chocolate x={0} y={0} state="ok" /></g>
          <g className="cg-deliver cg-deliver-sam"><Chocolate x={0} y={0} state="ok" /></g>
        </>
      ) : null}
      {/* Alex's workshop */}
      <g transform={`translate(${ALEX.x - 60} ${ALEX.y - 70})`} aria-hidden="true">
        <rect x="0" y="0" width="120" height="44" rx="4" fill="#fff" stroke="#c9cfc8" />
        <text x="60" y="27" textAnchor="middle" className="cg-caption">Chocolate workshop</text>
      </g>
      <Person x={ALEX.x} y={ALEX.y} tone={PEOPLE.alex} label="Alex, chocolate maker" apron cap />
      {stage === 3 && s.phase === "funded" ? <Bubble x={ALEX.x + 120} y={ALEX.y - 8} text="Oh no, the wrappers are torn!" w={190} /> : null}
      {s.phase === "funded" || s.phase === "problemReported" ? (
        <g transform={`translate(${ALEX.x + 26} ${ALEX.y + 2})`} className="cg-warn" aria-hidden="true">
          <path d="M0 -14 L13 9 H-13 Z" fill="#f7ecdf" stroke="#8a4b12" strokeWidth="1.6" />
          <path d="M0 -6 V2" stroke="#8a4b12" strokeWidth="2" /><circle cx="0" cy="5.5" r="1.2" fill="#8a4b12" />
        </g>
      ) : null}
      {/* Notification Alex -> Mia (stage 4 start) */}
      {s.phase === "problemReported" ? (
        <g className="cg-notify" aria-hidden="true">
          <rect x="-11" y="-8" width="22" height="16" rx="2" fill="#fff" stroke="#a38a59" />
          <path d="M-11 -8 L0 1 L11 -8" stroke="#a38a59" fill="none" />
        </g>
      ) : null}

      <Shop x={MIA.x} y={MIA.y} name="Mia's shop" color="#7fa48a" />
      <Shop x={SAM.x} y={SAM.y} name="Sam's shop" color="#7f9db8" />
      <Person x={MIA.x} y={MIA.y - 46} tone={PEOPLE.mia} label="" />
      <Person x={SAM.x} y={SAM.y - 46} tone={PEOPLE.sam} label="" />
      {/* Mia's chocolates on the counter */}
      {CHOCS.map((c, i) => <Chocolate key={i} x={c.x} y={c.y - 14} state={stage >= 4 ? s.wrappers[i] : "ok"} />)}
      {/* Drop targets for drag-and-drop repair */}
      {s.phase === "problemReported" ? CHOCS.map((c, i) => s.wrappers[i] === "damaged" ? (
        <circle key={i} cx={c.x} cy={c.y - 14} r="15" fill="none" stroke="#a38a59" strokeDasharray="3 3" className="cg-target" />
      ) : null) : null}

      <RewardBox x={MIA_BOX.x} y={MIA_BOX.y} coins={s.miaBox.coins} locked={s.miaBox.locked} open={s.phase === "rewardReleased" || s.phase === "chainActivated"} label="Mia's reward box" active={s.miaPromise === "active"} />
      <RewardBox x={SAM_BOX.x} y={SAM_BOX.y} coins={s.samBox.coins} locked={s.samBox.locked} open={false} label="Sam's reward box" active={s.samPromise === "active"} />
      {stage === 2 && s.phase === "promise" ? <Bubble x={MIA.x + 40} y={MIA.y - 96} text="I promise a reward for a fix." w={180} /> : null}

      {/* Promise status tags */}
      {s.miaPromise !== "none" ? <PromiseTag x={MIA.x} y={MIA.y + 110} who="Mia's promise" state={s.miaPromise} /> : null}
      {s.samPromise !== "none" ? <PromiseTag x={SAM.x} y={SAM.y + 110} who="Sam's promise" state={s.samPromise} /> : null}

      {/* Robin the helper */}
      <Person x={ROBIN.x} y={ROBIN.y} tone={PEOPLE.robin} label="Robin, helper" hidden={!showRobin} />
      {showRobin && s.robinCoins > 0 && s.phase === "chainActivated" ? (
        <g transform={`translate(${ROBIN.x + 22} ${ROBIN.y + 18})`} aria-hidden="true">
          {Array.from({ length: s.robinCoins }, (_, i) => <circle key={i} cx={(i % 5) * 7} cy={-Math.floor(i / 5) * 7} r="4.5" fill="#d4b26a" stroke="#a38a59" />)}
        </g>
      ) : null}
      {s.phase === "rewardReleased" ? Array.from({ length: MIA_REWARD }, (_, i) => (
        <circle key={i} className="cg-coin-fly" style={{ animationDelay: `${i * 90}ms`, ["--dx" as string]: `${ROBIN.x + 22 + (i % 5) * 7 - (MIA_BOX.x - 22 + (i % 5) * 11)}px`, ["--dy" as string]: `${ROBIN.y + 18 - (MIA_BOX.y + 8)}px` }}
          cx={MIA_BOX.x - 22 + (i % 5) * 11} cy={MIA_BOX.y + 8 - Math.floor(i / 5) * 11} r="5" fill="#d4b26a" stroke="#a38a59" />
      )) : null}
      {/* Draggable new wrapper */}
      {s.phase === "problemReported" ? (
        <g transform={`translate(${drag ? drag.x : ROBIN.x + 40} ${drag ? drag.y : ROBIN.y - 30})`} className="cg-wrapper-token"
          onPointerDown={(e) => { (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture?.(e.pointerId); setDrag(toSvg(e)); }}
          role="presentation">
          <rect x="-12" y="-9" width="24" height="18" rx="3" fill="#e9d9a8" stroke="#a38a59" strokeWidth="1.5" />
          <text y="22" textAnchor="middle" className="cg-caption">new wrapper</text>
        </g>
      ) : null}

      {/* Inspector */}
      <Person x={INSPECTOR.x} y={INSPECTOR.y} tone={PEOPLE.inspector} label="Inspector" hidden={!showInspector} />
      {showInspector ? (
        <g transform={`translate(${INSPECTOR.x + 18} ${INSPECTOR.y + 18})`} aria-hidden="true">
          <rect x="0" y="0" width="14" height="18" rx="1.5" fill="#fff" stroke="#646b67" />
          <path d="M3 5 H11 M3 9 H11 M3 13 H8" stroke="#646b67" strokeWidth="1" />
        </g>
      ) : null}
      {s.phase === "repaired" ? <Bubble x={INSPECTOR.x} y={INSPECTOR.y - 30} text="Let me check the work." w={160} /> : null}
      {s.approved ? (
        <g transform={`translate(${INSPECTOR.x + 70} ${INSPECTOR.y - 14}) rotate(-8)`} className="cg-stamp" aria-hidden="true">
          <rect x="-40" y="-14" width="80" height="26" rx="3" fill="none" stroke="#2e5e3e" strokeWidth="2" />
          <text y="5" textAnchor="middle" className="cg-stamp-text">APPROVED</text>
        </g>
      ) : null}

      {/* Chain reaction signal Mia -> Sam */}
      {s.phase === "rewardReleased" ? <circle className="cg-signal" cx={MIA.x + 60} cy={MIA.y - 10} r="7" fill="#2e5e3e" /> : null}
      {s.phase === "rewardReleased" || s.phase === "chainActivated" ? (
        <path d={`M ${MIA.x + 60} ${MIA.y - 10} H ${SAM.x - 60}`} stroke="#2e5e3e" strokeWidth="1.6" strokeDasharray="2 5" strokeLinecap="round" />
      ) : null}
    </svg>
  );
}

function PromiseTag({ x, y, who, state }: { x: number; y: number; who: string; state: string }) {
  const label = state === "waiting" ? "waiting" : state === "active" ? "active" : "fulfilled";
  const color = state === "active" ? "#1f4e79" : state === "fulfilled" ? "#1e5631" : "#6e5b2e";
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <rect x="-62" y="-11" width="124" height="20" rx="3" fill="#fff" stroke={color} />
      <text y="3" textAnchor="middle" className="cg-tag" fill={color}>{who}: {label}</text>
    </g>
  );
}

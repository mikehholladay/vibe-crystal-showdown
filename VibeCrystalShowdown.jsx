import React, { useState, useEffect, useRef, useCallback } from "react";

/* ============================================================
   VIBE CRYSTAL SHOWDOWN
   A cozy 2D story-game about how words shape the world.
   Phases: title → story → charge (mini-game) → battle → victory
   All art: inline SVG. All sound: Web Audio API synthesis.
   ============================================================ */

/* ---------------- AUDIO ENGINE (Web Audio API) ---------------- */
let _actx = null;
let _muted = false;
function audioCtx() {
  try {
    if (!_actx) _actx = new (window.AudioContext || window.webkitAudioContext)();
    if (_actx.state === "suspended") _actx.resume();
    return _actx;
  } catch (e) {
    return null;
  }
}
function tone({ f = 440, f2 = null, type = "sine", d = 0.4, v = 0.2, t = 0 }) {
  const c = audioCtx();
  if (!c || _muted) return;
  const now = c.currentTime + t;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, now);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(f2, 1), now + d * 0.8);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(v, now + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, now + d);
  o.connect(g);
  g.connect(c.destination);
  o.start(now);
  o.stop(now + d + 0.1);
}
function noiseBurst({ d = 0.3, v = 0.2, t = 0, freq = 500, type = "lowpass" }) {
  const c = audioCtx();
  if (!c || _muted) return;
  const now = c.currentTime + t;
  const len = Math.max(1, Math.floor(c.sampleRate * d));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(v, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + d);
  src.connect(fl);
  fl.connect(g);
  g.connect(c.destination);
  src.start(now);
}
const sfx = {
  // crystalline chime — healing / positive
  chime() {
    [880, 1318, 1760, 2637].forEach((f, i) =>
      tone({ f, d: 1.4, v: i === 3 ? 0.05 : 0.11, t: i * 0.07 })
    );
  },
  // low rumbly thud — negative impact
  thud() {
    tone({ f: 130, f2: 38, d: 0.55, v: 0.4 });
    noiseBurst({ d: 0.28, v: 0.3, freq: 150 });
  },
  catchGood() {
    tone({ f: 1046, type: "triangle", d: 0.18, v: 0.14 });
    tone({ f: 1568, d: 0.22, v: 0.12, t: 0.05 });
  },
  catchBad() {
    tone({ f: 170, f2: 65, d: 0.3, v: 0.28 });
  },
  shield() {
    tone({ f: 659, type: "triangle", d: 0.55, v: 0.15 });
    tone({ f: 988, d: 0.65, v: 0.14, t: 0.09 });
    tone({ f: 1975, d: 0.5, v: 0.06, t: 0.18 });
  },
  harmony() {
    [523, 659, 784, 1046, 1318].forEach((f, i) =>
      tone({ f, d: 0.95, v: 0.09, t: i * 0.09 })
    );
  },
  strike() {
    tone({ f: 320, f2: 60, type: "sawtooth", d: 0.35, v: 0.26 });
    tone({ f: 150, type: "square", d: 0.12, v: 0.16 });
    tone({ f: 1568, d: 0.4, v: 0.09, t: 0.05 });
    noiseBurst({ d: 0.15, v: 0.18, freq: 900, type: "highpass" });
  },
  insult() {
    tone({ f: 220, f2: 55, type: "sawtooth", d: 0.45, v: 0.22 });
    noiseBurst({ d: 0.3, v: 0.15, freq: 300 });
  },
  growl() {
    tone({ f: 75, f2: 48, type: "sawtooth", d: 0.8, v: 0.22 });
  },
  purify() {
    tone({ f: 260, f2: 1240, d: 1.7, v: 0.14 });
    tone({ f: 261, d: 2.2, v: 0.06, t: 0.3 });
    tone({ f: 329, d: 2.2, v: 0.06, t: 0.35 });
    tone({ f: 392, d: 2.2, v: 0.06, t: 0.4 });
    [1046, 1318, 1568, 2093, 2637].forEach((f, i) =>
      tone({ f, d: 0.9, v: 0.07, t: 0.6 + i * 0.13 })
    );
  },
  click() {
    tone({ f: 740, type: "triangle", d: 0.08, v: 0.08 });
  },
};

/* ---------------- GAME DATA ---------------- */
const POS_WORDS = ["Kindness", "Empathy", "Gratitude", "Respect", "Love"];
const NEG_WORDS = ["Meanie", "Dumb", "No fair", "Ugh"];

const STORY = [
  "A golden afternoon at Willow Park. Your friend Pia has spent ALL afternoon building her rainbow block tower. It's her tallest one ever! 🌈",
  "Suddenly Max stomps over. CRASH!! He kicks the tower down and sneers: “Your tower was DUMB anyway. You're the WORST builder!”",
  "But look... the mean words don't just disappear. They drip through the air like dark ink... and sink into the rain puddle. The water turns black and starts to bubble...",
  "GLOOORP!! The puddle churns and RISES! The bad vibes have taken shape — a SLUDGE MONSTER made of every unkind word! 😱",
  "Pia's eyes fill with tears. The Sludge Monster grows stronger with every bad vibe. What do you do?",
];

const CHOICES = [
  {
    label: "“You're the WORST, Max!!” — yell right back at him!",
    good: false,
    result:
      "You shout back... but the Sludge Monster SLURPS up your angry words and grows bigger! Fighting bad vibes with more bad vibes only feeds it. Try another way!",
  },
  {
    label:
      "Kneel next to Pia: “That was really unkind, Max. Pia, your tower was awesome — let's rebuild it together.”",
    good: true,
    result:
      "Your kind, brave words shimmer like starlight! ✨ Pia smiles through her tears. Even Max looks at his shoes, ashamed. The air begins to sparkle with glowing words of light...",
  },
  {
    label: "Pretend you didn't see anything and walk away.",
    good: false,
    result:
      "You look away... but the monster bubbles LOUDER. When kindness stays silent, bad vibes grow. Pia needs you — try another way!",
  },
];

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

/* ---------------- CSS KEYFRAMES ---------------- */
const CSS = `
  .vc-root * { -webkit-tap-highlight-color: transparent; }
  @keyframes vcWobble { 0%,100%{transform:scaleX(1) skewX(0deg)} 25%{transform:scaleX(1.05) skewX(2deg)} 75%{transform:scaleX(.94) skewX(-2.5deg)} }
  @keyframes vcBob { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-9px)} }
  @keyframes vcDrift { 0%,100%{transform:translateX(0)} 50%{transform:translateX(46px)} }
  @keyframes vcSink { 0%{opacity:1} 100%{ transform: translate(-40px, 170px) scale(.35); opacity: 0 } }
  @keyframes vcRise { from { transform: translateY(70px) scaleY(0.05); opacity: 0 } to { transform: translateY(0) scaleY(1); opacity: 1 } }
  @keyframes vcTwinkle { 0%,100%{opacity:.15; transform:scale(.7)} 50%{opacity:1; transform:scale(1.2)} }
  @keyframes vcBeam { 0% { transform: scaleX(0); opacity:.9 } 55% { transform: scaleX(1); opacity:1 } 100% { transform: scaleX(1); opacity:0 } }
  @keyframes vcShake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-9px)} 40%{transform:translateX(8px)} 60%{transform:translateX(-6px)} 80%{transform:translateX(4px)} }
  @keyframes vcFloatUp { from{opacity:1; transform:translateY(0) scale(1)} to {opacity:0; transform:translateY(-52px) scale(1.25)} }
  @keyframes vcPop { 0%{transform:scale(.3); opacity:1} 75%{transform:scale(1.35); opacity:.9} 100%{transform:scale(1.7); opacity:0} }
  @keyframes vcSweep { from{ transform: translateX(-120%) } to { transform: translateX(120%) } }
  @keyframes vcShimmer { 0%,100%{ filter: brightness(1) drop-shadow(0 0 8px rgba(150,220,255,.55)) } 50% { filter: brightness(1.5) drop-shadow(0 0 26px rgba(180,235,255,.95)) } }
  @keyframes vcInsultFly { 0% { left: 62%; transform:scale(.5); opacity:.9 } 100% { left: 20%; transform: scale(1.15); opacity:1 } }
  @keyframes vcStrikeFly { 0% { left:26%; top:46%; transform:scale(.5) rotate(0deg); opacity:1 } 100% { left:66%; top:42%; transform: scale(1.2) rotate(240deg); opacity:1 } }
  @keyframes vcGlowPulse { 0%,100%{ opacity:.45 } 50%{ opacity:1 } }
  @keyframes vcSpinSlow { to { transform: rotate(360deg) } }
  @keyframes vcFadeIn { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
  @keyframes vcAwaken { 0% { transform:scale(.6); opacity:0 } 60% { transform:scale(1.12); opacity:1 } 100% { transform:scale(1); opacity:1 } }
  .vc-fadein { animation: vcFadeIn .45s ease-out both; }
`;

/* ---------------- SVG ART ---------------- */

function SludgeMonsterSVG({ armor = 0, purity = 0, hurt = false, id = "m" }) {
  const bright = 1 + purity * 0.16;
  const sat = Math.max(0.35, 1 - purity * 0.22);
  return (
    <svg
      viewBox="0 0 200 185"
      className="w-full h-full"
      style={{
        filter: `saturate(${sat}) brightness(${bright}) ${hurt ? "brightness(1.9)" : ""}`,
        transition: "filter .4s",
      }}
    >
      <defs>
        <radialGradient id={`sludgeG${id}`} cx="50%" cy="35%" r="75%">
          <stop offset="0%" stopColor="#5b4a6b" />
          <stop offset="55%" stopColor="#3a2c4a" />
          <stop offset="100%" stopColor="#191223" />
        </radialGradient>
      </defs>
      <g style={{ animation: "vcWobble 2.4s ease-in-out infinite", transformOrigin: "50% 100%" }}>
        {/* asymmetrical turbulent blob body */}
        <path
          d="M28,178 C6,150 22,116 40,100 C26,74 50,42 78,52 C86,18 132,12 148,44 C178,36 196,78 172,102 C194,126 180,164 150,176 C120,188 60,190 28,178 Z"
          fill={`url(#sludgeG${id})`}
          stroke="#120c1c"
          strokeWidth="3"
        />
        {/* drips */}
        <ellipse cx="34" cy="180" rx="10" ry="5" fill="#241a33" />
        <ellipse cx="168" cy="181" rx="13" ry="5" fill="#241a33" />
        <path d="M60,175 q4,14 -2,16 q-7,-3 -4,-16 Z" fill="#2c2140" />
        <path d="M140,178 q5,12 -1,15 q-8,-2 -5,-15 Z" fill="#2c2140" />
        {/* bubbles */}
        <circle cx="55" cy="90" r="6" fill="#4c3b63" opacity="0.8" />
        <circle cx="150" cy="70" r="5" fill="#4c3b63" opacity="0.8" />
        <circle cx="120" cy="150" r="7" fill="#4c3b63" opacity="0.7" />
        {/* uneven angry eyes */}
        <circle cx="76" cy="80" r="13" fill="#f5e14b" />
        <circle cx="130" cy="72" r="9" fill="#f5e14b" />
        <circle cx="78" cy="82" r="5" fill="#1a1226" />
        <circle cx="131" cy="74" r="3.6" fill="#1a1226" />
        <path d="M60,64 L92,74" stroke="#120c1c" strokeWidth="6" strokeLinecap="round" />
        <path d="M144,62 L118,68" stroke="#120c1c" strokeWidth="6" strokeLinecap="round" />
        {/* jagged mouth */}
        <path
          d="M70,116 L82,108 L92,120 L104,106 L116,120 L128,108 L138,118"
          fill="none"
          stroke="#120c1c"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* sludge armor plates */}
        {armor >= 1 && (
          <polygon
            points="30,120 62,108 70,140 44,158"
            fill="#0f0a18"
            stroke="#5b4a6b"
            strokeWidth="2.5"
          />
        )}
        {armor >= 2 && (
          <polygon
            points="138,124 172,112 176,148 148,160"
            fill="#0f0a18"
            stroke="#5b4a6b"
            strokeWidth="2.5"
          />
        )}
      </g>
    </svg>
  );
}

function AngelSVG({ energy = 100, shield = false, id = "a" }) {
  const core = clamp(energy / 40, 0, 1);
  const wings = clamp((energy - 30) / 40, 0, 1);
  const halo = clamp((energy - 60) / 30, 0, 1);
  const aura = clamp((energy - 85) / 15, 0, 1);
  return (
    <svg viewBox="0 0 220 265" className="w-full h-full overflow-visible">
      <defs>
        <linearGradient id={`angCore${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#a5f3fc" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <linearGradient id={`angWing${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#cffafe" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.5" />
        </linearGradient>
        <radialGradient id={`angAura${id}`} cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* aura */}
      <circle cx="110" cy="130" r="105" fill={`url(#angAura${id})`} opacity={aura} style={{ animation: "vcGlowPulse 2.6s ease-in-out infinite" }} />
      {/* shield bubble */}
      {shield && (
        <circle cx="110" cy="130" r="98" fill="none" stroke="#67e8f9" strokeWidth="4" strokeDasharray="14 10" opacity="0.9" style={{ animation: "vcSpinSlow 7s linear infinite", transformOrigin: "110px 130px" }} />
      )}
      <g style={{ animation: "vcBob 3.2s ease-in-out infinite" }}>
        {/* wings — geometric crystal fans */}
        <g opacity={wings}>
          <polygon points="70,118 14,80 52,142" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
          <polygon points="68,142 4,128 58,168" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
          <polygon points="72,164 22,192 68,186" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
          <polygon points="150,118 206,80 168,142" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
          <polygon points="152,142 216,128 162,168" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
          <polygon points="148,164 198,192 152,186" fill={`url(#angWing${id})`} stroke="#e0f2fe" strokeWidth="1.5" />
        </g>
        {/* halo */}
        <ellipse cx="110" cy="30" rx="34" ry="9" fill="none" stroke="#fef3c7" strokeWidth="5" opacity={halo} style={{ filter: "drop-shadow(0 0 6px #fde68a)" }} />
        <g opacity={core}>
          {/* head — small diamond */}
          <polygon points="110,44 127,66 110,88 93,66" fill={`url(#angCore${id})`} stroke="#ffffff" strokeWidth="2" />
          {/* gentle face */}
          <circle cx="103" cy="64" r="2.2" fill="#0369a1" />
          <circle cx="117" cy="64" r="2.2" fill="#0369a1" />
          <path d="M104,73 Q110,78 116,73" fill="none" stroke="#0369a1" strokeWidth="2" strokeLinecap="round" />
          {/* crystalline body */}
          <polygon points="110,92 150,148 110,242 70,148" fill={`url(#angCore${id})`} stroke="#ffffff" strokeWidth="2.5" style={{ filter: "drop-shadow(0 0 12px rgba(125,211,252,.8))" }} />
          {/* facet lines */}
          <path d="M110,92 L110,242 M70,148 L150,148 M110,92 L84,180 M110,92 L136,180" stroke="#ffffff" strokeWidth="1.4" opacity="0.55" fill="none" />
          {/* floating shards */}
          <polygon points="48,210 56,222 48,234 40,222" fill="#a5f3fc" opacity="0.9" style={{ animation: "vcBob 2.4s ease-in-out infinite" }} />
          <polygon points="172,206 180,218 172,230 164,218" fill="#a5f3fc" opacity="0.9" style={{ animation: "vcBob 2.8s ease-in-out .4s infinite" }} />
        </g>
      </g>
    </svg>
  );
}

function ChaliceSVG() {
  return (
    <svg viewBox="0 0 120 112" className="w-full h-full overflow-visible">
      <defs>
        <linearGradient id="chalG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id="chalW" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a5f3fc" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <g style={{ filter: "drop-shadow(0 0 10px rgba(103,232,249,.8))" }}>
        <path d="M18,14 C18,58 42,74 60,74 C78,74 102,58 102,14 Z" fill="url(#chalG)" stroke="#f0f9ff" strokeWidth="3" />
        <ellipse cx="60" cy="22" rx="38" ry="9" fill="url(#chalW)" style={{ animation: "vcGlowPulse 1.8s ease-in-out infinite" }} />
        <rect x="55" y="74" width="10" height="18" rx="3" fill="url(#chalG)" stroke="#f0f9ff" strokeWidth="2" />
        <ellipse cx="60" cy="98" rx="27" ry="8" fill="url(#chalG)" stroke="#f0f9ff" strokeWidth="2.5" />
        <path d="M60,2 l3,7 7,3 -7,3 -3,7 -3,-7 -7,-3 7,-3 Z" fill="#fef9c3" style={{ animation: "vcTwinkle 1.6s ease-in-out infinite" }} />
      </g>
    </svg>
  );
}

function CrystalSculptureSVG() {
  return (
    <svg viewBox="0 0 220 240" className="w-full h-full overflow-visible" style={{ animation: "vcShimmer 2.6s ease-in-out infinite" }}>
      <defs>
        <linearGradient id="cryG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#a5f3fc" />
          <stop offset="100%" stopColor="#c4b5fd" />
        </linearGradient>
        <linearGradient id="cryG2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="100%" stopColor="#818cf8" />
        </linearGradient>
      </defs>
      {/* base */}
      <ellipse cx="110" cy="226" rx="86" ry="14" fill="#c7d2fe" opacity="0.7" />
      {/* main spire */}
      <polygon points="110,8 142,86 134,224 86,224 78,86" fill="url(#cryG)" stroke="#ffffff" strokeWidth="2.5" opacity="0.95" />
      <path d="M110,8 L110,224 M78,86 L142,86" stroke="#ffffff" strokeWidth="1.4" opacity="0.6" fill="none" />
      {/* side crystals */}
      <polygon points="58,96 80,150 74,224 44,224 40,150" fill="url(#cryG2)" stroke="#ffffff" strokeWidth="2" opacity="0.9" />
      <polygon points="164,110 184,158 178,224 148,224 144,158" fill="url(#cryG2)" stroke="#ffffff" strokeWidth="2" opacity="0.9" />
      <polygon points="92,150 104,180 100,224 82,224 80,180" fill="#e0f2fe" stroke="#ffffff" strokeWidth="1.5" opacity="0.85" />
      {/* sparkles */}
      {[
        [110, 40, 0],
        [58, 110, 0.4],
        [166, 128, 0.8],
        [132, 96, 1.2],
        [90, 190, 1.6],
      ].map(([x, y, dl], i) => (
        <path
          key={i}
          d={`M${x},${y - 8} l2.5,5.5 5.5,2.5 -5.5,2.5 -2.5,5.5 -2.5,-5.5 -5.5,-2.5 5.5,-2.5 Z`}
          fill="#fefce8"
          style={{ animation: `vcTwinkle 1.8s ease-in-out ${dl}s infinite` }}
        />
      ))}
    </svg>
  );
}

function KidPia({ crying }) {
  return (
    <g>
      {/* kneeling body — pink dress */}
      <path d="M180,352 Q200,318 222,352 L218,368 L184,368 Z" fill="#f472b6" stroke="#be185d" strokeWidth="2" />
      {/* arm reaching to blocks */}
      <path d="M215,336 Q236,336 246,346" fill="none" stroke="#fcd9b6" strokeWidth="8" strokeLinecap="round" />
      {/* head */}
      <circle cx="201" cy="308" r="17" fill="#fcd9b6" stroke="#e0a878" strokeWidth="1.5" />
      {/* hair with pigtails */}
      <path d="M184,304 Q184,288 201,288 Q218,288 218,304 L218,298 Q218,286 201,286 Q184,286 184,298 Z" fill="#6b3f23" />
      <path d="M186,300 Q182,292 190,289 Q184,297 188,304 Z" fill="#6b3f23" />
      <circle cx="182" cy="310" r="5.5" fill="#6b3f23" />
      <circle cx="220" cy="310" r="5.5" fill="#6b3f23" />
      {/* face */}
      <circle cx="195" cy="308" r="2" fill="#3b2314" />
      <circle cx="207" cy="308" r="2" fill="#3b2314" />
      {crying ? (
        <>
          <path d="M197,317 Q201,314 205,317" fill="none" stroke="#3b2314" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="193" cy="315" r="2" fill="#7dd3fc" />
          <circle cx="209" cy="316" r="2" fill="#7dd3fc" />
        </>
      ) : (
        <path d="M196,314 Q201,319 206,314" fill="none" stroke="#3b2314" strokeWidth="1.8" strokeLinecap="round" />
      )}
    </g>
  );
}

function KidMax() {
  return (
    <g>
      {/* legs */}
      <rect x="446" y="336" width="10" height="30" rx="4" fill="#374151" />
      <rect x="462" y="336" width="10" height="30" rx="4" fill="#374151" />
      {/* body */}
      <rect x="438" y="300" width="42" height="42" rx="10" fill="#60a5fa" stroke="#1d4ed8" strokeWidth="2" />
      {/* crossed arms */}
      <path d="M440,315 Q459,328 478,315" fill="none" stroke="#fcd9b6" strokeWidth="8" strokeLinecap="round" />
      {/* head */}
      <circle cx="459" cy="284" r="17" fill="#fcd9b6" stroke="#e0a878" strokeWidth="1.5" />
      {/* spiky hair */}
      <path d="M443,280 L447,268 L452,277 L457,266 L462,277 L468,268 L474,280 Q474,270 459,266 Q444,270 443,280 Z" fill="#1f2937" />
      {/* angry face */}
      <path d="M448,279 L456,283" stroke="#1f2937" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M470,279 L462,283" stroke="#1f2937" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="453" cy="287" r="2" fill="#1f2937" />
      <circle cx="465" cy="287" r="2" fill="#1f2937" />
      <path d="M452,296 Q459,291 466,296" fill="none" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

function ParkSceneSVG({ step }) {
  const scattered = step >= 1;
  const puddleDark = step >= 2;
  const blockColors = ["#f87171", "#fb923c", "#facc15", "#4ade80", "#60a5fa", "#c084fc"];
  return (
    <svg viewBox="0 0 800 450" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7dd3fc" />
          <stop offset="70%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#fef9c3" />
        </linearGradient>
        <linearGradient id="grassG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#86efac" />
          <stop offset="100%" stopColor="#4ade80" />
        </linearGradient>
      </defs>
      <rect width="800" height="450" fill="url(#skyG)" />
      {/* sun */}
      <g style={{ animation: "vcGlowPulse 4s ease-in-out infinite" }}>
        <circle cx="700" cy="72" r="36" fill="#fde047" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <line
            key={a}
            x1={700 + 48 * Math.cos((a * Math.PI) / 180)}
            y1={72 + 48 * Math.sin((a * Math.PI) / 180)}
            x2={700 + 62 * Math.cos((a * Math.PI) / 180)}
            y2={72 + 62 * Math.sin((a * Math.PI) / 180)}
            stroke="#fde047"
            strokeWidth="6"
            strokeLinecap="round"
          />
        ))}
      </g>
      {/* clouds */}
      <g style={{ animation: "vcDrift 9s ease-in-out infinite" }}>
        <ellipse cx="150" cy="70" rx="46" ry="20" fill="#ffffff" opacity="0.95" />
        <ellipse cx="185" cy="60" rx="34" ry="17" fill="#ffffff" opacity="0.95" />
      </g>
      <g style={{ animation: "vcDrift 12s ease-in-out 1s infinite" }}>
        <ellipse cx="430" cy="52" rx="40" ry="16" fill="#ffffff" opacity="0.9" />
        <ellipse cx="463" cy="45" rx="27" ry="13" fill="#ffffff" opacity="0.9" />
      </g>
      {/* hills */}
      <path d="M0,300 Q200,220 420,295 T800,285 L800,450 L0,450 Z" fill="#a7f3d0" />
      {/* trees */}
      <g>
        <rect x="70" y="240" width="14" height="52" rx="5" fill="#92400e" />
        <circle cx="77" cy="222" r="34" fill="#22c55e" />
        <circle cx="55" cy="238" r="24" fill="#16a34a" />
        <circle cx="99" cy="238" r="24" fill="#16a34a" />
        <rect x="620" y="228" width="14" height="56" rx="5" fill="#92400e" />
        <circle cx="627" cy="210" r="36" fill="#22c55e" />
        <circle cx="604" cy="228" r="25" fill="#16a34a" />
        <circle cx="650" cy="228" r="25" fill="#16a34a" />
      </g>
      {/* playground slide */}
      <g>
        <polygon points="560,340 600,255 616,255 592,340" fill="#fb923c" stroke="#c2410c" strokeWidth="2.5" />
        <rect x="598" y="250" width="26" height="12" rx="5" fill="#fdba74" stroke="#c2410c" strokeWidth="2" />
        <line x1="622" y1="262" x2="622" y2="340" stroke="#c2410c" strokeWidth="5" />
      </g>
      {/* swing */}
      <g>
        <path d="M680,340 L706,258 L732,340" fill="none" stroke="#7c3aed" strokeWidth="6" strokeLinecap="round" />
        <line x1="706" y1="262" x2="706" y2="316" stroke="#6d28d9" strokeWidth="3" />
        <rect x="694" y="314" width="24" height="7" rx="3" fill="#a78bfa" />
      </g>
      {/* grass */}
      <rect y="340" width="800" height="110" fill="url(#grassG)" />
      <path d="M0,340 Q400,328 800,340 L800,352 Q400,342 0,352 Z" fill="#4ade80" />
      {/* flowers */}
      {[[60, 400], [130, 420], [540, 412], [740, 400], [660, 425]].map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="6" fill={i % 2 ? "#f472b6" : "#fbbf24"} />
          <circle cx={x} cy={y} r="2.5" fill="#fff7ed" />
        </g>
      ))}
      {/* puddle */}
      <ellipse
        cx="310"
        cy="416"
        rx="96"
        ry="21"
        fill={puddleDark ? "#241a38" : "#93c5fd"}
        stroke={puddleDark ? "#0f0a1c" : "#60a5fa"}
        strokeWidth="3"
        style={{ transition: "fill 1.2s, stroke 1.2s" }}
      />
      {puddleDark && step < 3 && (
        <g>
          <circle cx="285" cy="410" r="6" fill="#4c3b63" style={{ animation: "vcBob 1.1s ease-in-out infinite" }} />
          <circle cx="330" cy="414" r="8" fill="#4c3b63" style={{ animation: "vcBob 1.4s ease-in-out .3s infinite" }} />
          <circle cx="355" cy="408" r="5" fill="#4c3b63" style={{ animation: "vcBob 0.9s ease-in-out .5s infinite" }} />
        </g>
      )}
      {/* blocks: tidy tower vs scattered */}
      {!scattered ? (
        <g>
          {blockColors.map((c, i) => (
            <rect key={i} x={252 + (i % 2) * 2} y={334 - i * 17} width="40" height="16" rx="3" fill={c} stroke="#00000022" strokeWidth="1.5" />
          ))}
          <path d="M272,222 l4,9 9,4 -9,4 -4,9 -4,-9 -9,-4 9,-4 Z" fill="#fde047" style={{ animation: "vcTwinkle 2s ease-in-out infinite" }} />
        </g>
      ) : (
        <g>
          <rect x="238" y="342" width="40" height="16" rx="3" fill="#f87171" transform="rotate(-24 258 350)" />
          <rect x="286" y="348" width="40" height="16" rx="3" fill="#facc15" transform="rotate(14 306 356)" />
          <rect x="330" y="344" width="40" height="16" rx="3" fill="#4ade80" transform="rotate(-9 350 352)" />
          <rect x="262" y="356" width="40" height="16" rx="3" fill="#60a5fa" transform="rotate(30 282 364)" />
          <rect x="378" y="352" width="40" height="16" rx="3" fill="#c084fc" transform="rotate(-18 398 360)" />
        </g>
      )}
      {/* kids */}
      <KidPia crying={step >= 1} />
      {step >= 1 && <KidMax />}
    </svg>
  );
}

/* ---------------- MAIN COMPONENT ---------------- */
export default function VibeCrystalShowdown() {
  const [phase, setPhase] = useState("title"); // title | story | charge | battle | victory
  const [muted, setMuted] = useState(false);

  /* story state */
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [choiceMade, setChoiceMade] = useState(false);
  const [boost, setBoost] = useState(0);

  /* charge state */
  const [words, setWords] = useState([]);
  const [energy, setEnergy] = useState(0);
  const [chaliceX, setChaliceX] = useState(50);
  const [pops, setPops] = useState([]);
  const [caughtGood, setCaughtGood] = useState(0);
  const [angelAwake, setAngelAwake] = useState(false);

  /* battle state */
  const [angelHP, setAngelHP] = useState(100);
  const [monHP, setMonHP] = useState(100);
  const [armor, setArmor] = useState(2);
  const [shield, setShield] = useState(false);
  const [purity, setPurity] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fx, setFx] = useState(null);
  const [msg, setMsg] = useState("");
  const [floats, setFloats] = useState([]);
  const [faint, setFaint] = useState(false);
  const [purifying, setPurifying] = useState(false);
  const [crystalized, setCrystalized] = useState(false);

  /* refs */
  const areaRef = useRef(null);
  const chaliceRef = useRef(50);
  const energyRef = useRef(0);
  const keysRef = useRef({ l: false, r: false });
  const simRef = useRef({ words: [], spawnT: 0.6, nextId: 1, awake: false });
  const battleRef = useRef({ angelHP: 100, monHP: 100, armor: 2, shield: false, purity: 0 });
  const floatIdRef = useRef(1);

  const toggleMute = () => {
    _muted = !_muted;
    setMuted(_muted);
    if (!_muted) sfx.click();
  };

  /* ---------- STORY ---------- */
  const advanceStory = () => {
    sfx.click();
    if (step === 2) sfx.thud();
    if (step === 3) sfx.growl();
    if (step === 2) sfx.growl();
    setStep((s) => s + 1);
  };
  useEffect(() => {
    if (phase === "story" && step === 3) sfx.growl();
    if (phase === "story" && step === 2) sfx.thud();
  }, [phase, step]);

  const pickChoice = (c) => {
    if (choiceMade) return;
    if (c.good) {
      sfx.chime();
      setChoiceMade(true);
      setFeedback(c.result);
    } else {
      sfx.thud();
      setBoost((b) => Math.min(0.35, b + 0.15));
      setFeedback(c.result);
    }
  };

  /* ---------- CHARGE MINI-GAME ---------- */
  const setChalice = (x) => {
    const v = clamp(x, 5, 95);
    chaliceRef.current = v;
    setChaliceX(v);
  };
  const onAreaPointer = (e) => {
    const rect = areaRef.current && areaRef.current.getBoundingClientRect();
    if (!rect) return;
    setChalice(((e.clientX - rect.left) / rect.width) * 100);
  };

  useEffect(() => {
    if (phase !== "charge") return;
    const dn = (e) => {
      if (e.key === "ArrowLeft") keysRef.current.l = true;
      if (e.key === "ArrowRight") keysRef.current.r = true;
    };
    const up = (e) => {
      if (e.key === "ArrowLeft") keysRef.current.l = false;
      if (e.key === "ArrowRight") keysRef.current.r = false;
    };
    window.addEventListener("keydown", dn);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", dn);
      window.removeEventListener("keyup", up);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "charge") return;
    const S = simRef.current;
    S.words = [];
    S.spawnT = 0.7;
    S.awake = false;
    let raf;
    let last = performance.now();
    const stepFrame = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (S.awake) return; // frozen after awakening

      // held-arrow / keyboard movement
      if (keysRef.current.l) setChalice(chaliceRef.current - 62 * dt);
      if (keysRef.current.r) setChalice(chaliceRef.current + 62 * dt);

      // spawn
      S.spawnT -= dt;
      if (S.spawnT <= 0) {
        S.spawnT = 0.72 + Math.random() * 0.5;
        const good = Math.random() < 0.74;
        const list = good ? POS_WORDS : NEG_WORDS;
        S.words.push({
          id: S.nextId++,
          x: 8 + Math.random() * 84,
          y: -6,
          speed: 15 + Math.random() * 11,
          good,
          word: list[Math.floor(Math.random() * list.length)],
        });
      }

      // fall + catch
      const cx = chaliceRef.current;
      const kept = [];
      let dE = 0;
      let goodCt = 0;
      const newPops = [];
      for (const w of S.words) {
        w.y += w.speed * dt;
        if (w.y >= 76 && w.y <= 90 && Math.abs(w.x - cx) < 9.5) {
          if (w.good) {
            dE += 8;
            goodCt++;
            sfx.catchGood();
          } else {
            dE -= 6;
            sfx.catchBad();
          }
          newPops.push({ id: w.id, x: w.x, good: w.good });
        } else if (w.y < 108) kept.push(w);
      }
      S.words = kept;
      setWords([...kept]);
      if (goodCt) setCaughtGood((n) => n + goodCt);
      if (newPops.length) {
        setPops((p) => [...p, ...newPops]);
        newPops.forEach((np) =>
          setTimeout(() => setPops((p) => p.filter((x) => x.id !== np.id)), 700)
        );
      }
      if (dE !== 0) {
        energyRef.current = clamp(energyRef.current + dE, 0, 100);
        setEnergy(energyRef.current);
        if (energyRef.current >= 100 && !S.awake) {
          S.awake = true;
          setWords([]);
          setAngelAwake(true);
          sfx.chime();
          sfx.harmony();
          setTimeout(() => {
            setMsg("The Sludge Monster gurgles a challenge... Choose your first move!");
            setPhase("battle");
          }, 2300);
          return;
        }
      }
      raf = requestAnimationFrame(stepFrame);
    };
    raf = requestAnimationFrame(stepFrame);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  /* ---------- BATTLE ---------- */
  const B = battleRef;
  const setAngelBoth = (v) => {
    B.current.angelHP = v;
    setAngelHP(v);
  };
  const setMonBoth = (v) => {
    B.current.monHP = v;
    setMonHP(v);
  };
  const setArmorBoth = (v) => {
    B.current.armor = v;
    setArmor(v);
  };
  const setShieldBoth = (v) => {
    B.current.shield = v;
    setShield(v);
  };
  const setPurityBoth = (v) => {
    B.current.purity = v;
    setPurity(v);
  };

  const addFloat = (side, text, color) => {
    const id = floatIdRef.current++;
    setFloats((f) => [...f, { id, side, text, color }]);
    setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 900);
  };

  const startPurify = () => {
    setPurifying(true);
    setMsg("The last shadow dissolves into light...");
    sfx.purify();
    setTimeout(() => setCrystalized(true), 1000);
    setTimeout(() => setPhase("victory"), 3600);
  };

  const monsterTurn = useCallback(() => {
    if (B.current.monHP <= 0) return;
    const insult = Math.random() < 0.6;
    const power = Math.max(
      5,
      (insult ? 15 : 11) + Math.floor(Math.random() * 4) - B.current.purity * 3
    );
    sfx.growl();
    setFx(insult ? "insult" : "slap");
    if (insult) setTimeout(() => sfx.insult(), 250);
    setMsg(insult ? "The Sludge Monster hurls an INSULT BLAST! 💢" : "The Sludge Monster swings a wave of sludge!");
    setTimeout(() => {
      if (B.current.shield) {
        setShieldBoth(false);
        sfx.shield();
        sfx.chime();
        setFx("blocked");
        setMsg("✨ BLOCKED! The attack splashes off the Resonance Shield and turns into harmless bubbles!");
        setTimeout(() => {
          setFx(null);
          setBusy(false);
        }, 800);
      } else {
        const hp = Math.max(0, B.current.angelHP - power);
        setAngelBoth(hp);
        sfx.thud();
        setFx("hitAngel");
        addFloat("angel", `-${power}`, "#f9a8d4");
        setMsg(
          insult
            ? `Ouch! Mean words sting the Angel's light (-${power}).`
            : `Splat! Sludge dims the Angel's glow (-${power}).`
        );
        setTimeout(() => {
          setFx(null);
          if (hp <= 0) {
            setFaint(true);
            setMsg("The Angel's light flickers low...");
          } else {
            setBusy(false);
          }
        }, 800);
      }
    }, 900);
  }, []);

  const hitMonster = (dmg, message) => {
    const hp = Math.max(0, B.current.monHP - dmg);
    setMonBoth(hp);
    addFloat("mon", `-${dmg}`, "#a5f3fc");
    setFx("hitMon");
    setMsg(message);
    setTimeout(() => setFx(null), 550);
    if (hp <= 0) {
      setTimeout(startPurify, 700);
    } else {
      setTimeout(monsterTurn, 1400);
    }
  };

  const act = (kind) => {
    if (busy || purifying || faint) return;
    setBusy(true);
    if (kind === "shield") {
      sfx.shield();
      setFx("shieldCast");
      setShieldBoth(true);
      setMsg("🔔 Resonance Shield! A dome of singing crystal wraps around the Angel.");
      setTimeout(() => {
        setFx(null);
        monsterTurn();
      }, 1000);
    } else if (kind === "wave") {
      sfx.harmony();
      setFx("wave");
      setTimeout(() => {
        let dmg = 12 + Math.floor(Math.random() * 4) + B.current.purity;
        let note = "";
        if (B.current.armor > 0) {
          dmg = Math.ceil(dmg / 2);
          note = " The sludge armor dims the light — break it with Gratitude Strike!";
        }
        setPurityBoth(Math.min(3, B.current.purity + 1));
        hitMonster(dmg, `🌊 Harmony Wave! Geometric light flows through the sludge (-${dmg}). It looks a little calmer...${note}`);
      }, 750);
    } else if (kind === "strike") {
      sfx.strike();
      setFx("strike");
      setTimeout(() => {
        if (B.current.armor > 0) {
          setArmorBoth(B.current.armor - 1);
          hitMonster(6, "💎 Gratitude Strike! CRACK — a layer of sludge armor shatters into harmless goo! (-6)");
        } else {
          const dmg = 19 + Math.floor(Math.random() * 5);
          hitMonster(dmg, `💎 Gratitude Strike! Crystalline force slams into the monster (-${dmg})!`);
        }
      }, 650);
    }
  };

  const shineAgain = () => {
    sfx.chime();
    setAngelBoth(75);
    setFaint(false);
    setBusy(false);
    setMsg("You take a deep breath and remember every kind word. The Angel glows again! ✨");
  };

  /* ---------- RESET ---------- */
  const resetAll = () => {
    sfx.click();
    setPhase("title");
    setStep(0);
    setFeedback(null);
    setChoiceMade(false);
    setBoost(0);
    setWords([]);
    setEnergy(0);
    energyRef.current = 0;
    setChalice(50);
    setPops([]);
    setCaughtGood(0);
    setAngelAwake(false);
    setAngelBoth(100);
    setMonBoth(100);
    setArmorBoth(2);
    setShieldBoth(false);
    setPurityBoth(0);
    setBusy(false);
    setFx(null);
    setMsg("");
    setFloats([]);
    setFaint(false);
    setPurifying(false);
    setCrystalized(false);
    simRef.current = { words: [], spawnT: 0.6, nextId: 1, awake: false };
  };

  const startGame = () => {
    audioCtx();
    sfx.chime();
    setPhase("story");
  };

  /* ================= RENDER ================= */
  return (
    <div className="vc-root min-h-screen w-full bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 flex items-center justify-center p-2 sm:p-4 font-sans select-none">
      <style>{CSS}</style>
      <div className="w-full max-w-4xl">
        {/* header bar */}
        <div className="flex items-center justify-between px-2 pb-2">
          <div className="text-cyan-200 font-black tracking-wide text-sm sm:text-base drop-shadow">
            💠 Vibe Crystal Showdown
          </div>
          <button
            onClick={toggleMute}
            aria-label="toggle sound"
            className="text-lg bg-white/10 hover:bg-white/20 rounded-full w-9 h-9 flex items-center justify-center transition"
          >
            {muted ? "🔇" : "🔊"}
          </button>
        </div>

        <div className="relative w-full aspect-[16/10] min-h-[420px] rounded-3xl overflow-hidden shadow-2xl ring-4 ring-white/10 bg-slate-900">
          {/* ============ TITLE ============ */}
          {phase === "title" && (
            <div className="absolute inset-0 bg-gradient-to-b from-sky-900 via-indigo-950 to-purple-950 flex flex-col items-center justify-center text-center p-6 overflow-hidden">
              {/* twinkling stars */}
              {[...Array(18)].map((_, i) => (
                <div
                  key={i}
                  className="absolute text-yellow-100"
                  style={{
                    left: `${(i * 53) % 100}%`,
                    top: `${(i * 31) % 90}%`,
                    fontSize: 8 + (i % 3) * 5,
                    animation: `vcTwinkle ${1.4 + (i % 4) * 0.5}s ease-in-out ${i * 0.2}s infinite`,
                  }}
                >
                  ✦
                </div>
              ))}
              <div className="flex items-end gap-2 sm:gap-8 mb-4 vc-fadein">
                <div className="w-24 h-28 sm:w-36 sm:h-44">
                  <AngelSVG energy={100} id="title" />
                </div>
                <div className="text-3xl sm:text-5xl pb-4">⚡</div>
                <div className="w-24 h-24 sm:w-36 sm:h-36">
                  <SludgeMonsterSVG id="title" />
                </div>
              </div>
              <h1 className="text-3xl sm:text-5xl font-black bg-gradient-to-r from-cyan-300 via-white to-fuchsia-300 bg-clip-text text-transparent drop-shadow-lg vc-fadein">
                Vibe Crystal Showdown
              </h1>
              <p className="text-cyan-100/90 mt-3 max-w-md text-sm sm:text-base vc-fadein">
                Words have power. Catch the kind ones, awaken the Crystalline Water
                Angel, and turn bad vibes into something beautiful. 💖
              </p>
              <button
                onClick={startGame}
                className="mt-6 px-8 py-3 rounded-full text-lg font-bold text-indigo-950 bg-gradient-to-r from-cyan-300 to-fuchsia-300 hover:from-cyan-200 hover:to-fuchsia-200 shadow-lg shadow-cyan-500/30 hover:scale-105 active:scale-95 transition-transform"
              >
                ▶ Start the Story
              </button>
              <p className="text-white/40 text-xs mt-4">🔊 turn your sound on for magical music!</p>
            </div>
          )}

          {/* ============ PHASE 1: STORY ============ */}
          {phase === "story" && (
            <div className="absolute inset-0">
              <ParkSceneSVG step={step} />

              {/* floating mean words */}
              {step >= 1 && step < 3 && (
                <div className="absolute inset-0 pointer-events-none">
                  {[
                    ["DUMB!", "52%", "44%", 0],
                    ["WORST!", "60%", "38%", 0.35],
                    ["Hmph!", "45%", "50%", 0.7],
                  ].map(([w, l, t, dl], i) => (
                    <div
                      key={i}
                      className="absolute px-2.5 py-1 rounded-lg bg-slate-900/85 text-purple-300 font-black text-xs sm:text-sm border border-purple-700 shadow-lg"
                      style={{
                        left: l,
                        top: t,
                        animation:
                          step >= 2
                            ? `vcSink 1.6s ease-in ${dl}s forwards`
                            : `vcBob ${1.6 + i * 0.3}s ease-in-out infinite`,
                      }}
                    >
                      {w}
                    </div>
                  ))}
                </div>
              )}

              {/* sludge monster rising from the puddle */}
              {step >= 3 && (
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: "26%",
                    bottom: "12%",
                    width: `${150 * (1 + boost)}px`,
                    height: `${140 * (1 + boost)}px`,
                    animation: "vcRise 1.1s ease-out both",
                    transformOrigin: "50% 100%",
                    transition: "width .5s, height .5s",
                  }}
                >
                  <SludgeMonsterSVG id="story" />
                </div>
              )}

              {/* story text panel */}
              <div className="absolute bottom-0 inset-x-0 p-2 sm:p-4">
                <div className="bg-slate-950/85 backdrop-blur rounded-2xl border-2 border-cyan-400/40 p-3 sm:p-4 shadow-xl vc-fadein" key={`${step}-${feedback}`}>
                  {step < 4 ? (
                    <>
                      <p className="text-cyan-50 text-sm sm:text-base leading-relaxed">{STORY[step]}</p>
                      <div className="flex justify-end mt-2">
                        <button
                          onClick={advanceStory}
                          className="px-5 py-2 rounded-full font-bold text-sm text-indigo-950 bg-cyan-300 hover:bg-cyan-200 hover:scale-105 active:scale-95 transition-transform shadow"
                        >
                          Continue ➜
                        </button>
                      </div>
                    </>
                  ) : !choiceMade ? (
                    <>
                      <p className="text-cyan-50 text-sm sm:text-base mb-2">
                        {feedback || STORY[4]}
                      </p>
                      <div className="grid gap-1.5">
                        {CHOICES.map((c, i) => (
                          <button
                            key={i}
                            onClick={() => pickChoice(c)}
                            className="text-left text-xs sm:text-sm px-3 py-2 rounded-xl bg-indigo-900/70 hover:bg-indigo-700/80 border border-indigo-500/50 text-indigo-50 transition hover:translate-x-1"
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-cyan-50 text-sm sm:text-base leading-relaxed">{feedback}</p>
                      <p className="text-fuchsia-200 text-xs sm:text-sm mt-1.5 italic">
                        A crystal chalice appears in your hands, humming softly. Quick —
                        gather the glowing words before they fade!
                      </p>
                      <div className="flex justify-end mt-2">
                        <button
                          onClick={() => {
                            sfx.chime();
                            setPhase("charge");
                          }}
                          className="px-5 py-2 rounded-full font-bold text-sm text-indigo-950 bg-gradient-to-r from-cyan-300 to-fuchsia-300 hover:scale-105 active:scale-95 transition-transform shadow"
                        >
                          Raise the Chalice! ✨
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ============ PHASE 2: CHARGE-UP ============ */}
          {phase === "charge" && (
            <div
              ref={areaRef}
              onPointerMove={onAreaPointer}
              onPointerDown={onAreaPointer}
              className="absolute inset-0 touch-none bg-gradient-to-b from-indigo-950 via-purple-900 to-indigo-800 overflow-hidden"
              data-charge-area="true"
            >
              {/* stars */}
              {[...Array(14)].map((_, i) => (
                <div
                  key={i}
                  className="absolute text-yellow-100 pointer-events-none"
                  style={{
                    left: `${(i * 67) % 100}%`,
                    top: `${(i * 23) % 60}%`,
                    fontSize: 7 + (i % 3) * 4,
                    animation: `vcTwinkle ${1.5 + (i % 4) * 0.4}s ease-in-out ${i * 0.25}s infinite`,
                  }}
                >
                  ✦
                </div>
              ))}

              {/* instructions + meter */}
              <div className="absolute top-0 inset-x-0 p-2 sm:p-3 z-20 pointer-events-none">
                <p className="text-center text-cyan-100 text-xs sm:text-sm font-semibold drop-shadow mb-1.5">
                  Move the chalice to catch ✨ kind words — dodge the dark ones!
                </p>
                <div className="mx-auto max-w-md">
                  <div className="flex items-center gap-2">
                    <span className="text-base sm:text-lg">💠</span>
                    <div className="flex-1 h-4 rounded-full bg-slate-950/70 border border-cyan-400/40 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-300 to-fuchsia-300 transition-all duration-300"
                        style={{ width: `${energy}%` }}
                        data-energy={energy}
                      />
                    </div>
                    <span className="text-cyan-100 text-xs font-bold w-10 text-right">{energy}%</span>
                  </div>
                  <p className="text-center text-cyan-200/70 text-[10px] sm:text-xs mt-0.5">Crystal Energy</p>
                </div>
              </div>

              {/* the angel forming in the sky */}
              <div
                className="absolute left-1/2 -translate-x-1/2 pointer-events-none"
                style={{
                  top: "16%",
                  width: `${120 + energy * 0.9}px`,
                  height: `${140 + energy * 1.05}px`,
                  transition: "width .5s, height .5s",
                  animation: angelAwake ? "vcAwaken 1.2s ease-out both" : undefined,
                }}
              >
                <AngelSVG energy={energy} id="charge" />
              </div>

              {/* falling words */}
              {words.map((w) => (
                <div
                  key={w.id}
                  data-word
                  data-good={w.good ? "1" : "0"}
                  className={
                    "absolute -translate-x-1/2 px-2.5 py-1 rounded-full font-bold text-xs sm:text-sm pointer-events-none whitespace-nowrap " +
                    (w.good
                      ? "bg-cyan-100/20 text-cyan-100 border border-cyan-200/60 shadow-[0_0_12px_rgba(103,232,249,0.7)]"
                      : "bg-slate-950/90 text-purple-400 border border-purple-800")
                  }
                  style={{ left: `${w.x}%`, top: `${w.y}%` }}
                >
                  {w.good ? `✨ ${w.word}` : w.word}
                </div>
              ))}

              {/* catch pops */}
              {pops.map((p) => (
                <div
                  key={`pop${p.id}`}
                  className="absolute -translate-x-1/2 text-2xl pointer-events-none"
                  style={{ left: `${p.x}%`, top: "78%", animation: "vcPop .65s ease-out both" }}
                >
                  {p.good ? "✨" : "💨"}
                </div>
              ))}

              {/* chalice */}
              <div
                className="absolute -translate-x-1/2 pointer-events-none z-10"
                style={{ left: `${chaliceX}%`, top: "76%", width: "min(15%, 96px)" }}
                data-chalice
              >
                <ChaliceSVG />
              </div>

              {/* on-screen arrows */}
              <div className="absolute bottom-2 inset-x-0 flex justify-between px-3 z-20">
                {["l", "r"].map((k) => (
                  <button
                    key={k}
                    aria-label={k === "l" ? "move left" : "move right"}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      keysRef.current[k] = true;
                    }}
                    onPointerUp={() => (keysRef.current[k] = false)}
                    onPointerLeave={() => (keysRef.current[k] = false)}
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/10 hover:bg-white/20 active:bg-cyan-400/30 border-2 border-cyan-300/50 text-cyan-100 text-2xl font-black backdrop-blur transition"
                  >
                    {k === "l" ? "◀" : "▶"}
                  </button>
                ))}
              </div>

              {/* awakening flash */}
              {angelAwake && (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-cyan-100/20 backdrop-blur-[2px] pointer-events-none">
                  <div className="text-center vc-fadein">
                    <div className="text-4xl sm:text-6xl mb-2">✨</div>
                    <div className="text-xl sm:text-3xl font-black text-white drop-shadow-[0_0_16px_rgba(103,232,249,1)]">
                      The Crystalline Water Angel AWAKENS!
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============ PHASE 3: BATTLE ============ */}
          {phase === "battle" && (
            <div className="absolute inset-0 bg-gradient-to-b from-slate-950 via-indigo-950 to-purple-950 overflow-hidden">
              {/* moon + stars */}
              <div className="absolute right-[8%] top-[5%] w-12 h-12 rounded-full bg-yellow-100/90 shadow-[0_0_30px_rgba(254,240,138,.6)]" />
              {[...Array(12)].map((_, i) => (
                <div
                  key={i}
                  className="absolute text-yellow-100 pointer-events-none"
                  style={{
                    left: `${(i * 71) % 100}%`,
                    top: `${(i * 17) % 42}%`,
                    fontSize: 7 + (i % 3) * 4,
                    animation: `vcTwinkle ${1.6 + (i % 3) * 0.5}s ease-in-out ${i * 0.3}s infinite`,
                  }}
                >
                  ✦
                </div>
              ))}
              {/* arena floor */}
              <div className="absolute bottom-0 inset-x-0 h-[26%] bg-gradient-to-t from-slate-900 to-indigo-900/40" />
              <div className="absolute bottom-[16%] left-[8%] w-[30%] h-3 rounded-full bg-cyan-400/25 blur-sm" />
              <div className="absolute bottom-[16%] right-[6%] w-[32%] h-3 rounded-full bg-purple-900/60 blur-sm" />

              {/* health bars */}
              <div className="absolute top-0 inset-x-0 p-2 sm:p-3 flex gap-3 sm:gap-8 z-20">
                <div className="flex-1">
                  <div className="flex justify-between text-[10px] sm:text-xs font-bold text-cyan-200 mb-0.5">
                    <span>💠 Crystalline Angel {shield && "🛡️"}</span>
                    <span data-angel-hp={angelHP}>{angelHP}/100</span>
                  </div>
                  <div className="h-3.5 rounded-full bg-slate-950/80 border border-cyan-400/40 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-300 transition-all duration-500"
                      style={{ width: `${angelHP}%` }}
                    />
                  </div>
                </div>
                <div className="flex-1">
                  <div className="flex justify-between text-[10px] sm:text-xs font-bold text-purple-300 mb-0.5">
                    <span data-mon-hp={monHP}>{monHP}/100</span>
                    <span>
                      Sludge Monster{" "}
                      {Array.from({ length: armor }).map((_, i) => (
                        <span key={i}>🪨</span>
                      ))}
                    </span>
                  </div>
                  <div className="h-3.5 rounded-full bg-slate-950/80 border border-purple-500/40 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-purple-600 to-fuchsia-500 transition-all duration-500 ml-auto"
                      style={{ width: `${monHP}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* ANGEL */}
              <div
                className="absolute z-10"
                style={{
                  left: "9%",
                  bottom: "17%",
                  width: "min(24%, 190px)",
                  aspectRatio: "220/265",
                  animation: fx === "hitAngel" ? "vcShake .5s ease-in-out" : undefined,
                }}
              >
                <AngelSVG energy={100} shield={shield} id="battle" />
                {floats
                  .filter((f) => f.side === "angel")
                  .map((f) => (
                    <div
                      key={f.id}
                      className="absolute left-1/2 top-[20%] -translate-x-1/2 font-black text-xl sm:text-2xl pointer-events-none"
                      style={{ color: f.color, animation: "vcFloatUp .9s ease-out both", textShadow: "0 0 8px rgba(0,0,0,.6)" }}
                    >
                      {f.text}
                    </div>
                  ))}
              </div>

              {/* MONSTER / CRYSTAL */}
              <div
                className="absolute z-10"
                style={{ right: "6%", bottom: "16%", width: "min(30%, 230px)", aspectRatio: "200/185" }}
              >
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    opacity: crystalized ? 0 : 1,
                    transition: "opacity 1.6s",
                    animation: fx === "hitMon" ? "vcShake .5s ease-in-out" : undefined,
                  }}
                >
                  <SludgeMonsterSVG armor={armor} purity={purity} hurt={fx === "hitMon"} id="battle" />
                </div>
                {crystalized && (
                  <div className="absolute inset-0" style={{ animation: "vcAwaken 1.6s ease-out both" }}>
                    <CrystalSculptureSVG />
                  </div>
                )}
                {floats
                  .filter((f) => f.side === "mon")
                  .map((f) => (
                    <div
                      key={f.id}
                      className="absolute left-1/2 top-[12%] -translate-x-1/2 font-black text-xl sm:text-2xl pointer-events-none"
                      style={{ color: f.color, animation: "vcFloatUp .9s ease-out both", textShadow: "0 0 8px rgba(0,0,0,.6)" }}
                    >
                      {f.text}
                    </div>
                  ))}
              </div>

              {/* FX: harmony beam */}
              {fx === "wave" && (
                <div
                  className="absolute z-20 pointer-events-none"
                  style={{
                    left: "28%",
                    right: "26%",
                    top: "46%",
                    height: "16px",
                    transformOrigin: "left center",
                    animation: "vcBeam .8s ease-out both",
                    background:
                      "linear-gradient(90deg, rgba(165,243,252,.2), rgba(255,255,255,.95), rgba(232,121,249,.7))",
                    boxShadow: "0 0 24px rgba(165,243,252,.9)",
                    borderRadius: "999px",
                  }}
                >
                  <div className="absolute -top-3 left-1/4 text-cyan-100 text-lg" style={{ animation: "vcSpinSlow 1s linear infinite" }}>◆</div>
                  <div className="absolute -bottom-3 left-2/3 text-fuchsia-200 text-lg" style={{ animation: "vcSpinSlow .8s linear infinite" }}>◆</div>
                </div>
              )}

              {/* FX: gratitude shard */}
              {fx === "strike" && (
                <div
                  className="absolute z-20 text-3xl sm:text-5xl pointer-events-none"
                  style={{ animation: "vcStrikeFly .6s ease-in both", filter: "drop-shadow(0 0 10px #a5f3fc)" }}
                >
                  💎
                </div>
              )}

              {/* FX: insult blast */}
              {(fx === "insult" || fx === "slap") && (
                <div
                  className="absolute z-20 top-[46%] px-3 py-1.5 rounded-2xl bg-slate-950 border-2 border-purple-600 text-purple-300 font-black text-sm sm:text-base pointer-events-none"
                  style={{ animation: "vcInsultFly .85s ease-in both", boxShadow: "0 0 16px rgba(147,51,234,.6)" }}
                >
                  {fx === "insult" ? "BLEHHH!! 💢" : "SPLAT! 🟣"}
                </div>
              )}

              {/* FX: blocked sparkle */}
              {fx === "blocked" && (
                <div className="absolute z-20 left-[18%] top-[38%] text-4xl sm:text-6xl pointer-events-none" style={{ animation: "vcPop .8s ease-out both" }}>
                  🫧✨
                </div>
              )}

              {/* purification sweep */}
              {purifying && (
                <>
                  <div
                    className="absolute inset-y-0 z-30 pointer-events-none"
                    style={{
                      width: "70%",
                      background:
                        "linear-gradient(90deg, transparent, rgba(255,255,255,.95), rgba(165,243,252,.85), transparent)",
                      animation: "vcSweep 2.4s ease-in-out both",
                    }}
                  />
                  {[...Array(10)].map((_, i) => (
                    <div
                      key={i}
                      className="absolute z-30 text-xl sm:text-2xl pointer-events-none"
                      style={{
                        left: `${8 + i * 9}%`,
                        top: `${15 + ((i * 37) % 60)}%`,
                        animation: `vcTwinkle 1.2s ease-in-out ${i * 0.15}s infinite`,
                      }}
                    >
                      ✨
                    </div>
                  ))}
                </>
              )}

              {/* message box */}
              <div className="absolute bottom-[23%] sm:bottom-[24%] inset-x-0 px-3 z-20 pointer-events-none">
                <div className="mx-auto max-w-xl bg-slate-950/80 backdrop-blur rounded-xl border border-cyan-400/30 px-3 py-1.5 text-center">
                  <p className="text-cyan-50 text-xs sm:text-sm leading-snug" data-battle-msg>
                    {msg}
                  </p>
                </div>
              </div>

              {/* action buttons */}
              <div className="absolute bottom-0 inset-x-0 p-2 sm:p-3 z-20">
                <div className="grid grid-cols-3 gap-1.5 sm:gap-3 max-w-2xl mx-auto">
                  <button
                    onClick={() => act("shield")}
                    disabled={busy || purifying || faint}
                    className="rounded-2xl px-1 py-2 sm:py-2.5 bg-gradient-to-b from-sky-500 to-blue-700 border-2 border-sky-300/70 text-white shadow-lg disabled:opacity-40 disabled:cursor-not-allowed hover:scale-[1.04] active:scale-95 transition-transform"
                  >
                    <div className="text-lg sm:text-2xl">🛡️</div>
                    <div className="font-black text-[11px] sm:text-sm leading-tight">Resonance Shield</div>
                    <div className="text-[9px] sm:text-[11px] opacity-80 leading-tight">blocks the next attack</div>
                  </button>
                  <button
                    onClick={() => act("wave")}
                    disabled={busy || purifying || faint}
                    className="rounded-2xl px-1 py-2 sm:py-2.5 bg-gradient-to-b from-cyan-400 to-teal-600 border-2 border-cyan-200/70 text-white shadow-lg disabled:opacity-40 disabled:cursor-not-allowed hover:scale-[1.04] active:scale-95 transition-transform"
                  >
                    <div className="text-lg sm:text-2xl">🌊</div>
                    <div className="font-black text-[11px] sm:text-sm leading-tight">Harmony Wave</div>
                    <div className="text-[9px] sm:text-[11px] opacity-80 leading-tight">purifies &amp; calms the sludge</div>
                  </button>
                  <button
                    onClick={() => act("strike")}
                    disabled={busy || purifying || faint}
                    className="rounded-2xl px-1 py-2 sm:py-2.5 bg-gradient-to-b from-fuchsia-500 to-purple-700 border-2 border-fuchsia-300/70 text-white shadow-lg disabled:opacity-40 disabled:cursor-not-allowed hover:scale-[1.04] active:scale-95 transition-transform"
                  >
                    <div className="text-lg sm:text-2xl">💎</div>
                    <div className="font-black text-[11px] sm:text-sm leading-tight">Gratitude Strike</div>
                    <div className="text-[9px] sm:text-[11px] opacity-80 leading-tight">shatters sludge armor</div>
                  </button>
                </div>
              </div>

              {/* faint overlay */}
              {faint && (
                <div className="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                  <div className="text-center max-w-sm vc-fadein">
                    <div className="text-4xl mb-2">🕯️</div>
                    <h3 className="text-xl sm:text-2xl font-black text-cyan-100">The Angel's light flickers low...</h3>
                    <p className="text-cyan-200/80 text-sm mt-2">
                      That's okay. Even angels need a moment. Take a deep breath and
                      remember every kind word you caught.
                    </p>
                    <button
                      onClick={shineAgain}
                      className="mt-4 px-6 py-2.5 rounded-full font-bold text-indigo-950 bg-gradient-to-r from-cyan-300 to-fuchsia-300 hover:scale-105 active:scale-95 transition-transform shadow-lg"
                    >
                      Shine Again ✨
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============ PHASE 4: VICTORY ============ */}
          {phase === "victory" && (
            <div className="absolute inset-0 bg-gradient-to-b from-sky-200 via-cyan-100 to-fuchsia-100 overflow-hidden flex items-center justify-center">
              {/* sparkle field */}
              {[...Array(16)].map((_, i) => (
                <div
                  key={i}
                  className="absolute pointer-events-none text-fuchsia-400"
                  style={{
                    left: `${(i * 61) % 100}%`,
                    top: `${(i * 29) % 95}%`,
                    fontSize: 9 + (i % 4) * 5,
                    animation: `vcTwinkle ${1.5 + (i % 4) * 0.5}s ease-in-out ${i * 0.2}s infinite`,
                  }}
                >
                  ✦
                </div>
              ))}
              <div className="relative flex flex-col sm:flex-row items-center gap-2 sm:gap-8 p-4 max-w-3xl">
                <div className="w-32 h-36 sm:w-52 sm:h-56 shrink-0" style={{ animation: "vcAwaken 1.2s ease-out both" }}>
                  <CrystalSculptureSVG />
                </div>
                <div className="bg-white/75 backdrop-blur rounded-3xl border-2 border-fuchsia-300/70 p-4 sm:p-6 shadow-2xl text-center sm:text-left vc-fadein">
                  <h2 className="text-2xl sm:text-4xl font-black bg-gradient-to-r from-cyan-600 via-indigo-600 to-fuchsia-600 bg-clip-text text-transparent">
                    ✨ Victory &amp; Grace ✨
                  </h2>
                  <p className="text-indigo-900 text-sm sm:text-base mt-2 leading-relaxed">
                    The Sludge Monster wasn't destroyed — it was <b>transformed</b>. All
                    those bad vibes are now a sculpture of pure crystal light, shimmering
                    in the park forever.
                  </p>
                  <p className="text-indigo-800/90 text-xs sm:text-sm mt-2 leading-relaxed italic">
                    Words and intentions change the structure of the world around us.
                    Cruel words make sludge. Kind, brave, grateful words build crystals.
                    Your vibes matter — choose them like the artist you are. 💖
                  </p>
                  <p className="text-fuchsia-700 font-bold text-xs sm:text-sm mt-3">
                    💠 Kind words caught: {caughtGood} — every single one became light!
                  </p>
                  <button
                    onClick={resetAll}
                    className="mt-4 px-7 py-2.5 rounded-full font-bold text-white bg-gradient-to-r from-indigo-500 to-fuchsia-500 hover:from-indigo-400 hover:to-fuchsia-400 shadow-lg hover:scale-105 active:scale-95 transition-transform"
                  >
                    🔄 Play Again
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-white/35 text-[11px] mt-2">
          mouse / touch / ◀ ▶ keys to move the chalice · a game about good vibes 💖
        </p>
      </div>
    </div>
  );
}

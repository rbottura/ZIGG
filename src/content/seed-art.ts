/**
 * The seed pack's pictures, drawn in code.
 *
 * §15 asks for a seed pack so the game is playable on first load, and §2
 * forbids fetching anything. So the seven "photographs" are SVG, generated
 * here and rasterised to JPEG at 2400×1800 before they go into the blob store
 * (`seed.ts`). Rasterising matters: a browser rasterises an SVG in an `<img>`
 * at its layout size, so a CSS-scaled SVG goes soft at max zoom, while a real
 * raster keeps sampling the decoded bitmap. A little JPEG mush at full zoom is
 * also exactly what a real photograph does, which is the point.
 *
 * Every subject was chosen for its micro-texture — seed spirals, stripes,
 * scales — because a crop of a flat colour is not a puzzle.
 */

/** The drawing coordinate space. The intrinsic size is set separately below. */
const W = 1200;
const H = 900;

export const SEED_ART_SIZE = { width: 2400, height: 1800 };

/**
 * `width`/`height` carry the *output* size while `viewBox` keeps the drawing
 * space at 1200×900. That makes the SVG's intrinsic size equal to the canvas
 * we rasterise onto, so `drawImage` is 1:1 and no browser has to guess whether
 * to re-rasterise the vector or upscale a smaller bitmap.
 */
function svg(defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SEED_ART_SIZE.width}" height="${SEED_ART_SIZE.height}" viewBox="0 0 ${W} ${H}">${defs}${body}</svg>`;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const round = (n: number) => Math.round(n * 100) / 100;

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const out = pa.map((v, i) => Math.round(v + (pb[i]! - v) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------------------
// 1. Sunflower — phyllotaxis seed head
// ---------------------------------------------------------------------------

function sunflower(): string {
  const cx = 600;
  const cy = 430;
  const disc = 186;

  const petals: string[] = [];
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 21 : 18;
    const len = ring === 0 ? 196 : 152;
    const wide = ring === 0 ? 46 : 38;
    const offset = ring === 0 ? 0 : 360 / count / 2;
    for (let i = 0; i < count; i++) {
      const angle = offset + (360 / count) * i + (i % 3) * 1.6;
      const dist = disc + len * 0.62;
      const tone = mix('#f6c33c', '#e07f14', ((i * 7) % 10) / 10);
      petals.push(
        `<ellipse cx="${cx}" cy="${cy - dist}" rx="${wide}" ry="${len}" fill="${tone}" transform="rotate(${round(angle)} ${cx} ${cy})" opacity="${ring === 0 ? 1 : 0.92}"/>`,
      );
    }
  }

  const seeds: string[] = [];
  const golden = 137.507;
  for (let i = 0; i < 520; i++) {
    const r = 8.1 * Math.sqrt(i);
    if (r > disc - 6) break;
    const a = rad(i * golden);
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    const t = r / disc;
    const fill = t < 0.72 ? mix('#3d2a14', '#8a6a2a', t / 0.72) : mix('#c8912c', '#f2c352', (t - 0.72) / 0.28);
    const size = 3.2 + t * 3.4;
    seeds.push(
      `<ellipse cx="${round(x)}" cy="${round(y)}" rx="${round(size * 1.25)}" ry="${round(size)}" fill="${fill}" transform="rotate(${round((i * golden) % 360)} ${round(x)} ${round(y)})"/>`,
    );
  }

  return svg(
    `<defs>
      <radialGradient id="sky" cx="30%" cy="20%" r="95%">
        <stop offset="0" stop-color="#a8c96a"/><stop offset="0.55" stop-color="#5d8236"/><stop offset="1" stop-color="#263a18"/>
      </radialGradient>
      <radialGradient id="disc" cx="42%" cy="38%" r="70%">
        <stop offset="0" stop-color="#6b4a1e"/><stop offset="1" stop-color="#2a1a0a"/>
      </radialGradient>
      <filter id="soft"><feGaussianBlur stdDeviation="26"/></filter>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     <g filter="url(#soft)" opacity="0.75">
       <circle cx="150" cy="760" r="150" fill="#94b855"/><circle cx="1080" cy="140" r="180" fill="#3f6024"/>
       <circle cx="980" cy="800" r="130" fill="#cfd96a"/><circle cx="230" cy="120" r="110" fill="#7fa347"/>
     </g>
     <path d="M 618 610 C 640 720, 630 820, 610 900 L 578 900 C 596 810, 600 700, 586 606 Z" fill="#4e7328"/>
     ${petals.join('')}
     <circle cx="${cx}" cy="${cy}" r="${disc}" fill="url(#disc)"/>
     ${seeds.join('')}`,
  );
}

// ---------------------------------------------------------------------------
// 2. Zebra — stripes clipped to a head-and-neck silhouette
// ---------------------------------------------------------------------------

function zebra(): string {
  const body = `M 40 900 L 20 596 C 170 452, 400 366, 604 296
    C 664 244, 712 198, 782 172 C 862 142, 954 156, 1016 202
    C 1082 250, 1122 306, 1106 350 C 1094 388, 1036 402, 986 384
    C 926 362, 874 330, 826 300 C 758 262, 700 274, 640 322
    C 512 414, 372 574, 292 736 C 254 812, 232 862, 220 900 Z`;
  const ears = `M 754 182 L 706 74 L 812 148 Z M 700 208 L 612 128 L 748 192 Z`;

  const stripes: string[] = [];
  for (let i = 0; i < 26; i++) {
    const x = -160 + i * 62;
    const width = 16 + ((i * 13) % 34);
    const bow = 34 + ((i * 17) % 46);
    stripes.push(
      `<path d="M ${x} -260 C ${x + bow} 230, ${x - bow} 660, ${x + bow * 0.4} 1160" stroke="#171310" stroke-width="${width}" fill="none" stroke-linecap="round"/>`,
    );
  }

  return svg(
    `<defs>
      <clipPath id="zclip"><path d="${body}"/><path d="${ears}"/></clipPath>
      <linearGradient id="savanna" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c9a768"/><stop offset="0.42" stop-color="#a8853f"/><stop offset="1" stop-color="#6a5122"/>
      </linearGradient>
      <filter id="haze"><feGaussianBlur stdDeviation="34"/></filter>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#savanna)"/>
     <g filter="url(#haze)" opacity="0.7">
       <ellipse cx="300" cy="250" rx="360" ry="130" fill="#dfc182"/>
       <ellipse cx="1000" cy="640" rx="300" ry="160" fill="#5c4519"/>
       <ellipse cx="120" cy="880" rx="280" ry="120" fill="#4d3a15"/>
     </g>
     <path d="${body}" fill="#f2ece1"/><path d="${ears}" fill="#e8e0d2"/>
     <g clip-path="url(#zclip)"><g transform="rotate(-34 600 450)">${stripes.join('')}</g></g>
     <path d="M 596 300 C 660 246, 712 200, 782 174 L 812 214 C 742 244, 686 292, 630 344 Z" fill="#171310" opacity="0.92"/>
     <path d="M 1106 350 C 1094 388, 1036 402, 986 384 C 1020 356, 1064 344, 1106 350 Z" fill="#2c2320"/>
     <ellipse cx="906" cy="240" rx="26" ry="20" fill="#120f0d" transform="rotate(16 906 240)"/>
     <ellipse cx="899" cy="234" rx="7" ry="5" fill="#ffffff" opacity="0.85"/>
     <ellipse cx="1064" cy="322" rx="15" ry="10" fill="#0f0c0a" transform="rotate(24 1064 322)"/>`,
  );
}

// ---------------------------------------------------------------------------
// 3. Watermelon — rind, flesh, seeds
// ---------------------------------------------------------------------------

function watermelon(): string {
  const cx = 600;
  const top = 250;
  const r = 520;

  const rind: string[] = [];
  for (let i = 0; i < 13; i++) {
    const a = -84 + i * 14;
    const x1 = cx + (r - 4) * Math.cos(rad(a));
    const y1 = top + (r - 4) * Math.sin(rad(a));
    const x2 = cx + (r - 66) * Math.cos(rad(a + 3));
    const y2 = top + (r - 66) * Math.sin(rad(a + 3));
    rind.push(
      `<path d="M ${round(x1)} ${round(y1)} Q ${round((x1 + x2) / 2 + 18)} ${round((y1 + y2) / 2)} ${round(x2)} ${round(y2)}" stroke="#1e4a20" stroke-width="${14 + (i % 3) * 7}" fill="none" stroke-linecap="round" opacity="0.85"/>`,
    );
  }

  const seeds: string[] = [];
  const placements = [
    [0.34, 0.36], [0.5, 0.3], [0.66, 0.36], [0.24, 0.5], [0.4, 0.54],
    [0.58, 0.53], [0.76, 0.5], [0.15, 0.66], [0.33, 0.7], [0.5, 0.72],
    [0.67, 0.7], [0.85, 0.66], [0.44, 0.86], [0.58, 0.86],
  ];
  placements.forEach(([u, v], i) => {
    const x = cx + (u! - 0.5) * 2 * (r - 120);
    const y = top + v! * (r - 60);
    const tilt = -30 + ((i * 37) % 60);
    seeds.push(
      `<g transform="translate(${round(x)} ${round(y)}) rotate(${tilt})">
        <path d="M 0 -21 C 13 -14, 15 10, 0 21 C -15 10, -13 -14, 0 -21 Z" fill="#1b1410"/>
        <path d="M -4 -12 C 1 -9, 2 0, -2 7" stroke="#5b4a3d" stroke-width="2.5" fill="none" opacity="0.7"/>
      </g>`,
    );
  });

  return svg(
    `<defs>
      <linearGradient id="cloth" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stop-color="#efe6d4"/><stop offset="1" stop-color="#cdbfa5"/>
      </linearGradient>
      <radialGradient id="flesh" cx="48%" cy="18%" r="92%">
        <stop offset="0" stop-color="#ff6b6b"/><stop offset="0.6" stop-color="#e8324a"/><stop offset="1" stop-color="#b01834"/>
      </radialGradient>
      <filter id="wshadow"><feGaussianBlur stdDeviation="22"/></filter>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#cloth)"/>
     <ellipse cx="620" cy="812" rx="520" ry="46" fill="#8d7c62" opacity="0.45" filter="url(#wshadow)"/>
     <path d="M ${cx - r} ${top} A ${r} ${r} 0 0 0 ${cx + r} ${top} Z" fill="#2f6b2c"/>
     ${rind.join('')}
     <path d="M ${cx - r + 42} ${top} A ${r - 42} ${r - 42} 0 0 0 ${cx + r - 42} ${top} Z" fill="#eaf3d8"/>
     <path d="M ${cx - r + 76} ${top} A ${r - 76} ${r - 76} 0 0 0 ${cx + r - 76} ${top} Z" fill="url(#flesh)"/>
     <path d="M ${cx - r + 76} ${top} A ${r - 76} ${r - 76} 0 0 0 ${cx + r - 76} ${top} Z" fill="none" stroke="#ffb0a8" stroke-width="5" opacity="0.35"/>
     ${seeds.join('')}
     <path d="M 180 300 C 320 460, 420 560, 470 700" stroke="#ff9b93" stroke-width="7" fill="none" opacity="0.25"/>
     <path d="M 1010 300 C 900 470, 820 580, 780 690" stroke="#ff9b93" stroke-width="7" fill="none" opacity="0.25"/>
     <rect y="${top - 12}" width="${W}" height="12" fill="#f4f7e6" opacity="0.5"/>`,
  );
}

// ---------------------------------------------------------------------------
// 4. Hot air balloon — gores
// ---------------------------------------------------------------------------

function balloon(): string {
  const cx = 600;
  const topY = 92;
  const botY = 660;
  const spread = 350;
  const gores = 10;
  const palette = ['#d94436', '#f4ead6', '#2f6fa8', '#f4ead6', '#e8a020'];

  const panels: string[] = [];
  for (let i = 0; i < gores; i++) {
    const u0 = -1 + (2 * i) / gores;
    const u1 = -1 + (2 * (i + 1)) / gores;
    panels.push(
      `<path d="M ${cx} ${topY}
        C ${round(cx + u0 * spread)} ${topY + 78}, ${round(cx + u0 * spread)} ${botY - 62}, ${cx} ${botY}
        C ${round(cx + u1 * spread)} ${botY - 62}, ${round(cx + u1 * spread)} ${topY + 78}, ${cx} ${topY} Z"
        fill="${palette[i % palette.length]}"/>`,
    );
  }

  const outline = `M ${cx} ${topY} C ${cx - spread} ${topY + 78}, ${cx - spread} ${botY - 62}, ${cx} ${botY}
                   C ${cx + spread} ${botY - 62}, ${cx + spread} ${topY + 78}, ${cx} ${topY} Z`;

  const weave: string[] = [];
  for (let i = 0; i < 6; i++) weave.push(`<line x1="534" y1="${772 + i * 12}" x2="666" y2="${772 + i * 12}" stroke="#6b4522" stroke-width="3" opacity="0.6"/>`);
  for (let i = 0; i < 8; i++) weave.push(`<line x1="${540 + i * 17}" y1="762" x2="${540 + i * 17}" y2="838" stroke="#6b4522" stroke-width="3" opacity="0.5"/>`);

  return svg(
    `<defs>
      <linearGradient id="air" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2e6f9e"/><stop offset="0.5" stop-color="#7fb6d9"/><stop offset="1" stop-color="#dbeaf0"/>
      </linearGradient>
      <clipPath id="bclip"><path d="${outline}"/></clipPath>
      <filter id="cloud"><feGaussianBlur stdDeviation="20"/></filter>
      <radialGradient id="flame" cx="50%" cy="60%" r="60%">
        <stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#ff8a1f" stop-opacity="0"/>
      </radialGradient>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#air)"/>
     <g filter="url(#cloud)" opacity="0.85" fill="#ffffff">
       <ellipse cx="180" cy="230" rx="170" ry="52"/><ellipse cx="270" cy="205" rx="110" ry="46"/>
       <ellipse cx="1020" cy="470" rx="200" ry="58"/><ellipse cx="930" cy="450" rx="120" ry="44"/>
       <ellipse cx="640" cy="810" rx="260" ry="50" opacity="0.6"/>
     </g>
     ${panels.join('')}
     <g clip-path="url(#bclip)" opacity="0.5">
       <rect x="0" y="330" width="${W}" height="26" fill="#1c2a33"/>
       <rect x="0" y="470" width="${W}" height="18" fill="#1c2a33"/>
     </g>
     <path d="${outline}" fill="none" stroke="#2a3238" stroke-width="4" opacity="0.35"/>
     <ellipse cx="${cx}" cy="${botY}" rx="86" ry="16" fill="#1c2a33" opacity="0.45"/>
     <g stroke="#3c3128" stroke-width="4">
       <line x1="530" y1="668" x2="536" y2="762"/><line x1="576" y1="676" x2="562" y2="762"/>
       <line x1="624" y1="676" x2="638" y2="762"/><line x1="670" y1="668" x2="664" y2="762"/>
     </g>
     <ellipse cx="${cx}" cy="716" rx="46" ry="26" fill="url(#flame)"/>
     <rect x="580" y="700" width="40" height="34" rx="6" fill="#4a4a4a"/>
     <rect x="528" y="756" width="144" height="86" rx="12" fill="#a9762f"/>
     ${weave.join('')}
     <rect x="528" y="756" width="144" height="86" rx="12" fill="none" stroke="#6b4522" stroke-width="5"/>`,
  );
}

// ---------------------------------------------------------------------------
// 5. Lighthouse — lantern room glass
// ---------------------------------------------------------------------------

function lighthouse(): string {
  const bands: string[] = [];
  for (let i = 0; i < 4; i++) {
    bands.push(`<rect x="440" y="${368 + i * 128}" width="320" height="64" fill="#c8352c"/>`);
  }
  const mullions: string[] = [];
  for (let i = 0; i < 5; i++) mullions.push(`<rect x="${548 + i * 26}" y="184" width="7" height="106" fill="#2f3a42"/>`);
  const rail: string[] = [];
  for (let i = 0; i < 15; i++) rail.push(`<rect x="${518 + i * 12}" y="300" width="5" height="30" fill="#2f3a42"/>`);

  const tower = `M 498 880 L 536 330 L 664 330 L 702 880 Z`;

  return svg(
    `<defs>
      <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1b2a4a"/><stop offset="0.45" stop-color="#5d5478"/><stop offset="1" stop-color="#f0a55c"/>
      </linearGradient>
      <linearGradient id="dusk2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#152344"/><stop offset="0.42" stop-color="#6a5279"/><stop offset="0.72" stop-color="#e0864f"/><stop offset="1" stop-color="#f6c07a"/>
      </linearGradient>
      <linearGradient id="ocean" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c98a58"/><stop offset="0.25" stop-color="#3d5a72"/><stop offset="1" stop-color="#16273a"/>
      </linearGradient>
      <clipPath id="tclip"><path d="${tower}"/></clipPath>
      <radialGradient id="lamp" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#fffbe8"/><stop offset="0.45" stop-color="#ffdf8a"/><stop offset="1" stop-color="#ffb43c" stop-opacity="0.15"/>
      </radialGradient>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#dusk2)"/>
     <circle cx="980" cy="560" r="54" fill="#ffd9a0" opacity="0.85"/>
     <rect y="606" width="${W}" height="294" fill="url(#ocean)"/>
     <g stroke="#8fb0c4" stroke-width="4" opacity="0.35" stroke-linecap="round">
       <line x1="80" y1="660" x2="240" y2="660"/><line x1="330" y1="700" x2="520" y2="700"/>
       <line x1="760" y1="672" x2="960" y2="672"/><line x1="140" y1="756" x2="400" y2="756"/>
       <line x1="820" y1="782" x2="1080" y2="782"/>
     </g>
     <path d="M 300 900 L 380 780 L 470 810 L 540 742 L 660 762 L 760 706 L 880 800 L 960 900 Z" fill="#20303c"/>
     <path d="M 220 900 L 330 812 L 430 856 L 560 800 L 700 846 L 860 810 L 1000 900 Z" fill="#16232e"/>
     <g opacity="0.4">
       <path d="M 600 236 L 60 60 L 60 420 Z" fill="#ffe6a8"/>
       <path d="M 600 236 L 1140 60 L 1140 420 Z" fill="#ffe6a8"/>
     </g>
     <path d="${tower}" fill="#eee7db"/>
     <g clip-path="url(#tclip)">${bands.join('')}
       <rect x="440" y="330" width="320" height="560" fill="url(#dusk)" opacity="0.12"/>
       <rect x="640" y="330" width="120" height="560" fill="#1b2a4a" opacity="0.18"/>
     </g>
     <path d="${tower}" fill="none" stroke="#3a4650" stroke-width="4"/>
     <rect x="506" y="296" width="188" height="38" rx="6" fill="#3f4a53"/>
     ${rail.join('')}
     <rect x="530" y="176" width="140" height="120" fill="#20303c"/>
     <rect x="540" y="184" width="120" height="106" fill="#7fb8cc" opacity="0.55"/>
     <ellipse cx="600" cy="238" rx="66" ry="58" fill="url(#lamp)"/>
     ${mullions.join('')}
     <path d="M 516 176 L 600 108 L 684 176 Z" fill="#2b3740"/>
     <rect x="592" y="76" width="16" height="36" rx="6" fill="#2b3740"/>
     <circle cx="600" cy="70" r="12" fill="#3f4a53"/>`,
  );
}

// ---------------------------------------------------------------------------
// 6. Peacock feather — the eye
// ---------------------------------------------------------------------------

function peacock(): string {
  const eyeX = 600;
  const eyeY = 340;

  const barbs: string[] = [];
  for (let i = 0; i < 150; i++) {
    const t = i / 149;
    const y = 250 + t * 660;
    const spread = 60 + Math.sin(t * Math.PI) * 250 + t * 60;
    const tone = mix('#1f6f5c', '#7fc24a', (Math.sin(i * 1.7) + 1) / 2);
    for (const dir of [-1, 1]) {
      const x2 = eyeX + dir * spread;
      const y2 = y + 70 + (i % 5) * 6;
      barbs.push(
        `<path d="M ${eyeX} ${round(y)} Q ${round(eyeX + dir * spread * 0.55)} ${round(y + 10)} ${round(x2)} ${round(y2)}" stroke="${tone}" stroke-width="2.6" fill="none" opacity="0.85"/>`,
      );
    }
  }

  const halo: string[] = [];
  for (let i = 0; i < 90; i++) {
    const a = rad((360 / 90) * i - 90);
    const r1 = 150;
    const r2 = 150 + 88 + Math.sin(i * 0.9) * 16;
    halo.push(
      `<line x1="${round(eyeX + r1 * Math.cos(a))}" y1="${round(eyeY + r1 * Math.sin(a) * 1.18)}" x2="${round(eyeX + r2 * Math.cos(a))}" y2="${round(eyeY + r2 * Math.sin(a) * 1.18)}" stroke="${mix('#1c6a52', '#c8a23a', (Math.sin(i * 0.7) + 1) / 2)}" stroke-width="3.4" opacity="0.9"/>`,
    );
  }

  return svg(
    `<defs>
      <radialGradient id="pbg" cx="50%" cy="40%" r="80%">
        <stop offset="0" stop-color="#16483c"/><stop offset="1" stop-color="#06181a"/>
      </radialGradient>
      <radialGradient id="core" cx="46%" cy="38%" r="70%">
        <stop offset="0" stop-color="#3b2a86"/><stop offset="0.55" stop-color="#171049"/><stop offset="1" stop-color="#070520"/>
      </radialGradient>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#pbg)"/>
     ${barbs.join('')}
     <line x1="${eyeX}" y1="${eyeY}" x2="${eyeX}" y2="900" stroke="#e8dfb8" stroke-width="7" opacity="0.75"/>
     ${halo.join('')}
     <ellipse cx="${eyeX}" cy="${eyeY}" rx="152" ry="176" fill="#0e5a4a"/>
     <ellipse cx="${eyeX}" cy="${eyeY}" rx="132" ry="154" fill="#b8862a"/>
     <ellipse cx="${eyeX}" cy="${eyeY + 6}" rx="112" ry="130" fill="#166b70"/>
     <ellipse cx="${eyeX}" cy="${eyeY + 10}" rx="88" ry="104" fill="#0f7f8c"/>
     <path d="M ${eyeX - 74} ${eyeY + 6} C ${eyeX - 74} ${eyeY - 74}, ${eyeX + 74} ${eyeY - 74}, ${eyeX + 74} ${eyeY + 6}
              C ${eyeX + 74} ${eyeY + 96}, ${eyeX - 74} ${eyeY + 96}, ${eyeX - 74} ${eyeY + 6} Z" fill="url(#core)"/>
     <ellipse cx="${eyeX - 22}" cy="${eyeY - 30}" rx="26" ry="20" fill="#6f5ad6" opacity="0.5"/>`,
  );
}

// ---------------------------------------------------------------------------
// 7. Pineapple — the scale lattice
// ---------------------------------------------------------------------------

function pineapple(): string {
  const cx = 600;
  const cy = 580;
  const rx = 232;
  const ry = 296;

  const scales: string[] = [];
  const stepX = 62;
  const stepY = 50;
  for (let row = -7; row < 8; row++) {
    for (let col = -6; col < 7; col++) {
      const x = cx + col * stepX + (row % 2 ? stepX / 2 : 0);
      const y = cy + row * stepY;
      const t = Math.min(1, Math.hypot((x - cx) / rx, (y - cy) / ry));
      const fill = mix('#f0c24a', '#9a6b1d', t * 0.85);
      scales.push(
        `<g transform="translate(${round(x)} ${round(y)})">
          <path d="M 0 -30 L 33 0 L 0 30 L -33 0 Z" fill="${fill}" stroke="#6b4713" stroke-width="3"/>
          <path d="M 0 -18 L 18 0 L 0 18 L -18 0 Z" fill="${mix(fill, '#5d3d10', 0.35)}" opacity="0.75"/>
          <path d="M -7 4 L 0 -9 L 7 4 Z" fill="#3f2a0c" opacity="0.8"/>
        </g>`,
      );
    }
  }

  const leaves: string[] = [];
  for (let i = 0; i < 13; i++) {
    const angle = -96 + i * 16 + ((i * 7) % 5);
    const len = 190 + ((i * 29) % 110);
    const tone = mix('#2e6b2a', '#8fc04a', ((i * 5) % 9) / 8);
    leaves.push(
      `<path d="M 0 0 C -24 ${-len * 0.4}, -12 ${-len * 0.8}, 0 ${-len} C 12 ${-len * 0.8}, 24 ${-len * 0.4}, 0 0 Z"
        fill="${tone}" stroke="#20431c" stroke-width="2.5" transform="rotate(${round(angle + 90)})"/>`,
    );
  }

  return svg(
    `<defs>
      <linearGradient id="table" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="#2b3a4a"/><stop offset="1" stop-color="#101820"/>
      </linearGradient>
      <clipPath id="pclip"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath>
      <radialGradient id="pshade" cx="34%" cy="28%" r="86%">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.28"/><stop offset="0.6" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.45"/>
      </radialGradient>
      <filter id="pshadow"><feGaussianBlur stdDeviation="24"/></filter>
    </defs>`,
    `<rect width="${W}" height="${H}" fill="url(#table)"/>
     <ellipse cx="640" cy="852" rx="270" ry="42" fill="#000000" opacity="0.55" filter="url(#pshadow)"/>
     <g transform="translate(${cx} 300)">${leaves.join('')}</g>
     <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#b8801f"/>
     <g clip-path="url(#pclip)">${scales.join('')}</g>
     <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#pshade)"/>
     <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#5d3d10" stroke-width="5"/>`,
  );
}

// ---------------------------------------------------------------------------

export const SEED_ART: Record<string, () => string> = {
  'img_seed_sunflower': sunflower,
  'img_seed_zebra': zebra,
  'img_seed_watermelon': watermelon,
  'img_seed_balloon': balloon,
  'img_seed_lighthouse': lighthouse,
  'img_seed_peacock': peacock,
  'img_seed_pineapple': pineapple,
};

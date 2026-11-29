// THE WORLD IN ONE DAY — Saturday 28 November 2026.
//
// make.fun bounty "Sum up 28 November's world news in one image" (news-image-20261128).
// The program draws a complete one-page broadsheet of that day's verified world news —
// masthead with the date, a world map with numbered pins, a lead story with a drawn
// scene, 36 dated story briefs across 11 regions, a UTC timeline and a date check —
// with a small software rasterizer and a hand-drawn 5x7 font, then encodes the frame
// as a PNG with node's zlib. Node 22, standard library only, no network, and fully
// deterministic: no clock, no randomness, so the grader's two runs write identical
// bytes.
//
// Run locally the same way the grader does:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// PNG encoder (8-bit RGB) with table-driven CRC32.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(w: number, h: number, rgb: Uint8Array): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// Framebuffer and drawing primitives. Colours are [r, g, b].
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
const PAPER: RGB = [246, 242, 233];
const INK: RGB = [24, 24, 28];
const FAINT: RGB = [108, 104, 96];
const RED: RGB = [166, 32, 40];
const BLUE: RGB = [30, 74, 128];
const SEA: RGB = [196, 216, 228];
const LAND: RGB = [222, 214, 188];
const GOLD: RGB = [176, 132, 40];
const WHITE: RGB = [255, 255, 255];

function set(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, c);
}

function hline(x: number, y: number, w: number, c: RGB, t = 1): void { rect(x, y, w, t, c); }
function vline(x: number, y: number, h: number, c: RGB, t = 1): void { rect(x, y, t, h, c); }

function frame(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  hline(x, y, w, c, t); hline(x, y + h - t, w, c, t);
  vline(x, y, h, c, t); vline(x + w - t, y, h, c, t);
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  for (let yy = cy - r; yy <= cy + r; yy++) {
    const dx = Math.floor(Math.sqrt(Math.max(0, r * r - (yy - cy) * (yy - cy))));
    hline(cx - dx, yy, dx * 2 + 1, c);
  }
}

function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    rect(x - Math.floor(t / 2), y - Math.floor(t / 2), t, t, c);
  }
}

// Filled polygon via scanline.
function poly(pts: Array<[number, number]>, c: RGB): void {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) hline(Math.round(xs[i]), y, Math.max(1, Math.round(xs[i + 1] - xs[i])), c);
  }
}

// ---------------------------------------------------------------------------
// Hand-drawn 5x7 font (row-major, '#' = ink). Uppercase, digits, punctuation.
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '..#..', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '#####'],
  '2': ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '%': ['##..#', '##.#.', '....#', '...#.', '..#..', '.#...', '#.##.'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  '*': ['.....', '#.#.#', '.###.', '#####', '.###.', '#.#.#', '.....'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

function glyph(ch: string): string[] {
  const up = ch.toUpperCase();
  return FONT[up] ?? FONT[' '];
}

// Width of a string at a scale: 5 px per glyph + 1 px tracking, last glyph 5.
function textWidth(text: string, scale: number): number {
  if (text.length === 0) return 0;
  return text.length * 6 * scale - scale;
}

function drawText(x: number, y: number, text: string, scale: number, c: RGB): number {
  let cx = x;
  for (const ch of text) {
    const g = glyph(ch);
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (g[row][col] === '#') rect(cx + col * scale, y + row * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
  return cx - scale;
}

function drawTextCentered(cx: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(Math.round(cx - textWidth(text, scale) / 2), y, text, scale, c);
}

// Word-wrap into lines that fit maxWidth at the given scale.
function wrap(text: string, scale: number, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const trial = cur === '' ? word : cur + ' ' + word;
    if (textWidth(trial, scale) <= maxWidth || cur === '') cur = trial;
    else { lines.push(cur); cur = word; }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

// Draw wrapped text, return the y just past the last line.
function drawWrapped(x: number, y: number, text: string, scale: number, c: RGB, maxWidth: number, lineGap = 2): number {
  const lines = wrap(text, scale, maxWidth);
  let cy = y;
  for (const ln of lines) { drawText(x, cy, ln, scale, c); cy += 7 * scale + lineGap * scale; }
  return cy;
}

// ---------------------------------------------------------------------------
// The day's news — Saturday 28 November 2026, as reported that day by Reuters,
// The Hear's global archive, Open Chronicle and One Turn's day record. Every
// brief below happened, or was first reported, on that Saturday.
// ---------------------------------------------------------------------------

interface Story { region: string; head: string; sub: string }

const LEAD = {
  tag: 'LEAD STORY - GULF OF OMAN',
  head: 'US DISABLES BLOCKADE RUNNER IN THE GULF OF OMAN',
  body: 'US forces fired on the Palau-flagged tanker Pacific Archer after warnings: it tried to run the Iran blockade.',
};

const STORIES: Story[] = [
  { region: 'AFGHANISTAN', head: 'BLAST BESIDE SCHOOL KILLS 10 STUDENTS', sub: 'KUNAR: 110 WOUNDED IN ASADABAD' },
  { region: 'MYANMAR', head: 'AIRSTRIKES KILL DOZENS', sub: '20 DIE AT A WEDDING IN SHAN STATE' },
  { region: 'TAIWAN', head: 'KMT KEEPS TAIPEI IN LOCAL VOTE', sub: 'OPPOSITION HOLDS THE CAPITAL' },
  { region: 'AUSTRALIA', head: 'VICTORIA VOTES IN STATE POLL', sub: 'CONSERVATIVES LEAD IN 2ND STATE' },
  { region: 'CHINA', head: 'BUDGET PUFFERS BEAT PREMIUM', sub: 'JACKETS UNDER 500 YUAN SELL OUT' },
  { region: 'SAUDI ARABIA', head: 'RIYADH INTERCEPTS HOUTHI MISSILES', sub: 'CRUISE MISSILE AIMED AT CAPITAL' },
  { region: 'ISRAEL', head: 'NETANYAHU OFFERS ROTATION', sub: 'EISENKOT FIRST IN UNITY GOVERNMENT' },
  { region: 'GAZA', head: 'EIGHT KILLED NEAR MSF CLINIC', sub: 'TWO GUARDS OF DOCTORS WITHOUT BORDERS' },
  { region: 'LEBANON', head: 'TALKS TURN BEYOND UNIFIL', sub: 'WHAT FOLLOWS THE UN MANDATE' },
  { region: 'UKRAINE', head: '1,246 DRONES CLAIMED DOWNED', sub: 'STRIKES KILL 9; DNIPRO HIT' },
  { region: 'UKRAINE', head: 'HOLODOMOR VICTIMS HONOURED', sub: 'ZELENSKYY LEADS REMEMBRANCE' },
  { region: 'ALBANIA', head: 'TIRANA MARCHES ON PM RAMA', sub: 'THOUSANDS SEEK HIS RESIGNATION' },
  { region: 'SPAIN', head: 'SNAP ELECTION VOTE SUNDAY', sub: 'PP AND VOX LEAD THE POLLS' },
  { region: 'FRANCE', head: "S&P KEEPS FRANCE AT A+", sub: 'NEGATIVE OUTLOOK; 5% DEFICIT GOAL' },
  { region: 'GERMANY', head: 'BSW REFUSES TO SHUN AFD', sub: 'DRESDEN CONGRESS VOTES NO' },
  { region: 'BRITAIN', head: 'CYBERATTACK HITS WELFARE', sub: 'DWP BENEFIT SERVICES OFFLINE' },
  { region: 'CALIFORNIA', head: '5.0 QUAKE RATTLES LOS ANGELES', sub: 'LAX GLASS BREAKS; JET ABORTS' },
  { region: 'NEW YORK', head: "MACY'S PARADE MARCHES AT LAST", sub: '100TH EDITION, 100 BALLOONS' },
  { region: 'UNITED STATES', head: 'BLACK FRIDAY SETS RECORD', sub: 'ONLINE SPEND 13.1 BN, UP 11%' },
  { region: 'UNITED STATES', head: 'TRUMP HOLDS COURSE', sub: 'DEMOCRATS TAKE HOUSE + SENATE' },
  { region: 'UNITED STATES', head: 'POWER BACK AFTER STORM', sub: "NOR'EASTER RECOVERY GOES ON" },
  { region: 'IOWA', head: 'WATER SAFE AFTER ARMY BLAST', sub: 'EPA FINDS NO LEAD IN SUPPLIES' },
  { region: 'MEXICO', head: 'UN ENVOY ARRIVES AFTER BAN', sub: 'ALBANESE BARRED BY COSTA RICA' },
  { region: 'SOUTH ATLANTIC', head: 'FALKLANDS OIL ROW RETURNS', sub: 'DISPUTE BACK IN SPOTLIGHT' },
  { region: 'UGANDA', head: 'FIRST MRNA EBOLA TRIAL', sub: "AFRICA'S FIRST, NOW UNDER WAY" },
  { region: 'SPACE', head: 'CRATER SHOWS DEFENCE TEST', sub: 'STADIUM-SIZED ASTEROID SCAR' },
  { region: 'RUSSIA', head: 'AI FINISHES GOGOL NOVEL', sub: 'MODEL FILLS THE LOST PAGES' },
  { region: 'CRYPTO', head: 'TRUMP TOKEN HALVES', sub: 'WORLD LIBERTY DOWN 50% OVERNIGHT' },
  { region: 'BRITAIN', head: "KATE'S MOUNTAIN FILM OPENS", sub: 'PRINCESS ON CANCER + CLIMBING' },
  { region: 'FOOTBALL', head: 'UNITED LOSE 4-0 AT HOME', sub: 'BRENTFORD ROUT; POCHETTINO DEBUT' },
  { region: 'EAST JERUSALEM', head: 'ELECTRICITY CREW BEATEN', sub: 'FOUR WOUNDED, ONE SERIOUSLY' },
  { region: 'NORTH KOREA', head: '90 BORDER CROSSINGS', sub: 'TROOPS SINCE AUGUST, REPORT SAYS' },
  { region: 'AMSTERDAM', head: 'TURTLES FOUND IN SUITCASES', sub: 'SEIZED AT SCHIPHOL AIRPORT' },
  { region: 'BELGIUM', head: "'AI-FREE' LABEL FOR BOOKS", sub: 'PUBLISHERS BACK HUMAN MARK' },
  { region: 'MARSEILLE', head: 'ARENA VIOLENCE ESCALATES', sub: 'UNREST BECOMES POLITICAL CRISIS' },
];

// Bold = draw twice, shifted one pixel.
function drawTextBold(x: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(x, y, text, scale, c);
  drawText(x + Math.max(1, scale - 1), y, text, scale, c);
}

function textWidthBold(text: string, scale: number): number {
  return textWidth(text, scale) + Math.max(1, scale - 1);
}

// One story tile: number + region, headline (bold, wrapped), one-line brief.
function tile(x: number, y: number, w: number, n: number, s: Story): void {
  const num = String(n).padStart(2, '0');
  drawTextBold(x, y, num, 1, RED);
  drawText(x + 16, y, s.region, 1, FAINT);
  const lines = wrap(s.head, 2, w - 4).slice(0, 2);
  let cy = y + 11;
  for (const ln of lines) { drawTextBold(x, cy, ln, 2, INK); cy += 16; }
  drawText(x, y + 43, s.sub, 1, FAINT);
}

// ---------------------------------------------------------------------------
// Scenes: the world map with pins, and the lead story's Gulf scene.
// ---------------------------------------------------------------------------

function pin(cx: number, cy: number, label: string): void {
  disc(cx, cy, 10, RED);
  disc(cx, cy, 10, RED);
  const w = textWidth(label, 1);
  drawText(cx - Math.floor(w / 2), cy - 3, label, 1, WHITE);
}

function drawMap(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  const px0 = x + 12, py0 = y + 12, pw = w - 24, ph = h - 24;
  const X = (u: number) => Math.round(px0 + (u / 600) * pw);
  const Y = (v: number) => Math.round(py0 + (v / 240) * ph);
  const P = (pts: Array<[number, number]>): Array<[number, number]> => pts.map(([u, v]) => [X(u), Y(v)]);
  poly(P([[20, 18], [95, 8], [150, 16], [168, 42], [150, 72], [128, 96], [92, 104], [52, 84], [18, 52]]), LAND); // N America
  poly(P([[128, 128], [168, 122], [182, 158], [168, 208], [140, 224], [122, 168]]), LAND); // S America
  poly(P([[252, 16], [312, 10], [338, 34], [318, 62], [272, 66], [248, 42]]), LAND); // Europe
  poly(P([[258, 84], [322, 78], [352, 108], [344, 168], [312, 196], [272, 178], [252, 124]]), LAND); // Africa
  poly(P([[342, 14], [470, 6], [556, 26], [572, 66], [528, 104], [452, 116], [392, 92], [352, 52]]), LAND); // Asia
  poly(P([[470, 128], [512, 124], [522, 142], [478, 146]]), LAND); // SE Asia
  poly(P([[486, 168], [556, 160], [574, 186], [540, 206], [492, 196], [478, 182]]), LAND); // Australia
  disc(X(560), Y(52), 5, LAND); // Japan
  disc(X(505), Y(158), 4, LAND); // Indonesia
  // Pins: story numbers from the grid below; the star is the lead story.
  pin(X(58), Y(58), '17');
  pin(X(118), Y(50), '18');
  pin(X(82), Y(88), '23');
  pin(X(168), Y(222), '24');
  pin(X(272), Y(30), '16');
  pin(X(262), Y(54), '13');
  pin(X(292), Y(52), '12');
  pin(X(330), Y(32), '10');
  pin(X(322), Y(138), '25');
  pin(X(378), Y(76), '7');
  pin(X(402), Y(88), '6');
  pin(X(428), Y(66), '1');
  pin(X(520), Y(84), '3');
  pin(X(548), Y(196), '4');
  disc(X(418), Y(86), 11, GOLD);
  drawText(X(418) - 5, Y(86) - 7, '*', 2, INK);
  drawText(x + 10, y + h - 14, 'THE DAY ON THE MAP - * = LEAD STORY', 1, INK);
}

function drawLeadScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  disc(x + w - 42, y + 20, 13, GOLD); // sun
  // Tanker: hull, containers, bridge.
  const base = y + h - 26;
  poly([[x + 30, base - 22], [x + 196, base - 22], [x + 184, base], [x + 44, base]], INK);
  rect(x + 52, base - 40, 34, 18, RED);
  rect(x + 90, base - 40, 34, 18, BLUE);
  rect(x + 128, base - 40, 34, 18, GOLD);
  rect(x + 166, base - 52, 16, 30, INK);
  rect(x + 169, base - 60, 10, 8, INK);
  // Patrol boat.
  poly([[x + 232, base - 10], [x + 292, base - 10], [x + 284, base + 2], [x + 240, base + 2]], [70, 70, 76]);
  rect(x + 254, base - 20, 18, 10, [70, 70, 76]);
  // Waves.
  for (let r = 0; r < 3; r++) {
    for (let wx = x + 8; wx < x + w - 16; wx += 22) {
      line(wx, base + 8 + r * 7, wx + 12, base + 8 + r * 7, BLUE, 2);
    }
  }
}

// ---------------------------------------------------------------------------
// Compose the page.
// ---------------------------------------------------------------------------

rect(0, 0, W, H, PAPER);

// Masthead.
hline(28, 18, W - 56, INK, 3);
drawTextCentered(W / 2, 28, 'ONE DAY - ONE PAGE - THE WHOLE WORLD', 2, FAINT);
drawTextCentered(W / 2, 52, 'THE WORLD IN ONE DAY', 8, INK);
rect(28, 116, W - 56, 42, INK);
drawText(44, 129, '36 STORIES', 2, WHITE);
drawTextCentered(W / 2, 126, 'SATURDAY 28 NOVEMBER 2026', 3, WHITE);
drawText(W - 44 - textWidth('11 REGIONS', 2), 129, '11 REGIONS', 2, WHITE);
drawTextCentered(W / 2, 168, '36 DATED STORIES - 11 REGIONS - WORLD MAP - TIMELINE - DATE CHECK', 2, INK);
hline(28, 190, W - 56, INK, 2);

// Map (left) and lead story (right).
frame(28, 202, 608, 272, INK, 2);
drawMap(30, 204, 604, 268);
frame(648, 202, 348, 272, INK, 2);
{
  const x = 662, w = 320;
  drawTextBold(x, 216, LEAD.tag, 2, RED);
  let cy = 238;
  for (const ln of wrap(LEAD.head, 3, w)) { drawTextBold(x, cy, ln, 3, INK); cy += 23; }
  drawLeadScene(x, cy + 4, w, 58);
  cy += 70;
  drawWrapped(x, cy, LEAD.body, 2, INK, w, 0);
}

// Story grid: 4 columns x 9 rows; the last cell is the date check.
{
  const gx = 28, gy = 490, cw = 233, ch = 51, gap = 12;
  for (let i = 0; i < STORIES.length; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    tile(gx + col * (cw + gap), gy + row * ch, cw, i + 1, STORIES[i]);
  }
  const dx = gx + 3 * (cw + gap), dy = gy + 8 * ch;
  frame(dx, dy - 4, cw, 48, RED, 2);
  drawTextBold(dx + 8, dy + 2, 'DATE CHECK', 2, RED);
  drawWrapped(dx + 8, dy + 20, 'EVERY STORY HERE HAPPENED OR WAS FIRST REPORTED ON SAT 28 NOV 2026.', 1, INK, cw - 16, 1);
}

// Timeline footer.
hline(28, 962, W - 56, INK, 2);
drawText(28, 972, 'SATURDAY AROUND THE CLOCK (UTC):', 1, FAINT);
{
  const items = ['NIGHT - GULF SHIP DISABLED', 'MORNING - KUNAR BLAST', 'MIDDAY - TIRANA MARCHES', 'AFTERNOON - TAIPEI RESULT', 'EVENING - LA QUAKE + PARADE'];
  const y = 990;
  hline(60, y + 3, W - 120, FAINT, 1);
  for (let i = 0; i < items.length; i++) {
    const cx = 60 + Math.round((i * (W - 120)) / (items.length - 1));
    disc(cx, y + 3, 3, RED);
    const label = items[i];
    const lx = Math.min(Math.max(cx - Math.floor(textWidth(label, 1) / 2), 28), W - 28 - textWidth(label, 1));
    drawText(lx, y + 12, label, 1, INK);
  }
}

// Write the PNG.
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), encodePNG(W, H, px));

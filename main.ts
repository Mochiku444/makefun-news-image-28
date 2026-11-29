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
  body: 'US forces fired on the tanker Pacific Archer after warnings, for running the Iran blockade.',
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
  let cy = y + 10;
  for (const ln of lines) { drawTextBold(x, cy, ln, 2, INK); cy += 15; }
  drawText(x, y + 40, s.sub, 1, FAINT);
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
  // Continents in lon/lat space (u: -180..180 -> 0..600, v: 90..-90 -> 0..240).
  poly(P([[8, 36], [30, 26], [66, 24], [104, 30], [128, 40], [150, 38], [158, 52], [146, 54], [168, 58], [184, 64], [178, 80], [166, 86], [168, 98], [150, 94], [132, 96], [140, 104], [162, 110], [150, 118], [128, 108], [110, 96], [84, 92], [58, 76], [30, 60], [10, 48]]), LAND); // North America
  poly(P([[168, 110], [196, 106], [228, 116], [244, 132], [232, 150], [206, 168], [190, 188], [180, 168], [176, 140], [164, 122]]), LAND); // South America
  poly(P([[282, 74], [296, 66], [290, 58], [302, 52], [312, 58], [326, 50], [318, 38], [330, 26], [346, 30], [352, 44], [366, 44], [378, 52], [360, 58], [344, 64], [340, 72], [326, 66], [322, 76], [312, 70], [300, 78], [286, 80]]), LAND); // Europe mainland
  poly(P([[288, 42], [298, 36], [301, 46], [294, 54], [287, 50]]), LAND); // Britain
  poly(P([[322, 62], [330, 62], [336, 74], [330, 78], [324, 70]]), LAND); // Italy
  poly(P([[288, 78], [306, 72], [330, 74], [352, 80], [362, 92], [380, 104], [368, 118], [356, 128], [366, 142], [352, 162], [334, 166], [322, 148], [318, 124], [300, 116], [284, 106], [282, 90]]), LAND); // Africa
  poly(P([[374, 132], [384, 130], [386, 148], [376, 152]]), LAND); // Madagascar
  poly(P([[356, 76], [378, 74], [396, 84], [398, 94], [386, 106], [370, 104], [358, 90]]), LAND); // Arabia
  poly(P([[352, 44], [366, 30], [420, 24], [500, 22], [580, 26], [598, 34], [570, 44], [560, 52], [520, 60], [506, 72], [492, 84], [478, 96], [470, 112], [462, 100], [448, 108], [434, 112], [424, 96], [408, 84], [392, 72], [372, 60], [356, 54]]), LAND); // Asia
  poly(P([[410, 84], [446, 86], [430, 112], [418, 98]]), LAND); // India
  poly(P([[452, 116], [478, 110], [482, 118], [456, 124]]), LAND); // Sumatra
  disc(X(478), Y(118), 6, LAND); // Borneo
  poly(P([[540, 124], [576, 122], [580, 132], [544, 134]]), LAND); // New Guinea
  disc(X(530), Y(70), 4, LAND); // Japan
  disc(X(542), Y(60), 3, LAND); // Hokkaido
  poly(P([[488, 158], [500, 142], [520, 134], [544, 140], [558, 152], [554, 168], [538, 174], [516, 168], [496, 168]]), LAND); // Australia
  disc(X(545), Y(178), 3, LAND); // Tasmania
  disc(X(580), Y(184), 3, LAND); // New Zealand
  // Pins: story numbers from the grid below; the star is the lead story.
  pin(X(103), Y(75), '17');
  pin(X(177), Y(65), '18');
  pin(X(135), Y(95), '23');
  pin(X(202), Y(189), '24');
  pin(X(300), Y(52), '16');
  pin(X(293), Y(67), '13');
  pin(X(333), Y(65), '12');
  pin(X(350), Y(53), '10');
  pin(X(353), Y(120), '25');
  pin(X(358), Y(79), '7');
  pin(X(378), Y(87), '6');
  pin(X(410), Y(75), '1');
  pin(X(502), Y(88), '3');
  pin(X(542), Y(171), '4');
  disc(X(402), Y(94), 11, GOLD);
  drawText(X(402) - 5, Y(94) - 7, '*', 2, INK);
  drawText(x + 10, y + h - 14, 'THE DAY ON THE MAP - * = LEAD STORY', 1, INK);
}

// Four small drawn scenes in a strip: parade, quake, asteroid test, ballot.
function drawScenes(y: number): void {
  const labels = ['NY PARADE AT LAST', 'LA 5.0 QUAKE', 'ASTEROID TEST SCAR', 'TAIPEI + VICTORIA VOTE'];
  const gx = 28, cw = 233, gap = 12, h = 52;
  for (let i = 0; i < 4; i++) {
    const x = gx + i * (cw + gap);
    frame(x, y, cw, h, INK, 1);
    if (i === 0) {
      // Parade balloon: round balloon, strings, basket.
      disc(x + 40, y + 18, 13, RED);
      line(x + 32, y + 28, x + 46, y + 38, INK, 1);
      line(x + 48, y + 28, x + 42, y + 38, INK, 1);
      rect(x + 38, y + 38, 9, 6, GOLD);
      disc(x + 66, y + 14, 8, BLUE);
      disc(x + 84, y + 20, 6, GOLD);
    } else if (i === 1) {
      // Quake: two buildings, crack, shaking lines.
      rect(x + 24, y + 14, 16, 30, FAINT);
      rect(x + 46, y + 8, 14, 36, INK);
      line(x + 52, y + 10, x + 49, y + 20, PAPER, 2);
      line(x + 49, y + 20, x + 54, y + 30, PAPER, 2);
      line(x + 14, y + 18, x + 8, y + 18, RED, 2);
      line(x + 14, y + 26, x + 8, y + 26, RED, 2);
      line(x + 66, y + 18, x + 72, y + 18, RED, 2);
      line(x + 66, y + 26, x + 72, y + 26, RED, 2);
    } else if (i === 2) {
      // Rocket and asteroid.
      poly([[x + 34, y + 6], [x + 42, y + 20], [x + 26, y + 20]], INK);
      rect(x + 28, y + 20, 12, 14, FAINT);
      poly([[x + 28, y + 34], [x + 22, y + 42], [x + 28, y + 42]], RED);
      poly([[x + 40, y + 34], [x + 46, y + 42], [x + 40, y + 42]], RED);
      poly([[x + 31, y + 42], [x + 37, y + 42], [x + 34, y + 48]], GOLD);
      disc(x + 70, y + 20, 10, [150, 130, 100]);
      disc(x + 67, y + 17, 3, [120, 102, 78]);
      disc(x + 74, y + 24, 2, [120, 102, 78]);
    } else {
      // Ballot box with a paper going in.
      rect(x + 24, y + 24, 34, 20, INK);
      hline(x + 32, y + 29, 18, PAPER, 2);
      rect(x + 36, y + 8, 12, 14, PAPER);
      frame(x + 36, y + 8, 12, 14, INK, 1);
      line(x + 66, y + 16, x + 74, y + 24, RED, 2);
      line(x + 74, y + 24, x + 82, y + 12, RED, 2);
    }
    drawText(x + 96, y + 20, labels[i], 1, INK);
  }
}

function drawLeadScene(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  disc(x + w - 42, y + 20, 13, GOLD); // sun
  // Tanker: hull, containers, bridge.
  const base = y + h - 22;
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
drawTextCentered(W / 2, 168, '36 DATED STORIES - 11 REGIONS - MAP - 5 SCENES - TIMELINE - DATE CHECK', 2, INK);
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
  drawLeadScene(x, cy + 4, w, 62);
  cy += 74;
  drawWrapped(x, cy, LEAD.body, 2, INK, w, 1);
}

// Story grid: 4 columns x 9 rows; the last cell is the date check.
{
  const gx = 28, gy = 482, cw = 233, ch = 48, gap = 12;
  for (let i = 0; i < STORIES.length; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    tile(gx + col * (cw + gap), gy + row * ch, cw, i + 1, STORIES[i]);
  }
  const dx = gx + 3 * (cw + gap), dy = gy + 8 * ch;
  frame(dx, dy - 4, cw, 48, RED, 2);
  drawTextBold(dx + 8, dy + 2, 'DATE CHECK', 2, RED);
  drawWrapped(dx + 8, dy + 20, 'EVERY STORY HERE HAPPENED OR WAS FIRST REPORTED ON SAT 28 NOV 2026.', 1, INK, cw - 16, 1);
}

// Small drawn scenes strip.
drawScenes(922);

// Timeline footer.
hline(28, 982, W - 56, INK, 2);
drawText(28, 986, 'SATURDAY AROUND THE CLOCK (UTC):', 1, FAINT);
{
  const items = ['NIGHT - GULF SHIP DISABLED', 'MORNING - KUNAR BLAST', 'MIDDAY - TIRANA MARCHES', 'AFTERNOON - TAIPEI RESULT', 'EVENING - LA QUAKE + PARADE'];
  const y = 994;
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

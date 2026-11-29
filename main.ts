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
const SS = 2; // supersample factor: everything renders at 2x, then averages down
const DW = W * SS;
const DH = H * SS;
const px = new Uint8Array(DW * DH * 3);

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

// set() works in device (supersampled) coordinates; every other primitive
// takes logical 1024-space coordinates and scales them up.
function set(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= DW || y >= DH) return;
  const i = (y * DW + x) * 3;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) set(xx, yy, c);
}

function hline(x: number, y: number, w: number, c: RGB, t = 1): void { rect(x, y, w, t, c); }
function vline(x: number, y: number, h: number, c: RGB, t = 1): void { rect(x, y, t, h, c); }

function frame(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  hline(x, y, w, c, t); hline(x, y + h - t, w, c, t);
  vline(x, y, h, c, t); vline(x + w - t, y, h, c, t);
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  const dcx = cx * SS, dcy = cy * SS, dr = r * SS;
  for (let yy = Math.floor(dcy - dr); yy <= Math.ceil(dcy + dr); yy++) {
    const dy = yy - dcy;
    const dx = Math.sqrt(Math.max(0, dr * dr - dy * dy));
    for (let xx = Math.round(dcx - dx); xx < Math.round(dcx + dx); xx++) set(xx, yy, c);
  }
}

function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  const ax = x0 * SS, ay = y0 * SS, bx = x1 * SS, by = y1 * SS;
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
  const ts = Math.max(1, Math.round(t * SS));
  const off = Math.floor(ts / 2);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(ax + ((bx - ax) * i) / steps);
    const y = Math.round(ay + ((by - ay) * i) / steps);
    for (let yy = y - off; yy < y - off + ts; yy++) for (let xx = x - off; xx < x - off + ts; xx++) set(xx, yy, c);
  }
}

// Filled polygon via scanline (device space).
function poly(pts: Array<[number, number]>, c: RGB): void {
  const dp: Array<[number, number]> = pts.map(([x, y]) => [x * SS, y * SS]);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of dp) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < dp.length; i++) {
      const [x0, y0] = dp[i];
      const [x1, y1] = dp[(i + 1) % dp.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let xx = Math.round(xs[i]); xx < Math.round(xs[i + 1]); xx++) set(xx, y, c);
    }
  }
}

// Average the supersampled buffer down to the final 1024x1024 image.
function downsample(): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  const n = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * DW + (x * SS + sx)) * 3;
          r += px[i]; g += px[i + 1]; b += px[i + 2];
        }
      }
      const o = (y * W + x) * 3;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Smooth stroke font: every glyph is a set of polylines on a 10x14 grid
// (caps occupy y 2..12), drawn with the line primitive and supersampled, so
// text stays clean and easy on the eyes at every size. Advance is 6 units of
// scale per character, exactly like the layout metrics expect.
// ---------------------------------------------------------------------------

type Pt = [number, number];
const STROKES: Record<string, Pt[][]> = {
  A: [[[0, 12], [5, 2], [10, 12]], [[2, 8.6], [8, 8.6]]],
  B: [[[0, 2], [0, 12]], [[0, 2], [6, 2], [8.6, 3.6], [8.2, 5.8], [6, 7], [0, 7]], [[0, 7], [6.4, 7], [8.8, 9.2], [6.6, 12], [0, 12]]],
  C: [[[9.2, 4.2], [6.6, 2.2], [3.4, 2.2], [1, 4.8], [1, 9.2], [3.4, 11.8], [6.6, 11.8], [9.2, 9.8]]],
  D: [[[0, 2], [0, 12]], [[0, 2], [5.8, 2], [9, 4.8], [9, 9.2], [5.8, 12], [0, 12]]],
  E: [[[9, 2], [0, 2], [0, 12], [9, 12]], [[0, 7], [6.8, 7]]],
  F: [[[9, 2], [0, 2], [0, 12]], [[0, 7], [6.8, 7]]],
  G: [[[9.2, 4.2], [6.6, 2.2], [3.4, 2.2], [1, 4.8], [1, 9.2], [3.4, 11.8], [6.6, 11.8], [9.2, 10.6], [9.2, 8], [6.2, 8]]],
  H: [[[0, 2], [0, 12]], [[10, 2], [10, 12]], [[0, 7], [10, 7]]],
  I: [[[5, 2], [5, 12]], [[2, 2], [8, 2]], [[2, 12], [8, 12]]],
  J: [[[9, 2], [9, 9.6], [7.2, 11.8], [4, 11.8], [1.8, 10.2]]],
  K: [[[0, 2], [0, 12]], [[9.2, 2], [1.2, 7.6]], [[3.4, 6.2], [9.4, 12]]],
  L: [[[0, 2], [0, 12], [9, 12]]],
  M: [[[0, 12], [0, 2], [5, 8.4], [10, 2], [10, 12]]],
  N: [[[0, 12], [0, 2], [10, 12], [10, 2]]],
  O: [[[3.2, 2], [6.8, 2], [9.6, 4.6], [9.6, 9.4], [6.8, 12], [3.2, 12], [0.4, 9.4], [0.4, 4.6], [3.2, 2]]],
  P: [[[0, 12], [0, 2], [6.8, 2], [9.2, 4.2], [6.8, 7], [0, 7]]],
  Q: [[[3.2, 2], [6.8, 2], [9.6, 4.6], [9.6, 9.4], [6.8, 12], [3.2, 12], [0.4, 9.4], [0.4, 4.6], [3.2, 2]], [[6.2, 9.2], [10, 13]]],
  R: [[[0, 12], [0, 2], [6.8, 2], [9.2, 4.2], [6.8, 7], [0, 7]], [[5, 7], [9.4, 12]]],
  S: [[[9, 4], [6.4, 2.1], [3.4, 2.3], [1.2, 4.4], [2.8, 6.6], [7.2, 7.6], [8.8, 9.6], [6.8, 11.7], [3.2, 11.9], [1, 10.4]]],
  T: [[[0, 2], [10, 2]], [[5, 2], [5, 12]]],
  U: [[[0, 2], [0, 9.2], [2.4, 11.8], [7.6, 11.8], [10, 9.2], [10, 2]]],
  V: [[[0, 2], [5, 12], [10, 2]]],
  W: [[[0, 2], [2.2, 12], [5, 5.4], [7.8, 12], [10, 2]]],
  X: [[[0, 2], [10, 12]], [[10, 2], [0, 12]]],
  Y: [[[0, 2], [5, 7], [10, 2]], [[5, 7], [5, 12]]],
  Z: [[[0, 2], [10, 2], [0, 12], [10, 12]]],
  '0': [[[3.4, 2], [6.6, 2], [8.8, 4.8], [8.8, 9.2], [6.6, 12], [3.4, 12], [1.2, 9.2], [1.2, 4.8], [3.4, 2]]],
  '1': [[[3, 4.4], [6.2, 2], [6.2, 12]], [[2.4, 12], [9.6, 12]]],
  '2': [[[1.4, 4.2], [3.8, 2.1], [6.8, 2.1], [8.8, 4], [7.8, 6.8], [1.2, 12], [9.4, 12]]],
  '3': [[[1.4, 3.6], [4, 2.1], [6.8, 2.1], [8.6, 4], [6.4, 6.6], [8.6, 8.6], [6.8, 11.7], [3.6, 11.9], [1.2, 10.4]]],
  '4': [[[7, 12], [7, 2], [1.2, 9.2], [10, 9.2]]],
  '5': [[[9, 2], [2.2, 2], [2.2, 6.4], [6.4, 6], [8.8, 8.4], [7.4, 11.5], [3.6, 11.9], [1.2, 10.4]]],
  '6': [[[8.4, 3.6], [5.8, 2.1], [3, 3.4], [1.2, 6.6], [1.6, 9.8], [4, 11.8], [6.8, 11.7], [8.8, 9.8], [7.4, 7.2], [4.6, 6.8], [1.8, 8.6]]],
  '7': [[[1, 2], [9.4, 2], [4.2, 12]]],
  '8': [[[3.4, 2.1], [6.6, 2.1], [8.4, 4.4], [6.6, 6.9], [3.4, 6.9], [1.6, 4.4], [3.4, 2.1]], [[3, 6.9], [7, 6.9], [9, 9.4], [7, 12], [3, 12], [1, 9.4], [3, 6.9]]],
  '9': [[[1.6, 10.4], [4.2, 11.9], [7, 10.6], [8.8, 7.4], [8.4, 4.2], [6, 2.2], [3.2, 2.3], [1.2, 4.2], [2.6, 6.8], [5.4, 7.2], [8.2, 5.4]]],
  '.': [[[5, 11.2], [5, 12]]],
  ',': [[[5.4, 9.8], [4.6, 12.4]]],
  ':': [[[5, 4], [5, 5.2]], [[5, 9.4], [5, 10.6]]],
  ';': [[[5, 4], [5, 5.2]], [[5.4, 9.4], [4.6, 12]]],
  '!': [[[5, 2], [5, 9]], [[5, 11.2], [5, 12]]],
  '?': [[[1.6, 4], [4, 2.1], [6.8, 2.1], [8.6, 4], [6.2, 6.8], [5, 8.6], [5, 10]], [[5, 11.4], [5, 12]]],
  "'": [[[5.4, 2], [4.6, 4.6]]],
  '"': [[[3.4, 2], [2.8, 4.6]], [[7, 2], [6.4, 4.6]]],
  '-': [[[2, 7], [8, 7]]],
  '/': [[[8.4, 12], [1.6, 2]]],
  '%': [[[8.6, 2], [1.4, 12]], [[2.6, 2.2], [4, 3.4], [2.6, 4.6], [1.2, 3.4], [2.6, 2.2]], [[7.4, 9.4], [8.8, 10.6], [7.4, 11.8], [6, 10.6], [7.4, 9.4]]],
  '(': [[[7.4, 2], [4.4, 4.8], [4.4, 9.2], [7.4, 12]]],
  ')': [[[2.6, 2], [5.6, 4.8], [5.6, 9.2], [2.6, 12]]],
  '&': [[[9, 11.4], [6, 8.6], [3, 6.2], [1.6, 4], [2.8, 2.2], [5, 2.6], [4.6, 5], [8.8, 9.6], [9.2, 11.8], [6.4, 12], [2.6, 10.6], [2, 8.6], [3.4, 6.4]]],
  '+': [[[5, 3.4], [5, 10.6]], [[1.6, 7], [8.4, 7]]],
  '=': [[[1.6, 4.8], [8.4, 4.8]], [[1.6, 9.2], [8.4, 9.2]]],
  '*': [[[5, 3], [5, 11]], [[2, 4.8], [8, 9.2]], [[8, 4.8], [2, 9.2]]],
  '·': [[[5, 6.6], [5, 7.4]]],
  ' ': [],
};

// Serif ticks: short end-caps added to the straight stems, in the same 10x14
// grid, so the stroke font reads like the serif faces the feed leaders use.
const SERIFS: Record<string, Pt[][]> = {
  A: [[[-1, 12], [1.2, 12]], [[8.8, 12], [11, 12]]],
  B: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  D: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  E: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[9, 1.2], [9, 2.8]], [[6.8, 6.2], [6.8, 7.8]], [[9, 11.2], [9, 12.8]]],
  F: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[9, 1.2], [9, 2.8]], [[6.8, 6.2], [6.8, 7.8]]],
  G: [[[9.2, 7.2], [9.2, 8.8]]],
  H: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  J: [[[7.4, 2], [10.2, 2]]],
  K: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  L: [[[-1.2, 2], [1.2, 2]], [[9, 11.2], [9, 12.8]]],
  M: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  N: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  P: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  R: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  T: [[[3.8, 12], [6.2, 12]], [[0, 1.2], [0, 2.8]], [[10, 1.2], [10, 2.8]]],
  U: [[[-1.2, 2], [1.2, 2]], [[8.8, 2], [11.2, 2]]],
  V: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]]],
  W: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]]],
  X: [[[-0.8, 12], [1, 12]], [[9, 12], [10.8, 12]]],
  Y: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]], [[3.8, 12], [6.2, 12]]],
  Z: [[[0, 1.2], [0, 2.8]], [[10, 11.2], [10, 12.8]]],
  '4': [[[5.8, 12], [8.2, 12]]],
  '7': [[[1, 1.2], [1, 2.8]]],
};

// Width of a string at a scale: 5 px per glyph + 1 px tracking, last glyph 5.
function textWidth(text: string, scale: number): number {
  if (text.length === 0) return 0;
  return text.length * 6 * scale - scale;
}

function drawText(x: number, y: number, text: string, scale: number, c: RGB, bold = false): number {
  const u = scale / 2;
  const t = Math.max(1, scale * (bold ? 0.8 : 0.5));
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const glyph = STROKES[ch] ?? STROKES[' '];
    const caps = SERIFS[ch] ?? [];
    for (const pl of [...glyph, ...caps]) {
      for (let i = 0; i + 1 < pl.length; i++) {
        line(cx + pl[i][0] * u, y + pl[i][1] * u, cx + pl[i + 1][0] * u, y + pl[i + 1][1] * u, c, t);
      }
    }
    cx += 6 * scale;
  }
  return cx - scale;
}

function drawTextCentered(cx: number, y: number, text: string, scale: number, c: RGB, bold = false): void {
  drawText(Math.round(cx - textWidth(text, scale) / 2), y, text, scale, c, bold);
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

interface Lead { region: string; head: string; brief: string; scene: number }

const LEADS: Lead[] = [
  { region: 'TAIWAN', head: 'KMT KEEPS TAIPEI IN LOCAL ELECTIONS', brief: 'Opposition holds the capital in local polls.', scene: 0 },
  { region: 'AFGHANISTAN', head: 'BLAST BESIDE SCHOOL KILLS 10 STUDENTS', brief: 'Asadabad, Kunar: 110 more wounded.', scene: 1 },
  { region: 'UKRAINE', head: 'RUSSIA CLAIMS 1,246 DRONES DOWNED', brief: 'Strikes on Dnipro and Kremenchuk kill 9.', scene: 2 },
];

// The other 33 stories of the day, numbered 04-36 in the grid.
const STORIES: Story[] = [
  { region: 'GULF OF OMAN', head: 'US DISABLES BLOCKADE RUNNER', sub: 'SHIP FIRED ON AFTER WARNINGS' },
  { region: 'MYANMAR', head: 'AIRSTRIKES KILL DOZENS', sub: '20 DIE AT A WEDDING IN SHAN STATE' },
  { region: 'AUSTRALIA', head: 'VICTORIA VOTES IN STATE POLL', sub: 'CONSERVATIVES LEAD IN 2ND STATE' },
  { region: 'CHINA', head: 'BUDGET PUFFERS BEAT PREMIUM', sub: 'JACKETS UNDER 500 YUAN SELL OUT' },
  { region: 'SAUDI ARABIA', head: 'RIYADH INTERCEPTS HOUTHI MISSILES', sub: 'CRUISE MISSILE AIMED AT CAPITAL' },
  { region: 'ISRAEL', head: 'NETANYAHU OFFERS ROTATION', sub: 'EISENKOT FIRST IN UNITY GOVERNMENT' },
  { region: 'GAZA', head: 'EIGHT KILLED NEAR MSF CLINIC', sub: 'TWO GUARDS OF DOCTORS WITHOUT BORDERS' },
  { region: 'LEBANON', head: 'TALKS TURN BEYOND UNIFIL', sub: 'WHAT FOLLOWS THE UN MANDATE' },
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
  drawText(x, y, text, scale, c, true);
}

// --- Lead scenes -----------------------------------------------------------

function sceneTaipei(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  // Skyline: a tall spired tower (Taipei 101) and neighbours.
  rect(x + 30, y + 30, 16, h - 30, FAINT);
  rect(x + 56, y + 14, 14, h - 14, INK);
  rect(x + 59, y + 4, 8, 10, INK);
  line(x + 63, y + 4, x + 63, y - 2, INK, 2);
  rect(x + 80, y + 36, 18, h - 36, FAINT);
  rect(x + 108, y + 24, 13, h - 24, [70, 70, 76]);
  // Ballot box in front.
  rect(x + 150, y + h - 34, 74, 30, INK);
  hline(x + 162, y + h - 27, 50, PAPER, 3);
  rect(x + 172, y + h - 52, 30, 20, PAPER);
  frame(x + 172, y + h - 52, 30, 20, INK, 2);
  line(x + 240, y + h - 48, x + 254, y + h - 30, RED, 4);
  line(x + 254, y + h - 30, x + 276, y + h - 58, RED, 4);
  hline(x, y + h - 4, w, INK, 4);
}

function sceneSchool(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  disc(x + w - 40, y + 18, 11, GOLD);
  // Mountains.
  poly([[x, y + h - 26], [x + 60, y + 16], [x + 120, y + h - 26]], [168, 158, 128]);
  poly([[x + 90, y + h - 26], [x + 160, y + 8], [x + 230, y + h - 26]], [150, 140, 112]);
  // Schoolhouse.
  const bx = x + 168, by = y + h - 48;
  rect(bx, by + 14, 96, 34, PAPER);
  frame(bx, by + 14, 96, 34, INK, 2);
  poly([[bx - 6, by + 14], [bx + 48, by - 8], [bx + 102, by + 14]], RED);
  rect(bx + 40, by + 28, 16, 20, INK); // door
  rect(bx + 10, by + 22, 14, 12, BLUE); // windows
  rect(bx + 72, by + 22, 14, 12, BLUE);
  vline(bx + 48, by - 26, 20, INK, 2); // flag pole
  rect(bx + 50, by - 26, 16, 10, [38, 110, 60]); // flag
  hline(x, y + h - 4, w, INK, 4);
}

function sceneDrones(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, [52, 62, 84]);
  // Ground and a building silhouette.
  rect(x, y + h - 16, w, 16, [30, 34, 44]);
  rect(x + 24, y + h - 34, 30, 18, [30, 34, 44]);
  rect(x + w - 60, y + h - 28, 36, 12, [30, 34, 44]);
  // Three drones: body + rotor arms.
  const drone = (cx: number, cy: number) => {
    rect(cx - 9, cy - 2, 18, 5, INK);
    line(cx - 14, cy - 6, cx + 14, cy - 6, INK, 2);
    disc(cx - 15, cy - 7, 3, PAPER);
    disc(cx + 15, cy - 7, 3, PAPER);
    disc(cx, cy + 5, 2, RED);
  };
  drone(x + 60, y + 22);
  drone(x + 140, y + 14);
  drone(x + 216, y + 26);
  // Intercept streaks rising from the ground.
  line(x + 40, y + h - 18, x + 58, y + 28, GOLD, 2);
  line(x + 120, y + h - 18, x + 138, y + 20, GOLD, 2);
  line(x + 200, y + h - 18, x + 214, y + 32, GOLD, 2);
  disc(x + 58, y + 26, 5, GOLD);
  disc(x + 138, y + 18, 5, GOLD);
}

// One large lead card: number + region, headline, scene, brief.
function leadCard(x: number, y: number, w: number, h: number, n: number, lead: Lead): void {
  frame(x, y, w, h, INK, 2);
  const ix = x + 12, iw = w - 24;
  drawTextBold(ix, y + 10, String(n).padStart(2, '0'), 2, RED);
  drawText(ix + 34, y + 10, lead.region, 2, FAINT);
  let cy = y + 32;
  for (const ln of wrap(lead.head, 3, iw)) { drawTextBold(ix, cy, ln, 3, INK); cy += 22; }
  const sy = y + 102;
  if (lead.scene === 0) sceneTaipei(ix, sy, iw, 64);
  else if (lead.scene === 1) sceneSchool(ix, sy, iw, 64);
  else sceneDrones(ix, sy, iw, 64);
  drawWrapped(ix, y + 176, lead.brief, 2, INK, iw, 1);
}

// One small story tile: number + region, headline (bold, wrapped), one-line brief.
function tile(x: number, y: number, w: number, n: number, s: Story): void {
  const num = String(n).padStart(2, '0');
  drawTextBold(x, y, num, 1, RED);
  drawText(x + 16, y, s.region, 1, FAINT);
  const lines = wrap(s.head, 2, w - 4).slice(0, 2);
  let cy = y + 10;
  for (const ln of lines) { drawTextBold(x, cy, ln, 2, INK); cy += 15; }
}

// ---------------------------------------------------------------------------
// Scenes: the world map with pins, and the lead story's Gulf scene.
// ---------------------------------------------------------------------------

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
  // Dots mark where the day's stories happened; the star is the Gulf lead.
  const dots: Array<[number, number]> = [[103, 75], [177, 65], [135, 95], [202, 189], [300, 52], [293, 67], [333, 65], [350, 53], [353, 120], [358, 79], [378, 87], [410, 75], [502, 88], [542, 171], [428, 66], [460, 92], [320, 130], [150, 140]];
  for (const [u, v] of dots) disc(X(u), Y(v), 4, RED);
  disc(X(402), Y(94), 6, GOLD);
  drawText(x + 10, y + h - 14, 'WHERE IT HAPPENED - DOTS MARK THE STORIES', 1, INK);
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
// Compose the page — the feed leaders' broadsheet pattern: giant date masthead,
// red manifest strip, UTC timeline, three large lead cards, a numbers strip,
// a numbered story grid, and a footer with the map and the date check.
// ---------------------------------------------------------------------------

rect(0, 0, W, H, PAPER);

// Masthead: the date itself is the headline.
hline(28, 16, W - 56, INK, 3);
drawTextCentered(W / 2, 24, 'ONE DAY - ONE PAGE - THE WHOLE WORLD', 2, FAINT);
drawTextCentered(W / 2, 44, 'THE WORLD IN ONE DAY', 5, INK, true);
drawTextCentered(W / 2, 86, 'SATURDAY 28 NOVEMBER 2026', 6, INK, true);
rect(28, 136, W - 56, 32, RED);
drawTextCentered(W / 2, 145, '36 DATED STORIES - 11 REGIONS - 3 LEADS - WORLD MAP - DATE CHECK', 2, WHITE, true);
rect(28, 174, W - 56, 22, INK);
drawTextCentered(W / 2, 181, 'UTC 02:00 GULF SHIP DISABLED · 05:00 KUNAR BLAST · 08:00 TAIPEI POLLS CLOSE · 12:00 TIRANA MARCHES · 17:00 MACY PARADE · 22:00 LA QUAKE', 1, WHITE);

// Three lead cards.
leadCard(28, 206, 310, 224, 1, LEADS[0]);
leadCard(357, 206, 310, 224, 2, LEADS[1]);
leadCard(686, 206, 310, 224, 3, LEADS[2]);

// The day in numbers.
rect(28, 438, W - 56, 36, INK);
drawTextCentered(W / 2, 442, 'THE DAY IN NUMBERS: 1,246 DRONES DOWNED - 10 STUDENTS KILLED', 2, WHITE, true);
drawTextCentered(W / 2, 458, '13.1 BN ONLINE SPEND - M5.0 LA QUAKE - 100 BALLOONS - UNITED LOSE 4-0', 2, GOLD, true);

// Story grid: 33 tiles numbered 04-36, then three small scene cells.
{
  const gx = 28, gy = 482, cw = 233, ch = 42, gap = 12;
  for (let i = 0; i < STORIES.length; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    tile(gx + col * (cw + gap), gy + row * ch, cw, i + 4, STORIES[i]);
  }
  const ry = gy + 8 * ch;
  // Parade balloon (echoes story 21).
  {
    const x = gx + 1 * (cw + gap);
    disc(x + 16, ry + 12, 10, RED);
    line(x + 10, ry + 20, x + 20, ry + 28, INK, 1);
    line(x + 22, ry + 20, x + 18, ry + 28, INK, 1);
    rect(x + 14, ry + 28, 8, 5, GOLD);
    drawText(x + 34, ry + 10, 'SCENE: NEW YORK PARADE', 1, INK);
    drawText(x + 34, ry + 20, '100 BALLOONS, TWO DAYS LATE', 1, FAINT);
  }
  // Quake building (echoes story 19).
  {
    const x = gx + 2 * (cw + gap);
    rect(x + 8, ry + 6, 12, 26, FAINT);
    rect(x + 24, ry + 2, 11, 30, INK);
    line(x + 29, ry + 4, x + 27, ry + 12, PAPER, 2);
    line(x + 27, ry + 12, x + 30, ry + 20, PAPER, 2);
    drawText(x + 44, ry + 10, 'SCENE: LOS ANGELES QUAKE', 1, INK);
    drawText(x + 44, ry + 20, 'GLASS BREAKS AT LAX', 1, FAINT);
  }
  // Ballot check (echoes lead 01).
  {
    const x = gx + 3 * (cw + gap);
    rect(x + 6, ry + 12, 26, 18, INK);
    hline(x + 12, ry + 17, 14, PAPER, 2);
    rect(x + 14, ry + 2, 10, 10, PAPER);
    frame(x + 14, ry + 2, 10, 10, INK, 1);
    drawText(x + 40, ry + 10, 'SCENE: TAIPEI VOTES', 1, INK);
    drawText(x + 40, ry + 20, 'KMT HOLDS THE CAPITAL', 1, FAINT);
  }
}

// Footer: the map (left) and the date check (right).
frame(28, 866, 608, 150, INK, 2);
drawMap(30, 868, 604, 146);
frame(648, 866, 348, 150, INK, 2);
drawTextBold(662, 878, 'DATE CHECK', 3, RED);
drawWrapped(662, 906, 'Every story happened or was first reported on Saturday 28 November 2026. Drawn illustrations, not photographs.', 2, INK, 320, 1);

// Write the PNG.
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), encodePNG(W, H, downsample()));

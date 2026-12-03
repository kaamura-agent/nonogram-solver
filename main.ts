// Nonogram solver: exact line DP + constraint propagation + probing + DFS.
// Reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt ('#' / '.').
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const I = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const O = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const T0 = Date.now();
const BUDGET_MS = 54_000;

// Cell states: 0 unknown, 1 filled, 2 empty.

/** Solve one line exactly with two DP tables. Returns the deduced line, or null on contradiction. */
function solveLine(line: Int8Array, clue: number[], scratch: { F: Uint8Array; P: Uint8Array }): Int8Array | null {
  const L = line.length, k = clue.length, W = k + 1;
  const F = scratch.F, P = scratch.P;
  const filledPre = new Int32Array(L + 1), emptyPre = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    filledPre[i + 1] = filledPre[i] + (line[i] === 1 ? 1 : 0);
    emptyPre[i + 1] = emptyPre[i] + (line[i] === 2 ? 1 : 0);
  }
  const noFilled = (a: number, b: number) => filledPre[b] - filledPre[a] === 0;
  const noEmpty = (a: number, b: number) => emptyPre[b] - emptyPre[a] === 0;
  const okE = (i: number) => line[i] !== 1;
  const fits = (s: number, len: number) => s + len <= L && noEmpty(s, s + len);
  // F[i*W+j]: blocks j..k-1 fit in cells [i, L).
  for (let j = 0; j <= k; j++) F[L * W + j] = j === k ? 1 : 0;
  for (let i = L - 1; i >= 0; i--) {
    for (let j = 0; j <= k; j++) {
      if (j === k) { F[i * W + j] = noFilled(i, L) ? 1 : 0; continue; }
      let ok = 0;
      if (okE(i) && F[(i + 1) * W + j]) ok = 1;
      if (!ok) {
        const len = clue[j], e = i + len;
        if (fits(i, len) && (e === L || okE(e)) && F[Math.min(e + 1, L) * W + j + 1]) ok = 1;
      }
      F[i * W + j] = ok;
    }
  }
  if (!F[0]) return null;
  // P[i*W+j]: blocks 0..j-1 fit in cells [0, i), with cell i-1 empty or i==0 (i is a clean start).
  P.fill(0);
  P[0] = 1;
  for (let i = 0; i <= L; i++) {
    for (let j = 0; j <= k; j++) {
      if (!P[i * W + j]) continue;
      if (i < L && okE(i)) P[(i + 1) * W + j] = 1;
      if (j < k) {
        const len = clue[j], e = i + len;
        if (fits(i, len)) {
          if (e === L) P[L * W + j + 1] = 1;
          else if (okE(e)) P[(e + 1) * W + j + 1] = 1;
        }
      }
    }
  }
  const out = new Int8Array(L);
  for (let p = 0; p < L; p++) {
    let canF = false, canE = false;
    if (okE(p)) {
      for (let j = 0; j <= k; j++) if (P[(p + 1) * W + j] && F[(p + 1) * W + j]) { canE = true; break; }
    }
    if (line[p] !== 2) {
      outer: for (let j = 0; j < k; j++) {
        const len = clue[j];
        for (let s = Math.max(0, p - len + 1); s <= p; s++) {
          const e = s + len;
          if (e > L || !P[s * W + j] || !noEmpty(s, e)) continue;
          if (e < L && !okE(e)) continue;
          if (F[Math.min(e + 1, L) * W + j + 1]) { canF = true; break outer; }
        }
      }
    }
    if (!canF && !canE) return null;
    out[p] = canF && canE ? line[p] : canF ? 1 : 2;
  }
  return out;
}

interface Puzzle { w: number; h: number; rows: number[][]; cols: number[][]; maxK: number }

function makeScratch(p: Puzzle) {
  const L = Math.max(p.w, p.h) + 2, W = p.maxK + 1;
  return { F: new Uint8Array(L * W), P: new Uint8Array(L * W) };
}

/** Propagate line solutions to a fixpoint. Seeds default to every line. Returns false on contradiction. */
function propagate(g: Int8Array, p: Puzzle, scratch: { F: Uint8Array; P: Uint8Array }, seedR?: number[], seedC?: number[]): boolean {
  const { w, h } = p;
  const inR = new Uint8Array(h), inC = new Uint8Array(w);
  const qR: number[] = [], qC: number[] = [];
  for (const y of seedR ?? Array.from({ length: h }, (_, i) => i)) { inR[y] = 1; qR.push(y); }
  for (const x of seedC ?? Array.from({ length: w }, (_, i) => i)) { inC[x] = 1; qC.push(x); }
  const line = new Int8Array(Math.max(w, h));
  while (qR.length || qC.length) {
    while (qR.length) {
      const y = qR.pop()!; inR[y] = 0;
      for (let x = 0; x < w; x++) line[x] = g[y * w + x];
      const solved = solveLine(line.subarray(0, w), p.rows[y], scratch);
      if (!solved) return false;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (g[i] === 0 && solved[x] !== 0) { g[i] = solved[x]; if (!inC[x]) { inC[x] = 1; qC.push(x); } }
        else if (g[i] !== 0 && solved[x] !== 0 && g[i] !== solved[x]) return false;
      }
    }
    while (qC.length) {
      const x = qC.pop()!; inC[x] = 0;
      for (let y = 0; y < h; y++) line[y] = g[y * w + x];
      const solved = solveLine(line.subarray(0, h), p.cols[x], scratch);
      if (!solved) return false;
      for (let y = 0; y < h; y++) {
        const i = y * w + x;
        if (g[i] === 0 && solved[y] !== 0) { g[i] = solved[y]; if (!inR[y]) { inR[y] = 1; qR.push(y); } }
        else if (g[i] !== 0 && solved[y] !== 0 && g[i] !== solved[y]) return false;
      }
    }
  }
  return true;
}

function unknowns(g: Int8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.length; i++) if (g[i] === 0) out.push(i);
  return out;
}

/** Probing: try each unknown cell both ways on a copy; fix cells where one way contradicts. */
function probe(g: Int8Array, p: Puzzle, scratch: { F: Uint8Array; P: Uint8Array }, deadline: number): boolean {
  let moved = true;
  while (moved) {
    moved = false;
    for (const i of unknowns(g)) {
      if (Date.now() > deadline) return true;
      let contra = 0;
      const y = (i / p.w) | 0, x = i % p.w;
      for (const v of [1, 2]) {
        const copy = Int8Array.from(g); copy[i] = v;
        if (!propagate(copy, p, scratch, [y], [x])) { contra = v; break; }
      }
      if (contra) {
        g[i] = contra === 1 ? 2 : 1;
        if (!propagate(g, p, scratch, [y], [x])) return false;
        moved = true;
      }
    }
  }
  return true;
}

function dfs(g: Int8Array, p: Puzzle, scratch: { F: Uint8Array; P: Uint8Array }, deadline: number, seedR?: number[], seedC?: number[]): Int8Array | null {
  if (Date.now() > deadline) return null;
  if (!propagate(g, p, scratch, seedR, seedC)) return null;
  const un = unknowns(g);
  if (!un.length) return g;
  const rowUn = new Int32Array(p.h), colUn = new Int32Array(p.w);
  for (const i of un) { rowUn[(i / p.w) | 0]++; colUn[i % p.w]++; }
  let best = un[0], bestScore = Infinity;
  for (const i of un) {
    const s = rowUn[(i / p.w) | 0] + colUn[i % p.w];
    if (s < bestScore) { bestScore = s; best = i; }
  }
  for (const v of [1, 2]) {
    const copy = Int8Array.from(g); copy[best] = v;
    const r = dfs(copy, p, scratch, deadline, [(best / p.w) | 0], [best % p.w]);
    if (r) return r;
    if (Date.now() > deadline) return null;
  }
  return null;
}

// --- Simulated annealing over row placements (rows always satisfy their clues;
// cost is the columns' block-structure distance to their clues). For the large,
// weakly constrained tiers where exact propagation barely bites.
function colCost(g: Int8Array, p: Puzzle, x: number): number {
  const T = p.cols[x];
  let cost = 0, bi = 0, run = 0;
  for (let y = 0; y <= p.h; y++) {
    const filled = y < p.h && g[y * p.w + x] === 1;
    if (filled) run++;
    else if (run > 0) {
      cost += bi < T.length ? Math.abs(run - T[bi]) : run;
      bi++; run = 0;
    }
  }
  for (let i = bi; i < T.length; i++) cost += T[i];
  return cost;
}

function anneal(p: Puzzle, deadline: number): Int8Array | null {
  const { w, h } = p;
  let rngState = (w * 2654435761 ^ h * 40503 ^ 0x9e3779b9) >>> 0;
  const rnd = () => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; };
  const starts: Int32Array[] = p.rows.map(clue => new Int32Array(clue.length));
  const g = new Int8Array(w * h);
  const costs = new Int32Array(w);
  let total = 0;
  const layRow = (y: number) => {
    const clue = p.rows[y], st = starts[y];
    for (let x = 0; x < w; x++) g[y * w + x] = 2;
    for (let j = 0; j < clue.length; j++) for (let t = 0; t < clue[j]; t++) g[y * w + st[j] + t] = 1;
  };
  const randomize = () => {
    for (let y = 0; y < h; y++) {
      const clue = p.rows[y], st = starts[y];
      const used = clue.reduce((a, b) => a + b, 0) + Math.max(0, clue.length - 1);
      const gaps = new Array(clue.length + 1).fill(0);
      let rem = w - used;
      for (let t = 0; t < rem; t++) gaps[Math.floor(rnd() * gaps.length)]++;
      let pp = gaps[0];
      for (let j = 0; j < clue.length; j++) { st[j] = pp; pp += clue[j] + 1 + gaps[j + 1]; }
      layRow(y);
    }
    total = 0;
    for (let x = 0; x < w; x++) { costs[x] = colCost(g, p, x); total += costs[x]; }
  };
  randomize();
  let best = total, bestStarts = starts.map(s => Int32Array.from(s));
  let sinceImprove = 0, iter = 0;
  while (Date.now() < deadline) {
    if (total === 0) return g;
    iter++;
    if (sinceImprove > 60000) {
      if (best < total) { // restore best
        for (let y = 0; y < h; y++) { starts[y].set(bestStarts[y]); layRow(y); }
        total = 0; for (let x = 0; x < w; x++) { costs[x] = colCost(g, p, x); total += costs[x]; }
      } else randomize();
      sinceImprove = 0;
    }
    // pick a bad column, then a random row, then try shifting one of its blocks by one cell
    let x = -1;
    for (let t = 0; t < 8; t++) { const c = Math.floor(rnd() * w); if (costs[c] > 0) { x = c; break; } }
    if (x < 0) { for (let c = 0; c < w; c++) if (costs[c] > 0) { x = c; break; } }
    if (x < 0) return g;
    const y = Math.floor(rnd() * h);
    const clue = p.rows[y], st = starts[y];
    if (!clue.length) continue;
    const j = Math.floor(rnd() * clue.length);
    const dir = rnd() < 0.5 ? -1 : 1;
    const lo = j === 0 ? 0 : st[j - 1] + clue[j - 1] + 1;
    const hi = j === clue.length - 1 ? w - clue[j] : st[j + 1] - clue[j] - 1;
    const ns = st[j] + dir;
    if (ns < lo || ns > hi) continue;
    // cells changed: the two end cells of the block
    const cOut = dir < 0 ? st[j] + clue[j] - 1 : st[j];
    const cIn = dir < 0 ? st[j] - 1 : st[j] + clue[j];
    const affected = cOut === cIn ? [cOut] : [cOut, cIn];
    const before = affected.reduce((a, c) => a + costs[c], 0);
    g[y * w + cOut] = 2; g[y * w + cIn] = 1;
    const after = affected.reduce((a, c) => a + colCost(g, p, c), 0);
    const delta = after - before;
    if (delta <= 0 || rnd() < 0.02) {
      st[j] = ns;
      for (const c of affected) costs[c] = colCost(g, p, c);
      total += delta;
      if (total < best) { best = total; bestStarts = starts.map(s => Int32Array.from(s)); sinceImprove = 0; }
      else sinceImprove++;
    } else {
      g[y * w + cOut] = 1; g[y * w + cIn] = 2;
      sinceImprove++;
    }
    void iter;
  }
  return total === 0 ? g : null;
}

// Min-conflicts over single cells: cost of a line is the block-list distance between
// its current blocks and its clue. Flip cells in bad lines, tabu + noise, restarts.
function lineCostFromBits(bits: Uint8Array, T: number[]): number {
  let cost = 0, bi = 0, run = 0;
  for (let i = 0; i <= bits.length; i++) {
    const filled = i < bits.length && bits[i] === 1;
    if (filled) run++;
    else if (run > 0) { cost += bi < T.length ? Math.abs(run - T[bi]) : run; bi++; run = 0; }
  }
  for (let i = bi; i < T.length; i++) cost += T[i];
  return cost;
}

function minConflicts(p: Puzzle, deadline: number): Int8Array | null {
  const { w, h } = p;
  let rngState = (w * 2246822519 ^ h * 3266489917 ^ 0x85ebca6b) >>> 0;
  const rnd = () => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; };
  const g = new Int8Array(w * h);
  const rowBits = new Uint8Array(w), colBits = new Uint8Array(h);
  const rowCost = new Int32Array(h), colCostA = new Int32Array(w);
  const rowCostOf = (y: number) => { for (let x = 0; x < w; x++) rowBits[x] = g[y * w + x] === 1 ? 1 : 0; return lineCostFromBits(rowBits, p.rows[y]); };
  const colCostOf = (x: number) => { for (let y = 0; y < h; y++) colBits[y] = g[y * w + x] === 1 ? 1 : 0; return lineCostFromBits(colBits, p.cols[x]); };
  let total = 0;
  const init = () => {
    for (let y = 0; y < h; y++) {
      const clue = p.rows[y];
      const used = clue.reduce((a, b) => a + b, 0) + Math.max(0, clue.length - 1);
      const gaps = new Array(clue.length + 1).fill(0);
      let rem = w - used;
      for (let t = 0; t < rem; t++) gaps[Math.floor(rnd() * gaps.length)]++;
      let pp = gaps[0];
      for (let x = 0; x < w; x++) g[y * w + x] = 2;
      for (let j = 0; j < clue.length; j++) { for (let t = 0; t < clue[j]; t++) g[y * w + pp + t] = 1; pp += clue[j] + 1 + gaps[j + 1]; }
    }
    total = 0;
    for (let y = 0; y < h; y++) { rowCost[y] = rowCostOf(y); total += rowCost[y]; }
    for (let x = 0; x < w; x++) { colCostA[x] = colCostOf(x); total += colCostA[x]; }
  };
  init();
  let best = total;
  let bestGrid = Int8Array.from(g);
  const tabu = new Int32Array(w * h);
  let iter = 0, sinceImprove = 0;
  while (Date.now() < deadline) {
    if (total === 0) return g;
    iter++;
    if (sinceImprove > 40000) {
      init();
      if (total < best) { best = total; bestGrid = Int8Array.from(g); }
      sinceImprove = 0;
    }
    // choose a bad line: alternate row/col, random among bad ones
    let cell = -1;
    if (rnd() < 0.5) {
      let y = -1;
      for (let t = 0; t < 10; t++) { const c = Math.floor(rnd() * h); if (rowCost[c] > 0) { y = c; break; } }
      if (y < 0) continue;
      cell = y * w + Math.floor(rnd() * w);
    } else {
      let x = -1;
      for (let t = 0; t < 10; t++) { const c = Math.floor(rnd() * w); if (colCostA[c] > 0) { x = c; break; } }
      if (x < 0) continue;
      cell = Math.floor(rnd() * h) * w + x;
    }
    if (tabu[cell] > iter) continue;
    const y = (cell / w) | 0, x = cell % w;
    const before = rowCost[y] + colCostA[x];
    g[cell] = g[cell] === 1 ? 2 : 1;
    const nr = rowCostOf(y), nc = colCostOf(x);
    const delta = nr + nc - before;
    if (delta <= 0 || rnd() < 0.03) {
      rowCost[y] = nr; colCostA[x] = nc; total += delta;
      tabu[cell] = iter + 15 + Math.floor(rnd() * 20);
      if (total < best) { best = total; bestGrid = Int8Array.from(g); sinceImprove = 0; }
      else sinceImprove++;
    } else {
      g[cell] = g[cell] === 1 ? 2 : 1;
      sinceImprove++;
    }
  }
  return total === 0 ? g : null;
}

function solve(puzzle: Puzzle, deadline: number): Int8Array {
  const scratch = makeScratch(puzzle);
  const g = new Int8Array(puzzle.w * puzzle.h);
  if (!propagate(g, puzzle, scratch)) return g;
  if (unknowns(g).length) {
    // Spend at most a quarter of the remaining slice on probing, then search.
    const probeDeadline = Math.min(deadline, Date.now() + Math.max(0, (deadline - Date.now()) >> 2));
    if (!probe(g, puzzle, scratch, probeDeadline)) return g;
  }
  const exactDeadline = Math.min(deadline, Date.now() + 4000);
  const r = dfs(g, puzzle, scratch, exactDeadline);
  if (r) return r;
  if (unknowns(g).length && Date.now() < deadline) {
    const aDeadline = Date.now() + Math.floor((deadline - Date.now()) * 0.6);
    const a = anneal(puzzle, aDeadline);
    if (a) return a;
    const m = minConflicts(puzzle, deadline);
    if (m) return m;
  }
  return g;
}

const ids = readdirSync(I).sort();
ids.forEach((id, idx) => {
  const lines = readFileSync(join(I, id, "puzzle.txt"), "utf8").trim().split("\n");
  const [w, h] = lines[0].split(" ").map(Number);
  const clue = (l: string) => (l.trim() === "0" ? [] : l.trim().split(" ").map(Number));
  const rows = lines.slice(1, 1 + h).map(clue);
  const cols = lines.slice(1 + h, 1 + h + w).map(clue);
  const puzzle: Puzzle = { w, h, rows, cols, maxK: Math.max(0, ...rows.map(r => r.length), ...cols.map(c => c.length)) };
  const deadline = T0 + Math.floor((BUDGET_MS * (idx + 1)) / ids.length);
  const g = solve(puzzle, deadline);
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) row += g[y * w + x] === 1 ? "#" : ".";
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, "solution.txt"), out.join("\n") + "\n");
  console.log(id, `${w}x${h}`, "unknowns left:", unknowns(g).length, "elapsed", Date.now() - T0, "ms");
});

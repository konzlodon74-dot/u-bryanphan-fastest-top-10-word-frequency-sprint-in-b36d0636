import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const names = readdirSync(inDir).filter((name) => {
  try {
    return statSync(join(inDir, name)).isFile();
  } catch {
    return false;
  }
});

if (names.length > 0) {
  const name = names[0];
  const buf = readFileSync(join(inDir, name));
  const n = buf.length;

  // Open-addressing hash table over word spans in the buffer, so counting
  // a word never allocates a string for it.
  let cap = 1 << 10;
  while (cap < n / 8 && cap < (1 << 24)) cap *= 2;
  let mask = cap - 1;
  let starts = new Int32Array(cap).fill(-1);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let hashes = new Uint32Array(cap);
  let size = 0;

  const grow = () => {
    const oldStarts = starts;
    const oldLens = lens;
    const oldCounts = counts;
    const oldHashes = hashes;
    cap *= 2;
    mask = cap - 1;
    starts = new Int32Array(cap).fill(-1);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    hashes = new Uint32Array(cap);
    for (let i = 0; i < oldStarts.length; i++) {
      const s = oldStarts[i];
      if (s < 0) continue;
      let j = oldHashes[i] & mask;
      while (starts[j] >= 0) j = (j + 1) & mask;
      starts[j] = s;
      lens[j] = oldLens[i];
      counts[j] = oldCounts[i];
      hashes[j] = oldHashes[i];
    }
  };

  let i = 0;
  while (i < n) {
    while (i < n && buf[i] <= 32) i++;
    if (i >= n) break;
    const start = i;
    let h = 2166136261;
    while (i < n && buf[i] > 32) {
      h ^= buf[i];
      h = Math.imul(h, 16777619);
      i++;
    }
    const len = i - start;
    h >>>= 0;
    let j = h & mask;
    for (;;) {
      const s = starts[j];
      if (s < 0) {
        starts[j] = start;
        lens[j] = len;
        counts[j] = 1;
        hashes[j] = h;
        size++;
        if (size * 10 > cap * 7) grow();
        break;
      }
      if (hashes[j] === h && lens[j] === len) {
        let equal = true;
        for (let k = 0; k < len; k++) {
          if (buf[s + k] !== buf[start + k]) {
            equal = false;
            break;
          }
        }
        if (equal) {
          counts[j]++;
          break;
        }
      }
      j = (j + 1) & mask;
    }
  }

  const cmpWord = (s1, l1, s2, l2) => {
    const m = l1 < l2 ? l1 : l2;
    for (let k = 0; k < m; k++) {
      const d = buf[s1 + k] - buf[s2 + k];
      if (d !== 0) return d;
    }
    return l1 - l2;
  };

  // Keep only the best ten, best first: count desc, then word asc.
  const top = [];
  for (let j = 0; j < cap; j++) {
    const s = starts[j];
    if (s < 0) continue;
    const c = counts[j];
    const l = lens[j];
    if (top.length === 10) {
      const last = top[9];
      if (c < last.c) continue;
      if (c === last.c && cmpWord(s, l, last.s, last.l) > 0) continue;
    }
    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      if (c > prev.c || (c === prev.c && cmpWord(s, l, prev.s, prev.l) < 0)) pos--;
      else break;
    }
    top.splice(pos, 0, { s, l, c });
    if (top.length > 10) top.length = 10;
  }

  let out = '';
  for (const t of top) {
    out += buf.toString('ascii', t.s, t.s + t.l) + ' ' + t.c + '\n';
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, basename(name, extname(name)) + '.out'), out);
}

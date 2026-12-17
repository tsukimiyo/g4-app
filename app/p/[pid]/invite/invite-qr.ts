// QR Model 2, byte mode, error correction M. Invite URLs are encoded locally;
// no external QR service receives the invitation token. Versions 1–15 cover normal URLs.
const blocks = [
  [[1, 26, 16]], [[1, 44, 28]], [[1, 70, 44]], [[2, 50, 32]],
  [[2, 67, 43]], [[4, 43, 27]], [[4, 49, 31]], [[2, 60, 38], [2, 61, 39]],
  [[3, 58, 36], [2, 59, 37]], [[4, 69, 43], [1, 70, 44]],
  [[1, 80, 50], [4, 81, 51]], [[6, 58, 36], [2, 59, 37]],
  [[8, 59, 37], [1, 60, 38]], [[4, 64, 40], [5, 65, 41]],
  [[5, 65, 41], [5, 66, 42]],
];
const alignment = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38],
  [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58],
  [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70],
];

function multiply(a: number, b: number) {
  let result = 0;
  while (b) {
    if (b & 1) result ^= a;
    a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    b >>>= 1;
  }
  return result;
}

function errorCorrection(data: number[], count: number) {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < count; i++) {
    const next = Array<number>(generator.length + 1).fill(0);
    generator.forEach((coefficient, j) => {
      next[j] ^= coefficient;
      next[j + 1] ^= multiply(coefficient, root);
    });
    generator = next;
    root = multiply(root, 2);
  }
  const remainder = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = remainder[i];
    generator.forEach((coefficient, j) => { remainder[i + j] ^= multiply(coefficient, factor); });
  }
  return remainder.slice(data.length);
}

function codewords(bytes: Uint8Array, version: number) {
  const layout = blocks[version - 1].flatMap(([count, total, data]) =>
    Array.from({ length: count }, () => ({ total, data })),
  );
  const capacity = layout.reduce((sum, block) => sum + block.data, 0);
  const bits: number[] = [];
  const append = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  append(4, 4); // byte mode
  append(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((byte) => append(byte, 8));
  append(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((value, bit) => value * 2 + bit, 0));
  }
  for (let i = 0; data.length < capacity; i++) data.push(i % 2 ? 0x11 : 0xec);
  let offset = 0;
  const chunks = layout.map((block) => {
    const chunk = data.slice(offset, offset + block.data);
    offset += block.data;
    return { data: chunk, ecc: errorCorrection(chunk, block.total - block.data) };
  });
  const result: number[] = [];
  for (const key of ["data", "ecc"] as const) {
    for (let i = 0; i < Math.max(...chunks.map((chunk) => chunk[key].length)); i++) {
      for (const chunk of chunks) if (i < chunk[key].length) result.push(chunk[key][i]);
    }
  }
  return result;
}

function bch(value: number, polynomial: number, shift: number) {
  let remainder = value << shift;
  for (let i = 31 - Math.clz32(remainder); i >= shift; i--) {
    if ((remainder >>> i) & 1) remainder ^= polynomial << (i - shift);
  }
  return (value << shift) | remainder;
}

const masks = [
  (r: number, c: number) => (r + c) % 2 === 0,
  (r: number) => r % 2 === 0,
  (_r: number, c: number) => c % 3 === 0,
  (r: number, c: number) => (r + c) % 3 === 0,
  (r: number, c: number) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r: number, c: number) => (r * c) % 2 + (r * c) % 3 === 0,
  (r: number, c: number) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
  (r: number, c: number) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
];

function matrix(version: number, words: number[], mask: number) {
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null));
  const set = (r: number, c: number, value: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) grid[r][c] = value;
  };
  for (const [row, col] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
    for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
      const d = Math.max(Math.abs(dr), Math.abs(dc));
      set(row + dr, col + dc, d !== 2 && d !== 4);
    }
  }
  for (const r of alignment[version - 1]) for (const c of alignment[version - 1]) {
    if (grid[r][c] !== null) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  for (let i = 8; i < size - 8; i++) {
    if (grid[i][6] === null) set(i, 6, i % 2 === 0);
    if (grid[6][i] === null) set(6, i, i % 2 === 0);
  }
  const format = bch(mask, 0x537, 10) ^ 0x5412; // M has format bits 00
  for (let i = 0; i < 15; i++) {
    const bit = ((format >>> i) & 1) !== 0;
    set(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, bit);
    set(8, i < 8 ? size - i - 1 : i === 8 ? 7 : 14 - i, bit);
  }
  set(size - 8, 8, true);
  if (version >= 7) {
    const value = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const bit = ((value >>> i) & 1) !== 0;
      const r = Math.floor(i / 3), c = size - 11 + (i % 3);
      set(r, c, bit);
      set(c, r, bit);
    }
  }
  let index = 0;
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const row = upward ? size - 1 - i : i;
      for (let col = right; col >= right - 1; col--) {
        if (grid[row][col] !== null) continue;
        const bit = index < words.length * 8 && ((words[index >>> 3] >>> (7 - (index % 8))) & 1) !== 0;
        set(row, col, bit !== masks[mask](row, col));
        index++;
      }
    }
    upward = !upward;
  }
  return grid.map((row) => row.map(Boolean));
}

function penalty(grid: boolean[][]) {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) dark++;
      if (r && c && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) score += 3;
    }
    for (const line of [grid[r], grid.map((row) => row[r])]) {
      let run = 1;
      for (let i = 1; i <= size; i++) {
        if (i < size && line[i] === line[i - 1]) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      const pattern = line.map(Number).join("");
      for (let i = 0; i <= size - 11; i++) {
        const part = pattern.slice(i, i + 11);
        if (part === "10111010000" || part === "00001011101") score += 40;
      }
    }
  }
  return score + Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
}

/** The QR contains the exact URL. Returns null for an unsupported (overlong) link. */
export function inviteQrMatrix(link: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(link);
  const index = blocks.findIndex((layout, i) => {
    const capacity = layout.reduce((sum, [count, , data]) => sum + count * data, 0);
    return 4 + (i < 9 ? 8 : 16) + bytes.length * 8 <= capacity * 8;
  });
  if (index < 0 || !link) return null;
  const version = index + 1;
  const words = codewords(bytes, version);
  let best = matrix(version, words, 0);
  let bestScore = penalty(best);
  for (let mask = 1; mask < masks.length; mask++) {
    const candidate = matrix(version, words, mask);
    const score = penalty(candidate);
    if (score < bestScore) { best = candidate; bestScore = score; }
  }
  return best;
}

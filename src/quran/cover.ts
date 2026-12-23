import zlib from 'node:zlib';

const SIZE = 300;
const GROUND = [0x1b, 0x6b, 0x4b] as const;
const ARCH = [0xcf, 0xe8, 0xdd] as const;

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** Inside a pointed arch `half` wide on each side, its top at `top`, standing on `foot`. */
function inArch(x: number, y: number, half: number, top: number, foot: number): boolean {
  const dx = Math.abs(x - SIZE / 2);
  if (y > foot || dx > half) return false;
  const spring = top + half * Math.sqrt(3);
  // Two arcs, each centred on the other side's springing.
  return y >= spring || Math.hypot(dx + half, y - spring) <= 2 * half;
}

let cover: Buffer | null = null;

/** The albums' picture: a mihrab. A PNG, since players on phones do not draw SVG. */
export function coverPng(): Buffer {
  if (cover) return cover;
  const rows = Buffer.alloc((SIZE * 3 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const row = y * (SIZE * 3 + 1);
    for (let x = 0; x < SIZE; x++) {
      const line = inArch(x, y, 80, 60, 245) && !inArch(x, y, 68, 81, 245);
      const [r, g, b] = line ? ARCH : GROUND;
      rows.set([r, g, b], row + 1 + x * 3);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIZE, 0);
  head.writeUInt32BE(SIZE, 4);
  head.set([8, 2, 0, 0, 0], 8);
  cover = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return cover;
}

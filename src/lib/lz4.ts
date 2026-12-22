/**
 * Pure TypeScript LZ4 block compressor compatible with LZ4 raw blocks
 * used inside XTEink XTZ4 / XTCZ containers.
 */
const MIN_MATCH = 4;
const HASH_LOG = 16;
const HASH_SIZE = 1 << HASH_LOG;
const MFLIMIT = 12;
const LAST_LITERALS = 5;

function hash4(buf: Uint8Array, pos: number): number {
  const v =
    (buf[pos] |
      (buf[pos + 1] << 8) |
      (buf[pos + 2] << 16) |
      (buf[pos + 3] << 24)) >>>
    0;
  return (Math.imul(v, 2654435761) >>> (32 - HASH_LOG)) & (HASH_SIZE - 1);
}

function readU32(buf: Uint8Array, pos: number): number {
  return (
    (buf[pos] |
      (buf[pos + 1] << 8) |
      (buf[pos + 2] << 16) |
      (buf[pos + 3] << 24)) >>>
    0
  );
}

export function lz4CompressBlock(src: Uint8Array): Uint8Array {
  const srcLen = src.length;
  if (srcLen === 0) return new Uint8Array(0);

  const maxOut = srcLen + ((srcLen / 255) | 0) + 16;
  const dst = new Uint8Array(maxOut);
  const hashTable = new Int32Array(HASH_SIZE).fill(-1);

  let ip = 0;
  let anchor = 0;
  let op = 0;
  const limit = srcLen - MFLIMIT;

  if (srcLen > MFLIMIT) {
    while (ip < limit) {
      const h = hash4(src, ip);
      const ref = hashTable[h];
      hashTable[h] = ip;

      if (
        ref >= 0 &&
        ip - ref <= 65535 &&
        readU32(src, ref) === readU32(src, ip)
      ) {
        // Emit literal length token
        const litLen = ip - anchor;
        const tokenPos = op++;
        let token = 0;

        if (litLen >= 15) {
          token = 0xf0;
          let rem = litLen - 15;
          while (rem >= 255) {
            dst[op++] = 255;
            rem -= 255;
          }
          dst[op++] = rem;
        } else {
          token = litLen << 4;
        }

        // Copy literals
        dst.set(src.subarray(anchor, ip), op);
        op += litLen;

        // Emit offset (little-endian uint16)
        const offset = ip - ref;
        dst[op++] = offset & 0xff;
        dst[op++] = (offset >>> 8) & 0xff;

        // Extend match
        ip += MIN_MATCH;
        let matchPos = ref + MIN_MATCH;
        const matchLimit = srcLen - LAST_LITERALS;
        while (ip < matchLimit && src[ip] === src[matchPos]) {
          ip++;
          matchPos++;
        }

        const matchLen = ip - (anchor + litLen) - MIN_MATCH;
        if (matchLen >= 15) {
          token |= 0x0f;
          let rem = matchLen - 15;
          while (rem >= 255) {
            dst[op++] = 255;
            rem -= 255;
          }
          dst[op++] = rem;
        } else {
          token |= matchLen;
        }

        dst[tokenPos] = token;
        anchor = ip;
        if (ip < limit) {
          hashTable[hash4(src, ip - 2)] = ip - 2;
        }
      } else {
        ip++;
      }
    }
  }

  // Emit remaining literals
  const lastLitLen = srcLen - anchor;
  if (lastLitLen >= 15) {
    dst[op++] = 0xf0;
    let rem = lastLitLen - 15;
    while (rem >= 255) {
      dst[op++] = 255;
      rem -= 255;
    }
    dst[op++] = rem;
  } else {
    dst[op++] = lastLitLen << 4;
  }
  dst.set(src.subarray(anchor, srcLen), op);
  op += lastLitLen;

  return dst.subarray(0, op);
}

/**
 * Encodes an XTC/XTCH buffer into XTEink XTZ4/XTCZ block-compressed format.
 * Mirrors XteinkConverter.compress() in MainActivity.kt byte-for-byte.
 */
export function compressXtcz(bytes: Uint8Array, blockSize = 4096): Uint8Array {
  const chunks: Uint8Array[] = [];
  const header = new Uint8Array(12);
  const hView = new DataView(header.buffer);
  header[0] = 0x58; // 'X'
  header[1] = 0x54; // 'T'
  header[2] = 0x5a; // 'Z'
  header[3] = 0x34; // '4'
  hView.setUint32(4, bytes.length, true);
  hView.setUint32(8, blockSize, true);
  chunks.push(header);

  let totalSize = 12;
  let offset = 0;
  while (offset < bytes.length) {
    const n = Math.min(blockSize, bytes.length - offset);
    const chunk = bytes.subarray(offset, offset + n);
    const compressed = lz4CompressBlock(chunk);
    const lenBuf = new Uint8Array(4);
    const lenView = new DataView(lenBuf.buffer);
    if (compressed.length >= n) {
      lenView.setInt32(0, n | -2147483648, true); // Int.MIN_VALUE flag
      chunks.push(lenBuf, chunk);
      totalSize += 4 + n;
    } else {
      lenView.setUint32(0, compressed.length, true);
      chunks.push(lenBuf, compressed);
      totalSize += 4 + compressed.length;
    }
    offset += n;
  }

  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Pure-TypeScript ICO encoder (multi-size PNG-in-ICO) and decoder (PNG or DIB entries).
 */

export interface IcoPngEntry {
  pngBuffer: Buffer;
  width: number;
  height: number;
}

export type DecodedIco =
  | { pngBuffer: Buffer }
  | { rgba: Buffer; width: number; height: number; channels: 4 };

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function encodePngsToIco(entries: IcoPngEntry[]): Buffer {
  if (entries.length === 0) {
    throw new Error("At least one PNG entry is required to build an ICO file.");
  }

  const headerSize = 6;
  const dirEntrySize = 16;
  const dirTotalSize = headerSize + dirEntrySize * entries.length;

  let payloadSize = 0;
  for (const e of entries) {
    if (e.width <= 0 || e.width > 256 || e.height <= 0 || e.height > 256) {
      throw new Error(
        `ICO entry dimensions must be between 1 and 256 (got ${e.width}x${e.height}).`
      );
    }
    payloadSize += e.pngBuffer.length;
  }

  const out = Buffer.alloc(dirTotalSize + payloadSize);

  // ICONDIR (6 bytes)
  out.writeUInt16LE(0, 0); // reserved
  out.writeUInt16LE(1, 2); // type = 1 (ICO)
  out.writeUInt16LE(entries.length, 4);

  let dataOffset = dirTotalSize;
  for (let i = 0; i < entries.length; i++) {
    const { pngBuffer, width, height } = entries[i];
    const dirOffset = headerSize + i * dirEntrySize;

    out.writeUInt8(width >= 256 ? 0 : width, dirOffset);
    out.writeUInt8(height >= 256 ? 0 : height, dirOffset + 1);
    out.writeUInt8(0, dirOffset + 2); // color count
    out.writeUInt8(0, dirOffset + 3); // reserved
    out.writeUInt16LE(1, dirOffset + 4); // planes
    out.writeUInt16LE(32, dirOffset + 6); // bpp
    out.writeUInt32LE(pngBuffer.length, dirOffset + 8);
    out.writeUInt32LE(dataOffset, dirOffset + 12);

    pngBuffer.copy(out, dataOffset);
    dataOffset += pngBuffer.length;
  }

  return out;
}

export function isIcoBuffer(buffer: Buffer): boolean {
  if (buffer.length < 22) return false;
  const reserved = buffer.readUInt16LE(0);
  const type = buffer.readUInt16LE(2);
  const count = buffer.readUInt16LE(4);
  if (reserved !== 0 || (type !== 1 && type !== 2) || count === 0) return false;
  if (buffer.length < 6 + count * 16) return false;

  const firstSize = buffer.readUInt32LE(6 + 8);
  const firstOffset = buffer.readUInt32LE(6 + 12);
  return firstOffset >= 6 + count * 16 && firstOffset + firstSize <= buffer.length;
}

export function decodeIcoToImage(icoBuffer: Buffer): DecodedIco {
  if (!isIcoBuffer(icoBuffer)) {
    throw new Error("Invalid ICO file header.");
  }

  const count = icoBuffer.readUInt16LE(4);
  let bestIndex = -1;
  let bestScore = -1;

  for (let i = 0; i < count; i++) {
    const dirOffset = 6 + i * 16;
    const rawW = icoBuffer.readUInt8(dirOffset);
    const rawH = icoBuffer.readUInt8(dirOffset + 1);
    const w = rawW === 0 ? 256 : rawW;
    const h = rawH === 0 ? 256 : rawH;
    const bpp = icoBuffer.readUInt16LE(dirOffset + 6);
    const size = icoBuffer.readUInt32LE(dirOffset + 8);
    const offset = icoBuffer.readUInt32LE(dirOffset + 12);

    if (offset + size > icoBuffer.length || size === 0) continue;

    const score = w * h * 100 + bpp;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  if (bestIndex === -1) {
    throw new Error("No valid icon entries found in ICO file.");
  }

  const bestDir = 6 + bestIndex * 16;
  const entrySize = icoBuffer.readUInt32LE(bestDir + 8);
  const entryOffset = icoBuffer.readUInt32LE(bestDir + 12);
  const slice = icoBuffer.subarray(entryOffset, entryOffset + entrySize);

  if (slice.length >= 8 && slice.subarray(0, 8).equals(PNG_MAGIC)) {
    return { pngBuffer: Buffer.from(slice) };
  }

  // Fallback: DIB inside ICO (BITMAPINFOHEADER + XOR mask + AND mask)
  if (slice.length < 40) {
    throw new Error("Invalid DIB entry inside ICO file.");
  }

  const dibSize = slice.readUInt32LE(0);
  const width = slice.readInt32LE(4);
  const totalHeight = Math.abs(slice.readInt32LE(8));
  const height = Math.floor(totalHeight / 2);
  const bpp = slice.readUInt16LE(14);
  const colorsUsed = slice.readUInt32LE(32);

  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid ICO DIB dimensions: ${width}x${height}`);
  }

  let paletteSize = 0;
  if (bpp <= 8) {
    paletteSize = (colorsUsed > 0 ? colorsUsed : 1 << bpp) * 4;
  }

  const xorOffset = dibSize + paletteSize;
  const xorStride = Math.ceil((width * bpp) / 32) * 4;
  const andOffset = xorOffset + xorStride * height;
  const andStride = Math.ceil(width / 32) * 4;

  const rgba = Buffer.alloc(width * height * 4);
  let hasNonZeroAlpha = false;

  for (let y = 0; y < height; y++) {
    const dstY = height - 1 - y;
    const xorRow = xorOffset + y * xorStride;
    const andRow = andOffset + y * andStride;

    for (let x = 0; x < width; x++) {
      const dstIdx = (dstY * width + x) * 4;
      const andByteIdx = andRow + Math.floor(x / 8);
      const andBit =
        andByteIdx < slice.length
          ? (slice[andByteIdx] >> (7 - (x % 8))) & 1
          : 0;
      const maskAlpha = andBit === 1 ? 0 : 255;

      if (bpp === 32) {
        const srcIdx = xorRow + x * 4;
        rgba[dstIdx] = slice[srcIdx + 2];
        rgba[dstIdx + 1] = slice[srcIdx + 1];
        rgba[dstIdx + 2] = slice[srcIdx];
        const a = slice[srcIdx + 3];
        if (a !== 0) hasNonZeroAlpha = true;
        rgba[dstIdx + 3] = a;
      } else if (bpp === 24) {
        const srcIdx = xorRow + x * 3;
        rgba[dstIdx] = slice[srcIdx + 2];
        rgba[dstIdx + 1] = slice[srcIdx + 1];
        rgba[dstIdx + 2] = slice[srcIdx];
        rgba[dstIdx + 3] = maskAlpha;
        hasNonZeroAlpha = true;
      } else if (bpp === 8) {
        const idx = slice[xorRow + x];
        const palIdx = dibSize + idx * 4;
        rgba[dstIdx] = slice[palIdx + 2];
        rgba[dstIdx + 1] = slice[palIdx + 1];
        rgba[dstIdx + 2] = slice[palIdx];
        rgba[dstIdx + 3] = maskAlpha;
        hasNonZeroAlpha = true;
      } else {
        throw new Error(`Unsupported ICO DIB bit depth: ${bpp} bpp`);
      }
    }
  }

  if (bpp === 32 && !hasNonZeroAlpha && andOffset + andStride * height <= slice.length) {
    for (let y = 0; y < height; y++) {
      const dstY = height - 1 - y;
      const andRow = andOffset + y * andStride;
      for (let x = 0; x < width; x++) {
        const andBit = (slice[andRow + Math.floor(x / 8)] >> (7 - (x % 8))) & 1;
        rgba[(dstY * width + x) * 4 + 3] = andBit === 1 ? 0 : 255;
      }
    }
  }

  return { rgba, width, height, channels: 4 };
}

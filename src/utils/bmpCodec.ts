/**
 * Pure-TypeScript BMP (24-bit RGB / 32-bit RGBA) encoder and decoder.
 */

export interface DecodedBmp {
  data: Buffer;
  width: number;
  height: number;
  channels: 4;
}

export function encodeRgbaToBmp(
  rawRgba: Buffer,
  width: number,
  height: number,
  includeAlpha = false
): Buffer {
  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid BMP dimensions: ${width}x${height}`);
  }
  const expectedLen = width * height * 4;
  if (rawRgba.length < expectedLen) {
    throw new Error(
      `RGBA buffer too small: expected ${expectedLen} bytes, got ${rawRgba.length}`
    );
  }

  const bpp = includeAlpha ? 32 : 24;
  const bytesPerPixel = bpp / 8;
  const rowStride = Math.ceil((width * bytesPerPixel) / 4) * 4;
  const imageSize = rowStride * height;
  const pixelOffset = 54;
  const fileSize = pixelOffset + imageSize;

  const out = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  out.write("BM", 0, "ascii");
  out.writeUInt32LE(fileSize, 2);
  out.writeUInt16LE(0, 6);
  out.writeUInt16LE(0, 8);
  out.writeUInt32LE(pixelOffset, 10);

  // BITMAPINFOHEADER (40 bytes)
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22); // positive = bottom-up
  out.writeUInt16LE(1, 26); // planes
  out.writeUInt16LE(bpp, 28);
  out.writeUInt32LE(0, 30); // BI_RGB
  out.writeUInt32LE(imageSize, 34);
  out.writeInt32LE(2835, 38); // ~72 DPI
  out.writeInt32LE(2835, 42);
  out.writeUInt32LE(0, 46);
  out.writeUInt32LE(0, 50);

  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y; // bottom-up
    const dstRowOffset = pixelOffset + y * rowStride;
    for (let x = 0; x < width; x++) {
      const srcIdx = (srcRow * width + x) * 4;
      const dstIdx = dstRowOffset + x * bytesPerPixel;
      out[dstIdx] = rawRgba[srcIdx + 2]; // B
      out[dstIdx + 1] = rawRgba[srcIdx + 1]; // G
      out[dstIdx + 2] = rawRgba[srcIdx]; // R
      if (includeAlpha) {
        out[dstIdx + 3] = rawRgba[srcIdx + 3]; // A
      }
    }
  }

  return out;
}

function maskShiftAndBits(mask: number): { shift: number; bits: number } {
  if (mask === 0) return { shift: 0, bits: 0 };
  let shift = 0;
  let m = mask >>> 0;
  while ((m & 1) === 0) {
    m >>>= 1;
    shift++;
  }
  let bits = 0;
  while ((m & 1) === 1) {
    m >>>= 1;
    bits++;
  }
  return { shift, bits };
}

function extractMaskedChannel(val: number, mask: number): number {
  if (mask === 0) return 255;
  const { shift, bits } = maskShiftAndBits(mask);
  const raw = (val & mask) >>> shift;
  if (bits === 8) return raw;
  const maxVal = (1 << bits) - 1;
  return maxVal > 0 ? Math.round((raw * 255) / maxVal) : 0;
}

export function decodeBmpToRgba(bmpBuffer: Buffer): DecodedBmp {
  if (bmpBuffer.length < 54 || bmpBuffer.toString("ascii", 0, 2) !== "BM") {
    throw new Error("Invalid BMP file header.");
  }

  const pixelOffset = bmpBuffer.readUInt32LE(10);
  const dibSize = bmpBuffer.readUInt32LE(14);
  if (dibSize < 40 || bmpBuffer.length < 14 + dibSize) {
    throw new Error(`Unsupported BMP DIB header size: ${dibSize}`);
  }

  const width = bmpBuffer.readInt32LE(18);
  const rawHeight = bmpBuffer.readInt32LE(22);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = bmpBuffer.readUInt16LE(28);
  const compression = bmpBuffer.readUInt32LE(30);
  const colorsUsed = bmpBuffer.readUInt32LE(46);

  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid BMP dimensions: ${width}x${height}`);
  }

  if (compression !== 0 && compression !== 3) {
    throw new Error(`Unsupported BMP compression method: ${compression}`);
  }
  if (compression === 3 && bpp !== 32 && bpp !== 16) {
    throw new Error(`Unsupported BI_BITFIELDS BMP with ${bpp} bpp`);
  }

  const rowStride = Math.ceil((width * bpp) / 32) * 4;
  if (pixelOffset + rowStride * height > bmpBuffer.length) {
    throw new Error("Truncated BMP pixel data.");
  }

  const out = Buffer.alloc(width * height * 4);

  let rMask = 0x00ff0000;
  let gMask = 0x0000ff00;
  let bMask = 0x000000ff;
  let aMask = 0xff000000;
  if (compression === 3 && bmpBuffer.length >= 14 + 52) {
    rMask = bmpBuffer.readUInt32LE(54);
    gMask = bmpBuffer.readUInt32LE(58);
    bMask = bmpBuffer.readUInt32LE(62);
    aMask = dibSize >= 56 && bmpBuffer.length >= 70 ? bmpBuffer.readUInt32LE(66) : 0;
  }

  let palette: Buffer | null = null;
  if (bpp === 8) {
    const paletteOffset = 14 + dibSize;
    const numColors = colorsUsed > 0 ? colorsUsed : 256;
    palette = bmpBuffer.subarray(paletteOffset, paletteOffset + numColors * 4);
  }

  for (let y = 0; y < height; y++) {
    const dstY = topDown ? y : height - 1 - y;
    const srcRowOffset = pixelOffset + y * rowStride;

    for (let x = 0; x < width; x++) {
      const dstIdx = (dstY * width + x) * 4;

      if (bpp === 32) {
        const srcIdx = srcRowOffset + x * 4;
        if (compression === 3) {
          const val = bmpBuffer.readUInt32LE(srcIdx);
          out[dstIdx] = extractMaskedChannel(val, rMask);
          out[dstIdx + 1] = extractMaskedChannel(val, gMask);
          out[dstIdx + 2] = extractMaskedChannel(val, bMask);
          out[dstIdx + 3] = aMask !== 0 ? extractMaskedChannel(val, aMask) : 255;
        } else {
          out[dstIdx] = bmpBuffer[srcIdx + 2]; // R
          out[dstIdx + 1] = bmpBuffer[srcIdx + 1]; // G
          out[dstIdx + 2] = bmpBuffer[srcIdx]; // B
          out[dstIdx + 3] = bmpBuffer[srcIdx + 3]; // A
        }
      } else if (bpp === 24) {
        const srcIdx = srcRowOffset + x * 3;
        out[dstIdx] = bmpBuffer[srcIdx + 2]; // R
        out[dstIdx + 1] = bmpBuffer[srcIdx + 1]; // G
        out[dstIdx + 2] = bmpBuffer[srcIdx]; // B
        out[dstIdx + 3] = 255;
      } else if (bpp === 8 && palette) {
        const index = bmpBuffer[srcRowOffset + x];
        const palIdx = index * 4;
        if (palIdx + 2 < palette.length) {
          out[dstIdx] = palette[palIdx + 2];
          out[dstIdx + 1] = palette[palIdx + 1];
          out[dstIdx + 2] = palette[palIdx];
        } else {
          out[dstIdx] = index;
          out[dstIdx + 1] = index;
          out[dstIdx + 2] = index;
        }
        out[dstIdx + 3] = 255;
      } else {
        throw new Error(`Unsupported BMP bit depth: ${bpp} bpp`);
      }
    }
  }

  return { data: out, width, height, channels: 4 };
}

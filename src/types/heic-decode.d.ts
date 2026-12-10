declare module "heic-decode" {
  export default function decode(options: {
    buffer: Buffer | Uint8Array | ArrayBufferLike;
  }): Promise<{
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
  }>;
}

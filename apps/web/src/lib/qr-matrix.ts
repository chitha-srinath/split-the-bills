import { encode } from "uqr";

export type QrMatrix = number[][];

/** Real QR encoding; the 4-module border is the quiet zone scanners need to find the code. */
export function generateQrMatrix(value: string): QrMatrix {
  return encode(value, { border: 4 }).data.map((row) => row.map(Number));
}

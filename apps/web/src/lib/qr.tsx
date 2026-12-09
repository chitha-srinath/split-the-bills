import { encode } from "uqr";

export type QrMatrix = number[][];

/** Real QR encoding; the 4-module border is the quiet zone scanners need to find the code. */
export function generateQrMatrix(value: string): QrMatrix {
  return encode(value, { border: 4 }).data.map((row) => row.map(Number));
}

interface QrCodeSvgProps {
  value: string;
  size?: number;
  className?: string;
  /** Module color; keep it dark so cameras can read it against the white background. */
  color?: string;
}

export function QrCodeSvg({ value, size = 200, className, color = "black" }: QrCodeSvgProps) {
  const matrix = generateQrMatrix(value);
  const moduleSize = size / matrix.length;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      role="img"
      aria-label={`QR code for ${value}`}
    >
      <title>QR Code</title>
      <rect width={size} height={size} fill="white" />
      {matrix.map((row, rowIndex) =>
        row.map(
          (cell, colIndex) =>
            cell === 1 && (
              <rect
                key={`${rowIndex}-${colIndex}`}
                x={colIndex * moduleSize}
                y={rowIndex * moduleSize}
                width={moduleSize}
                height={moduleSize}
                fill={color}
              />
            ),
        ),
      )}
    </svg>
  );
}

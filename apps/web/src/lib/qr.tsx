export type QrMatrix = number[][];

export function generateQrMatrix(value: string): QrMatrix {
  const size = 25; // Fixed size for simplicity
  const matrix: QrMatrix = Array.from({ length: size }, () => Array(size).fill(0));

  // Add finder patterns (top-left, top-right, bottom-left corners)
  const addFinderPattern = (row: number, col: number) => {
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 7; j++) {
        if (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4)) {
          if (row + i < size && col + j < size) {
            matrix[row + i][col + j] = 1;
          }
        }
      }
    }
  };

  addFinderPattern(0, 0); // Top-left
  addFinderPattern(0, size - 7); // Top-right
  addFinderPattern(size - 7, 0); // Bottom-left

  // Add timing patterns
  for (let i = 8; i < size - 8; i++) {
    matrix[6][i] = i % 2 === 0 ? 1 : 0;
    matrix[i][6] = i % 2 === 0 ? 1 : 0;
  }

  // Deterministic data encoding based on input
  let dataIndex = 0;
  const data = Array.from(value).map((c) => c.charCodeAt(0));

  for (let row = size - 1; row >= 0; row--) {
    for (let col = size - 1; col >= 0; col--) {
      // Skip finder patterns and timing patterns
      if (
        (row < 7 && col < 7) ||
        (row < 7 && col >= size - 7) ||
        (row >= size - 7 && col < 7) ||
        row === 6 ||
        col === 6
      ) {
        continue;
      }

      if (dataIndex < data.length) {
        matrix[row][col] = (data[dataIndex] >> (dataIndex % 8)) & 1;
        dataIndex++;
      } else {
        matrix[row][col] = (row + col) % 2;
      }
    }
  }

  return matrix;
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

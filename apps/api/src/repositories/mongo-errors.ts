/** True for MongoDB's duplicate-key error (E11000), the signal of a unique-index race. */
export const isDuplicateKey = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;

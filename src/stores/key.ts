const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * The segments of a store key. A key may not leave its root: every segment is plain and is not
 * `.` or `..`, which also refuses an absolute key and an empty segment.
 */
export function storeKeySegments(key: string): string[] {
  const segments = key.split("/");
  const plain = segments.every((segment) => SAFE_SEGMENT.test(segment) && segment !== "." && segment !== "..");
  if (!plain) throw new Error(`invalid store key "${key}"`);
  return segments;
}

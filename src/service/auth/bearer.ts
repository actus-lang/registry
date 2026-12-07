const BEARER = /^Bearer +(\S+)$/i;

/** The token of `Authorization: Bearer <token>`, or `undefined` when the header is missing or another scheme. */
export function bearerToken(request: Request): string | undefined {
  const header = request.headers.get("authorization");
  if (header === null) return undefined;
  return BEARER.exec(header)?.[1];
}

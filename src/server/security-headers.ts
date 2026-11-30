// Security headers for every response (ASVS V14.4). Pure: values in, headers out.

export const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; " +
  "base-uri 'none'; form-action 'self'; object-src 'none'";

export const PERMISSIONS_POLICY = 'microphone=(self), camera=(), geolocation=()';

// Strict-Transport-Security is sent only when the public address is https, so a
// plain http development server never tells browsers to insist on https.
export function securityHeaders(publicBaseUrl?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'permissions-policy': PERMISSIONS_POLICY,
    'content-security-policy': CSP,
  };
  if (publicBaseUrl !== undefined && /^https:\/\//i.test(publicBaseUrl.trim())) {
    headers['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

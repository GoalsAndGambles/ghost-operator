// The address of a guarded link (Requirement 29). Pure and bundle safe. The token holds the real address, signed.
// A demo link carries the demo session id so the server checks the same sandbox the visitor approved sites in.
export function checkHref(token: string, demoSession?: string): string {
  return '/check.html?t=' + token + (demoSession === undefined ? '' : '&demo=' + demoSession);
}

export interface GuardedLinkView {
  readonly host: string;
  readonly token: string;
}

export function toTextLinks(links: readonly GuardedLinkView[] | undefined, demoSession?: string): { host: string; href: string }[] {
  return (links ?? []).map((l) => ({ host: l.host, href: checkHref(l.token, demoSession) }));
}

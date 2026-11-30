// The consent statement the owner reads aloud (product.md "Mimic the user").
// Pure, shared by the owner page and the server.

export const MAX_NAME_CHARS = 60;

// Letters, spaces, and the marks real names use. No digits or symbols that could
// change what the sentence says.
export function cleanOwnerName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name === '' || name.length > MAX_NAME_CHARS) return undefined;
  return /^[\p{L}][\p{L}\p{M} .'-]*$/u.test(name) ? name : undefined;
}

export function consentStatement(name: string): string {
  return 'I, ' + name + ', agree that Ghost Operator may use my recorded voice to answer calls for me.';
}

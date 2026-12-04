// True when a value (a six digit code, for example) is held as a field anywhere inside a structure: a string equal to it, or a
// number with the same digits. A plain substring search on JSON would trip over times and hashes that happen to contain the digits.
export function holdsValue(structure: unknown, value: string): boolean {
  if (typeof structure === 'string') return structure === value || structure.split(/[^0-9]+/).includes(value);
  if (typeof structure === 'number') return String(structure) === value;
  if (Array.isArray(structure)) return structure.some((x) => holdsValue(x, value));
  if (typeof structure === 'object' && structure !== null) return Object.values(structure).some((x) => holdsValue(x, value));
  return false;
}

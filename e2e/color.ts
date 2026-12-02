// WCAG 2.x contrast math for the e2e specs that need a number (the call screen warning must reach 7:1).
function rgb(s: string): [number, number, number] {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error('unsupported color ' + s);
  const p = (m[1] as string).split(',').map((x) => parseFloat(x));
  return [p[0] as number, p[1] as number, p[2] as number];
}

function lum([r, g, b]: [number, number, number]): number {
  const f = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function ratio(fg: string, bg: string): number {
  const a = lum(rgb(fg));
  const b = lum(rgb(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

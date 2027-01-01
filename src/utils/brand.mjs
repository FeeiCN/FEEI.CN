export const monogram = 'M0 0h14v5H5.5v3h7.4v4.8H5.5V20H0Z';
const e = 'h14v5h-8.5v2.6h7.6v4.6h-7.6V15h8.5v5h-14Z';
export const wordmark = monogram + 'M16 0' + e + 'M32 0' + e + 'M48 0h5.5v20H48Z';

export function particleArc() {
  let seed = 2012;
  const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
  const paths = ['', '', ''];
  for (let i = 0; i < 1550; i++) {
    const t = random() * 3.05 - 1.38;
    const spread = (random() + random() + random() - 1.5) * (18 + (t + 1.4) * 22);
    const x = 51 + Math.cos(t) * 218 + spread;
    const y = 194 + Math.sin(t) * 150 + Math.cos(t) * 41 + spread * .5;
    if (x > 0 && y > 0 && y < 390) paths[i % 3] += 'M' + Math.round(x) + ' ' + Math.round(y) + 'h.1';
  }
  return paths;
}

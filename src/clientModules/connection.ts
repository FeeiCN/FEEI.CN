export function limitedConnection(): boolean {
  const network = (navigator as Navigator & {
    connection?: {saveData?: boolean; effectiveType?: string; downlink?: number; rtt?: number};
  }).connection;
  return navigator.onLine === false || Boolean(network?.saveData) || /2g|3g/.test(network?.effectiveType ?? '') ||
    (network?.rtt ?? 0) >= 350 || (network?.downlink ?? Infinity) < 1.5;
}

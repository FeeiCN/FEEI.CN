export const STATIC_ASSET_ORIGIN = 'https://feei.cn';
export const siteShareImagePath = '/img/feei-share.png';

export function dailyPhotoSrcSet(src: string, width: number): string | undefined {
  if (width <= 360 || !Number.isSafeInteger(width) ||
      !/^https:\/\/feei\.cn\/media\/20\d\d\/(?:0[1-9]|1[0-2])\/\d{12}(?:-\d+)?\.webp$/.test(src)) return;
  const variants = [360, 720, 1440].filter(size => size < width)
    .map(size => src.slice(0, -5) + '-w' + size + '.webp ' + size + 'w');
  if (width <= 1440) variants.push(src + ' ' + width + 'w');
  return variants.join(', ');
}

export function staticAssetUrl(value: string): string;
export function staticAssetUrl(value: string | undefined): string | undefined;
export function staticAssetUrl(value: string | undefined): string | undefined {
  if (!value || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value)) return value;
  const path = value.replace(/^(?:\.\.?\/)+/, '').replace(/^\/?static\//, '/');
  return /^\/?(?:media|music|img|data)\//.test(path)
    ? `${STATIC_ASSET_ORIGIN}/${path.replace(/^\//, '')}`
    : value;
}

export function staticAssetSrcSet(value: string | undefined): string | undefined {
  return value?.replace(/(^\s*|,\s*)(\/?(?:static\/)?(?:media|music|img|data)\/[^\s,]+)/g,
    (_match, separator: string, url: string) => `${separator}${staticAssetUrl(url)}`);
}

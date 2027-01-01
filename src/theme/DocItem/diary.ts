const diaryPath = /^\/(\d{4}-\d{2}-\d{2})\/?$/;
type Parts = typeof import('./diaryParts');
// Docusaurus preloads the matched route before hydration. SSG and dev render synchronously.
let parts: Parts | undefined = process.env.HYDRATE_CLIENT_ENTRY ? undefined : require('./diaryParts');

export async function prepareDiary(path: string) {
  if (!parts && diaryPath.test(path)) parts = await import(/* webpackChunkName: "diary" */ './diaryParts');
}

export function diaryFor(slug: unknown) {
  const date = typeof slug === 'string' && diaryPath.exec(slug)?.[1];
  if (!date) return;
  if (!parts) throw new Error('日记组件未加载');
  return {date, ...parts};
}

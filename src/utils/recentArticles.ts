const key = 'feei:recent-articles';

export function recentArticles(): string[] {
  try {
    const paths: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(paths) ? paths.filter(path => typeof path === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

const timesKey = 'feei:recent-articles:times';

export function lastVisit(path: string): number | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(timesKey) ?? '{}')[path];
    return typeof value === 'number' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function rememberArticle(permalink: string) {
  const path = permalink.replace(/\/$/, '');
  try {
    const paths = [path, ...recentArticles().filter(value => value !== path)].slice(0, 5);
    localStorage.setItem(key, JSON.stringify(paths));
    localStorage.setItem(timesKey, JSON.stringify(Object.fromEntries(paths.map(p => [
      p, p === path ? Math.floor(Date.now() / 1000) : lastVisit(p),
    ]))));
  } catch {
    // Storage may be disabled.
  }
}

export function clearRecentArticles() {
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(timesKey);
  } catch {
    // Keep navigation usable without storage.
  }
}

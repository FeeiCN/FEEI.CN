const key = 'feei:recent-articles';

export function recentArticles(): string[] {
  try {
    const paths: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(paths) ? paths.filter(path => typeof path === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function rememberArticle(permalink: string) {
  const path = permalink.replace(/\/$/, '');
  try {
    const paths = [path, ...recentArticles().filter(value => value !== path)];
    localStorage.setItem(key, JSON.stringify(paths.slice(0, 5)));
  } catch {
    // Storage may be disabled.
  }
}

export function clearRecentArticles() {
  try {
    localStorage.removeItem(key);
  } catch {
    // Keep navigation usable without storage.
  }
}

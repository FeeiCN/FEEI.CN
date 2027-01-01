type Router = {preload: (path: string) => Promise<unknown> | false; prefetch: (path: string) => Promise<unknown> | false};

const pending = new Set<string>();

function load(link: HTMLAnchorElement, idle = false) {
  const network = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
  if (!navigator.onLine || document.hidden || network?.saveData || /2g|3g/.test(network?.effectiveType ?? '')) return;
  if (link.origin !== location.origin || link.pathname === location.pathname || pending.has(link.pathname) ||
      !/^https?:$/.test(link.protocol) || /\.[a-z\d]{2,8}$/i.test(link.pathname) || link.closest('[data-no-prefetch]') ||
      link.hasAttribute('download') || (link.target && link.target !== '_self') || !link.isConnected) return;
  const router = (window as Window & {docusaurus?: Router}).docusaurus;
  if (!router) return;
  const task = idle ? router.prefetch(link.pathname) : router.preload(link.pathname);
  if (task) {
    const path = link.pathname;
    pending.add(path);
    void task.catch(() => {}).finally(() => pending.delete(path));
  }
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'production') {
  let timer: number | undefined;
  const anchor = (event: Event) => event.target instanceof Element ? event.target.closest('a[href]') : null;
  document.addEventListener('pointerover', event => {
    const link = anchor(event);
    if (!(link instanceof HTMLAnchorElement) || event.pointerType !== 'mouse' ||
        (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => load(link), 80);
  });
  document.addEventListener('pointerout', event => {
    const link = anchor(event);
    if (link && (!(event.relatedTarget instanceof Node) || !link.contains(event.relatedTarget))) clearTimeout(timer);
  });
  for (const name of ['touchstart', 'focusin', 'pointerdown']) {
    document.addEventListener(name, event => {
      if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent && (!event.isPrimary || event.button !== 0)) return;
      if ('touches' in event && (event as TouchEvent).touches.length !== 1) return;
      const link = anchor(event);
      if (link instanceof HTMLAnchorElement) {
        clearTimeout(timer);
        load(link);
      }
    }, {passive: true});
  }
}

export function onRouteDidUpdate() {
  if (process.env.NODE_ENV !== 'production' || !window.requestIdleCallback) return;
  const path = location.pathname;
  window.requestIdleCallback(() => {
    if (path !== location.pathname) return;
    const next = document.querySelector<HTMLAnchorElement>('nav a[rel="next"]');
    if (next) load(next, true);
  });
}

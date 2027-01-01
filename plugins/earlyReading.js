(function () {
  const trigger = document.querySelector('[data-feei-search]');
  const menu = document.querySelector('.navbar__toggle');
  const toc = document.querySelector('[data-early-toc]');
  let drawer;
  function addLink(nav, name, href) {
    const link = document.createElement('a');
    link.textContent = name;
    link.href = href;
    nav.appendChild(link);
  }
  function openLinks(chapters) {
    const panel = document.createElement('dialog');
    panel.setAttribute('data-early-links', chapters ? 'toc' : 'menu');
    const title = chapters ? '本页目录' : '导航';
    panel.setAttribute('aria-label', title);
    const heading = document.createElement('strong');
    heading.textContent = chapters ? title : 'FEEI';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', '关闭' + title);
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', chapters ? '本页章节' : '站点导航');
    if (chapters) {
      const links = document.querySelectorAll('[data-doc-toc-scroll] .table-of-contents__link[href^="#"]');
      links.forEach(link => addLink(nav, link.textContent, link.hash));
      if (!links.length) {
        document.querySelectorAll('.theme-doc-markdown :is(h2,h3)[id]').forEach(el => {
          addLink(nav, el.textContent.replace(/\u200b/g, ''), '#' + encodeURIComponent(el.id));
        });
      }
    } else {
      const active = document.querySelector('.theme-doc-sidebar-menu [aria-current="page"]');
      const category = active && active.closest('li');
      const list = category?.querySelector('ul') || category?.parentElement || document.querySelector('.theme-doc-sidebar-menu');
      list?.querySelectorAll(':scope > li > a[href], :scope > li > div > a[href]').forEach(link => {
        if (link.origin !== location.origin || link.hash || link === active) return;
        addLink(nav, (link.querySelector('[data-sidebar-name]') || link).textContent, link.href);
      });
      if (!nav.childElementCount) {
        addLink(nav, '高等级安全体系', '/security-engineering/');
        addLink(nav, '人生系统', '/life-os/');
        addLink(nav, '精选阅读', '/#featured');
        addLink(nav, '年度总结', '/#annual');
        addLink(nav, '关于吴飞飞', '/about/');
      }
      drawer = panel;
    }
    panel.append(heading, close, nav);
    document.body.appendChild(panel);
    panel.addEventListener('click', event => {
      if (event.target === panel || event.target === close || event.target.closest('a')) panel.close();
    });
    panel.addEventListener('close', () => {
      panel.remove();
      if (drawer === panel) drawer = null;
    });
    panel.showModal();
  }
  if (menu) {
    const openMenu = () => openLinks(false);
    menu.addEventListener('click', openMenu);
    window.feeiTakeMenu = () => {
      menu.removeEventListener('click', openMenu);
      delete window.feeiTakeMenu;
      if (!drawer?.open) return false;
      drawer.close();
      return true;
    };
  }
  if (toc) toc.addEventListener('click', () => openLinks(true));
  if (!trigger) return;
  const dialog = document.getElementById('quick-search');
  const input = document.getElementById('quick-search-input');
  const show = () => {
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
  };
  const shortcut = event => {
    if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
    event.preventDefault();
    show();
  };
  const dismiss = event => {
    if (event.target === dialog || event.target.closest('[data-search-close]')) dialog.close();
  };
  const reset = () => {
    if (dialog.open) return;
    input.value = '';
    trigger.focus({preventScroll: true});
  };
  trigger.addEventListener('click', show);
  dialog.addEventListener('click', dismiss);
  dialog.addEventListener('close', reset);
  document.addEventListener('keydown', shortcut);
  window.feeiTakeSearch = () => {
    trigger.removeEventListener('click', show);
    dialog.removeEventListener('click', dismiss);
    dialog.removeEventListener('close', reset);
    document.removeEventListener('keydown', shortcut);
    delete window.feeiTakeSearch;
  };
})();

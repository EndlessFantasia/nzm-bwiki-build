/* NZM Wiki 1:1 preview-host custom UI shell (strict ES5 for MediaWiki 1.37 ResourceLoader).
 * Only mounts on pages containing #mw-content-text .nzm-widget[data-nzm-root].
 * Preserves BWIKI login, edit, history, special pages, legal filing footer, and 1-click native chrome toggle.
 */
(function () {
  'use strict';

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function svgIcon(name) {
    var icons = {
      search: [
        ['circle', { cx: '11', cy: '11', r: '8' }],
        ['path', { d: 'm21 21-4.35-4.35' }]
      ],
      command: [
        ['path', { d: 'M9 7V6a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v12a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2z' }]
      ],
      github: [
        ['path', { d: 'M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.9a3.3 3.3 0 0 0-.9-2.6c3-.3 6.1-1.4 6.1-6.5A5 5 0 0 0 19 4.5a4.7 4.7 0 0 0-.1-3.5s-1.1-.3-3.6 1.3a13.4 13.4 0 0 0-6.5 0C6.3.7 5.2 1 5.2 1A4.7 4.7 0 0 0 5 4.5a5 5 0 0 0-1.2 3.5c0 5.1 3.1 6.2 6.1 6.5a3.3 3.3 0 0 0-.9 2.6V21' }]
      ],
      menu: [
        ['path', { d: 'M4 6h16M4 12h16M4 18h16' }]
      ],
      back: [
        ['path', { d: 'm12 19-7-7 7-7M5 12h14' }]
      ]
    };
    var ns = 'http://www.w3.org/2000/svg';
    var el = document.createElementNS(ns, 'svg');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('viewBox', '0 0 24 24');
    var shapes = icons[name] || [];
    for (var i = 0; i < shapes.length; i++) {
      var child = document.createElementNS(ns, shapes[i][0]);
      var attrs = shapes[i][1];
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          child.setAttribute(k, attrs[k]);
        }
      }
      el.appendChild(child);
    }
    return el;
  }

  function currentWikiTitle() {
    if (window.mw && window.mw.config && window.mw.config.get) {
      var pn = window.mw.config.get('wgPageName');
      if (pn) return String(pn).replace(/_/g, ' ');
    }
    try {
      var u = new URL(location.href);
      var q = u.searchParams.get('title');
      if (q) return q.replace(/_/g, ' ');
      if (u.pathname === '/nzwl' || u.pathname === '/nzwl/') return '首页';
      if (u.pathname.indexOf('/nzwl/') === 0) {
        return decodeURIComponent(u.pathname.slice(6)).replace(/_/g, ' ').replace(/\/$/, '');
      }
    } catch (e) {}
    return '首页';
  }

  function buildBrand(isPreview, isSandbox) {
    var a = make('a', 'nzm-bwiki-brand');
    a.href = isSandbox ? '/nzwl/NZM-Sandbox/%E9%A6%96%E9%A1%B5' : '/nzwl/%E9%A6%96%E9%A1%B5';
    var img = make('img');
    img.alt = '';
    img.src = isPreview ? '/logo.png' : 'https://nzm-wiki.com/webp/logo.webp';
    if (!isPreview) {
      img.addEventListener('error', function () {
        if (img.getAttribute('data-nzm-fb')) return;
        img.setAttribute('data-nzm-fb', '1');
        img.src = 'https://endlessfantasia.github.io/nzm-wiki/webp/logo.webp';
      }, { once: true });
    }
    a.appendChild(img);
    a.appendChild(make('span', '', '逆战未来 维基'));
    return a;
  }

  function install() {
    if (document.querySelector('[data-nzm-preview-host]')) return;
    var widget = document.querySelector('#mw-content-text .nzm-widget[data-nzm-root]') || document.querySelector('.nzm-widget[data-nzm-root]');
    var content = document.querySelector('#content.container.mw-body') || document.querySelector('#content');
    if (!widget || !content) return;
    if (document.querySelector('[data-nzm-bwiki-shell]')) {
      if (window.__NZM_BWIKI_SHELL__ && typeof window.__NZM_BWIKI_SHELL__.syncRoute === 'function') return;
      // Upgrade stale shell mounted by a CDN-cached older MediaWiki:Common.js revision.
      var stale = document.querySelectorAll('[data-nzm-bwiki-shell]');
      for (var st = 0; st < stale.length; st++) {
        if (stale[st].parentNode) stale[st].parentNode.removeChild(stale[st]);
      }
    }

    var routePath = widget.getAttribute('data-nzm-route') || '/';
    var isSandbox = widget.getAttribute('data-nzm-sandbox') === '1';
    var isPreview = !!(window.__NZM_BWIKI__ && window.__NZM_BWIKI__.preview);
    var prefix = isSandbox ? '/nzwl/NZM-Sandbox/' : '/nzwl/';

    var NAV = {
      featured: [
        { id: 's4-5', path: '/s4-5', title: 'S4-5', label: 'S4.5 更新内容' }
      ],
      sections: [
        {
          id: 'codex',
          label: '图鉴',
          items: [
            { id: 'weapons', path: '/weapons', title: 'Weapons', label: '武器图鉴' },
            { id: 'perks', path: '/perks', title: 'Perks', label: '插件图鉴' },
            { id: 'enemies', path: '/bosses', title: 'Bosses', label: '敌人图鉴' }
          ]
        },
        {
          id: 'modes',
          label: '玩法',
          items: [
            { id: 'tower-defense', path: '/tower-defense', title: 'Tower-defense', label: '塔防图鉴' },
            { id: 'overlimit', path: '/overlimit', title: 'Overlimit', label: '超限图鉴' },
            { id: 'origin', path: '/origin', title: 'Origin', label: '原点图鉴' },
            { id: 'lighthouse', path: '/lighthouse', title: 'Lighthouse', label: '灯塔保卫战' },
            { id: 'survival', path: '/survival', title: 'Survival', label: '生存战图鉴' }
          ]
        },
        {
          id: 'guides',
          label: '攻略资料',
          items: [
            { id: 'multiplier', path: '/multiplier', title: 'Multiplier', label: '游戏乘区' },
            { id: 'season-talents', path: '/season-talents', title: 'Season-talents', label: '赛季天赋' },
            { id: 'builds', path: '/builds', title: 'Builds', label: '搭配攻略' },
            { id: 'posts', path: '/posts', title: 'Posts', label: '攻略文章' }
          ]
        }
      ],
      footer: [
        { id: 'credits', path: '/credits', title: 'Credits', label: '致谢' }
      ]
    };

    var allItems = [].concat(NAV.featured);
    for (var s = 0; s < NAV.sections.length; s++) {
      allItems = allItems.concat(NAV.sections[s].items);
    }
    allItems = allItems.concat(NAV.footer);

    function resolveNavState(pathValue, explicitTitle) {
      var matched = null;
      var bestLen = -1;
      var normRoute = pathValue || '/';
      if (normRoute.indexOf('/enemies/td') === 0 || normRoute.indexOf('/weapons/td') === 0 || normRoute.indexOf('/traps') === 0) normRoute = '/tower-defense' + normRoute;
      else if (normRoute.indexOf('/enemies') === 0) normRoute = '/bosses' + normRoute.slice(8);
      else if (normRoute.indexOf('/guides/season-talents') === 0) normRoute = '/season-talents' + normRoute.slice(22);
      else if (normRoute.indexOf('/cards') === 0) normRoute = '/overlimit' + normRoute.slice(6);
      for (var i = 0; i < allItems.length; i++) {
        var it = allItems[i];
        if (normRoute === it.path || normRoute.indexOf(it.path + '/') === 0) {
          if (it.path.length > bestLen) {
            matched = it;
            bestLen = it.path.length;
          }
        }
      }
      var activeId = matched ? matched.id : null;
      var sectionLabel = null;
      for (var si = 0; si < NAV.sections.length; si++) {
        var secItems = NAV.sections[si].items;
        for (var sj = 0; sj < secItems.length; sj++) {
          if (secItems[sj].id === activeId) sectionLabel = NAV.sections[si].label;
        }
      }
      var contextLabel = matched ? matched.label : (pathValue === '/' ? '首页' : (explicitTitle || currentWikiTitle()));
      var isDetailPage = !!(matched && normRoute !== matched.path);
      return {
        matched: matched,
        activeId: activeId,
        sectionLabel: sectionLabel,
        contextLabel: contextLabel,
        isDetailPage: isDetailPage
      };
    }

    var navLinks = {};
    var initialNav = resolveNavState(routePath, null);

    function navLink(item) {
      var a = make('a', 'nzm-bwiki-nav-item');
      a.href = prefix + encodeURIComponent(item.title);
      a.setAttribute('data-nzm-nav-id', item.id);
      if (initialNav.activeId === item.id) a.setAttribute('aria-current', 'page');
      a.appendChild(make('span', '', item.label));
      navLinks[item.id] = a;
      return a;
    }

    /* 1. Build fixed left sidebar */
    var sidebar = make('aside', 'nzm-bwiki-sidebar');
    sidebar.id = 'nzm-bwiki-sidebar';
    sidebar.setAttribute('data-nzm-bwiki-shell', 'sidebar');

    var brandRow = make('div', 'nzm-bwiki-brand-row');
    brandRow.appendChild(buildBrand(isPreview, isSandbox));
    sidebar.appendChild(brandRow);

    var nav = make('nav');
    nav.setAttribute('aria-label', '站点栏目');

    var navScroll = make('div', 'nzm-bwiki-nav-scroll');
    var featuredWrap = make('div', 'nzm-bwiki-nav-featured');
    for (var fi = 0; fi < NAV.featured.length; fi++) {
      featuredWrap.appendChild(navLink(NAV.featured[fi]));
    }
    navScroll.appendChild(featuredWrap);

    for (var g = 0; g < NAV.sections.length; g++) {
      var grp = NAV.sections[g];
      var sec = make('section', 'nzm-bwiki-nav-section');
      sec.setAttribute('data-id', grp.id);
      sec.appendChild(make('h2', 'nzm-bwiki-nav-label', grp.label));
      for (var gi = 0; gi < grp.items.length; gi++) {
        sec.appendChild(navLink(grp.items[gi]));
      }
      navScroll.appendChild(sec);
    }
    nav.appendChild(navScroll);

    /* Sidebar footer: 致谢 + BWIKI platform popover */
    var sideFooter = make('div', 'nzm-bwiki-footer');
    var footerRow = make('div', 'nzm-bwiki-footer-row');
    for (var fti = 0; fti < NAV.footer.length; fti++) {
      footerRow.appendChild(navLink(NAV.footer[fti]));
    }

    var details = make('details', 'nzm-bwiki-platform');
    var summary = make('summary', '', 'BWIKI');
    summary.title = 'BWIKI 平台功能与管理';
    details.appendChild(summary);

    var platPanel = make('div', 'nzm-bwiki-platform-panel');
    var pageTitle = currentWikiTitle();
    var encTitle = encodeURIComponent(pageTitle);

    function platLink(label, href) {
      var a = make('a', '', label);
      a.href = href;
      return a;
    }

    var nativeLogin = document.querySelector('.bili-game-header-user-noLogin, .bili-game-header-nav-user a[href*="login"]');
    var wgUser = (window.mw && window.mw.config && window.mw.config.get) ? window.mw.config.get('wgUserName') : null;
    if (wgUser) {
      platPanel.appendChild(platLink('已登录：' + wgUser, '/nzwl/Special:%E5%8F%82%E6%95%B0%E8%AE%BE%E7%BD%AE'));
    } else if (nativeLogin && nativeLogin.href) {
      platPanel.appendChild(platLink('登录 B 站账号', nativeLogin.href));
    } else {
      platPanel.appendChild(platLink('登录 B 站账号', 'https://passport.bilibili.com/login?gourl=' + encodeURIComponent(location.href)));
    }
    platPanel.appendChild(make('div', 'nzm-bwiki-platform-sep'));
    var editPageLink = platLink('编辑此页', '/nzwl/index.php?title=' + encTitle + '&action=edit');
    var historyPageLink = platLink('页面历史', '/nzwl/index.php?title=' + encTitle + '&action=history');
    platPanel.appendChild(editPageLink);
    platPanel.appendChild(historyPageLink);
    platPanel.appendChild(platLink('最近更改', '/nzwl/Special:%E6%9C%80%E8%BF%91%E6%9B%B4%E6%94%B9'));
    platPanel.appendChild(platLink('特殊页面', '/nzwl/Special:%E7%89%B9%E6%AE%8A%E9%A1%B5%E9%9D%A2'));
    platPanel.appendChild(make('div', 'nzm-bwiki-platform-sep'));

    var toggleChromeBtn = make('button', '', '显示原生 BWIKI 栏');
    toggleChromeBtn.type = 'button';
    toggleChromeBtn.addEventListener('click', function () {
      var shown = document.documentElement.hasAttribute('data-nzm-show-native-chrome');
      if (shown) {
        document.documentElement.removeAttribute('data-nzm-show-native-chrome');
        toggleChromeBtn.textContent = '显示原生 BWIKI 栏';
      } else {
        document.documentElement.setAttribute('data-nzm-show-native-chrome', '1');
        toggleChromeBtn.textContent = '隐藏原生 BWIKI 栏';
      }
    });
    platPanel.appendChild(toggleChromeBtn);

    details.appendChild(platPanel);
    footerRow.appendChild(details);
    sideFooter.appendChild(footerRow);
    nav.appendChild(sideFooter);
    sidebar.appendChild(nav);

    /* 2. Build sticky top header */
    var header = make('header', 'nzm-bwiki-header');
    header.setAttribute('data-nzm-bwiki-shell', 'header');
    var headerInner = make('div', 'nzm-bwiki-header-inner');

    var mobileBrand = make('div', 'nzm-bwiki-mobile-brand');
    headerInner.appendChild(mobileBrand);

    var ctx = make('div', 'nzm-bwiki-header-context');
    headerInner.appendChild(ctx);

    function renderHeaderState(state) {
      clearChildren(mobileBrand);
      if (state.isDetailPage && state.matched) {
        var backLink = make('a', 'nzm-bwiki-tool');
        backLink.href = prefix + encodeURIComponent(state.matched.title);
        backLink.setAttribute('aria-label', '返回' + state.matched.label);
        backLink.appendChild(svgIcon('back'));
        mobileBrand.appendChild(backLink);
      } else {
        mobileBrand.appendChild(buildBrand(isPreview, isSandbox));
      }
      clearChildren(ctx);
      if (state.sectionLabel) {
        ctx.appendChild(make('span', '', state.sectionLabel));
        var sep = make('span', '', '/');
        sep.setAttribute('aria-hidden', 'true');
        ctx.appendChild(sep);
      }
      ctx.appendChild(make('strong', '', state.contextLabel));
    }
    renderHeaderState(initialNav);

    var tools = make('div', 'nzm-bwiki-header-tools');
    function makeToolBtn(kind, label, tip) {
      var b = make('button', 'nzm-bwiki-tool');
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.title = tip;
      b.appendChild(svgIcon(kind));
      return b;
    }

    var searchBtn = makeToolBtn('search', '搜索资料', '搜索资料 Ctrl+P');
    searchBtn.setAttribute('data-nzm-search-open', '1');
    searchBtn.appendChild(make('span', '', '搜索'));
    searchBtn.appendChild(make('kbd', '', 'Ctrl+P'));

    var cmdBtn = makeToolBtn('command', '命令面板', '命令面板 Ctrl+Shift+P');
    cmdBtn.setAttribute('data-nzm-command-open', '1');

    var ghLink = make('a', 'nzm-bwiki-tool');
    ghLink.href = 'https://github.com/EndlessFantasia/nzm-wiki';
    ghLink.setAttribute('aria-label', 'GitHub');
    ghLink.title = 'GitHub';
    ghLink.target = '_blank';
    ghLink.rel = 'noopener noreferrer';
    ghLink.appendChild(svgIcon('github'));

    var menuToggle = make('button', 'nzm-bwiki-nav-toggle');
    menuToggle.type = 'button';
    menuToggle.setAttribute('aria-label', '栏目导航');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-controls', 'nzm-bwiki-sidebar');
    menuToggle.appendChild(svgIcon('menu'));
    menuToggle.addEventListener('click', function () {
      var open = menuToggle.getAttribute('aria-expanded') !== 'true';
      menuToggle.setAttribute('aria-expanded', String(open));
      sidebar.setAttribute('data-open', String(open));
    });

    tools.appendChild(searchBtn);
    tools.appendChild(cmdBtn);
    tools.appendChild(ghLink);
    tools.appendChild(menuToggle);
    headerInner.appendChild(tools);
    header.appendChild(headerInner);

    /* 3. Build search fallback panel */
    var searchPanel = make('div', 'nzm-bwiki-search');
    searchPanel.setAttribute('data-nzm-bwiki-shell', 'search');
    searchPanel.hidden = true;
    searchPanel.setAttribute('role', 'search');

    var searchInput = make('input');
    searchInput.type = 'search';
    searchInput.setAttribute('aria-label', '搜索图鉴与词条');
    searchInput.placeholder = '搜索图鉴、武器、插件与词条…';
    searchInput.autocomplete = 'off';

    var resultsList = make('ul', 'nzm-bwiki-results');
    resultsList.setAttribute('aria-label', '搜索结果');
    resultsList.setAttribute('aria-live', 'polite');
    searchPanel.appendChild(searchInput);
    searchPanel.appendChild(resultsList);

    var opener = null;
    function validHref(cfg, r) {
      try {
        var href = (cfg && cfg.hrefForRoute) ? cfg.hrefForRoute(r) : (prefix + encodeURIComponent(r.title));
        var u = new URL(href, location.href);
        return (u.origin === location.origin && u.pathname.indexOf('/nzwl/') === 0) ? u.href : null;
      } catch (e) { return null; }
    }

    function renderResults() {
      clearChildren(resultsList);
      var q = searchInput.value.trim().toLowerCase();
      if (!q) return;
      var cfg = window.__NZM_BWIKI__;
      var routes = cfg && cfg.manifest && cfg.manifest.routes;
      if (!Array.isArray(routes)) {
        resultsList.appendChild(make('li', '', '索引正在加载'));
        return;
      }
      var hits = routes.filter(function (r) {
        return r && typeof r.title === 'string' && typeof r.path === 'string' &&
          (r.title + ' ' + r.path).toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) {
        var aS = a.title.toLowerCase().indexOf(q) === 0 ? 0 : 1;
        var bS = b.title.toLowerCase().indexOf(q) === 0 ? 0 : 1;
        return (aS - bS) || (a.title.length - b.title.length);
      }).slice(0, 12);

      for (var k = 0; k < hits.length; k++) {
        var href = validHref(cfg, hits[k]);
        if (!href) continue;
        var li = make('li');
        var a = make('a', '', hits[k].title);
        a.href = href;
        li.appendChild(a);
        resultsList.appendChild(li);
      }
      if (!resultsList.children.length) {
        resultsList.appendChild(make('li', '', '没有匹配的条目'));
      }
    }

    function openFallback() {
      opener = document.activeElement;
      searchPanel.hidden = false;
      searchInput.focus();
      renderResults();
    }

    function closeFallback() {
      if (searchPanel.hidden) return;
      searchPanel.hidden = true;
      searchInput.value = '';
      clearChildren(resultsList);
      if (opener && opener.parentNode) opener.focus();
    }

    function visibleSourceDialog() {
      var list = Array.prototype.slice.call(widget.querySelectorAll('.palette, dialog[open], [role="dialog"][aria-modal="true"]'));
      for (var d = 0; d < list.length; d++) {
        var el = list[d];
        if (el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden="true"]')) return true;
      }
      return false;
    }

    function deferFallback(wasOpen) {
      setTimeout(function () {
        if (!wasOpen && !visibleSourceDialog()) openFallback();
      }, 160);
    }

    function shortcut(shift) {
      var wasOpen = visibleSourceDialog();
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'p',
        ctrlKey: true,
        shiftKey: !!shift,
        bubbles: true,
        cancelable: true
      }));
      deferFallback(wasOpen);
    }

    searchBtn.addEventListener('click', function () { shortcut(false); });
    cmdBtn.addEventListener('click', function () { shortcut(true); });
    searchInput.addEventListener('input', renderResults);
    searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var first = resultsList.querySelector('a');
        if (first) { e.preventDefault(); first.click(); }
      }
    });
    document.addEventListener('keydown', function (e) {
      if (!document.querySelector('#mw-content-text .nzm-widget[data-nzm-root]')) return;
      if (e.key === 'Escape' && !searchPanel.hidden) {
        e.preventDefault();
        closeFallback();
        return;
      }
      if (e.isTrusted && (e.ctrlKey || e.metaKey) && e.key && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        deferFallback(visibleSourceDialog());
      }
    }, true);

    /* 4. Legal Bilibili filing footer on homepage (toggled dynamically on SPA nav) */
    var filingEl = null;
    if (!isPreview && !document.querySelector('[data-bwiki-preview-filing]')) {
      filingEl = make('footer', 'nzm-bwiki-filing');
      filingEl.setAttribute('data-nzm-bwiki-shell', 'filing');
      filingEl.setAttribute('data-nzm-home-filing', '1');
      filingEl.hidden = (routePath !== '/');

      var row1 = make('div', 'nzm-bwiki-filing-row');
      var logoA = make('a', 'nzm-bwiki-filing-logo');
      logoA.href = 'https://www.bilibili.com';
      logoA.target = '_blank';
      logoA.rel = 'noopener noreferrer';
      logoA.title = 'bilibili';
      var bImg = make('img');
      bImg.src = 'https://static.biligame.net/common/images/bilibili-logo-game.png';
      bImg.alt = 'BILIBILI';
      logoA.appendChild(bImg);
      row1.appendChild(logoA);
      row1.appendChild(make('span', '', '芜湖享游网络技术有限公司 © 2009-2026 BILIBILI ALL RIGHTS RESERVED.'));

      var row2 = make('div', 'nzm-bwiki-filing-row');
      row2.appendChild(make('span', '', '皖网文[2023]1840-026号 · 皖B2-20180007-2'));
      var icpA = make('a', '', '皖ICP证：皖B2-20180007');
      icpA.href = 'https://beian.miit.gov.cn/';
      icpA.target = '_blank';
      icpA.rel = 'noopener noreferrer';
      var polA = make('a', '', '沪公网安备 31011002002714号');
      polA.href = 'https://beian.mps.gov.cn/#/query/webSearch?code=31011002002714';
      polA.target = '_blank';
      polA.rel = 'noopener noreferrer';
      row2.appendChild(icpA);
      row2.appendChild(polA);

      filingEl.appendChild(row1);
      filingEl.appendChild(row2);
    }

    var progressBar = make('div', 'nzm-bwiki-progress');
    progressBar.setAttribute('data-nzm-bwiki-shell', 'progress');
    progressBar.setAttribute('aria-hidden', 'true');

    window.__NZM_BWIKI_SHELL__ = {
      syncRoute: function (nextPath, nextTitle) {
        var state = resolveNavState(nextPath, nextTitle);
        for (var id in navLinks) {
          if (Object.prototype.hasOwnProperty.call(navLinks, id)) {
            if (state.activeId === id) navLinks[id].setAttribute('aria-current', 'page');
            else navLinks[id].removeAttribute('aria-current');
          }
        }
        renderHeaderState(state);
        if (filingEl) filingEl.hidden = (nextPath !== '/');
        menuToggle.setAttribute('aria-expanded', 'false');
        sidebar.removeAttribute('data-open');
        closeFallback();
        var wikiT = nextTitle || (nextPath === '/' ? '首页' : currentWikiTitle());
        var encT = encodeURIComponent(wikiT);
        editPageLink.href = '/nzwl/index.php?title=' + encT + '&action=edit';
        historyPageLink.href = '/nzwl/index.php?title=' + encT + '&action=history';
        try {
          document.title = (nextPath === '/' ? '逆战未来WIKI_BWIKI_哔哩哔哩' : (wikiT + ' - 逆战未来WIKI_BWIKI_哔哩哔哩'));
        } catch (e) {}
      }
    };

    /* Mount cleanly onto document.body and activate app-shell mode */
    document.body.insertBefore(progressBar, document.body.firstChild);
    document.body.insertBefore(header, document.body.firstChild);
    document.body.insertBefore(sidebar, document.body.firstChild);
    document.body.appendChild(searchPanel);
    if (filingEl) document.body.appendChild(filingEl);
    document.documentElement.setAttribute('data-nzm-app-shell', '1');
  }

  window.__NZM_BWIKI_INSTALL_SHELL__ = install;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
  if (window.mw && window.mw.hook) {
    window.mw.hook('wikipage.content').add(install);
  }
})();

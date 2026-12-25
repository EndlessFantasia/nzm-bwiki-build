/* Browser-only classic bootstrap for the approved nzwl Widget mount.
 * Includes immutable Cache API caching, 2-min sessionStorage pointer caching,
 * single-fetch CSS/ESM loading, and controlled backoff retries for EdgeOne HTTP 514/503.
 */
(function () {
  'use strict';
  const WIKI = 'https://wiki.biligame.com';
  const PATH = '/nzwl/index.php';
  const MAIN = 'https://nzm-wiki.com';
  const MIRROR = 'https://endlessfantasia.github.io/nzm-wiki';
  const MIME = { json: 'application/json', txt: 'text/plain', js: 'text/javascript', css: 'text/css' };
  const CACHE_NAME = 'nzm-bwiki-immutable-v1';
  const POINTER_KEY = 'nzm_bwiki_active_release_v1';
  const POINTER_TTL_MS = 120000;
  const RETRY_STATUS = new Set([429, 500, 502, 503, 504, 514]);
  const marker = '[data-nzm-root][data-nzm-route]';
  if (typeof window === 'undefined' || location.origin !== WIKI || !location.pathname.startsWith('/nzwl/')) return;
  if (window.__NZM_BWIKI_BOOTSTRAP__) return;
  window.__NZM_BWIKI_BOOTSTRAP__ = true;

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  function rawTitle(title, kind, cacheVersion) {
    const query = new URLSearchParams({ title, action: 'raw', ctype: MIME[kind] });
    if (cacheVersion) query.set('v', cacheVersion);
    return new URL(PATH + '?' + query, WIKI);
  }
  function isImmutableTitle(title) {
    return /^MediaWiki:NZM\/(?:release|resource)\//.test(title);
  }
  function permittedRaw(value, kind) {
    const url = new URL(value, WIKI);
    const q = url.searchParams;
    const title = q.get('title') || '';
    if (url.origin !== WIKI || url.pathname !== PATH || url.hash || url.username || url.password ||
        !/^MediaWiki:NZM\/[A-Za-z0-9._/-]+$/.test(title) || title.split('/').some(p => p === '..' || p === '.') ||
        !title.endsWith('.' + kind) || q.get('action') !== 'raw' || q.get('ctype') !== MIME[kind] ||
        [...q.keys()].some(k => !['title', 'action', 'ctype', 'oldid', 'v'].includes(k)) ||
        [...new Set(q.keys())].some(k => q.getAll(k).length !== 1) ||
        (q.has('v') && (title !== 'MediaWiki:NZM/ActiveRelease.json' || !/^\d{1,16}$/.test(q.get('v')))) ||
        (q.has('oldid') && !/^\d+$/.test(q.get('oldid')))) {
      throw new Error('Disallowed NZM release URL');
    }
    return url;
  }
  async function openCache() {
    try { return typeof caches !== 'undefined' ? await caches.open(CACHE_NAME) : null; } catch { return null; }
  }
  async function checkedFetch(url, kind, init) {
    const requested = permittedRaw(url, kind);
    const title = requested.searchParams.get('title') || '';
    const immutable = isImmutableTitle(title);
    const cache = immutable ? await openCache() : null;
    if (cache) {
      try {
        const hit = await cache.match(requested.href);
        if (hit && hit.ok) return hit;
      } catch {}
    }
    const delays = [450, 1000, 1800];
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const response = await fetch(requested, { credentials: 'omit', redirect: 'error', ...init });
        const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const valid = kind === 'js' ? ['text/javascript', 'application/javascript'].includes(type) : kind === 'txt' ? ['text/plain', 'text/x-wiki'].includes(type) : type === MIME[kind];
        if (response.ok && valid) {
          if (cache) { try { await cache.put(requested.href, response.clone()); } catch {} }
          return response;
        }
        lastError = new Error(`NZM ${kind} response ${response.status} (${type || 'no MIME'})`);
        if (!RETRY_STATUS.has(response.status) || attempt === delays.length) throw lastError;
      } catch (err) {
        lastError = err;
        if (attempt === delays.length) throw lastError;
      }
      await sleep(delays[attempt]);
    }
    throw lastError;
  }
  function dataUrl(value) {
    const url = new URL(value, WIKI);
    return permittedRaw(url, (url.searchParams.get('title') || '').endsWith('.txt') ? 'txt' : 'json').href;
  }
  function dataParts(value) {
    if (!Array.isArray(value) || !value.length || value.length > 64) throw new Error('Invalid NZM data parts');
    return value.map(dataUrl);
  }
  const envelope = value => value && typeof value === 'object' && Object.keys(value).length === 1 && typeof value.chunk === 'string';
  async function json(url, init, parts) {
    const get = async value => {
      const checked = dataUrl(value);
      const kind = (new URL(checked).searchParams.get('title') || '').endsWith('.txt') ? 'txt' : 'json';
      const response = await checkedFetch(checked, kind, init);
      return kind === 'txt' ? { chunk: await response.text() } : response.json();
    };
    if (parts) {
      const values = [];
      for (const part of dataParts(parts)) values.push(await get(part));
      if (values.length === 1 && !envelope(values[0])) return values[0];
      if (!values.every(envelope)) throw new Error('Invalid NZM payload parts');
      return JSON.parse(values.map(value => value.chunk).join(''));
    }
    const value = await get(url);
    return envelope(value) ? JSON.parse(value.chunk) : value;
  }
  function readCachedPointer() {
    try {
      const raw = sessionStorage.getItem(POINTER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.at === 'number' && Date.now() - parsed.at < POINTER_TTL_MS && parsed.pointer?.release && parsed.pointer?.manifest) {
        return parsed.pointer;
      }
    } catch {}
    return null;
  }
  function writeCachedPointer(pointer) {
    try { sessionStorage.setItem(POINTER_KEY, JSON.stringify({ at: Date.now(), pointer })); } catch {}
  }
  function validateRelease(manifest, expected) {
    if (manifest?.protocol !== 1 || !/^[a-f0-9]{40}$/i.test(manifest.commit || '') ||
        !/^[a-f0-9]{12}-[a-f0-9]{8,64}$/i.test(manifest.version || '') ||
        !manifest.version.startsWith(manifest.commit.slice(0, 12) + '-') ||
        (expected && expected !== manifest.version) || !Array.isArray(manifest.routes)) {
      throw new Error('Invalid NZM release identity');
    }
    manifest.runtime = permittedRaw(manifest.runtime, 'js').href;
    manifest.style = permittedRaw(manifest.style, 'css').href;
    const paths = new Set();
    for (const route of manifest.routes) {
      if (typeof route.path !== 'string' || !route.path.startsWith('/') || route.path.startsWith('//') ||
          /[\r\n{}|]/.test(route.path) || paths.has(route.path) ||
          typeof route.title !== 'string' || !route.title || /[\r\n{}|?#]/.test(route.title)) {
        throw new Error('Invalid NZM route');
      }
      route.data = dataUrl(route.data);
      if (route.dataParts != null) {
        route.dataParts = dataParts(route.dataParts);
        if (route.dataParts[0] !== route.data) throw new Error('NZM route first part mismatch');
      }
      if (route.dataKey != null && (typeof route.dataKey !== 'string' || !route.dataKey || route.dataKey === '__proto__')) {
        throw new Error('Invalid NZM data key');
      }
      paths.add(route.path);
    }
    return manifest;
  }
  async function loadRelease(root) {
    let expected = root.dataset.nzmVersion || '';
    let manifestUrl = root.dataset.nzmManifest?.replace(/&amp;/g, '&');
    let manifestParts = root.dataset.nzmManifestParts ? JSON.parse(root.dataset.nzmManifestParts) : undefined;
    if (!manifestUrl) {
      let pointer = readCachedPointer();
      if (!pointer) {
        pointer = await json(rawTitle('MediaWiki:NZM/ActiveRelease.json', 'json', String(Math.floor(Date.now() / 30000))), { cache: 'no-cache' });
        if (typeof pointer?.release !== 'string' || typeof pointer?.manifest !== 'string') throw new Error('Invalid active release');
        writeCachedPointer(pointer);
      }
      if (expected && expected !== pointer.release) throw new Error('Active release mismatch');
      expected = pointer.release;
      manifestUrl = pointer.manifest;
      manifestParts = pointer.manifestParts;
    }
    if (manifestParts && dataParts(manifestParts)[0] !== dataUrl(manifestUrl)) throw new Error('NZM manifest first part mismatch');
    return validateRelease(await json(manifestUrl, undefined, manifestParts), expected);
  }
  function nativeUrl(route, sandbox) {
    const title = sandbox ? 'NZM-Sandbox/' + route.title : route.title;
    return '/nzwl/' + title.split('/').map(encodeURIComponent).join('/');
  }
  function assetConfig(manifest) {
    const production = manifest.production || {};
    const assetBase = production.assetBase || production.publicAssetBase || MAIN;
    if (assetBase !== MAIN && assetBase !== MIRROR) throw new Error('Unapproved NZM public asset base');
    const assetMap = {}, assetParts = {};
    for (const [path, target] of Object.entries(production.assetMap || manifest.assetMap || {})) {
      if (!path.startsWith('/') || path.startsWith('//') || /[\r\n]/.test(path)) throw new Error('Invalid asset path');
      assetMap[path] = dataUrl(target);
    }
    for (const [path, urls] of Object.entries(production.assetParts || {})) {
      if (!path.startsWith('/') || path.startsWith('//') || /[\r\n]/.test(path)) throw new Error('Invalid asset parts path');
      assetParts[path] = dataParts(urls);
      if (assetMap[path] && assetMap[path] !== assetParts[path][0]) throw new Error('NZM asset first part mismatch');
      assetMap[path] = assetParts[path][0];
    }
    return { assetBase, assetMirrorBase: production.assetMirrorBase || MIRROR, assetMap, assetParts };
  }
  function mediaFallback(root) {
    root.addEventListener('error', event => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.nzmImageFallback) return;
      const failed = img.currentSrc || img.src;
      const prefix = MAIN + '/';
      if (!failed.startsWith(prefix)) return;
      img.dataset.nzmImageFallback = '1';
      img.removeAttribute('srcset');
      img.src = MIRROR + '/' + failed.slice(prefix.length);
    }, true);
  }
  async function loadStylesheet(url) {
    const checked = permittedRaw(url, 'css').href;
    const existing = document.querySelector('style[data-nzm-release-style]');
    if (existing && existing.dataset.nzmReleaseStyle === checked) return;
    const text = await (await checkedFetch(checked, 'css')).text();
    const style = document.createElement('style');
    style.dataset.nzmReleaseStyle = checked;
    style.textContent = text;
    document.head.append(style);
    if (existing) existing.remove();
  }
  async function importRuntime(url) {
    const checked = permittedRaw(url, 'js').href;
    const delays = [700, 1500];
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try { return await import(checked); } catch (err) {
        lastError = err;
        if (attempt === delays.length) throw lastError;
      }
      await sleep(delays[attempt]);
    }
    throw lastError;
  }
  function fail(roots, error) {
    console.error('[NZM BWIKI loader]', error);
    for (const el of roots) {
      el.dataset.nzmFailed = '1';
      const message = document.createElement('p');
      message.textContent = 'NZM Wiki 组件暂时无法加载，请稍后刷新重试。';
      el.append(message);
    }
  }
  async function boot() {
    const roots = [...document.querySelectorAll(marker)];
    if (!roots.length) return;
    try {
      const first = roots[0];
      if (roots.some(el => el.dataset.nzmManifest !== first.dataset.nzmManifest || el.dataset.nzmManifestParts !== first.dataset.nzmManifestParts || el.dataset.nzmVersion !== first.dataset.nzmVersion || el.dataset.nzmRoute !== first.dataset.nzmRoute)) throw new Error('Conflicting NZM mounts');
      const manifest = await loadRelease(first);
      if (!manifest.routes.some(r => r.path === first.dataset.nzmRoute)) throw new Error('NZM route missing in release');
      const assets = assetConfig(manifest);
      const sandbox = first.dataset.nzmSandbox === '1';
      window.__NZM_BWIKI__ = {
        preview: false,
        route: first.dataset.nzmRoute,
        manifest,
        ...assets,
        wikiBase: '/nzwl/',
        hrefForRoute: route => nativeUrl(route, sandbox),
        readJson: (url, parts) => json(url, undefined, parts),
      };
      roots.forEach(mediaFallback);
      const [, module] = await Promise.all([loadStylesheet(manifest.style), importRuntime(manifest.runtime)]);
      module.mountAll?.();
      roots.forEach(el => { el.dataset.nzmRelease = manifest.version; });
    } catch (error) { fail(roots, error); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else void boot();
})();

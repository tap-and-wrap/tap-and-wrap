/* Before first paint; static content remains available without JavaScript. */
(function () {
  document.documentElement.classList.add('tw-booting');
  warmPublicPage(document.currentScript);
  startPublicRead(document.currentScript);
  document.addEventListener('error', function (event) {
    var image = event.target;
    if (image instanceof HTMLImageElement && image.hasAttribute('data-seo-primary-image')
        && image.hasAttribute('srcset') && image.currentSrc !== image.src) image.removeAttribute('srcset');
  }, true);
  var timer = setTimeout(finish, 8000);
  function finish() {
    clearTimeout(timer);
    document.documentElement.classList.remove('tw-booting');
    var root = document.getElementById('root');
    // A missing entry chunk never reaches initializePrerender. Give private
    // SPA documents an honest recovery view instead of an empty white screen.
    if (root && !root.hasChildNodes() && !document.querySelector('.seo-boot-fallback main')) {
      var main = document.createElement('main'); main.className = 'page-shell';
      main.style.cssText = 'max-width:560px;margin:12vh auto;padding:24px;color:#62483F;font:16px/1.6 Arial,sans-serif';
      var heading = document.createElement('h1'); heading.textContent = 'Your page could not open';
      var message = document.createElement('p'); message.textContent = 'Please reload to try again.';
      var link = document.createElement('a'); link.href = window.location.href; link.textContent = 'Reload this page';
      main.append(heading, message, link); root.append(main);
    }
  }
  window.__twBootFinish = finish;
  window.addEventListener('pagehide', finish, { once: true });

  function warmPublicPage(script) {
    if (!script?.dataset.routeAssets) return;
    var pathname = location.pathname;
    var index = /^\/shop\/?$/.test(pathname) ? 0 : /^\/products\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(pathname) ? 1 : -1;
    var asset = JSON.parse(decodeURIComponent(script.dataset.routeAssets))[index];
    if (!/^assets\/[a-zA-Z0-9_-]+\.js$/.test(asset || '')) return;
    var hint = document.createElement('link');
    hint.rel = 'modulepreload';
    hint.crossOrigin = 'anonymous';
    hint.href = '/' + asset;
    document.head.append(hint);
  }

  function startPublicRead(script) {
    if (!script?.dataset.publicApi || location.search || history.state?.key && history.state.key !== 'default') return;
    var pathname = location.pathname;
    var home = pathname === '/';
    var bareShop = /^\/shop\/?$/.test(pathname) && script.dataset.bareShop;
    var product = /^\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname);
    if (!home && !bareShop && !product) return;

    var base;
    try { base = new URL(decodeURIComponent(script.dataset.publicApi), location.origin); }
    catch (_) { return; }
    if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash) return;
    var path = home ? '/site-content' : bareShop ? '/products?' + decodeURIComponent(bareShop) : '/products/' + product[1];
    var url = base.href.replace(/\/+$/, '') + '/public' + path;
    var controller = new AbortController();
    var expires = performance.now() + 8000;
    var deadline = setTimeout(function () { controller.abort(); }, 8000);
    var result = fetch(url, { credentials: 'omit', redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(function (response) { return response.ok && response.headers.get('content-type')?.includes('application/json') ? response.json() : null; })
      .then(function (body) {
        if (body?.ok !== true || !body.data || typeof body.data !== 'object') return;
        if (home && location.pathname === pathname && !location.search) discoverManagedHero(body.data.storefront);
        return body.data;
      }).catch(function () {}).finally(function () { clearTimeout(deadline); });
    var consumer;
    window.__twTakePublicRead = function (requestUrl, signal) {
      if (requestUrl !== url || location.pathname !== pathname || location.search || history.state?.key && history.state.key !== 'default' || performance.now() > expires || signal?.aborted) return;
      consumer = signal;
      // React can detach and reattach the same cold query in one turn.
      var cancel = function () { queueMicrotask(function () {
        if (consumer !== signal) return;
        delete window.__twTakePublicRead;
        controller.abort();
      }); };
      signal?.addEventListener('abort', cancel, { once: true });
      return result.finally(function () {
        signal?.removeEventListener('abort', cancel);
        if (consumer === signal && !signal?.aborted) delete window.__twTakePublicRead;
      });
    };
    window.addEventListener('pagehide', function () {
      delete window.__twTakePublicRead;
      controller.abort();
    }, { once: true });
  }

  function discoverManagedHero(storefront) {
    var source = matchMedia('(max-width: 700px)').matches && storefront?.mobileHeroUrl || storefront?.desktopHeroUrl || storefront?.mobileHeroUrl;
    if (!source) return;
    try {
      var target = new URL(source, location.origin);
      if (!/^https?:$/.test(target.protocol) || target.username || target.password) return;
      var hint = document.createElement('link');
      hint.rel = 'preload';
      hint.as = 'image';
      hint.href = target.href;
      hint.fetchPriority = 'high';
      document.head.append(hint);
    } catch (_) { /* React owns image validation and fallback. */ }
  }
}());

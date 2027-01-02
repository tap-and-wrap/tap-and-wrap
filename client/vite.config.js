import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import giftBoxLocalMedia from './scripts/gift-box-local-media.mjs';
import giftBoxRibbonBows from './scripts/gift-box-ribbon-bows.mjs';
import { catalogApiParams, productListParams, readShopRoute } from './src/utils/catalog.js';
import { animatedHeroScenes, compactHeroQuery } from './src/components/animatedHeroScenes.js';

// The browser can discover the preview art before React starts. This script is
// emitted only for the development server or a deliberately enabled local build.
function warmAnimatedPreview(compactQuery, product, modules, styles) {
  if (location.pathname !== '/' || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    || new URLSearchParams(location.search).get('previewHero') !== 'animated') return;

  const compact = matchMedia(compactQuery).matches;
  const image = document.createElement('link');
  image.rel = 'preload';
  image.as = 'image';
  image.fetchPriority = 'high';
  if (compact) image.href = product.mobileSrc;
  else {
    image.imageSizes = product.sizes;
    image.imageSrcset = product.srcSet;
  }
  document.head.append(image);

  const existingModules = new Set(Array.from(document.querySelectorAll('link[rel="modulepreload"]'), link => link.getAttribute('href')));
  for (const file of modules) {
    const href = '/' + file;
    if (existingModules.has(href)) continue;
    const module = document.createElement('link');
    module.rel = 'modulepreload';
    module.href = href;
    module.crossOrigin = 'anonymous';
    document.head.append(module);
  }
  for (const file of styles) {
    const style = document.createElement('link');
    style.rel = 'preload';
    style.as = 'style';
    style.href = '/' + file;
    style.crossOrigin = 'anonymous';
    document.head.append(style);
  }
}

function publicStartup() {
  let apiBase = '';
  let previewEnabled = false;
  const { params } = readShopRoute(new URLSearchParams());
  const bareShopQuery = encodeURIComponent(new URLSearchParams(productListParams(catalogApiParams(params))).toString());
  return {
    name: 'public-startup',
    configResolved(config) {
      apiBase = encodeURIComponent(config.env.VITE_API_BASE_URL || '');
      previewEnabled = !config.isProduction || config.env.VITE_ANIMATED_HERO_PREVIEW === 'true';
    },
    transformIndexHtml(html, { bundle }) {
      const chunks = Object.values(bundle || {});
      const routeAsset = page => chunks.find(chunk => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith(`/pages/${page}.jsx`))?.fileName;
      const assets = ['ShopPage', 'ProductPage'].map(page => routeAsset(page) || '');
      const startup = html.replace('src="/boot-appearance.js"', `src="/boot-appearance.js" data-public-api="${apiBase}" data-bare-shop="${bareShopQuery}" data-route-assets="${encodeURIComponent(JSON.stringify(assets))}"`);
      if (!previewEnabled) return startup;

      const hero = chunks.find(chunk => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/components/AnimatedHomeHero.jsx'));
      const args = [compactHeroQuery, animatedHeroScenes[0].product, hero ? [hero.fileName, ...hero.imports] : [], [...(hero?.viteMetadata?.importedCss || [])]];
      return startup.replace('<script src="/boot-appearance.js"', `<script>(${warmAnimatedPreview})(...${JSON.stringify(args)})</script>\n    <script src="/boot-appearance.js"`);
    },
  };
}

function protectedCatalogHeaders() {
  const middleware = (req, res, next) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { pathname = req.url.split('?')[0]; }
    if (/^\/(?:admin|cart|checkout|orders|my-orders|track-order|login|signup|forgot-password|reset-password|verify-email)(?:\/|$)/i.test(pathname) || /^\/products\/[^/]+\/customize\/?$/i.test(pathname)) {
      // Vite's HTML handler sets no-cache later. Keep protected documents private.
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (name, value) => setHeader(name, name.toLowerCase() === 'cache-control' ? 'private, no-store' : value);
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Cache-Control', 'private, no-store');
    }
    next();
  };
  return { name: 'protected-catalog-headers', configureServer(server) { server.middlewares.use(middleware); }, configurePreviewServer(server) { server.middlewares.use(middleware); } };
}

export default defineConfig({
  envDir: process.env.TAP_WRAP_ISOLATED_TEST === 'true' ? false : undefined,
  plugins: [react(), tailwindcss(), giftBoxLocalMedia(), giftBoxRibbonBows(), protectedCatalogHeaders(), publicStartup(), { name: 'isolated-no-network-hints', transformIndexHtml(html) {
    return process.env.TAP_WRAP_ISOLATED_TEST === 'true' ? html.replace(/<link\b[^>]*\brel="(?:preconnect|dns-prefetch)"[^>]*>/gi, '') : html;
  } }],
  // Playwright writes HTML trace resources while pages are still running.
  // Watching these artifacts triggers full reloads and aborts media/requests.
  server: { port: 5173, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/local-data/**', '**/.gift-box-assets/**'] }, watch: { ignored: ['**/test-results*/**', '**/.gift-box-assets/**'] } },
  build: { outDir: 'dist' },
});

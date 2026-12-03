import { fork, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const cwd = fileURLToPath(new URL('../', import.meta.url));
const keys = ['PATH','Path','SystemRoot','WINDIR','TEMP','TMP','COMSPEC','PATHEXT','USERPROFILE','LOCALAPPDATA','APPDATA','PLAYWRIGHT_CHANNEL'];
const safe = Object.fromEntries(keys.filter(k => process.env[k] !== undefined).map(k => [k, process.env[k]]));
const args = process.argv.slice(2), engraving = args.some(value => /engraving(?:-studio|-visual(?:-review)?)?-contracts/.test(value)), enabled = args.includes('--enabled-checkout') || engraving, giftShopping = args.includes('--gift-box-shopping');
if (args.length === 0) {
  // Each spec retains the real rate limits and receives its own fresh database,
  // API and browser fixture. Explicit selections keep the original lifecycle.
  const specs = (await readdir(new URL('../connected-e2e/', import.meta.url))).filter(name => name.endsWith('contracts.spec.js') || name === 'enabled-checkout.spec.js').sort();
  if (!specs.length) throw new Error('No connected contract specs were found.');
  let activeChild, interrupted, failed = 0;
  const handlers = new Map(['SIGINT', 'SIGTERM'].map(signal => [signal, () => { interrupted = signal; activeChild?.kill(signal); }]));
  for (const [signal, handler] of handlers) process.on(signal, handler);
  try {
    for (const spec of specs) {
      if (interrupted) break;
      const escaped = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const selector = `(^|[\\\\/])${escaped}$`;
      console.log(`Connected contract fixture: ${spec}`);
      // Each file must receive its declared disposable feature fixture. These
      // flags belong only to this scrubbed child, never the merchant environment.
      const mode = /^(gift-box-(shopping|handoff)|unified-cart|discount-checkout|release3-engraving|final-handover-engraving|payment-policy-engraving)-contracts\.spec\.js$/.test(spec)
        ? ['--gift-box-shopping']
        : /^(enabled-checkout\.spec\.js|(?:member-checkout-restart|checkout-restart|product-photos|v121-signature-extras)-contracts\.spec\.js)$/.test(spec)
          ? ['--enabled-checkout'] : [];
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), selector, ...mode], {
        cwd, env: { ...safe, NODE_OPTIONS: '' }, stdio: 'inherit', windowsHide: true,
      });
      activeChild = child;
      const result = await new Promise(resolve => {
        child.once('error', () => resolve({ code: null }));
        child.once('close', (code, signal) => resolve({ code, signal }));
      });
      activeChild = null;
      if (result.code !== 0 || result.signal) failed += 1;
    }
  } finally {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  }
  process.exitCode = interrupted ? interrupted === 'SIGINT' ? 130 : 143 : failed ? 1 : 0;
  if (!interrupted) console.log(`Connected contract file batches passed: ${specs.length - failed}/${specs.length}.`);
} else {
const children = []; let browser, shuttingDown;
async function port() { const socket = createServer(); socket.listen(0,'127.0.0.1'); await once(socket,'listening'); const value = socket.address().port; await new Promise(resolve => socket.close(resolve)); return value; }
const apiPort = await port(); let webPort = await port(); while (webPort === apiPort) webPort = await port();
const env = { ...safe, NODE_ENV:'test', NODE_OPTIONS:'', TAP_WRAP_ISOLATED_TEST:'true', MONGODB_URI:'', CATALOG_IMPORT_STAGING_URI:'', TAP_WRAP_CONTRACT_API_PORT:String(apiPort), TAP_WRAP_CONTRACT_WEB_PORT:String(webPort), TAP_WRAP_CONTRACT_ENGRAVING:String(engraving), TAP_WRAP_CONTRACT_HISTORICAL_PRODUCT_ENGRAVING:String(args.some(value=>value.includes('product-engraving-contracts'))), TAP_WRAP_CONTRACT_CHECKOUT:String(enabled || giftShopping), TAP_WRAP_CONTRACT_SIGNATURE_EXTRAS:String(args.some(value=>value.includes('v121-signature-extras-contracts'))), TAP_WRAP_CONTRACT_GIFT_SHOPPING:String(giftShopping), VITE_GIFT_BOX_BUILDER_ENABLED:String(giftShopping), VITE_API_BASE_URL:'http://127.0.0.1:' + apiPort + '/api/v1', VITE_META_ENABLED:'false', VITE_SEO_INDEXING_ENABLED:'false' };
async function start(file) {
  const child = fork(file, ['--isolated-contract-tests'], { cwd, env, stdio:['ignore','inherit','inherit','ipc'], windowsHide:true });
  children.push(child);
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => finish(new Error('Isolated fixture startup timed out')),120000);
    const message = value => { if (value.ready) finish(); }, exit = () => finish(new Error('Isolated fixture exited before readiness'));
    function finish(error) { clearTimeout(timer); child.off('message',message); child.off('exit',exit); error ? reject(error) : resolve(); }
    child.on('message',message); child.once('exit',exit); child.once('error',finish);
  });
}
async function cleanup() {
  return shuttingDown ||= (async () => {
    const failures = [];
    for (const child of children.reverse()) {
      if (child.exitCode !== null || child.signalCode) { if (child.exitCode !== 0) failures.push(new Error('Fixture exited unexpectedly')); continue; }
      const closed = once(child,'exit'); child.send('stop');
      // Deadline reports a lifecycle failure; it never kills a successful child.
      let timer; try { const [code] = await Promise.race([closed, new Promise((_,reject) => { timer=setTimeout(() => reject(new Error('Isolated fixture shutdown did not complete')),30000); })]); if (code !== 0) failures.push(new Error('Fixture cleanup failed')); } catch (error) { failures.push(error); } finally { clearTimeout(timer); }
    }
    if (failures.length) throw new AggregateError(failures, 'Fixture cleanup failed');
  })();
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => { browser?.kill(signal); void cleanup().catch(() => { process.exitCode=1; }); });
try {
  await start('../server/test/helpers/connected-api-server.js'); await start('scripts/contract-vite-server.js');
  console.log(JSON.stringify({ isolatedFixturePorts: [apiPort, webPort], fixturePids: children.map(child => child.pid) }));
  browser = spawn(process.execPath, ['node_modules/@playwright/test/cli.js','test','--config','playwright.contract.config.js',...args.filter(a => !['--enabled-checkout','--gift-box-shopping'].includes(a))], { cwd, env, stdio:'inherit', windowsHide:true });
  const [code] = await once(browser,'exit'); process.exitCode = code ?? 1;
} catch { console.error('Isolated connected fixtures failed; no merchant configuration was used.'); process.exitCode=1; }
finally { try { await cleanup(); console.log('Connected fixtures stopped cleanly.'); } catch { console.error('Connected fixture cleanup failed.'); process.exitCode=1; } }
}

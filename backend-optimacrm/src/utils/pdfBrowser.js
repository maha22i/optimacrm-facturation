import puppeteer from 'puppeteer';

// Une instance Chromium partagée : la lancer coûte ~0,5 s (bien plus en
// conteneur), ce qui dominait le temps de génération des lots de PDF.
// Elle est fermée après une période d'inactivité pour libérer la mémoire.

const IDLE_CLOSE_MS = 60_000;

let browserPromise = null;
let activePages = 0;
let idleTimer = null;

function launchBrowser() {
  const promise = puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  promise.then(
    (browser) => browser.on('disconnected', () => {
      if (browserPromise === promise) browserPromise = null;
    }),
    () => { if (browserPromise === promise) browserPromise = null; },
  );
  return promise;
}

function getBrowser() {
  if (!browserPromise) browserPromise = launchBrowser();
  return browserPromise;
}

function scheduleIdleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    if (activePages > 0 || !browserPromise) return;
    const promise = browserPromise;
    browserPromise = null;
    try { await (await promise).close(); } catch { /* déjà fermé */ }
  }, IDLE_CLOSE_MS);
  idleTimer.unref?.();
}

/**
 * Rend un document HTML autonome (images en base64, pas de ressource
 * distante à attendre) en PDF A4.
 */
export async function renderPdf(html, pdfOptions = {}) {
  activePages++;
  clearTimeout(idleTimer);
  let page;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
      ...pdfOptions,
    });
    return Buffer.from(pdf);
  } finally {
    if (page) await page.close().catch(() => {});
    activePages--;
    if (activePages === 0) scheduleIdleClose();
  }
}

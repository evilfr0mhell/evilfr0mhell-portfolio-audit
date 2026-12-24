import { setTimeout as delay } from 'node:timers/promises';

export function recordRequests(page) {
  const requests = new Map();
  const lastActivity = { initial: Date.now(), gallery: 0 };
  let phase = 'initial';
  page.on('request', request => {
    if (!/^https?:\/\//i.test(request.url())) return;
    const address = new URL(request.url());
    requests.set(request, {
      phase,
      url: address.origin + address.pathname,
      kind: request.resourceType(),
      status: null,
      bytes: null,
      failure: null,
      finished: false,
    });
    lastActivity[phase] = Date.now();
  });
  page.on('response', response => {
    const item = requests.get(response.request());
    if (item) item.status = response.status();
  });
  page.on('requestfinished', request => {
    const item = requests.get(request);
    if (!item) return;
    item.finished = true;
    lastActivity[item.phase] = Date.now();
    item.sizing = request.sizes().then(({ responseBodySize }) => {
      if (responseBodySize >= 0) item.bytes = responseBodySize;
    }).catch(() => {});
  });
  page.on('requestfailed', request => {
    const item = requests.get(request);
    if (!item) return;
    item.finished = true;
    lastActivity[item.phase] = Date.now();
    item.failure = request.failure()?.errorText ?? 'Запрос прерван';
  });
  return {
    startGallery() {
      phase = 'gallery';
      lastActivity.gallery = Date.now();
    },
    async waitForQuiet(name) {
      const end = Date.now() + 3500;
      while (Date.now() < end) {
        const pending = [...requests.values()].some(item => item.phase === name && !item.finished);
        if (!pending && Date.now() - lastActivity[name] >= 300) return true;
        await delay(50);
      }
      return false;
    },
    async snapshot(name) {
      const selected = [...requests.values()].filter(item => item.phase === name);
      await Promise.all(selected.map(item => item.sizing));
      return selected.map(({ sizing, ...item }) => item);
    },
  };
}

export async function openGallery(page, network) {
  const work = page.locator('#gallery a.work[href]:visible, .work-track a.work-link[href][aria-haspopup="dialog"]:visible').first();
  if (await work.count() === 0) return { opened: false, note: 'Галерея портфолио не найдена.' };
  const origin = new URL(page.url()).origin;
  const address = new URL(await work.getAttribute('href'), page.url());
  if (address.origin !== origin) return { opened: false, note: 'Первая работа ведёт за пределы сайта.' };
  network.startGallery();
  await work.press('Enter', { timeout: 3000 });
  await page.locator('dialog[open]').waitFor({ state: 'visible', timeout: 3000 });
  return { opened: true, settled: await network.waitForQuiet('gallery') };
}

import { createServer } from 'node:http';
import { readdir, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sirv from 'sirv';
import { inspectAccessibility, inspectMarkup } from './checks.js';
import { openGallery, recordRequests } from './network.js';
import { printReport } from './report.js';

const help = `Использование: node audit.js <папка dist или URL> [--width 400] [--gallery] [--json]

--width 400  Проверить страницу при ширине окна 400 пикселей (по умолчанию 1440)
--gallery    Открыть одну работу и отдельно посчитать запросы просмотра
--json       Вывести полный отчёт в JSON
--help       Показать подсказку`;

function readArguments() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      width: { type: 'string', default: '1440' },
      gallery: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help || positionals.length === 0) return null;
  const width = Number(values.width);
  if (positionals.length !== 1 || !Number.isInteger(width) || width < 320 || width > 2560) {
    throw new Error('Укажите один URL или одну папку и целую ширину от 320 до 2560.');
  }
  return { target: positionals[0], width, gallery: !!values.gallery, json: !!values.json };
}

async function prepareTarget(input) {
  if (/^https?:\/\//i.test(input)) {
    const url = new URL(input);
    if (url.username || url.password) throw new Error('Передайте URL без имени пользователя и пароля.');
    return { url: url.href };
  }
  const folder = resolve(input);
  const index = await stat(join(folder, 'index.html')).catch(() => null);
  if (!index?.isFile()) throw new Error(`В папке ${folder} нет index.html. Сначала соберите портфолио.`);
  const files = await listFiles(folder);
  const serve = sirv(folder, {
    dev: true,
    onNoMatch: (_request, response) => {
      response.writeHead(404);
      response.end();
    },
  });
  const server = createServer(serve);
  await new Promise((ready, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', ready);
  });
  return { url: `http://127.0.0.1:${server.address().port}/`, folder, files, server };
}

async function listFiles(root, folder = root) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(root, path)));
    if (entry.isFile()) files.push({ path: relative(root, path), bytes: (await stat(path)).size });
  }
  return files.sort((first, second) => second.bytes - first.bytes);
}

async function inspect(target, options) {
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({
      viewport: { width: options.width, height: 900 },
      reducedMotion: 'reduce',
    });
    const network = recordRequests(page);
    const response = await page.goto(target.url, { waitUntil: 'load', timeout: 15000 });
    if (!response?.ok()) throw new Error(`Страница ответила HTTP ${response?.status() ?? '?'}.`);
    const settled = await network.waitForQuiet('initial');
    const initial = await network.snapshot('initial');
    const markup = await inspectMarkup(page);
    const accessibility = await inspectAccessibility(page);
    let gallery;
    if (options.gallery) {
      const state = await openGallery(page, network);
      gallery = { ...state, requests: await network.snapshot('gallery') };
      if (state.opened) {
        gallery.accessibility = await inspectAccessibility(page);
        await page.keyboard.press('Escape');
      }
    }
    return {
      target: target.folder ?? page.url(),
      width: options.width,
      sourceFiles: target.files,
      initial,
      settled,
      gallery,
      ...markup,
      accessibility,
    };
  } finally {
    try {
      await browser?.close();
    } finally {
      if (target.server) await new Promise(done => target.server.close(done));
    }
  }
}

try {
  const options = readArguments();
  if (!options) console.log(help);
  else {
    const report = await inspect(await prepareTarget(options.target), options);
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else printReport(report);
  }
} catch (error) {
  const hint = error.message.includes('Executable doesn\'t exist')
    ? ' Сначала выполните pnpm run install-browser.'
    : '';
  console.error(`Аудит не завершён: ${error.message}${hint}`);
  process.exitCode = 1;
}

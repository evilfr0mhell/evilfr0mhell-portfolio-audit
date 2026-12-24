const kibibytes = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
const formatSize = bytes => `${kibibytes.format(bytes / 1024)} КиБ`;
const sum = items => items.reduce((total, { bytes }) => total + (bytes ?? 0), 0);

function printChecks(title, checks) {
  console.log(`\n${title}`);
  for (const { status, label, detail } of checks) {
    console.log(`  [${status === 'ok' ? 'OK' : 'ПРОВЕРИТЬ'}] ${label} — ${detail}`);
  }
}

function printNetwork(title, requests) {
  console.log(`\n${title}`);
  console.log(`  Запросов: ${requests.length}. Тела ответов: ${formatSize(sum(requests))}.`);
  const problems = requests.filter(({ status, failure }) => status >= 400 || failure);
  for (const { url, status, failure } of problems) console.log(`  Ошибка ${status ?? failure} — ${url}`);
  const unknown = requests.filter(({ bytes }) => bytes === null).length;
  if (unknown) console.log(`  Для ${unknown} запросов размер ответа неизвестен.`);
  for (const item of [...requests].filter(({ bytes }) => bytes !== null)
    .sort((a, b) => b.bytes - a.bytes).slice(0, 5)) {
    console.log(`  ${formatSize(item.bytes)} · ${item.kind} · ${new URL(item.url).pathname}`);
  }
}

function printAxe({ passes, violations, manual }, area = 'страница') {
  console.log(`\naxe-core (${area}) — ${passes} пройденных правил, ${violations.length} нарушений, ${manual.length} для ручной проверки`);
  for (const rule of violations) {
    console.log(`  [НАРУШЕНИЕ] ${rule.id} — ${rule.title}`);
    for (const element of rule.elements) console.log(`    ${element.selector} — ${element.reason}`);
  }
  for (const rule of manual) {
    console.log(`  [ВРУЧНУЮ] ${rule.id} — ${rule.title}`);
    console.log(`    Элементы: ${rule.elements.map(({ selector }) => selector).join(', ')}`);
  }
}

export function printReport(result) {
  console.log(`Аудит портфолио · ${result.target} · окно ${result.width} px`);
  printChecks('SEO', result.seo);
  printChecks('Структура и доступность', result.structure);
  printAxe(result.accessibility);
  printChecks('Ссылки', result.safety);
  if (result.sourceFiles) {
    console.log(`\nРазмер сборки — ${result.sourceFiles.length} файлов, ${formatSize(sum(result.sourceFiles))}`);
    for (const file of result.sourceFiles.slice(0, 5)) console.log(`  ${formatSize(file.bytes)} · ${file.path}`);
  }
  printNetwork('Первая загрузка', result.initial);
  if (!result.settled) console.log('  Окно измерения закончилось, пока сеть ещё была активна.');
  if (result.gallery?.opened) {
    printNetwork('После открытия первой работы', result.gallery.requests);
    if (!result.gallery.settled) console.log('  Окно измерения закончилось, пока сеть ещё была активна.');
    if (result.gallery.accessibility) printAxe(result.gallery.accessibility, 'открытая работа');
  } else if (result.gallery) console.log(`\nГалерея — ${result.gallery.note}`);
}

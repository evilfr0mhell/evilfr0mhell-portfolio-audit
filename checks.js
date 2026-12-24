import axe from 'axe-core';

export async function inspectMarkup(page) {
  const data = await page.evaluate(() => {
    const meta = selector => document.querySelector(selector)?.getAttribute('content')?.trim() ?? '';
    const openGraph = {};
    for (const tag of ['title', 'description', 'type', 'image', 'url']) {
      openGraph[tag] = meta(`meta[property="og:${tag}"]`);
    }

    const images = [...document.querySelectorAll('img')];
    const headlines = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
      .filter(el => !el.closest('[aria-hidden="true"]') && el.getClientRects().length > 0)
      .map(el => ({
        level: Number(el.tagName[1]),
        text: el.getAttribute('aria-label')?.trim() || el.textContent.trim()
          || el.querySelector('img')?.getAttribute('alt') || '(без текста)',
      }));

    const unsafeTabs = [...document.querySelectorAll('a[target][href]')]
      .filter(link => link.target.toLowerCase() === '_blank')
      .filter(link => {
        const tokens = link.rel.toLowerCase().split(/\s+/);
        return !tokens.includes('noreferrer') && (!tokens.includes('noopener') || tokens.includes('opener'));
      })
      .map(link => link.getAttribute('href'));

    const insecureLinks = [...document.querySelectorAll('[href], [src], form[action], video[poster]')]
      .flatMap(el => ['href', 'src', 'action', 'poster'].map(name => el.getAttribute(name)?.trim()))
      .filter(value => /^http:\/\//i.test(value ?? ''));

    return {
      title: document.title.trim(),
      description: meta('meta[name="description"]'),
      openGraph,
      h1Count: document.querySelectorAll('h1').length,
      headlines,
      missingAlt: images.filter(img => !img.hasAttribute('alt')).map(img => img.getAttribute('src')),
      emptyAlt: images.filter(img => img.getAttribute('alt') === '').length,
      lang: document.documentElement.lang.trim(),
      unsafeTabs: [...new Set(unsafeTabs)],
      insecureLinks: [...new Set(insecureLinks)],
    };
  });

  const check = (label, passed, detail) => ({ label, status: passed ? 'ok' : 'warning', detail });
  const missingOg = Object.entries(data.openGraph).filter(([, value]) => !value).map(([name]) => 'og:' + name);
  const skipped = data.headlines
    .filter(({ level }, index, list) => index > 0 && level > list[index - 1].level + 1)
    .map(({ level, text }) => `h${level} «${text}»`);

  return {
    seo: [
      check('Title', !!data.title, data.title || 'У страницы нет названия.'),
      check('Meta description', !!data.description, data.description || 'У страницы нет описания.'),
      check('Один h1', data.h1Count === 1, `Найдено: ${data.h1Count}`),
      check('Атрибут alt у изображений', data.missingAlt.length === 0,
        data.missingAlt.length ? data.missingAlt.join(', ') : `У всех есть alt. Пустых: ${data.emptyAlt}.`),
      check('Open Graph', missingOg.length === 0,
        missingOg.length ? `Отсутствуют: ${missingOg.join(', ')}` : 'Все пять полей из проверки заполнены.'),
    ],
    structure: [
      check('Язык страницы', !!data.lang, data.lang || 'Добавьте lang на тег html.'),
      check('Порядок заголовков', skipped.length === 0,
        skipped.length ? `Пропуск уровня перед: ${skipped.join(', ')}` : 'При углублении уровни идут по порядку.'),
    ],
    safety: [
      check('Новые вкладки с явным rel', data.unsafeTabs.length === 0,
        data.unsafeTabs.length ? data.unsafeTabs.join(', ') : 'Нет ссылок target="_blank" без noopener или noreferrer.'),
      check('Явные HTTP-адреса', data.insecureLinks.length === 0,
        data.insecureLinks.length ? data.insecureLinks.join(', ') : 'Ссылки на http:// в проверенных атрибутах отсутствуют.'),
    ],
  };
}

export async function inspectAccessibility(page) {
  await page.evaluate(axe.source);
  const result = await page.evaluate(() => window.axe.run());
  const detail = ({ id, help, impact, nodes }) => ({
    id,
    title: help,
    impact,
    elements: nodes.map(({ target, failureSummary }) => ({
      selector: target.join(' > '),
      reason: failureSummary ?? '',
    })),
  });
  return {
    passes: result.passes.length,
    violations: result.violations.map(detail),
    manual: result.incomplete.map(detail),
  };
}

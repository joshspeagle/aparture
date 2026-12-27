// The skill's page inside a frame of the web app: the app keeps its state and saves
// its reactions, through messages.
import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { fillTemplate } from '../../lib/daily/page.js';

const TEMPLATE = fs.readFileSync('.claude/skills/aparture/page/template.html', 'utf8');
const line = (id) => ({
  id,
  title: `Title of ${id}`,
  authors: 'A',
  read: 'abstract',
  line: 'Known.',
});
const DATA = {
  run: '2026-12-24',
  date: '2026-12-24',
  covers: { from: '2026-12-24', through: '2026-12-24', categories: ['stat.ME'] },
  counts: { screened: 3, read: 0 },
  headline: 'Headline',
  lede: 'Opening.',
  themes: [],
  also: [line('2612.00001'), line('2612.00002'), line('2612.00003')],
  question: null,
};

/** Opens the page in a frame, and collects what it tells the app. */
async function openPage() {
  const { window } = new JSDOM('<iframe></iframe>', { runScripts: 'dangerously' });
  const heard = [];
  window.addEventListener('message', ({ data }) => heard.push(data));
  const frame = window.document.querySelector('iframe');
  frame.contentDocument.open();
  frame.contentDocument.write(fillTemplate(TEMPLATE, DATA));
  frame.contentDocument.close();
  const page = frame.contentWindow;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const tell = async (message, source = window) => {
    page.dispatchEvent(
      new page.MessageEvent('message', { data: { aparture: 'app', ...message }, source })
    );
    await settle();
  };
  await settle();
  const find = (selector) => page.document.querySelector(selector);
  return { page, heard, tell, find, settle };
}

it('gets its state from the app, and sends its reactions there', async () => {
  const { page, heard, tell, find, settle } = await openPage();
  expect(heard).toEqual([{ aparture: 'page' }]);
  expect(find('#send').hidden).toBe(true);

  await tell({ state: { '2612.00001': { star: '' } } });
  const star = (id) => find(`[data-id="${id}"] [data-act="star"]`);
  expect(star('2612.00001').getAttribute('aria-pressed')).toBe('true');
  expect([find('#send').textContent, find('#copy').hidden]).toEqual(['Save', true]);
  expect(find('[data-act="read"]')).toBeNull();

  star('2612.00002').click();
  await settle();
  expect(heard.at(-1)).toMatchObject({ aparture: 'state', state: { '2612.00002': { star: '' } } });
  find('#send').click();
  await settle();
  expect(heard.at(-1)).toEqual({
    aparture: 'reactions',
    text: 'My reactions to the aparture briefing of 2026-12-24, run 2026-12-24:\nstar 1 (2612.00001)\nstar 2 (2612.00002)',
  });

  // Links within the page scroll it, because the frame has the app's address.
  const link = page.document.createElement('a');
  link.href = '#p-2612.00002';
  page.document.body.append(link);
  const target = page.document.getElementById('p-2612.00002');
  target.scrollIntoView = vi.fn();
  const click = new page.MouseEvent('click', { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  expect([click.defaultPrevented, target.scrollIntoView.mock.calls.length]).toEqual([true, 1]);

  // Once saved, taking a star back is a reaction too.
  await tell({ saved: true, words: 'Saved 2.' });
  expect(find('#said').textContent).toBe('Saved 2.');
  star('2612.00001').click();
  find('#send').click();
  await settle();
  expect(heard.at(-1).text).toContain('unstar 1 (2612.00001)');

  // A star that goes while it is being saved has to be taken back afterwards.
  star('2612.00003').click();
  find('#send').click();
  star('2612.00003').click();
  await tell({ saved: true, words: 'Saved 1.' });
  find('#send').click();
  await settle();
  expect(heard.at(-1).text).toContain('unstar 3 (2612.00003)');

  // Another tab changed the state.
  const count = heard.length;
  await tell({ state: { '2612.00003': { star: '' } } });
  expect(heard).toHaveLength(count);
  expect(star('2612.00003').getAttribute('aria-pressed')).toBe('true');
});

it('listens to nobody but the app around it', async () => {
  const { tell, find } = await openPage();
  await tell({ state: { '2612.00001': { star: '' } } }, null);
  expect(find('#send').hidden).toBe(true);
});

it('drops stale question answers when D.question is null and clears tray after unstar save', async () => {
  const { heard, tell, find, settle } = await openPage();
  await tell({
    state: { question: { say: 'Yes' }, edit: { say: 'accept' } },
  });
  expect(find('.tray').hidden).toBe(true);

  const star = find('[data-id="2612.00001"] [data-act="star"]');
  star.click();
  find('#send').click();
  await settle();
  await tell({ saved: true, words: 'Saved 1.' });
  star.click();
  find('#send').click();
  await settle();
  expect(heard.at(-1).text).toContain('unstar 1 (2612.00001)');
  await tell({ saved: true, words: 'Saved.' });
  expect(find('.tray').hidden).toBe(true);
  expect(find('#said').textContent).toBe('Saved.');
});

it('keeps copy text before clearing tray and reveals tray for manual copy', async () => {
  const data = {
    ...DATA,
    also: [{ ...line('2612.00001'), title: 'Contains /* APARTURE-DATA-END */ marker' }],
  };
  const { window } = new JSDOM(fillTemplate(TEMPLATE, data), {
    runScripts: 'dangerously',
    url: 'https://example.test/',
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  expect(window.document.body.textContent).toContain('Contains /* APARTURE-DATA-END */ marker');

  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (t) => (copied.push(t), Promise.resolve()) },
  });
  const star = window.document.querySelector('[data-id="2612.00001"] [data-act="star"]');
  star.click();
  window.document.querySelector('#copy').click();
  await settle();
  star.click();
  window.document.querySelector('#copy').click();
  await settle();
  expect(copied[1]).toContain('unstar 1 (2612.00001)');
  expect(window.document.querySelector('.tray').hidden).toBe(true);

  // Manual copy fallback keeps tray visible when clipboard write rejects.
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: () => Promise.reject(new Error('denied')) },
  });
  star.click();
  window.document.querySelector('#copy').click();
  await settle();
  star.click();
  window.document.querySelector('#copy').click();
  await settle();
  expect(window.document.querySelector('.tray').hidden).toBe(false);
  expect(window.document.querySelector('#text').hidden).toBe(false);
  expect(window.document.querySelector('#text').value).toContain('unstar 1 (2612.00001)');
});

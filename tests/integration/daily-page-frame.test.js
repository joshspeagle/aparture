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
async function openPage(data = DATA) {
  const { window } = new JSDOM('<iframe></iframe>', { runScripts: 'dangerously' });
  const heard = [];
  window.addEventListener('message', ({ data }) => heard.push(data));
  const frame = window.document.querySelector('iframe');
  frame.contentDocument.open();
  frame.contentDocument.write(fillTemplate(TEMPLATE, data));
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
  expect(heard).toEqual([{ aparture: 'page', comment: true }]);
  expect(find('#send').hidden).toBe(true);

  await tell({ state: { '2612.00001': { star: '' } }, theme: 'dark' });
  expect(page.document.documentElement.dataset.theme).toBe('dark');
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
  await tell({ saved: true, words: 'Saved 1.' });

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

it('drops stale question answers when D.question is null and has nothing to send after an unstar is saved', async () => {
  const { heard, tell, find, settle } = await openPage();
  await tell({
    state: { question: { say: 'Yes' }, edit: { say: 'accept' } },
  });
  expect(find('#send').disabled).toBe(true);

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
  expect(find('#send').disabled).toBe(true);
  expect(find('#said').textContent).toBe('Saved.');
});

it('copies what the page held, and shows the text when the browser refuses the copy', async () => {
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
  expect(window.document.querySelector('.go').disabled).toBe(true);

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
  expect(window.document.querySelector('#ap-text').hidden).toBe(false);
  expect(window.document.querySelector('#ap-text').value).toContain('unstar 1 (2612.00001)');
});

/** A page with two papers in themes, in a window whose layout is one paper every 1,000 pixels. */
async function readPage() {
  const paper = (id) => ({
    ...line(id),
    short: `Short ${id}`,
    pitch: 'Pitch.',
    text: 'Text.',
    read: 'full',
    notes: 'Notes.',
  });
  const papers = [paper('2612.00001'), paper('2612.00002')];
  const lede = 'What the day shows.\n\nRead [the second](2612.00002) first, because it is short.';
  const data = { ...DATA, lede, themes: [{ title: 'Theme', intro: 'Intro.', papers }], also: [] };
  let y = 0;
  const { window } = new JSDOM(fillTemplate(TEMPLATE, data), {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'https://example.test/',
    beforeParse(page) {
      const placeOf = (el) => [...page.document.querySelectorAll('article')].indexOf(el);
      page.HTMLElement.prototype.getBoundingClientRect = function () {
        const top = 1000 + placeOf(this) * 1000 - y;
        return { top, bottom: top + 1000 };
      };
      page.Element.prototype.scrollIntoView = function () {
        y = 1000 + placeOf(this) * 1000;
        page.dispatchEvent(new page.Event('scroll'));
      };
    },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
  await settle();
  const find = (selector) => window.document.querySelector(selector);
  const press = async (selector) => {
    find(selector).click();
    await settle();
  };
  return { find, press };
}

it('shows the paper to read first apart from the rest of the opening', async () => {
  const { find } = await readPage();
  expect(find('.first').textContent).toContain('because it is short');
  expect(find('.first .open').getAttribute('href')).toBe('#p-2612.00002');
  expect(find('.lede').textContent).toBe('What the day shows.');
});

it('has a bar that moves between papers and reacts to the one in view', async () => {
  const { find, press } = await readPage();
  const [star, skip] = ['star', 'skip'].map((act) => `.dock [data-act="${act}"]`);
  expect([find('#ap-where').textContent, find(star).disabled]).toEqual(['Contents', true]);
  await press('#ap-next');
  await press(star);
  expect(find('#ap-where').textContent).toBe('1 of 2');
  expect(find('article [data-act="star"]').getAttribute('aria-pressed')).toBe('true');

  await press('#ap-next');
  expect(find(star).getAttribute('aria-pressed')).toBe('false');
  await press(skip);
  await press('#ap-panel [data-why="Too incremental"]');
  expect(find('#ap-text').value.split('\n').slice(1)).toEqual([
    'star 1 (2612.00001)',
    'skip 2 (2612.00002): Too incremental',
  ]);
  expect(find('.dock .go').textContent).toBe('Copy 2');
});

it('takes a comment on the whole briefing', async () => {
  const { page, heard, tell, find, settle } = await openPage();
  await tell({ state: {} });
  const field = find('#ap-comment');
  field.value = ' Shorter,\nplease ';
  field.dispatchEvent(new page.Event('input', { bubbles: true }));
  find('#send').click();
  await settle();
  expect(heard.at(-1).text).toBe(
    'My reactions to the aparture briefing of 2026-12-24, run 2026-12-24:\nnote: Shorter, please'
  );
});

it('asks and listens on a day without papers', async () => {
  const question = { text: 'More theory?', options: ['Yes', 'No'] };
  const { find, settle, tell, heard } = await openPage({ ...DATA, also: [], question });
  await tell({ state: {} });
  expect(find('.dock')).toBeNull();
  find('[data-say="Yes"]').click();
  find('.go').click();
  await settle();
  expect(heard.at(-1).text).toContain('answer to "More theory?": Yes');
});

it('saves once for two clicks, and starts a new comment after it', async () => {
  const { page, heard, tell, find, settle } = await openPage();
  await tell({ state: {} });
  find('#ap-comment').value = 'First';
  find('#ap-comment').dispatchEvent(new page.Event('input', { bubbles: true }));
  find('#send').click();
  find('#send').click();
  await settle();
  expect(heard.filter(({ aparture }) => aparture === 'reactions')).toHaveLength(1);
  await tell({ saved: false, words: 'Not saved.' });
  expect(find('#ap-comment').value).toBe('First');
  find('#send').click();
  await tell({ saved: true, words: 'Saved 1.' });
  expect([find('#ap-comment').value, find('#said').textContent]).toEqual(['', 'Saved 1.']);
  expect(heard.at(-1)).toMatchObject({ aparture: 'state', state: { done: ['note: First'] } });
});

it('drops a kept state that it cannot read', async () => {
  const { tell, find } = await openPage();
  const state = { done: 3, sent: 'x', comment: { a: 1 }, '2612.00002': 'star' };
  await tell({ state: { ...state, '2612.00001': { star: '' } } });
  expect(find('#ap-text').value.split('\n').slice(1)).toEqual(['star 1 (2612.00001)']);
});

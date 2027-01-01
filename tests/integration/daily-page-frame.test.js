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
  const field = window.document.querySelector('#ap-text');
  field.scrollIntoView = vi.fn();
  star.click();
  window.document.querySelector('#copy').click();
  await settle();
  expect([field.hidden, field.scrollIntoView.mock.calls.length]).toEqual([false, 1]);
  expect(window.document.querySelector('.go').textContent).toBe('Copy 1 reaction');
  expect(window.document.querySelector('#said').textContent).toContain('did not allow');

  // A copy by hand counts once it holds the whole text.
  const copyByHand = async () => {
    field.dispatchEvent(new window.Event('copy', { bubbles: true }));
    await settle();
    return window.document.querySelector('.go').textContent;
  };
  field.setSelectionRange(0, 5);
  expect(await copyByHand()).toBe('Copy 1 reaction');
  field.select();
  expect(await copyByHand()).toBe('Copied');
  star.click();
  expect(field.value).toContain('unstar 1 (2612.00001)');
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
  const marked =
    'Text.\n\n[!note] [An earlier one](2611.00001) says so.\n\n[!opinion] A weak test.';
  const papers = [
    { ...paper('2612.00001'), text: marked, fit: 8, strength: 6 },
    paper('2612.00002'),
  ];
  const lede = 'What the day shows.\n\nRead [the second](2612.00002) first, because it is short.';
  const all = [['2612.00001', 'Title', 8, 6, 'Reason', 'One data set']];
  const data = {
    ...DATA,
    lede,
    themes: [{ title: 'Theme', intro: 'Intro.', papers }],
    also: [],
    all,
    profile: {
      text: '# Profile\r\n\r\nMy topics.\r\n## Core\r\n- samplers\r\n- a budget of $5 or $6',
      rules: '## Selection\n\n## Writing',
    },
  };
  let y = 0;
  // The window of jsdom is 1,024 pixels wide, where the page would have no bar.
  const narrow = fillTemplate(TEMPLATE, data).replaceAll('(min-width: 1000px)', 'print');
  const { window } = new JSDOM(narrow, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'https://example.test/',
    beforeParse(page) {
      const placeOf = (el) => [...page.document.querySelectorAll('article')].indexOf(el);
      page.HTMLElement.prototype.getBoundingClientRect = function () {
        // The bar is higher while its panel is open.
        if (this.matches('.dock')) {
          const height = page.document.querySelector('#ap-panel').hidden ? 68 : 168;
          return { top: 768 - height, bottom: 768, height };
        }
        const top = 1000 + placeOf(this) * 1000 - y;
        return { top, bottom: top + 1000 };
      };
      page.scrollBy = vi.fn();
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
  return { find, press, settle, window };
}

it('ends the opening with a link to the paper to read first', async () => {
  const { find } = await readPage();
  expect(find('.lede').textContent).toContain('because it is short');
  expect(find('.lede a').getAttribute('href')).toBe('#p-2612.00002');
});

it('gives every paper in brief, where a skip asks for its reason', async () => {
  const { find, press, window } = await readPage();
  const rows = [...window.document.querySelectorAll('.glance li')];
  expect(rows.map((row) => row.querySelector('p').textContent)).toEqual(['Pitch.', 'Pitch.']);
  expect(rows.map((row) => Boolean(row.querySelector('.first')))).toEqual([false, true]);
  await press('.glance [data-id="2612.00001"] [data-act="skip"]');
  expect(find('.glance [data-id="2612.00001"] .why').hidden).toBe(false);
  await press('.glance [data-why="Too incremental"]');
  expect(find('article [data-act="skip"]').getAttribute('aria-pressed')).toBe('true');
  expect(find('#ap-text').value).toContain('skip 1 (2612.00001): Too incremental');
  // The place for the reasons closes when the other one opens.
  await press('article [data-act="skip"]');
  await press('article [data-act="skip"]');
  expect(find('.glance [data-id="2612.00001"] .why').hidden).toBe(true);
  expect(find('article .why').hidden).toBe(false);
});

it('sets an opinion and a side note apart from the summary', async () => {
  const { find } = await readPage();
  expect(find('article .opinion').textContent).toBe('OpinionA weak test.');
  expect(find('article .aside a').textContent).toBe('An earlier one');
  expect(find('article .text').textContent).not.toContain('[!');
});

it('says why a paper has its grades', async () => {
  const { find } = await readPage();
  expect(find('article .score').open).toBe(false);
  expect(find('article .score dl').textContent).toBe(
    'Fit 8.0Close to: a strong overlap with your interests. Reason' +
      'Strength 6.0Close to: sound work that carries known ideas to one more case. One data set'
  );
});

it('shows the profile, and sends what should change in it', async () => {
  const { find, press, window } = await readPage();
  expect(find('#profile details').open).toBe(false);
  await press('.facts a[href="#profile"]');
  expect(find('#profile details').open).toBe(true);
  expect(find('#profile').textContent).toContain('My topics.');
  // People write it by hand, with no empty line before a list.
  const items = [...find('#profile ul').children].map((item) => item.textContent);
  expect(items).toEqual(['samplers', 'a budget of $5 or $6']);
  expect(find('#profile h4').textContent).toBe('Core');
  expect(find('#profile').textContent).not.toContain('Rules learned');
  find('#ap-profile').value = 'More samplers';
  find('#ap-profile').dispatchEvent(new window.Event('input', { bubbles: true }));
  expect(find('#ap-text').value).toContain('note: about my profile: More samplers');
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

it('counts only the new reactions in the app, which saves each once', async () => {
  const { page, tell, find } = await openPage();
  await tell({ state: {} });
  const write = (id, words) => {
    find(id).value = words;
    find(id).dispatchEvent(new page.Event('input', { bubbles: true }));
  };
  find('[data-id="2612.00001"] [data-act="star"]').click();
  write('#ap-comment', 'First');
  expect(find('.go').textContent).toBe('Save 2 reactions');
  find('#send').click();
  await tell({ saved: true, words: 'Saved 2.' });
  write('#ap-comment', 'Second');
  expect(find('#ap-text').value.split('\n')).toHaveLength(3);
  expect(find('.go').textContent).toBe('Save 1 reaction');
});

it('drops a kept state that it cannot read', async () => {
  const { tell, find } = await openPage();
  const state = { done: 3, sent: 'x', comment: { a: 1 }, '2612.00002': 'star' };
  await tell({ state: { ...state, '2612.00001': { star: '' } } });
  expect(find('#ap-text').value.split('\n').slice(1)).toEqual(['star 1 (2612.00001)']);
});

it('keeps what the Tab key reaches clear of the bar, and stays in place for the bar itself', async () => {
  const { find, press, settle, window } = await readPage();
  // This would move the page whenever a button of the bar gets the focus.
  expect(find('style').textContent).not.toMatch(/scroll-padding(-bottom)?:/);
  const tabTo = async (el, top, bottom) => {
    window.scrollBy.mockClear();
    el.getBoundingClientRect = () => ({ top, bottom });
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    el.focus();
    await settle();
    expect(window.document.activeElement).toBe(el);
    return window.scrollBy.mock.lastCall?.[1];
  };
  await press('#ap-next');
  const summary = find('article summary');
  expect(await tabTo(find('.dock [data-act="star"]'), 705, 760)).toBeUndefined();
  expect(await tabTo(summary, 600, 650)).toBeUndefined();
  expect(await tabTo(summary, 720, 770)).toBe(78);
  expect(await tabTo(summary, 100, 900)).toBe(84); // The top of a tall one stays in view.

  // Safari can end its own scroll after that, which leaves the element behind the bar again.
  await tabTo(summary, 600, 650);
  summary.getBoundingClientRect = () => ({ top: 655, bottom: 705 });
  window.dispatchEvent(new window.Event('scroll'));
  expect(window.scrollBy).toHaveBeenLastCalledWith(0, 13);
  // A scroll of the reader's own, a while after a Tab, stays as it is.
  window.scrollBy.mockClear();
  const now = window.performance.now();
  const clock = vi.spyOn(window.performance, 'now').mockReturnValue(now + 1_000);
  window.dispatchEvent(new window.Event('scroll'));
  expect(window.scrollBy).not.toHaveBeenCalled();
  clock.mockRestore();

  // Closing the notes leaves their heading in view too.
  window.scrollBy.mockClear();
  summary.getBoundingClientRect = () => ({ top: 720, bottom: 770 });
  await press('[data-close]');
  expect(window.scrollBy).toHaveBeenLastCalledWith(0, 78);

  // So does the field for a note, which opens with the focus in it.
  window.scrollBy.mockClear();
  window.HTMLInputElement.prototype.getBoundingClientRect = () => ({ top: 700, bottom: 744 });
  await press('article [data-act="note"]');
  expect(window.scrollBy).toHaveBeenLastCalledWith(0, 52);
});

it('keeps a field clear of the bar while the reader types in it', async () => {
  const { find, press, window } = await readPage();
  const type = (field, kind) => {
    window.scrollBy.mockClear();
    field.getBoundingClientRect = () => ({ top: 640, bottom: 724 });
    field.dispatchEvent(new window.Event(kind, { bubbles: true }));
    return window.scrollBy.mock.lastCall?.[1];
  };
  await press('#ap-next');
  await press('article [data-act="skip"]');
  for (const field of ['#ap-comment', '.why input', '#find'].map(find)) {
    expect([type(field, 'click'), type(field, 'input')]).toEqual([32, 32]);
  }
  // A slider of a figure stays under the finger.
  const slider = window.document.createElement('input');
  slider.type = 'range';
  find('article').append(slider);
  expect(type(slider, 'input')).toBeUndefined();

  // The message about a refused copy makes the bar higher before the text gets its place.
  const text = find('#ap-text');
  text.getBoundingClientRect = () => ({ top: 500, bottom: 620 });
  window.scrollBy.mockClear();
  await press('.dock .go');
  expect(find('#ap-panel').hidden).toBe(false);
  expect(window.scrollBy).toHaveBeenLastCalledWith(0, 28);
  type(find('#ap-comment'), 'input');
  expect(find('#ap-panel').hidden).toBe(true); // Typing makes room again.
});

it('never lets the reasons for a skip or a field grow higher than half the window', async () => {
  const { find, press } = await readPage();
  const css = find('style').textContent;
  expect(css).toMatch(/\n\.panel \{[^}]*max-height: 50vh;[^}]*overflow-y: auto;/);
  expect(css).toMatch(/\n {2}\.yours textarea \{ max-height: 50vh; \}/);
  await press('#ap-next');
  const panel = find('#ap-panel');
  panel.scrollTop = 80;
  await press('.dock [data-act="skip"]');
  expect([panel.scrollTop, panel.firstChild.textContent]).toEqual([0, 'Skipped paper 1. Why?']);
});

it('takes a finished message off the bar after a while, and keeps one that needs the reader', async () => {
  const { find, press, window } = await readPage();
  let copy = () => Promise.resolve();
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: () => copy() } });
  const later = vi.spyOn(window, 'setTimeout');
  const stop = vi.spyOn(window, 'clearTimeout');
  const leaving = () => later.mock.calls.findLastIndex(([, ms]) => ms > 1000);
  const wait = () => later.mock.calls[leaving()][0]();
  const panel = find('#ap-panel');
  await press('#ap-next');
  await press('.dock [data-act="star"]');
  await press('.dock .go');
  expect([panel.hidden, panel.textContent]).toEqual([false, 'Copied. Paste it into the chat.']);
  await press('.dock [data-act="skip"]');
  wait();
  expect(panel.hidden).toBe(false); // It asks for the reason by now.
  await press('.dock .go');
  wait();
  expect(panel.hidden).toBe(true);

  await press('.dock .go');
  const timer = later.mock.results[leaving()].value;
  later.mockClear();
  copy = () => Promise.reject(new Error('denied'));
  await press('.dock .go');
  expect(panel.textContent).toContain('did not allow');
  expect([stop.mock.lastCall, leaving()]).toEqual([[timer], -1]);
});

it('keeps a message of the app about reactions that it did not understand', async () => {
  const { page, tell, find } = await openPage();
  await tell({ state: { '2612.00001': { star: '' } } });
  const later = vi.spyOn(page, 'setTimeout');
  await tell({ saved: true, done: false, words: 'Saved 0. Not understood: x' });
  expect([find('#ap-panel').hidden, later.mock.calls.length]).toEqual([false, 0]);
  await tell({ saved: true, done: true, words: 'Saved 1.' });
  expect(later).toHaveBeenCalledTimes(1);
});

it('counts a reaction that the reader adds while a copy is on its way as new', async () => {
  const { find, press, settle, window } = await readPage();
  let finish;
  const writeText = () => new Promise((resolve) => (finish = resolve));
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText } });
  const star = (id) => find(`article .acts[data-id="${id}"] [data-act="star"]`).click();
  star('2612.00001');
  await press('.dock .go');
  star('2612.00002');
  finish();
  await settle();
  // The next copy holds both stars.
  expect(find('.dock .go').textContent).toBe('Copy 2');
});

it('names as many reactions as it copies, also after an earlier copy', async () => {
  const { find, press, settle, window } = await readPage();
  const copied = [];
  const writeText = async (text) => void copied.push(text);
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText } });
  for (const id of ['2612.00001', '2612.00002'])
    find(`article .acts[data-id="${id}"] [data-act="star"]`).click();
  await press('.dock .go');
  await settle();
  expect(find('.dock .go').textContent).toBe('Copied');

  const comment = find('#ap-comment');
  comment.value = 'Stricter grades, please.';
  comment.dispatchEvent(new window.Event('input', { bubbles: true }));
  expect(find('.dock .go').textContent).toBe('Copy 3');
  await press('.dock .go');
  await settle();
  expect(copied[1].split('\n')).toHaveLength(4);
  expect(copied[1]).toContain('star 1 (2612.00001)\nstar 2 (2612.00002)\nnote: Stricter grades');
});

it('measures equations and tables again when what they hold changes its width', async () => {
  const text = 'Text.\n\n$$x = 1$$\n\n| a |\n|---|\n| b |';
  const themes = [{ title: 'Theme', papers: [{ ...line('2612.00004'), text }] }];
  const seen = new Set();
  let report;
  const { window } = new JSDOM(fillTemplate(TEMPLATE, { ...DATA, themes }), {
    runScripts: 'dangerously',
    beforeParse(page) {
      page.katex = { render: (_, el) => (el.innerHTML = '<span class="base">x = 1</span>') };
      page.ResizeObserver = class {
        constructor(callback) {
          report = callback;
        }
        observe(el) {
          seen.add(el);
        }
      };
    },
  });
  const find = (selector) => window.document.querySelector(selector);
  find('script[src*="katex"]').onload();
  const watched = ['.math', '.math .base', '.wide', '.wide table'];
  expect(watched.filter((selector) => !seen.has(find(selector)))).toEqual([]);

  const equation = find('.math');
  let width = 900;
  Object.defineProperty(equation, 'scrollWidth', { get: () => width });
  report();
  expect([equation.className, equation.tabIndex]).toEqual(['math cut', 0]);
  width = 0;
  report();
  expect([equation.className, equation.hasAttribute('tabindex')]).toEqual(['math', false]);
});

it('has room for long words and for large text in the contents', async () => {
  const { find } = await readPage();
  const css = find('style').textContent;
  expect(css).toMatch(/\nbody \{[^}]*overflow-wrap: break-word/);
  // The columns of the grades grow with the reader's text size, as their headings do, and
  // they go below the name where a line cannot hold both.
  const columns = css.match(/^\.toc \.cols span.*$/gm).join('\n');
  expect(columns).toMatch(/width: [\d.]+rem;[^]*width: [\d.]+rem;/);
  expect(css).toMatch(/\n\.toc a \{[^}]*flex-wrap: wrap/);
});

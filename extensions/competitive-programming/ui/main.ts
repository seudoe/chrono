/** The Contests page. It only draws; the extension does the writing. */
import { acquireViewApi } from 'synqroy/sdk/view';
import type { Message, Request } from '../src/extension.js';
import './style.css';

const synqroy = acquireViewApi();
const root = document.querySelector('#root') ?? document.body;
const send = (request: Request): void => {
  void synqroy.postMessage(request);
};

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.textContent = text;
  made.className = className;
  return made;
}

function toggle(label: string, on: boolean, change: (on: boolean) => void): HTMLLabelElement {
  const box = element('input');
  box.type = 'checkbox';
  box.checked = on;
  box.addEventListener('change', () => {
    change(box.checked);
  });
  const made = element('label');
  made.append(box, ` ${label}`);
  return made;
}

type Tab = Extract<Message, { kind: 'tab' }>;
type Page = Extract<Message, { kind: 'page' }>;

/** The left-bar tab: which source to list, which are on, and what the calendar gets. */
function drawTab(tab: Tab): void {
  const pick = (selected: Tab['selected'], name: string): HTMLButtonElement => {
    const button = element('button', name, 'source');
    button.setAttribute('aria-current', String(tab.selected === selected));
    button.addEventListener('click', () => {
      send({ type: 'open', selected });
    });
    return button;
  };
  const list = element('ul');
  const all = element('li');
  all.append(pick('all', 'All contests'));
  list.append(
    all,
    ...tab.sources.map((s) => {
      const box = toggle('', s.on, (on) => {
        send({ type: 'source', site: s.id, on });
      });
      box.title = `Show ${s.name} on the calendar`;
      box.querySelector('input')?.setAttribute('aria-label', box.title);
      const row = element('li');
      row.append(box, pick(s.id, s.name));
      return row;
    }),
  );
  const settings = element('div', '', 'settings');
  settings.append(
    toggle('Show only participated', tab.showOnly, (on) => {
      send({ type: 'setting', key: 'onlyParticipated', on });
    }),
    toggle('Check only participated', tab.checkOnly, (on) => {
      send({ type: 'setting', key: 'checkOnlyParticipated', on });
    }),
  );
  root.replaceChildren(list, settings);
}

function drawPage(page: Page): void {
  const heading = element('div', '', 'bar');
  const refresh = element('button', 'Update now');
  refresh.addEventListener('click', () => {
    send({ type: 'refresh' });
  });
  heading.append(element('h2', page.title), refresh);

  const list = element('ul');
  list.append(
    ...page.contests.map((c) => {
      const what = element('span', c.title, 'what');
      const start = new Date(c.start * 1000).toLocaleString(synqroy.environment?.locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: synqroy.environment?.zone,
      });
      what.append(element('span', `${c.source} · ${start}`, 'when'));
      const button = element('button', c.participated ? '✓ Participated' : 'Participated');
      button.setAttribute('aria-pressed', String(c.participated));
      button.setAttribute('aria-label', `Participated in ${c.title}`);
      button.addEventListener('click', () => {
        send({ type: 'participated', site: c.site, id: c.id, on: !c.participated });
      });
      const row = element('li');
      row.append(what, button);
      return row;
    }),
  );
  const why = page.off
    ? 'This source is switched off in the Contests tab.'
    : 'No contests yet. Press Update now.';
  root.replaceChildren(heading, list, ...(page.contests.length === 0 ? [element('p', why)] : []));
}

synqroy.onMessage((raw) => {
  const message = raw as Message;
  if (message.kind === 'tab') drawTab(message);
  else drawPage(message);
});
send({ type: 'load' });

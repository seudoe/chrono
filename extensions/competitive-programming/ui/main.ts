/** The Contests page. It only draws; the extension does the writing. */
import { acquireViewApi } from 'kalends/sdk/view';
import type { Page, Request } from '../src/extension.js';
import './style.css';

const kalends = acquireViewApi();
const root = document.querySelector('#root') ?? document.body;
const send = (request: Request): void => {
  void kalends.postMessage(request);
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

function draw(page: Page): void {
  const sources = element('div', '', 'bar');
  sources.append(
    ...page.sources.map((s) =>
      toggle(s.name, s.on, (on) => {
        send({ type: 'source', site: s.id, on });
      }),
    ),
  );

  const actions = element('div', '', 'bar');
  const refresh = element('button', 'Update now');
  refresh.addEventListener('click', () => {
    send({ type: 'refresh' });
  });
  actions.append(
    toggle('Show only participated on the calendar', page.onlyParticipated, (on) => {
      send({ type: 'only', on });
    }),
    refresh,
  );

  const list = element('ul');
  const names = new Map(page.sources.map((s) => [s.id, s.name]));
  list.append(
    ...page.contests.map((c) => {
      const what = element('span', c.title, 'what');
      const start = new Date(c.start * 1000).toLocaleString(kalends.environment?.locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: kalends.environment?.zone,
      });
      what.append(element('span', `${names.get(c.site) ?? c.site} · ${start}`, 'when'));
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
  const empty =
    page.contests.length === 0 ? [element('p', 'No contests yet. Press Update now.')] : [];
  root.replaceChildren(sources, actions, list, ...empty);
}

kalends.onMessage((message) => {
  draw(message as Page);
});
send({ type: 'load' });

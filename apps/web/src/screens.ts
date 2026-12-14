/** The few screens that exist before the app does. Plain DOM, so they cannot fail to load. */

import mark from './mark.svg';

export interface Action {
  readonly label: string;
  readonly primary?: boolean;
  readonly run: () => void;
}

export function screen(
  root: HTMLElement,
  title: string,
  text: string,
  actions: readonly Action[] = [],
): void {
  // The website's light or dark choice carries over; without one, the system decides.
  const theme = localStorage.getItem('kalends.theme');
  if (theme !== null) document.documentElement.setAttribute('data-theme', theme);

  const main = document.createElement('main');
  main.className = 'start';
  const brand = Object.assign(document.createElement('a'), { className: 'brand', href: '/' });
  brand.append(Object.assign(document.createElement('img'), { src: mark, alt: '' }), 'Kalends');
  const card = document.createElement('div');
  card.append(
    brand,
    Object.assign(document.createElement('h1'), { textContent: title }),
    Object.assign(document.createElement('p'), { textContent: text }),
  );
  for (const action of actions) {
    const button = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: action.label,
      className: action.primary === true ? 'primary' : '',
    });
    button.addEventListener('click', action.run);
    card.append(button);
  }
  main.append(card);
  root.replaceChildren(main);
}

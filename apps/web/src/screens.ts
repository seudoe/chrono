/** The few screens that exist before the app does. Plain DOM, so they cannot fail to load. */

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
  const main = document.createElement('main');
  main.className = 'start';
  main.append(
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
    main.append(button);
  }
  root.replaceChildren(main);
}

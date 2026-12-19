// @ts-check
// Plain JavaScript gets the same completions and checks through JSDoc.
import { time } from '@synqroy/sdk';

/** @param {import('@synqroy/sdk').ExtensionContext} ctx */
export function activate({ api, subscriptions }) {
  subscriptions.push(
    api.commands.register('example.hello.add', async () => {
      const title = await api.window.showInputBox({ prompt: 'What is today about?' });
      if (title === null || title === '') return;
      const today = new Date().toISOString().slice(0, 10);
      await api.items.create({ title, temporal: time.allDay(today) });
    }),
  );
}

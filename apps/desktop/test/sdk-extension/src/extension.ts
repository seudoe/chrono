/** Uses the SDK the way an extension author would, and records what happened. */
import { isKalendsError, recurrence, time, type ExtensionContext } from '@kalends/sdk';

const code = async (call: () => Promise<unknown>): Promise<string> => {
  try {
    await call();
    return 'ok';
  } catch (e) {
    return isKalendsError(e) ? e.code : String(e);
  }
};

export function activate(ctx: ExtensionContext): void {
  const { api, extension, mount, activationReason, subscriptions } = ctx;
  // Version 2 of the probe is a broken update: the app must put version 1 back.
  if (extension.version !== '1.0.0') throw new Error('this update is broken');

  const entries = ['a', 'b', 'c'].map((id, i) => ({
    externalId: id,
    title: `Contest ${id}`,
    temporal: time.interval(
      time.fromEpochSeconds(1_800_000_000 + i * 86_400),
      time.fromEpochSeconds(1_800_007_200 + i * 86_400),
      'UTC',
    ),
    metadata: { contest: i },
  }));

  subscriptions.push(
    api.commands.register('attack.sdk.go', async (greeting) => {
      const first = await api.items.upsertMany(entries);
      const second = await api.items.upsertMany(entries);
      const yearly = await api.items.create({
        title: 'Republic Day',
        temporal: time.allDay('2027-01-26'),
        recurrence: recurrence.rule('FREQ=YEARLY'),
      });
      const read = await api.items.get(yearly.id);
      const mine = await api.items.query({ managedOnly: false, limit: 50 });
      await api.storage.local.set('result', {
        greeting,
        identity: `${extension.id}@${extension.version} ${extension.mode}`,
        reason: activationReason,
        mount: mount !== null,
        created: first.created.length,
        unchanged: second.unchanged.length,
        readBack: read.level === 'read_full' || read.level === 'read_basic' ? read.title : 'hidden',
        inMount: mine.items.filter(
          (i) => 'directoryId' in i && i.directoryId === mount?.directoryId,
        ).length,
        denied: await code(() => api.items.delete([yearly.id])),
        missing: await code(() => api.items.get('01900000-0000-7000-8000-000000000000')),
        badInput: await code(() => api.items.create({ title: 'x' } as never)),
        granted: await api.permissions.check('items.delete'),
      });
    }),
  );
}

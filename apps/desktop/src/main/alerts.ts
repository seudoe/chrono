/** Reminders as operating system notifications, re-checked after sleep (prompt 04 §7). */
import { Notification, powerMonitor } from 'electron';
import { startAlerts as startShared, type AlertsController } from '@synqroy/app/control/alerts';
import type { DataClient } from './dataClient.js';

export type { AlertsController };

export interface AlertsHost {
  readonly data: DataClient;
  readonly zone: () => string;
  /** Show the window and open the item (Details). */
  readonly openItem: (id: string) => void;
  /** Show the window on the notification centre. */
  readonly openCentre: () => void;
}

export function startAlerts(host: AlertsHost): AlertsController {
  const alerts = startShared({
    data: host.data,
    zone: host.zone,
    show: (title, body, itemId) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body, silent: false });
      n.on('click', () => {
        if (itemId !== null) host.openItem(itemId);
        else host.openCentre();
      });
      n.show();
    },
  });
  powerMonitor.on('resume', alerts.recompute);
  powerMonitor.on('unlock-screen', alerts.recompute);
  return {
    ...alerts,
    stop: () => {
      alerts.stop();
      powerMonitor.off('resume', alerts.recompute);
      powerMonitor.off('unlock-screen', alerts.recompute);
    },
  };
}

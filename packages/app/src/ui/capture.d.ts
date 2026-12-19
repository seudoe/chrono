import type { CaptureBridge } from '../capture.js';

declare global {
  interface Window {
    /** Present only in the capture overlay and review card. */
    readonly synqroyCapture?: CaptureBridge;
  }
}

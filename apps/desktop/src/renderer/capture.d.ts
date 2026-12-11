import type { CaptureBridge } from '../shared/capture.js';

declare global {
  interface Window {
    /** Present only in the capture overlay and review card. */
    readonly chronoCapture?: CaptureBridge;
  }
}

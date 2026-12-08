import type { PlayerApi } from '../shared/types';

declare global {
  interface Window {
    readonly player: PlayerApi;
  }
}

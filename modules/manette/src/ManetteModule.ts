import { NativeModule, requireNativeModule } from 'expo';

import { ConnectionEvent, ManetteModuleEvents, TvEvent } from './Manette.types';

declare class ManetteModule extends NativeModule<ManetteModuleEvents> {
  getController(): ConnectionEvent;
  // Données des pages web de l'app (le lecteur GeForce NOW) : Settings › Cloud et Reset overrrrhere.
  webDataSites(): Promise<string[]>;
  clearWebData(): Promise<void>;
  // Télé : src/tv.ts.
  setTvEnabled(on: boolean): Promise<void>;
  getTv(): Promise<TvEvent>;
  // Heure de l'écran au repos de l'iPhone (Appearance › 24-hour clock).
  setTvClock24(on: boolean): Promise<void>;
}

export default requireNativeModule<ManetteModule>('Manette');

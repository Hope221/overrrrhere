// Tout ce que le reste de l'app utilise du cloud, chargé par src/cloud/entry.ts seulement si le cloud est allumé.
import { loadCloudCache } from './xcloud';

export { CloudScreen } from './CloudScreen';
export type { CloudTab } from './CloudScreen';
export { CloudDetailsScreen } from './CloudDetailsScreen';
export { CloudPlayScreen } from './CloudPlayScreen';
export { GfnScreen } from './GfnScreen';
export { CloudBackdrop, CloudChip, CloudPlayIcon, CloudPosterArt, GfnBackdrop, GfnIcon, GfnTileArt, NewBadge } from './art';
export { GFN_PIN, getGfnState, signOutOfGfn } from './gfn';
export { cloudGameForPin, cloudMeta, isCloudPin, refreshCloudLibrary, resetCloudLibrary, useCloudLibrary } from './xcloud';
export type { CloudGame } from './xcloud';

// Jeux Xbox Cloud gardés la dernière fois : les épinglés s'affichent sur Home sans attendre Microsoft.
loadCloudCache();

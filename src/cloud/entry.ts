// Cloud (maquette « overrrrhere · Cloud » validée le 27/11/2026) : le seul fichier que le reste de l'app importe.
// Allumé en développement (__DEV__) et dans les builds EAS qui reçoivent EXPO_PUBLIC_CLOUD_TEST=1 (eas.json : tous
// les profils, production comprise depuis le 24/12/2026, pour TestFlight). Sans cette valeur, Expo remplace la condition
// par « false » au moment du build et le require disparaît : le code du cloud n'est même pas dans l'app (comme
// src/succes/entry.ts). Recherche : docs/CLOUD_RECHERCHE.md.

type CloudModule = typeof import('./module');

export const cloud: CloudModule | null = __DEV__ || process.env.EXPO_PUBLIC_CLOUD_TEST === '1' ? require('./module') : null;

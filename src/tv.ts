import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSyncExternalStore } from 'react';
import { Dimensions, ScaledSize } from 'react-native';

import Manette, { TvEvent } from '../modules/manette';

// Télé (docs/TELE_RECHERCHE.md, docs/ECRANS.md section 10), allumée en développement et dans les builds EAS qui reçoivent
// EXPO_PUBLIC_TV_TEST=1 (eas.json : tous les profils, production comprise depuis le 24/12/2026, pour TestFlight).
// Le natif (modules/manette/ios/TvDisplay.swift) déplace l'interface sur la télé ; ici :
// - l'app reçoit la taille de la télé (852 × 479 en 16:9) à la place de celle de l'iPhone, pour que les écrans
//   qui lisent useWindowDimensions (fonds, grilles) remplissent la télé ;
// - l'iPhone ne se met pas en veille tant que la télé est branchée. Avec expo-keep-awake et son propre nom :
//   débrancher la télé ne coupe pas le « reste allumé » d'une partie en cours sur l'iPhone.

export const TV_TEST = __DEV__ || process.env.EXPO_PUBLIC_TV_TEST === '1';

const KEEP_AWAKE_TAG = 'tv';

type Sizes = { window: ScaledSize; screen: ScaledSize };
let phone: Sizes | null = null; // tailles de l'iPhone, rendues quand la télé est débranchée
let tv: { width: number; height: number } | null = null; // taille de l'app sur la télé

// L'app est-elle sur la télé ? (maquette « overrrrhere · Télé » du 28/11/2026, docs/ECRANS.md section 10) :
// pas de contrôles tactiles (la télé ne se touche pas), jeu rétro en pause sans manette, stylet DS / 3DS au stick droit,
// pointeur Wii « Touch » remplacé par le stick droit.
const listeners = new Set<() => void>();

export function isOnTv(): boolean {
  return tv !== null;
}

export function useOnTv(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => tv !== null,
  );
}

// Heure de l'écran au repos de l'iPhone (Appearance › 24-hour clock).
export function setTvClock24(on: boolean) {
  if (TV_TEST) Manette.setTvClock24(on).catch(() => {});
}

export function startTv() {
  if (!TV_TEST) return;
  Manette.addListener('onTvChange', apply);
  // iOS peut renvoyer la taille de l'iPhone pendant que l'app est sur la télé (retour au premier plan…) :
  // elle est alors gardée pour le débranchement, et la taille de la télé est remise.
  Dimensions.addEventListener('change', ({ window, screen }) => {
    if (!tv || (window.width === tv.width && window.height === tv.height)) return;
    phone = { window, screen };
    setTvSize(tv);
  });
  Manette.setTvEnabled(true)
    .then(() => Manette.getTv())
    .then(apply)
    .catch((e) => console.warn('[tv] démarrage impossible :', e));
}

function apply(event: TvEvent) {
  console.log('[tv]', JSON.stringify(event));
  if (event.connected && event.width && event.height) {
    phone ??= { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
    const wasOnTv = tv !== null;
    tv = { width: event.width, height: event.height };
    setTvSize(tv);
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    if (!wasOnTv) listeners.forEach((listener) => listener());
  } else if (!event.connected && tv) {
    tv = null;
    if (phone) Dimensions.set(phone);
    phone = null;
    deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    listeners.forEach((listener) => listener());
  }
}

function setTvSize(size: { width: number; height: number }) {
  if (!phone) return;
  Dimensions.set({ window: { ...phone.window, ...size }, screen: { ...phone.screen, ...size } });
}

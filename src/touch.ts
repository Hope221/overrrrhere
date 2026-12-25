import { useSyncExternalStore } from 'react';

import { TouchControls, useSettings } from './settings';
import { useOnTv } from './tv';
import { useController } from './ui/device';

// Contrôles tactiles pendant le stream (TouchStream.dc.html) : affichés ou non.
// Réglage mémorisé (Settings > Controller) : Auto / Always / Off.
// Menu du stream (Stream.dc.html) : Auto / On / Off, pour la partie en cours seulement.
// Auto = affichés sans manette, masqués dès qu'une manette se connecte.

export type TouchMode = 'Auto' | 'On' | 'Off';

const FROM_SETTING: Record<TouchControls, TouchMode> = { Auto: 'Auto', Always: 'On', Off: 'Off' };

let sessionMode: TouchMode | null = null; // choix du menu du stream, oublié en quittant le stream
const listeners = new Set<() => void>();

export function setSessionTouchMode(mode: TouchMode | null) {
  sessionMode = mode;
  listeners.forEach((listener) => listener());
}

export function useTouchMode(): TouchMode {
  const { touchControls } = useSettings();
  const session = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => sessionMode,
  );
  return session ?? FROM_SETTING[touchControls];
}

// Sur la télé, jamais : elle ne se touche pas (« Play on iPhone » ramène l'app sur le téléphone, avec eux).
export function useTouchControlsVisible(): boolean {
  const mode = useTouchMode();
  const controller = useController();
  const onTv = useOnTv();
  if (onTv) return false;
  return mode === 'On' || (mode === 'Auto' && !controller.connected);
}

// GeForce NOW (src/cloud/GfnScreen.tsx) : le jeu tourne dans la page de NVIDIA, qui lit elle-même la manette et a ses
// propres contrôles tactiles. Tant qu'elle est ouverte, Root ne montre pas « Connect your controller » par-dessus,
// comme pendant le stream Xbox ou un jeu rétro.
let webGameOpen = false;

export function setWebGameOpen(open: boolean) {
  webGameOpen = open;
  listeners.forEach((listener) => listener());
}

export function useWebGameOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => webGameOpen,
  );
}

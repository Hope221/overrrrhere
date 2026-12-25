import { useEventListener } from 'expo';
import { RefObject, useEffect, useRef } from 'react';

import Manette from '../../../modules/manette';
import { BUTTON_BITS, EMPTY_PAD, PadState, StreamPlayer } from './player';

// Manette et contrôles tactiles vers le jeu en stream : la console (src/screens/PlayScreen.tsx) et
// Xbox Cloud Gaming (src/cloud/CloudPlayScreen.tsx) envoient le même paquet manette.
// View + Menu ensemble est réservé à l'app (menu du jeu en cours, carte de boutons commune).

const COMBO_WINDOW = 120; // ms : View et Menu sont retenus ce temps pour détecter View + Menu

export type StreamPad = {
  setBit: (button: keyof typeof BUTTON_BITS, pressed: boolean) => void;
  setTrigger: (trigger: 'LT' | 'RT', value: number) => void;
  setStick: (stick: 'LS' | 'RS', x: number, y: number) => void; // -1 à 1, convention de PadState (bas = +1)
  release: () => void; // tout relâché : le jeu ne doit pas continuer à recevoir un bouton enfoncé
};

// active : le jeu reçoit la manette (stream affiché, pas de menu ni de problème à l'écran).
export function useStreamPad(player: RefObject<StreamPlayer | null>, active: boolean, onMenu: () => void): StreamPad {
  const pad = useRef<PadState>(EMPTY_PAD);
  const held = useRef<{ button: 'View' | 'Menu'; timer: ReturnType<typeof setTimeout> } | null>(null);

  useEffect(
    () => () => {
      if (held.current) clearTimeout(held.current.timer);
    },
    [],
  );

  function send(next: PadState) {
    pad.current = next;
    player.current?.setPad(next);
  }

  function setBit(button: keyof typeof BUTTON_BITS, pressed: boolean) {
    const bit = BUTTON_BITS[button];
    send({ ...pad.current, buttons: pressed ? pad.current.buttons | bit : pad.current.buttons & ~bit });
  }

  function setTrigger(trigger: 'LT' | 'RT', value: number) {
    send({ ...pad.current, [trigger === 'LT' ? 'leftTrigger' : 'rightTrigger']: value });
  }

  function setStick(stick: 'LS' | 'RS', x: number, y: number) {
    if (stick === 'LS') send({ ...pad.current, leftX: x, leftY: y });
    else send({ ...pad.current, rightX: x, rightY: y });
  }

  function release() {
    send(EMPTY_PAD);
  }

  useEventListener(Manette, 'onButton', (event) => {
    if (!active || event.button === 'LT' || event.button === 'RT') return;

    // View + Menu : réservé à l'app. Chacun est retenu 120 ms pour voir si l'autre suit.
    if (event.button === 'View' || event.button === 'Menu') {
      const button = event.button;
      if (event.pressed) {
        if (held.current && held.current.button !== button) {
          clearTimeout(held.current.timer);
          held.current = null;
          onMenu();
          return;
        }
        held.current = {
          button,
          timer: setTimeout(() => {
            held.current = null;
            setBit(button, true);
          }, COMBO_WINDOW),
        };
      } else if (held.current?.button === button) {
        // Appui bref : on transmet quand même l'appui, puis le relâchement.
        clearTimeout(held.current.timer);
        held.current = null;
        setBit(button, true);
        setTimeout(() => setBit(button, false), 50);
      } else {
        setBit(button, false);
      }
      return;
    }

    setBit(event.button, event.pressed);
  });

  useEventListener(Manette, 'onStick', (event) => {
    if (!active) return;
    // GameController : haut = +1 ; PadState suit la convention du navigateur (haut = -1).
    setStick(event.stick, event.x, -event.y);
  });

  useEventListener(Manette, 'onTrigger', (event) => {
    if (!active) return;
    setTrigger(event.trigger, event.value);
  });

  return { setBit, setTrigger, setStick, release };
}

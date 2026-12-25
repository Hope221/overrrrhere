import { useEventListener } from 'expo';
import { BlurView } from 'expo-blur';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

import Manette from '../../modules/manette';
import { LaunchIssue } from '../screens/LaunchIssue';
import { Action, StreamPanel } from '../screens/PlayScreen';
import { setWebGameOpen } from '../touch';
import { HomeIcon, Logo, PlayIcon } from '../ui/icons';
import { useInput } from '../ui/input';
import { colors } from '../ui/theme';
import { GFN_PAGE_JS, GFN_URL, SAFARI_SUFFIX, SIGNED_IN_MESSAGE, pauseScript, rememberGfnSignIn } from './gfn';

// GeForce NOW en jeu (maquette « overrrrhere · Cloud », GfnPlay) : la page de NVIDIA prend tout l'écran.
// Seule la pastille au logo, en haut au centre, est à nous ; View + Menu ouvre aussi notre menu.
// B et tous les autres boutons restent au jeu : la page lit elle-même la manette.

type Props = {
  onExit: () => void; // « Back to launcher » : retour à l'écran d'où GeForce NOW a été ouvert
  onRetro: () => void; // hors ligne : « Go to Retro »
};

export function GfnScreen({ onExit, onRetro }: Props) {
  const web = useRef<WebView>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [panel, setPanel] = useState<number | null>(null); // ligne choisie du menu, null = fermé
  const [startedAt] = useState(() => Date.now());
  const held = useRef(new Set<string>()); // View et Menu enfoncés en ce moment

  useKeepAwake(); // la manette ne garde pas l'écran allumé

  // Pas de « Connect your controller » par-dessus : NVIDIA a ses propres contrôles tactiles.
  useEffect(() => {
    setWebGameOpen(true);
    return () => setWebGameOpen(false);
  }, []);

  function openPanel() {
    if (panel !== null) return;
    held.current.clear();
    web.current?.injectJavaScript(pauseScript(true)); // la page reçoit une manette au repos
    setPanel(0);
  }

  function closePanel() {
    web.current?.injectJavaScript(pauseScript(false)); // la vraie manette revient une fois les boutons relâchés
    setPanel(null);
  }

  // View + Menu ensemble : notre menu (carte de boutons commune).
  useEventListener(Manette, 'onButton', (event) => {
    if (event.button !== 'View' && event.button !== 'Menu') return;
    if (!event.pressed) {
      held.current.delete(event.button);
      return;
    }
    held.current.add(event.button);
    if (held.current.has('View') && held.current.has('Menu') && !failed) openPanel();
  });

  const actions: Action[] = [
    { label: 'Resume', Icon: PlayIcon, run: closePanel },
    { label: 'Back to launcher', Icon: HomeIcon, run: onExit },
  ];

  // Toujours inscrit, pour que rien ne réagisse derrière (Home, sons de l'interface) pendant que NVIDIA a la manette.
  // Menu ouvert : haut / bas, A, B = reprendre.
  useInput(
    (button) => {
      if (panel === null) return;
      if (button === 'Up') setPanel(Math.max(0, panel - 1));
      if (button === 'Down') setPanel(Math.min(actions.length - 1, panel + 1));
      if (button === 'A') actions[panel].run();
      if (button === 'B') closePanel();
    },
    true,
    { silent: panel === null },
  );

  function onMessage(event: WebViewMessageEvent) {
    if (event.nativeEvent.data === SIGNED_IN_MESSAGE) rememberGfnSignIn();
  }

  return (
    <View style={styles.screen}>
      {!failed && (
        <WebView
          ref={web}
          source={{ uri: GFN_URL }}
          style={styles.web}
          containerStyle={styles.web}
          applicationNameForUserAgent={SAFARI_SUFFIX}
          injectedJavaScriptBeforeContentLoaded={GFN_PAGE_JS}
          injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
          onMessage={onMessage}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          javaScriptCanOpenWindowsAutomatically
          setSupportMultipleWindows={false} // fenêtres de connexion (NVIDIA, Google, Apple…) ouvertes dans la même vue
          allowsLinkPreview={false}
          mediaCapturePermissionGrantType="deny" // micro et caméra : toujours refusés, l'app ne s'en sert jamais
          bounces={false}
          contentInsetAdjustmentBehavior="never"
          onLoadEnd={() => setLoading(false)}
          onError={(event) => {
            console.warn('[gfn] erreur de chargement :', event.nativeEvent.description);
            setPanel(null);
            setFailed(true);
          }}
          onContentProcessDidTerminate={() => web.current?.reload()} // page arrêtée par iOS (mémoire) : on la relance
        />
      )}

      {loading && !failed && (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={colors.white} />
        </View>
      )}

      {/* Pastille au logo : seule chose à nous par-dessus la page (50 × 30, opacité 0,8). */}
      {panel === null && !failed && (
        <Pressable onPress={openPanel} hitSlop={10} accessibilityLabel="Open the overrrrhere menu" style={styles.pill}>
          <View style={styles.pillGlass}>
            <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(22,22,26,0.55)' }]} />
            <Logo size={18} />
          </View>
        </Pressable>
      )}

      {panel !== null && (
        <StreamPanel
          title="GeForce NOW"
          startedAt={startedAt}
          actions={actions}
          selected={panel}
          onSelect={setPanel}
          notes={["Inside NVIDIA's player", 'Leaving closes GeForce NOW']}
        />
      )}

      {/* La page ne se charge pas (le plus souvent : pas d'internet). Message de l'app, jamais l'erreur technique. */}
      {failed && (
        <LaunchIssue
          issue="noInternet"
          onPrimary={onRetro}
          onSecondary={onExit}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#000000',
  },
  web: {
    flex: 1,
    backgroundColor: '#000000',
  },
  loading: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    position: 'absolute',
    top: 8,
    left: '50%',
    marginLeft: -25,
    width: 50,
    height: 30,
    borderRadius: 999,
    opacity: 0.8,
    boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
  },
  pillGlass: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

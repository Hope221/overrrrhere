import { BlurView } from 'expo-blur';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, Text, View } from 'react-native';
import { RTCView } from 'react-native-webrtc';

import { playReadyChime, rumble } from '../feedback';
import { useSettings } from '../settings';
import { setSessionTouchMode, setWebGameOpen, useTouchControlsVisible, useTouchMode } from '../touch';
import { ButtonHint } from '../ui/components';
import { useController } from '../ui/device';
import { HomeIcon, PlayIcon, SwitchIcon, TouchMenuIcon } from '../ui/icons';
import { useInput } from '../ui/input';
import { colors, fonts, layout } from '../ui/theme';
import { SignedOutError } from '../xbox/auth';
import { StreamPlayer } from '../xbox/stream/player';
import { SessionFailedError, SessionRequestError, StreamSession } from '../xbox/stream/session';
import { useStreamPad } from '../xbox/stream/usePad';
import { LaunchIssue } from '../screens/LaunchIssue';
import { NoController } from '../screens/NoController';
import { Checks, LowBatteryPill, STREAM_DIAG, Spinner, StepRow, StreamPanel, TOUCH_MODES } from '../screens/PlayScreen';
import { TouchStream } from '../screens/TouchStream';
import { CloudMessage, MessageIcon } from './CloudMessage';
import { CloudGame, NoCloudError, getCloudToken } from './xcloud';

// Jouer à un jeu Xbox Cloud Gaming (maquette « overrrrhere · Cloud » : CloudLaunch, CloudStream, CloudBusy,
// CloudOutOfTime). Le même lecteur et la même manette que le stream de la console (PlayScreen), seule la
// session change : un serveur de Microsoft au lieu de la Xbox, avec parfois une file d'attente.
// Affiché par-dessus Home (comme GeForce NOW) : B annule le lancement, View + Menu ou la pastille au logo
// ouvrent le menu du jeu.

type Step = 'server' | 'queue' | 'connect' | 'playing';

// Problèmes propres au cloud (signedOut : l'écran « Sign in again » du stream de la console).
type Issue = 'busy' | 'outOfTime' | 'noPlan' | 'failed' | 'dropped' | 'signedOut';

type Props = {
  game: CloudGame;
  onExit: () => void; // Back to launcher, Cancel, Go back
  onSwitchGame: () => void; // page Cloud
  onSignIn: () => void;
  onGfn: () => void; // « GeForce NOW » des écrans sans cloud
};

export function CloudPlayScreen({ game, onExit, onSwitchGame, onSignIn, onGfn }: Props) {
  const [step, setStep] = useState<Step>('server');
  const [queued, setQueued] = useState(false); // Microsoft a fait patienter : la ligne « Waiting in line » reste
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [diag, setDiag] = useState<string | null>(null); // vraie raison de l'échec, builds de test seulement
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const player = useRef<StreamPlayer | null>(null);
  const session = useRef<StreamSession | null>(null);
  const wasPlaying = useRef(false);
  const overlay = useRef(new Animated.Value(1)).current;
  const touchMode = useTouchMode();
  const touchVisible = useTouchControlsVisible();
  const controller = useController();

  useKeepAwake();

  // Le jeu s'affiche par-dessus Home : l'écran « Connect your controller » de l'app reste caché (Root.tsx),
  // celui de ce jeu prend le relais. Le choix « Touch controls » du menu ne vaut que pour cette partie.
  useEffect(() => {
    setWebGameOpen(true);
    return () => {
      setWebGameOpen(false);
      setSessionTouchMode(null);
    };
  }, []);

  // ---------- Session, file d'attente, connexion ----------
  useEffect(() => {
    let cancelled = false;
    const p = new StreamPlayer();
    player.current = p;
    setIssue(null);
    setDiag(null);
    setPanel(null);
    setVideoUrl(null);
    setStep('server');
    setQueued(false);
    setWaitSeconds(null);

    let stage = 'Jeton cloud';
    let connected = false;
    let over = false;
    const fail = (reason: Issue, detail: string) => {
      if (cancelled) return;
      over = true;
      setPanel(null);
      setDiag((d) => d ?? detail);
      setIssue(reason);
    };

    p.onVideo = (stream) => setVideoUrl(stream.toURL());
    p.onRumble = rumble;
    p.onEnded = () => fail('dropped', 'Microsoft a coupé le stream (serverInitiatedDisconnect)');
    p.onConnectionState = (state) => {
      if (state === 'connected') {
        connected = true;
        if (!wasPlaying.current) playReadyChime();
        wasPlaying.current = true;
        session.current?.startKeepalive();
        setStartedAt((t) => t ?? Date.now());
        setStep('playing');
      }
      if (state === 'failed') fail(wasPlaying.current ? 'dropped' : 'failed', connected ? 'Connexion perdue pendant le jeu' : 'Session créée, connexion impossible');
    };

    // iPhone verrouillé ou autre app : iOS suspend l'app ; la session est fermée tout de suite
    // (une session cloud ouverte compte les heures de jeu).
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'background' || !session.current) return;
      session.current.stop();
      session.current = null;
      fail(wasPlaying.current ? 'dropped' : 'failed', 'App passée en arrière-plan : session fermée');
    });

    (async () => {
      try {
        const token = await getCloudToken();
        if (cancelled) return;
        stage = 'Ouverture de la session';
        const s = await StreamSession.open('cloud', token, { titleId: game.titleId });
        session.current = s;
        if (cancelled || over) {
          s.stop();
          return;
        }
        stage = 'Attente du serveur';
        await s.waitUntilReady(({ state, waitSeconds: wait }) => {
          if (cancelled) return;
          if (state === 'WaitingForResources') {
            setQueued(true);
            setWaitSeconds(wait);
            setStep('queue');
          } else if (state) {
            setStep('connect');
          }
        });
        if (cancelled) return;
        setStep('connect');
        stage = 'Échange vidéo';
        await p.setAnswer(await s.exchangeSdp(await p.createOffer()));
        stage = 'Échange des adresses';
        await p.addRemoteCandidates(await s.exchangeIce(await p.getLocalCandidates()));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.warn('[CloudPlay] échec :', message);
        fail(issueFor(e, wasPlaying.current), `${stage} · ${message}`);
      }
    })();

    return () => {
      cancelled = true;
      appState.remove();
      p.destroy();
      session.current?.stop(); // « Leaving ends the cloud session »
      session.current = null;
    };
  }, [game.titleId, attempt]);

  // L'écran de lancement s'efface (250 ms) quand l'image arrive.
  useEffect(() => {
    Animated.timing(overlay, { toValue: step === 'playing' ? 0 : 1, duration: 250, useNativeDriver: true }).start();
  }, [step, overlay]);

  // ---------- Manette vers le jeu (la même que pour la console) ----------
  const playing = step === 'playing' && !issue && panel === null;
  const { setBit, setTrigger, setStick, release } = useStreamPad(player, playing, openPanel);

  function openPanel() {
    release();
    setPanel(0);
  }

  // ---------- Menu du jeu (maquette CloudStream) ----------
  const actions = [
    { label: 'Resume', Icon: PlayIcon, run: () => setPanel(null) },
    { label: 'Switch game', Icon: SwitchIcon, run: onSwitchGame },
    {
      label: 'Touch controls',
      Icon: TouchMenuIcon,
      value: touchMode,
      run: () => setSessionTouchMode(TOUCH_MODES[(TOUCH_MODES.indexOf(touchMode) + 1) % TOUCH_MODES.length]),
    },
    { label: 'Back to launcher', Icon: HomeIcon, run: onExit },
  ];

  useInput(
    (button) => {
      if (panel === null) return;
      if (button === 'Up') setPanel(Math.max(0, panel - 1));
      if (button === 'Down') setPanel(Math.min(actions.length - 1, panel + 1));
      if (button === 'A') actions[panel].run();
      if (button === 'B') setPanel(null);
    },
    panel !== null,
  );

  // Lancement : B = annuler.
  useInput((button) => {
    if (button === 'B') onExit();
  }, step !== 'playing' && !issue);

  const retry = () => setAttempt((n) => n + 1);

  return (
    <View style={styles.screen}>
      {videoUrl && <RTCView streamURL={videoUrl} objectFit="contain" style={StyleSheet.absoluteFill} />}

      {step === 'playing' && !issue && <LowBatteryPill />}

      {playing && touchVisible && <TouchStream onButton={setBit} onTrigger={setTrigger} onStick={setStick} onMenu={openPanel} />}

      {panel !== null && (
        <StreamPanel
          title={game.name}
          consoleName="Xbox Cloud"
          startedAt={startedAt}
          actions={actions}
          selected={panel}
          onSelect={setPanel}
          notes={['Leaving ends the cloud session']}
        />
      )}

      <Animated.View style={[StyleSheet.absoluteFill, { opacity: overlay }]} pointerEvents={step === 'playing' ? 'none' : 'auto'}>
        <LaunchView game={game} step={step} queued={queued} waitSeconds={waitSeconds} onCancel={onExit} />
      </Animated.View>

      {issue === 'signedOut' && <LaunchIssue issue="signedOut" backdrop={<GameBackdrop game={game} />} onPrimary={onSignIn} detail={STREAM_DIAG ? diag : null} />}
      {issue && issue !== 'signedOut' && (
        <CloudIssueView issue={issue} game={game} detail={STREAM_DIAG ? diag : null} onRetry={retry} onExit={onExit} onGfn={onGfn} />
      )}

      {/* Sans manette ni contrôles tactiles (réglés sur Off) : « Connect your controller », comme pour la console. */}
      {!controller.connected && !touchVisible && panel === null && !issue && <NoController onContinueWithTouch={() => setSessionTouchMode('On')} />}
    </View>
  );
}

// Ce que Microsoft a répondu, traduit en problème affiché. Les codes d'erreur du cloud ne sont documentés nulle part :
// on reconnaît les mots de la réponse (le détail reste dans les journaux et, en test, sur l'écran).
function issueFor(e: unknown, wasPlaying: boolean): Issue {
  if (e instanceof SignedOutError) return 'signedOut';
  if (e instanceof NoCloudError) return 'noPlan';
  const text = e instanceof SessionFailedError ? e.details : e instanceof SessionRequestError ? `${e.status} ${e.body}` : '';
  if (/quota|hour|minute|timelimit|time limit|playtime|exhausted|exceeded/i.test(text)) return 'outOfTime';
  if (/capacity|resource|unavailable|busy|full|overload/i.test(text)) return 'busy';
  if (/entitle|subscription|notowned|not owned|purchase/i.test(text)) return 'noPlan';
  return wasPlaying ? 'dropped' : 'failed';
}

// ---------- Lancement (maquette CloudLaunch) ----------

function LaunchView({ game, step, queued, waitSeconds, onCancel }: { game: CloudGame; step: Step; queued: boolean; waitSeconds: number | null; onCancel: () => void }) {
  const { reduceMotion } = useSettings();
  const zoom = useRef(new Animated.Value(reduceMotion ? 1 : 1.08)).current;
  useEffect(() => {
    Animated.timing(zoom, { toValue: 1, duration: 1400, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [zoom]);

  const order: Step[] = ['server', 'queue', 'connect', 'playing'];
  const status = (s: Step) => (order.indexOf(step) > order.indexOf(s) ? 'done' : step === s ? 'active' : 'pending');

  return (
    <View style={styles.launch}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: zoom }] }]}>
        <GameBackdrop game={game} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,8,10,0.28)' }]} />
      <View style={[StyleSheet.absoluteFill, styles.launchShadeBottom]} />
      <View style={styles.launchShadeTop} />

      <Checks />

      <View style={styles.launchContent}>
        <View style={styles.launchText}>
          <Text style={styles.launchTitle} numberOfLines={2}>
            {game.name}
          </Text>
          <Text style={styles.launchSubtitle}>Starting in the cloud</Text>
          <View style={styles.steps}>
            <StepRow label={status('server') === 'active' ? 'Finding a server' : 'Server found'} status={status('server')} />
            {queued && (status('queue') === 'active' ? <QueueRow waitSeconds={waitSeconds} /> : <StepRow label="Waiting in line" status="done" />)}
            <StepRow label="Connecting the stream" status={status('connect')} />
          </View>
        </View>
        <ButtonHint glyph="B" label="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}

// « Waiting in line » : la file d'attente de Microsoft, avec son estimation quand elle est donnée.
// (La maquette montrait aussi « 3 ahead of you » : Microsoft ne donne pas la place dans la file, seulement le temps.)
function QueueRow({ waitSeconds }: { waitSeconds: number | null }) {
  const estimate = waitSeconds === null ? null : waitSeconds < 60 ? 'Less than 1 min' : `About ${Math.round(waitSeconds / 60)} min`;
  return (
    <View style={styles.queue}>
      <Spinner />
      <View style={styles.queueText}>
        <Text style={styles.queueLabel}>Waiting in line</Text>
        <View style={styles.queueDots}>
          {[0, 1, 2].map((i) => (
            <PulseDot key={i} delay={i * 200} />
          ))}
          <View style={styles.queueRing} />
          {estimate && <Text style={styles.queueEstimate}>{estimate}</Text>}
        </View>
      </View>
    </View>
  );
}

// Point qui s'allume et s'éteint (1,8 s), décalé de 0,2 s du précédent ; fixe avec Reduce motion.
function PulseDot({ delay }: { delay: number }) {
  const { reduceMotion } = useSettings();
  const opacity = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const half = { duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true };
    const loop = Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(opacity, { ...half, toValue: 1 }), Animated.timing(opacity, { ...half, toValue: 0.35 })]));
    loop.start();
    return () => loop.stop();
  }, [reduceMotion]);
  return <Animated.View style={[styles.queueDot, { opacity }]} />;
}

function GameBackdrop({ game }: { game: CloudGame }) {
  if (!game.background) return <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.ink }]} />;
  return <Image source={{ uri: game.background }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
}

// ---------- Problèmes (maquette CloudBusy, CloudOutOfTime ; les autres sur le même modèle) ----------

const ISSUES: Record<Exclude<Issue, 'signedOut'>, { icon: MessageIcon; title: string; text: (game: CloudGame) => string }> = {
  busy: { icon: 'busy', title: 'The cloud is full right now', text: (g) => `Microsoft has no free server for ${g.name}. Try again in a few minutes.` },
  outOfTime: { icon: 'time', title: 'No cloud time left this month', text: () => 'Your hours come back next month. Your Xbox and retro games still work.' },
  noPlan: { icon: 'noCloud', title: 'No cloud gaming on this account', text: () => 'Cloud hours come with Game Pass. Your Xbox and GeForce NOW still work.' },
  failed: { icon: 'busy', title: "Couldn't start in the cloud", text: () => "Microsoft didn't start the game. Try again in a few minutes." },
  dropped: { icon: 'cloud', title: 'The stream dropped', text: () => 'The connection to the cloud was lost.' },
};

function CloudIssueView(props: { issue: Exclude<Issue, 'signedOut'>; game: CloudGame; detail: string | null; onRetry: () => void; onExit: () => void; onGfn: () => void }) {
  const { issue, game, onRetry, onExit, onGfn } = props;
  const content = ISSUES[issue];
  const buttons =
    issue === 'outOfTime'
      ? { primary: { glyph: 'A', label: 'Go back', onPress: onExit }, secondary: { glyph: 'X', label: 'GeForce NOW', onPress: onGfn } }
      : issue === 'noPlan'
        ? { primary: { glyph: 'A', label: 'Go to GeForce NOW', onPress: onGfn }, secondary: { glyph: 'B', label: 'Go back', onPress: onExit } }
        : issue === 'dropped'
          ? { primary: { glyph: 'A', label: 'Reconnect', onPress: onRetry }, secondary: { glyph: 'B', label: 'Back to launcher', onPress: onExit } }
          : { primary: { glyph: 'A', label: 'Try again', onPress: onRetry }, secondary: { glyph: 'B', label: 'Go back', onPress: onExit } };

  useInput((button) => {
    if (button === 'A') buttons.primary.onPress();
    if (button === buttons.secondary.glyph) buttons.secondary.onPress();
    if (button === 'B' && buttons.secondary.glyph !== 'B') onExit();
  });

  return (
    <View style={StyleSheet.absoluteFill}>
      <GameBackdrop game={game} />
      <BlurView intensity={80} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,8,10,0.7)' }]} />
      <CloudMessage icon={content.icon} title={content.title} text={content.text(game)} primary={buttons.primary} secondary={buttons.secondary} />
      {props.detail && (
        <Text style={styles.detail} numberOfLines={3}>
          {props.detail}
        </Text>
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
  launch: {
    flex: 1,
    backgroundColor: colors.ink,
    overflow: 'hidden',
  },
  launchShadeBottom: {
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(8,8,10,0.94) 0%, rgba(8,8,10,0.45) 42%, rgba(8,8,10,0) 64%)',
  },
  launchShadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 70,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(8,8,10,0.6) 0%, rgba(8,8,10,0) 100%)',
  },
  launchContent: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    paddingTop: 18,
    paddingBottom: 26,
    paddingHorizontal: layout.sideMargin,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  launchText: {
    width: 420,
  },
  launchTitle: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.28,
  },
  launchSubtitle: {
    marginTop: 4,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  steps: {
    marginTop: 14,
    gap: 8,
  },
  queue: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  queueText: {
    gap: 6,
  },
  queueLabel: {
    color: colors.white,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  queueDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  queueDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  queueRing: {
    width: 10,
    height: 10,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.white,
  },
  queueEstimate: {
    marginLeft: 6,
    color: 'rgba(255,255,255,0.6)',
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  detail: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    bottom: 10,
    color: 'rgba(255,255,255,0.45)',
    fontFamily: fonts.regular,
    fontSize: 11,
    textAlign: 'center',
  },
});

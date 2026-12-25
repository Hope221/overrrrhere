import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, LayoutAnimation, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BlurView } from 'expo-blur';

import { humanError, isNetworkError } from '../errors';
import { playStartupMelody } from '../feedback';
import { useFocusColor, useSettings } from '../settings';
import { CartridgeIcon, SparkleIcon } from '../ui/icons';
import { TopBar } from '../ui/TopBar';
import { MenuHint, PrimaryButton, TonalButton } from '../ui/components';
import { useOnline } from '../ui/device';
import { useInput } from '../ui/input';
import { colors, focusRing, fonts, layout } from '../ui/theme';
import { Profile, SignedOutError, getProfile } from '../xbox/auth';
import { getXboxCache, saveXboxCache } from '../xbox/cache';
import { XboxConsole, getConsoles, turnOff } from '../xbox/consoles';
import { InstalledGame, getInstalledGames } from '../xbox/games';
import { formatLastPlayed } from '../xbox/history';
import { formatDuration, usePlaytimeMinutes, xboxKey } from '../playtime';
import { RetroGame, SlotId, cancelDownload, fetchMissingBoxes, fetchMissingCovers, hasAutoSave, useRetroLibrary } from '../retro/library';
import { systemById } from '../retro/systems';
import { GameDetailsScreen } from './GameDetailsScreen';
import { LaunchIssue } from './LaunchIssue';
import { initPinned, retroArt, retroPoster, useTiles, withArt } from '../tiles';
import { PosterArt } from '../ui/PosterArt';
import { RetroDetailsScreen } from './retro/RetroDetailsScreen';
import { RetroLibraryScreen, RetroTileArt } from './retro/RetroLibraryScreen';
import { ControllerTestScreen } from './ControllerTestScreen';
import { LibraryScreen } from './LibraryScreen';
import type { PlayTarget } from './PlayScreen';
import { QuickMenu, QuickMenuAction } from './QuickMenu';
import { LicensesScreen } from './LicensesScreen';
import { Section, SettingsScreen } from './SettingsScreen';
import { TileEditorScreen } from './TileEditorScreen';
import { SuccesScreen } from '../succes/entry'; // Module Succès (perso, voir src/succes/README.md)
import { cloud } from '../cloud/entry'; // Cloud, selon EXPO_PUBLIC_CLOUD_TEST (src/cloud/entry.ts)
import type { CloudGame, CloudTab } from '../cloud/module'; // types seulement : rien n'est chargé en production

// Panneaux affichés par-dessus Home (qui reste chargé derrière, flouté).
type Overlay =
  | null
  | { name: 'menu'; item?: QuickMenuAction } // item : élément à resélectionner au retour
  | { name: 'settings'; section: Section }
  | { name: 'test' }
  | { name: 'licenses' }
  | { name: 'library'; titleId?: number }
  | { name: 'retro' }
  | { name: 'retroDetails'; gameId: string }
  | { name: 'details'; game: InstalledGame }
  | { name: 'editor'; game: InstalledGame; from: 'library' | 'details' }
  | { name: 'noInternet' } // LaunchIssue « No internet » (mise à jour du 29/09)
  | { name: 'achievements' } // Module Succès
  | { name: 'cloud'; tab?: CloudTab } // page Cloud (src/cloud/CloudScreen.tsx) ; tab : onglet à rouvrir
  | { name: 'gfn'; from: 'home' | 'cloud' } // GeForce NOW en jeu ; from : où revenir avec « Back to launcher »
  | { name: 'cloudPlay'; game: CloudGame; from: 'home' | 'cloud' } // jeu Xbox Cloud Gaming en cours
  | { name: 'cloudDetails'; game: CloudGame }; // Details d'un jeu Xbox Cloud épinglé

// Écran Home (design/ecrans/Main.dc.html) : barre du haut, rangée de tuiles, fond du jeu sélectionné,
// titre, infos, bouton principal. A ouvre l'écran Launch (PlayScreen).

export type Tile =
  | { kind: 'game'; key: string; game: InstalledGame }
  | { kind: 'retroGame'; key: string; game: RetroGame }
  | { kind: 'home'; key: string }
  | { kind: 'retro'; key: string } // bibliothèque rétro (icône cartouche)
  | { kind: 'cloud'; key: string } // page Cloud (maquette « overrrrhere · Cloud » du 27/11/2026)
  | { kind: 'gfn'; key: string } // GeForce NOW épinglé
  | { kind: 'cloudGame'; key: string; game: CloudGame } // jeu Xbox Cloud Gaming épinglé (étiquette CLOUD)
  | { kind: 'library'; key: string };


// Settings › Tiles › Home layout (maquette « Accueil en jaquettes », validée le 31/10/2026).
// Classic : tuiles 16:9 ; Shelf : affiches 2:3, même place. lead : tuiles gardées visibles à gauche de la sélection.
const ROW = {
  Classic: { width: 128, height: 72, selectedWidth: 160, selectedHeight: 90, gap: 14, lead: 2 },
  Shelf: { width: 108, height: 162, selectedWidth: 130, selectedHeight: 195, gap: 14, lead: 1 },
  // Cinema : affiches plus petites ; deux gardées visibles à gauche, comme en Classic (test du 26/11/2026).
  Cinema: { width: 78, height: 117, selectedWidth: 96, selectedHeight: 144, gap: 12, lead: 2 },
};
const CINEMA_LIFT = 6; // affiche sélectionnée soulevée
// Affiches : léger rebond (la maquette : 300 ms, courbe qui dépasse un peu).
const POSTER_MOTION = { duration: 300, update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 } };

// Hors ligne (Main.dc.html, Tweak « offline ») : ces tuiles ont besoin de la Xbox, donc d'internet.
const needsXbox = (tile: Tile | undefined) => tile?.kind === 'game' || tile?.kind === 'home' || tile?.kind === 'library';
// Cloud et GeForce NOW : internet aussi, mais pas Xbox Live (GeForce NOW passe par NVIDIA).
const needsCloud = (tile: Tile | undefined) => tile?.kind === 'cloud' || tile?.kind === 'gfn' || tile?.kind === 'cloudGame';
// Jeux Xbox Cloud gardés sur l'iPhone (src/cloud/xcloud.ts) ; null quand le cloud est éteint.
const useCloudLibrary = cloud ? cloud.useCloudLibrary : () => null;
const OFFLINE_META = "You're offline · Retro games still work";

type Props = {
  onPlay: (target: PlayTarget) => void;
  onChangeConsole: () => void;
  onShowWelcome: () => void;
  onPlayRetro: (gameId: string, slot: SlotId | null, fromLibrary: boolean) => void;
  initialOverlay?: 'retro'; // retour d'un jeu rétro lancé depuis la bibliothèque
  onSignOut: () => void;
  onReset: () => void;
  onSignIn: () => void; // sans compte Microsoft : Console home et All games ouvrent Sign in
};

export function HomeScreen({ onPlay, onChangeConsole, onShowWelcome, onSignOut, onReset, onSignIn, onPlayRetro, initialOverlay }: Props) {
  const settings = useSettings();
  const tileState = useTiles();
  const retro = useRetroLibrary();
  const cloudLibrary = useCloudLibrary()?.library ?? null;
  const online = useOnline();
  // Dernières données Xbox gardées sur l'iPhone : affichées tout de suite, puis rafraîchies si internet répond.
  const [profile, setProfile] = useState<Profile | null>(() => getXboxCache()?.profile ?? null);
  const [xbox, setXbox] = useState<XboxConsole | null>(() => getXboxCache()?.console ?? null);
  const [games, setGames] = useState<InstalledGame[] | null>(() => getXboxCache()?.games ?? null);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false); // Xbox Live injoignable alors que l'iPhone se croit en ligne
  const [signedOut, setSignedOut] = useState(false); // « Continue without Xbox » : pas de compte Microsoft
  const offline = !online || unreachable;
  const [overlay, setOverlay] = useState<Overlay>(initialOverlay === 'retro' ? { name: 'retro' } : null);
  const [homeReady, setHomeReady] = useState(false); // notice « Your home is ready » (premier lancement)
  const row = useRef<ScrollView>(null);
  // Settings, Manage tiles ou Controller ouverts depuis le menu : B y revient (demandé le 29/09).
  const fromMenu = useRef<QuickMenuAction | null>(null);

  // Revenu sur Home par un autre chemin (Manage ROMs…) : l'origine « menu » est oubliée.
  useEffect(() => {
    if (overlay === null) fromMenu.current = null;
  }, [overlay]);

  // Ferme le panneau : retour au menu s'il a été ouvert depuis le menu, sinon à Home.
  function closeOverlay() {
    const item = fromMenu.current;
    fromMenu.current = null;
    setOverlay(item ? { name: 'menu', item } : null);
  }

  // Mélodie de démarrage, une fois par ouverture de l'app, à l'apparition du launcher.
  useEffect(() => {
    playStartupMelody();
  }, []);

  // Rechargé quand internet revient.
  useEffect(() => {
    if (!online) {
      setGames((g) => g ?? []); // rien de gardé : seulement le rétro
      return;
    }
    fetchMissingCovers(); // jaquettes rétro manquantes, en arrière-plan
    let cancelled = false;
    getProfile()
      .then((p) => {
        if (cancelled) return;
        setProfile(p);
        saveXboxCache({ profile: p });
      })
      .catch(() => {});
    (async () => {
      try {
        const consoles = await getConsoles();
        // La console choisie dans « Choose your console » (sinon la première du compte).
        const chosen = consoles.find((c) => c.id === settings.consoleId) ?? consoles[0] ?? null;
        if (cancelled) return;
        setXbox(chosen);
        const list = chosen ? await getInstalledGames(chosen.id) : [];
        if (cancelled) return;
        setGames(list);
        setError(null);
        setUnreachable(false);
        setSignedOut(false);
        saveXboxCache({ console: chosen, games: list });
      } catch (e) {
        if (cancelled) return;
        if (e instanceof SignedOutError) setSignedOut(true);
        else if (isNetworkError(e)) setUnreachable(true);
        else setError(humanError(e, "Couldn't reach your Xbox right now.", 'Home'));
        setGames((g) => g ?? []);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [settings.consoleId, online]);

  // Shelf : boîtes des jeux rétro (tuiles verticales), en arrière-plan ; aussi pour les jeux ajoutés ensuite.
  useEffect(() => {
    if (online && settings.homeLayout !== 'Classic') fetchMissingBoxes();
  }, [online, settings.homeLayout, retro.games.length]);

  // Premier lancement (ou après « Reset ») : épinglage automatique selon le réglage Auto-pin,
  // annoncé par la notice « Your home is ready » (Main.dc.html, firstRun).
  useEffect(() => {
    if (games?.length && tileState.pinned === null) {
      initPinned(games, settings.autoPin);
      if (settings.autoPin) setHomeReady(true);
    }
  }, [games, tileState.pinned, settings.autoPin]);

  useEffect(() => {
    if (!homeReady) return;
    const timer = setTimeout(() => setHomeReady(false), 8000);
    return () => clearTimeout(timer);
  }, [homeReady]);

  // Jeux épinglés dans l'ordre de Home : Xbox (titleId) et rétro (identifiant texte) mélangés.
  const pinned: Tile[] = (tileState.pinned ?? []).flatMap((id): Tile[] => {
    if (cloud && id === cloud.GFN_PIN) return [{ kind: 'gfn', key: id }];
    if (cloud && cloud.isCloudPin(id)) {
      const game = cloudLibrary ? cloud.cloudGameForPin(id, cloudLibrary) : null;
      return game ? [{ kind: 'cloudGame', key: id, game }] : [];
    }
    if (typeof id === 'string') {
      const game = retro.games.find((g) => g.id === id);
      return game ? [{ kind: 'retroGame', key: id, game }] : [];
    }
    const game = games?.find((g) => g.titleId === id);
    return game ? [{ kind: 'game', key: String(id), game: withArt(game, tileState) }] : [];
  });
  const tiles: Tile[] = [
    ...pinned,
    ...(settings.consoleTile ? [{ kind: 'home' as const, key: 'home' }] : []),
    ...(cloud ? [{ kind: 'cloud' as const, key: 'cloud' }] : []), // entre Console home et Retro
    { kind: 'retro', key: 'retro' },
    { kind: 'library', key: 'library' },
  ];
  const current = tiles[Math.min(selected, tiles.length - 1)];
  // Titre, infos et boutons : mis à jour au rendu qui suit le changement de tuile, hors de l'animation de la rangée.
  // Sinon LayoutAnimation animait aussi la largeur du titre et le nouveau nom, dessiné dans l'ancienne largeur,
  // se coupait un instant à la fin (le « VI » de GTA VI, vu sur la télé le 28/11/2026). Une image plus tard : invisible.
  const [shownIndex, setShownIndex] = useState(selected);
  useEffect(() => {
    setShownIndex(selected);
  }, [selected]);
  const shown = tiles[Math.min(shownIndex, tiles.length - 1)];
  const special: SpecialInfo = {
    consoleName: xbox?.name ?? null,
    retroGames: [...retro.games].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)), // derniers joués en tête de l'éventail
    xboxPosters: (games ?? []).flatMap((g) => withArt(g, tileState).poster ?? []).slice(0, 4),
    gamesCount: games?.length ?? 0,
    // Tuile Cloud en affiche : les deux jeux cloud joués en dernier (sinon les plus populaires).
    cloudPosters: cloudLibrary
      ? [...cloudLibrary.recent, ...cloudLibrary.popular]
          .flatMap((id) => cloudLibrary.games.find((g) => g.titleId === id)?.poster ?? [])
          .filter((uri, i, all) => all.indexOf(uri) === i)
          .slice(0, 2)
      : [],
  };
  // « Played here » : temps joué via l'app (src/playtime.ts, option A du 26/09).
  const playedHere = usePlaytimeMinutes(
    shown?.kind === 'game' ? xboxKey(shown.game.titleId) : shown?.kind === 'retroGame' ? `retro:${shown.game.id}` : null,
  );
  const cinema = settings.homeLayout === 'Cinema';
  const info = describe(shown, playedHere, settings.showPlayTime, retro.games.length, cinema);
  const tileOffline = (offline && needsXbox(shown)) || (!online && needsCloud(shown));
  const isNew = shown?.kind === 'cloud' && !settings.cloudSeen; // pastille NEW jusqu'à la première visite
  const shownError = offline ? null : error;
  const vertical = settings.homeLayout !== 'Classic'; // Shelf et Cinema : affiches 2:3
  const rowSize = ROW[settings.homeLayout];

  // Cinema : le fond bouge très lentement tant que Home est au premier plan (prototype : 26 s, 4 %).
  const drift = useRef(new Animated.Value(0)).current;
  const drifting = cinema && !settings.reduceMotion && overlay === null;
  useEffect(() => {
    if (!drifting) {
      drift.stopAnimation();
      return;
    }
    const half = { duration: 13000, easing: Easing.inOut(Easing.sin), useNativeDriver: true };
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(drift, { ...half, toValue: 1 }), Animated.timing(drift, { ...half, toValue: 0 })]),
    );
    loop.start();
    return () => loop.stop();
  }, [drifting]);
  const driftStyle = {
    transform: [
      { scale: drift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) },
      { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) },
    ],
  };

  // Game details (lot 2) : depuis Home, à partir d'une tuile de jeu (bouton « Details » ou View).
  // Jeu rétro épinglé : Retro game details (lot 4).
  function openDetails() {
    if (current?.kind === 'retroGame') return setOverlay({ name: 'retroDetails', gameId: current.game.id });
    if (current?.kind === 'cloudGame') return setOverlay({ name: 'cloudDetails', game: current.game });
    if (current?.kind !== 'game') return;
    const game = games?.find((g) => g.titleId === current.game.titleId);
    if (game) setOverlay({ name: 'details', game });
  }

  function select(index: number) {
    const next = Math.max(0, Math.min(tiles.length - 1, index));
    if (next === selected) return;
    if (!settings.reduceMotion) {
      LayoutAnimation.configureNext(settings.homeLayout === 'Classic' ? LayoutAnimation.create(180, 'easeInEaseOut', 'scaleXY') : POSTER_MOTION);
    }
    setSelected(next);
    // Garde la tuile sélectionnée visible, avec deux tuiles (Classic) ou une (Shelf) d'avance à gauche.
    row.current?.scrollTo({ x: rowScroll(next), animated: true });
  }

  function rowScroll(index: number) {
    return Math.max(0, (index - rowSize.lead) * (rowSize.width + rowSize.gap));
  }

  // Mise en page changée (en direct, derrière Settings) : la rangée se recale sur le jeu choisi.
  useEffect(() => {
    row.current?.scrollTo({ x: rowScroll(selected), animated: false });
  }, [settings.homeLayout]);

  function activate(tile: Tile) {
    if (tile.kind === 'retro') return setOverlay({ name: 'retro' });
    if (tile.kind === 'retroGame') return onPlayRetro(tile.game.id, hasAutoSave(tile.game) ? 'auto' : null, false);
    // Cloud et GeForce NOW : internet seulement, pas de compte Microsoft (GeForce NOW a le sien).
    if (tile.kind === 'cloud' || tile.kind === 'gfn') {
      if (!online) return setOverlay({ name: 'noInternet' });
      return setOverlay(tile.kind === 'cloud' ? { name: 'cloud' } : { name: 'gfn', from: 'home' });
    }
    // Jeu Xbox Cloud : internet et un compte Microsoft, pas de console.
    if (tile.kind === 'cloudGame') {
      if (!online) return setOverlay({ name: 'noInternet' });
      if (signedOut) return onSignIn();
      return setOverlay({ name: 'cloudPlay', game: tile.game, from: 'home' });
    }
    // Jeux Xbox, Console home, All games : il faut internet et un compte Microsoft.
    if (offline) return setOverlay({ name: 'noInternet' });
    if (signedOut) return onSignIn();
    if (tile.kind === 'library') return setOverlay({ name: 'library' });
    if (!xbox) return;
    onPlay({ consoleId: xbox.id, consoleName: xbox.name, game: tile.kind === 'game' ? tile.game : null });
  }

  function playFromLibrary(game: InstalledGame) {
    if (offline) return setOverlay({ name: 'noInternet' });
    if (!xbox) return;
    onPlay({ consoleId: xbox.id, consoleName: xbox.name, game: withArt(game, tileState) });
  }

  function onMenuAction(action: QuickMenuAction) {
    if (action === 'settings' || action === 'controller' || action === 'tiles') fromMenu.current = action;
    if (action === 'settings') return setOverlay({ name: 'settings', section: 'Controller' });
    if (action === 'controller') return setOverlay({ name: 'settings', section: 'Controller' });
    if (action === 'sleep' && xbox) {
      if (offline) return setOverlay({ name: 'noInternet' });
      turnOff(xbox.id).catch((e) => setError(humanError(e, "Couldn't put your Xbox to sleep.", 'Home')));
      setXbox({ ...xbox, state: 'asleep', powerState: 'ConnectedStandby' });
    }
    if (action === 'tiles') return setOverlay({ name: 'library' });
    if (action === 'achievements') return setOverlay({ name: 'achievements' }); // Module Succès
    setOverlay(null); // « Home » ferme le menu
  }

  // Désactivé sous un panneau : au retour d'un jeu rétro, Home et la bibliothèque apparaissent ensemble
  // et Home s'inscrirait après elle (donc au-dessus de la pile) et lui volerait B.
  useInput(
    (button) => {
      // Jeu du dossier iCloud en cours de téléchargement (tuile épinglée) : seul B répond, il annule.
      if (retro.download && !retro.download.error) {
        if (button === 'B') cancelDownload();
        return;
      }
      setHomeReady(false); // la notice disparaît au premier geste
      if (button === 'Left') select(selected - 1);
      if (button === 'Right') select(selected + 1);
      if (button === 'A' && current) activate(current);
      if (button === 'View') openDetails(); // carte de boutons commune : View = Details
      if (button === 'Menu') setOverlay({ name: 'menu' });
    },
    overlay === null,
  );

  const tileView = (tile: Tile, i: number, size: { width: number; height: number }) => (
    <TileView
      key={tile.key}
      tile={tile}
      selected={i === selected}
      dimmed={((offline && needsXbox(tile)) || (!online && needsCloud(tile))) && i !== selected}
      cinema={cinema ? (i === selected ? 'lifted' : 'rest') : null}
      vertical={vertical}
      width={size.width}
      height={size.height}
      special={special}
      onPress={() => (i === selected ? activate(tile) : select(i))}
    />
  );

  const infoText = (
    <>
      {cinema && info.tag && (
        <View style={styles.tag}>
          <Text style={styles.tagText}>{info.tag}</Text>
        </View>
      )}
      <View style={[styles.titleRow, cinema && styles.cinemaTitleRow]}>
        <Text style={[styles.title, cinema && styles.cinemaTitle, styles.titleText]} numberOfLines={1}>
          {info.title}
        </Text>
        {isNew && cloud && <cloud.NewBadge />}
      </View>
      <Text style={[styles.meta, !tileOffline && shownError && styles.error]} numberOfLines={1}>
        {tileOffline ? OFFLINE_META : (shownError ?? info.meta)}
      </Text>
    </>
  );

  const buttons = (
    <>
      <View style={styles.mainButtons}>
        <PrimaryButton label={info.action} onPress={() => current && activate(current)} />
        {/* Sur une tuile de jeu seulement (pas Console home ni All games) : Details, glyphe View. */}
        {(shown?.kind === 'game' || shown?.kind === 'retroGame' || shown?.kind === 'cloudGame') && (
          <TonalButton glyph="View" label="Details" onPress={openDetails} />
        )}
      </View>
      <MenuHint onPress={() => setOverlay({ name: 'menu' })} />
    </>
  );

  const tileRow =
    games === null ? (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.white} />
      </View>
    ) : (
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.row}
        contentContainerStyle={[styles.rowContent, { gap: rowSize.gap, height: rowSize.selectedHeight + 2 + (cinema ? CINEMA_LIFT : 0) }]}
      >
        {tiles.map((tile, i) => tileView(tile, i, i === selected ? { width: rowSize.selectedWidth, height: rowSize.selectedHeight } : rowSize))}
      </ScrollView>
    );

  return (
    <View style={styles.screen}>
      {cinema ? (
        <Animated.View style={[StyleSheet.absoluteFill, driftStyle]}>
          <Background tile={settings.artBg ? current : { kind: 'library', key: 'plain' }} />
        </Animated.View>
      ) : (
        <Background tile={settings.artBg ? current : { kind: 'library', key: 'plain' }} />
      )}
      <View style={[StyleSheet.absoluteFill, cinema ? styles.cinemaShadeLeft : styles.shadeLeft]} />
      <View style={[StyleSheet.absoluteFill, cinema ? styles.cinemaShadeBottom : styles.shadeBottom]} />
      <View style={styles.shadeTop} />

      <View style={styles.content}>
        <View style={styles.topBar}>
          <TopBar
            gamertag={profile?.gamertag}
            picture={profile?.picture}
            consoleName={xbox?.name}
            consoleReady={xbox?.state === 'on'}
            offline={offline}
          />
        </View>

        {cinema ? (
          // Cinema : le jeu d'abord (titre, infos, boutons sur l'image), la rangée en bas.
          <>
            <View style={[styles.info, styles.cinemaInfo]}>{infoText}</View>
            <View style={styles.actions}>{buttons}</View>
            <View style={{ flexGrow: 1 }} />
            {tileRow}
          </>
        ) : (
          <>
            <View style={{ flexGrow: 1 }} />
            {tileRow}
            <View style={styles.info}>{infoText}</View>
            <View style={styles.actions}>{buttons}</View>
          </>
        )}
      </View>

      {homeReady && (
        <View style={styles.notice}>
          <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(22,22,26,0.88)' }]} />
          <SparkleIcon />
          <View style={styles.noticeText}>
            <Text style={styles.noticeTitle}>Your home is ready</Text>
            <Text style={styles.noticeBody}>Your recent games are pinned here.</Text>
          </View>
        </View>
      )}

      {overlay?.name === 'menu' && <QuickMenu initial={overlay.item} onAction={onMenuAction} onClose={() => setOverlay(null)} />}
      {overlay?.name === 'settings' && (
        <SettingsScreen
          initialSection={overlay.section}
          xbox={xbox}
          pinnedCount={pinned.length}
          onClose={closeOverlay}
          onTestButtons={() => setOverlay({ name: 'test' })}
          onManagePinned={() => setOverlay({ name: 'library' })}
          onManageRoms={() => setOverlay({ name: 'retro' })}
          onChangeConsole={onChangeConsole}
          onShowWelcome={onShowWelcome}
          onLicenses={() => setOverlay({ name: 'licenses' })}
          onSignOut={onSignOut}
          onReset={onReset}
          onSignIn={onSignIn}
        />
      )}
      {overlay?.name === 'retro' && (
        <RetroLibraryScreen
          onPlay={(game, slot) => onPlayRetro(game.id, slot, true)}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.name === 'retroDetails' && (
        <RetroDetailsScreen gameId={overlay.gameId} onPlay={(game, slot) => onPlayRetro(game.id, slot, false)} onClose={() => setOverlay(null)} />
      )}
      {overlay?.name === 'noInternet' && (
        <LaunchIssue issue="noInternet" onPrimary={() => setOverlay({ name: 'retro' })} onSecondary={() => setOverlay(null)} />
      )}
      {/* Module Succès : B revient au menu. */}
      {overlay?.name === 'achievements' && SuccesScreen && <SuccesScreen onClose={() => setOverlay({ name: 'menu', item: 'achievements' })} />}
      {/* Cloud : B revient à Home ; GeForce NOW revient là d'où il a été ouvert (page Cloud ou Home). */}
      {overlay?.name === 'cloud' && cloud && (
        <cloud.CloudScreen
          initialTab={overlay.tab}
          onClose={() => setOverlay(null)}
          onOpenGfn={() => setOverlay({ name: 'gfn', from: 'cloud' })}
          onPlay={(game) => setOverlay({ name: 'cloudPlay', game, from: 'cloud' })}
          onSignIn={onSignIn}
        />
      )}
      {overlay?.name === 'gfn' && cloud && (
        <cloud.GfnScreen
          onExit={() => setOverlay(overlay.from === 'cloud' ? { name: 'cloud', tab: 'gfn' } : null)}
          onRetro={() => setOverlay({ name: 'retro' })}
        />
      )}
      {/* Xbox Cloud Gaming : « Back to launcher » revient là d'où le jeu a été lancé, « Switch game » à la page Cloud. */}
      {overlay?.name === 'cloudPlay' && cloud && (
        <cloud.CloudPlayScreen
          key={overlay.game.titleId}
          game={overlay.game}
          onExit={() => setOverlay(overlay.from === 'cloud' ? { name: 'cloud' } : null)}
          onSwitchGame={() => setOverlay({ name: 'cloud' })}
          onSignIn={onSignIn}
          onGfn={() => setOverlay({ name: 'gfn', from: 'cloud' })}
        />
      )}
      {overlay?.name === 'cloudDetails' && cloud && (
        <cloud.CloudDetailsScreen
          game={overlay.game}
          onPlay={(game) => (online ? setOverlay({ name: 'cloudPlay', game, from: 'home' }) : setOverlay({ name: 'noInternet' }))}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.name === 'test' && <ControllerTestScreen onExit={() => setOverlay({ name: 'settings', section: 'Controller' })} />}
      {overlay?.name === 'licenses' && <LicensesScreen onExit={() => setOverlay({ name: 'settings', section: 'About' })} />}
      {(overlay?.name === 'library' || (overlay?.name === 'editor' && overlay.from === 'library')) && (
        <LibraryScreen
          games={games ?? []}
          consoleName={xbox?.name ?? 'your Xbox'}
          initialTitleId={overlay.name === 'library' ? overlay.titleId : overlay.game.titleId}
          onPlay={playFromLibrary}
          onEdit={(game) => setOverlay({ name: 'editor', game, from: 'library' })}
          onClose={closeOverlay}
        />
      )}
      {(overlay?.name === 'details' || (overlay?.name === 'editor' && overlay.from === 'details')) && (
        <GameDetailsScreen
          game={overlay.game}
          onPlay={playFromLibrary}
          onEdit={(game) => setOverlay({ name: 'editor', game, from: 'details' })}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay?.name === 'editor' && (
        <TileEditorScreen
          game={overlay.game}
          onClose={() =>
            setOverlay(overlay.from === 'details' ? { name: 'details', game: overlay.game } : { name: 'library', titleId: overlay.game.titleId })
          }
        />
      )}
    </View>
  );
}

// tag : étiquette au-dessus du titre en Cinema (« XBOX », « GAME BOY »…), qui remplace le nom du système dans meta.
function describe(tile: Tile | undefined, playedHereMinutes: number, showPlayTime: boolean, retroCount: number, cinema = false) {
  if (!tile || tile.kind === 'library') {
    return { title: 'All games', meta: 'Every game installed on your Xbox · Pin your favorites here', action: 'Open', tag: null };
  }
  if (tile.kind === 'retro') {
    const count = retroCount === 0 ? 'No games on this iPhone yet' : `${retroCount} game${retroCount > 1 ? 's' : ''} on this iPhone`;
    return { title: 'Retro', meta: `${count} · Add your own ROMs from Files`, action: 'Open', tag: null };
  }
  if (tile.kind === 'retroGame') {
    // « Super Nintendo · Last played yesterday · 3 h played » ; A = Continue s'il existe une sauvegarde auto.
    const system = systemById(tile.game.system);
    const meta = cinema ? [] : [system.name];
    if (tile.game.lastPlayed) meta.push(`Last played ${formatLastPlayed(tile.game.lastPlayed)}`);
    if (showPlayTime && playedHereMinutes > 0) meta.push(`${formatDuration(playedHereMinutes)} played`);
    return { title: tile.game.name, meta: meta.join(' · '), action: hasAutoSave(tile.game) ? 'Continue' : 'Play', tag: system.chip };
  }
  // Maquette « overrrrhere · Cloud » (27/11/2026).
  if (tile.kind === 'cloud') {
    return { title: 'Cloud', meta: 'Xbox Cloud Gaming · GeForce NOW · No console needed', action: 'Open', tag: null };
  }
  if (tile.kind === 'gfn') {
    return { title: 'GeForce NOW', meta: 'Your PC games from Steam, Epic Games and more', action: 'Open', tag: null };
  }
  if (tile.kind === 'cloudGame') {
    const meta = cloud ? cloud.cloudMeta(tile.game) : '';
    return { title: tile.game.name, meta: cinema ? meta : ['Xbox Cloud Gaming', meta].filter(Boolean).join(' · '), action: 'Play', tag: 'CLOUD' };
  }
  if (tile.kind === 'home') {
    return { title: 'Console home', meta: "Stream your Xbox's home screen without launching a game", action: 'Stream', tag: 'XBOX' };
  }
  // « Last played yesterday · 14 h played » (Main.dc.html, mise à jour du 25/09 : sans « Installed on your Xbox »,
  // mention gardée dans All games et Game details).
  const meta: string[] = [];
  if (tile.game.lastPlayed) meta.push(`Last played ${formatLastPlayed(tile.game.lastPlayed)}`);
  if (showPlayTime && playedHereMinutes > 0) meta.push(`${formatDuration(playedHereMinutes)} played`);
  return { title: tile.game.name, meta: meta.join(' · '), action: 'Play', tag: 'XBOX' };
}

// ---------- Fond plein écran ----------

// Fond d'une tuile : visuel du jeu, « Console home » ou « All games ». Réutilisé par l'écran Launch.
export function Background({ tile }: { tile: Tile | undefined }) {
  const tiles = useTiles();
  const retroBackground = tile?.kind === 'retroGame' ? retroArt(tile.game, tiles).background : null;
  if (retroBackground) {
    return <Image source={{ uri: retroBackground }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
  }
  if ((tile?.kind === 'game' || tile?.kind === 'cloudGame') && tile.game.background) {
    return <Image source={{ uri: tile.game.background }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
  }
  if (tile?.kind === 'cloud' && cloud) return <cloud.CloudBackdrop />;
  if (tile?.kind === 'gfn' && cloud) return <cloud.GfnBackdrop />;
  if (tile?.kind === 'home') {
    // « Console home » : ciel vert très sombre et ondes de signal centrées en (640, 190).
    return (
      <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: 'linear-gradient(180deg, #050E09 0%, #0E2B1C 100%)' }]}>
        <Signal cx={640} cy={190} radii={[38, 80, 128, 182]} opacities={[0.5, 0.32, 0.2, 0.11]} stroke={1.5} dot={6} glow={30} />
      </View>
    );
  }
  return <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: 'linear-gradient(180deg, #0C0C0F 0%, #1A1B21 100%)' }]} />;
}

// Cercles concentriques de la tuile « Console home » (dessinés en vues, sans SVG).
function Signal(props: { cx: number; cy: number; radii: number[]; opacities: number[]; stroke: number; dot: number; glow: number }) {
  const color = '#8FE8B4';
  const circle = (r: number) => ({ position: 'absolute' as const, left: props.cx - r, top: props.cy - r, width: r * 2, height: r * 2, borderRadius: r });
  return (
    <>
      <View style={[circle(props.glow), { backgroundColor: color, opacity: 0.25 }]} />
      <View style={[circle(props.dot), { backgroundColor: color }]} />
      {props.radii.map((r, i) => (
        <View key={r} style={[circle(r), { borderWidth: props.stroke, borderColor: color, opacity: props.opacities[i] }]} />
      ))}
    </>
  );
}

// ---------- Tuiles ----------

// Ce que montrent les grandes tuiles spéciales en Shelf (libellé, détail, aperçu des jeux).
type SpecialInfo = { consoleName: string | null; retroGames: RetroGame[]; xboxPosters: string[]; gamesCount: number; cloudPosters: string[] };

type TileProps = {
  tile: Tile;
  selected: boolean;
  dimmed: boolean;
  // Cinema : lifted = sélectionnée (soulevée), rest = les autres (atténuées).
  cinema: 'lifted' | 'rest' | null;
  vertical: boolean; // Shelf et Cinema : affiche 2:3
  width: number;
  height: number;
  special: SpecialInfo;
  onPress: () => void;
};

function TileView({ tile, selected, dimmed, cinema, vertical, width, height, special, onPress }: TileProps) {
  const focusColor = useFocusColor();
  const scale = width / 852; // les dessins du design sont en coordonnées 852 × 393
  const poster = tile.kind === 'game' || tile.kind === 'cloudGame' ? (tile.game.poster ?? tile.game.tile) : null;

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.tile,
        { width, height, boxShadow: selected ? focusRing(focusColor) : '0 6px 16px rgba(0,0,0,0.35)' },
        !vertical && (tile.kind === 'library' || tile.kind === 'retro' || tile.kind === 'cloud') && styles.libraryTile,
        cinema === 'rest' && { opacity: 0.72 },
        cinema === 'lifted' && { marginBottom: CINEMA_LIFT },
        dimmed && { opacity: 0.45 },
      ]}
    >
      {tile.kind === 'retroGame' ? (
        <RetroTileArt game={tile.game} poster={vertical} />
      ) : vertical ? (
        <View style={styles.tileClip}>
          {tile.kind === 'game' &&
            (poster ? (
              <PosterArt uri={poster} />
            ) : (
              <Text style={styles.tileName} numberOfLines={3}>
                {tile.game.name}
              </Text>
            ))}
          {tile.kind === 'gfn' && cloud && <cloud.GfnTileArt width={width} height={height} vertical />}
          {tile.kind === 'cloudGame' &&
            cloud &&
            (poster ? (
              <PosterArt uri={poster} />
            ) : (
              <Text style={styles.tileName} numberOfLines={3}>
                {tile.game.name}
              </Text>
            ))}
          {tile.kind === 'cloudGame' && cloud && <cloud.CloudChip small={cinema !== null} />}
          {(tile.kind === 'home' || tile.kind === 'retro' || tile.kind === 'cloud' || tile.kind === 'library') && (
            <SpecialPoster kind={tile.kind} width={width} special={special} />
          )}
        </View>
      ) : (
      <View style={styles.tileClip}>
        {tile.kind === 'game' &&
          (tile.game.tile ? (
            <Image source={{ uri: tile.game.tile }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <Text style={styles.tileName} numberOfLines={2}>
              {tile.game.name}
            </Text>
          ))}

        {tile.kind === 'home' && (
          <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: 'linear-gradient(180deg, #050E09 0%, #0E2B1C 100%)' }]}>
            <Signal
              cx={426 * scale}
              cy={(196 * height) / 393}
              radii={[60, 120, 185].map((r) => r * scale)}
              opacities={[0.55, 0.35, 0.2]}
              stroke={6 * scale}
              dot={6 * scale}
              glow={30 * scale}
            />
          </View>
        )}

        {tile.kind === 'retro' && <CartridgeIcon />}

        {tile.kind === 'cloud' && cloud && <cloud.CloudPlayIcon />}

        {tile.kind === 'gfn' && cloud && <cloud.GfnTileArt width={width} height={height} vertical={false} />}

        {tile.kind === 'cloudGame' &&
          cloud &&
          (tile.game.tile ? (
            <Image source={{ uri: tile.game.tile }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <Text style={styles.tileName} numberOfLines={2}>
              {tile.game.name}
            </Text>
          ))}
        {tile.kind === 'cloudGame' && cloud && <cloud.CloudChip />}

        {tile.kind === 'library' && (
          <View style={styles.libraryIcon}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.librarySquare} />
            ))}
          </View>
        )}
      </View>
      )}
    </Pressable>
  );
}

// Console home, Retro et All games en affiche (maquette du 31/10/2026) : une grande tuile avec une seule icône
// paraîtrait vide, elles montrent leur nom, un détail et, pour Retro et All games, un aperçu des jeux.
// Tailles proportionnelles à la largeur de la tuile (84 à 156 pt).
function SpecialPoster({ kind, width, special }: { kind: 'home' | 'retro' | 'cloud' | 'library'; width: number; special: SpecialInfo }) {
  const tiles = useTiles();
  const w = width / 100; // 1 % de la largeur
  const label = { fontSize: Math.max(11, 11 * w), lineHeight: Math.max(13, 13 * w) };
  const sub = { fontSize: Math.max(10, 9 * w), lineHeight: Math.max(12, 11 * w) };
  const count = (n: number) => `${n} game${n > 1 ? 's' : ''}`;
  const text =
    kind === 'home'
      ? { title: 'Console home', detail: special.consoleName ?? 'Xbox' }
      : kind === 'retro'
        ? { title: 'Retro', detail: special.retroGames.length ? count(special.retroGames.length) : 'Add your games' }
        : kind === 'cloud'
          ? { title: 'Cloud', detail: 'Xbox · GeForce NOW' }
          : { title: 'All games', detail: special.gamesCount ? count(special.gamesCount) : 'On your Xbox' };

  return (
    <View style={[StyleSheet.absoluteFill, kind === 'home' ? styles.homePoster : styles.glassPoster]}>
      {kind === 'home' && (
        <Signal cx={50 * w} cy={56 * w} radii={[12, 22, 33, 45].map((r) => r * w)} opacities={[0.55, 0.43, 0.31, 0.19]} stroke={1.2} dot={3.4 * w} glow={0} />
      )}

      {/* Cloud : le ciel, et ce qu'il y a dedans en petite affiche (src/cloud/art.tsx). */}
      {kind === 'cloud' && cloud && <cloud.CloudPosterArt width={width} height={width * 1.5} posters={special.cloudPosters} />}

      {/* Retro : trois jeux en éventail ; sans jeu, la cartouche. */}
      {kind === 'retro' &&
        (special.retroGames.length ? (
          <View style={{ position: 'absolute', left: 50 * w, top: 60 * w }}>
            {special.retroGames.slice(0, 3).map((game, i, list) => {
              const offset = i - (list.length - 1) / 2;
              const art = retroPoster(game, tiles);
              return (
                <View
                  key={game.id}
                  style={[
                    styles.miniPoster,
                    {
                      width: 46 * w,
                      height: 69 * w,
                      left: -23 * w,
                      top: -34.5 * w,
                      zIndex: offset === 0 ? 2 : 1,
                      transform: [{ translateX: offset * 17 * w }, { translateY: Math.abs(offset) * 3 * w }, { rotate: `${offset * 9}deg` }],
                    },
                  ]}
                >
                  {art.uri && <PosterArt uri={art.uri} crop={!art.box} />}
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.specialIcon}>
            <CartridgeIcon size={Math.max(22, 26 * w)} />
          </View>
        ))}

      {/* All games : quatre affiches de la console ; sans affiche, la grille. */}
      {kind === 'library' &&
        (special.xboxPosters.length ? (
          <View style={[styles.posterGrid, { left: 17 * w, right: 17 * w, top: 12 * w, gap: 5 * w }]}>
            {special.xboxPosters.slice(0, 4).map((uri) => (
              <View key={uri} style={[styles.miniPoster, { width: 30.5 * w, height: 45.75 * w }]}>
                <PosterArt uri={uri} />
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.specialIcon}>
            <View style={styles.libraryIcon}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={styles.librarySquare} />
              ))}
            </View>
          </View>
        ))}

      <View style={[styles.specialText, { padding: 9 * w }]}>
        <Text style={[styles.specialTitle, label]} numberOfLines={2}>
          {text.title}
        </Text>
        <Text style={[styles.specialDetail, sub]} numberOfLines={1}>
          {text.detail}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  // Dégradés du design : gauche (90°), bas (0°), bandeau du haut (180°, 60 pt).
  shadeLeft: {
    experimental_backgroundImage: 'linear-gradient(90deg, rgba(8,8,10,0.88) 0%, rgba(8,8,10,0.55) 38%, rgba(8,8,10,0) 64%)',
  },
  shadeBottom: {
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(8,8,10,0.92) 0%, rgba(8,8,10,0.45) 34%, rgba(8,8,10,0) 58%)',
  },
  // Cinema : texte en haut à gauche sur l'image, donc gauche plus sombre (prototype du 26/11/2026).
  cinemaShadeLeft: {
    experimental_backgroundImage:
      'linear-gradient(90deg, rgba(10,10,12,0.92) 0%, rgba(10,10,12,0.74) 30%, rgba(10,10,12,0.18) 62%, rgba(10,10,12,0) 80%)',
  },
  cinemaShadeBottom: {
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(10,10,12,0.96) 0%, rgba(10,10,12,0.7) 30%, rgba(10,10,12,0) 58%)',
  },
  cinemaInfo: {
    marginTop: 12,
  },
  // Même police que Classic et Shelf (Figtree ExtraBold), plus grande (choix du 26/11/2026).
  cinemaTitleRow: {
    marginTop: 6,
  },
  cinemaTitle: {
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.5,
  },
  // Étiquette de système (règle des tuiles rétro : 10 pt, gras, fond sombre, texte en entier).
  tag: {
    alignSelf: 'flex-start',
    height: 18,
    paddingHorizontal: 7,
    borderRadius: 5,
    justifyContent: 'center',
    backgroundColor: 'rgba(10,10,12,0.78)',
  },
  tagText: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 10,
    letterSpacing: 0.6,
  },
  // Bandeau du haut : 96 pt, pour que la barre reste lisible sur les images claires (mise à jour du 25/09).
  shadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 96,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(8,8,10,0.72) 0%, rgba(8,8,10,0.42) 45%, rgba(8,8,10,0) 100%)',
  },
  content: {
    flex: 1,
    paddingTop: 14,
    paddingBottom: 18,
  },
  topBar: {
    height: 32,
    marginHorizontal: layout.sideMargin,
  },
  loading: {
    height: 92,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: layout.sideMargin,
  },
  row: {
    flexGrow: 0,
    overflow: 'visible',
  },
  rowContent: {
    alignItems: 'flex-end', // hauteur : la tuile sélectionnée + l'anneau (Classic 92, Shelf 197)
    paddingHorizontal: layout.sideMargin,
  },
  tile: {
    borderRadius: 10,
    backgroundColor: colors.tileBackground,
  },
  tileClip: {
    flex: 1,
    borderRadius: 10,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tileName: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  homePoster: {
    experimental_backgroundImage: 'linear-gradient(180deg, #12402A 0%, #06120C 70%)',
  },
  glassPoster: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    experimental_backgroundImage: 'linear-gradient(170deg, rgba(48,49,58,0.86) 0%, rgba(22,22,26,0.92) 100%)',
  },
  miniPoster: {
    position: 'absolute',
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: colors.tileBackground,
    boxShadow: '0 4px 10px rgba(0,0,0,0.5)',
  },
  posterGrid: {
    position: 'absolute',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  specialIcon: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: '30%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  specialText: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  specialTitle: {
    color: colors.white,
    fontFamily: fonts.bold,
  },
  specialDetail: {
    marginTop: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
  },
  libraryTile: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  // Icône grille 22 pt (quatre carrés arrondis, trait 1,7).
  libraryIcon: {
    width: 20,
    height: 20,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
  },
  librarySquare: {
    width: 9,
    height: 9,
    borderRadius: 1.5,
    borderWidth: 1.6,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  info: {
    marginTop: 16,
    paddingHorizontal: layout.sideMargin,
  },
  // Titre et, sur la tuile Cloud, la pastille NEW à côté.
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleText: {
    flexShrink: 1,
  },
  title: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.24,
  },
  meta: {
    marginTop: 3,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  error: {
    color: colors.destructive,
  },
  // Notice « Your home is ready » : panneau 290 pt en haut à droite (Main.dc.html, firstRun).
  notice: {
    position: 'absolute',
    right: layout.sideMargin,
    top: 56,
    width: 290,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 12,
  },
  noticeText: {
    flex: 1,
    gap: 3,
  },
  noticeTitle: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 18,
  },
  noticeBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  mainButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actions: {
    marginTop: 12,
    paddingHorizontal: layout.sideMargin,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});

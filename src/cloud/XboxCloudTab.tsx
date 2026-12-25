import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { useFocusColor } from '../settings';
import { togglePin, useTiles } from '../tiles';
import { ButtonHint, PrimaryButton, TonalButton } from '../ui/components';
import { useInput } from '../ui/input';
import { colors, focusRing, fonts, layout } from '../ui/theme';
import { getXboxCache } from '../xbox/cache';
import { AllGamesIcon, CLOUD_IMAGE, ChevronDown, FocalImage, PinnedMark } from './art';
import { CloudMessage } from './CloudMessage';
import { CloudGame, cloudMeta, cloudPin, refreshCloudLibrary, useCloudLibrary } from './xcloud';

// Onglet Xbox Cloud Gaming de la page Cloud (maquette CloudXbox) : des rangées comme sur une console.
// Gauche / droite = jeu, haut / bas = rangée. A Play (ou Open sur « All cloud games ») ; View Details ;
// Y Pin / Unpin from home ; B Back ; LB / RB = onglet.
// Sans compte Microsoft : CloudSignIn ; compte sans cloud : CloudNoPlan.

const ROW_LEFT = layout.sideMargin;
const ROW_WIDTH = 740; // la rangée défile pour garder la tuile choisie dans ces 740 pt
const TILE = { width: 128, height: 72, selectedWidth: 160, selectedHeight: 90, gap: 14 };
const PER_ROW = 12; // jeux par rangée, avant « All cloud games »

type Item = { kind: 'game'; game: CloudGame } | { kind: 'all' };
type Row = { label: string; items: Item[] };

// Dernière place de la sélection : retrouvée en revenant d'un jeu ou de Details.
let lastFocus = { row: 0, sel: 0 };

type Props = {
  enabled: boolean; // un écran par-dessus (All cloud games, Details) a la manette
  onPlay: (game: CloudGame) => void;
  onDetails: (game: CloudGame) => void;
  onAll: () => void;
  onClose: () => void;
  onTab: (direction: -1 | 1) => void;
  onSignIn: () => void;
  onGfn: () => void;
};

export function XboxCloudTab({ enabled, onPlay, onDetails, onAll, onClose, onTab, onSignIn, onGfn }: Props) {
  const { width, height } = useWindowDimensions();
  const { library, status } = useCloudLibrary();
  const tiles = useTiles();
  const focusColor = useFocusColor();
  const [focus, setFocus] = useState(lastFocus);

  useEffect(() => {
    refreshCloudLibrary();
  }, []);

  useEffect(() => {
    lastFocus = focus;
  }, [focus]);

  // Rangées de la maquette : Jump back in, Most popular, Recently added ; « All cloud games » au bout de la première.
  const byId = new Map(library.games.map((g) => [g.titleId, g]));
  const pick = (ids: string[]) => ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).slice(0, PER_ROW);
  const rows: Row[] = [
    { label: 'Jump back in', games: pick(library.recent) },
    { label: 'Most popular', games: pick(library.popular) },
    { label: 'Recently added', games: pick(library.added) },
  ]
    .filter((r) => r.games.length)
    .map((r) => ({ label: r.label, items: r.games.map((game): Item => ({ kind: 'game', game })) }));
  // Microsoft n'a donné aucune liste : les jeux du compte, de A à Z.
  if (!rows.length && library.games.length) rows.push({ label: 'Cloud games', items: library.games.slice(0, PER_ROW).map((game) => ({ kind: 'game', game })) });
  if (rows.length) rows[0].items.push({ kind: 'all' });

  const rowIndex = Math.min(focus.row, Math.max(0, rows.length - 1));
  const row = rows[rowIndex];
  const selIndex = row ? Math.min(focus.sel, row.items.length - 1) : 0;
  const current = row?.items[selIndex];
  const next = rows.length > 1 ? rows[(rowIndex + 1) % rows.length] : null;
  const pinned = (id: string) => (tiles.pinned ?? []).includes(cloudPin(id));

  // La rangée glisse (220 ms) pour garder la tuile choisie dans la zone visible.
  const selStart = selIndex * (TILE.width + TILE.gap);
  const shift = Math.max(0, selStart + TILE.selectedWidth - ROW_WIDTH);
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(slide, { toValue: -shift, duration: 220, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [shift]);

  function moveRow(direction: -1 | 1) {
    if (rows.length < 2) return;
    setFocus({ row: (rowIndex + direction + rows.length) % rows.length, sel: 0 });
  }

  function activate(item: Item | undefined) {
    if (!item) return;
    if (item.kind === 'all') return onAll();
    onPlay(item.game);
  }

  const ready = status === 'ready' && !!row;

  useInput(
    (button) => {
      if (button === 'LB') return onTab(-1);
      if (button === 'RB') return onTab(1);
      if (button === 'B') return onClose();
      if (status === 'signedOut' && button === 'A') return onSignIn();
      if (status === 'noPlan' && button === 'A') return onGfn();
      if (status === 'error' && button === 'A') return refreshCloudLibrary({ force: true });
      if (!ready) return;
      if (button === 'Left') setFocus({ row: rowIndex, sel: Math.max(0, selIndex - 1) });
      if (button === 'Right') setFocus({ row: rowIndex, sel: Math.min(row.items.length - 1, selIndex + 1) });
      if (button === 'Up') moveRow(-1);
      if (button === 'Down') moveRow(1);
      if (button === 'A') activate(current);
      if (button === 'View' && current?.kind === 'game') onDetails(current.game);
      if (button === 'Y' && current?.kind === 'game') togglePin(cloudPin(current.game.titleId));
    },
    enabled,
  );

  if (status === 'signedOut' || status === 'noPlan' || status === 'error') {
    return (
      <View style={StyleSheet.absoluteFill}>
        <View style={[StyleSheet.absoluteFill, { opacity: status === 'signedOut' ? 0.75 : 0.55 }]}>
          <FocalImage source={CLOUD_IMAGE} width={width} height={height} x={status === 'signedOut' ? 0.7 : 0.3} y={status === 'signedOut' ? 0.3 : 0.7} />
        </View>
        <View style={[StyleSheet.absoluteFill, styles.messageShade]} />
        <View style={styles.shadeTop} />
        {status === 'signedOut' && (
          <CloudMessage
            top={46}
            icon="cloud"
            title="Xbox games, no console needed"
            text="Sign in with Microsoft to play from the cloud. GeForce NOW works without it."
            primary={{ glyph: 'A', label: 'Sign in with Microsoft', onPress: onSignIn }}
            secondary={{ glyph: 'RB', label: 'GeForce NOW', onPress: onGfn }}
          />
        )}
        {status === 'noPlan' && (
          <CloudMessage
            top={46}
            icon="noCloud"
            title="No cloud gaming on this account"
            text="Cloud hours come with Game Pass. Your Xbox and GeForce NOW still work."
            account={getXboxCache()?.profile?.gamertag}
            primary={{ glyph: 'A', label: 'Go to GeForce NOW', onPress: onGfn }}
            secondary={{ glyph: 'B', label: 'Go back', onPress: onClose }}
          />
        )}
        {status === 'error' && (
          <CloudMessage
            top={46}
            icon="busy"
            title="Xbox Cloud Gaming isn't responding"
            text="Try again in a moment. GeForce NOW and your retro games still work."
            primary={{ glyph: 'A', label: 'Try again', onPress: () => refreshCloudLibrary({ force: true }) }}
            secondary={{ glyph: 'B', label: 'Go back', onPress: onClose }}
          />
        )}
        {status === 'signedOut' && (
          <View style={styles.backHint}>
            <ButtonHint glyph="B" label="Back" onPress={onClose} />
          </View>
        )}
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.plain]}>
        <View style={styles.loading}>
          <ActivityIndicator color={colors.white} />
        </View>
        <View style={styles.backHint}>
          <ButtonHint glyph="B" label="Back" onPress={onClose} />
        </View>
      </View>
    );
  }

  const game = current?.kind === 'game' ? current.game : null;

  return (
    <View style={StyleSheet.absoluteFill}>
      {game?.background ? (
        <Image key={game.titleId} source={{ uri: game.background }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.plain]} />
      )}
      <View style={[StyleSheet.absoluteFill, styles.shadeLeft]} />
      <View style={[StyleSheet.absoluteFill, styles.shadeBottom]} />
      <View style={styles.shadeTop} />

      <Text style={styles.rowLabel}>{row.label}</Text>

      <View style={styles.rowArea}>
        <Animated.View style={[styles.row, { transform: [{ translateX: slide }] }]}>
          {row.items.map((item, i) => {
            const on = i === selIndex;
            return (
              <Pressable
                key={item.kind === 'game' ? item.game.titleId : 'all'}
                onPress={() => (on ? activate(item) : setFocus({ row: rowIndex, sel: i }))}
                style={[
                  styles.tile,
                  on ? { width: TILE.selectedWidth, height: TILE.selectedHeight, boxShadow: `${focusRing(focusColor)}, 0 12px 26px rgba(0,0,0,0.55)` } : { width: TILE.width, height: TILE.height },
                  item.kind === 'all' && styles.allTile,
                ]}
              >
                {item.kind === 'game' ? (
                  <>
                    {item.game.tile ? (
                      <Image source={{ uri: item.game.tile }} style={styles.tileImage} resizeMode="cover" />
                    ) : (
                      <Text style={styles.tileName} numberOfLines={2}>
                        {item.game.name}
                      </Text>
                    )}
                    {pinned(item.game.titleId) && <PinnedMark />}
                  </>
                ) : (
                  <AllGamesIcon />
                )}
              </Pressable>
            );
          })}
        </Animated.View>
      </View>

      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={1}>
          {game ? game.name : 'All cloud games'}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {game ? cloudMeta(game) : 'Game Pass and the games you own'}
        </Text>
      </View>

      <View style={styles.actions}>
        <View style={styles.buttons}>
          <PrimaryButton label={game ? 'Play' : 'Open'} onPress={() => activate(current)} />
          {game && <TonalButton glyph="View" label="Details" onPress={() => onDetails(game)} />}
        </View>
        <View style={styles.hints}>
          {game && <ButtonHint glyph="Y" label={pinned(game.titleId) ? 'Unpin from home' : 'Pin to home'} onPress={() => togglePin(cloudPin(game.titleId))} />}
          <ButtonHint glyph="B" label="Back" onPress={onClose} />
        </View>
      </View>

      {/* Rangée suivante, en aperçu : toucher pour y descendre. */}
      {next && (
        <Pressable style={styles.peek} onPress={() => moveRow(1)}>
          <View style={styles.peekLabel}>
            <Text style={styles.peekText}>{next.label}</Text>
            <ChevronDown />
          </View>
          <View style={styles.peekRow}>
            {next.items.flatMap((item) =>
              item.kind === 'game' ? (
                <View key={item.game.titleId} style={styles.peekTile}>
                  {item.game.tile && <Image source={{ uri: item.game.tile }} style={styles.tileImage} resizeMode="cover" />}
                </View>
              ) : (
                []
              ),
            )}
          </View>
          <View style={styles.peekFade} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  plain: {
    experimental_backgroundImage: 'linear-gradient(200deg, #1B2B4A 0%, #0C0F18 55%, #0A0A0C 100%)',
  },
  shadeLeft: {
    experimental_backgroundImage: 'linear-gradient(90deg, rgba(8,8,10,0.9) 0%, rgba(8,8,10,0.6) 40%, rgba(8,8,10,0.05) 70%)',
  },
  shadeBottom: {
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(8,8,10,0.96) 0%, rgba(8,8,10,0.7) 26%, rgba(8,8,10,0) 52%)',
  },
  shadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 110,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(8,8,10,0.8) 0%, rgba(8,8,10,0.45) 50%, rgba(8,8,10,0) 100%)',
  },
  messageShade: {
    backgroundColor: 'rgba(8,8,10,0.45)',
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
  backHint: {
    position: 'absolute',
    right: layout.sideMargin,
    bottom: 18,
  },
  rowLabel: {
    position: 'absolute',
    left: ROW_LEFT,
    top: 60,
    color: 'rgba(255,255,255,0.8)',
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 18,
  },
  rowArea: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 82,
    height: 94,
  },
  row: {
    position: 'absolute',
    left: ROW_LEFT,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: TILE.gap,
  },
  tile: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#17181C',
    boxShadow: '0 6px 16px rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  allTile: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  tileImage: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
  },
  tileName: {
    paddingHorizontal: 8,
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 12,
    textAlign: 'center',
  },
  info: {
    position: 'absolute',
    left: layout.sideMargin,
    top: 190,
    width: 560,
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
  actions: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    top: 248,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hints: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  peek: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 308,
    bottom: 0,
  },
  peekLabel: {
    position: 'absolute',
    left: layout.sideMargin,
    top: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  peekText: {
    color: 'rgba(255,255,255,0.55)',
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 18,
  },
  peekRow: {
    position: 'absolute',
    left: layout.sideMargin,
    top: 28,
    flexDirection: 'row',
    gap: TILE.gap,
    opacity: 0.5,
  },
  peekTile: {
    width: TILE.width,
    height: TILE.height,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#17181C',
  },
  peekFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 40,
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(10,10,12,0.9) 0%, rgba(10,10,12,0) 100%)',
  },
});

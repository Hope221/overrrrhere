import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useFocusColor } from '../settings';
import { togglePin, useTiles } from '../tiles';
import { ButtonHint } from '../ui/components';
import { useInput } from '../ui/input';
import { colors, focusRing, fonts, layout } from '../ui/theme';
import { PinnedMark } from './art';
import { CloudGame, cloudMeta, cloudPin, useCloudLibrary } from './xcloud';

// All cloud games (maquette CloudAll) : tous les jeux jouables du compte, en grille de 5.
// Croix = jeu ; LB / RB = genre ; A Play ; Y Pin / Unpin from home ; B Back.
// Genres : ceux du catalogue de Microsoft, les plus fréquents d'abord (la maquette en montre six).

const COLUMNS = 5;
const CARD = { width: 138, height: 78, gap: 12 };
const MAX_GENRES = 8;
const ALL = 'All';

// Filtre et jeu choisis : retrouvés en revenant d'une partie.
let lastFocus: { filter: string; titleId: string | null } = { filter: ALL, titleId: null };

type Props = {
  onPlay: (game: CloudGame) => void;
  onClose: () => void;
};

export function CloudAllScreen({ onPlay, onClose }: Props) {
  const { library } = useCloudLibrary();
  const tiles = useTiles();
  const focusColor = useFocusColor();
  const [filter, setFilter] = useState(lastFocus.filter);
  const [selected, setSelected] = useState(lastFocus.titleId);
  const scroll = useRef<ScrollView>(null);
  const filterScroll = useRef<ScrollView>(null);

  const counts = new Map<string, number>();
  for (const game of library.games) for (const genre of game.genres) if (genre !== 'Other') counts.set(genre, (counts.get(genre) ?? 0) + 1);
  const genres = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_GENRES).map(([genre]) => genre).sort();
  const filters = [ALL, ...genres];
  const activeFilter = filters.includes(filter) ? filter : ALL;

  const shown = library.games.filter((g) => activeFilter === ALL || g.genres.includes(activeFilter));
  const index = Math.max(0, shown.findIndex((g) => g.titleId === selected));
  const current = shown[index];
  const pinned = (game: CloudGame) => (tiles.pinned ?? []).includes(cloudPin(game.titleId));

  useEffect(() => {
    lastFocus = { filter: activeFilter, titleId: current?.titleId ?? null };
  }, [activeFilter, current?.titleId]);

  // Garde la ligne du jeu choisi visible, avec une ligne d'avance au-dessus.
  useEffect(() => {
    const line = Math.floor(index / COLUMNS);
    scroll.current?.scrollTo({ y: Math.max(0, (line - 1) * (CARD.height + CARD.gap)), animated: true });
  }, [index]);

  function select(i: number) {
    const game = shown[Math.max(0, Math.min(shown.length - 1, i))];
    if (game) setSelected(game.titleId);
  }

  function changeFilter(direction: -1 | 1) {
    const next = filters[Math.max(0, Math.min(filters.length - 1, filters.indexOf(activeFilter) + direction))];
    setFilter(next);
    setSelected(null);
    filterScroll.current?.scrollTo({ x: Math.max(0, filters.indexOf(next) - 2) * 90, animated: true });
  }

  useInput((button) => {
    if (button === 'Left' && index % COLUMNS > 0) select(index - 1);
    if (button === 'Right' && index % COLUMNS < COLUMNS - 1) select(index + 1);
    if (button === 'Up') select(index - COLUMNS);
    if (button === 'Down' && index + COLUMNS < shown.length) select(index + COLUMNS);
    if (button === 'LB') changeFilter(-1);
    if (button === 'RB') changeFilter(1);
    if (button === 'A' && current) onPlay(current);
    if (button === 'Y' && current) togglePin(cloudPin(current.titleId));
    if (button === 'B') onClose();
  });

  return (
    <View style={styles.screen}>
      {/* Fond : l'image du jeu choisi, très floue et sombre. */}
      {current?.background && <Image source={{ uri: current.background }} style={styles.backdrop} blurRadius={26} resizeMode="cover" />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,12,0.68)' }]} />

      <ScrollView ref={scroll} style={StyleSheet.absoluteFill} contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
        {shown.map((game, i) => (
          <Pressable
            key={game.titleId}
            onPress={() => (i === index ? onPlay(game) : setSelected(game.titleId))}
            style={[styles.card, { boxShadow: i === index ? `${focusRing(focusColor)}, 0 10px 22px rgba(0,0,0,0.5)` : '0 4px 12px rgba(0,0,0,0.3)' }]}
          >
            {game.tile ? (
              <Image source={{ uri: game.tile }} style={styles.cardImage} resizeMode="cover" />
            ) : (
              <Text style={styles.cardName} numberOfLines={2}>
                {game.name}
              </Text>
            )}
            {pinned(game) && <PinnedMark />}
          </Pressable>
        ))}
      </ScrollView>

      {/* En-tête : titre et filtres (fond flouté opaque à 94 %). */}
      <View style={styles.header}>
        <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,12,0.94)' }]} />
        <View style={styles.headerFade} />
        <Text style={styles.title}>All cloud games</Text>
        <Text style={styles.subtitle}>Game Pass and the games you own</Text>
        <View style={styles.filters}>
          <Text style={styles.bumper}>LB</Text>
          <ScrollView ref={filterScroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {filters.map((f) => {
              const on = f === activeFilter;
              return (
                <Pressable
                  key={f}
                  onPress={() => {
                    setFilter(f);
                    setSelected(null);
                  }}
                  style={[styles.filter, on && styles.filterOn]}
                >
                  <Text style={[styles.filterText, on && styles.filterTextOn]}>{f}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={styles.bumper}>RB</Text>
        </View>
      </View>

      {/* Bas : jeu choisi et rappels de boutons. */}
      <View style={styles.footerFade} pointerEvents="none" />
      <View style={styles.footer}>
        <View style={styles.footerText}>
          <Text style={styles.currentTitle} numberOfLines={1}>
            {current?.name ?? ''}
          </Text>
          <Text style={styles.currentMeta} numberOfLines={1}>
            {current ? cloudMeta(current) : ''}
          </Text>
        </View>
        <View style={styles.hints}>
          <PlayHint onPress={() => current && onPlay(current)} />
          {current && <ButtonHint glyph="Y" label={pinned(current) ? 'Unpin from home' : 'Pin to home'} onPress={() => togglePin(cloudPin(current.titleId))} />}
          <ButtonHint glyph="B" label="Back" onPress={onClose} />
        </View>
      </View>
    </View>
  );
}

// « A Play » : rappel au glyphe plein (blanc), comme dans la maquette.
function PlayHint({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.playHint}>
      <View style={styles.playGlyph}>
        <Text style={styles.playGlyphText}>A</Text>
      </View>
      <Text style={styles.hintText}>Play</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    backgroundColor: colors.ink,
  },
  backdrop: {
    position: 'absolute',
    left: -40,
    right: -40,
    top: -40,
    bottom: -40,
  },
  grid: {
    paddingTop: 124,
    paddingBottom: 96,
    paddingHorizontal: layout.sideMargin,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD.gap,
    width: layout.sideMargin * 2 + COLUMNS * CARD.width + (COLUMNS - 1) * CARD.gap,
  },
  card: {
    width: CARD.width,
    height: CARD.height,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: '#17181C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardImage: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
  },
  cardName: {
    paddingHorizontal: 8,
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 12,
    textAlign: 'center',
  },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 112,
    paddingTop: 14,
    paddingHorizontal: layout.sideMargin,
  },
  headerFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 112,
    height: 16,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(10,10,12,0.94) 0%, rgba(10,10,12,0) 100%)',
  },
  title: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.26,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  filters: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    top: 70,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bumper: {
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.6)',
    color: 'rgba(255,255,255,0.85)',
    fontFamily: fonts.extraBold,
    fontSize: 10,
    lineHeight: 17,
  },
  filterRow: {
    gap: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  filter: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
  },
  filterOn: {
    backgroundColor: colors.white,
  },
  filterText: {
    color: colors.white,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  filterTextOn: {
    color: colors.ink,
  },
  footerFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 84,
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(10,10,12,0.96) 0%, rgba(10,10,12,0.85) 55%, rgba(10,10,12,0) 100%)',
  },
  footer: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  footerText: {
    flexShrink: 1,
    marginRight: 16,
  },
  currentTitle: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 24,
  },
  currentMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  hints: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  playHint: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  playGlyph: {
    width: 18,
    height: 18,
    borderRadius: 999,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playGlyphText: {
    color: colors.ink,
    fontFamily: fonts.extraBold,
    fontSize: 10,
  },
  hintText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
});

import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { humanError, isNetworkError } from '../errors';
import { useFocusColor } from '../settings';
import { ButtonHint } from '../ui/components';
import { useOnline } from '../ui/device';
import { LockIcon } from '../ui/icons';
import { useInput } from '../ui/input';
import { colors, focusRing, fonts, layout } from '../ui/theme';
import { SignedOutError } from '../xbox/auth';
import { fetchAchievements, fetchPlayedGames } from './api';
import { CachedAchievements, getCachedAchievements, getCachedGames, isStale, loadSuccesCache, saveAchievements, saveGames } from './cache';
import { Achievement, MythicProgress, PlayedGame, sortMissing } from './model';
import { MythicMedal } from './MythicMedal';

// Module Succès (usage perso, jamais dans l'App Store, voir README.md) : ce qui manque dans chaque jeu.
// Même mise en page que Settings : jeux à gauche, succès manquants à droite.
// Manette : haut / bas = jeux ; droite ou A = parcourir les succès ; gauche ou B = revenir ; X = rafraîchir ; B = fermer.

type Details = CachedAchievements | null;

type Row =
  | { kind: 'section'; label: string }
  | { kind: 'achievement'; achievement: Achievement; group: 'almostDone' | 'clear' }
  | { kind: 'secret'; count: number };

const GAME_ROW = 44;
const GAME_GAP = 2;
const DETAILS_DELAY = 350; // ms : les succès d'un jeu ne sont demandés que si la sélection s'y arrête

export function AchievementsScreen({ onClose }: { onClose: () => void }) {
  const online = useOnline();
  const focusColor = useFocusColor();
  const [games, setGames] = useState<PlayedGame[] | null>(null);
  const [gamesError, setGamesError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [area, setArea] = useState<'games' | 'list'>('games');
  const [rowIndex, setRowIndex] = useState(0);
  const [details, setDetails] = useState<Details>(null);
  const [loadingTitle, setLoadingTitle] = useState<number | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<Set<number>>(new Set()); // devenus Mythic depuis la dernière visite
  const gameList = useRef<ScrollView>(null);
  const shown = useRef<number | null>(null); // jeu affiché : les réponses d'un autre jeu sont seulement mises en cache

  const game = games?.[Math.min(selected, games.length - 1)] ?? null;
  const loading = game !== null && loadingTitle === game.titleId;

  useEffect(() => {
    loadSuccesCache().then(() => {
      const cached = getCachedGames();
      if (cached) setGames(cached.data);
      if (isStale(cached)) refreshGames();
    });
  }, []);

  async function refreshGames() {
    if (!online) {
      setGames((g) => g ?? []);
      return setGamesError(games?.length ? null : "You're offline.");
    }
    try {
      const { xuid, games: list } = await fetchPlayedGames();
      // Nouveaux Mythic : le jeu était connu sans Mythic (ou pas encore joué). Un cache d'avant le 30/10/2026
      // ne dit rien (« mythic » absent) : pas d'animation pour tous les vieux Mythic d'un coup.
      const before = getCachedGames()?.data;
      if (before) {
        const known = new Map(before.map((g) => [g.titleId, g.mythic]));
        const fresh = list.filter((g) => g.mythic && (known.has(g.titleId) ? known.get(g.titleId) === false : true));
        if (fresh.length) setUnlocking((s) => new Set([...s, ...fresh.map((g) => g.titleId)]));
      }
      saveGames(xuid, list);
      setGames(list);
      setGamesError(null);
      // L'ordre a pu changer (jeu joué entre-temps) : la sélection reste sur le même jeu.
      const index = list.findIndex((g) => g.titleId === shown.current);
      if (index >= 0) select(index, list.length);
    } catch (e) {
      setGames((g) => g ?? []);
      setGamesError(explain(e));
    }
  }

  // Succès du jeu sélectionné : le cache tout de suite, puis Xbox s'il est trop vieux ou si le jeu a été joué depuis.
  useEffect(() => {
    if (!game) return;
    shown.current = game.titleId;
    const cached = getCachedAchievements(game.titleId);
    setDetails(cached);
    setDetailsError(null);
    setRowIndex(0);
    // « mythic » absent : cache d'avant le contrat 6, sans Mythic ni rareté.
    const outdated = isStale(cached) || (cached !== null && (game.lastPlayed > cached.fetchedAt || cached.mythic === undefined));
    if (!outdated) return;
    const timer = setTimeout(() => refreshDetails(game.titleId), DETAILS_DELAY);
    return () => clearTimeout(timer);
  }, [game?.titleId]);

  async function refreshDetails(titleId: number) {
    if (!online) return setDetailsError("You're offline.");
    setLoadingTitle(titleId);
    try {
      const { achievements, mythic } = await fetchAchievements(titleId);
      saveAchievements(titleId, achievements, mythic);
      if (shown.current === titleId) {
        setDetails(getCachedAchievements(titleId));
        setDetailsError(null);
      }
    } catch (e) {
      if (shown.current === titleId) setDetailsError(explain(e));
    } finally {
      setLoadingTitle((t) => (t === titleId ? null : t));
    }
  }

  function refresh() {
    refreshGames();
    if (game) refreshDetails(game.titleId);
  }

  function unlocked(titleId: number) {
    setUnlocking((s) => {
      const next = new Set(s);
      next.delete(titleId);
      return next;
    });
  }

  // Xbox peut mettre un moment à marquer le jeu Mythic dans la liste : les succès du jeu affiché font foi aussi.
  const isMythic = (g: PlayedGame) => g.mythic || (g.titleId === game?.titleId && details?.mythic?.complete === true);

  function select(index: number, count = games?.length ?? 0) {
    if (!count) return;
    const next = Math.max(0, Math.min(count - 1, index));
    setSelected(next);
    gameList.current?.scrollTo({ y: Math.max(0, (next - 2) * (GAME_ROW + GAME_GAP)), animated: true });
  }

  const missing = details ? sortMissing(details.data) : null;
  const rows = missing ? buildRows(missing) : [];
  const focusable = rows.flatMap((row, i) => (row.kind === 'section' ? [] : [i]));
  const focusedRow = area === 'list' ? focusable[Math.min(rowIndex, focusable.length - 1)] ?? -1 : -1;

  useInput((button) => {
    if (button === 'X') return refresh();
    if (area === 'games') {
      if (button === 'Up') select(selected - 1);
      if (button === 'Down') select(selected + 1);
      if ((button === 'Right' || button === 'A') && focusable.length) setArea('list');
      if (button === 'B') onClose();
      return;
    }
    if (button === 'Up') setRowIndex(Math.max(0, rowIndex - 1));
    if (button === 'Down') setRowIndex(Math.min(focusable.length - 1, rowIndex + 1));
    if (button === 'Left' || button === 'B') setArea('games');
  });

  // La ligne choisie à la manette reste visible (même principe que Settings).
  const list = useRef<ScrollView>(null);
  const rowPlaces = useRef(new Map<number, { y: number; height: number }>());
  const listHeight = useRef(0);
  const listOffset = useRef(0);
  useEffect(() => {
    list.current?.scrollTo({ y: 0, animated: false });
    listOffset.current = 0;
  }, [game?.titleId]);
  useEffect(() => {
    const place = rowPlaces.current.get(focusedRow);
    if (!place || !listHeight.current) return;
    // Remonte jusqu'au titre de section quand on arrive sur la première ligne d'un groupe.
    const top = (rows[focusedRow - 1]?.kind === 'section' ? rowPlaces.current.get(focusedRow - 1)?.y ?? place.y : place.y) - 4;
    const bottom = place.y + place.height + 4;
    let next = listOffset.current;
    if (top < next) next = Math.max(0, top);
    else if (bottom > next + listHeight.current) next = bottom - listHeight.current;
    if (next !== listOffset.current) list.current?.scrollTo({ y: next, animated: true });
  }, [focusedRow]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <BlurView intensity={90} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,8,10,0.7)' }]} />

      <View style={styles.layout}>
        <View style={styles.nav}>
          <Text style={styles.title}>Achievements</Text>
          {games === null ? (
            <ActivityIndicator color={colors.white} style={styles.navLoading} />
          ) : (
            <ScrollView ref={gameList} style={styles.games} showsVerticalScrollIndicator={false}>
              {games.map((g, i) => {
                const on = i === selected;
                return (
                  <Pressable
                    key={g.titleId}
                    onPress={() => {
                      select(i);
                      setArea('games');
                    }}
                    style={[styles.gameRow, on && styles.gameRowOn, on && area === 'games' && { boxShadow: focusRing(focusColor) }]}
                  >
                    <View style={styles.gameImage}>{g.image && <Image source={{ uri: g.image }} style={StyleSheet.absoluteFill} />}</View>
                    <Text style={[styles.gameName, on && styles.gameNameOn]} numberOfLines={1}>
                      {g.name}
                    </Text>
                    <View style={styles.gameCountWrap}>
                      {isMythic(g) && (
                        <MythicMedal size={16} glint={on} unlock={unlocking.has(g.titleId)} onUnlocked={() => unlocked(g.titleId)} />
                      )}
                      <Text style={styles.gameCount}>{g.total > 0 ? `${g.unlocked}/${g.total}` : `${g.gamerscore} G`}</Text>
                    </View>
                  </Pressable>
                );
              })}
              {games.length === 0 && <Text style={styles.note}>{gamesError ?? 'No games with achievements yet.'}</Text>}
            </ScrollView>
          )}
          <View style={styles.hints}>
            <ButtonHint glyph="B" label="Back" onPress={onClose} />
            <ButtonHint glyph="X" label="Refresh" onPress={refresh} />
          </View>
        </View>

        <View style={styles.card}>
          {game && (
            <>
              <View style={styles.header}>
                <View style={styles.headerText}>
                  <Text style={styles.headerTitle} numberOfLines={1}>
                    {game.name}
                  </Text>
                  <Text style={styles.headerSubtitle} numberOfLines={1}>
                    {summary(game, details, loading)}
                  </Text>
                </View>
                {details?.mythic && <MythicPill mythic={details.mythic} unlock={unlocking.has(game.titleId)} />}
              </View>
              <View style={styles.divider} />
            </>
          )}

          {!details ? (
            <View style={styles.center}>
              {detailsError ? (
                <Text style={styles.note}>{detailsError}</Text>
              ) : (
                game && <ActivityIndicator color={colors.white} />
              )}
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.note}>{details.data.length ? 'Every achievement unlocked.' : 'No achievement details for this game.'}</Text>
            </View>
          ) : (
            <ScrollView
              ref={list}
              style={styles.list}
              scrollEventThrottle={16}
              onScroll={(e) => (listOffset.current = e.nativeEvent.contentOffset.y)}
              onLayout={(e) => (listHeight.current = e.nativeEvent.layout.height)}
            >
              {rows.map((row, i) => (
                <View
                  key={i}
                  onLayout={(e) => rowPlaces.current.set(i, { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })}
                  style={row.kind === 'section' ? styles.section : [styles.row, focusedRow === i && styles.rowFocused]}
                >
                  <RowContent row={row} />
                </View>
              ))}
            </ScrollView>
          )}
          {details && detailsError && <Text style={styles.footerError}>{detailsError}</Text>}
        </View>
      </View>
    </View>
  );
}

function buildRows(missing: ReturnType<typeof sortMissing>): Row[] {
  const rows: Row[] = [];
  if (missing.almostDone.length) {
    rows.push({ kind: 'section', label: `ALMOST DONE · ${missing.almostDone.length}` });
    missing.almostDone.forEach((achievement) => rows.push({ kind: 'achievement', achievement, group: 'almostDone' }));
  }
  if (missing.clear.length) {
    rows.push({ kind: 'section', label: `TO DO · ${missing.clear.length}` });
    missing.clear.forEach((achievement) => rows.push({ kind: 'achievement', achievement, group: 'clear' }));
  }
  if (missing.secretCount) {
    rows.push({ kind: 'section', label: 'SECRET' });
    rows.push({ kind: 'secret', count: missing.secretCount });
  }
  return rows;
}

function RowContent({ row }: { row: Row }) {
  if (row.kind === 'section') return <Text style={styles.sectionText}>{row.label}</Text>;
  if (row.kind === 'secret') {
    return (
      <View style={styles.secret}>
        <LockIcon />
        <Text style={styles.rowName}>
          {row.count} secret achievement{row.count > 1 ? 's' : ''}
        </Text>
      </View>
    );
  }
  const a = row.achievement;
  const progress = row.group === 'almostDone' ? a.progress : null;
  return (
    <>
      <View style={styles.rowText}>
        <View style={styles.rowTitle}>
          <Text style={[styles.rowName, styles.rowNameShrink]} numberOfLines={1}>
            {a.name}
          </Text>
          {/* Comme sur la console : ajouté par un DLC ou une mise à jour, ne compte pas pour le Mythic. */}
          {a.addon && (
            <View style={styles.addon}>
              <Text style={styles.addonText}>ADD-ON</Text>
            </View>
          )}
        </View>
        {a.description ? (
          <Text style={styles.rowDescription} numberOfLines={1}>
            {a.description}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowValue}>
        {progress ? (
          <>
            <Text style={styles.value}>
              {progress.current}/{progress.target}
            </Text>
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${(100 * progress.current) / progress.target}%` }]} />
            </View>
          </>
        ) : a.rarity !== null ? (
          <>
            <Text style={styles.value}>{formatRarity(a.rarity)}</Text>
            <Text style={styles.valueSmall}>{a.gamerscore} G</Text>
          </>
        ) : (
          <Text style={styles.value}>{a.gamerscore} G</Text>
        )}
      </View>
    </>
  );
}

// Pastille de l'en-tête : succès du jeu de base débloqués (le Mythic ne compte pas les add-ons).
// Une fois Mythic, la médaille prend la place de la barre.
function MythicPill({ mythic, unlock }: { mythic: MythicProgress; unlock: boolean }) {
  if (mythic.complete) {
    return (
      <View style={styles.mythicDone}>
        <MythicMedal size={26} unlock={unlock} />
        <View>
          <Text style={styles.mythicLabel}>MYTHIC</Text>
          <Text style={styles.value}>Complete</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.mythic}>
      <Text style={styles.mythicLabel}>MYTHIC</Text>
      <Text style={styles.value}>{`${mythic.unlocked}/${mythic.total}`}</Text>
      <View style={[styles.bar, styles.mythicBar]}>
        <View style={[styles.barFill, { width: `${(100 * mythic.unlocked) / mythic.total}%` }]} />
      </View>
    </View>
  );
}

// « 16 to go · 640 G left · Updated 2 h ago »
function summary(game: PlayedGame, details: Details, loading: boolean) {
  if (!details) return loading ? 'Asking Xbox…' : '';
  const locked = details.data.filter((a) => !a.unlocked);
  const left = locked.reduce((total, a) => total + a.gamerscore, 0);
  const parts = [locked.length ? `${locked.length} to go` : 'Complete'];
  if (left) parts.push(`${left} G left`);
  parts.push(loading ? 'Updating…' : `Updated ${ago(details.fetchedAt)}`);
  return parts.join(' · ');
}

function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

function formatRarity(percent: number) {
  return `${percent < 1 ? percent.toFixed(1) : Math.round(percent)}%`;
}

// Jamais de texte technique à l'écran (CLAUDE.md, règles du 29/09).
function explain(e: unknown) {
  if (e instanceof SignedOutError) return 'Sign in to Xbox to see your achievements.';
  if (isNetworkError(e)) return "Couldn't reach Xbox. Check your connection.";
  return humanError(e, "Couldn't get your achievements right now.", 'Achievements');
}

// Icône du menu rapide (Menu.dc.html : 18 pt, trait 1,7).
export function TrophyIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 4h8v5a4 4 0 0 1-8 0z" />
      <Path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4" />
      <Path d="M12 13v4M8.5 20h7M10 17h4" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  layout: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    paddingVertical: 18,
    paddingHorizontal: layout.sideMargin,
    flexDirection: 'row',
    gap: 28,
  },
  nav: {
    width: 236,
  },
  title: {
    marginLeft: 12,
    marginBottom: 10,
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.26,
  },
  navLoading: {
    marginTop: 20,
    alignSelf: 'flex-start',
    marginLeft: 12,
  },
  games: {
    flex: 1,
    marginBottom: 12,
    overflow: 'visible',
  },
  gameRow: {
    height: GAME_ROW,
    marginBottom: GAME_GAP,
    paddingHorizontal: 8,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  gameRowOn: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  gameImage: {
    width: 28,
    height: 28,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: colors.tileBackground,
  },
  gameName: {
    flex: 1,
    color: 'rgba(255,255,255,0.72)',
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  gameNameOn: {
    color: colors.white,
  },
  gameCountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gameCount: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  hints: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingHorizontal: 12,
  },
  card: {
    flex: 1,
    marginTop: 46,
    marginBottom: 4,
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  header: {
    paddingHorizontal: 12,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 16,
  },
  headerText: {
    flex: 1,
  },
  mythic: {
    alignItems: 'flex-end',
    gap: 4,
    paddingBottom: 2,
  },
  mythicDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mythicLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.extraBold,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  mythicBar: {
    width: 72,
  },
  headerTitle: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 22,
  },
  headerSubtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    paddingHorizontal: 12,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  footerError: {
    paddingHorizontal: 12,
    paddingTop: 8,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  list: {
    flex: 1,
  },
  section: {
    paddingTop: 14,
    paddingBottom: 2,
    paddingHorizontal: 12,
  },
  sectionText: {
    color: 'rgba(255,255,255,0.5)',
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  row: {
    minHeight: 46,
    marginTop: 4,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  rowFocused: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowNameShrink: {
    flexShrink: 1,
  },
  addon: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  addonText: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  rowName: {
    color: colors.white,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 19,
  },
  rowDescription: {
    color: 'rgba(255,255,255,0.6)',
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  rowValue: {
    alignItems: 'flex-end',
    gap: 4,
  },
  value: {
    color: colors.white,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  valueSmall: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  bar: {
    width: 56,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  barFill: {
    height: 4,
    backgroundColor: colors.white,
  },
  secret: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});

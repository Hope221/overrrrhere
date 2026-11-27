import { File, Paths } from 'expo-file-system';

import { Achievement, MythicProgress, PlayedGame } from './model';

// Module Succès : dernières données gardées sur l'iPhone, pour ménager Xbox et marcher hors ligne.
// Rafraîchies seulement à la demande (X) ou quand elles ont plus de STALE_AFTER.

export const STALE_AFTER = 6 * 3600_000;

type Stamped<T> = { fetchedAt: number; data: T };
// Succès d'un jeu. « mythic » absent = cache d'avant le 30/10/2026 (contrat 2, sans Mythic ni rareté) : à redemander.
export type CachedAchievements = Stamped<Achievement[]> & { mythic?: MythicProgress | null };

type SuccesCache = {
  xuid: string | null; // compte Xbox des données (un autre compte les remplace)
  games: Stamped<PlayedGame[]> | null;
  achievements: Record<string, CachedAchievements>; // par titleId
};

const EMPTY: SuccesCache = { xuid: null, games: null, achievements: {} };
const cacheFile = () => new File(Paths.document, 'succes-cache.json');

let cache: SuccesCache = EMPTY;
let loaded: Promise<void> | null = null;

export function loadSuccesCache(): Promise<void> {
  loaded ??= (async () => {
    try {
      const file = cacheFile();
      if (file.exists) cache = { ...EMPTY, ...JSON.parse(await file.text()) };
    } catch {
      cache = EMPTY; // illisible : tout sera redemandé à Xbox
    }
  })();
  return loaded;
}

export function isStale(entry: { fetchedAt: number } | null | undefined): boolean {
  return !entry || Date.now() - entry.fetchedAt > STALE_AFTER;
}

export function getCachedGames(): Stamped<PlayedGame[]> | null {
  return cache.games;
}

export function saveGames(xuid: string, games: PlayedGame[]) {
  if (cache.xuid !== xuid) cache = { ...cache, achievements: {} };
  cache = { ...cache, xuid, games: { fetchedAt: Date.now(), data: games } };
  persist();
}

export function getCachedAchievements(titleId: number): CachedAchievements | null {
  return cache.achievements[titleId] ?? null;
}

export function saveAchievements(titleId: number, achievements: Achievement[], mythic: MythicProgress | null) {
  const entry: CachedAchievements = { fetchedAt: Date.now(), data: achievements, mythic };
  cache = { ...cache, achievements: { ...cache.achievements, [titleId]: entry } };
  persist();
}

function persist() {
  try {
    cacheFile().write(JSON.stringify(cache));
  } catch {
    // Disque plein : gardé en mémoire pour cette session.
  }
}

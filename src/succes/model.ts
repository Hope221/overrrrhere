// Module Succès (usage perso, jamais dans l'App Store) : données d'un jeu et de ses succès.
// Fichier sans dépendance (ni React Native ni réseau) : le tri se teste sur le PC.

export type PlayedGame = {
  titleId: number;
  name: string;
  image: string | null;
  lastPlayed: number; // horodatage, 0 si inconnu
  unlocked: number; // succès débloqués
  total: number; // 0 si Xbox ne le dit pas (certains jeux Xbox 360 ou PC)
  gamerscore: number;
  maxGamerscore: number;
  mythic: boolean; // tous les succès du jeu de base débloqués (Mythic Xbox)
};

export type Achievement = {
  id: string;
  name: string;
  description: string; // texte affiché tant que le succès est verrouillé
  gamerscore: number;
  secret: boolean;
  unlocked: boolean;
  progress: { current: number; target: number } | null; // ex. 22 / 25 ; null sans compteur
  rarity: number | null; // % des joueurs qui l'ont, si Xbox le renvoie
  addon: boolean; // ajouté par un DLC ou une mise à jour : ne compte pas pour le Mythic
};

// Mythic Xbox (le « platine », depuis le 29/09/2026) : succès du jeu de base débloqués, sans les add-ons.
export type MythicProgress = { unlocked: number; total: number; complete: boolean };

export type Missing = {
  almostDone: Achievement[]; // avec une progression, les plus proches en premier
  clear: Achievement[]; // les plus courants (donc les plus faciles) en premier
  secretCount: number;
};

// Tri demandé par Elhadji (28/10/2026) : « Presque faits », puis « Clairs », puis le nombre de secrets.
export function sortMissing(achievements: Achievement[]): Missing {
  const locked = achievements.filter((a) => !a.unlocked);
  const secrets = locked.filter((a) => a.secret); // contenu caché par Xbox : seulement compté
  const visible = locked.filter((a) => !a.secret);
  const started = visible.filter((a) => a.progress && a.progress.current > 0);

  return {
    almostDone: started.sort((a, b) => ratio(b) - ratio(a) || a.name.localeCompare(b.name)),
    clear: visible.filter((a) => !started.includes(a)).sort(byEase),
    secretCount: secrets.length,
  };
}

function ratio(a: Achievement) {
  return a.progress ? a.progress.current / a.progress.target : 0;
}

// Rareté connue : le plus de joueurs d'abord. Sinon, moins de G = en général plus facile.
function byEase(a: Achievement, b: Achievement) {
  if (a.rarity !== null && b.rarity !== null && a.rarity !== b.rarity) return b.rarity - a.rarity;
  if ((a.rarity === null) !== (b.rarity === null)) return a.rarity === null ? 1 : -1;
  return a.gamerscore - b.gamerscore || a.name.localeCompare(b.name);
}

// Réponse brute du service des succès (contrat 6) → Achievement.
// Champs d'après github.com/OpenXbox/xbox-webapi-python, achievements/models.py (vérifié le 28/10/2026) ;
// « rarity » et « groupIds » (groupes du jeu de base) vus sur le compte d'Elhadji le 30/10/2026, non documentés.
// baseIds : succès du jeu de base (parseMythic) ; vide si Xbox ne le dit pas, et alors rien n'est « add-on ».
export function parseAchievement(raw: any, baseIds: Set<string> = new Set()): Achievement {
  const unlocked = raw.progressState === 'Achieved';
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    description: String((unlocked ? raw.description : raw.lockedDescription) || raw.description || '').trim(),
    gamerscore: Number(raw.rewards?.find((r: any) => r.type === 'Gamerscore')?.value ?? 0) || 0,
    secret: raw.isSecret === true,
    unlocked,
    progress: unlocked ? null : parseProgress(raw.progression?.requirements),
    rarity: typeof raw.rarity?.currentPercentage === 'number' ? raw.rarity.currentPercentage : null,
    addon: baseIds.size > 0 && !baseIds.has(String(raw.id)),
  };
}

// Bloc « completion » du contrat 6 : groupes « BaseGame » = ce qui compte pour le Mythic (vu le 30/10/2026).
export function parseMythic(completion: any): { progress: MythicProgress; baseIds: Set<string> } | null {
  const groups = Object.values<any>(completion?.[0]?.groups ?? {}).filter((g) => g?.groupType === 'BaseGame');
  if (!groups.length) return null;
  const baseIds = new Set(groups.flatMap((g) => (g.achievementIds ?? []).map(String)));
  const unlocked = new Set(groups.flatMap((g) => (g.unlockedAchievementIds ?? []).map(String)));
  if (!baseIds.size) return null;
  return {
    progress: { unlocked: unlocked.size, total: baseIds.size, complete: groups.every((g) => g.isComplete === true) },
    baseIds,
  };
}

// Compteur utile seulement s'il va au-delà de 1 (« target 1 » = fait / pas fait) et s'il compte vers le haut
// (SUM, MAXIMUM). Plusieurs compteurs : additionnés.
function parseProgress(requirements: any[] | undefined): Achievement['progress'] {
  let current = 0;
  let target = 0;
  for (const r of requirements ?? []) {
    const t = Number(r.target);
    const c = Number(r.current ?? 0);
    if (r.operationType !== 'SUM' && r.operationType !== 'MAXIMUM') continue;
    if (!Number.isFinite(t) || !Number.isFinite(c) || t <= 1) continue;
    target += t;
    current += Math.min(c, t);
  }
  return target > 0 ? { current, target } : null;
}

// Jeu de l'historique Xbox (titlehub, décorations « achievement » et « image »), ou null si sans succès.
export function parseGame(raw: any): PlayedGame | null {
  const a = raw.achievement;
  if (raw.type !== 'Game' || !a || !(a.totalGamerscore > 0 || a.totalAchievements > 0)) return null;
  const time = Date.parse(raw.titleHistory?.lastTimePlayed ?? '');
  return {
    titleId: Number(raw.titleId),
    name: String(raw.name ?? ''),
    image: raw.displayImage ? String(raw.displayImage).replace(/^http:/, 'https:') : null,
    lastPlayed: Number.isNaN(time) ? 0 : time,
    unlocked: a.currentAchievements ?? 0,
    total: a.totalAchievements ?? 0,
    gamerscore: a.currentGamerscore ?? 0,
    maxGamerscore: a.totalGamerscore ?? 0,
    mythic: a.isMythic === true,
  };
}

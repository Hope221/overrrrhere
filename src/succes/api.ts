import { FriendlyError } from '../errors';
import { getXstsToken, xblAuthorization } from '../xbox/auth';
import { Achievement, MythicProgress, PlayedGame, parseAchievement, parseGame, parseMythic } from './model';

// Module Succès : lecture des succès avec la connexion Xbox de l'app (décision d'Elhadji du 28/10/2026, à la place
// d'OpenXBL : pas de clé, pas de limite de 150 requêtes par heure).
// Sources (vérifiées le 28/10/2026), NON OFFICIEL : Microsoft peut changer ces services sans prévenir.
// - jeux joués : titlehub, comme src/xbox/history.ts (github.com/OpenXbox/xbox-webapi-python, provider « titlehub ») ;
// - succès d'un jeu : achievements.xboxlive.com, filtre titleId
//   (xbox-webapi-python, provider « achievements », get_achievements_xboxone_gameprogress).
//   Contrat 6 (sondé sur le compte d'Elhadji le 30/10/2026) : le contrat 2 ne donne ni la rareté ni le Mythic ;
//   le 6 ajoute « rarity », « groupIds » et le bloc « completion » (groupe « BaseGame » = jeu de base).
// Limites de Microsoft pour les succès : 100 requêtes / 15 s et 300 / 5 min. Le cache (cache.ts) en fait très peu.

const PAGE = 1000;
const MAX_PAGES = 5;

export async function fetchPlayedGames(): Promise<{ xuid: string; games: PlayedGame[] }> {
  const xsts = await getXstsToken('http://xboxlive.com');
  const body = await getJson(
    `https://titlehub.xboxlive.com/users/xuid(${xsts.xuid})/titles/titlehistory/decoration/achievement,image?maxItems=200`,
    {
      Authorization: xblAuthorization(xsts),
      'x-xbl-contract-version': '2',
      'x-xbl-client-name': 'XboxApp',
      'x-xbl-client-type': 'UWA',
      'x-xbl-client-version': '39.39.22001.0',
    },
  );
  const games = (body.titles ?? []).map(parseGame).filter((g: PlayedGame | null): g is PlayedGame => g !== null);
  return { xuid: String(xsts.xuid), games: games.sort((a: PlayedGame, b: PlayedGame) => b.lastPlayed - a.lastPlayed) };
}

export async function fetchAchievements(titleId: number): Promise<{ achievements: Achievement[]; mythic: MythicProgress | null }> {
  const xsts = await getXstsToken('http://xboxlive.com');
  const raw: any[] = [];
  let completion: any = null;
  let token: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const query = `titleId=${titleId}&maxItems=${PAGE}${token ? `&continuationToken=${encodeURIComponent(token)}` : ''}`;
    const body = await getJson(`https://achievements.xboxlive.com/users/xuid(${xsts.xuid})/achievements?${query}`, {
      Authorization: xblAuthorization(xsts),
      'x-xbl-contract-version': '6',
    });
    raw.push(...(body.achievements ?? []));
    completion ??= body.completion ?? null;
    token = body.pagingInfo?.continuationToken ?? null;
    if (!token) break;
  }
  // Sans bloc « completion » (Microsoft l'a retiré, vieux jeu) : pas de Mythic ni d'add-on, le reste marche.
  const mythic = parseMythic(completion);
  return { achievements: raw.map((a) => parseAchievement(a, mythic?.baseIds)), mythic: mythic?.progress ?? null };
}

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers: { ...headers, 'Accept-Language': 'en-US', Accept: 'application/json' } });
  if (res.status === 429) throw new FriendlyError('Xbox needs a short break. Try again in a minute.');
  if (!res.ok) throw new Error(`Succès indisponibles (${res.status}).`);
  return res.json();
}

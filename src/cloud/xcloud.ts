import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { SignedOutError, XhomeToken, getXstsToken, hasMicrosoftAccount } from '../xbox/auth';

// Xbox Cloud Gaming (maquette « overrrrhere · Cloud » du 27/11/2026, CloudXbox et CloudAll).
// Sources, vérifiées le 28/11/2026 :
// - jeton : xal-node src/msal.ts (getStreamingTokens) : offre « xgpuweb », sinon « xgpuwebf2p » (jeux gratuits) ;
// - jeux jouables : Greenlight main-v2 helpers/xcloudapi.ts (/v2/titles, /v2/titles/mru) et titlemanager.ts
//   (hasEntitlement ou isFreeInStore, fiches de catalog.gamepass.com/v3/products) ;
// - listes « Most popular » et « Recently added » : catalog.gamepass.com/sigls/v2, identifiants de xbox.com/play
//   relevés par XCloud4 (src/ui/home_rows.h) et XStreaming (src/utils/xcloud.ts), titres confirmés par Microsoft
//   (« Most popular on cloud », « Recently added »).
// NON OFFICIEL : Microsoft peut changer ces services sans prévenir.

export type CloudGame = {
  titleId: string; // identifiant du jeu chez Xbox Cloud Gaming (ex. « FORTNITE »)
  productId: string; // identifiant Store
  name: string;
  tile: string | null; // image 16:9 avec titre
  poster: string | null; // affiche 2:3 (Home en Shelf et Cinema)
  background: string | null; // image 16:9 sans titre
  publisher: string | null;
  genres: string[];
  description: string | null;
};

export type CloudLibrary = {
  games: CloudGame[]; // jeux jouables sur ce compte, de A à Z
  recent: string[]; // « Jump back in » : derniers joués dans le cloud (titleId)
  popular: string[]; // « Most popular »
  added: string[]; // « Recently added »
};

// Page Cloud : ce que montre l'onglet Xbox Cloud Gaming.
export type CloudStatus = 'loading' | 'ready' | 'signedOut' | 'noPlan' | 'error';

// Le compte Microsoft n'a aucune offre cloud (ni Game Pass, ni jeux gratuits dans le cloud).
export class NoCloudError extends Error {}

const OFFERINGS = ['xgpuweb', 'xgpuwebf2p'];
const SIGL_POPULAR = '6a589fa0-d493-472b-8e20-3813699d7056';
const SIGL_ADDED = '06323672-b8c8-43cc-b0de-32d5a9834749';
const MARKET = 'market=US&language=en-US';

// ---------- Jeton de l'offre cloud (gardé en mémoire) ----------

let cloudToken: (XhomeToken & { xsts: string }) | null = null;

export async function getCloudToken(): Promise<XhomeToken> {
  const gssv = await getXstsToken('http://gssv.xboxlive.com/');
  // Même jeton Xbox Live qu'au dernier appel (pas de changement de compte entre-temps) : on garde l'offre.
  if (cloudToken && cloudToken.xsts === gssv.token && cloudToken.expiresAt - Date.now() > 60_000) return cloudToken;

  for (const offering of OFFERINGS) {
    const res = await fetch(`https://${offering}.gssv-play-prod.xboxlive.com/v2/login/user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, must-revalidate, no-cache',
        'x-gssv-client': 'XboxComBrowser',
      },
      body: JSON.stringify({ token: gssv.token, offeringId: offering }),
    });
    if (!res.ok) {
      console.warn(`[xcloud] offre ${offering} refusée (${res.status})`);
      continue;
    }
    const body = await res.json();
    const regions: { baseUri: string; isDefault: boolean }[] = body.offeringSettings?.regions ?? [];
    const region = regions.find((r) => r.isDefault) ?? regions[0];
    if (!region) continue;
    cloudToken = {
      gsToken: body.gsToken,
      baseUrl: region.baseUri,
      expiresAt: Date.now() + body.durationInSeconds * 1000,
      xsts: gssv.token,
    };
    return cloudToken;
  }
  throw new NoCloudError('Aucune offre cloud pour ce compte.');
}

// ---------- Bibliothèque : en mémoire, et gardée sur l'iPhone pour les jeux épinglés sur Home ----------

const EMPTY: CloudLibrary = { games: [], recent: [], popular: [], added: [] };
let library: CloudLibrary = EMPTY;
let status: CloudStatus = 'loading';
const listeners = new Set<() => void>();
const cacheFile = () => new File(Paths.document, 'xcloud-library.json');
let snapshot: { library: CloudLibrary; status: CloudStatus } = { library, status };

function publish(next: CloudLibrary, nextStatus: CloudStatus) {
  library = next;
  status = nextStatus;
  snapshot = { library, status };
  listeners.forEach((listener) => listener());
}

export function useCloudLibrary(): { library: CloudLibrary; status: CloudStatus } {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
}

// Au démarrage : les jeux gardés la dernière fois (affichés sur Home sans attendre Microsoft).
export async function loadCloudCache() {
  try {
    const file = cacheFile();
    if (!file.exists) return;
    const saved: CloudLibrary = { ...EMPTY, ...JSON.parse(await file.text()) };
    if (library === EMPTY) publish(saved, saved.games.length ? 'ready' : status);
  } catch {
    // Illisible : la liste sera redemandée à Microsoft.
  }
}

// Page Cloud : redemande la liste à Microsoft (au plus une fois par minute, sauf « Try again »).
// Le statut dit ce que l'onglet Xbox Cloud Gaming affiche.
let refreshing: Promise<void> | null = null;
let refreshedAt = 0;

export function refreshCloudLibrary(options: { force?: boolean } = {}): Promise<void> {
  if (!options.force && status === 'ready' && Date.now() - refreshedAt < 60_000) return Promise.resolve();
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function doRefresh() {
  if (!(await hasMicrosoftAccount())) return forget('signedOut');
  if (!library.games.length) publish(library, 'loading');
  try {
    const next = await fetchLibrary();
    refreshedAt = Date.now();
    publish(next, next.games.length ? 'ready' : 'noPlan');
    try {
      cacheFile().write(JSON.stringify(next));
    } catch {
      // Disque plein : la liste sera redemandée la prochaine fois.
    }
  } catch (e) {
    if (e instanceof SignedOutError) return forget('signedOut');
    if (e instanceof NoCloudError) return forget('noPlan');
    console.warn('[xcloud] liste des jeux indisponible :', e instanceof Error ? e.message : e);
    // Liste gardée : affichée quand même (les jeux se lancent si internet revient).
    publish(library, library.games.length ? 'ready' : 'error');
  }
}

// Plus de compte ou plus de cloud : rien ne doit rester des jeux de l'ancien compte.
function forget(nextStatus: CloudStatus) {
  cloudToken = null;
  publish(EMPTY, nextStatus);
  try {
    if (cacheFile().exists) cacheFile().delete();
  } catch {
    // Sans effet : le fichier sera remplacé au prochain chargement.
  }
}

// Reset overrrrhere (src/reset.ts).
export function resetCloudLibrary() {
  forget('loading');
}

async function fetchLibrary(): Promise<CloudLibrary> {
  const token = await getCloudToken();
  const [titles, recent, popular, added] = await Promise.all([
    gssv(token, '/v2/titles'),
    gssv(token, '/v2/titles/mru?mr=25').catch(() => ({ results: [] })),
    siglIds(SIGL_POPULAR),
    siglIds(SIGL_ADDED),
  ]);

  // Jeux jouables : inclus dans l'offre (Game Pass) ou gratuits.
  const playable = new Map<string, string>(); // productId (majuscules) → titleId
  for (const item of titles?.results ?? []) {
    const details = item.details ?? {};
    if (item.titleId && details.productId && (details.hasEntitlement || details.isFreeInStore)) {
      playable.set(String(details.productId).toUpperCase(), String(item.titleId));
    }
  }

  const games = await fetchProducts(playable);
  const byTitle = new Set(games.map((g) => g.titleId));
  const toTitles = (productIds: string[]) =>
    productIds.flatMap((id) => {
      const titleId = playable.get(id.toUpperCase());
      return titleId && byTitle.has(titleId) ? [titleId] : [];
    });

  return {
    games: games.sort((a, b) => a.name.localeCompare(b.name)),
    recent: (recent?.results ?? []).map((r: any) => String(r.titleId ?? '')).filter((id: string) => byTitle.has(id)),
    popular: toTitles(popular),
    added: toTitles(added),
  };
}

// Fiches du catalogue (nom, images, genres), par paquets de 100 comme Greenlight.
async function fetchProducts(playable: Map<string, string>): Promise<CloudGame[]> {
  const ids = [...playable.keys()];
  const games: CloudGame[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const res = await fetch(`https://catalog.gamepass.com/v3/products?${MARKET}&hydration=RemoteHighSapphire0`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ms-cv': '0',
        'calling-app-name': 'Xbox Cloud Gaming Web',
        'calling-app-version': '21.0.0',
      },
      body: JSON.stringify({ Products: ids.slice(i, i + 100) }),
    });
    if (!res.ok) throw new Error(`Catalogue cloud indisponible (${res.status}).`);
    const body = await res.json();
    for (const [productId, product] of Object.entries<any>(body.Products ?? {})) {
      const titleId = playable.get(productId.toUpperCase()) ?? product.XCloudTitleId;
      if (!titleId || !product.ProductTitle) continue;
      games.push({
        titleId: String(titleId),
        productId,
        name: String(product.ProductTitle),
        tile: image(product.Image_TitledHero ?? product.Image_Tile, 480),
        poster: image(product.Image_Poster ?? product.Image_Tile, 480),
        background: image(product.Image_Hero ?? product.Image_TitledHero, 1920),
        publisher: product.PublisherName || null,
        genres: Array.isArray(product.LocalizedCategories) ? product.LocalizedCategories.map(String) : [],
        description: (product.ProductDescriptionShort || product.ProductDescription || '').trim() || null,
      });
    }
  }
  return games;
}

// Liste publique de Microsoft : la première ligne décrit la liste, les suivantes sont des identifiants Store.
async function siglIds(id: string): Promise<string[]> {
  try {
    const res = await fetch(`https://catalog.gamepass.com/sigls/v2?id=${id}&${MARKET}`);
    if (!res.ok) return [];
    const body = await res.json();
    return (Array.isArray(body) ? body : []).flatMap((entry: any) => (entry?.id ? [String(entry.id)] : []));
  } catch {
    return []; // la rangée est simplement absente
  }
}

async function gssv(token: XhomeToken, path: string) {
  const res = await fetch(token.baseUrl + path, {
    headers: { Authorization: `Bearer ${token.gsToken}`, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
  });
  if (!res.ok) throw new Error(`Xbox Cloud : ${path} a échoué (${res.status}).`);
  return res.json();
}

// Les adresses du Store commencent par « // » ; « ?w= » demande une image réduite (comme src/xbox/games.ts).
function image(img: { URL?: string } | undefined, width: number) {
  const url = img?.URL;
  if (!url) return null;
  return `${url.startsWith('//') ? 'https:' : ''}${url}?w=${width}`;
}

// ---------- Épinglés sur Home et description ----------

const PIN_PREFIX = 'xcloud:';
export const cloudPin = (titleId: string) => PIN_PREFIX + titleId;
export const isCloudPin = (id: unknown): id is string => typeof id === 'string' && id.startsWith(PIN_PREFIX);
export const cloudGameForPin = (pin: string, from: CloudLibrary) => from.games.find((g) => cloudPin(g.titleId) === pin) ?? null;

// « Action & adventure · Epic Games Inc. » (Home, page Cloud, Details).
export function cloudMeta(game: CloudGame) {
  return [game.genres[0], game.publisher].filter(Boolean).join(' · ');
}

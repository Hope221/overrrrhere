import { File, Paths } from 'expo-file-system';

import { XhomeToken, getConsoleTransferToken, getXhomeToken } from '../auth';

// Session de stream « xHome » avec la console, ou « cloud » avec un serveur de Microsoft (Xbox Cloud Gaming,
// builds de test : src/cloud/xcloud.ts). Les deux suivent les mêmes étapes, seul le chemin change.
// Source : Greenlight (branche main-v2) packages/desktop/main/helpers/xcloudapi.ts et streammanager.ts
// (vérifié le 2026-09-23, revérifié pour le cloud le 28/11/2026). NON OFFICIEL : Microsoft peut changer ce service sans prévenir.

export type SessionKind = 'home' | 'cloud';

export type IceCandidate = {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
};

// Ce que Greenlight annonce à Microsoft (application Xbox pour Windows).
const DEVICE_INFO = JSON.stringify({
  appInfo: {
    env: {
      clientAppId: 'Microsoft.GamingApp',
      clientAppType: 'native',
      clientAppVersion: '2203.1001.4.0',
      clientSdkVersion: '8.5.2',
      httpEnvironment: 'prod',
      sdkInstallId: '',
    },
  },
  dev: {
    hw: { make: 'Microsoft', model: 'Surface Pro', sdktype: 'native' },
    os: { name: 'Windows 11', ver: '22631.2715', platform: 'desktop' },
    displayInfo: {
      dimensions: { widthInPixels: 1920, heightInPixels: 1080 },
      pixelDensity: { dpiX: 1, dpiY: 1 },
    },
  },
});

// Microsoft n'arrive pas à joindre la console (« [WNSError] Xccs : ErrorCallingWNS : … WaitingForServerToRegister »,
// vu le 19/11/2026). Côté Microsoft ou console, l'app Xbox officielle échoue aussi (Greenlight issues #957, #1498).
export class ConsoleNotReachedError extends Error {}

// Microsoft a refusé la session (état « Failed ») : code et message de Microsoft gardés pour le cloud,
// qui en déduit le message à afficher (src/cloud/CloudPlayScreen.tsx).
export class SessionFailedError extends Error {
  constructor(
    message: string,
    readonly details: string,
  ) {
    super(message);
  }
}

// Requête refusée par le serveur de session (code HTTP gardé pour le cloud).
export class SessionRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
  }
}

// Pendant l'attente : état de Microsoft, et temps d'attente estimé dans la file du cloud (en secondes).
export type SessionProgress = { state: string; waitSeconds: number | null };

export class StreamSession {
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;

  private constructor(
    private token: XhomeToken,
    readonly id: string,
    readonly kind: SessionKind,
  ) {}

  // 1. Demande l'ouverture d'un stream avec la console (serverId = id de la console, étape 3).
  static async start(serverId: string): Promise<StreamSession> {
    return StreamSession.open('home', await getXhomeToken(), { serverId });
  }

  // Cloud : titleId = identifiant du jeu chez Xbox Cloud Gaming, token = jeton de l'offre cloud.
  static async open(kind: SessionKind, token: XhomeToken, target: { serverId?: string; titleId?: string }): Promise<StreamSession> {
    await closeLeftoverSession(kind, token);
    const result = await request(
      token,
      'POST',
      `/v5/sessions/${kind}/play`,
      {
        titleId: target.titleId ?? '',
        systemUpdateGroup: '',
        clientSessionId: '',
        settings: {
          nanoVersion: 'V3;WebrtcTransport.dll',
          enableTextToSpeech: false,
          highContrast: 0,
          locale: 'en-US',
          useIceConnection: false,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
          sdkType: 'web',
          osName: 'windows',
        },
        serverId: target.serverId ?? '',
        fallbackRegionNames: [],
      },
      { 'X-MS-Device-Info': DEVICE_INFO },
    );

    const id = String(result.sessionPath).split('/').filter(Boolean).pop();
    if (!id) throw new Error('Session de stream sans identifiant.');
    rememberOpenSession(kind, id);
    return new StreamSession(token, id, kind);
  }

  // 2. Attend que la console (ou le serveur du cloud) soit prête (« Provisioned »), en l'autorisant au passage.
  // Cloud : « WaitingForResources » = file d'attente de Microsoft ; l'attente dure alors tant que la file
  // avance (30 min au plus), au lieu de 2 min.
  async waitUntilReady(onState: (progress: SessionProgress) => void): Promise<void> {
    const start = Date.now();
    let deadline = start + 120_000;
    let authorized = false;

    while (Date.now() < deadline) {
      const result = await this.call('GET', '/state');
      const state: string = result?.state ?? '';
      const wait = Number(result?.estimatedTotalWaitTimeInSeconds);
      onState({ state, waitSeconds: Number.isFinite(wait) && wait > 0 ? wait : null });

      if (state === 'Provisioned') return;
      if (state === 'Failed') {
        const details = result?.errorDetails ? JSON.stringify(result.errorDetails) : '';
        if (/WNS|WaitingForServerToRegister/i.test(details)) throw new ConsoleNotReachedError(`Refus : ${details.slice(0, 200)}`);
        throw new SessionFailedError(details ? `Refus : ${details.slice(0, 200)}` : 'La console a refusé la session.', details);
      }
      if (state === 'ReadyToConnect' && !authorized) {
        await this.call('POST', '/connect', { userToken: await getConsoleTransferToken() });
        authorized = true;
      }
      if (state === 'WaitingForResources') {
        deadline = Math.min(start + 30 * 60_000, Math.max(deadline, Date.now() + 120_000));
        await sleep(3000);
        continue;
      }
      await sleep(1000);
    }
    throw new Error(this.kind === 'cloud' ? 'Le serveur du cloud ne répond pas (délai dépassé).' : 'La console ne répond pas (délai dépassé).');
  }

  // 3. Échange l'offre vidéo (SDP) et renvoie la réponse de la console.
  async exchangeSdp(offerSdp: string): Promise<string> {
    await this.call('POST', '/sdp', {
      messageType: 'offer',
      sdp: offerSdp,
      configuration: {
        chatConfiguration: {
          bytesPerSample: 2,
          expectedClipDurationMs: 20,
          format: { codec: 'opus', container: 'webm' },
          numChannels: 1,
          sampleFrequencyHz: 24000,
        },
        chat: { minVersion: 1, maxVersion: 1 },
        control: { minVersion: 1, maxVersion: 3 },
        input: { minVersion: 1, maxVersion: 8 },
        message: { minVersion: 1, maxVersion: 1 },
      },
    });

    const result = await this.poll('/sdp');
    const exchange = JSON.parse(result.exchangeResponse);
    if (!exchange.sdp) throw new Error(`Réponse vidéo refusée : ${result.exchangeResponse}`);
    return exchange.sdp;
  }

  // 4. Échange les adresses réseau (ICE) et renvoie celles de la console.
  async exchangeIce(candidates: IceCandidate[]): Promise<IceCandidate[]> {
    await this.call('POST', '/ice', { messageType: 'iceCandidate', candidate: candidates });
    const result = await this.poll('/ice');
    return JSON.parse(result.exchangeResponse);
  }

  // 5. Garde la session ouverte (toutes les 30 s, comme Greenlight).
  startKeepalive() {
    this.keepaliveTimer ??= setInterval(() => {
      this.call('POST', '/keepalive').catch(() => {});
    }, 30_000);
  }

  async stop() {
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = null;
    // Si Microsoft n'a pas pu être prévenu, la session reste notée et sera fermée au prochain lancement.
    await this.call('DELETE', '')
      .then(() => forgetOpenSession(this.kind, this.id))
      .catch(() => {});
  }

  private call(method: string, suffix: string, body?: object) {
    return request(this.token, method, `/v5/sessions/${this.kind}/${this.id}${suffix}`, body);
  }

  // Le serveur répond « 204 » tant que la réponse n'est pas prête : on réessaie (750 ms, comme Greenlight).
  private async poll(suffix: string) {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const result = await this.call('GET', suffix);
      if (result !== null) return result;
      await sleep(750);
    }
    throw new Error(`Pas de réponse de la console (${suffix}).`);
  }
}

// Dernière session ouverte, notée sur l'iPhone. iOS ne prévient pas l'app quand on la ferme de force :
// impossible de fermer la session à ce moment-là, on le fait donc au lancement suivant du stream.
// Une note pour la console, une pour le cloud (une session cloud restée ouverte compterait des heures de jeu).
const openSessionFile = (kind: SessionKind) => new File(Paths.document, kind === 'home' ? 'xbox-open-session.txt' : 'xcloud-open-session.txt');

function rememberOpenSession(kind: SessionKind, id: string) {
  try {
    openSessionFile(kind).write(id);
  } catch {
    // Disque plein : la session se fermera seule côté Microsoft.
  }
}

async function readOpenSession(kind: SessionKind): Promise<string | null> {
  try {
    const file = openSessionFile(kind);
    return file.exists ? await file.text() : null;
  } catch {
    return null;
  }
}

// Seulement si c'est bien cette session : une nouvelle a pu être notée entre-temps.
async function forgetOpenSession(kind: SessionKind, id: string) {
  try {
    if ((await readOpenSession(kind)) === id) openSessionFile(kind).delete();
  } catch {
    // Sans effet : au pire, une session déjà fermée sera refermée au prochain lancement.
  }
}

// Ferme la session laissée ouverte (3 s au plus, pour ne jamais retarder le lancement plus longtemps).
async function closeLeftoverSession(kind: SessionKind, token: XhomeToken) {
  const id = await readOpenSession(kind);
  if (!id) return;
  await Promise.race([request(token, 'DELETE', `/v5/sessions/${kind}/${id}`), sleep(3000)]).catch((e) => {
    console.warn('[Stream] session précédente non fermée :', e instanceof Error ? e.message : e);
  });
  await forgetOpenSession(kind, id);
}

async function request(token: XhomeToken, method: string, path: string, body?: object, headers?: object) {
  const res = await fetch(token.baseUrl + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token.gsToken}`,
      'Cache-Control': 'no-cache',
      ...headers,
    },
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body ?? {}),
  });

  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new SessionRequestError(`Stream : ${method} ${path.split('/').pop()} a échoué (${res.status}) ${text.slice(0, 160)}`, res.status, text.slice(0, 400));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

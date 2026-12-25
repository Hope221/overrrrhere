import Manette from '../../modules/manette';
import { getSettings, updateSettings } from '../settings';

// GeForce NOW : le site de NVIDIA (play.geforcenow.com) affiché en plein écran dans l'app.
// NVIDIA n'a pas de protocole public : la fenêtre web est la seule voie (docs/CLOUD_RECHERCHE.md, partie 3).
// Maquette « overrrrhere · Cloud » validée le 27/11/2026 (https://claude.ai/artifact/3hiE84t8snyi4EGaPAQkqZ).

export const GFN_URL = 'https://play.geforcenow.com/';

// Identifiant de GeForce NOW dans la liste des épinglés de Home (src/tiles.ts) : un texte qui ne peut pas
// être celui d'un jeu rétro.
export const GFN_PIN = 'cloud:gfn';

// La fenêtre web d'Apple ne dit pas « Safari » dans son identifiant : on l'ajoute, sinon NVIDIA
// risque d'afficher « navigateur non pris en charge ».
export const SAFARI_SUFFIX = 'Version/26.0 Mobile/15E148 Safari/604.1';

// Message envoyé par la page quand NVIDIA appelle ses services en étant connecté.
export const SIGNED_IN_MESSAGE = 'overrrrhere:gfn-signed-in';

// Script ajouté à la page de NVIDIA (et à ses cadres) avant son propre code. Trois rôles :
// 1. Mode « ajouté à l'écran d'accueil » : sur iPhone, NVIDIA n'ouvre son interface que dans ce mode,
//    sinon il reste sur « Set Up to Play » (constaté sur iPhone le 27/11/2026).
// 2. Connexion : prévient l'app quand une requête porte « Authorization: GFNJWT … », l'en-tête des comptes
//    connectés (le même dans les clients open source OpenNOW et CloudNow). Le jeton n'est ni lu ni gardé :
//    l'app reçoit seulement « connecté ». Sert à Settings › Cloud.
// 3. Pause de la manette pendant notre menu : la page reçoit une manette au repos, pour que Resume (A) ou
//    B ne soient pas joués dans le jeu. À la reprise, la vraie manette revient quand tous les boutons sont relâchés.
export const GFN_PAGE_JS = `
(function () {
  if (window.__overrrrhere) return;
  window.__overrrrhere = true;

  // 1. Mode standalone
  try { Object.defineProperty(navigator, 'standalone', { get: function () { return true; } }); } catch (e) {}
  function fixedMedia(query, matches) {
    return { matches: matches, media: query, onchange: null,
      addListener: function () {}, removeListener: function () {},
      addEventListener: function () {}, removeEventListener: function () {},
      dispatchEvent: function () { return false; } };
  }
  var matchMedia = window.matchMedia ? window.matchMedia.bind(window) : null;
  window.matchMedia = function (query) {
    if (/display-mode\\s*:\\s*(standalone|fullscreen)/.test(query)) return fixedMedia(query, true);
    if (/display-mode\\s*:\\s*browser/.test(query)) return fixedMedia(query, false);
    return matchMedia ? matchMedia(query) : fixedMedia(query, false);
  };

  // 2. Connexion
  var told = false;
  function signedIn() {
    if (told) return;
    told = true;
    try { window.webkit.messageHandlers.ReactNativeWebView.postMessage('${SIGNED_IN_MESSAGE}'); } catch (e) {}
  }
  function check(name, value) {
    if (String(name).toLowerCase() === 'authorization' && /^GFNJWT\\s/i.test(String(value))) signedIn();
  }
  function checkHeaders(headers) {
    if (!headers) return;
    if (Array.isArray(headers)) { headers.forEach(function (pair) { check(pair[0], pair[1]); }); return; }
    if (typeof headers.forEach === 'function') { headers.forEach(function (value, name) { check(name, value); }); return; }
    Object.keys(headers).forEach(function (name) { check(name, headers[name]); });
  }
  if (window.fetch) {
    var fetch = window.fetch;
    window.fetch = function (input, init) {
      if (!told) {
        try {
          checkHeaders(init && init.headers);
          if (input && typeof input === 'object') checkHeaders(input.headers);
        } catch (e) {}
      }
      return fetch.apply(window, arguments);
    };
  }
  if (window.XMLHttpRequest) {
    var setHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
      if (!told) { try { check(name, value); } catch (e) {} }
      return setHeader.apply(this, arguments);
    };
  }

  // 3. Pause de la manette
  var paused = false, resuming = false, frozenAt = 0;
  var getGamepads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
  function anyPressed(pads) {
    for (var i = 0; i < pads.length; i++) {
      var pad = pads[i];
      if (!pad) continue;
      for (var j = 0; j < pad.buttons.length; j++) if (pad.buttons[j].pressed) return true;
    }
    return false;
  }
  function atRest(pad) {
    if (!pad) return null;
    var buttons = [], axes = [];
    for (var i = 0; i < pad.buttons.length; i++) buttons.push({ pressed: false, touched: false, value: 0 });
    for (var j = 0; j < pad.axes.length; j++) axes.push(0);
    return { id: pad.id, index: pad.index, connected: pad.connected, mapping: pad.mapping, timestamp: frozenAt,
      buttons: buttons, axes: axes, vibrationActuator: pad.vibrationActuator, hapticActuators: pad.hapticActuators };
  }
  if (getGamepads) {
    var wrapped = function () {
      var pads = getGamepads();
      if (!paused) return pads;
      if (resuming && !anyPressed(pads)) { paused = false; resuming = false; return pads; }
      var out = [];
      for (var i = 0; i < pads.length; i++) out.push(atRest(pads[i]));
      return out;
    };
    try { navigator.getGamepads = wrapped; } catch (e) {}
    if (navigator.getGamepads !== wrapped) {
      try { Object.defineProperty(navigator, 'getGamepads', { value: wrapped, configurable: true }); } catch (e) {}
    }
  }
  function setPause(on) {
    if (on) { paused = true; resuming = false; frozenAt = performance.now(); }
    else if (paused) { resuming = true; }
  }
  function relay(on) {
    for (var i = 0; i < window.frames.length; i++) {
      try { window.frames[i].postMessage({ __overrrrherePause: !!on }, '*'); } catch (e) {}
    }
  }
  window.__overrrrherePause = function (on) { setPause(on); relay(on); };
  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (data && typeof data === 'object' && '__overrrrherePause' in data) { setPause(data.__overrrrherePause); relay(data.__overrrrherePause); }
  });
})();
true;`;

// Appelé par l'écran de jeu (GfnScreen) : pause de la manette dans la page, ou reprise.
export const pauseScript = (on: boolean) => `window.__overrrrherePause && window.__overrrrherePause(${on}); true;`;

// La page a signalé une connexion NVIDIA.
export function rememberGfnSignIn() {
  if (!getSettings().gfnSignedIn) updateSettings({ gfnSignedIn: true });
}

// État affiché dans Settings › Cloud. hasData : la page a laissé des données sur l'iPhone (cookies, stockage),
// donc « Sign out of GeForce NOW » a quelque chose à effacer. signedIn : en plus, NVIDIA a été vu connecté.
export async function getGfnState(): Promise<{ hasData: boolean; signedIn: boolean }> {
  try {
    const sites = await Manette.webDataSites();
    const hasData = sites.length > 0; // la seule page web de l'app est celle de NVIDIA
    return { hasData, signedIn: hasData && getSettings().gfnSignedIn };
  } catch (e) {
    console.warn('[gfn] état des données illisible :', e);
    return { hasData: false, signedIn: getSettings().gfnSignedIn };
  }
}

// « Sign out of GeForce NOW » (Settings › Cloud) et Reset overrrrhere : efface tout ce que la page a gardé.
export async function signOutOfGfn() {
  updateSettings({ gfnSignedIn: false });
  try {
    await Manette.clearWebData();
  } catch (e) {
    console.warn('[gfn] effacement impossible :', e);
  }
}

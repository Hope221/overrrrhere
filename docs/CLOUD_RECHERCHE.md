# Cloud gaming : recherche (étape 1)

Recherche faite le 27/11/2026 sur la branche `cloud`. Rien n'est codé. Ce document sert de base aux décisions avant le test sur un seul jeu.

## 1. Xbox Cloud Gaming : les offres d'aujourd'hui

Microsoft a changé les règles **en novembre 2026** : le cloud n'est plus illimité. Chaque offre Game Pass donne un nombre d'heures par mois.

| Offre | Heures de cloud par mois |
|---|---|
| Game Pass Ultimate | 15 h |
| Game Pass Premium | 10 h |
| Game Pass Essential | 5 h |
| PC Game Pass | pas de cloud |

- Une fois les heures utilisées, on peut en **acheter d'autres** sur le Microsoft Store (prix et pays « peuvent varier selon le marché »).
- **Nouveau :** même **sans Game Pass**, on peut acheter des heures de cloud et jouer aux jeux compatibles **qu'on possède**.
- L'annonce de septembre promettait des détails (prix, pays) en novembre. Je n'ai pas trouvé ce second article : à revérifier avant la publication.

**Ce que ça change pour nous :**
- Pour tester, **Game Pass Essential suffit** (5 h par mois). C'est l'offre la moins chère.
- Pour le vérificateur d'Apple : il n'aura ni Game Pass ni heures. Il faudra une vidéo de démonstration, comme pour le stream Xbox.
- L'app ne vend rien et n'affiche aucun lien d'achat d'heures ou de Game Pass (règle d'Apple 3.1 et règle d'Elhadji). Si les heures sont épuisées, on affiche un message humain, sans bouton d'achat.

Sources :
- Xbox Wire, 3 septembre 2026, « Upcoming Changes to XBOX Cloud Gaming » : https://news.xbox.com/en-us/2026/09/03/xbox-cloud-gaming-changes/
- Make Tech Easier : https://maketecheasier.com/xbox-game-pass-cloud-gaming-hour-limits/

## 2. Xbox Cloud Gaming : la technique

Le stream du cloud utilise **le même système** que le stream de la Xbox à la maison (WebRTC, service « gssv »). Notre lecteur `src/xbox/stream/player.ts` vient de xbox-xcloud-player, et `src/xbox/stream/session.ts` vient de Greenlight, qui gère les deux.

À ajouter :
1. Un jeton d'accès pour le service cloud (offre « xgpuweb ») et le choix de la région de serveurs.
2. La liste des jeux du cloud, avec leurs images.
3. Le lancement d'une session par identifiant de jeu, au lieu de l'identifiant de la console.
4. La **file d'attente** : Microsoft peut faire patienter avant de lancer le jeu.

Les adresses exactes sont **à vérifier dans le code actuel de Greenlight** au moment du test (elles sont non officielles et peuvent changer). Je n'ai rien trouvé de récent qui les documente ailleurs.

Sources :
- Greenlight : https://github.com/unknownskl/greenlight
- xbox-xcloud-player : https://github.com/unknownskl/xbox-xcloud-player

### Vérifié le 28/11/2026, au moment du code

Rien n'a changé dans Greenlight (branche main-v2, dernier commit le 23/11/2026). Ce qu'utilise `src/cloud/xcloud.ts` :
- **Jeton** : comme pour la Xbox, mais l'offre « xgpuweb » sur `xgpuweb.gssv-play-prod.xboxlive.com/v2/login/user`, sinon « xgpuwebf2p » (jeux gratuits du cloud, sans Game Pass). Aucune des deux : « No cloud gaming on this account ». Source : xal-node `src/msal.ts` (getStreamingTokens).
- **Jeux jouables** : `/v2/titles` (« hasEntitlement » ou « isFreeInStore »), derniers joués : `/v2/titles/mru?mr=25`. Fiches (nom, images, genres) : `catalog.gamepass.com/v3/products`. Source : Greenlight `helpers/xcloudapi.ts`, `titlemanager.ts`.
- **Listes** : `catalog.gamepass.com/sigls/v2`, « Most popular on cloud » (6a589fa0-…) et « Recently added » (06323672-…), relevées par XCloud4 et XStreaming, titres confirmés par la réponse de Microsoft.
- **Session** : `/v5/sessions/cloud/play` avec le titleId, puis les mêmes étapes que la console (`/state`, `/connect`, `/sdp`, `/ice`, `/keepalive`). File d'attente : état « WaitingForResources », avec `estimatedTotalWaitTimeInSeconds` dans la réponse (vérifié dans CloudNow, client iPhone open source, `XboxCloudSessionAPI.swift`). **Microsoft ne donne pas la place dans la file**, ni les heures restantes du mois.
- **Codes d'erreur** : documentés nulle part (ni Greenlight, ni XStreaming, ni CloudNow). L'app reconnaît les mots de la réponse ; à affiner au premier test.

Sources : https://github.com/unknownskl/greenlight (main-v2), https://github.com/unknownskl/xal-node, https://github.com/owenselles/CloudNow, https://github.com/Geocld/XStreaming

## 3. GeForce NOW

- **Il n'y a toujours pas d'app GeForce NOW officielle sur l'App Store.** Sur iPhone, NVIDIA passe par son site **play.geforcenow.com**, ouvert dans Safari et ajouté à l'écran d'accueil.
- Le stream de NVIDIA est **secret** : aucun projet libre ne le documente. Un stream natif comme pour la Xbox est impossible.
- **Seule voie : afficher le site de NVIDIA dans une fenêtre web à l'intérieur de l'app.** Des apps de l'App Store le font déjà, par exemple CloudGear, un « navigateur pour le cloud gaming ».

**Ce que ça implique :**
- L'interface pendant le jeu est celle de NVIDIA. Nos contrôles tactiles ne peuvent pas piloter le jeu. NVIDIA a ses propres contrôles tactiles, à vérifier dans la fenêtre web.
- La manette devrait marcher, car la fenêtre web d'Apple sait lire les manettes. **À tester.**
- **Risque de connexion** : Google bloque sa connexion (« Se connecter avec Google ») dans les fenêtres web intégrées. Si le compte NVIDIA d'Elhadji passe par Google, ça risque d'échouer. La connexion avec e-mail et mot de passe NVIDIA devrait passer. **À tester.**
- NVIDIA peut bloquer ce type d'accès quand il veut.

Sources :
- Notebookcheck (lancement du site sur Safari) : https://www.notebookcheck.net/NVIDIA-bypasses-Apple-s-streaming-restrictions-by-launching-GeForce-Now-as-a-Safari-web-app.505221.0.html
- CloudGear : https://www.cloudgear.app/blog/guides/geforce-now-ios-without-limits/
- Google, connexion bloquée dans les fenêtres web : https://developers.googleblog.com/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/

## 4. Règles d'Apple

Lues sur https://developer.apple.com/app-store/review/guidelines/ :

- **4.7** : les apps peuvent proposer des « streaming games ». Depuis janvier 2024, une seule app peut proposer tout un catalogue de jeux en stream. C'est ce qui a permis XBPlay et Portal.
- **3.1** : pas de vente en dehors de l'achat intégré d'Apple. Pour nous : aucun lien d'achat (Game Pass, heures, abonnement GeForce NOW).
- **4.2** : une app ne doit pas être « un site web reconditionné ». Pour GeForce NOW, ce n'est pas un problème tant que le reste de l'app existe (rétro, Xbox).
- **5.2.2** : si l'app affiche le contenu d'un service tiers, elle doit en avoir le droit selon ses conditions d'utilisation. **C'est le vrai point de risque pour GeForce NOW**, et pour xCloud aussi (déjà vrai pour le stream Xbox). XBPlay et OneCast sont acceptés malgré tout.
- **4.2.7 e** : « les clients légers pour des apps dans le cloud ne sont pas appropriés ». Cette règle vise les apps de bureau à distance. On ne s'en sert pas, mais il faut l'avoir en tête pour la fiche.

## 5. Décisions déjà prises (27/11/2026)

- Xbox Cloud Gaming **et** GeForce NOW dans la 1.1.
- Travail sur la branche `cloud`. Le build 33 n'est pas touché.
- Elhadji n'a pas encore de Game Pass. Essential (5 h) suffit pour tester.

## 6. Prochaine étape proposée

**Test sur un seul jeu, pour chaque service, avant tout écran :**
1. **GeForce NOW d'abord** (pas besoin de Game Pass) : un écran de test qui ouvre play.geforcenow.com dans une fenêtre web plein écran. On vérifie la connexion, la manette, le son et le tactile de NVIDIA.
2. **Xbox Cloud** dès qu'Elhadji a un Game Pass : un jeu lancé avec notre lecteur existant.

Ensuite, les maquettes dans `design/ecrans/`, à valider avant de coder les vrais écrans.

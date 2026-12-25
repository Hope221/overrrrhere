# Télé : recherche (étape 1)

Recherche faite le 28/11/2026. Rien n'est codé. Décisions d'Elhadji (28/11/2026) : câble USB-C → HDMI **et** AirPlay ; sur l'iPhone, un **écran au repos** seulement ; sur la télé, **toute l'app**, comme une console.

## 1. Comment iOS gère une télé

- Pour iOS, une télé branchée par câble ou par AirPlay est la même chose : un **écran connecté**. Apple : « The user can connect additional displays to an iOS device at any time using AirPlay or a physical cable. »
- **Par défaut, iOS recopie l'écran de l'iPhone** (« the system mirrors your app's primary display ») : bandes noires (l'iPhone est plus allongé qu'une télé), boutons tactiles visibles, image pas à la résolution de la télé.
- Pour afficher autre chose sur la télé, l'app demande à iOS un écran « non interactif » (rôle `windowExternalDisplayNonInteractive`) et y pose sa propre fenêtre, en plein écran. **Non interactif** : on ne touche pas la télé ; tout se fait à la manette (c'est déjà le cas de toute l'app).
- **Changement d'iOS 27** : l'app ne reçoit cet écran que si elle l'a annoncé (« scene accessory », `UISceneAccessory.externalNonInteractive`, enregistré sur la vue principale). Jusqu'à iOS 26, iOS le donnait tout seul. Il faut donc gérer les deux.
- Apple donne en exemple exactement notre cas : « a game might show its content on a connected display and show game controls on the built-in screen ».

Sources :
- Apple, « Presenting content on a connected display » : https://developer.apple.com/documentation/uikit/presenting-content-on-a-connected-display
- Forums Apple, iOS 27 : https://developer.apple.com/forums/thread/850825 et https://developer.apple.com/forums/thread/836437
- Forums Apple, sortir de la recopie : https://developer.apple.com/forums/thread/766398

## 2. Ce que ça veut dire pour overrrrhere

- **Expo 57 utilise déjà les « scènes »** d'iOS (`node_modules/expo/ios/AppDelegates/ExpoAppSceneDelegate.swift`, obligatoire avec iOS 27). C'est la base nécessaire : pas de changement de structure de l'app.
- **Idée technique** (à prouver) : quand une télé se connecte, notre module natif (`modules/manette`, Swift) crée la fenêtre de la télé et **y déplace toute l'interface de l'app** (React Native, lecteur du stream, émulateurs). Sur l'iPhone, il affiche à la place un écran natif au repos. Télé débranchée : l'interface revient sur l'iPhone, sans relancer le jeu.
- **Point incertain n° 1 : la taille.** L'interface est dessinée pour 852 × 393 (iPhone en paysage). Une télé est en 16:9 (par exemple 960 × 540 points en 1080p). React Native lit la taille de l'écran de l'iPhone à plusieurs endroits (`useWindowDimensions`) : il faudra lui donner celle de la télé, sinon les fonds et les grilles seront mal placés. Les marges de 56 pt (prévues pour l'encoche) peuvent être réduites sur la télé.
- **Point incertain n° 2 : les vues natives.** Le lecteur du stream (WebRTC) et les émulateurs (Metal) doivent continuer à dessiner une fois déplacés dans la fenêtre de la télé. Normalement oui, mais à vérifier sur le vrai iPhone.
- Bibliothèque existante : `react-native-external-display` (mybigday) affiche une partie de l'app sur la télé, mais elle n'a pas bougé depuis mars 2025 et ne dit rien de la nouvelle architecture de React Native ni d'iOS 27. Pas retenue : notre module Swift fera mieux, avec moins de code.
- **Son** : il suit l'image (HDMI ou AirPlay), géré par iOS. À vérifier avec le réglage du son du stream (`StreamAudio.m`).
- **AirPlay** : léger retard d'image, gênant dans les jeux rapides. Le câble n'en a presque pas. Aucun réglage à prévoir : c'est l'utilisateur qui choisit.
- **GeForce NOW** : c'est la page de NVIDIA dans une fenêtre web ; elle devrait suivre le reste de l'interface sur la télé. À vérifier.

## 3. Questions pour la maquette

1. **Écran au repos de l'iPhone** : « Playing on TV », batterie, heure. Que se passe-t-il **sans manette** ? (Sur la télé, on ne peut rien toucher.) Proposition : l'iPhone affiche « Connect your controller » et un bouton « Play on iPhone » qui ramène l'app sur le téléphone.
2. **DS et 3DS** : les deux écrans côte à côte (ou l'un au-dessus de l'autre) sur la télé. L'écran tactile du bas ne se touche plus : seuls les jeux jouables à la manette restent jouables.
3. **Wii** : pointeur au stick ou au gyroscope de la manette seulement (pas au toucher).
4. **Contrôles tactiles** : jamais sur la télé.

## 4. Prochaine étape proposée

**Preuve sur un seul système, avant toute maquette** (comme la SNES pour le rétro) : un build de test qui déplace l'app sur la télé quand on branche le câble, avec un écran au repos très simple sur l'iPhone. On regarde un jeu SNES puis le stream de la Xbox sur la télé. Si les deux s'affichent bien, on fait la maquette ; sinon, on s'arrête et on cherche une autre voie.

## 5. Preuve codée (28/11/2026, branche `tele`)

- `modules/manette/ios/TvDisplay.swift` : à la connexion d'une télé (`UIScreen.didConnectNotification`, câble ou AirPlay), une fenêtre sur la télé reçoit toute l'interface de l'app ; l'iPhone affiche un écran au repos provisoire (« Playing on TV », batterie, heure, et en petit une ligne de diagnostic). Débranchée : tout revient sur l'iPhone.
- Sur la télé, l'app garde 852 points de large ; la hauteur suit la télé (479 en 16:9) ; l'ensemble est agrandi pour remplir l'écran. Pour que le texte reste net, la fenêtre est dessinée à l'échelle finale (`traitOverrides.displayScale`, iOS 17+) : **à vérifier à l'œil**, c'est le point le plus incertain.
- `src/tv.ts` : donne à l'app la taille de la télé (`Dimensions.set`), rend celle de l'iPhone au débranchement.
- Allumée par `EXPO_PUBLIC_TV_TEST` (`eas.json`) : development et preview au début, production aussi depuis le 24/12/2026 (TestFlight). Sans cette valeur, le code natif est présent mais jamais allumé.
- Sans scènes iOS : le modèle d'app d'Expo 57 n'en déclare pas, et nos builds se font encore avec le SDK iOS 26.5. Avec Xcode 27 (obligatoire en avril 2027), il faudra passer à `UISceneAccessory`.

**Test (AirPlay d'abord, puis le câble)** : Centre de contrôle › Recopie de l'écran › la télé. À regarder : l'app remplit la télé sans bandes noires ; le texte est net ; l'iPhone affiche « Playing on TV » ; la manette pilote l'app sur la télé ; un jeu SNES puis la Xbox s'affichent ; le son sort de la télé ; arrêter la recopie ramène l'app sur l'iPhone. Noter la ligne de diagnostic de l'iPhone.

**Premier test (28/11/2026, AirPlay, build ffce5c34)** : pas de bandes noires, manette et le reste OK, **mais texte flou** : `traitOverrides.displayScale` ne suffit pas. Correction : chaque vue qui entre dans la fenêtre de la télé reçoit l'échelle finale (`contentScaleFactor`, et `contentsScale` pour les calques sans vue), en interceptant `UIView.didMoveToWindow` une fois la télé allumée ; retour à l'échelle de l'iPhone au débranchement. Les vues de WebKit (GeForce NOW) ne sont pas touchées.

## 6. Revue de la qualité d'image (28/11/2026, demandée par Elhadji)

Tout ce qui peut empêcher l'iPhone d'envoyer une image nette à la télé, et ce qui a été fait :

| Problème trouvé | Effet | Correction |
|---|---|---|
| Texte et icônes SVG dessinés à l'échelle de la télé (×1), puis agrandis ×2,25 | Texte flou (constaté) | Chaque vue qui se dessine elle-même (`draw(_:)`) est dessinée à l'échelle finale ; vérification toutes les 2 s, compteur « fixes » dans le diagnostic |
| Compensation de bord par défaut (`overscanCompensation = .scale`) | iOS réduit toute l'image sur les télés qui rognent leurs bords : tout est adouci | `.insetBounds` : pixels exacts, l'app se place dans la zone visible |
| App placée à une fraction de pixel (hauteur arrondie à 479 au lieu de 479,25) | Toute l'image décalée d'un tiers de pixel | Bords de la zone sur des pixels entiers, taille exacte |
| Résolution laissée au hasard | Parfois moins que 1080p | Le meilleur mode jusqu'à 1080p (AirPlay ne recopie pas au-delà ; 4K plus lourd et parfois à 30 images/s) |
| Émulateurs 3D (N64, PSP…) : image préparée aux pixels de l'iPhone (×3) | Réduite par iOS, donc adoucie | Aux pixels de la télé (`overrrrhereDrawScale`) |
| GameCube / Wii : écran de Dolphin à l'échelle 2 ou 3 | Agrandi ou réduit par iOS | Exactement l'échelle de la télé |
| Émulateurs calés sur l'écran de l'iPhone (120 Hz) | Images sautées ou doublées de temps en temps sur la télé | Cadence de l'écran de la télé (sauf télé en 50 Hz : celle de l'iPhone, pour garder la bonne vitesse) |
| Jeu rétro arrêté quand l'interface change de fenêtre | Brancher ou débrancher la télé relançait la partie | Arrêt seulement si la vue est vraiment partie (tour de boucle suivant) |
| Veille coupée au débranchement | L'iPhone pouvait se verrouiller en pleine partie Xbox | expo-keep-awake avec son propre nom (« tv ») |

Déjà nets sans rien faire : fonds, bordures, coins, ombres et dégradés (dessinés par iOS à la résolution de l'écran) ; images de bordure et d'ombre de React Native (préparées à l'échelle de l'iPhone, ×3) ; image du stream Xbox (1080p, affichée presque pixel pour pixel en 1080p) ; jeux 2D (image du jeu agrandie directement aux pixels de la télé, filtre « Sharp »).

**Limites qui restent** :
- AirPlay compresse l'image (comme une vidéo) : même parfaite à la source, elle reste un peu moins nette que par câble.
- Les petits décalages internes de React Native (placements au tiers de point) restent filtrés par iOS : impossible à éviter sans changer React Native, quasi invisible à distance de canapé.
- GeForce NOW (page web de NVIDIA) : WebKit choisit lui-même sa finesse ; la vidéo du jeu est nette, les menus de NVIDIA peuvent l'être moins.

**Test AirPlay du build cb46b453 (28/11/2026)** : « parfait » pour Elhadji. Diagnostic : TV 1920×1080, 60 Hz, overscan 0, app 852×479,2, ×2,254, 44 textes, **fixes 142** : iOS remettait l'échelle ×1 à des vues juste après leur arrivée, rattrapées par la vérification de 2 s (texte flou jusqu'à 2 s sur un nouvel écran). Correction : `setContentScaleFactor` intercepté sur la télé (toute autre échelle est remplacée par la bonne) et échelle revue au tour de boucle suivant l'arrivée. Diagnostic : « min × » = plus petite échelle vue avant correction (doit rester ×2,254), « fixes » doit rester à 0.

**Test AirPlay du build f5ca243d (28/11/2026) : VALIDÉ.** Diagnostic : TV 1920×1080 · 60 Hz · overscan 0 · app 852×479,2 · ×2,254 · 43 textes (min ×2,254) · **fixes 0** : chaque texte est dessiné à l'échelle de la télé dès son arrivée, plus aucune correction nécessaire. Reste à tester : le câble USB-C → HDMI (quand Elhadji aura l'adaptateur).

**Tests du build f5ca243d (28/11/2026, suite)** :
- « Continue » sur l'iPhone seul (sans télé) après avoir quitté un jeu rétro : **OK** (l'arrêt différé ne casse pas la sauvegarde auto).
- **Bug** : recopie arrêtée → l'iPhone restait sur « Playing on TV » ; recopie relancée → la télé recopiait l'écran au repos, le son du jeu continuait. Cause : à la déconnexion, iOS rapatrie la fenêtre de la télé sur l'iPhone avant la notification, donc `tvWindow.screen` n'était plus la télé et la déconnexion était ignorée. Correction : l'écran de la télé est retenu à part (`tvScreen`), et la vérification de 2 s ramène l'app sur l'iPhone si la télé a disparu sans notification.
- **Bug** : fin du grand titre (« VI » de GTA VI) qui se coupait un instant en changeant de tuile. Cause : la LayoutAnimation de la rangée animait aussi la largeur du titre ; le nouveau nom, dessiné dans l'ancienne largeur, était tronqué. Correction (HomeScreen) : titre, infos et boutons suivent la sélection au rendu suivant, hors de l'animation (une image plus tard).

**Tests du build cd107258 (28/11/2026) : VALIDÉ.** Recopie arrêtée en pleine partie rétro → l'app revient sur l'iPhone et le jeu continue ; recopie relancée → le jeu repasse sur la télé sans redémarrer ; titres de l'accueil sans défaut en changeant de tuile (télé et iPhone). **La preuve AirPlay est terminée.** Reste : le câble USB-C → HDMI (quand Elhadji aura l'adaptateur), puis la maquette télé avant le vrai code.

**Maquette télé validée par Elhadji le 28/11/2026** : https://claude.ai/artifact/9r7RBqtx7oUvaSFoUymMwk, détails dans `docs/ECRANS.md` section 10.

**Lots codés le 28/11/2026 (d'après la maquette, builds de test seulement)** :
1. Écran au repos de l'iPhone : `modules/manette/ios/TvRest.swift` (noir pur, atténué et glissant après 10 s, un toucher rallume ; phrase « câble » ou « AirPlay » d'après la sortie du son `AVAudioSession`, une phrase commune sinon ; heure au format de Appearance › 24-hour clock, `setTvClock24`). La ligne de diagnostic ne s'affiche plus : elle part dans les journaux (`[tv]`).
2. Sans manette : `TvDisplay.swift` suit les manettes (`GCControllerDidConnect` / `DidDisconnect`) ; « Play on iPhone » ramène l'app sur le téléphone (la télé recopie alors l'iPhone) et retient la télé ; une manette qui se connecte y renvoie l'app. JavaScript : `useOnTv()` (`src/tv.ts`), pas de contrôles tactiles sur la télé (`src/touch.ts`), « Connect your controller » version télé posée par `Root.tsx`, jeu rétro en pause (`RetroPlayScreen.tsx`).
3. DS / 3DS : stylet au stick droit, RT touche (`RetroView.swift`, prop `stylus`) ; étiquette « Stylus » et rappels (`DsScreens.tsx`).
4. Wii : « Touch » vise au stick droit sur la télé, sans changer le réglage du jeu ; Wii options sans Touch et « Touch works on the iPhone only. » ; notice « Pointer · Right stick » au branchement (`RetroPlayScreen.tsx`, `WiiScreens.tsx`).

**Son en AirPlay (test d'Elhadji du 29/11/2026, build 0f83b3b6) : le son restait sur l'iPhone.** Corrections (à tester au prochain build) :
- Stream Xbox / cloud (`StreamAudio.m`) : la catégorie « lecture + micro » de WebRTC n'a pas le droit de sortir en AirPlay sans l'option `AllowAirPlay` ; elle est ajoutée.
- Rétro (`RetroView.swift`, `RetroAudio`) : quand la sortie du son change en pleine partie (télé branchée), iOS arrête le moteur audio (`AVAudioEngineConfigurationChange`) ; il est maintenant relancé et suit la nouvelle sortie.

**Stream : toujours sur l'iPhone avec le build 7c01ef1d (test d'Elhadji du 29/11/2026).** `AllowAirPlay` ne suffisait pas : la sortie audio par défaut de WebRTC est celle d'un appel (unité « VoiceProcessingIO », anti-écho, catégorie « lecture + micro »), qu'iOS ne route pas vers la télé. Correction : `StreamAudio.m` donne à react-native-webrtc sa propre sortie (`WebRTCModuleOptions.audioDevice`, protocole `RTCAudioDevice` de WebRTC M124) : unité RemoteIO en lecture seule, 48 kHz stéréo 16 bits, catégorie `playback` comme le rétro. Le stream n'envoie aucun micro, donc rien ne se perd. Relance après un appel, un changement de sortie ou un redémarrage du service audio d'iOS. Si l'option est introuvable, WebRTC garde son ancienne sortie (réglage du 19/11).

**Validé par Elhadji le 29/11/2026 (build 959d9358) : tous les tests OK** (son du stream sur la télé en AirPlay, haut-parleurs sans télé, Bluetooth, retour sur l'iPhone à l'arrêt de la recopie, rétro inchangé).

**Câble USB-C → HDMI testé par Elhadji le 24/12/2026 (build 25470153, adaptateur Anker 332, HDMI 1.4) : l'image de l'app passe sur la télé.** Couleurs fausses (filtre orange et bleu-vert), mais **pas à cause de l'app** : le filtre est là aussi app fermée. Avec le même câble et la même prise de la télé, la Xbox a des couleurs normales. SDR, mode d'image de la télé, Night Shift, True Tone et filtres de couleur : sans effet. À réessayer avec un adaptateur HDMI 2.0. Aucun moyen public trouvé pour qu'une app iPhone mette la télé en mode jeu.

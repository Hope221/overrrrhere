# Module Succès (usage perso)

Ce module affiche, pour chaque jeu Xbox joué, les succès qui manquent : « Almost done » (avec une progression),
« To do » (les plus courants d'abord) et le nombre de secrets. Il est réservé à l'usage d'Elhadji et ne doit
**jamais** se retrouver dans la version App Store.

- **Ouverture** : menu rapide (bouton Menu) › Achievements.
- **Données** : la connexion Xbox de l'app (pas d'OpenXBL, pas de clé). Le cache est dans `succes-cache.json`
  (dossier Documents de l'app) et se rafraîchit avec X ou après 6 h.
- **Mythic** (le « platine » Xbox : tous les succès du jeu de base, sans les DLC) : pastille « MYTHIC 34/45 » dans
  l'en-tête, étiquette « ADD-ON » sur les succès qui ne comptent pas. Données du contrat 6 des succès (bloc
  `completion`, non documenté, vu le 30/10/2026) ; s'il disparaît, la pastille et l'étiquette disparaissent aussi.
- **Médaille Mythic** (`MythicMedal.tsx`, version 1 choisie le 30/10/2026) : devant le compteur des jeux Mythic et dans
  l'en-tête. Reflet une fois à la sélection ; apparition (retournement + onde) une fois quand un jeu devient Mythic
  depuis la dernière visite. Immobile avec « Reduce motion ».

## Quand il est allumé

| Build | Module |
|---|---|
| `npx expo start` (développement) | allumé (`__DEV__`) |
| EAS `development` et `preview` | allumé (`EXPO_PUBLIC_SUCCES=1` dans `eas.json`) |
| EAS `production` (TestFlight, App Store) | **éteint et absent du code de l'app** |

## Vérifier qu'il est absent de la production

```bash
npx expo export --clear --platform ios --output-dir <dossier temporaire>
grep -a -c "succes-cache.json" <dossier temporaire>/_expo/static/js/ios/*.hbc   # doit afficher 0
```

`--clear` est indispensable : sans lui, Metro peut réutiliser un ancien résultat.

## L'éteindre partout

Supprimer les deux blocs `"env": { "EXPO_PUBLIC_SUCCES": "1" }` dans `eas.json`. (Il reste visible en développement
local, via `__DEV__` dans `entry.ts`.)

## Le supprimer complètement

1. Supprimer le dossier `src/succes/`.
2. Supprimer les lignes marquées `Module Succès` dans `src/screens/QuickMenu.tsx` (import, type `'achievements'`,
   ligne du menu) et `src/screens/HomeScreen.tsx` (import, panneau `achievements`, action du menu, affichage).
3. Supprimer les blocs `env` de `eas.json`.
4. Vérifier avec `npx tsc --noEmit`.

Le fichier `succes-cache.json` reste sur l'iPhone jusqu'à la désinstallation de l'app (quelques Ko, sans effet).

import type { ComponentType, ReactElement } from 'react';

// Module Succès : le seul fichier que le reste de l'app importe (menu rapide et Home).
// Allumé en développement (__DEV__) et dans les builds EAS qui reçoivent EXPO_PUBLIC_SUCCES=1 (eas.json :
// development et preview). Éteint en production, donc absent de TestFlight et de l'App Store.
// Expo remplace ces deux valeurs au moment du build : en production la condition devient « false » et le require
// disparaît, le code du module n'est même pas inclus dans l'app (vérifié avec « npx expo export », voir README.md).

type Module = {
  AchievementsScreen: ComponentType<{ onClose: () => void }>;
  TrophyIcon: (props: { color: string }) => ReactElement;
};

const succes: Module | null = __DEV__ || process.env.EXPO_PUBLIC_SUCCES === '1' ? require('./AchievementsScreen') : null;

export const SuccesScreen = succes?.AchievementsScreen ?? null;

// Ligne « Achievements » du menu rapide, ou null quand le module est éteint.
export const succesMenuItem = succes ? { action: 'achievements' as const, label: 'Achievements', Icon: succes.TrophyIcon } : null;

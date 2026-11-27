import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

// Tuiles verticales de Home en Shelf (maquette « Accueil en jaquettes », validée le 31/10/2026).
// Une affiche 2:3 remplit la tuile. Toute autre image (boîte carrée, boîte SNES en largeur, photo choisie dans
// Edit tile) s'affiche entière, posée sur sa propre version floutée : rien n'est coupé.
// crop : écran-titre d'un jeu rétro sans boîte, recadré au centre sur toute la hauteur.
export function PosterArt({ uri, crop = false }: { uri: string; crop?: boolean }) {
  const [poster, setPoster] = useState(false); // déjà en 2:3 : le flou derrière ne servirait à rien

  if (crop) return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
  return (
    <>
      {!poster && (
        <>
          <Image source={{ uri }} style={[StyleSheet.absoluteFill, styles.ambient]} resizeMode="cover" blurRadius={14} />
          <View style={[StyleSheet.absoluteFill, styles.dim]} />
        </>
      )}
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode="contain"
        onLoad={(e) => {
          const { width, height } = e.nativeEvent.source;
          setPoster(height > 0 && Math.abs(width / height - 2 / 3) < 0.03);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Agrandi pour que les bords flous ne laissent pas de liseré clair.
  ambient: {
    transform: [{ scale: 1.25 }],
  },
  dim: {
    backgroundColor: 'rgba(10,10,12,0.38)',
  },
});

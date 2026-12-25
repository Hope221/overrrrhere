import { useEffect, useRef } from 'react';
import { Animated, Easing, Image, ImageSourcePropType, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { useSettings } from '../settings';
import { colors, fonts } from '../ui/theme';

// Dessins du cloud (maquette « overrrrhere · Cloud » du 27/11/2026, Main.dc.html et CloudTile.dc.html de la maquette).
// Nos propres visuels : jamais le logo de NVIDIA ni celui de Xbox, seulement leurs noms écrits en Figtree.

// Fonds dessinés pour la maquette (aucune image d'un jeu ou d'une marque), 1920 × 1080.
export const CLOUD_IMAGE = require('../../assets/images/cloud-fond.jpg'); // ciel de nuit, nuages, lune
export const GFN_IMAGE = require('../../assets/images/gfn-fond.jpg'); // lumière verte sur un sol en perspective
const IMAGE_RATIO = 16 / 9;

// Image qui remplit son cadre en gardant le point choisi (x, y de 0 à 1) dans le champ : l'« object-position »
// du design, que l'Image de React Native n'a pas.
export function FocalImage({ source, width, height, x = 0.5, y = 0.5 }: { source: ImageSourcePropType; width: number; height: number; x?: number; y?: number }) {
  const wide = width / height > IMAGE_RATIO;
  const imageWidth = wide ? width : height * IMAGE_RATIO;
  const imageHeight = wide ? width / IMAGE_RATIO : height;
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Image
        source={source}
        style={{ position: 'absolute', left: (width - imageWidth) * x, top: (height - imageHeight) * y, width: imageWidth, height: imageHeight }}
      />
    </View>
  );
}

// ---------- Icônes (24 × 24, trait 1,7) ----------

// Nuage avec un petit « play » : la tuile Cloud. Le « play » évite de la confondre avec le nuage « dans iCloud »
// des jeux rétro.
export function CloudPlayIcon({ size = 22, color = 'rgba(255,255,255,0.88)' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1 0 8.5z" />
      <Path d="M10.6 11.4v4.4l3.6-2.2z" fill={color} strokeWidth={1.2} />
    </Svg>
  );
}

// Écran : GeForce NOW dans Settings › Cloud.
export function GfnIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.white} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={4.5} width={18} height={12} rx={2} />
      <Path d="M9 20h6M12 16.5V20" />
    </Svg>
  );
}

// « Your NVIDIA account » et « Controller or touch » (page Cloud, onglet GeForce NOW).
export function AccountIcon({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21a8 8 0 0 1 16 0" />
    </Svg>
  );
}

export function PadIcon({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6.5 6h11A3.5 3.5 0 0 1 21 9.5l.8 5.6a2.4 2.4 0 0 1-4.2 1.9L15 14H9l-2.6 3a2.4 2.4 0 0 1-4.2-1.9L3 9.5A3.5 3.5 0 0 1 6.5 6z" />
    </Svg>
  );
}

// Pastille orange « NEW » à côté du titre de la tuile Cloud, jusqu'à la première visite de la page.
export function NewBadge() {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>NEW</Text>
    </View>
  );
}

// ---------- Fonds plein écran de Home ----------

// Tuile Cloud choisie : ciel de nuit, et un grand nuage au trait qui respire (5 s ; fixe avec Reduce motion).
export function CloudBackdrop() {
  const { width, height } = useWindowDimensions();
  const { reduceMotion } = useSettings();
  const glow = useRef(new Animated.Value(0.7)).current;

  useEffect(() => {
    if (reduceMotion) {
      glow.setValue(0.7);
      return;
    }
    const half = { duration: 2500, easing: Easing.inOut(Easing.sin), useNativeDriver: true };
    const loop = Animated.loop(Animated.sequence([Animated.timing(glow, { ...half, toValue: 0.9 }), Animated.timing(glow, { ...half, toValue: 0.55 })]));
    loop.start();
    return () => loop.stop();
  }, [reduceMotion]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <FocalImage source={CLOUD_IMAGE} width={width} height={height} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow }]}>
        <Svg width={width} height={height} viewBox="0 0 852 393" preserveAspectRatio="xMidYMid slice">
          <G transform="translate(560 92)" fill="none" stroke="#C9D8FF" strokeLinecap="round" strokeLinejoin="round">
            <Path d="M52 150a46 46 0 0 1-6-91.6A62 62 0 0 1 166 46a41 41 0 0 1 8 82.4z" strokeWidth={2} opacity={0.6} />
            <Path d="M52 150a46 46 0 0 1-6-91.6A62 62 0 0 1 166 46a41 41 0 0 1 8 82.4z" strokeWidth={14} opacity={0.06} />
            <Path d="M98 72v50l40-25z" fill="#C9D8FF" stroke="none" opacity={0.75} />
          </G>
        </Svg>
      </Animated.View>
    </View>
  );
}

// GeForce NOW épinglé et choisi : la lumière verte.
export function GfnBackdrop() {
  const { width, height } = useWindowDimensions();
  return (
    <View style={StyleSheet.absoluteFill}>
      <FocalImage source={GFN_IMAGE} width={width} height={height} x={0.7} y={0.6} />
    </View>
  );
}

// ---------- Tuiles de Home ----------

// GeForce NOW épinglé : notre visuel vert et son nom en Figtree ExtraBold.
// Classic : nom à gauche, centré en hauteur (14 pt à 128 de large). Shelf et Cinema : nom en haut (17 pt à 108).
export function GfnTileArt({ width, height, vertical }: { width: number; height: number; vertical: boolean }) {
  const size = vertical ? (17 * width) / 108 : (14 * width) / 128;
  const name = (
    <Text style={[styles.gfnName, { fontSize: size, lineHeight: size * 1.05, letterSpacing: -0.01 * size }]}>
      GeForce{'\n'}NOW
    </Text>
  );
  return (
    <View style={StyleSheet.absoluteFill}>
      <FocalImage source={GFN_IMAGE} width={width} height={height} x={vertical ? 0.68 : 0.7} y={0.6} />
      {vertical ? (
        <View style={[styles.gfnNameTop, { paddingTop: (16 * width) / 108, paddingHorizontal: (12 * width) / 108 }]}>{name}</View>
      ) : (
        <View style={styles.gfnNameLeft}>{name}</View>
      )}
    </View>
  );
}

// Tuile Cloud en affiche (Shelf, Cinema), sous le nom « Cloud » : le ciel, et ce qu'il y a dedans en éventail
// (maquette CloudTile, mesures à 130 de large) : deux jeux Xbox Cloud et GeForce NOW. Sans jeu cloud : GeForce NOW seul.
export function CloudPosterArt({ width, height, posters = [] }: { width: number; height: number; posters?: string[] }) {
  const w = width / 130;
  const card = { width: 42 * w, height: 63 * w };
  const gfn = <FocalImage source={GFN_IMAGE} width={card.width} height={card.height} x={0.7} y={0.6} />;
  const poster = (uri: string) => <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { opacity: 0.7 }]}>
        <FocalImage source={CLOUD_IMAGE} width={width} height={height} x={0.75} y={0.2} />
      </View>
      {posters.length === 0 ? (
        <View style={[styles.miniPoster, { left: 44 * w, top: 34 * w, ...card }]}>{gfn}</View>
      ) : (
        <>
          {posters[1] && (
            <View style={[styles.miniPoster, { left: 22 * w, top: 40 * w, ...card, transform: [{ translateX: -4 * w }, { translateY: 4 * w }, { rotate: '-9deg' }] }]}>
              {poster(posters[1])}
            </View>
          )}
          <View style={[styles.miniPoster, { left: 66 * w, top: 40 * w, ...card, transform: [{ translateX: 4 * w }, { translateY: 4 * w }, { rotate: '9deg' }] }]}>
            {gfn}
          </View>
          <View style={[styles.miniPoster, { left: 44 * w, top: 34 * w, ...card }]}>{poster(posters[0])}</View>
        </>
      )}
    </>
  );
}

// Étiquette « CLOUD » d'un jeu Xbox Cloud épinglé (maquette CloudTile) : la même règle que « NES » ou « GAME BOY ».
export function CloudChip({ small = false }: { small?: boolean }) {
  return (
    <View style={[styles.chip, small && styles.chipSmall]}>
      <Text style={styles.chipText}>CLOUD</Text>
    </View>
  );
}

// Tuile « All cloud games » (page Cloud) : quatre carrés.
export function AllGamesIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.88)" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={4} y={4} width={7} height={7} rx={1.5} />
      <Rect x={13} y={4} width={7} height={7} rx={1.5} />
      <Rect x={4} y={13} width={7} height={7} rx={1.5} />
      <Rect x={13} y={13} width={7} height={7} rx={1.5} />
    </Svg>
  );
}

// Coche blanche « Pinned to home » sur une tuile de la page Cloud.
export function PinnedMark() {
  return (
    <View style={styles.pinned}>
      <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      </Svg>
    </View>
  );
}

// Petite flèche vers le bas de la rangée suivante (page Cloud).
export function ChevronDown() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9l6 6 6-6" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  badge: {
    height: 18,
    paddingHorizontal: 7,
    borderRadius: 5,
    backgroundColor: colors.orange,
    justifyContent: 'center',
  },
  badgeText: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 10,
    letterSpacing: 0.6,
  },
  gfnName: {
    color: colors.white,
    fontFamily: fonts.extraBold,
  },
  gfnNameLeft: {
    position: 'absolute',
    left: 12,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  gfnNameTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
  chip: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    height: 16,
    paddingHorizontal: 6,
    borderRadius: 5,
    backgroundColor: 'rgba(10,10,12,0.78)',
    justifyContent: 'center',
  },
  chipSmall: {
    left: 5,
    bottom: 5,
    paddingHorizontal: 5,
  },
  chipText: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  pinned: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
  },
  miniPoster: {
    position: 'absolute',
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: colors.tileBackground,
    boxShadow: '0 4px 12px rgba(0,0,0,0.6)',
  },
});

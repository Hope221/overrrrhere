import { useEffect, useId, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useSettings } from '../settings';

// Module Succès : médaille des jeux Mythic (le « platine » Xbox), version 1 choisie par Elhadji le 30/10/2026
// (planche : claude.ai/artifact/GiVCLUiQrWEWRhfZGgcoid).
// Trois couches : le métal platine, le reflet, puis le trophée gravé (le reflet ne passe jamais sur la gravure).
// - glint : à la sélection d'un jeu Mythic, la médaille pivote et un reflet passe (0,66 s), une fois ;
// - unlock : le jour où l'app découvre un nouveau Mythic, elle se retourne, rebondit et une onde part (1,26 s), une fois.
// Avec « Reduce motion », elle est là, immobile.

const CUP = 'M6.4 3.2h11.2v5c0 3.2-2.5 5.8-5.6 5.8S6.4 11.4 6.4 8.2z';
const HANDLES = 'M6.6 5.1H4.1v.9c0 2.1 1.5 3.8 3.6 4.1M17.4 5.1h2.5v.9c0 2.1-1.5 3.8-3.6 4.1';
const SMOOTH = Easing.bezier(0.4, 0, 0.2, 1);
const SNAP = Easing.bezier(0.2, 0.8, 0.2, 1);

type Props = {
  size: number;
  glint?: boolean; // passe à true : un reflet
  unlock?: boolean; // true au premier affichage : l'apparition
  onUnlocked?: () => void;
};

export function MythicMedal({ size, glint = false, unlock = false, onUnlocked }: Props) {
  const { reduceMotion } = useSettings();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const turn = useRef(new Animated.Value(0)).current; // degrés autour de l'axe vertical
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(unlock && !reduceMotion ? 0 : 1)).current;
  const sweep = useRef(new Animated.Value(0)).current; // 0 = reflet à gauche, 1 = sorti à droite
  const ring = useRef(new Animated.Value(0)).current; // onde : 0 = invisible
  const ringScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!unlock) return;
    if (reduceMotion) return onUnlocked?.();
    const anim = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.sequence([
        Animated.parallel([
          Animated.timing(turn, { toValue: 12, duration: 390, easing: SNAP, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1.2, duration: 390, easing: SNAP, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(turn, { toValue: -4, duration: 180, easing: SNAP, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 0.96, duration: 180, easing: SNAP, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(turn, { toValue: 0, duration: 150, easing: SNAP, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1, duration: 150, easing: SNAP, useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(240),
        Animated.timing(ring, { toValue: 0.9, duration: 60, useNativeDriver: true }),
        Animated.parallel([
          Animated.timing(ring, { toValue: 0, duration: 720, easing: Easing.out(Easing.ease), useNativeDriver: true }),
          Animated.timing(ringScale, { toValue: 2.6, duration: 720, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(660),
        Animated.timing(sweep, { toValue: 1, duration: 600, easing: SMOOTH, useNativeDriver: true }),
      ]),
    ]);
    turn.setValue(-180);
    scale.setValue(0.4);
    sweep.setValue(0);
    ringScale.setValue(1);
    anim.start(({ finished }) => finished && onUnlocked?.());
    return () => {
      anim.stop();
      rest();
    };
  }, [unlock]);

  useEffect(() => {
    if (!glint || unlock || reduceMotion) return;
    sweep.setValue(0);
    const anim = Animated.parallel([
      Animated.sequence([
        Animated.parallel([
          Animated.timing(turn, { toValue: -24, duration: 300, easing: SMOOTH, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1.06, duration: 300, easing: SMOOTH, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(turn, { toValue: 0, duration: 360, easing: SMOOTH, useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1, duration: 360, easing: SMOOTH, useNativeDriver: true }),
        ]),
      ]),
      Animated.timing(sweep, { toValue: 1, duration: 660, easing: SMOOTH, useNativeDriver: true }),
    ]);
    anim.start();
    return () => {
      anim.stop();
      rest();
    };
  }, [glint]);

  // Interrompue (changement de jeu, écran fermé) : la médaille reprend sa pose, jamais à moitié tournée.
  function rest() {
    turn.setValue(0);
    scale.setValue(1);
    opacity.setValue(1);
    ring.setValue(0);
  }

  const rotateY = turn.interpolate({ inputRange: [-180, 180], outputRange: ['-180deg', '180deg'] });
  const streak = size * 0.42;
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-size * 0.6, size * 1.2] });
  const round = { width: size, height: size, borderRadius: size / 2 };

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View pointerEvents="none" style={[styles.ring, round, { opacity: ring, transform: [{ scale: ringScale }] }]} />
      <Animated.View style={[styles.medal, round, { opacity, transform: [{ perspective: size * 3.75 }, { rotateY }, { scale }] }]}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Defs>
            <LinearGradient id={`${id}m`} x1="0.2" y1="0" x2="0.8" y2="1">
              <Stop offset="0" stopColor="#F7F9FB" />
              <Stop offset="0.36" stopColor="#D3DAE2" />
              <Stop offset="0.58" stopColor="#8A96A6" />
              <Stop offset="0.8" stopColor="#C4CCD6" />
              <Stop offset="1" stopColor="#E6EBF0" />
            </LinearGradient>
            <RadialGradient id={`${id}h`} cx="0.32" cy="0.18" r="0.5">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.95} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={12} cy={12} r={12} fill={`url(#${id}m)`} />
          <Circle cx={12} cy={12} r={12} fill={`url(#${id}h)`} />
          <Circle cx={12} cy={12} r={10.6} fill="none" stroke="rgba(10,10,12,0.28)" strokeWidth={0.8} />
          <Circle cx={12} cy={12} r={11.5} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={0.6} />
        </Svg>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, round, styles.clip]}>
          <Animated.View style={[styles.streak, { width: streak, height: size * 1.6, top: -size * 0.3, transform: [{ translateX }, { rotate: '22deg' }] }]}>
            <Svg width={streak} height={size * 1.6}>
              <Defs>
                <LinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                  <Stop offset="0.25" stopColor="#FFFFFF" stopOpacity={0.18} />
                  <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.95} />
                  <Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={0.18} />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect width={streak} height={size * 1.6} fill={`url(#${id}s)`} />
            </Svg>
          </Animated.View>
        </View>
        <Svg width={size} height={size} viewBox="0 0 24 24" style={StyleSheet.absoluteFill}>
          <G transform="translate(3.36 4.16) scale(0.72)" fill="#0A0A0C" stroke="#0A0A0C" strokeLinejoin="round" strokeLinecap="round">
            <Path d={CUP} strokeWidth={0.6} />
            <Path d={HANDLES} fill="none" strokeWidth={1.9} />
            <Rect x={10.7} y={13.4} width={2.6} height={3.2} stroke="none" />
            <Rect x={7.4} y={16.6} width={9.2} height={3} rx={0.9} stroke="none" />
          </G>
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: 'rgba(230,236,242,0.9)',
  },
  medal: {
    shadowColor: '#000000',
    shadowOpacity: 0.65,
    shadowRadius: 1.5,
    shadowOffset: { width: 0, height: 1 },
  },
  clip: {
    overflow: 'hidden',
  },
  streak: {
    position: 'absolute',
    left: 0,
  },
});

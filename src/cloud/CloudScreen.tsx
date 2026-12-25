import { useEffect, useRef, useState } from 'react';
import { Pressable } from 'react-native';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { getSettings, updateSettings, useSettings } from '../settings';
import { togglePin, useTiles } from '../tiles';
import { ButtonHint, PrimaryButton, TonalButton, ViewGlyph } from '../ui/components';
import { useBattery, useClock } from '../ui/device';
import { BatteryIcon } from '../ui/icons';
import { useInput } from '../ui/input';
import { colors, fonts, layout } from '../ui/theme';
import { AccountIcon, FocalImage, GFN_IMAGE, PadIcon } from './art';
import { CloudAllScreen } from './CloudAllScreen';
import { CloudDetailsScreen } from './CloudDetailsScreen';
import { GFN_PIN } from './gfn';
import { XboxCloudTab } from './XboxCloudTab';
import { CloudGame } from './xcloud';

// Page Cloud (maquette « overrrrhere · Cloud » du 27/11/2026, CloudXbox et CloudGfn) : ouverte par la tuile Cloud
// de Home. Un onglet par service, LB / RB pour passer de l'un à l'autre (les pastilles se touchent aussi).
// Xbox Cloud Gaming : src/cloud/XboxCloudTab.tsx. GeForce NOW : A Open GeForce NOW ; Y Pin / Unpin from home ; B Back.

export type CloudTab = 'xbox' | 'gfn';
const SERVICES: { id: CloudTab; label: string }[] = [
  { id: 'xbox', label: 'Xbox Cloud Gaming' },
  { id: 'gfn', label: 'GeForce NOW' },
];

type Props = {
  initialTab?: CloudTab; // retour de GeForce NOW : son onglet
  onClose: () => void;
  onOpenGfn: () => void;
  onPlay: (game: CloudGame) => void;
  onSignIn: () => void;
};

// Écrans ouverts depuis l'onglet Xbox : All cloud games, Details.
type Sub = null | { name: 'all' } | { name: 'details'; game: CloudGame };

export function CloudScreen({ initialTab = 'xbox', onClose, onOpenGfn, onPlay, onSignIn }: Props) {
  const [tab, setTab] = useState<CloudTab>(initialTab);
  const [sub, setSub] = useState<Sub>(null);

  // Première visite : la pastille NEW de la tuile Cloud disparaît.
  useEffect(() => {
    if (!getSettings().cloudSeen) updateSettings({ cloudSeen: true });
  }, []);

  function moveTab(direction: -1 | 1) {
    const index = SERVICES.findIndex((s) => s.id === tab) + direction;
    if (index >= 0 && index < SERVICES.length) setTab(SERVICES[index].id);
  }

  return (
    <View style={styles.screen}>
      {tab === 'xbox' ? (
        <XboxCloudTab
          enabled={sub === null}
          onPlay={onPlay}
          onDetails={(game) => setSub({ name: 'details', game })}
          onAll={() => setSub({ name: 'all' })}
          onClose={onClose}
          onTab={moveTab}
          onSignIn={onSignIn}
          onGfn={() => setTab('gfn')}
        />
      ) : (
        <GfnTab onClose={onClose} onOpenGfn={onOpenGfn} onTab={moveTab} />
      )}

      <View style={styles.topBar}>
        <View style={styles.tabs}>
          <Text style={styles.title}>Cloud</Text>
          <Text style={styles.bumper}>LB</Text>
          {SERVICES.map((service) => {
            const on = service.id === tab;
            return (
              <Pressable key={service.id} onPress={() => setTab(service.id)} style={[styles.tab, on && styles.tabOn]}>
                <Text style={[styles.tabText, on && styles.tabTextOn]}>{service.label}</Text>
              </Pressable>
            );
          })}
          <Text style={styles.bumper}>RB</Text>
        </View>
        <Status />
      </View>

      {sub?.name === 'all' && <CloudAllScreen onPlay={onPlay} onClose={() => setSub(null)} />}
      {sub?.name === 'details' && <CloudDetailsScreen game={sub.game} onPlay={onPlay} onClose={() => setSub(null)} />}
    </View>
  );
}

// Onglet GeForce NOW (maquette CloudGfn) : une seule porte vers le lecteur de NVIDIA.
function GfnTab({ onClose, onOpenGfn, onTab }: { onClose: () => void; onOpenGfn: () => void; onTab: (direction: -1 | 1) => void }) {
  const { width, height } = useWindowDimensions();
  const { reduceMotion } = useSettings();
  const tiles = useTiles();
  const pinned = (tiles.pinned ?? []).includes(GFN_PIN);
  const glow = useRef(new Animated.Value(1)).current;

  // La lumière verte pulse doucement (6 s ; fixe avec Reduce motion).
  useEffect(() => {
    if (reduceMotion) {
      glow.setValue(1);
      return;
    }
    const half = { duration: 3000, easing: Easing.inOut(Easing.sin), useNativeDriver: true };
    const loop = Animated.loop(Animated.sequence([Animated.timing(glow, { ...half, toValue: 0.85 }), Animated.timing(glow, { ...half, toValue: 1 })]));
    loop.start();
    return () => loop.stop();
  }, [reduceMotion]);

  useInput((button) => {
    if (button === 'LB') onTab(-1);
    if (button === 'RB') onTab(1);
    if (button === 'A') onOpenGfn();
    if (button === 'Y') togglePin(GFN_PIN);
    if (button === 'B') onClose();
  });

  return (
    <View style={[StyleSheet.absoluteFill, styles.gfnScreen]}>
      {/* Fond : notre visuel vert, décalé de 60 pt vers la droite, assombri à gauche et en haut. */}
      <Animated.View style={[styles.art, { opacity: glow }]}>
        <FocalImage source={GFN_IMAGE} width={width} height={height} x={0.6} y={0.6} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, styles.shadeLeft]} />
      <View style={styles.shadeTop} />

      <View style={styles.content}>
        <Text style={styles.kicker}>PC GAMES IN THE CLOUD</Text>
        <Text style={styles.name}>GeForce NOW</Text>
        <Text style={styles.text}>Your games from Steam, Epic Games and more, on NVIDIA's servers.</Text>

        <View style={styles.facts}>
          <View style={styles.fact}>
            <AccountIcon color={colors.textSecondary} />
            <Text style={styles.factText}>Your NVIDIA account</Text>
          </View>
          <View style={styles.fact}>
            <PadIcon color={colors.textSecondary} />
            <Text style={styles.factText}>Controller or touch</Text>
          </View>
        </View>

        <View style={styles.buttons}>
          <View style={styles.primaryShadow}>
            <PrimaryButton label="Open GeForce NOW" onPress={onOpenGfn} />
          </View>
          <TonalButton glyph="Y" label={pinned ? 'Unpin from home' : 'Pin to home'} onPress={() => togglePin(GFN_PIN)} />
        </View>
      </View>

      <View style={styles.footer}>
        <View style={styles.reminder}>
          <Text style={styles.reminderText}>To come back during a game:</Text>
          <View style={styles.glyph}>
            <ViewGlyph size={10} />
          </View>
          <Text style={styles.reminderText}>+</Text>
          <View style={styles.glyph}>
            <Svg width={9} height={9} viewBox="0 0 10 10" fill="none" stroke={colors.white} strokeWidth={1.4} strokeLinecap="round">
              <Path d="M1.5 2.5h7M1.5 5h7M1.5 7.5h7" />
            </Svg>
          </View>
          <Text style={styles.reminderText}>or the logo button</Text>
        </View>
        <ButtonHint glyph="B" label="Back" onPress={onClose} />
      </View>
    </View>
  );
}

// Batterie et heure, en haut à droite (comme la barre de Home).
function Status() {
  const battery = useBattery();
  const clock = useClock();
  return (
    <View style={styles.status}>
      <View style={styles.battery}>
        <BatteryIcon level={battery.level} />
        {battery.percent !== null && <Text style={styles.batteryText}>{battery.percent}%</Text>}
      </View>
      <Text style={styles.clock}>{clock}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    backgroundColor: colors.ink,
  },
  gfnScreen: {
    backgroundColor: '#050605',
  },
  art: {
    position: 'absolute',
    left: 60,
    top: 0,
  },
  shadeLeft: {
    experimental_backgroundImage: 'linear-gradient(90deg, rgba(5,6,5,0.96) 0%, rgba(5,6,5,0.7) 36%, rgba(5,6,5,0) 66%)',
  },
  shadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 110,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(5,6,5,0.8) 0%, rgba(5,6,5,0) 100%)',
  },
  // ---------- Barre du haut ----------
  topBar: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    top: 14,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    marginRight: 10,
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.22,
  },
  bumper: {
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.6)',
    color: 'rgba(255,255,255,0.85)',
    fontFamily: fonts.extraBold,
    fontSize: 10,
    lineHeight: 17,
  },
  tab: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  tabOn: {
    backgroundColor: colors.white,
  },
  tabText: {
    color: colors.white,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  tabTextOn: {
    color: colors.ink,
    fontFamily: fonts.bold,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  battery: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  batteryText: {
    color: 'rgba(255,255,255,0.9)',
    fontFamily: fonts.medium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  clock: {
    color: 'rgba(255,255,255,0.9)',
    fontFamily: fonts.semiBold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  // ---------- Texte et boutons ----------
  content: {
    position: 'absolute',
    left: layout.sideMargin,
    top: 92,
    width: 440,
  },
  kicker: {
    color: 'rgba(255,255,255,0.6)',
    fontFamily: fonts.extraBold,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 1.54,
  },
  name: {
    marginTop: 6,
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -0.8,
  },
  text: {
    marginTop: 8,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  facts: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 18,
  },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  factText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  buttons: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryShadow: {
    borderRadius: 999,
    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
  },
  // ---------- Bas de l'écran ----------
  footer: {
    position: 'absolute',
    left: layout.sideMargin,
    right: layout.sideMargin,
    bottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reminder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reminderText: {
    color: 'rgba(255,255,255,0.6)',
    fontFamily: fonts.regular,
    fontSize: 12,
  },
  glyph: {
    width: 18,
    height: 18,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.hintBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

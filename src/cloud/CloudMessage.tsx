import { BlurView } from 'expo-blur';
import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { PrimaryButton, SecondaryButton } from '../ui/components';
import { colors, fonts, layout } from '../ui/theme';
import { AccountIcon } from './art';

// Message au centre de l'écran (maquette « overrrrhere · Cloud » : CloudSignIn, CloudNoPlan, CloudBusy,
// CloudOutOfTime) : icône dans un carré de verre, titre, phrase, deux boutons. Jamais de lien d'achat.

export type MessageIcon = 'cloud' | 'noCloud' | 'busy' | 'time';

type Button = { label: string; glyph: string; onPress: () => void };

type Props = {
  icon: MessageIcon;
  title: string;
  text: string;
  account?: string | null; // CloudNoPlan : le compte Microsoft concerné (gamertag)
  primary: Button;
  secondary?: Button;
  top?: number; // place laissée à la barre du haut (page Cloud : 46)
};

export function CloudMessage({ icon, title, text, account, primary, secondary, top = 0 }: Props) {
  return (
    <View style={[styles.layout, { top }]}>
      <View style={styles.iconBox}>
        <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
        <MessageGlyph icon={icon} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
      {account && (
        <View style={styles.account}>
          <AccountIcon color="rgba(255,255,255,0.55)" />
          <Text style={styles.accountText}>{account}</Text>
        </View>
      )}
      <View style={[styles.buttons, account ? { marginTop: 20 } : null]}>
        <PrimaryButton glyph={primary.glyph} label={primary.label} onPress={primary.onPress} />
        {secondary && (secondary.glyph.length > 1 ? <BumperButton {...secondary} /> : <SecondaryButton {...secondary} />)}
      </View>
    </View>
  );
}

// Bouton secondaire avec un glyphe de gâchette (« RB GeForce NOW », CloudSignIn) : glyphe en rectangle arrondi.
function BumperButton({ label, glyph, onPress }: Button) {
  return (
    <Pressable onPress={onPress} style={styles.bumperButton}>
      <View style={styles.bumperGlyph}>
        <Text style={styles.bumperGlyphText}>{glyph}</Text>
      </View>
      <Text style={styles.bumperLabel}>{label}</Text>
    </Pressable>
  );
}

function MessageGlyph({ icon }: { icon: MessageIcon }) {
  const cloud = 'M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1 0 8.5z';
  const paths: Record<MessageIcon, ReactNode> = {
    cloud: (
      <>
        <Path d={cloud} />
        <Path d="M10.6 11.4v4.4l3.6-2.2z" fill={colors.white} strokeWidth={1.2} />
      </>
    ),
    noCloud: (
      <>
        <Path d={cloud} />
        <Path d="M4 4l16 16" />
      </>
    ),
    busy: (
      <>
        <Path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1 0 8" />
        <Path d="M12 12v4" />
        <Path d="M12 19.5h.01" />
      </>
    ),
    time: (
      <>
        <Path d="M7 3h10M7 21h10" />
        <Path d="M8 3v3.5a4 4 0 0 0 1.6 3.2L12 12l2.4-2.3A4 4 0 0 0 16 6.5V3" />
        <Path d="M8 21v-3.5a4 4 0 0 1 1.6-3.2L12 12l2.4 2.3a4 4 0 0 1 1.6 3.2V21" />
      </>
    ),
  };
  const size = icon === 'cloud' || icon === 'noCloud' ? 28 : 26;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colors.white} strokeWidth={icon === 'cloud' || icon === 'noCloud' ? 1.6 : 1.7} strokeLinecap="round" strokeLinejoin="round">
      {paths[icon]}
    </Svg>
  );
}

const styles = StyleSheet.create({
  layout: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: layout.sideMargin,
    paddingBottom: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 18,
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.24,
    textAlign: 'center',
  },
  text: {
    marginTop: 6,
    width: 460,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  account: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  accountText: {
    color: 'rgba(255,255,255,0.55)',
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  buttons: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bumperButton: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 10,
    paddingRight: 22,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  bumperGlyph: {
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.hintBorder,
    justifyContent: 'center',
  },
  bumperGlyphText: {
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 10,
  },
  bumperLabel: {
    color: colors.white,
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
});

import { Image, StyleSheet, Text, View } from 'react-native';

import { togglePin, useTiles } from '../tiles';
import { ButtonHint, PrimaryButton, TonalButton } from '../ui/components';
import { useInput } from '../ui/input';
import { colors, fonts, layout } from '../ui/theme';
import { CloudGame, cloudPin } from './xcloud';

// Details d'un jeu Xbox Cloud (bouton « Details » / View de la page Cloud, maquette CloudXbox ; jeu épinglé sur Home).
// Même mise en page que Game details (design/ecrans/GameDetails.dc.html), sans les blocs que le cloud ne donne pas
// (dernière partie, succès) ni « Edit tile ». Manette : A Play ; Y Pin / Unpin from home ; B Back.

type Props = {
  game: CloudGame;
  onPlay: (game: CloudGame) => void;
  onClose: () => void;
};

export function CloudDetailsScreen({ game, onPlay, onClose }: Props) {
  const tiles = useTiles();
  const pin = cloudPin(game.titleId);
  const pinned = (tiles.pinned ?? []).includes(pin);

  useInput((button) => {
    if (button === 'A') onPlay(game);
    if (button === 'Y') togglePin(pin);
    if (button === 'B') onClose();
  });

  const subtitle = [game.publisher, game.genres[0], 'Xbox Cloud Gaming'].filter(Boolean).join(' · ');

  return (
    <View style={styles.screen}>
      {game.background && <Image source={{ uri: game.background }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      <View style={[StyleSheet.absoluteFill, styles.shadeLeft]} />
      <View style={[StyleSheet.absoluteFill, styles.shadeBottom]} />

      <View style={styles.content}>
        <View style={{ flexGrow: 1 }} />
        {game.tile && <Image source={{ uri: game.tile }} style={styles.tile} resizeMode="cover" />}
        <Text style={styles.title} numberOfLines={1}>
          {game.name}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
        {game.description && (
          <Text style={styles.description} numberOfLines={3}>
            {game.description}
          </Text>
        )}

        <View style={styles.actions}>
          <View style={styles.buttons}>
            <PrimaryButton label="Play" onPress={() => onPlay(game)} />
            <TonalButton glyph="Y" label={pinned ? 'Unpin from home' : 'Pin to home'} onPress={() => togglePin(pin)} />
          </View>
          <ButtonHint glyph="B" label="Back" onPress={onClose} />
        </View>
      </View>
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
    backgroundColor: colors.ink,
  },
  shadeLeft: {
    experimental_backgroundImage: 'linear-gradient(90deg, rgba(8,8,10,0.94) 0%, rgba(8,8,10,0.82) 42%, rgba(8,8,10,0.2) 72%, rgba(8,8,10,0) 100%)',
  },
  shadeBottom: {
    experimental_backgroundImage: 'linear-gradient(0deg, rgba(8,8,10,0.7) 0%, rgba(8,8,10,0) 40%)',
  },
  content: {
    flex: 1,
    paddingTop: 22,
    paddingBottom: 20,
    paddingHorizontal: layout.sideMargin,
  },
  tile: {
    width: 112,
    height: 63,
    borderRadius: 8,
    boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
  },
  title: {
    marginTop: 12,
    color: colors.white,
    fontFamily: fonts.extraBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.28,
  },
  subtitle: {
    marginTop: 2,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  description: {
    marginTop: 10,
    width: 430,
    color: 'rgba(255,255,255,0.84)',
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    marginTop: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});

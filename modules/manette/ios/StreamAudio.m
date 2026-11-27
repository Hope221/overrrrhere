#import <AVFoundation/AVFoundation.h>
#import <WebRTC/WebRTC.h>

// Son du stream Xbox : réglage audio que WebRTC applique quand il démarre le son.
// Par défaut, WebRTC règle l'iPhone comme pour un appel (mode « voiceChat ») : son traité comme une voix,
// envoyé vers l'écouteur du haut. Ici : mode normal, haut-parleurs (ou écouteurs Bluetooth en stéréo).
// Le rétro garde son propre réglage (RetroView.swift, catégorie « playback »).
@interface OverrrrhereStreamAudio : NSObject
@end

@implementation OverrrrhereStreamAudio

// Exécuté une fois au lancement de l'app, avant la création de tout stream.
+ (void)load {
  RTCAudioSessionConfiguration *config = [RTCAudioSessionConfiguration webRTCConfiguration];
  config.category = AVAudioSessionCategoryPlayAndRecord;
  config.mode = AVAudioSessionModeDefault;
  config.categoryOptions = AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetoothA2DP;
  [RTCAudioSessionConfiguration setWebRTCConfiguration:config];
}

@end

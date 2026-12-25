#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <WebRTC/WebRTC.h>

// Son du stream Xbox / cloud.
//
// Par défaut, WebRTC joue le son comme un appel : catégorie « lecture + micro » et unité audio « traitement de la
// voix » (anti-écho). iOS n'envoie jamais ce genre de son vers une télé en AirPlay, même avec l'option AllowAirPlay
// (test d'Elhadji du 29/11/2026 : le son du stream restait sur l'iPhone en Recopie de l'écran).
//
// Le stream n'utilise pas le micro. On donne donc à WebRTC notre propre sortie audio, en lecture seule, réglée
// comme le rétro (catégorie « playback ») : iOS envoie alors le son là où va l'image (télé en AirPlay ou en HDMI),
// sur les haut-parleurs de l'iPhone sinon, ou dans les écouteurs Bluetooth.
//
// Source : WebRTC M124 (branch-heads/6367), sdk/objc/components/audio/RTCAudioDevice.h et
// sdk/objc/native/src/objc_audio_device.mm (PCM 16 bits entrelacé, un seul tampon) ; react-native-webrtc 124 :
// WebRTCModuleOptions.audioDevice.

static const double kStreamSampleRate = 48000.0;
static const NSInteger kStreamChannels = 2;
static const NSTimeInterval kStreamBufferDuration = 0.01;

@interface OverrrrhereStreamAudioDevice : NSObject <RTCAudioDevice>
@end

@implementation OverrrrhereStreamAudioDevice {
  id<RTCAudioDeviceDelegate> _delegate;
  RTCAudioDeviceGetPlayoutDataBlock _getPlayoutData;
  AudioUnit _unit;
  BOOL _initialized;
  BOOL _playoutInitialized;
  BOOL _playing;
  BOOL _recordingInitialized;
  BOOL _recording;
}

// Appelé par iOS sur le fil audio : WebRTC remplit le tampon avec le son décodé du stream.
static OSStatus StreamRender(void *ref, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *timestamp,
                             UInt32 bus, UInt32 frames, AudioBufferList *data) {
  __unsafe_unretained OverrrrhereStreamAudioDevice *device = (__bridge OverrrrhereStreamAudioDevice *)ref;
  for (UInt32 i = 0; i < data->mNumberBuffers; i++) {
    memset(data->mBuffers[i].mData, 0, data->mBuffers[i].mDataByteSize);
  }
  __unsafe_unretained RTCAudioDeviceGetPlayoutDataBlock block = device->_getPlayoutData;
  if (block == nil) {
    *flags |= kAudioUnitRenderAction_OutputIsSilence;
    return noErr;
  }
  return block(flags, timestamp, bus, frames, data);
}

- (instancetype)init {
  if (self = [super init]) {
    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    AVAudioSession *session = [AVAudioSession sharedInstance];
    [center addObserver:self selector:@selector(interrupted:) name:AVAudioSessionInterruptionNotification object:session];
    [center addObserver:self selector:@selector(routeChanged:) name:AVAudioSessionRouteChangeNotification object:session];
    [center addObserver:self selector:@selector(mediaServicesReset:)
                   name:AVAudioSessionMediaServicesWereResetNotification object:session];
  }
  return self;
}

- (void)dealloc {
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  [self disposeUnit];
}

#pragma mark - Réglages annoncés à WebRTC (fixes : le format ne change jamais, iOS convertit lui-même)

- (double)deviceInputSampleRate { return kStreamSampleRate; }
- (NSTimeInterval)inputIOBufferDuration { return kStreamBufferDuration; }
- (NSInteger)inputNumberOfChannels { return 1; }
- (NSTimeInterval)inputLatency { return 0; }
- (double)deviceOutputSampleRate { return kStreamSampleRate; }
- (NSTimeInterval)outputIOBufferDuration { return kStreamBufferDuration; }
- (NSInteger)outputNumberOfChannels { return kStreamChannels; }
- (NSTimeInterval)outputLatency { return [AVAudioSession sharedInstance].outputLatency; }

#pragma mark - Cycle de vie

- (BOOL)isInitialized {
  @synchronized(self) { return _initialized; }
}

- (BOOL)initializeWithDelegate:(id<RTCAudioDeviceDelegate>)delegate {
  @synchronized(self) {
    _delegate = delegate;
    _getPlayoutData = delegate.getPlayoutData;
    _initialized = YES;
    return YES;
  }
}

- (BOOL)terminateDevice {
  @synchronized(self) {
    [self stopUnit];
    [self disposeUnit];
    _playing = NO;
    _playoutInitialized = NO;
    _recording = NO;
    _recordingInitialized = NO;
    _getPlayoutData = nil;
    _delegate = nil;
    _initialized = NO;
    return YES;
  }
}

- (BOOL)isPlayoutInitialized {
  @synchronized(self) { return _playoutInitialized; }
}

- (BOOL)initializePlayout {
  @synchronized(self) {
    [self configureSession];
    _playoutInitialized = [self createUnit];
    return _playoutInitialized;
  }
}

- (BOOL)isPlaying {
  @synchronized(self) { return _playing; }
}

- (BOOL)startPlayout {
  @synchronized(self) {
    if (_playing) return YES;
    [self configureSession];
    if (![self createUnit]) return NO;
    OSStatus status = AudioOutputUnitStart(_unit);
    if (status != noErr) {
      NSLog(@"[stream-audio] start failed: %d", (int)status);
      return NO;
    }
    _playing = YES;
    return YES;
  }
}

- (BOOL)stopPlayout {
  @synchronized(self) {
    [self stopUnit];
    _playing = NO;
    return YES;
  }
}

// Pas de micro : l'enregistrement est accepté mais ne fait rien (aucune piste micro n'est envoyée à la console).
- (BOOL)isRecordingInitialized {
  @synchronized(self) { return _recordingInitialized; }
}

- (BOOL)initializeRecording {
  @synchronized(self) {
    _recordingInitialized = YES;
    return YES;
  }
}

- (BOOL)isRecording {
  @synchronized(self) { return _recording; }
}

- (BOOL)startRecording {
  @synchronized(self) {
    _recording = YES;
    return YES;
  }
}

- (BOOL)stopRecording {
  @synchronized(self) {
    _recording = NO;
    return YES;
  }
}

#pragma mark - Session audio et unité de sortie

// Même réglage que le rétro (RetroView.swift) : lecture seule, le son suit l'image vers la télé.
- (void)configureSession {
  AVAudioSession *session = [AVAudioSession sharedInstance];
  NSError *error = nil;
  if (![session setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault options:0 error:&error]) {
    NSLog(@"[stream-audio] category: %@", error);
  }
  [session setPreferredSampleRate:kStreamSampleRate error:nil];
  [session setPreferredIOBufferDuration:kStreamBufferDuration error:nil];
  error = nil;
  if (![session setActive:YES error:&error]) {
    NSLog(@"[stream-audio] activate: %@", error);
  }
}

- (BOOL)createUnit {
  if (_unit != NULL) return YES;

  AudioComponentDescription description = {0};
  description.componentType = kAudioUnitType_Output;
  description.componentSubType = kAudioUnitSubType_RemoteIO;
  description.componentManufacturer = kAudioUnitManufacturer_Apple;
  AudioComponent component = AudioComponentFindNext(NULL, &description);
  if (component == NULL || AudioComponentInstanceNew(component, &_unit) != noErr) {
    NSLog(@"[stream-audio] no output unit");
    _unit = NULL;
    return NO;
  }

  UInt32 on = 1;
  UInt32 off = 0;
  AudioUnitSetProperty(_unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &on, sizeof(on));
  AudioUnitSetProperty(_unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &off, sizeof(off));

  // Format attendu par WebRTC : 48 kHz, 16 bits, stéréo entrelacée (gauche puis droite).
  AudioStreamBasicDescription format = {0};
  format.mSampleRate = kStreamSampleRate;
  format.mFormatID = kAudioFormatLinearPCM;
  format.mFormatFlags = kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked;
  format.mChannelsPerFrame = (UInt32)kStreamChannels;
  format.mBitsPerChannel = 16;
  format.mBytesPerFrame = 2 * (UInt32)kStreamChannels;
  format.mFramesPerPacket = 1;
  format.mBytesPerPacket = format.mBytesPerFrame;

  // Écran verrouillé ou AirPlay : iOS peut demander jusqu'à 4096 images d'un coup.
  UInt32 maxFrames = 4096;
  AURenderCallbackStruct callback = { StreamRender, (__bridge void *)self };

  OSStatus status = AudioUnitSetProperty(_unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0,
                                         &format, sizeof(format));
  if (status == noErr) {
    status = AudioUnitSetProperty(_unit, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0,
                                  &maxFrames, sizeof(maxFrames));
  }
  if (status == noErr) {
    status = AudioUnitSetProperty(_unit, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0,
                                  &callback, sizeof(callback));
  }
  if (status == noErr) {
    status = AudioUnitInitialize(_unit);
  }
  if (status != noErr) {
    NSLog(@"[stream-audio] unit setup failed: %d", (int)status);
    AudioComponentInstanceDispose(_unit);
    _unit = NULL;
    return NO;
  }
  return YES;
}

- (void)stopUnit {
  if (_unit != NULL) AudioOutputUnitStop(_unit);
}

- (void)disposeUnit {
  if (_unit == NULL) return;
  AudioOutputUnitStop(_unit);
  AudioUnitUninitialize(_unit);
  AudioComponentInstanceDispose(_unit);
  _unit = NULL;
}

- (BOOL)unitRunning {
  if (_unit == NULL) return NO;
  UInt32 running = 0;
  UInt32 size = sizeof(running);
  if (AudioUnitGetProperty(_unit, kAudioOutputUnitProperty_IsRunning, kAudioUnitScope_Global, 0, &running, &size)
      != noErr) {
    return NO;
  }
  return running != 0;
}

// Relance la sortie si iOS l'a arrêtée (fin d'un appel, nouvelle sortie, autre son qui a changé la session).
- (void)restartIfNeeded {
  if (!_playing || [self unitRunning]) return;
  [self configureSession];
  if (![self createUnit]) return;
  OSStatus status = AudioOutputUnitStart(_unit);
  if (status != noErr) {
    NSLog(@"[stream-audio] restart failed: %d", (int)status);
  }
}

#pragma mark - Événements d'iOS

- (void)interrupted:(NSNotification *)notification {
  NSUInteger type = [notification.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue];
  @synchronized(self) {
    if (type == AVAudioSessionInterruptionTypeBegan) {
      id<RTCAudioDeviceDelegate> delegate = _delegate;
      [delegate dispatchAsync:^{ [delegate notifyAudioOutputInterrupted]; }];
    } else {
      [self restartIfNeeded];
    }
  }
}

- (void)routeChanged:(NSNotification *)notification {
  NSUInteger reason = [notification.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue];
  @synchronized(self) {
    if (!_playing) return;
    // Un autre son de l'app a changé la catégorie : on remet la lecture seule, sinon le son repartirait sur l'iPhone.
    if (reason == AVAudioSessionRouteChangeReasonCategoryChange &&
        ![[AVAudioSession sharedInstance].category isEqualToString:AVAudioSessionCategoryPlayback]) {
      [self configureSession];
    }
    [self restartIfNeeded];
  }
}

- (void)mediaServicesReset:(NSNotification *)notification {
  @synchronized(self) {
    // Le service audio d'iOS a redémarré : l'ancienne unité ne vaut plus rien.
    _unit = NULL;
    if (_playing) {
      id<RTCAudioDeviceDelegate> delegate = _delegate;
      [delegate dispatchAsync:^{ [delegate notifyAudioOutputInterrupted]; }];
    }
    [self restartIfNeeded];
  }
}

@end

@interface OverrrrhereStreamAudio : NSObject
@end

@implementation OverrrrhereStreamAudio

// Exécuté une fois au lancement de l'app, avant la création de tout stream.
+ (void)load {
  // Réglage de secours si notre sortie ne peut pas être installée : WebRTC garde alors sa sortie d'appel, mais en mode
  // normal et sur les haut-parleurs (corrigé le 19/11/2026).
  RTCAudioSessionConfiguration *config = [RTCAudioSessionConfiguration webRTCConfiguration];
  config.category = AVAudioSessionCategoryPlayAndRecord;
  config.mode = AVAudioSessionModeDefault;
  config.categoryOptions = AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetoothA2DP
    | AVAudioSessionCategoryOptionAllowAirPlay;
  [RTCAudioSessionConfiguration setWebRTCConfiguration:config];

  // Notre sortie en lecture seule, donnée à react-native-webrtc avant qu'il ne crée sa « fabrique » de connexions.
  Class optionsClass = NSClassFromString(@"WebRTCModuleOptions");
  SEL shared = NSSelectorFromString(@"sharedInstance");
  if (optionsClass == nil || ![optionsClass respondsToSelector:shared]) {
    NSLog(@"[stream-audio] WebRTCModuleOptions not found, keeping WebRTC audio");
    return;
  }
  id options = ((id (*)(id, SEL))[optionsClass methodForSelector:shared])(optionsClass, shared);
  if (![options respondsToSelector:NSSelectorFromString(@"setAudioDevice:")]) {
    NSLog(@"[stream-audio] audioDevice option missing, keeping WebRTC audio");
    return;
  }
  [options setValue:[[OverrrrhereStreamAudioDevice alloc] init] forKey:@"audioDevice"];
}

@end

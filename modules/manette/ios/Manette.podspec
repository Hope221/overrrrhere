Pod::Spec.new do |s|
  s.name           = 'Manette'
  s.version        = '1.0.0'
  s.summary        = 'Lecture de la manette via GameController'
  s.description    = 'Module local overrrrhere : connexion de la manette et boutons envoyés au JavaScript'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  # Même version que react-native-webrtc : sortie audio du stream Xbox (StreamAudio.m).
  s.dependency 'JitsiWebRTC', '~> 124.0.0'
  s.frameworks = 'GameController', 'AVFoundation', 'AudioToolbox', 'WebKit'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end

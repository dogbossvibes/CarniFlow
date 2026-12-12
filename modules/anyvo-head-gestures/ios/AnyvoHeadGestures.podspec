Pod::Spec.new do |s|
  s.name           = 'AnyvoHeadGestures'
  s.version        = '0.1.0'
  s.summary        = 'ANYVO Kopfgesten: Kopfbewegung von AirPods (CMHeadphoneMotionManager)'
  s.description    = 'Lokales Expo-Modul: liest die Kopfbewegung kompatibler AirPods nur während einer offenen Rückfrage (Nicken = Ja, Kopfschütteln = Nein). Nichts wird gespeichert.'
  s.author         = 'ANYVO'
  s.homepage       = 'https://docs.expo.dev/modules/'
  # 15.1 = App-Minimum (siehe Kommentar in modules/anyvo-motion/ios/AnyvoMotion.podspec:
  # ein höheres Pod-Minimum würde das Modul beim pod install still ausschliessen).
  # CMHeadphoneMotionManager gibt es seit iOS 14; startConnectionStatusUpdates erst ab
  # iOS 17 und ist im Code mit #available abgesichert.
  s.platforms      = {
    :ios => '15.1'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreMotion'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end

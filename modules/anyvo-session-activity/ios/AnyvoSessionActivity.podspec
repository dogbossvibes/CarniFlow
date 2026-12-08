Pod::Spec.new do |s|
  s.name           = 'AnyvoSessionActivity'
  s.version        = '0.1.0'
  s.summary        = 'ANYVO grosse Live-Aktivität für Lauf und Fährte (ActivityKit)'
  s.description    = 'Lokales Expo-Modul: startet/aktualisiert/beendet die Live-Aktivität für Zughund-Lauf, Fährte legen und Fährte suchen. Reine Darstellung, keine Tracking-Logik.'
  s.author         = 'ANYVO'
  s.homepage       = 'https://docs.expo.dev/modules/'
  # 15.1 = App-Minimum (siehe AnyvoRestingActivity.podspec). ActivityKit ab iOS 16.2,
  # jeder Aufruf per #available geschützt, Framework schwach gelinkt.
  s.platforms      = {
    :ios => '15.1',
    :tvos => '15.1'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.weak_frameworks = 'ActivityKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end

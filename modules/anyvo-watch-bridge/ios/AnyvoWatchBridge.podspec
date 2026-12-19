Pod::Spec.new do |s|
  s.name           = 'AnyvoWatchBridge'
  s.version        = '0.1.0'
  s.summary        = 'ANYVO Verbindung iPhone ↔ Apple Watch (WatchConnectivity)'
  s.description    = 'Lokales Expo-Modul: schickt den Anzeige-Zustand laufender Aufnahmen an die ANYVO-Uhr-App und nimmt feste Befehle der Uhr entgegen. Keine Tracking-Logik, keine Ortsdaten.'
  s.author         = 'ANYVO'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end

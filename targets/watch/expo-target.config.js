// ANYVO-Uhr-App (Apple Watch Paket B). Wird von @bacons/apple-targets beim Prebuild
// als eigenes watchOS-Target in das iOS-Projekt eingebaut (nur nativer Build, keine OTA).
// Die Uhr ist nur Anzeige + Fernbedienung: das iPhone nimmt weiter auf.
//
// Version: apple-targets setzt MARKETING_VERSION aller Targets auf die App-Version
// (syncMarketingVersions) und die Build-Nummer auf ios.buildNumber. Apple verlangt, dass
// Uhr-App und iPhone-App dieselbe Version haben; deshalb steht in Info.plist KEINE eigene
// CFBundleShortVersionString (geprüft in plugins/__tests__/anyvoWatchTarget.test.ts).

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'watch',
  name: 'AnyvoWatch',
  displayName: 'ANYVO',
  bundleIdentifier: '.watch',
  // watchOS 11: Doppeltippen (handGestureShortcut) wie die Uhr-Ansicht aus Paket A.
  deploymentTarget: '11.0',
  icon: '../../assets/images/icon.png',
  frameworks: ['WatchConnectivity', 'AppIntents'],
  colors: {
    $accent: '#15E6C3',
    anyvoAccent: '#15E6C3',
    anyvoPause: '#FFB020',
  },
});

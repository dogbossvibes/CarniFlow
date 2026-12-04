const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const { withNativeWind } = require('nativewind/metro');

// getSentryExpoConfig = Expo-Standardkonfiguration plus Sentry-Debug-ID im Bundle.
// Ohne Debug-ID kann Sentry die hochgeladenen Sourcemaps keinem Fehler zuordnen
// (siehe docs/agent/SENTRY_SOURCEMAPS.md).
/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(__dirname);
// Release preparation on the shared host: keep OTA bundling to one worker.
config.maxWorkers = 1;
// Web (Browser-Planer): expo-sqlite lädt im Browser eine .wasm-Datei. Native Bundles sind davon nicht betroffen.
config.resolver.assetExts = [...config.resolver.assetExts, 'wasm'];

module.exports = withNativeWind(config, { input: './global.css' });

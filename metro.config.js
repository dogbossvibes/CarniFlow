const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);
// Release preparation on the shared host: keep OTA bundling to one worker.
config.maxWorkers = 1;
// Web (Browser-Planer): expo-sqlite lädt im Browser eine .wasm-Datei. Native Bundles sind davon nicht betroffen.
config.resolver.assetExts = [...config.resolver.assetExts, 'wasm'];

module.exports = withNativeWind(config, { input: './global.css' });

const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const MetroResolver = require('metro-resolver').default;

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * NetInfo / WebView can ship `"react-native": "src/..."` and break Metro TS
 * resolution. Redirect to published JS entrypoints.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  resolver: {
    resolveRequest(context, moduleName, platform) {
      if (moduleName === '@react-native-community/netinfo') {
        return {
          filePath: path.resolve(
            __dirname,
            'node_modules/@react-native-community/netinfo/lib/module/index.js',
          ),
          type: 'sourceFile',
        };
      }
      if (moduleName === 'react-native-webview') {
        return {
          filePath: path.resolve(
            __dirname,
            'node_modules/react-native-webview/index.js',
          ),
          type: 'sourceFile',
        };
      }
      return MetroResolver.resolve(context, moduleName, platform);
    },
  },
});

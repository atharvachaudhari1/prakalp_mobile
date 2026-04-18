/**
 * react-native-webview sets "react-native": "src/index.ts", which imports ./WebView
 * and fails to resolve on RN 0.82+ Metro. Dropping that field forces "main" -> index.js -> lib/*.
 */
const fs = require('fs');
const path = require('path');

const pkgPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'react-native-webview',
  'package.json',
);

if (!fs.existsSync(pkgPath)) {
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (pkg['react-native']) {
  delete pkg['react-native'];
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(
    '[fix-webview-package] Patched react-native-webview: removed "react-native" entry (use main/index.js).',
  );
}

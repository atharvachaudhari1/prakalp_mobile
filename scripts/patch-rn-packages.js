/**
 * Metro uses `resolverMainFields` including "react-native". Some libraries set
 * `"react-native": "src/..."`, which pulls TypeScript sources into Metro and
 * breaks resolution (NetInfo, WebView). Removing that field lets Metro use
 * `module` / `main` (published JS).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'node_modules');

const targets = [
  path.join(root, '@react-native-community', 'netinfo', 'package.json'),
  path.join(root, 'react-native-webview', 'package.json'),
];

for (const pkgPath of targets) {
  if (!fs.existsSync(pkgPath)) {
    continue;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg['react-native']) {
    continue;
  }
  delete pkg['react-native'];
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  const name = pkg.name || path.basename(path.dirname(pkgPath));
  console.log(`[patch-rn-packages] Removed "react-native" entry from ${name}`);
}

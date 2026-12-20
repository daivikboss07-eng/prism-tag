/* Copies web game files into ./www for Capacitor Android APK packaging */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const ITEMS = ['index.html', 'pvp.html', 'styles.css', 'pvp.css', 'js', 'models'];

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

for (const item of ITEMS) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, path.join(WWW, item), { recursive: true });
}
console.log('Prepared ./www for Capacitor Android APK build.');

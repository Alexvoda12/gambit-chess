const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const gradle = fs.readFileSync(path.join(root, 'app/build.gradle'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'app/src/main/assets/www/js/app.js'), 'utf8');

const versionName = (gradle.match(/versionName\s+'([^']+)'/) || [])[1];
const uiVersion = (appJs.match(/version:\s*'([^']+)'/) || [])[1];

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

check('build.gradle has a versionName', !!versionName, versionName);
check('app.js has a UI version', !!uiVersion, uiVersion);
check('settings/About version matches the APK version', versionName === uiVersion,
  { versionName, uiVersion });

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

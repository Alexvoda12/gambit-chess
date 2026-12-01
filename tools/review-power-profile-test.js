const path = require('path');
const fs = require('fs');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
const Core = global.ChessyReviewCore;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

const text = Core.powerProfileText;

// 1. The reported case: the browser build has no native bridge, so nps is 0.
check('nps 0 is reported as not measured, not as "0 тыс. узл/с"',
  text({ id: 'medium', nps: 0 }) === 'Профиль: Сбалансированный · скорость не определена',
  text({ id: 'medium', nps: 0 }));
check('an nps of 0 never renders a numeric speed',
  !/\d+\s?тыс/.test(text({ id: 'medium', nps: 0 })), text({ id: 'medium', nps: 0 }));

// 2. A failed or timed-out benchmark keeps the profile label but no number.
const failed = Object.assign({ nps: 0, benchmarkFailed: true }, Core.PRESETS.medium);
check('a failed benchmark says the speed is undefined',
  text(failed) === 'Профиль: Сбалансированный · скорость не определена', text(failed));
check('benchmarkFailed wins even if a stale nps is present',
  text({ id: 'powerful', nps: 900000, benchmarkFailed: true }) === 'Профиль: Производительный · скорость не определена',
  text({ id: 'powerful', nps: 900000, benchmarkFailed: true }));

// 3. Missing profiles and broken values are handled quietly.
check('no profile yet explains the automatic choice',
  text(null) === 'Профиль мощности будет определён автоматически', text(null));
check('a missing nps is not measured', text({ id: 'weak' }) === 'Профиль: Экономичный · скорость не определена');
check('NaN nps is not measured', text({ id: 'weak', nps: NaN }) === 'Профиль: Экономичный · скорость не определена');
check('an unknown profile id falls back to the medium label',
  text({ id: 'nope', nps: 0 }) === 'Профиль: Сбалансированный · скорость не определена',
  text({ id: 'nope', nps: 0 }));

// 4. Real measurements still show the measured speed.
check('a measured speed is rounded to thousands of nodes per second',
  text({ id: 'powerful', nps: 1234567 }) === 'Профиль: Производительный · 1235 тыс. узл/с',
  text({ id: 'powerful', nps: 1234567 }));
check('a benchmark result through profileForNps keeps its label and speed',
  text(Core.profileForNps(350000)) === 'Профиль: Сбалансированный · 350 тыс. узл/с',
  text(Core.profileForNps(350000)));
check('a weak device measurement uses the economical label',
  text(Core.profileForNps(120000)) === 'Профиль: Экономичный · 120 тыс. узл/с',
  text(Core.profileForNps(120000)));

// 5. review.js renders the card through the helper.
const reviewJs = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/www/js/review.js'), 'utf8');
check('the review card uses powerProfileText', /const profileText = escape\(Core\.powerProfileText\(profile\)\);/.test(reviewJs));
check('the review card no longer divides profile.nps directly',
  !/Math\.round\(profile\.nps \/ 1000\)/.test(reviewJs));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);

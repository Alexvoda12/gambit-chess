/* Regression tests for the native streak-reminder pressure system. */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const app = path.join(root, 'app');
const java = path.join(app, 'src/main/java/com/gambit/chess');
const www = path.join(app, 'src/main/assets/www');

const manifest = fs.readFileSync(path.join(app, 'src/main/AndroidManifest.xml'), 'utf8');
const main = fs.readFileSync(path.join(java, 'MainActivity.java'), 'utf8');
const notify = fs.readFileSync(path.join(java, 'GambitNotifications.java'), 'utf8');
const reminder = fs.readFileSync(path.join(java, 'ReminderReceiver.java'), 'utf8');
const boot = fs.readFileSync(path.join(java, 'BootReceiver.java'), 'utf8');
const action = fs.readFileSync(path.join(java, 'NotificationActionReceiver.java'), 'utf8');
const js = fs.readFileSync(path.join(www, 'js/app.js'), 'utf8');
const ui = fs.readFileSync(path.join(www, 'js/ui.js'), 'utf8');
const icon = fs.readFileSync(path.join(app, 'src/main/res/drawable/ic_notification.xml'), 'utf8');

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

check('manifest declares POST_NOTIFICATIONS', /android\.permission\.POST_NOTIFICATIONS/.test(manifest));
check('manifest declares RECEIVE_BOOT_COMPLETED', /android\.permission\.RECEIVE_BOOT_COMPLETED/.test(manifest));
check('reminder receiver is declared', /android:name="\.ReminderReceiver"/.test(manifest));
check('notification action receiver is declared', /android:name="\.NotificationActionReceiver"/.test(manifest));
check('boot receiver is declared', /android:name="\.BootReceiver"/.test(manifest));
check('boot receiver listens for reboot and app update',
  /android\.intent\.action\.BOOT_COMPLETED/.test(manifest)
  && /android\.intent\.action\.MY_PACKAGE_REPLACED/.test(manifest));

check('native bridge exposes notificationsSync', /notificationsSync\s*\(/.test(main));
check('native bridge exposes notificationsStatus', /notificationsStatus\s*\(/.test(main));
check('native bridge exposes notificationsRequestPermission', /notificationsRequestPermission\s*\(/.test(main));
check('native bridge exposes a notification preview', /notificationsPreview\s*\(/.test(main) && /static boolean preview/.test(notify));
check('Android 13 permission is requested at runtime', /requestPermissions\(new String\[\]\{Manifest\.permission\.POST_NOTIFICATIONS\}/.test(main));
check('permission result is forwarded to the page', /onRequestPermissionsResult/.test(main) && /gambitNotificationPermission/.test(main));
check('foreground activity suppresses reminders', /static volatile boolean isVisible/.test(main) && /isVisible = true/.test(main) && /isVisible = false/.test(main));

check('notification channel is high importance', /IMPORTANCE_HIGH/.test(notify));
check('reminders use a white flame icon', /R\.drawable\.ic_notification/.test(notify) && /#FFFFFFFF/.test(icon));
check('alarms survive doze without exact-alarm permission', /setAndAllowWhileIdle/.test(notify));
check('missing notification permission is handled safely', /permissionGranted/.test(notify) && /SecurityException/.test(notify));
check('reminder action can snooze for 30 minutes', /SNOOZE_MS = 30L \* 60L \* 1000L/.test(notify) && /ACTION_SNOOZE/.test(notify));
check('reminder action receiver schedules the snooze', /GambitNotifications\.snooze/.test(action));
check('boot receiver restores the schedule', /GambitNotifications\.reschedule/.test(boot));
check('reminder receiver builds the notification', /GambitNotifications\.show/.test(reminder));

check('comeback fires after 24 hours', /nextDayAt\(now, 24\)/.test(notify));
check('goal-time pressure fires at 18:30', /atDay\(0, 18, 30\)/.test(notify));
check('last-chance pressure fires at 22:45', /atDay\(0, 22, 45\)/.test(notify));
check('loss follow-up fires on the next day', /atDay\(todaySlot \? 1 : 2, 20, 15\)/.test(notify));
check('three-day follow-up is scheduled', /atDay\(todaySlot \? 3 : 4, 19, 20\)/.test(notify));
check('seven-day win-back is scheduled', /atDay\(todaySlot \? 7 : 8, 19, 25\)/.test(notify));
check('schedule is rebuilt from stored progress', /lastSolve/.test(notify) && /streak/.test(notify));
check('streak variants are pluralised', /pluralDays/.test(notify) && /"день"/.test(notify) && /"дня"/.test(notify) && /"дней"/.test(notify));

for (const phrase of ['Серия', 'Последний шанс', 'сгорит в полночь', 'Серия сгорела', 'Три дня тишины', 'Неделя без шахмат']) {
  check('pressure copy contains "' + phrase + '"', notify.includes(phrase));
}
check('copy rotates variants instead of repeating one line', /pick\(new String\[\]/.test(notify) && /seed/.test(notify));
check('notification names the player and progress', /name \+ ", твой ход/.test(notify) && /lessons \+ " уроков/.test(notify));

check('settings default notifications on', /notifications: true/.test(js));
check('old saves get notifications enabled', /s\.settings\.notifications = s\.settings\.notifications !== false/.test(js));
check('settings sheet has a reminder toggle', /toggleRow\('notifications', 'Напоминания о серии', 'bell'\)/.test(js));
check('settings explains the escalation', /напоминания приходят чаще и становятся настойчивее/.test(js));
check('settings can preview a reminder', /data-act="preview-notification"/.test(js) && /case 'preview-notification'/.test(js));
check('page syncs streak data to native', /App\.syncNotifications = function/.test(js) && /bridge\.notificationsSync/.test(js));
check('sync includes streak, last day, lessons and rating',
  /lastSolve: st\.lastSolve/.test(js) && /lessonsDone: lessons \+ gates/.test(js) && /rating: Math\.round/.test(js));
check('sync runs at boot', /App\.updateChrome\(\);\s*App\.syncNotifications\(\)/.test(js));
check('sync runs after activity', /App\.updateChrome\(\);\s*App\.syncNotifications\(\);\s*return true/.test(js));
check('sync runs when the app goes to background', /global\.appPause = function \(\) \{\s*App\.syncNotifications\(\)/.test(js));
check('turning the toggle on requests permission', /key === 'notifications'\) App\.syncNotifications\(s\.settings\.notifications\)/.test(js));
check('permission denial disables the toggle', /gambitNotificationPermission/.test(js) && /settings\.notifications = false/.test(js));
check('bell icon exists in the inline icon set', /bell: '<path/.test(ui));

console.log(`\n${ok} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

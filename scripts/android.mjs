import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
const mode = process.argv[2];
if (!['debug','release','sync'].includes(mode)) throw Error('Expected debug, sync or release');
const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const android = join(web,'android');
const env = { ...process.env, VITE_ANDROID_LAN: mode === 'release' ? '0' : '1', CAPACITOR_TELEMETRY_DISABLED: '1' };
function run(cwd, bin, ...args) {
  const p = spawnSync(bin, args, { cwd, env, stdio:'inherit' });
  if (p.error) throw p.error;
  if (p.status !== 0) process.exit(p.status ?? 1);
}
run(web, process.execPath, 'node_modules/typescript/bin/tsc', '--noEmit');
run(web, process.execPath, 'node_modules/vite/bin/vite.js', 'build');
run(web, process.execPath, 'node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android');
if (mode !== 'sync') {
  const task = mode === 'debug' ? ':app:assembleDebug' : ':app:assembleRelease';
  const args = [task,'--max-workers=3','--console=plain'];
  if (process.platform === 'win32') run(android,'cmd.exe','/d','/c','gradlew.bat', ...args);
  else run(android,'sh','gradlew',...args);
  const apk = join(android,'app','build','outputs','apk',mode,mode === 'debug' ? 'app-debug.apk' : 'app-release-unsigned.apk');
  if (!existsSync(apk)) throw Error(`Missing APK: ${apk}`);
  console.log(apk);
}

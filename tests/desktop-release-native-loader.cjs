// Test driver only. Never included in the distributed application. Playwright's
// explicit executablePath mode leaves its debugging arguments in argv; use the
// pinned driver's own ready/argv loader before importing the untouched app.
const path = require('node:path');
const fs = require('node:fs');
const childProcess = require('node:child_process');
const {syncBuiltinESMExports} = require('node:module');
const driver = process.env.MICROSCOPY_PLAYWRIGHT_MODULE;
if (!driver || !path.isAbsolute(driver)) throw Error('Explicit test-only Playwright module required');
const loader = path.join(path.dirname(driver), 'lib', 'server', 'electron', 'loader.js');
if (!fs.statSync(loader).isFile()) throw Error('Pinned Playwright Electron loader is unavailable');
const args = process.argv.slice(1), clean = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--inspect=0' || args[i] === '--remote-debugging-port=0') continue;
  if ((args[i] === '-r' || args[i] === '--require') && args[i + 1] === __filename) { i++; continue; }
  clean.push(args[i]);
}
process.argv = [process.argv[0], '-r', loader, '--inspect=0', '--remote-debugging-port=0', ...clean];
globalThis.__mwbNativeReleaseProbe = {spawns: []};
const spawn = childProcess.spawn;
childProcess.spawn = function (...args) {
  const child = spawn.apply(this, args);
  globalThis.__mwbNativeReleaseProbe.spawns.push({executable: args[0], arguments: args[1], pid: child.pid});
  return child;
};
syncBuiltinESMExports();
require(loader);

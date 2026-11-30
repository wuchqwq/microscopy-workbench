// Test driver only, injected synchronously through Node's inspector while the
// original packaged entry is paused. Electron ignores Node's -r in packaged
// applications. Never override app.whenReady, app.isReady, ready events or the
// application's package/entry files.
const childProcess = require('node:child_process');
const {syncBuiltinESMExports} = require('node:module');
if (globalThis.__mwbNativeReleaseProbe) throw Error('Native test hook was already injected');
const originalArguments = [...process.argv];
process.argv = process.argv.filter((arg, index) => index === 0 || !['--inspect-brk=0', '--remote-debugging-port=0'].includes(arg));
globalThis.__mwbNativeReleaseProbe = {injected: true, originalArguments, arguments: [...process.argv], spawns: []};
const spawn = childProcess.spawn;
childProcess.spawn = function (...args) {
  const child = spawn.apply(this, args);
  globalThis.__mwbNativeReleaseProbe.spawns.push({executable: args[0], arguments: args[1], pid: child.pid});
  return child;
};
syncBuiltinESMExports();
process.on('uncaughtExceptionMonitor', error => process.stderr.write('Native release test observed an uncaught error: ' + String(error.stack ?? error) + '\n'));
process.stderr.write('Native release test hook injected before the packaged entry\n');

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const file=fileURLToPath(new URL('./desktop-release-native-loader.cjs',import.meta.url));
const source=readFileSync(file,'utf8');
test('test-only Electron loader preserves exact application arguments and observes the unchanged ordinary helper spawn',()=>{
 const driver=path.join(path.dirname(file),'isolated driver','index.mjs'),loader=path.join(path.dirname(driver),'lib/server/electron/loader.js');
 const appArguments=['--workspace',path.join(path.dirname(file),'工作 区'), '--source',path.join(path.dirname(file),'literal $x [1].tiff')];
 const process={env:{MICROSCOPY_PLAYWRIGHT_MODULE:driver},argv:['packaged-electron','--inspect=0','--remote-debugging-port=0','-r',file,...appArguments]};
 const calls=[],child={pid:1234};let synchronized=0;
 const childProcess={spawn(...args){calls.push(args);return child;}};
 const context={process,__filename:file,require:name=>{
  if(name==='node:path')return path;
  if(name==='node:fs')return {statSync:requested=>{assert.equal(requested,loader);return {isFile:()=>true};}};
  if(name==='node:child_process')return childProcess;
  if(name==='node:module')return {syncBuiltinESMExports:()=>synchronized++};
  assert.equal(name,loader);process.argv.splice(1,process.argv.indexOf('--remote-debugging-port=0'));
 }};
 vm.runInNewContext(source,context);
 assert.deepEqual(Array.from(process.argv),['packaged-electron',...appArguments]);assert.equal(synchronized,1);
 const args=['owned-helper.mjs','--workspace',appArguments[1]],options={stdio:'pipe'};
 assert.equal(childProcess.spawn('bundled-node',args,options),child);
 assert.equal(calls[0][1],args);assert.equal(calls[0][2],options);
 const recorded=context.__mwbNativeReleaseProbe.spawns[0];assert.equal(recorded.executable,'bundled-node');assert.equal(recorded.arguments,args);assert.equal(recorded.pid,1234);
});
test('test-only Electron loader rejects ambient or relative Playwright discovery',()=>{
 for(const driver of [undefined,'relative/index.mjs'])assert.throws(()=>vm.runInNewContext(source,{process:{env:{MICROSCOPY_PLAYWRIGHT_MODULE:driver}},require:name=>name==='node:path'?path:{}}),/Explicit test-only/);
});

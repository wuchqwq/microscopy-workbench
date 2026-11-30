import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {injectPausedEntry} from './desktop-release-inspector.mjs';

const file=fileURLToPath(new URL('./desktop-release-native-loader.cjs',import.meta.url));
const source=readFileSync(file,'utf8');
test('test-only Electron loader preserves exact application arguments and observes the unchanged ordinary helper spawn',()=>{
 const appArguments=['--workspace',path.join(path.dirname(file),'工作 区'), '--source',path.join(path.dirname(file),'literal $x [1].tiff')];
 const process={argv:['packaged-electron','--inspect-brk=0','--remote-debugging-port=0',...appArguments],on(){},stderr:{write(){}}};
 const calls=[],child={pid:1234};let synchronized=0;
 const childProcess={spawn(...args){calls.push(args);return child;}};
 const context={process,require:name=>{
  if(name==='node:child_process')return childProcess;
  if(name==='node:module')return {syncBuiltinESMExports:()=>synchronized++};
  assert.fail('The test hook must not load Electron or a ready-event shim: '+name);
 }};
 vm.runInNewContext(source,context);
 assert.deepEqual(Array.from(process.argv),['packaged-electron',...appArguments]);assert.equal(synchronized,1);
 const args=['owned-helper.mjs','--workspace',appArguments[1]],options={stdio:'pipe'};
 assert.equal(childProcess.spawn('bundled-node',args,options),child);
 assert.equal(calls[0][1],args);assert.equal(calls[0][2],options);
 const recorded=context.__mwbNativeReleaseProbe.spawns[0];assert.equal(recorded.executable,'bundled-node');assert.equal(recorded.arguments,args);assert.equal(recorded.pid,1234);
});
test('test-only hook preserves unknown options and refuses a second injection',()=>{
 const unknown=['--inspect=123','--inspect=0','-r','unknown.cjs','--require','other.cjs'];
 const context=vm.createContext({process:{argv:['packaged-electron',...unknown],on(){},stderr:{write(){}}},require:name=>name==='node:child_process'?{spawn(){}}:{syncBuiltinESMExports(){}}});
 vm.runInContext('(function(){'+source+'})()',context);assert.deepEqual(Array.from(context.process.argv),['packaged-electron',...unknown]);
 assert.throws(()=>vm.runInContext('(function(){'+source+'})()',context),/already injected/);
});

test('real Node inspector pauses an ESM entry, synchronously injects the hook and resumes the same entry and helper',async t=>{
 const root=realpathSync.native(mkdtempSync(path.join(tmpdir(),'native-inspector 中文-'))),entry=path.join(root,'original-entry.mjs'),requireFrom=path.join(root,'package.json');
 writeFileSync(requireFrom,'{"type":"module"}');
 writeFileSync(entry,"const cp=process.getBuiltinModule('node:child_process');const child=cp.spawn(process.execPath,['--version'],{stdio:'ignore'});child.once('exit',code=>{console.log(JSON.stringify({entry_ran:true,arguments:process.argv.slice(1),injected:globalThis.__mwbNativeReleaseProbe?.injected,helper_code:code,spawns:globalThis.__mwbNativeReleaseProbe?.spawns}));});\n");
 const args=[entry,'--remote-debugging-port=0','--workspace',path.join(root,'literal $x [1] 工作区'),'--unknown-option'];
 const child=spawn(process.execPath,['--inspect-brk=0',...args],{stdio:['ignore','pipe','pipe'],windowsHide:true});let inspector,stderr='',stdout='';
 const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
 const waitForExit=async()=>{let timer;try{return await Promise.race([exit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Node inspector fixture did not exit')),5000);})]);}finally{clearTimeout(timer);}};
 t.after(async()=>{inspector?.close();if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');try{await waitForExit();}finally{rmSync(root,{recursive:true,force:true});}});
 const endpoint=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Node inspector fixture did not listen: '+stderr)),10000);child.stderr.on('data',data=>{stderr+=data.toString();const match=/Debugger listening on (ws:\/\/\S+)/.exec(stderr);if(match){clearTimeout(timer);resolve(match[1]);}});child.once('error',error=>{clearTimeout(timer);reject(error);});});
 const output=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Original Node entry did not resume: '+stderr)),15000);child.stdout.on('data',data=>{stdout+=data.toString();if(stdout.includes('\n')){clearTimeout(timer);resolve(JSON.parse(stdout.split('\n')[0]));}});child.once('error',error=>{clearTimeout(timer);reject(error);});});
 output.catch(()=>{});
 inspector=await injectPausedEntry({endpoint:await endpoint,loader:file,requireFrom,expectedArguments:args.filter(arg=>arg!=='--remote-debugging-port=0'),timeout:10000});
 const result=await output;assert.equal(result.entry_ran,true);assert.equal(result.injected,true);assert.equal(result.helper_code,0);assert.equal(result.spawns.length,1);assert.equal(result.spawns[0].executable,process.execPath);assert.deepEqual(result.spawns[0].arguments,['--version']);assert.equal(result.arguments.at(-1),'--unknown-option');
 inspector.close();assert.deepEqual(await waitForExit(),{code:0,signal:null});
});

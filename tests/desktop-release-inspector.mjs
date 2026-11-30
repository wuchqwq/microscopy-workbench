// A test-only public-protocol driver for the actual packaged executable.
// No release payload, Electron fuse, entrypoint or application lifecycle is changed.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {writeFileSync} from 'node:fs';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});promise.catch(()=>{});return {promise,resolve,reject};};
const bounded=async(promise,ms,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out')),ms);})]);}finally{clearTimeout(timer);}};
function loopbackSocket(value){const url=new URL(value);if(url.protocol!=='ws:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password)throw Error('Only an observed loopback debugging endpoint is allowed');return url.href;}

// Playwright waitForFunction treats a returned Promise as a truthy predicate.
// Await each asynchronous read here and accept only an observed boolean true.
export async function waitForNativeReadback(read,{timeout=60000,pollMs=100}={}){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){
  if(await bounded(Promise.resolve().then(read),Math.max(1,deadline-Date.now()),'Native state read')===true)return;
  await new Promise(resolve=>setTimeout(resolve,Math.min(pollMs,Math.max(1,deadline-Date.now()))));
 }
 throw Error('Native state readback timed out');
}

export async function connectNodeInspector(endpoint,timeout=30000){
 const socket=new WebSocket(loopbackSocket(endpoint)),opened=deferred(),pending=new Map(),events=new Map();let serial=0,closed=false;
 const fail=error=>{opened.reject(error);for(const p of pending.values()){clearTimeout(p.timer);p.reject(error);}pending.clear();for(const e of events.values())e.reject(error);events.clear();};
 socket.addEventListener('open',()=>opened.resolve());
 socket.addEventListener('error',()=>fail(Error('Node inspector socket failed')));
 socket.addEventListener('close',()=>{closed=true;fail(Error('Node inspector socket closed'));});
 socket.addEventListener('message',event=>{
  try{
   if(typeof event.data!=='string'||Buffer.byteLength(event.data)>2*1024*1024)throw Error('Inspector message exceeded its bound');
   const message=JSON.parse(event.data);
   if(message.id!==undefined){const p=pending.get(message.id);if(!p)return;pending.delete(message.id);clearTimeout(p.timer);message.error?p.reject(Error('Inspector '+p.method+': '+JSON.stringify(message.error))):p.resolve(message.result??{});}
   else if(events.has(message.method)){const e=events.get(message.method);events.delete(message.method);e.resolve(message.params??{});}
  }catch(error){fail(error);socket.close();}
 });
 try{await bounded(opened.promise,timeout,'Node inspector connection');}catch(error){socket.close();throw error;}
 const request=(method,params={},budget=timeout)=>new Promise((resolve,reject)=>{
  if(closed){reject(Error('Node inspector is closed'));return;}
  const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('Inspector '+method+' timed out'));},budget);
  pending.set(id,{resolve,reject,timer,method});socket.send(JSON.stringify({id,method,params}));
 });
 return {
  request,
  waitFor(method,budget=timeout){if(events.has(method))throw Error('Duplicate inspector event waiter');const event=deferred();events.set(method,event);return bounded(event.promise,budget,'Inspector '+method).finally(()=>{if(events.get(method)===event)events.delete(method);});},
  async evaluate(expression,{awaitPromise=true}={}){const result=await request('Runtime.evaluate',{expression,includeCommandLineAPI:true,awaitPromise,returnByValue:true});if(result.exceptionDetails)throw Error('Inspector evaluation failed: '+(result.exceptionDetails.exception?.description??result.exceptionDetails.text));return result.result?.value;},
  close(){socket.close();},
 };
}

// The native --inspect-brk option pauses at the application's first line. The
// injected CommonJS hook is synchronous; it never waits for a paused event loop
// or calls app.whenReady. Only then is the original entry allowed to continue.
export async function injectPausedEntry({endpoint,loader,requireFrom,expectedArguments,timeout=30000}){
 const inspector=await connectNodeInspector(endpoint,timeout);
 try{
  const paused=inspector.waitFor('Debugger.paused',timeout);paused.catch(()=>{});
  await inspector.request('Runtime.enable');await inspector.request('Debugger.enable');
  await inspector.request('Runtime.runIfWaitingForDebugger');await paused;
  const expression=`process.getBuiltinModule('node:module').createRequire(${JSON.stringify(requireFrom)})(${JSON.stringify(loader)}); ({injected:globalThis.__mwbNativeReleaseProbe?.injected,arguments:process.argv.slice(1)})`;
  const proof=await inspector.evaluate(expression,{awaitPromise:false});
  assert.equal(proof?.injected,true,'The test hook must be injected before the original entry resumes');
  assert.deepEqual(proof.arguments,expectedArguments,'Only the exact test debugging flags may be removed');
  await inspector.request('Debugger.resume');
  return inspector;
 }catch(error){inspector.close();throw error;}
}

// Observe the actual native lifecycle without answering a dialog, modifying an
// IPC reply, or completing an application's pending operation on its behalf.
// This function is serialized into the main process after the entry resumes.
export function observeNativeLifecycle({app,BrowserWindow,dialog,ipcMain}){
 const probe=globalThis.__mwbNativeReleaseProbe;
 if(!probe?.injected||probe.native_observers)throw Error('Native lifecycle observer identity mismatch');
 probe.native_observers=true;probe.lifecycle=[];
 const record=(kind,details={})=>{const event={at:new Date().toISOString(),kind,...details};if(probe.lifecycle.length<64)probe.lifecycle.push(event);process.stderr.write('Native lifecycle '+JSON.stringify(event)+'\n');};
 const observed=new WeakSet();
 const observeWindow=window=>{if(observed.has(window))return;observed.add(window);const send=window.webContents.send;window.webContents.send=function(...args){if(args[0]==='mwb:action')record('renderer_action_request',{id:args[1]?.id,action:args[1]?.action});return send.apply(this,args);};};
 for(const window of BrowserWindow.getAllWindows())observeWindow(window);
 app.on('browser-window-created',(_event,window)=>observeWindow(window));
 ipcMain.on('mwb:action-result',(_event,value)=>record('renderer_action_reply',{id:value?.id,ok:value?.ok,error:value?.error,working_revision:value?.working_revision}));
 for(const name of ['before-quit','will-quit','quit'])app.on(name,()=>record(name));
 const show=dialog.showMessageBox;
 dialog.showMessageBox=function(...args){
  const options=args.at(-1),id=probe.lifecycle.length;
  record('native_dialog_open',{id,type:options?.type,title:options?.title,message:options?.message,detail:options?.detail,buttons:options?.buttons});
  const result=show.apply(this,args);
  result.then(value=>record('native_dialog_return',{id,response:value?.response}),error=>record('native_dialog_error',{id,error:String(error)}));
  return result;
 };
 return {observing:true};
}

export async function launchPackagedDesktop({chromium,executable,app,workspace,profile,loader,output,env=process.env,timeout=180000}){
 for(const file of [executable,app,workspace,profile,loader,output])assert.ok(path.isAbsolute(file),'Explicit absolute native verification paths required');
 const nodeEndpoint=deferred(),chromeEndpoint=deferred(),exit=deferred(),deadline=Date.now()+timeout;
 const launchArguments=['--inspect-brk=0','--remote-debugging-port=0','--workspace',workspace];
 const child=spawn(executable,launchArguments,{cwd:output,env:{...env,MWB_DESKTOP_PROFILE:profile},stdio:['ignore','pipe','pipe'],windowsHide:false});
 let outputText='',errorText='',lineBuffer='',inspector,browser,closePromise;
 const logFile=path.join(output,'native-launch.log');
 const persistLog=()=>writeFileSync(logFile,outputText+'\n--- STDERR ---\n'+errorText);
 const failure=error=>{nodeEndpoint.reject(error);chromeEndpoint.reject(error);};
 child.once('error',error=>{failure(error);exit.reject(error);});
 child.once('exit',(code,signal)=>{persistLog();failure(Error('Packaged Electron exited before readiness ('+String(code??signal)+')'));exit.resolve({code,signal});});
 child.stdout.on('data',data=>{outputText+=data.toString();if(Buffer.byteLength(outputText)>1024*1024){failure(Error('Native stdout exceeds bound'));child.kill();}});
 child.stderr.on('data',data=>{
  const text=data.toString();errorText+=text;lineBuffer+=text;
  if(Buffer.byteLength(errorText)>1024*1024){failure(Error('Native stderr exceeds bound'));child.kill();return;}
  let end;while((end=lineBuffer.indexOf('\n'))>=0){const line=lineBuffer.slice(0,end).trim();lineBuffer=lineBuffer.slice(end+1);
   let match;if((match=/^Debugger listening on (ws:\/\/\S+)$/.exec(line)))nodeEndpoint.resolve(loopbackSocket(match[1]));
   if((match=/^DevTools listening on (ws:\/\/\S+)$/.exec(line)))chromeEndpoint.resolve(loopbackSocket(match[1]));
  }
 });
 const remaining=()=>Math.max(1,deadline-Date.now());
 const requireFrom=path.join(app,'package.json');
 const evaluate=(fn,arg)=>inspector.evaluate(`(${fn.toString()})(process.getBuiltinModule('node:module').createRequire(${JSON.stringify(requireFrom)})('electron')${arg===undefined?'':','+JSON.stringify(arg)})`);
 const abort=async()=>{inspector?.close();if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await bounded(exit.promise,15000,'Failed native process cleanup').catch(()=>{});await browser?.close().catch(()=>{});persistLog();};
 try{
  const endpoint=await bounded(nodeEndpoint.promise,remaining(),'Packaged Node inspector');
  inspector=await injectPausedEntry({endpoint,loader,requireFrom,expectedArguments:['--workspace',workspace],timeout:Math.min(30000,remaining())});
  const chromiumEndpoint=await bounded(chromeEndpoint.promise,remaining(),'Packaged Chromium endpoint');
  browser=await chromium.connectOverCDP(chromiumEndpoint,{timeout:remaining()});
  assert.equal((await evaluate(observeNativeLifecycle)).observing,true);persistLog();
  return {
   async firstWindow({timeout:windowTimeout=60000}={}){const context=browser.contexts()[0];assert.ok(context,'Packaged Chromium context required');return context.pages()[0]??await context.waitForEvent('page',{timeout:windowTimeout});},
   evaluate,
   close(){return closePromise??=(async()=>{
    // app.quit invokes the unchanged native before-quit/save/drain contract.
    // CDP detachment alone is never evidence of a successful application close.
    await evaluate(({app})=>{app.quit();});inspector.close();
    let outcome;try{outcome=await bounded(exit.promise,120000,'Normal packaged application close');}
    catch(error){try{const page=browser.contexts()[0]?.pages()[0];if(page)await page.screenshot({path:path.join(output,'native-close-timeout.png'),fullPage:true,timeout:5000});}catch{}persistLog();throw error;}
    assert.equal(outcome.code,0,'Native application must exit normally after app.quit');assert.equal(outcome.signal,null);
    await browser.close().catch(()=>{});persistLog();return outcome;
   })();},
   abort,
  };
 }catch(error){await abort();throw Error(String(error?.stack??error)+'\nNative log:\n'+errorText.slice(-12000));}
}

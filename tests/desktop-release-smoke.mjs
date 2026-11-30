// Run with the ordinary Node inside a relocated or installed application:
// <bundled node> tests/desktop-release-smoke.mjs --app ABS_PAYLOAD_APP --output NEW_ABS_DIRECTORY [--native] [--shortcut ABS_LNK]
// --native requires MICROSCOPY_PLAYWRIGHT_MODULE pointing to a test-only pinned
// playwright-core/index.mjs; no browser download or test hook ships in the app.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,readlinkSync,realpathSync,writeFileSync,openSync,readSync,closeSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchPackagedDesktop,waitForNativeReadback} from './desktop-release-inspector.mjs';

const parameters={};
for(let i=2;i<process.argv.length;i++){
 const key=process.argv[i];
 if(key==='--native'&&!parameters.native){parameters.native=true;continue;}
 if(!['--app','--output','--shortcut'].includes(key)||parameters[key.slice(2)]||!process.argv[i+1])throw Error('Usage: --app ABS_PAYLOAD_APP --output NEW_ABS_DIRECTORY [--native] [--shortcut ABS_LNK]');
 parameters[key.slice(2)]=process.argv[++i];
}
assert.ok(path.isAbsolute(parameters.app??'')&&path.isAbsolute(parameters.output??''),'Explicit absolute application/output directories required');
if(parameters.shortcut)assert.ok(parameters.native&&process.platform==='win32'&&path.isAbsolute(parameters.shortcut),'Shortcut verification requires an absolute installed Windows shortcut and native validation');
const app=realpathSync.native(parameters.app),output=path.resolve(parameters.output);
assert.equal(existsSync(output),false,'Evidence directory must be new');
const bundle=await import(pathToFileURL(path.join(app,'runtime/lib/desktop_bundle.mjs')).href);
const metadata=bundle.readDesktopBundleMetadata(app);
assert.ok(metadata,'Versioned release manifest required');
assert.equal(metadata.architecture,process.arch,'Native release architecture must match the verifying host');
const sourceSha=process.env.MWB_RELEASE_SOURCE_SHA;
assert.match(sourceSha??'',/^[0-9a-f]{40}$/,'Exact release source SHA required');
assert.equal(JSON.parse(readFileSync(path.join(app,'BUNDLE.json'),'utf8')).source_commit,sourceSha);
const runtimeArgs=bundle.bundledDesktopArguments(app),node=runtimeArgs[1],python=runtimeArgs[3],electron=bundle.bundledDesktopExecutable(app);
assert.equal(realpathSync.native(process.execPath),node,'This smoke must run under the shipped ordinary Node');
assert.equal(process.versions.electron,undefined);
assert.ok(electron,'Packaged native executable required');
const installation=path.resolve(app,metadata.platform==='darwin'?'../../..':'../..');
const outRelative=path.relative(installation,output);
assert.ok(outRelative.startsWith('..')||path.isAbsolute(outRelative),'Evidence must stay outside the installed application');
mkdirSync(output,{recursive:true});
const workspace=path.join(output,'workspace 中文'),source=path.join(output,'public diffraction.tiff'),profile=path.join(output,'native profile');
const report={schema_version:1,result:'RUNNING',status:'RUNNING',source_sha:sourceSha,version:metadata.version,platform:process.platform,architecture:process.arch,native:{result:'NOT_TESTED'},scientific:{result:'NOT_TESTED'},scope:'relocated or installed packaged CPU runtime; public synthetic geometry; native GUI when requested',steps:[],not_tested:['experimental specimen accuracy','Developer ID or Windows publisher identity','PDE solver','PtyRAD GPU reconstruction','real model sending']};
const writeReport=()=>writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
writeReport();
const log=(name,details={})=>{report.steps.push({name,status:'PASS',...details});writeReport();console.log(JSON.stringify({step:name,status:'PASS'}));};
const hash=file=>{const digest=createHash('sha256'),fd=openSync(file,'r'),buffer=Buffer.alloc(1024*1024);try{let n;while((n=readSync(fd,buffer,0,buffer.length,null))>0)digest.update(buffer.subarray(0,n));}finally{closeSync(fd);}return digest.digest('hex');};
function inventory(directory){const entries={};const walk=(folder)=>{for(const name of readdirSync(folder).sort()){const file=path.join(folder,name),relative=path.relative(directory,file).split(path.sep).join('/'),stat=lstatSync(file);if(stat.isSymbolicLink())entries[relative]={link:readlinkSync(file)};else if(stat.isDirectory())walk(file);else if(stat.isFile())entries[relative]={sha256:hash(file)};else throw Error('Unexpected installation filesystem member');}};walk(directory);return entries;}
const originalInventory=inventory(installation);
writeFileSync(path.join(output,'installation-before.json'),JSON.stringify(originalInventory,null,2)+'\n');
// Remove ambient language overrides and all inherited provider destinations.
// Only this invocation's explicit workspace/interpreter may be used by helpers.
for(const key of Object.keys(process.env))if(/^(?:PYTHON|NODE_OPTIONS$|NODE_PATH$|ELECTRON_RUN_AS_NODE$|MICROSCOPY_|DM_MCP_|DM_IMAGE_|LD_LIBRARY_PATH$|DYLD_)/i.test(key)&&key!=='MICROSCOPY_PLAYWRIGHT_MODULE')delete process.env[key];
for(const key of Object.keys(process.env))if(key.toLowerCase()==='path')delete process.env[key];
process.env.PATH=[path.dirname(node),...(process.platform==='win32'?[path.join(process.env.SystemRoot??'C:\\Windows','System32')]:['/usr/bin','/bin'])].join(path.delimiter);
process.env.PYTHONNOUSERSITE='1';process.env.PYTHONDONTWRITEBYTECODE='1';process.env.MPLBACKEND='Agg';
process.env.MPLCONFIGDIR=path.join(output,'cache','matplotlib');process.env.NUMBA_CACHE_DIR=path.join(output,'cache','numba');process.env.XDG_CACHE_HOME=path.join(output,'cache');
process.env.MICROSCOPY_PYTHON=python;process.env.MICROSCOPY_PTYRAD_PYTHON=python;process.env.MICROSCOPY_STRUCTURE_PYTHON=python;
process.env.MICROSCOPY_IMAGE_WORKSPACE=path.join(output,'doctor-images');process.env.MICROSCOPY_STRUCTURE_WORKSPACE=path.join(output,'doctor-structures');
process.chdir(output);
function command(executable,args,timeout=180000){return new Promise((resolve,reject)=>{const child=spawn(executable,args,{cwd:output,env:{...process.env},windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',settled=false;const timer=setTimeout(()=>{child.kill();finish(Error('Bounded release verification command timed out'));},timeout);const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};child.once('error',finish);child.stdout.on('data',chunk=>{stdout+=chunk;if(Buffer.byteLength(stdout)>8*1024*1024){child.kill();finish(Error('Release probe output exceeds bound'));}});child.stderr.on('data',chunk=>{stderr+=chunk;if(Buffer.byteLength(stderr)>8*1024*1024){child.kill();finish(Error('Release probe diagnostic exceeds bound'));}});child.once('close',code=>finish(code===0?null:Error('Release verification command failed ('+code+'): '+stderr.slice(-12000)),{stdout,stderr}));});}
const load=relative=>import(pathToFileURL(path.join(app,'runtime',relative)).href);
let backend,client,nativeApp;
try{
 const {stdout}=await command(node,[path.join(app,'runtime/tools/science_doctor.mjs'),'all']);
 const capabilities=JSON.parse(stdout);writeFileSync(path.join(output,'capabilities.json'),JSON.stringify(capabilities,null,2)+'\n');
 const exclusions=new Set(['ptyrad_engine','phasefield_pde']);
 assert.ok(Array.isArray(capabilities.capabilities)&&capabilities.capabilities.length>=16);
 for(const capability of capabilities.capabilities)if(!exclusions.has(capability.id))assert.ok(['dependencies_checked','external_cli_dependencies_checked'].includes(capability.status),capability.id+': '+capability.status+' '+JSON.stringify({error:capability.dependency_probe?.error,blocked_reasons:capability.blocked_reasons}));
 log('bundled_cpu_capabilities',{capabilities:capabilities.capabilities.map(c=>({id:c.id,status:c.status})),scientific_execution:false});
 await command(python,['-I','-B','-c',String.raw`import sys,numpy as np,tifffile
y,x=np.indices((96,96));a=np.zeros((96,96),dtype=np.float32)
for px,py in [(68,48),(28,48),(48,68),(48,28),(68,68),(28,28)]:a+=(100*np.exp(-((x-px)**2+(y-py)**2)/(2*1.1**2))).astype(np.float32)
a+=(1000*np.exp(-((x-48)**2+(y-48)**2)/(2*1.1**2))).astype(np.float32)
tifffile.imwrite(sys.argv[1],a,photometric='minisblack',metadata=None)
`,source]);
 const sourceHash=hash(source);
 const {DesktopBackendClient}=await load('lib/desktop_backend_client.mjs');
 const {StdioImageClient}=await load('tools/image_panel.mjs');
 const {readAnalysisWorkspace,readAnalysisWorkspaceResumeSnapshot}=await load('lib/analysis_workspace.mjs');
 const {runCli}=await load('lib/workbench_cli.mjs');
 let address;
 const start=async(initial=false)=>{backend=new DesktopBackendClient({node,workspace,python,...(initial?{source}: {})});const ready=await backend.ready;assert.equal(ready.node,process.version);address=new URL(ready.url);};
 const get=async route=>{const response=await fetch(new URL(route,address),{headers:{'X-Panel-Token':address.hash.slice(1),Connection:'close'}});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const post=async(route,body)=>{const state=await get('/api/state');const response=await fetch(new URL(route,address),{method:'POST',headers:{Origin:address.origin,'X-Panel-Token':address.hash.slice(1),'Content-Type':'application/json',Connection:'close'},body:JSON.stringify({expected_object_id:state.object.object_id,draft_revision:state.edit_state.draft_revision,...body})});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const save=async id=>post('/api/workspace',{action:'save',save_id:id,expected_working_revision:(await get('/api/state')).workspace_analysis.working_revision});
 const close=async()=>{const state=await backend.status();assert.equal(state.dirty,false);await backend.close(state.working_revision);backend=null;};
 const objects=()=>readdirSync(path.join(workspace,'objects')).map(id=>({id,hash:hash(path.join(workspace,'objects',id,'object.json'))})).sort((a,b)=>a.id.localeCompare(b.id));
 await start(true);const initial=await get('/api/state');assert.equal(initial.candidate_provider.available,true,'Bundled ASE/diffsims must be available through the existing Panel provider');
 client=new StdioImageClient({workspace,python});let serial=0;
 const write=async(name,args)=>(await client.tool(name,{...args,request_id:'desktop-release-'+(++serial)})).data;
 const scaled=await write('image_calibrate',{object_id:initial.object.object_id,scope:'image',coordinate_domain:'reciprocal_space',declare_reciprocal:true,xy_scale:{x:.025,y:.025,unit:'1/nm'},source_text:'Independent analytic synthetic detector scale; not experimental calibration'});
 const centered=await write('image_center',{object_id:scaled.object_id,center_xy:[48,48],coordinate_space:'source_array_indices',source_text:'Analytic synthetic pattern centre'});
 const preview=await write('image_preview',{object_id:centered.object_id,max_size:128});
 await post('/api/action',{action:'show',params:{object_id:preview.object_id}});
 await post('/api/action',{action:'saed-run',params:{source_text:'Public synthetic diffraction; finite primitive lattice hypothesis',center:{mode:'stored'},spots:[{id:'A',xy:[68,48]},{id:'B',xy:[48,68]},{id:'C',xy:[68,68]}],indexing:{enabled:true,models:['P'],max_index:1,max_candidates:5,relative_tolerance:1e-6,angle_tolerance_deg:.001}}});
 const result=(await get('/api/saed-workflow')).result;
 assert.equal(result.analysis_status,'COMPLETE');assert.equal(result.report.measurement.spots[0].d_nm,2);assert.equal(result.report.measurement.angles[0].angle_deg,90);assert.equal(result.report.chemical_phase_identified,false);assert.equal(result.report.fft_computed,false);
 const beforeRecovery=objects();const recovered=(await client.tool('image_result',{request_id:result.request_id})).data;assert.equal(recovered.object_id,result.object_id);assert.deepEqual(objects(),beforeRecovery);
 await save('desktop-release-first');const snapshot=readAnalysisWorkspaceResumeSnapshot(workspace);assert.equal(snapshot.saed_study.runs[0].result.object_id,result.object_id);
 const inspected=await runCli({command:'inspect',workspace,save_id:'desktop-release-first'});assert.equal(inspected.data.saed_study.runs[0].request_id,result.request_id);
 await close();await start();const reopened=await get('/api/saed-workflow');assert.equal(reopened.currentness,'current_saved_image');assert.equal(reopened.result.object_id,result.object_id);assert.deepEqual(objects(),beforeRecovery);
 const exported=await post('/api/action',{action:'saed-export',params:{index:0}});for(const name of ['report.json','geometry.json','spots.csv','angles.csv','overlay.svg'])assert.ok(readdirSync(exported.saed_study.last_export.output_dir).some(file=>file.endsWith(name)));
 await save('desktop-release-export');await close();await client.close();client=null;
 assert.equal(hash(source),sourceHash);
 const stableScience=objects();
 report.scientific={result:'PASS',d_nm:2,angle_deg:90,source_sha256:sourceHash,source_unchanged:true,original_request_recovered:true,cif_provider_available:true,result_object_id:result.object_id};
 log('real_mcp_panel_cli_save_reopen_export',{d_nm:2,angle_deg:90,source_unchanged:true,original_request_recovered:true,cif_provider_available:true,result_object_id:result.object_id});
 if(parameters.native){
  const driver=process.env.MICROSCOPY_PLAYWRIGHT_MODULE;assert.ok(path.isAbsolute(driver??''),'--native requires MICROSCOPY_PLAYWRIGHT_MODULE');
  const {chromium}=await import(pathToFileURL(driver).href);const loader=fileURLToPath(new URL('./desktop-release-native-loader.cjs',import.meta.url));
  nativeApp=await launchPackagedDesktop({chromium,executable:electron,app,workspace,profile,loader,output,env:{...process.env},timeout:180000});
  const page=await nativeApp.firstWindow({timeout:180000});await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/(?:#[a-f0-9]{48})?$/,{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>{const name=document.querySelector('#source-name');return Boolean(window.workbenchDesktop&&name&&name.textContent?.trim()&&name.textContent!=='正在读取图像来源…');},null,{timeout:60000});
  const observed=await nativeApp.evaluate(({app,BrowserWindow})=>({version:app.getVersion(),packaged:app.isPackaged,windows:BrowserWindow.getAllWindows().map(window=>({visible:window.isVisible(),preferences:Object.fromEntries(['sandbox','contextIsolation','nodeIntegration','webSecurity','allowRunningInsecureContent','webviewTag'].map(key=>[key,window.webContents.getLastWebPreferences()[key]]))})),spawns:globalThis.__mwbNativeReleaseProbe.spawns}));
  assert.equal(observed.version,metadata.version);assert.equal(observed.packaged,true);assert.equal(observed.windows.length,1);assert.equal(observed.windows[0].visible,true);
  assert.deepEqual(observed.windows[0].preferences,{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false});
  assert.ok(observed.spawns.some(child=>realpathSync.native(child.executable)===node&&child.arguments[0]===path.join(app,'runtime/tools/desktop_backend.mjs')),'Native app must own the shipped ordinary Node backend');
  let windowsBranding;
  if(process.platform==='win32'){
   const branding=await import(pathToFileURL(path.join(app,'runtime/lib/desktop_branding.mjs')).href);
   const {icon}=branding.desktopWindowIcon(process.platform);
   assert.equal(icon,path.join(app,'runtime/assets/windows/MicroscopyWorkbench.ico'));
   const loaded=await nativeApp.evaluate(({nativeImage},file)=>{const image=nativeImage.createFromPath(file);return {empty:image.isEmpty(),size:image.getSize()};},icon);
   assert.equal(loaded.empty,false,'Packaged Windows icon must load in the shipped Electron');
   assert.ok(loaded.size.width>=16&&loaded.size.height>=16);
   windowsBranding={icon_sha256:hash(icon),native_icon_loadable:true,native_icon_size:loaded.size};
   if(parameters.shortcut){
    const shortcut=await nativeApp.evaluate(({shell},file)=>shell.readShortcutLink(file),parameters.shortcut);
    assert.equal(realpathSync.native(shortcut.target),electron,'Start menu shortcut must launch the installed executable');
    assert.equal(realpathSync.native(shortcut.icon),electron,'Start menu shortcut must use the branded executable icon');
    assert.equal(shortcut.iconIndex,0);
    assert.equal(shortcut.appUserModelId,branding.WINDOWS_APP_ID,'Start menu and app must share one taskbar identity');
    windowsBranding.shortcut={result:'PASS',...shortcut};
   }
   log('windows_native_icon_and_shortcut',windowsBranding);
  }
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  await page.screenshot({path:path.join(output,'native-workbench.png'),fullPage:true});
  await page.getByRole('button',{name:'衍射标定',exact:true}).click();await page.locator('#open-saed-workflow').click();await page.locator('#saed-dialog').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#saed-results')?.textContent?.includes('当前参数下的分析已完成'),null,{timeout:30000});
  await page.screenshot({path:path.join(output,'native-saed.png'),fullPage:true});
  await page.locator('#close-saed-workflow').click();
  // Save and close through the existing native menu/lifecycle, never app.exit.
  const readNativeWorkspace=()=>page.evaluate(async()=>{const token=sessionStorage.getItem('mcp-dm-panel-token');if(!token)throw Error('Native Panel token unavailable');const response=await fetch('/api/workspace',{headers:{'X-Panel-Token':token}});if(!response.ok)throw Error('Native workspace read failed');const value=await response.json(),s=value.workspace_analysis;return {status:s?.status,dirty:s?.dirty,save_id:s?.save_id,working_revision:s?.working_revision,can_close:s?.can_close};});
  const beforeNativeSave=await readNativeWorkspace();assert.equal(beforeNativeSave.save_id,'desktop-release-export');
  const saveCommand=await nativeApp.evaluate(({Menu})=>{const probe=globalThis.__mwbNativeReleaseProbe,start=probe.lifecycle.length,item=Menu.getApplicationMenu().items.flatMap(menu=>menu.submenu?.items??[]).find(item=>item.label==='保存分析工作区');if(!item?.click)throw Error('Native Save menu missing');item.click();const request=probe.lifecycle.slice(start).find(event=>event.kind==='renderer_action_request'&&event.action==='save');if(!request)throw Error('Native Save did not dispatch its original action');return {id:request.id,started_at:request.at,observation_start:start};});
  let nativeSaveProof;
  await waitForNativeReadback(async()=>{
   const [workspaceStatus,observedSave]=await Promise.all([readNativeWorkspace(),nativeApp.evaluate((_electron,command)=>{const events=globalThis.__mwbNativeReleaseProbe.lifecycle.slice(command.observation_start);return {reply:events.find(event=>event.kind==='renderer_action_reply'&&event.id===command.id),dialogs:events.filter(event=>event.kind==='native_dialog_open')};},saveCommand)]);
   assert.equal(observedSave.dialogs.length,0,'Native Save requires unresolved user attention: '+JSON.stringify(observedSave.dialogs));
   if(observedSave.reply)assert.equal(observedSave.reply.ok,true,observedSave.reply.error??'Original native Save failed');
   if(observedSave.reply?.id!==saveCommand.id||workspaceStatus.status!=='clean'||workspaceStatus.dirty!==false||workspaceStatus.can_close!==true||typeof workspaceStatus.save_id!=='string'||workspaceStatus.save_id.length===0||workspaceStatus.save_id===beforeNativeSave.save_id)return false;
   nativeSaveProof={command_id:saveCommand.id,started_at:saveCommand.started_at,reply_at:observedSave.reply.at,previous_save_id:beforeNativeSave.save_id,...workspaceStatus};return true;
  });
  writeFileSync(path.join(output,'native-save.json'),JSON.stringify(nativeSaveProof,null,2)+'\n');log('native_menu_save_read_back',nativeSaveProof);
  await nativeApp.close();nativeApp=null;
  const nativeSaved=readAnalysisWorkspace(workspace);assert.equal(nativeSaved.save_id,nativeSaveProof.save_id);assert.equal(nativeSaved.recovery_available,false);
  const nativeSnapshot=readAnalysisWorkspaceResumeSnapshot(workspace);assert.equal(nativeSnapshot.saed_study.runs[0].result.object_id,result.object_id);assert.deepEqual(objects(),stableScience);assert.equal(hash(source),sourceHash);
  report.native={result:'PASS',version:observed.version,packaged:true,visible:true,security_preferences:observed.windows[0].preferences,ordinary_node_from_bundle:true,source_unchanged:true,scientific_objects_unchanged:true,renderer_node_access:false,native_save_read_back:true,native_save:nativeSaveProof,normal_close:true};
  if(windowsBranding)report.native.windows_branding=windowsBranding;
  log('packaged_native_window_save_close',report.native);
 }else report.not_tested.push('native Electron window');
 const finalInventory=inventory(installation);assert.deepEqual(finalInventory,originalInventory,'Running the application must not mutate the installed payload');
 log('installed_payload_unchanged',{files:Object.keys(finalInventory).length});
 report.result='PASS';report.status='PASS';writeReport();console.log(JSON.stringify({result:'PASS',report:path.join(output,'report.json')}));
}catch(error){report.result='FAIL';report.status='FAIL';report.error=String(error?.stack??error);writeReport();throw error;}
finally{if(client)await client.close();if(backend)await backend.abnormalDrain();if(nativeApp)try{await nativeApp.close();}catch{await nativeApp.abort();}}

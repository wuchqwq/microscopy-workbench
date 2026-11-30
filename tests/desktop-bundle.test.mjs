import test from 'node:test';import assert from 'node:assert/strict';
import path from 'node:path';import vm from 'node:vm';import {fileURLToPath} from 'node:url';import {tmpdir} from 'node:os';import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync,realpathSync,unlinkSync} from 'node:fs';
import {bundledDesktopArguments,bundledDesktopExecutable,bundledDesktopViewerArguments,bundledDesktopViewerSwitch,readDesktopBundleMetadata} from '../lib/desktop_bundle.mjs';
import {supportsDesktopPanel} from '../lib/desktop_panel_activation.mjs';
test('bundle paths follow relocation and preserve user workspace/source arguments',t=>{
 const root=realpathSync.native(mkdtempSync(path.join(tmpdir(),'bundle-paths-')));t.after(()=>rmSync(root,{recursive:true,force:true}));for(const n of ['node/bin/node','python/bin/python3.13']){const p=path.join(root,'runtimes',n);mkdirSync(path.dirname(p),{recursive:true});writeFileSync(p,'local path fixture, not executable');}
 const args=bundledDesktopArguments(root,['-psn_0_42','--workspace',path.join(root,'user workspace')],'darwin');assert.deepEqual(args,['--node',path.join(root,'runtimes/node/bin/node'),'--python',path.join(root,'runtimes/python/bin/python3.13'),'--workspace',path.join(root,'user workspace')]);
 assert.throws(()=>bundledDesktopArguments(root,['--python','/different'],'darwin'),/bundled/);assert.throws(()=>bundledDesktopArguments('relative'),/Absolute/);
});
test('missing or linked-outside bundled runtimes fail before startup',t=>{
 const root=realpathSync.native(mkdtempSync(path.join(tmpdir(),'bundle-refuse-'))),outside=realpathSync.native(mkdtempSync(path.join(tmpdir(),'outside-runtime-')));t.after(()=>{rmSync(root,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true});});assert.throws(()=>bundledDesktopArguments(root,[],'darwin'),/missing/);const target=path.join(outside,'node');writeFileSync(target,'not executable');mkdirSync(path.join(root,'runtimes/node/bin'),{recursive:true});symlinkSync(target,path.join(root,'runtimes/node/bin/node'));assert.throws(()=>bundledDesktopArguments(root,[],'darwin'),/missing|escapes/);
});

test('relocated macOS bundle resolves its own Electron without a development dependency',t=>{
 const scratch=realpathSync.native(mkdtempSync(path.join(tmpdir(),'bundled-viewer-')));
 t.after(()=>rmSync(scratch,{recursive:true,force:true}));
 const contents=path.join(scratch,'Relocated Workbench.app','Contents');
 const app=path.join(contents,'Resources','app'),exe=path.join(contents,'MacOS','Electron');
 mkdirSync(app,{recursive:true});mkdirSync(path.dirname(exe),{recursive:true});writeFileSync(exe,'fixture');
 assert.equal(bundledDesktopExecutable(app,'darwin'),exe);
 assert.equal(bundledDesktopExecutable(scratch,'darwin'),null);
 unlinkSync(exe);
 assert.throws(()=>bundledDesktopExecutable(app,'darwin'),/Bundled Electron executable/);
 const outside=path.join(scratch,'outside-Electron');
 writeFileSync(outside,'fixture');symlinkSync(outside,exe);
 assert.throws(()=>bundledDesktopExecutable(app,'darwin'),/Bundled Electron executable/);
});

const manifest=platform=>({format:2,kind:'DESKTOP_DISTRIBUTION_CANDIDATE',platform,architecture:platform==='darwin'?'arm64':'x64',version:'0.2.0',product_name:'Microscopy Workbench',entrypoint:'runtime/tools/desktop_bundle_entry.mjs',node_path:platform==='darwin'?'runtimes/node/bin/node':'runtimes/node/node.exe',python_path:platform==='darwin'?'runtimes/python/bin/python3.13':'runtimes/python/python.exe',electron_path:platform==='darwin'?'../../MacOS/MicroscopyWorkbench':'../../Microscopy Workbench.exe'});
function releaseFixture(t,platform='win32'){
 const scratch=realpathSync.native(mkdtempSync(path.join(tmpdir(),'relocated release 中文-')));t.after(()=>rmSync(scratch,{recursive:true,force:true}));
 const app=path.join(scratch,...(platform==='win32'?['Workbench','resources','app']:['Workbench.app','Contents','Resources','app'])),data=manifest(platform);
 mkdirSync(app,{recursive:true});writeFileSync(path.join(app,'BUNDLE.json'),JSON.stringify(data));
 for(const relative of [data.node_path,data.python_path,data.electron_path]){const file=path.resolve(app,relative);mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,'inert runtime fixture');}
 return {app,data,metadata:path.join(app,'BUNDLE.json')};
}
test('relocated release layouts use only their explicit bundled runtimes and native executable',t=>{
 for(const platform of ['darwin','win32']){const {app,data}=releaseFixture(t,platform);
  assert.deepEqual(readDesktopBundleMetadata(app,platform),data);
  assert.deepEqual(bundledDesktopArguments(app,['--workspace',path.join(app,'user-data')],platform),['--node',path.resolve(app,data.node_path),'--python',path.resolve(app,data.python_path),'--workspace',path.join(app,'user-data')]);
  assert.equal(bundledDesktopExecutable(app,platform),path.resolve(app,data.electron_path));
  assert.equal(supportsDesktopPanel(platform,app),true);
 }
});
test('release manifests cannot redirect runtime paths, alter architecture or select a foreign platform',t=>{
 const {app,data,metadata}=releaseFixture(t);
 for(const patch of [{node_path:'../../outside/node.exe'},{python_path:'/external/python.exe'},{electron_path:'../../another.exe'},{entrypoint:'runtime/tools/another.mjs'},{platform:'darwin'},{architecture:'arm64'},{format:3},{version:'bad\nversion'}]){
  writeFileSync(metadata,JSON.stringify({...data,...patch}));
  assert.throws(()=>bundledDesktopArguments(app,[],'win32'),/manifest/);
  assert.equal(supportsDesktopPanel('win32',app),false);
 }
 writeFileSync(metadata,'{');assert.throws(()=>readDesktopBundleMetadata(app,'win32'),/manifest/);
 writeFileSync(metadata,' '.repeat(2*1024*1024+1));assert.throws(()=>readDesktopBundleMetadata(app,'win32'),/bounded/);
 unlinkSync(metadata);assert.equal(bundledDesktopExecutable(app,'win32'),null);assert.throws(()=>bundledDesktopArguments(app,[],'win32'),/manifest/);
});
test('Mac release uses its named executable while historical local manifests retain the old fixed executable',t=>{
 const {app,data,metadata}=releaseFixture(t,'darwin');
 writeFileSync(metadata,JSON.stringify({...data,architecture:'x64'}));assert.equal(readDesktopBundleMetadata(app,'darwin').architecture,'x64');assert.ok(bundledDesktopArguments(app,[],'darwin')[1].endsWith(path.join('node','bin','node')));
 assert.equal(bundledDesktopExecutable(app,'darwin'),path.resolve(app,'../../MacOS/MicroscopyWorkbench'));
 const legacy=path.resolve(app,'../../MacOS/Electron');writeFileSync(legacy,'historical local fixture');
 writeFileSync(metadata,JSON.stringify({...data,electron_path:'../../MacOS/Electron'}));assert.throws(()=>bundledDesktopExecutable(app,'darwin'),/fixed bundle layout/);
 for(const format of [undefined,1]){writeFileSync(metadata,JSON.stringify({format,kind:'LOCAL_UNRELEASED_CANDIDATE',architecture:'arm64'}));assert.equal(readDesktopBundleMetadata(app,'darwin'),null);assert.equal(bundledDesktopExecutable(app,'darwin'),legacy);}
 unlinkSync(metadata);assert.equal(bundledDesktopExecutable(app,'darwin'),legacy);
});
test('Windows runtime and native executable links are refused before launch',t=>{
 const {app,data}=releaseFixture(t),outside=path.join(path.dirname(path.dirname(app)),'outside.exe');writeFileSync(outside,'inert fixture');
 const node=path.resolve(app,data.node_path);unlinkSync(node);symlinkSync(outside,node);assert.throws(()=>bundledDesktopArguments(app,[],'win32'),/missing|escapes/);
 const electron=path.resolve(app,data.electron_path);unlinkSync(electron);symlinkSync(outside,electron);assert.throws(()=>bundledDesktopExecutable(app,'win32'),/Bundled Electron/);assert.equal(supportsDesktopPanel('win32',app),false);
});

test('packaged Electron dispatches attached requests without importing the ordinary app entry',async()=>{
 const entry=new URL('../tools/desktop_bundle_entry.mjs',import.meta.url);
 const code=readFileSync(entry,'utf8').replace(/^import .*;\r?\n/gm,'')
  .replaceAll('import.meta.url',JSON.stringify(entry.href)).replace(/\bimport\(/g,'__load(');
 const identity=['/isolated workspace','a'.repeat(32),'b'.repeat(32),'1','original-request'];
 const run=async(args,defaultApp=false)=>{
  const process={versions:{electron:'test'},execPath:'/Applications/Workbench.app/Contents/MacOS/Electron',defaultApp,env:{PYTHONPATH:'untrusted',PYTHONHOME:'untrusted'}};
  process.argv=[process.execPath,...(defaultApp?['app']:[]),...args];
  const loaded=[];let mainCalls=0;
  const context={URL,fileURLToPath,path,homedir:()=>path.join(tmpdir(),'isolated-user'),process,bundledDesktopViewerArguments, bundledDesktopArguments:(_root,user)=>{mainCalls++;return user;},__load:async script=>{loaded.push(script);}};
  await vm.runInNewContext('(async()=>{'+code+'})()',context);
  assert.equal(process.env.PYTHONDONTWRITEBYTECODE,'1');assert.ok(path.isAbsolute(process.env.NUMBA_CACHE_DIR));assert.ok(process.env.MPLCONFIGDIR.startsWith(path.join(tmpdir(),'isolated-user')));
  return {loaded,args:Array.from(process.argv.slice(2)),mainCalls,pythonPath:process.env.PYTHONPATH};
 };
 for(const defaultApp of [false,true]){
  const attached=await run(['-psn_0_42',bundledDesktopViewerSwitch,...identity],defaultApp);
  assert.deepEqual(attached,{loaded:['./desktop_panel_viewer.mjs'],args:identity,mainCalls:0,pythonPath:undefined});
  const malformed=await run([bundledDesktopViewerSwitch],defaultApp);
  assert.deepEqual(malformed.loaded,['./desktop_panel_viewer.mjs']);assert.equal(malformed.mainCalls,0);
  const standard=await run(['--workspace','/isolated workspace'],defaultApp);
  assert.deepEqual(standard.loaded,['./desktop_main.mjs']);assert.equal(standard.mainCalls,1);
 }
});

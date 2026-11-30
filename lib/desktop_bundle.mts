// Resolve only runtimes carried by this application. No Homebrew, venv or PATH
// discovery, downloads, installation, credentials or model connection here.
import path from 'node:path';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';

export interface DesktopBundleMetadata {
 format:2;kind:'DESKTOP_DISTRIBUTION_CANDIDATE';platform:'darwin'|'win32';architecture:'arm64'|'x64';version:string;product_name:string;
 entrypoint:string;node_path:string;python_path:string;electron_path:string;
}
const layouts={
 darwin:{node_path:'runtimes/node/bin/node',python_path:'runtimes/python/bin/python3.13',electron_path:'../../MacOS/MicroscopyWorkbench'},
 win32:{node_path:'runtimes/node/node.exe',python_path:'runtimes/python/python.exe',electron_path:'../../Microscopy Workbench.exe'},
} as const;
function applicationRoot(bundleRoot:string):string {
 if(!path.isAbsolute(bundleRoot))throw Error('Absolute application root required');
 return realpathSync.native(bundleRoot);
}
// Manifest paths are descriptive, never executable input. Only the fixed
// platform layouts above can select a runtime; extra inventory fields are inert.
export function readDesktopBundleMetadata(bundleRoot:string,platform:NodeJS.Platform=process.platform):DesktopBundleMetadata|null {
 const root=applicationRoot(bundleRoot),file=path.join(root,'BUNDLE.json');
 if(!existsSync(file))return null;
 const stat=lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2*1024*1024||realpathSync.native(file)!==file)throw Error('Invalid bounded application manifest');
 let v:unknown;try{v=JSON.parse(readFileSync(file,'utf8'));}catch{throw Error('Invalid application manifest JSON');}
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid application manifest');
 const value=v as Record<string,unknown>;
 // Old local Mac candidates have no format marker. Their unchanged fixed
 // layout remains supported; they are not promoted to release metadata.
 if((value.format===undefined||value.format===1)&&value.kind==='LOCAL_UNRELEASED_CANDIDATE'&&platform==='darwin')return null;
 if(value.format!==2||value.kind!=='DESKTOP_DISTRIBUTION_CANDIDATE'||value.platform!==platform||(platform!=='darwin'&&platform!=='win32')||!(platform==='darwin'?['arm64','x64'].includes(String(value.architecture)):value.architecture==='x64')||typeof value.version!=='string'||!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(value.version)||value.version.length>80||value.product_name!=='Microscopy Workbench'||value.entrypoint!=='runtime/tools/desktop_bundle_entry.mjs')throw Error('Application manifest does not match this supported platform');
 const layout=layouts[platform];
 if(Object.entries(layout).some(([key,expected])=>value[key]!==expected))throw Error('Application manifest runtime paths differ from the fixed bundle layout');
 return Object.fromEntries(['format','kind','platform','architecture','version','product_name','entrypoint','node_path','python_path','electron_path'].map(key=>[key,value[key]])) as unknown as DesktopBundleMetadata;
}

export const bundledDesktopViewerSwitch='--mwb-attached-viewer';
const desktopArguments=(args:readonly string[])=>args.filter(arg=>!/^\-psn_\d+_\d+$/.test(arg));

export function bundledDesktopViewerArguments(args:readonly string[]):string[]|null {
 const selected=desktopArguments(args);
 return selected[0]===bundledDesktopViewerSwitch?selected.slice(1):null;
}

export function bundledDesktopExecutable(bundleRoot:string,platform:NodeJS.Platform=process.platform):string|null {
 const root=applicationRoot(bundleRoot),metadata=readDesktopBundleMetadata(root,platform);
 const resources=path.dirname(root),contents=path.dirname(resources);
 if(platform!=='darwin'&&platform!=='win32')return null;
 if(path.basename(root)!=='app')return null;
 if(platform==='darwin'&&(path.basename(resources)!=='Resources'||path.basename(contents)!=='Contents'||path.extname(path.dirname(contents))!=='.app'))return null;
 if(platform==='win32'&&(path.basename(resources)!=='resources'||!metadata))return null;
 const executable=path.resolve(root,platform==='darwin'&&!metadata?'../../MacOS/Electron':layouts[platform].electron_path);
 if(!existsSync(executable)||!lstatSync(executable).isFile()||realpathSync.native(executable)!==executable)throw Error('Bundled Electron executable missing or linked outside application');
 return executable;
}
export function bundledDesktopArguments(bundleRoot:string,args:readonly string[]=[],platform:NodeJS.Platform=process.platform):string[]{
 const root=applicationRoot(bundleRoot),selected=desktopArguments(args),metadata=readDesktopBundleMetadata(root,platform);
 if(platform!=='darwin'&&platform!=='win32'||platform==='win32'&&!metadata)throw Error('A supported platform application manifest is required');
 if(selected.some(a=>a==='--node'||a==='--python'))throw Error('The application uses its bundled Node and Python runtimes');
 const executable=(relative:string)=>{const file=path.join(root,relative);if(!existsSync(file)||!lstatSync(file).isFile())throw Error('Bundled runtime missing: '+relative);const actual=realpathSync.native(file),rel=path.relative(root,actual);if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('Bundled runtime escapes application');return actual;};
 return ['--node',executable(layouts[platform].node_path),'--python',executable(layouts[platform].python_path),...selected];
}

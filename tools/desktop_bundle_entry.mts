// Electron's packaged main entry; ordinary Node remains the scientific helper.
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {homedir} from 'node:os';
import {bundledDesktopArguments,bundledDesktopViewerArguments} from '../lib/desktop_bundle.mjs';
if(!process.versions.electron)throw Error('Open the application with its Electron executable');
const root=fileURLToPath(new URL('../../',import.meta.url)),user=process.argv.slice((process as NodeJS.Process&{defaultApp?:boolean}).defaultApp?2:1);
process.env.PYTHONNOUSERSITE='1';process.env.PYTHONDONTWRITEBYTECODE='1';delete process.env.PYTHONPATH;delete process.env.PYTHONHOME;
// Python extension caches belong to the application profile, never to a signed
// or read-only installation. Workers may narrow these further to their workspace.
const cacheRoot=path.join(process.env.MWB_DESKTOP_PROFILE??path.join(homedir(),'.microscopy-workbench'),'scientific-cache');
if(!path.isAbsolute(cacheRoot))throw Error('An absolute application cache directory is required');
const cacheRelative=path.relative(root,cacheRoot);
if(!cacheRelative||!cacheRelative.startsWith('..')&&!path.isAbsolute(cacheRelative))throw Error('Application caches must be outside the installed bundle');
process.env.MPLCONFIGDIR=path.join(cacheRoot,'matplotlib');process.env.NUMBA_CACHE_DIR=path.join(cacheRoot,'numba');process.env.XDG_CACHE_HOME=cacheRoot;
const viewer=bundledDesktopViewerArguments(user);
if(viewer!==null){
 process.argv=[process.execPath,fileURLToPath(import.meta.url),...viewer];
 await import('./desktop_panel_viewer.mjs');
}else{
 process.argv=[process.execPath,fileURLToPath(import.meta.url),...bundledDesktopArguments(root,user)];
 await import('./desktop_main.mjs');
}

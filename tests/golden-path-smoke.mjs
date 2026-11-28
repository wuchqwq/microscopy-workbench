// Current Golden Path: public synthetic TIFF -> Panel live FFT -> save -> close/reopen -> export.
// This is a transport/lifecycle/provenance smoke, not an experimental accuracy test.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {StdioImageClient,createImagePanel} from '../tools/image_panel.mjs';
import {readAnalysisWorkspaceResumeSnapshot} from '../lib/analysis_workspace.mjs';

const output=process.env.MICROSCOPY_SMOKE_OUTPUT;
if(!output||!path.isAbsolute(output)||existsSync(output))throw new Error('MICROSCOPY_SMOKE_OUTPUT must be a new absolute directory');
mkdirSync(output,{recursive:true});
const python=process.env.MICROSCOPY_PYTHON??(process.platform==='win32'?'python':'python3');
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const source=path.join(output,'public-synthetic.tiff');
const workspace=path.join(output,'workspace');
const exportDir=path.join(output,'golden-export');
const generated=spawnSync(python,['-B','-c',String.raw`
import json, sys
from pathlib import Path
import numpy as np
import tifffile
import PIL
import scipy
out=Path(sys.argv[1])
y,x=np.indices((96,96),dtype=np.float32)
image=(100.0 + 2.0*np.cos(2*np.pi*(7*x+5*y)/96.0)).astype(np.float32)
tifffile.imwrite(out,image,photometric='minisblack',metadata=None)
print(json.dumps({'python':sys.executable,'python_version':sys.version.split()[0],'numpy':np.__version__,'Pillow':PIL.__version__,'tifffile':tifffile.__version__,'scipy':scipy.__version__,'shape_yx':list(image.shape),'dtype':str(image.dtype),'truth_scope':'analytic synthetic carrier; not experimental accuracy'}))
`,source],{encoding:'utf8',env:{...process.env,PYTHONPATH:''}});
assert.equal(generated.status,0,generated.stderr);
const environment=JSON.parse(generated.stdout.trim());
assert.ok(path.isAbsolute(environment.python),'resolved Python executable must be absolute');
const panelPython=environment.python;
const gitHead=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});
const gitStatus=spawnSync('git',['status','--porcelain','--untracked-files=normal'],{encoding:'utf8'});
writeFileSync(path.join(output,'environment.json'),JSON.stringify({...environment,node:process.version,platform:process.platform,architecture:process.arch,git_head:gitHead.status===0?gitHead.stdout.trim():null,git_worktree_dirty:gitStatus.status===0?Boolean(gitStatus.stdout.trim()):null,smoke:'golden-path-v1'},null,2)+'\n');
const sourceHash=hash(source);
const client=new StdioImageClient({workspace,python:panelPython});
let panel;
const calls=[];
let serial=0;
const call=async(name,args={})=>{const request={...args,request_id:`golden-path-${++serial}`};const value=(await client.tool(name,request)).data;calls.push({name,request,response:{object_id:value.object_id,kind:value.kind,request_id:value.request_id,state:value.state}});return value;};
try{
 const opened=await call('image_open',{source_path:source});
 const frame=await call('image_frame',{object_id:opened.object_id,frame_index:0});
 const view=await call('image_preview',{object_id:frame.object_id,max_size:128});
 panel=await createImagePanel({workspace,python:panelPython,object_id:view.object_id});
 const post=async(route,body)=>{
  const state=panel.state(),origin=new URL(panel.url).origin;
  const response=await fetch(origin+route,{method:'POST',headers:{Origin:origin,'X-Panel-Token':panel.token,'Content-Type':'application/json',Connection:'close'},body:JSON.stringify({expected_object_id:state.object.object_id,draft_revision:state.edit_state.draft_revision,...body})});
  const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;
 };
 const selection={kind:'rectangle',coordinates:[16,16,80,80],coordinate_space:'source_pixels',source_object_id:frame.object_id,panel:panel.state().object.panels[0]};
 const live=(await post('/api/action',{action:'live-fft',params:{selection,window:'hann',subtract_mean:true}})).live_fft;
 assert.equal(live.reused,false);assert.ok(live.object_id);
 const saved=await post('/api/workspace',{action:'save',save_id:'golden-path-save',expected_working_revision:panel.state().workspace_analysis.working_revision});
 assert.equal(saved.workspace_analysis.status,'clean');
 const expectedObject=panel.state().object.object_id;
 await panel.close();panel=null;
 panel=await createImagePanel({workspace,python:panelPython,object_id:expectedObject,analysis_restore:readAnalysisWorkspaceResumeSnapshot(workspace)});
 assert.equal(panel.state().object.object_id,expectedObject);
 const reopenedLive=(await post('/api/action',{action:'live-fft',params:{selection,window:'hann',subtract_mean:true}})).live_fft;
 assert.deepEqual(reopenedLive,{...live,reused:true},'reopen must reuse the saved FFT, not create a historical duplicate');
 const exported=await post('/api/action',{action:'export',params:{}});
 const receipt=exported.last_operation;
 assert.ok(receipt.output_dir);
 const resolvedExport=path.resolve(receipt.output_dir);
 assert.ok(resolvedExport.startsWith(path.resolve(workspace)+path.sep),'Panel export must stay inside the run-owned workspace');
 assert.ok(readdirSync(resolvedExport).length>0,'export must publish at least one file');
 assert.equal(hash(source),sourceHash,'synthetic source must remain unchanged');
 const report={result:'PASS',schema:'golden-path-v1',scope:['public synthetic TIFF','Panel live FFT','workspace save','close/reopen','FFT reuse','export'],synthetic_accuracy:'NOT_TESTED: analytic synthetic carrier validates workflow and interface contracts only; no experimental ground truth',not_tested:['browser gestures','real specimen accuracy','native DM/GMS','physical/material interpretation'],source_sha256:sourceHash,live_request_id:live.request_id,reopened_request_id:reopenedLive.request_id,fft_reused_after_reopen:reopenedLive.reused,exported_files:readdirSync(resolvedExport).sort(),calls:calls.length};
 writeFileSync(path.join(output,'calls.json'),JSON.stringify(calls,null,2)+'\n');
 writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
}finally{
 if(panel)await panel.close();
 await client.close();
}

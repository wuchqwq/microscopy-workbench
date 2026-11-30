// Public analytic SAED -> real stdio/Python -> Panel -> explicit save/reopen/export.
// This validates interface/provenance and known synthetic geometry, not specimen accuracy.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readdirSync,readFileSync,rmSync,existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {StdioImageClient,createImagePanel} from '../tools/image_panel.mjs';
import {readAnalysisWorkspaceResumeSnapshot} from '../lib/analysis_workspace.mjs';
import {runCli} from '../lib/workbench_cli.mjs';

const root=mkdtempSync(path.join(os.tmpdir(),'public-saed-workflow-'));
const source=path.join(root,'public-diffraction.tiff'),workspace=path.join(root,'workspace');
const candidate=process.env.MICROSCOPY_PYTHON??(process.platform==='win32'?'python':'python3');
const setup=spawnSync(candidate,['-B','-c',String.raw`
import sys, numpy as np, tifffile
y,x=np.indices((96,96));a=np.zeros((96,96),dtype=np.float32)
for px,py in [(68,48),(28,48),(48,68),(48,28),(68,68),(28,28)]:
    a+=(100*np.exp(-((x-px)**2+(y-py)**2)/(2*1.1**2))).astype(np.float32)
a+=(1000*np.exp(-((x-48)**2+(y-48)**2)/(2*1.1**2))).astype(np.float32)
tifffile.imwrite(sys.argv[1],a,photometric='minisblack',metadata=None)
print(sys.executable)
`,source],{encoding:'utf8',env:{...process.env,PYTHONPATH:''}});
assert.equal(setup.status,0,setup.stderr);const python=setup.stdout.trim();assert.ok(path.isAbsolute(python));
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const sourceHash=hash(source),objectCount=()=>readdirSync(path.join(workspace,'objects')).length;
let client,panel,serial=0;
try{
 client=new StdioImageClient({workspace,python});
 const write=async(name,args)=>(await client.tool(name,{...args,request_id:'saed-smoke-'+(++serial)})).data;
 const capabilities=(await client.tool('science_capabilities',{capability:'saed',probe_dependencies:true})).data;
 assert.equal(capabilities.capabilities[0].status,'dependencies_checked');assert.equal(existsSync(workspace),false);
 const workflow=(await client.tool('science_workflows',{workflow:'saed_measurement'})).data.workflows[0];
 assert.ok(workflow.steps.some(step=>step.tool==='image_saed'));assert.equal(existsSync(workspace),false);
 const opened=await write('image_open',{source_path:source});
 const frame=await write('image_frame',{object_id:opened.object_id,frame_index:0});
 const scaled=await write('image_calibrate',{object_id:frame.object_id,scope:'image',coordinate_domain:'reciprocal_space',declare_reciprocal:true,xy_scale:{x:.025,y:.025,unit:'1/nm'},source_text:'Independent analytic synthetic scale; no specimen inference'});
 const centered=await write('image_center',{object_id:scaled.object_id,center_xy:[48,48],coordinate_space:'source_array_indices',source_text:'Independent analytic pattern centre'});
 const view=await write('image_preview',{object_id:centered.object_id,max_size:128});
 panel=await createImagePanel({workspace,python,object_id:view.object_id});
 const post=async(route,body)=>{const state=panel.state(),origin=new URL(panel.url).origin;const response=await fetch(origin+route,{method:'POST',headers:{Origin:origin,'X-Panel-Token':panel.token,'Content-Type':'application/json',Connection:'close'},body:JSON.stringify({expected_object_id:state.object.object_id,draft_revision:state.edit_state.draft_revision,...body})});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const resultView=async()=>{const response=await fetch(new URL('/api/saed-workflow',panel.url),{headers:{'X-Panel-Token':panel.token,Connection:'close'}});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const parameters={source_text:'Public analytic diffraction; finite primitive model is an explicit hypothesis',center:{mode:'stored'},spots:[{id:'A',xy:[68,48]},{id:'B',xy:[48,68]},{id:'C',xy:[68,68]}],indexing:{enabled:true,models:['P'],max_index:1,max_candidates:5,relative_tolerance:1e-6,angle_tolerance_deg:.001}};
 const ran=await post('/api/action',{action:'saed-run',params:parameters});
 assert.equal(ran.saed_study.runs.length,1);assert.equal(ran.saed_study.pending,undefined);
 const observed=await resultView(),analysis=observed.result;
 assert.equal(observed.currentness,'current_saved_image');assert.equal(analysis.kind,'saed');assert.equal(analysis.analysis_status,'COMPLETE');
 assert.equal(analysis.report.measurement.spots[0].d_nm,2);assert.ok(Math.abs(analysis.report.measurement.spots[2].d_nm-Math.sqrt(2))<1e-12);
 assert.equal(analysis.report.measurement.angles[0].angle_deg,90);assert.equal(analysis.report.chemical_phase_identified,false);
 assert.ok(analysis.report.indexing.model_results[0].candidates.some(c=>Math.abs(c.lattice_parameter_nm-2)<1e-12));
 assert.equal(analysis.report.fft_computed,false);assert.ok(observed.overlay_png_base64.length);
 const manifestFile=path.join(workspace,'objects',analysis.object_id,'object.json'),manifestHash=hash(manifestFile);
 const beforeRead=objectCount();
 const recovered=(await client.tool('image_result',{request_id:analysis.request_id})).data;
 assert.equal(recovered.object_id,analysis.object_id);assert.equal(objectCount(),beforeRead);
 await post('/api/workspace',{action:'save',save_id:'saed-public-save',expected_working_revision:panel.state().workspace_analysis.working_revision});
 const snapshot=readAnalysisWorkspaceResumeSnapshot(workspace);assert.equal(snapshot.saed_study.runs[0].result.object_id,analysis.object_id);
 const inspected=await runCli({command:'inspect',workspace,save_id:'saed-public-save'});assert.equal(inspected.data.saed_study.runs[0].request_id,analysis.request_id);
 await panel.close();panel=null;
 panel=await createImagePanel({workspace,python,object_id:view.object_id,analysis_restore:snapshot});
 const reopened=await resultView();assert.equal(reopened.result.object_id,analysis.object_id);assert.equal(reopened.currentness,'current_saved_image');assert.equal(objectCount(),beforeRead);
 if(process.env.MICROSCOPY_SAED_BROWSER_TEST==='1')await new Promise((resolve,reject)=>{
  const browser=spawn(python,['-B',fileURLToPath(new URL('./saed-workflow-browser.py',import.meta.url))],{stdio:['ignore','pipe','pipe'],env:{...process.env,MICROSCOPY_PANEL_URL:panel.url}});
  let output='';const timer=setTimeout(()=>browser.kill(),60000);
  browser.stdout.on('data',chunk=>{output+=chunk.toString();});browser.stderr.on('data',chunk=>{output+=chunk.toString();});
  browser.once('error',error=>{clearTimeout(timer);reject(error);});
  browser.once('close',code=>{clearTimeout(timer);if(code!==0)reject(Error('SAED browser smoke failed: '+output));else{console.log(output.trim());resolve();}});
 });
 const exported=await post('/api/action',{action:'saed-export',params:{index:0}}),out=exported.saed_study.last_export;
 assert.equal(out.result_object_id,analysis.object_id);
 const exportedFiles=readdirSync(out.output_dir);
 for(const name of ['report.json','geometry.json','spots.csv','angles.csv','overlay.svg'])assert.ok(exportedFiles.some(file=>file.endsWith(name)),name+' must be exported');
 const displayRevision=await write('image_preview',{object_id:view.object_id,gamma:1.4,max_size:128});
 await post('/api/action',{action:'show',params:{object_id:displayRevision.object_id}});
 const historical=await resultView();assert.equal(historical.currentness,'historical_source');assert.equal(historical.result.object_id,analysis.object_id);
 assert.equal(hash(manifestFile),manifestHash);assert.equal(hash(source),sourceHash);
 const manifests=readdirSync(path.join(workspace,'objects')).map(id=>JSON.parse(readFileSync(path.join(workspace,'objects',id,'object.json'),'utf8')));
 assert.equal(manifests.filter(m=>m.kind==='fft').length,0);assert.equal(manifests.filter(m=>m.kind==='saed').length,1);
 console.log(JSON.stringify({result:'PASS',scope:'public synthetic known geometry; real MCP/worker/Panel HTTP/CLI save inspection/reopen/export',d_nm:2,angle_deg:90,saed_objects:1,fft_objects:0,original_request_recovered:true,historical_source_marked:true,source_unchanged:true,browser:process.env.MICROSCOPY_SAED_BROWSER_TEST==='1'?'saved result and revision form checked':'not_tested',not_tested:['experimental accuracy','native host','GPU reconstruction']}));
}finally{if(panel)await panel.close();if(client)await client.close();rmSync(root,{recursive:true,force:true});}

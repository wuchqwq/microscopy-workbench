import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,symlinkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PanelSaedWorkflow,readSaedStudy,saedReferenceHashes} from '../lib/panel_saed_workflow.mjs';
import {AnalysisWorkspace,acquireAnalysisWorkspaceOwner,analysisContent,analysisReferences,readAnalysisWorkspace,readAnalysisWorkspaceResumeSnapshot} from '../lib/analysis_workspace.mjs';

const image='a'.repeat(32),newImage='b'.repeat(32);
const canonical=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const sha=value=>createHash('sha256').update(value).digest('hex');
const request={source_text:'Independent standard; explicit review of centre and peaks.',center:{mode:'stored'},spots:'auto',indexing:{enabled:false}};

async function fixture(run){
 // The real Python provider resolves its workspace before recording requests.
 // Windows temp paths can use an 8.3 alias; fixtures must record that same root.
 const root=realpathSync.native(mkdtempSync(path.join(tmpdir(),'panel-saed-'))),calls=[],changes=[];
 for(const id of [image,newImage]){const directory=path.join(root,'objects',id);mkdirSync(directory,{recursive:true});writeFileSync(path.join(directory,'object.json'),JSON.stringify({object_id:id}));}
 mkdirSync(path.join(root,'requests'));
 let count=0,queryReady=true,hook=null;
 const lose=new Set();
 const manifestPath=id=>path.join(root,'objects',id,'object.json');
 const journalPath=id=>path.join(root,'requests',id+'.json');
 const read=id=>JSON.parse(readFileSync(manifestPath(id),'utf8'));
 function writeOriginal(name,args,metadata,spelling=value=>canonical(value)){
  const parameters={...args,action:name.slice('image_'.length),workspace:root};
  const response={ok:true,state:'completed',backend:'external-image-workspace',...metadata};
  const parameterBytes=spelling(parameters),record={schema_version:1,request_id:args.request_id,state:'completed',parameters,parameters_sha256:sha(parameterBytes),response,object_manifest_sha256:sha(readFileSync(manifestPath(metadata.object_id)))};
  // Python canonical numeric spellings can differ from JS; preserve its exact
  // parameters byte slice while keeping the original scientific JSON values.
  writeFileSync(journalPath(args.request_id),canonical(record).replace(canonical(parameters),parameterBytes)+'\n');
  return response;
 }
 const call=async(name,args)=>{
  calls.push({name,args:structuredClone(args)});
  if(hook){const replacement=await hook(name,args);if(replacement!==undefined)return replacement;}
  if(name==='image_info')return {data:{ok:true,state:'completed',backend:'external-image-workspace',...read(args.object_id)},png:'saved-overlay'};
  if(name==='image_result')return {data:queryReady?JSON.parse(readFileSync(journalPath(args.request_id),'utf8')).response:{state:'unknown',request_id:args.request_id}};
  const object_id=(++count).toString(16).padStart(32,'0'),metadata={object_id,request_id:args.request_id,backend:'external-image-workspace',kind:name==='image_saed'?'saed':'export',parent_object_id:args.object_id};
  if(name==='image_saed')Object.assign(metadata,{saed_version:1,analysis_status:'NEEDS_REVIEW',review_reasons:['SYNTHETIC_REVIEW'],report:{center:{mode:args.center?.mode??'stored',xy:[64,64],applied_to_image:false},spots:[{id:'P1',xy:[74,64]},{id:'P2',xy:[64,74]}],calibration_policy:'independent_wrapper_scale_fixed'}});
  else metadata.output_dir=args.output_dir;
  mkdirSync(path.dirname(manifestPath(object_id)));writeFileSync(manifestPath(object_id),JSON.stringify(metadata));
  const data=writeOriginal(name,args,metadata);
  if(lose.has(name))throw Error('committed but reply lost');
  return {data};
 };
 let service;service=new PanelSaedWorkflow(root,call,null,()=>changes.push(service.snapshot()));
 const h={root,call,calls,changes,service,lose,manifestPath,journalPath,read,writeOriginal,setHook(fn){hook=fn;},queryReady(value){queryReady=value;}};
 try{return await run(h);}finally{rmSync(root,{recursive:true,force:true});}
}

test('run freezes source and explicit assumptions before dispatch; provider manifests have no transport state',()=>fixture(async h=>{
 await h.service.run(request,image);
 assert.deepEqual(h.calls.map(call=>call.name),['image_saed']);
 assert.equal(h.changes[0].pending.image_object_id,image);
 assert.equal(h.changes[0].runs.length,0);
 const saved=h.service.snapshot(),run=saved.runs[0];
 assert.equal(h.read(run.result.object_id).state,undefined);
 assert.deepEqual(run.parameters,{...request,object_id:image});
 assert.equal(saved.pending,undefined);
 await h.service.validate();
 const before=h.calls.filter(call=>call.name==='image_saed').length;
 const result=await h.service.results(image);
 assert.equal(result.read_only,true);
 assert.equal(result.currentness,'current_saved_image');
 assert.equal(result.overlay_png_base64,'saved-overlay');
 assert.equal(result.result.analysis_status,'NEEDS_REVIEW');
 assert.equal(h.calls.filter(call=>call.name==='image_saed').length,before);
}));

test('registry-invalid parameters are rejected before pending or dispatch, so correction does not create an unknown request',()=>fixture(async h=>{
 for(const invalid of [{detection:{max_spots:1}},{detection:{min_distance:2.5}},{detection:{threshold_rel:1}},{indexing:{enabled:true,models:['HCP'],c_over_a:.2}},{center:{mode:'auto'},spots:[{id:'A',xy:[1,2]}]}]){
  await assert.rejects(h.service.run({...request,...invalid},image));
  assert.equal(h.service.snapshot(),null);assert.equal(h.calls.length,0);assert.equal(h.changes.length,0);
 }
 await h.service.run(request,image);assert.equal(h.service.study.runs.length,1);
}));

test('lost reply survives reopen and queries only the original request, never replaying analysis',()=>fixture(async h=>{
 h.lose.add('image_saed');h.queryReady(false);
 await assert.rejects(h.service.run(request,image),/reply lost/);
 const snapshot=h.service.snapshot(),original=snapshot.pending.request_id;
 assert.equal(snapshot.runs.length,0);
 const restored=new PanelSaedWorkflow(h.root,h.call,JSON.parse(JSON.stringify(snapshot)),()=>{});
 await restored.query();
 assert.equal(restored.study.pending.request_id,original);
 await assert.rejects(restored.run(request,image),/original/);
 h.queryReady(true);
 await Promise.all([restored.query(),restored.query()]);
 await restored.query();
 assert.equal(restored.study.pending,undefined);
 assert.equal(restored.study.runs.length,1);
 assert.equal(restored.study.runs[0].request_id,original);
 assert.equal(h.calls.filter(call=>call.name==='image_saed').length,1);
 assert.ok(h.calls.filter(call=>call.name==='image_result').every(call=>call.args.request_id===original));
}));

test('wrong original result identity stays fenced instead of publishing history',()=>fixture(async h=>{
 h.lose.add('image_saed');await assert.rejects(h.service.run(request,image));
 const p=h.service.snapshot().pending;
 h.setHook((name)=>name==='image_result'?{data:{state:'completed',request_id:'other-request',object_id:'c'.repeat(32),kind:'saed',parent_object_id:image}}:undefined);
 await assert.rejects(h.service.query(),/not confirmed/);
 assert.equal(h.service.study.pending.request_id,p.request_id);
 assert.equal(h.service.study.runs.length,0);
 await assert.rejects(h.service.run(request,newImage),/original/);
 assert.equal(h.calls.filter(call=>call.name==='image_saed').length,1);
}));

test('terminal failed journal must match original parameters and exact hashed bytes; exponent spelling is preserved',()=>fixture(async h=>{
 const input={...request,source_text:'参数 { "parameters": "文字" }',indexing:{enabled:true,models:['FCC'],relative_tolerance:0.000001}};
 h.setHook((name)=>{if(name==='image_saed')throw Error('response lost before outcome is known');});
 await assert.rejects(h.service.run(input,image));
 const p=h.service.snapshot().pending;
 const parameters={...p.parameters,request_id:p.request_id,action:'saed',workspace:h.root};
 const wrong={...parameters,object_id:newImage};
 const writeFailure=(value,bytes=canonical(value))=>{
  const record={schema_version:1,request_id:p.request_id,state:'failed',parameters:value,parameters_sha256:sha(bytes),response:{state:'failed',request_id:p.request_id,error:{code:'INVALID_ARGUMENT',message:'verified refusal'}}};
  writeFileSync(h.journalPath(p.request_id),canonical(record).replace(canonical(value),bytes));
 };
 writeFailure(wrong);h.queryReady(false);await h.service.query();assert.ok(h.service.study.pending);
 const pythonBytes=canonical(parameters).replace('0.000001','1e-06');writeFailure(parameters,pythonBytes);
 await h.service.query();
 assert.equal(h.service.study.pending,undefined);
 assert.equal(h.service.study.last_failure.state,'failed');
 assert.equal(h.service.study.last_failure.automatic_retry,false);
 assert.equal(h.service.study.runs.length,0);
 assert.equal(h.calls.filter(call=>call.name==='image_saed').length,1);
}));

test('explicit admission refusal releases only that original attempt and does not assert a computation occurred',()=>fixture(async h=>{
 h.setHook((name,args)=>{if(name==='image_saed')throw Object.assign(Error('metadata busy'),{code:'WORKSPACE_METADATA_BUSY',submission_state:'not_submitted',request_id:args.request_id});});
 await assert.rejects(h.service.run(request,image));
 assert.equal(h.service.study.pending,undefined);
 assert.equal(h.service.study.last_failure.state,'not_submitted');
 assert.equal(h.service.study.runs.length,0);
 assert.equal(h.calls.length,1);
}));

test('save and reopen preserve reference-only history, exact parameters and immutable provider manifest hashes',()=>fixture(async h=>{
 await h.service.run(request,image);
 const point={object_id:image,frame_identity:null,selection:null,edit_state:{},window_collection:{records:[]},saed_study:h.service.snapshot()};
 const owner=acquireAnalysisWorkspaceOwner(h.root,{role:'cli'});
 try{
  const store=new AnalysisWorkspace(h.root,point,owner);
  await store.save('saved-saed',store.status().working_revision,value=>h.service.validate(value.saed_study));
  const saved=readAnalysisWorkspace(h.root).savepoint,resumed=readAnalysisWorkspaceResumeSnapshot(h.root);
  assert.deepEqual(resumed.saed_study,point.saed_study);
  assert.deepEqual(analysisReferences(h.root,resumed),saved.references);
  const run=point.saed_study.runs[0];
  assert.equal(saved.references[run.result.object_id],run.result.manifest_sha256);
  assert.ok(saved.references[image]);
  assert.equal('report' in run,false);
  const restored=new PanelSaedWorkflow(h.root,h.call,resumed.saed_study,()=>{});
  assert.equal((await restored.results(newImage)).currentness,'historical_source');
  assert.equal(h.calls.filter(call=>call.name==='image_saed').length,1);
 }finally{owner.release();}
 const changed=h.service.snapshot();changed.runs[0].parameters.center={mode:'auto'};
 await assert.rejects(h.service.validate(changed),/parameters differ/);
 const forged=new PanelSaedWorkflow(h.root,h.call,changed,()=>{});
 const unreadable=await forged.results(image);
 assert.equal(unreadable.result,null);
 assert.match(unreadable.unavailable,/parameters differ/);
}));

test('old snapshots retain identical content hashes when the optional study is missing or null',()=>{
 const old={object_id:image,frame_identity:null,selection:null,window_collection:{records:[]},edit_state:{}};
 assert.deepEqual(analysisContent(old),analysisContent({...old,saed_study:null}));
 assert.equal('saed_study' in analysisContent(old),false);
 assert.throws(()=>readSaedStudy({version:1,runs:[],computed_result:{}}),/Unexpected/);
});

test('tampered or linked manifests never display as valid saved scientific results',()=>fixture(async h=>{
 await h.service.run(request,image);
 const saved=h.service.snapshot(),file=h.manifestPath(saved.runs[0].result.object_id),original=readFileSync(file);
 writeFileSync(file,original.toString().replace('SYNTHETIC_REVIEW','ALTERED_REVIEW'));
 assert.throws(()=>saedReferenceHashes(h.root,saved),/changed/);
 await assert.rejects(h.service.validate(),/changed/);
 assert.match((await h.service.results(image)).unavailable,/verified/);
 writeFileSync(file,original);
 const linked=path.join(h.root,'linked-manifest.json');writeFileSync(linked,original);rmSync(file);symlinkSync(linked,file);
 assert.throws(()=>saedReferenceHashes(h.root,saved),/ordinary/);
}));

test('export binds the selected historical result; a lost reply queries once without repeating export',()=>fixture(async h=>{
 await h.service.run(request,image);
 const run=h.service.study.runs[0],output_dir=path.join(h.root,'review-export');
 h.lose.add('image_export');await assert.rejects(h.service.exportResult(0,output_dir),/reply lost/);
 const saved=h.service.snapshot(),original=saved.pending.request_id;
 assert.equal(saved.pending.parameters.object_id,run.result.object_id);
 const restored=new PanelSaedWorkflow(h.root,h.call,saved,()=>{});
 await restored.query();await restored.query();await restored.validate();
 assert.equal(restored.study.last_export.result_object_id,run.result.object_id);
 assert.equal(restored.study.last_export.output_dir,output_dir);
 assert.equal(restored.study.last_export.request_id,original);
 assert.equal(restored.study.pending,undefined);
 assert.equal(h.calls.filter(call=>call.name==='image_export').length,1);
 assert.equal((await restored.results(newImage)).currentness,'historical_source');
}));

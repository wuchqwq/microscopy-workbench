import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createScienceRuntime} from '../lib/science/create_science_runtime.mjs';
import {createScienceCapabilitiesModule,probeScienceDependencies} from '../lib/science_capabilities.mjs';
import {ToolRegistry} from '../lib/runtime/tool_registry.mjs';

const python=process.env.MICROSCOPY_TEST_PYTHON||process.env.MICROSCOPY_PYTHON||(process.platform==='win32'?'python':'python3');
const probeScript=fileURLToPath(new URL('../tools/probe_science_dependencies.py',import.meta.url));
const parsed=reply=>JSON.parse(reply.content.find(c=>c.type==='text').text);
const temp=()=>mkdtempSync(path.join(os.tmpdir(),'science-capability-test-'));
const positive=options=>Promise.resolve({schema_version:1,python_executable:options.python,python_version:'3.13.0',scope:'imports_and_declared_versions_only',scientific_execution:false,
 groups:Object.fromEntries(options.groups.map(group=>[group,{ok:true,checks:[{module:'test_fixture',distribution:null,version:null,constraint:null,requirements_file:null,required_symbols:['callable'],status:'available'}]}]))});

test('actual runtime registers read-only discovery, no probe/workspace/science side effects by default',async()=>{
 const directory=temp(),workspace=path.join(directory,'not-created'),runtime=createScienceRuntime({env:{MICROSCOPY_IMAGE_WORKSPACE:workspace,MICROSCOPY_PANEL:'0',MICROSCOPY_PYTHON:path.join(directory,'missing-python')}});
 try{
  const names=runtime.registry.listTools().map(t=>t.name);
  for(const name of ['science_capabilities','science_workflows']){
   assert.ok(names.includes(name));
   const contract=runtime.registry.describe(name);
   assert.equal(contract.effects.kind,'inspect');assert.equal(contract.effects.sourceMutation,false);assert.equal(contract.effects.requestId,'none');
  }
  const report=parsed(await runtime.registry.call('science_capabilities',{}));
  assert.equal(report.read_only,true);assert.equal(report.scientific_execution,false);assert.equal(report.physical_validation,'not_performed');
  assert.equal(report.capabilities.find(c=>c.id==='image').status,'registered_not_probed');
  assert.equal(report.capabilities.find(c=>c.id==='structure').status,'not_registered');
  assert.equal(report.capabilities.find(c=>c.id==='ptyrad_engine').status,'not_connected');
  assert.equal(report.capabilities.find(c=>c.id==='phasefield_pde').status,'not_connected');
  assert.equal(report.capabilities.find(c=>c.id==='ptyrad_cli').status,'not_configured');
  assert.equal(existsSync(workspace),false);
  await assert.rejects(runtime.registry.call('science_capabilities',{capability:'invented_engine'}));
  await assert.rejects(runtime.registry.call('science_workflows',{workflow:'roi_fft',request_id:'must-not-write'}));
 }finally{runtime.close();rmSync(directory,{recursive:true,force:true});}
});

test('configured image/structure/standalone Python remain distinct; HCP uses image Python',async()=>{
 const directory=temp(),env={MICROSCOPY_IMAGE_WORKSPACE:path.join(directory,'image'),MICROSCOPY_STRUCTURE_WORKSPACE:path.join(directory,'structure'),MICROSCOPY_PANEL:'0',MICROSCOPY_PYTHON:'/explicit/image/python',MICROSCOPY_STRUCTURE_PYTHON:'/explicit/structure/python',MICROSCOPY_PTYRAD_PYTHON:'/explicit/diagnostics/python'};
 const runtime=createScienceRuntime({env}),registry=new ToolRegistry(),calls=[];
 registry.register(createScienceCapabilitiesModule({listTools:()=>runtime.registry.listTools(),env,probe:async options=>{calls.push(options);return positive(options);}})).seal();
 try{
  const report=parsed(await registry.call('science_capabilities',{probe_dependencies:true}));
  assert.equal(calls.length,3);
  assert.equal(calls.find(c=>c.scope==='image').python,env.MICROSCOPY_PYTHON);
  assert.ok(calls.find(c=>c.scope==='image').groups.includes('saed_hcp'));
  assert.equal(calls.find(c=>c.scope==='structure').python,env.MICROSCOPY_STRUCTURE_PYTHON);
  assert.equal(calls.find(c=>c.scope==='ptyrad_cli').python,env.MICROSCOPY_PTYRAD_PYTHON);
  assert.equal(report.capabilities.find(c=>c.id==='image').status,'dependencies_checked');
  assert.equal(report.capabilities.find(c=>c.id==='structure').status,'dependencies_checked');
  assert.equal(report.capabilities.find(c=>c.id==='ptyrad_cli').status,'external_cli_dependencies_checked');
  assert.equal(report.capabilities.find(c=>c.id==='ptyrad_engine').status,'not_connected');
  assert.equal(existsSync(env.MICROSCOPY_IMAGE_WORKSPACE),false);assert.equal(existsSync(env.MICROSCOPY_STRUCTURE_WORKSPACE),false);
 }finally{registry.close();runtime.close();rmSync(directory,{recursive:true,force:true});}
});

test('available packages never hide a missing registered tool or a required recipe step',async()=>{
 const directory=temp(),env={MICROSCOPY_IMAGE_WORKSPACE:path.join(directory,'image'),MICROSCOPY_PANEL:'0'};
 const runtime=createScienceRuntime({env}),registry=new ToolRegistry();
 registry.register(createScienceCapabilitiesModule({listTools:()=>runtime.registry.listTools().filter(t=>!['image_fft','image_center'].includes(t.name)),env,probe:positive})).seal();
 try{
  const fft=parsed(await registry.call('science_capabilities',{capability:'fft',probe_dependencies:true})).capabilities[0];
  assert.equal(fft.status,'not_registered');assert.deepEqual(fft.missing_tools,['image_fft']);
  const workflow=parsed(await registry.call('science_workflows',{workflow:'scan_diffraction',probe_dependencies:true})).workflows[0];
  assert.equal(workflow.status,'blocked');assert.ok(workflow.missing_tools.includes('image_center'));
  assert.ok(workflow.steps.find(s=>s.tool==='image_import_diffraction_roi').required_arguments.includes('request_id'));
  assert.ok(workflow.required_inputs.length);assert.ok(workflow.expected_outputs.length);
 }finally{registry.close();runtime.close();rmSync(directory,{recursive:true,force:true});}
});

test('missing runtime reports actionable unavailability and creates no provider records',async()=>{
 const directory=temp(),workspace=path.join(directory,'never-created');
 const runtime=createScienceRuntime({env:{MICROSCOPY_IMAGE_WORKSPACE:workspace,MICROSCOPY_PANEL:'0',MICROSCOPY_PYTHON:path.join(directory,'missing-python')}});
 try{
  const row=parsed(await runtime.registry.call('science_capabilities',{capability:'image',probe_dependencies:true})).capabilities[0];
  assert.equal(row.status,'dependencies_unavailable');
  assert.match(row.dependency_probe.error,/python_spawn_failed/);assert.ok(row.next_steps.length);assert.equal(existsSync(workspace),false);
 }finally{runtime.close();rmSync(directory,{recursive:true,force:true});}
});

test('real subprocess rejects self-contradictory probe readiness, and cancellation does not start a child',async()=>{
 const directory=temp(),fake=path.join(directory,'false-probe.py');
 writeFileSync(fake,'import json\nprint(json.dumps({"schema_version":1,"python_executable":"fake","python_version":"3.13","scope":"imports_and_declared_versions_only","scientific_execution":False,"groups":{"image":{"ok":True,"checks":[{"module":"numpy","required_symbols":["load"],"version":"0","constraint":None,"status":"unavailable"}]}}}))\n');
 try{
  const report=await probeScienceDependencies({python,scope:'image',groups:['image'],probeScript:fake});
  assert.equal(report.error,'malformed_probe_result');
  const controller=new AbortController();controller.abort();
  const stopped=await probeScienceDependencies({python:path.join(directory,'missing'),scope:'image',groups:['image'],probeScript:fake,signal:controller.signal});
  assert.equal(stopped.error,'cancelled_before_probe');
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test('a running cold structure probe remains cancellable before its longer deadline',{timeout:10000},async()=>{
 const directory=temp(),fake=path.join(directory,'slow-structure-import.py'),controller=new AbortController();
 writeFileSync(fake,'import time\ntime.sleep(120)\n');
 const pending=probeScienceDependencies({python,scope:'structure',groups:['structure'],probeScript:fake,signal:controller.signal});
 const cancel=setTimeout(()=>controller.abort(),100);
 try{const stopped=await pending;assert.equal(stopped.error,'cancelled');assert.deepEqual(stopped.groups,{});}
 finally{clearTimeout(cancel);controller.abort();rmSync(directory,{recursive:true,force:true});}
});

test('Python probe requires callable submodules and respects exact versions, including DM and diffsims',()=>{
 const script=`import runpy,sys,types,json
p=runpy.run_path(sys.argv[1]); g=p['inspect'].__globals__
assert not p['compatible']('0.15.1','==0.15.0')
assert not p['compatible']('0.7.1','==0.7.0')
assert not p['compatible']('0.25.0rc1','>=0.25,<0.27')
assert p['compatible']('0.26','>=0.25,<0.27')
versions={'numpy':'2.5.4','Pillow':'12.3.0','tifffile':'2026.11.26','scipy':'1.18.1'}
g['metadata'].version=lambda name: versions[name]
symbols=['asarray','load','fft2','open','TiffFile','gaussian_filter','maximum_filter','execute']
def imported(name):
 m=types.SimpleNamespace(**{s:lambda:None for s in symbols})
 if name=='numpy.fft': m.fft2=None
 return m
g['import_module']=imported
report=p['inspect'](['image'])
assert report['groups']['image']['ok'] is False
failed=[c for c in report['groups']['image']['checks'] if c['module']=='numpy.fft'][0]
assert failed['status']=='unavailable' and 'missing callable' in failed['reason']
g['import_module']=lambda name: types.SimpleNamespace(**{s:lambda:None for s in symbols})
versions['numpy']='1.0.0'
report=p['inspect'](['image'])
assert report['groups']['image']['ok'] is False
failed=[c for c in report['groups']['image']['checks'] if c['module']=='numpy'][0]
assert failed['status']=='version_mismatch' and failed['constraint']=='==2.5.4'
print(json.dumps({'checked':'broken submodule and strict runtime versions'}))
`;
 const checked=spawnSync(python,['-B','-c',script,probeScript],{encoding:'utf8',timeout:10000,maxBuffer:65536,windowsHide:true});
 assert.equal(checked.status,0,String(checked.error??checked.stderr));
 assert.match(checked.stdout,/broken submodule/);
});

test('SAED recipe describes reciprocal evidence and bounded indexing, never camera calibration or inferred counts',async()=>{
 const directory=temp(),runtime=createScienceRuntime({env:{MICROSCOPY_IMAGE_WORKSPACE:path.join(directory,'image'),MICROSCOPY_PANEL:'0'}});
 try{
  const report=parsed(await runtime.registry.call('science_workflows',{workflow:'saed_measurement'}));
  assert.equal(report.workflows.length,1);const recipe=report.workflows[0];
  assert.ok(recipe.steps.some(s=>s.tool==='image_saed'));
  assert.ok(recipe.optional_capabilities.includes('saed_hcp'));
  assert.match(recipe.limitations.join(' '),/No automatic reference-ring\/camera-constant calibration/);
  assert.match(report.recovery,/original ID/);
  assert.equal(report.physical_validation,'not_performed');
 }finally{runtime.close();rmSync(directory,{recursive:true,force:true});}
});

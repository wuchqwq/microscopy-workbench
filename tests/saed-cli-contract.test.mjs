import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtempSync,existsSync,readFileSync,rmSync} from 'node:fs';
import {CliExecution,parseCliArgs,runCli,decodeToolResult} from '../lib/workbench_cli.mjs';

const image='1'.repeat(32);
const reply=data=>({content:[{type:'text',text:JSON.stringify(data)}]});
const fixture=t=>{const root=mkdtempSync(path.join(os.tmpdir(),'saed-cli-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return {root,workspace:path.join(root,'never-created'),python:path.join(root,'missing-python')};};

test('discovery CLI selects exact task/backend and never creates a scientific workspace',async t=>{
 const f=fixture(t);
 for(const [command,flag,id,field]of [['doctor','--capability','saed','capabilities'],['workflows','--workflow','saed_measurement','workflows']]){
  const args=parseCliArgs([command,'--workspace',f.workspace,'--python',f.python,flag,id,'--no-probe']);
  const value=await runCli(args);
  assert.equal(value.status,'completed');assert.equal(value.data.read_only,true);assert.equal(value.data.scientific_execution,false);
  assert.equal(value.data[field].length,1);assert.equal(value.data[field][0].id,id);assert.equal(value.data[field][0].status,'registered_not_probed');
  assert.equal(existsSync(f.workspace),false);
 }
 const selected=await runCli(parseCliArgs(['doctor','--workspace',f.workspace,'--python',f.python,'--capability','saed']));
 assert.equal(selected.status,'unavailable');assert.equal(selected.data.capabilities[0].status,'dependencies_unavailable');
 const blocked=await runCli(parseCliArgs(['workflows','--workspace',f.workspace,'--python',f.python,'--workflow','saed_measurement']));
 assert.equal(blocked.status,'unavailable');assert.equal(blocked.data.workflows[0].status,'blocked');
 assert.equal(existsSync(f.workspace),false);
 assert.throws(()=>parseCliArgs(['query','--workspace',f.workspace,'--python',f.python,'--request-id','q','--no-probe']),/no-probe/);
 assert.throws(()=>parseCliArgs(['doctor','--workspace',f.workspace,'--python',f.python,'--workflow','saed_measurement']),/workflow/);
 assert.throws(()=>parseCliArgs(['doctor','--workspace',f.workspace,'--python',f.python,'--capability','invented']),error=>error.code==='INVALID_ARGUMENT');
 assert.throws(()=>parseCliArgs(['workflows','--workspace',f.workspace,'--python',f.python,'--workflow','invented']),error=>error.code==='INVALID_ARGUMENT');
});

test('SAED CLI freezes exact scientific input, queries original repeats and rejects changed parameters',async t=>{
 const f=fixture(t),calls=[];
 const provider={async call(name,args){calls.push({name,args:structuredClone(args)});if(name==='image_saed')assert.ok(existsSync(path.join(f.workspace,'cli-requests','saed-original.json')));return reply({state:'completed',request_id:args.request_id,object_id:'2'.repeat(32),kind:'saed'});},close(){}};
 const cli=new CliExecution(f.workspace,provider);
 const input={object_id:image,source_text:'Public analytic pattern; independent scale and centre',center:{mode:'stored'},spots:[{id:'A',xy:[10,0],sigma_px:null},{id:'B',xy:[0,10]},{id:'C',xy:[10,10]}],indexing:{enabled:true,models:['P'],max_index:1},request_id:'saed-original'};
 await cli.call('image_saed',input);
 const frozen=JSON.parse(readFileSync(path.join(f.workspace,'cli-requests','saed-original.json'),'utf8'));
 assert.deepEqual(frozen.arguments,input);
 await cli.call('image_saed',input);assert.deepEqual(calls.map(c=>c.name),['image_saed','image_result']);
 assert.deepEqual(calls[1].args,{request_id:'saed-original'});
 await assert.rejects(cli.call('image_saed',{...input,center:{mode:'auto'}}),/different arguments/);
 assert.equal(calls.length,2);
});

test('invalid SAED detection and candidate bounds fail before a provider or intent write',async t=>{
 const f=fixture(t),cli=new CliExecution(f.workspace,{async call(){assert.fail('invalid scientific settings must not reach the worker');},close(){}});
 const base={object_id:image,source_text:'Explicit public synthetic input',request_id:'invalid-saed'};
 for(const patch of [
  {detection:{min_distance:1.5}}, {detection:{max_spots:33}},
  {indexing:{enabled:true,models:['UNKNOWN']}}, {indexing:{c_over_a:.49}},
  {indexing:{c_over_a_candidates:[4.1]}}, {center:{mode:'guess'}}, {spots:'unbounded'},
 ])await assert.rejects(cli.call('image_saed',{...base,...patch}),error=>error.code==='INVALID_ARGUMENT');
 assert.equal(existsSync(f.workspace),false);
 for(const value of [null,{}, {content:'bad'}, {content:[{type:'text',text:'[]'}]}])assert.throws(()=>decodeToolResult(value),error=>error.code==='OUTCOME_UNKNOWN');
});

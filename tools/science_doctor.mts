#!/usr/bin/env node
// Standalone read-only inspector. All discovery logic belongs to the same
// registry module that is exposed over MCP and the workbench CLI.
import {createScienceRuntime} from '../lib/science/create_science_runtime.mjs';
import {SCIENCE_CAPABILITY_IDS,SCIENCE_WORKFLOW_IDS} from '../lib/science_capabilities.mjs';

const args=process.argv.slice(2),workflow=args[0]==='workflows';
const options=workflow?args.slice(1):args;
const named=options.filter(v=>v!=='--no-probe'),selection=named[0]??'all';
const valid:readonly string[]=workflow?SCIENCE_WORKFLOW_IDS:SCIENCE_CAPABILITY_IDS;
if(named.length>1||options.some(v=>v.startsWith('-')&&v!=='--no-probe')||selection!=='all'&&!valid.includes(selection)){
 console.error('Usage: npm run doctor -- [capability] [--no-probe]\n       node dist/tools/science_doctor.mjs workflows [workflow] [--no-probe]');
 process.exitCode=2;
}else{
 let runtime:ReturnType<typeof createScienceRuntime>|undefined;
 try{
  runtime=createScienceRuntime();
  const result=await runtime.registry.call(workflow?'science_workflows':'science_capabilities',{[workflow?'workflow':'capability']:selection,probe_dependencies:!options.includes('--no-probe')}) as {content:{type:string;text?:string}[]};
  const report=JSON.parse(result.content.find(c=>c.type==='text')?.text??'') as {capabilities:{id:string;status:string}[];workflows:{id:string;status:string}[]};
  console.log(JSON.stringify(report,null,2));
  if(selection!=='all'){
   const entries=workflow?report.workflows:report.capabilities;
   if(entries.some(c=>!['dependencies_checked','external_cli_dependencies_checked','registered_not_probed','external_cli_only'].includes(c.status)))process.exitCode=6;
  }
 }catch(error){console.error('Capability inspection failed: '+String(error));process.exitCode=6;}
 finally{runtime?.close();}
}

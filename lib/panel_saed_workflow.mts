// Panel metadata retains references to the existing image provider. It never
// owns a second diffraction engine or replays an unconfirmed scientific write.
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {imageAdmissionFailureFromError} from './runtime/image_admission_failure.mjs';
import {validate as validateArguments} from './runtime/schema.mjs';
import {saedTools} from './image_saed_contract.mjs';

type Row=Record<string,any>;
export interface SaedReference {object_id:string;manifest_sha256:string;}
export interface SaedRun {request_id:string;image_object_id:string;parameters:Row;created_utc:string;result:SaedReference;}
interface SaedPending {tool:'image_saed'|'image_export';request_id:string;parameters:Row;created_utc:string;image_object_id:string;result_object_id?:string;}
export interface SaedStudy {version:1;runs:SaedRun[];pending?:SaedPending;last_failure?:Row;last_export?:{request_id:string;result_object_id:string;output_dir:string;export:SaedReference};}
export interface SaedReply {data:Row;png?:unknown;}
export type SaedCall=(tool:string,args:Row)=>Promise<SaedReply>;
const objectId=/^[a-f0-9]{32}$/,hash=/^[a-f0-9]{64}$/,requestId=/^[A-Za-z0-9_-]{1,64}$/;
const fail=(message:string):never=>{throw Object.assign(new Error(message),{status:409});};
const row=(value:unknown):Row=>value&&typeof value==='object'&&!Array.isArray(value)?value as Row:fail('Invalid saved diffraction workflow');
const canonical=(value:unknown):string=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const fields=(value:Row,allowed:string[])=>{if(Object.keys(value).some(key=>!allowed.includes(key)))fail('Unexpected saved diffraction workflow fields');};
const reference=(value:unknown)=>{const r=row(value);fields(r,['object_id','manifest_sha256']);if(!objectId.test(r.object_id)||!hash.test(r.manifest_sha256))fail('Invalid saved diffraction result reference');};
const parameters=(value:unknown,image:string,tool='image_saed')=>{const p=row(value);if(p.object_id!==image||JSON.stringify(p).length>60000)fail('Diffraction parameters differ from their frozen source');if(tool==='image_saed'){fields(p,['object_id','source_text','center','spots','detection','indexing','previous_result_id']);if(typeof p.source_text!=='string'||!p.source_text.trim()||p.source_text.length>2000)fail('Describe the diffraction source and assumptions before analysis');}else{fields(p,['object_id','output_dir']);if(typeof p.output_dir!=='string'||!path.isAbsolute(p.output_dir))fail('An explicit export directory is required');}return p;};

export function readSaedStudy(value:unknown):SaedStudy|null {
 if(value==null)return null;const s=row(value);fields(s,['version','runs','pending','last_failure','last_export']);
 if(s.version!==1||!Array.isArray(s.runs)||s.runs.length>32)fail('Invalid bounded diffraction history');
 const seen=new Set<string>();
 for(const raw of s.runs){const r=row(raw);fields(r,['request_id','image_object_id','parameters','created_utc','result']);if(!requestId.test(r.request_id)||seen.has(r.request_id)||!objectId.test(r.image_object_id)||typeof r.created_utc!=='string')fail('Invalid diffraction run identity');seen.add(r.request_id);parameters(r.parameters,r.image_object_id);reference(r.result);}
 if(s.pending){const p=row(s.pending);fields(p,['tool','request_id','parameters','created_utc','image_object_id','result_object_id']);if(!['image_saed','image_export'].includes(p.tool)||!requestId.test(p.request_id)||!objectId.test(p.image_object_id)||typeof p.created_utc!=='string'||p.result_object_id!==undefined&&!objectId.test(p.result_object_id))fail('Invalid original diffraction request');parameters(p.parameters,p.tool==='image_export'?p.result_object_id:p.image_object_id,p.tool);}
 if(s.last_export){const e=row(s.last_export);fields(e,['request_id','result_object_id','output_dir','export']);if(!requestId.test(e.request_id)||!objectId.test(e.result_object_id)||typeof e.output_dir!=='string'||!path.isAbsolute(e.output_dir))fail('Invalid diffraction export receipt');reference(e.export);}
 if(s.last_failure){const f=row(s.last_failure);if(!requestId.test(f.request_id)||!['image_saed','image_export'].includes(f.tool)||!['failed','not_submitted'].includes(f.state)||f.automatic_retry!==false)fail('Invalid diffraction failure receipt');}
 return structuredClone(s) as SaedStudy;
}

function manifest(workspace:string,id:string){
 if(!objectId.test(id))fail('Exact diffraction object identity is required');const root=realpathSync(workspace),expected=path.join(root,'objects',id,'object.json'),file=realpathSync(expected),stat=lstatSync(expected);
 if(file!==expected||stat.isSymbolicLink()||!stat.isFile()||stat.size>2*1024*1024)fail('Diffraction manifest is not an ordinary bounded provider object');
 const bytes=readFileSync(file),value=row(JSON.parse(bytes.toString('utf8')));if(value.object_id!==id)fail('Diffraction manifest identity differs');return {value,reference:{object_id:id,manifest_sha256:createHash('sha256').update(bytes).digest('hex')}};
}
// Hash the exact canonical JSON bytes written by Python. Parsing then using
// JSON.stringify changes legal numeric spellings such as 1e-06 to 0.000001.
// This scanner only extracts a top-level member; JSON.parse remains the parser.
function memberSource(text:string,key:string):string|null {
 let depth=0;
 const stringEnd=(start:number)=>{for(let i=start+1;i<text.length;i++){if(text[i]==='\\')i++;else if(text[i]==='"')return i+1;}return -1;};
 for(let i=0;i<text.length;i++){
  if(text[i]==='"'){const end=stringEnd(i);if(end<0)return null;const name=depth===1?JSON.parse(text.slice(i,end)):null;let colon=end;while(/\s/.test(text[colon]??'')&&colon<text.length)colon++;
   if(name===key&&text[colon]===':'){let start=colon+1;while(/\s/.test(text[start]??'')&&start<text.length)start++;if(text[start]!=='{')return null;let nested=0;for(let j=start;j<text.length;j++){if(text[j]==='"'){const stop=stringEnd(j);if(stop<0)return null;j=stop-1;}else if(text[j]==='{')nested++;else if(text[j]==='}'&&--nested===0)return text.slice(start,j+1);}return null;}i=end-1;
  }else if(text[i]==='{'||text[i]==='[')depth++;else if(text[i]==='}'||text[i]===']')depth--;
 }return null;
}
function originalJournal(workspace:string,p:SaedPending|{tool:string;request_id:string;parameters:Row}){
 const root=realpathSync(workspace),expected=path.join(root,'requests',p.request_id+'.json'),stat=lstatSync(expected);
 if(realpathSync(expected)!==expected||stat.isSymbolicLink()||!stat.isFile()||stat.size>2*1024*1024)fail('Original diffraction journal is not an ordinary bounded record');
 const source=readFileSync(expected,'utf8'),journal=row(JSON.parse(source)),parameterBytes=memberSource(source,'parameters');
 const expectedParameters={...p.parameters,action:p.tool.slice('image_'.length),workspace:root,request_id:p.request_id};
 if(journal.request_id!==p.request_id||!parameterBytes||canonical(journal.parameters)!==canonical(expectedParameters)||journal.parameters_sha256!==createHash('sha256').update(parameterBytes).digest('hex')||journal.response?.request_id!==p.request_id)fail('Saved diffraction parameters differ from the original provider request');
 return journal;
}
function completedOriginal(workspace:string,p:{tool:string;request_id:string;parameters:Row},ref:SaedReference){const journal=originalJournal(workspace,p);if(journal.state!=='completed'||journal.response?.state!=='completed'||journal.response?.object_id!==ref.object_id||journal.object_manifest_sha256!==ref.manifest_sha256)fail('Original diffraction result is not durably confirmed');}
export function saedReferenceHashes(workspace:string,value:unknown):Record<string,string>{
 const s=readSaedStudy(value),refs:Record<string,string>={};if(!s)return refs;
 for(const ref of [...s.runs.map(r=>r.result),...(s.last_export?[s.last_export.export]:[])]){const m=manifest(workspace,ref.object_id);if(m.reference.manifest_sha256!==ref.manifest_sha256)fail('Saved diffraction result manifest changed');refs[ref.object_id]=ref.manifest_sha256;}return refs;
}

export class PanelSaedWorkflow {
 study:SaedStudy|null;
 constructor(readonly workspace:string,private call:SaedCall,value:unknown,private changed:()=>void){this.workspace=realpathSync.native(workspace);this.study=readSaedStudy(value);}
 snapshot(){return this.study?structuredClone(this.study):null;}
 restore(value:unknown){this.study=readSaedStudy(value);}
 private ensure(){return this.study??(this.study={version:1,runs:[]});}
 private async info(ref:SaedReference){const reply=await this.call('image_info',{object_id:ref.object_id}),value=reply.data,m=manifest(this.workspace,ref.object_id);if(value.object_id!==ref.object_id||m.reference.manifest_sha256!==ref.manifest_sha256||value.state!=='completed')fail('Saved diffraction result could not be verified');return reply;}
 private async readRun(r:SaedRun){const reply=await this.info(r.result),value=reply.data;if(value.kind!=='saed'||value.request_id!==r.request_id||value.parent_object_id!==r.image_object_id)fail('Saved diffraction result belongs to another input');completedOriginal(this.workspace,{tool:'image_saed',request_id:r.request_id,parameters:r.parameters},r.result);return reply;}
 async validate(value:unknown=this.study){const s=readSaedStudy(value);if(!s)return;saedReferenceHashes(this.workspace,s);for(const r of s.runs)await this.readRun(r);if(s.last_export){const e=s.last_export,value=(await this.info(e.export)).data;if(value.kind!=='export'||value.parent_object_id!==e.result_object_id||value.output_dir!==e.output_dir||value.request_id!==e.request_id)fail('Saved diffraction export belongs to another result');completedOriginal(this.workspace,{tool:'image_export',request_id:e.request_id,parameters:{object_id:e.result_object_id,output_dir:e.output_dir}},e.export);}}
 private complete(p:SaedPending,value:Row){
  const s=this.study;if(!s?.pending||s.pending.request_id!==p.request_id)return;
  if(value.state!=='completed'||value.request_id!==p.request_id||!objectId.test(value.object_id))fail('Original diffraction result is not confirmed');
  const m=manifest(this.workspace,value.object_id);if(m.value.request_id!==p.request_id)fail('Diffraction manifest differs from the original request');completedOriginal(this.workspace,p,m.reference);
  const next=structuredClone(s);delete next.pending;delete next.last_failure;
  if(p.tool==='image_saed'){
   if(value.kind!=='saed'||value.parent_object_id!==p.image_object_id||m.value.kind!=='saed'||m.value.parent_object_id!==p.image_object_id)fail('Diffraction result belongs to another source');
   const old=next.runs.find(r=>r.request_id===p.request_id);if(old&&old.result.manifest_sha256!==m.reference.manifest_sha256)fail('Conflicting original diffraction result');
   if(!old){if(next.runs.length>=32)fail('Saved diffraction history is full');next.runs.push({request_id:p.request_id,image_object_id:p.image_object_id,parameters:structuredClone(p.parameters),created_utc:p.created_utc,result:m.reference});}
  }else{if(value.kind!=='export'||value.parent_object_id!==p.result_object_id||value.output_dir!==p.parameters.output_dir||m.value.kind!=='export'||m.value.parent_object_id!==p.result_object_id||m.value.output_dir!==p.parameters.output_dir)fail('Diffraction export belongs to another result or destination');next.last_export={request_id:p.request_id,result_object_id:p.result_object_id!,output_dir:String(p.parameters.output_dir),export:m.reference};}
  this.study=readSaedStudy(next);this.changed();
 }
 private knownFailure(error?:unknown){
  const s=this.study,p=s?.pending;if(!p)return false;
  const admission=error?imageAdmissionFailureFromError(error,p.tool,p.request_id):null;
  if(admission){s!.last_failure={tool:p.tool,request_id:p.request_id,state:'not_submitted',error:admission,automatic_retry:false};delete s!.pending;this.changed();return true;}
  try{const journal=originalJournal(this.workspace,p);if(journal.state!=='failed'||journal.response?.state!=='failed')return false;
   s!.last_failure={tool:p.tool,request_id:p.request_id,state:'failed',error:journal.response.error,automatic_retry:false};delete s!.pending;this.changed();return true;
  }catch{return false;}
 }
 private async write(p:SaedPending){const s=this.ensure();if(s.pending)fail('Query the original diffraction request before another operation');s.pending=p;this.changed();try{const value=(await this.call(p.tool,{...p.parameters,request_id:p.request_id})).data;this.complete(p,value);return value;}catch(error){this.knownFailure(error);throw error;}}
 async run(input:unknown,image:string){const s=this.study;if(s?.pending)fail('Query the original diffraction request before another operation');if((s?.runs.length??0)>=32)fail('Saved diffraction history is full; use another analysis workspace');if(!objectId.test(image))fail('Select the exact diffraction image');const supplied=row(input);fields(supplied,['source_text','center','spots','detection','indexing','previous_result_id']);const p=parameters({...supplied,object_id:image},image),request_id='saed-'+randomBytes(16).toString('hex');validateArguments({...p,request_id},saedTools[0]!.inputSchema);if(typeof p.spots==='string'&&p.spots!=='auto')fail('Choose automatic spots or an explicit source-array point table');if(p.center?.mode==='auto'&&Array.isArray(p.spots))fail('Manual spots need a stored or explicitly supplied centre; an automatic candidate is not silently adopted');return this.write({tool:'image_saed',request_id,parameters:structuredClone(p),image_object_id:image,created_utc:new Date().toISOString()});}
 async query(){const p=this.study?.pending;if(!p)return null;if(this.knownFailure())return null;try{const value=(await this.call('image_result',{request_id:p.request_id})).data;if(value.state==='completed')this.complete(p,value);else this.knownFailure();return value;}catch(error){if(this.knownFailure(error))return null;throw error;}}
 async exportResult(index:number,output_dir:string){const s=this.ensure(),run=s.runs[index];if(!Number.isSafeInteger(index)||!run)fail('Select a saved diffraction result');await this.readRun(run);const args=parameters({object_id:run.result.object_id,output_dir},run.result.object_id,'image_export');args.output_dir=path.join(realpathSync.native(path.dirname(output_dir)),path.basename(output_dir));return this.write({tool:'image_export',request_id:'saed-export-'+randomBytes(16).toString('hex'),parameters:args,image_object_id:run.image_object_id,result_object_id:run.result.object_id,created_utc:new Date().toISOString()});}
 async results(currentImage:string,selected?:number){const s=this.study,index=selected??(s?.runs.length??0)-1;if(!Number.isSafeInteger(index)||index< -1||index>=(s?.runs.length??0))fail('Choose a saved diffraction result');let result:Row|null=null,unavailable:string|null=null,overlay_png_base64:unknown=null;const run=index>=0?s!.runs[index]:null;if(run)try{const reply=await this.readRun(run);result=reply.data;overlay_png_base64=reply.png??null;}catch(error){unavailable=(error as Error).message;}
  return {study:this.snapshot(),selected_index:index,history:(s?.runs??[]).map((r,i)=>({index:i,created_utc:r.created_utc,image_object_id:r.image_object_id})),run,result,overlay_png_base64,unavailable,currentness:run?.image_object_id===currentImage?'current_saved_image':run?'historical_source':'no_result',read_only:true};
 }
}

import {createJointResearchDialog} from '../ui/image-panel/joint-research-ui.mjs';
import {ResearchContinuation} from '../ui/image-panel/research-continuation.mjs';
import {CifCandidatesUI} from '../ui/image-panel/cif-candidates.mjs';
import {SaedWorkflowUI} from '../ui/image-panel/saed-workflow.mjs';
import {installSidebarControls,installThemeControls} from '../ui/image-panel/sidebar-controls.mjs';
import {LiveFftPreview,LiveFftInputChanged} from '../ui/image-panel/live-fft.mjs';
// Execute the actual UI event handlers with a deterministic DOM/canvas/API shim.
// No browser timing, DM, private data, or worker/backend qualification is implied.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as coordinates from '../ui/image-panel/coordinates.mjs';
import * as userWorkflow from '../ui/image-panel/user-workflow.mjs';
import * as viewerState from '../ui/image-panel/viewer-state.mjs';
import * as displayTone from '../ui/image-panel/display-tone.mjs';
import * as viewerRender from '../ui/image-panel/viewer-render.mjs';
import * as annotationPresentation from '../ui/image-panel/annotation-presentation.mjs';
import * as figureExport from '../ui/image-panel/figure-export.mjs';
import * as observationContract from '../ui/image-panel/observation-contract.mjs';
import * as roiEditing from '../ui/image-panel/roi-editing.mjs';
import * as knownLength from '../ui/image-panel/known-length-calibration.mjs';
import {renderSequenceEvidence} from '../ui/image-panel/sequence-evidence.mjs';
import {renderDomainEvidence} from '../ui/image-panel/domain-evidence.mjs';
import {ResearchWorkspace} from '../ui/image-panel/research-workspace.mjs';
import {panelRoiHandoff} from '../ui/image-panel/roi-observations.mjs';
import {ResearchLeadsUI,matchStatisticsResult} from '../ui/image-panel/research-leads-ui.mjs';
import {WindowWorkspace,readWindowCollection,readWindowCamera,readWindowViewContext} from '../ui/image-panel/window-workspace.mjs';
import {WorkspaceControls} from '../ui/image-panel/workspace-controls.mjs';
import {RoiComparisonPanel} from '../ui/image-panel/roi-comparison.mjs';
import {settleWorkspaceWindows} from '../ui/image-panel/settle-workspace.mjs';
import {ExecutionHistoryPanel} from '../ui/image-panel/execution-history.mjs';
import {SourceProofPanel} from '../ui/image-panel/source-proofs.mjs';
import {SelectionFftRelations} from '../ui/image-panel/selection-fft-relations.mjs';
import {PublicResearchUI} from '../ui/image-panel/public-research.mjs';
import {readPanelActionPreflight} from '../ui/image-panel/panel-preflight.mjs';
import {referenceFromStatistics} from '../ui/image-panel/research-leads.mjs';
import {DataProbes as ProviderDataProbes} from '../ui/image-panel/data-probes.mjs';
import {MeasurementWorkspace as ProviderMeasurementWorkspace,requiresMeasurementJump,measurementReadContext} from '../ui/image-panel/measurement-workspace.mjs';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';

const source=readFileSync(process.env.PANEL_UI_UNDER_TEST??new URL('../ui/image-panel/app.mjs',import.meta.url),'utf8');
const copy=value=>JSON.parse(JSON.stringify(value));

test('single image context: cold unresolved outcomes stay visible instead of claiming ready',async()=>{
 for(const kind of ['submitted','unknown','save']){
  const initial=fixture();if(kind==='save')initial.workspace_analysis={schema_version:1,status:'save_unknown',dirty:true,working_revision:1,unresolved_save_id:'original-save',unresolved_request_id:null,recovery_available:false};
  else initial.last_operation={state:kind,request_id:'original-unresolved',action:'fft'};
  const h=await harness(initial);assert.equal(h.$('draft-status').hidden,false,kind);assert.match(h.$('draft-status').textContent,/待核对/,kind);assert.match(h.$('message').textContent,/待核对/,kind);assert.doesNotMatch(h.$('message').textContent,/图像已就绪/,kind);assert.equal(h.calls.length,0,kind);
 }
});

test('single image context: normal labels and hints leave coordinates and drafts intact',async()=>{
 const h=await harness(savedRectangleFixture());assert.equal(h.$('view-current').textContent,'空间图');assert.match(h.$('selection').textContent,/点击已有 ROI/);assert.equal(h.$('draft-status').hidden,true);const initial=h.inspect();
 selectSavedRoi(h);const selected=h.inspect();assert.match(h.$('current-roi').textContent,/当前 ROI/);assert.match(h.$('selection').textContent,/控制点/);assert.match(h.$('selection').title,/源像素坐标/);assert.equal(h.$('measure').hidden,false);assert.equal(h.$('fft').hidden,false);assert.deepEqual(selected.state.object,initial.state.object);assert.equal(h.calls.length,0);
});
test('research navigation: ordinary files keep Codex entry hidden and local questions available without dispatch',async()=>{
 const h=await harness();const before=h.inspect(),writes=h.calls.length;
 assert.equal(h.$('public-research-entry').hidden,true);await h.click('public-research-entry');assert.equal(h.bodyClasses.has('research-open'),false);
 await h.click('toggle-research');assert.equal(h.bodyClasses.has('research-open'),true);assert.equal(h.$('research-panel').hidden,false);assert.equal(h.calls.length,writes);assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);
});
test('light exploration: saved statistics need no question or explanation and closing returns to the direct entry',async()=>{
 const {s,entries}=leadUiFixture();delete s.research_question;const h=await harness(s,{statisticsHistory:entries});await h.finishWindows();const before=h.inspect(),writes=h.actionTrace.length;
 h.$('open-statistics-history').focus();await h.click('open-statistics-history');
 assert.equal(h.$('statistics-history-dialog').open,true);assert.equal(h.$('statistics-history-rows').children.length,2);assert.match(elementText(h.$('statistics-history-rows')),/均值 5/);
 assert.equal(h.calls.length,0);assert.equal(h.actionTrace.length,writes);assert.equal(h.server().research_question,undefined);assert.equal(h.server().research_leads,undefined);assert.deepEqual(h.inspect().draft,before.draft);
 await h.click('close-statistics-history');assert.equal(h.active().id,'open-statistics-history');
 await h.click('toggle-research');assert.equal(h.$('research-panel').hidden,false);h.$('research-question').value='A deliberately chosen local question';h.$('research-question').oninput();
 h.$('open-statistics-history').focus();await h.click('open-statistics-history');assert.equal(h.$('statistics-history-dialog').open,true);await h.click('close-statistics-history');
 assert.equal(h.$('research-question').value,'A deliberately chosen local question');assert.equal(h.server().research_question,undefined);assert.equal(h.server().research_leads,undefined);assert.equal(h.calls.length,0);
 await h.click('cancel-research-question');await h.click('open-statistics-history');const cell=h.$('statistics-history-rows').children[0].children.at(-1),explain=cell.children.find(n=>n.textContent==='进一步整理解释（可选）'),input=cell.children.find(n=>n.textContent==='查看统计时的原图输入');
 assert.ok(cell.children.indexOf(input)<cell.children.indexOf(explain));await explain.onclick();assert.equal(h.$('statistics-history-dialog').open,true);assert.notEqual(h.$('research-lead-dialog').open,true);assert.equal(h.server().research_question,undefined);assert.ok(!h.actionTrace.some(a=>['set-research-question','create-research-lead'].includes(a)),'an absent question is not silently created to enter interpretation');assert.equal(h.calls.length,0);
});
test('native open entry requires its dedicated capability and forwards no source paths or scientific calls',async()=>{
 const browser=await harness();assert.equal(browser.$('desktop-open-image').hidden,true);await browser.click('desktop-open-image');assert.equal(browser.calls.length,0);
 const received=[],desktop=await harness(fixture(),{desktopOpen:(...args)=>received.push(args)}),before=desktop.inspect();assert.equal(desktop.$('desktop-open-image').hidden,false);await desktop.click('desktop-open-image');assert.deepEqual(received,[[]]);assert.equal(desktop.calls.length,0);assert.deepEqual(desktop.inspect().draft,before.draft);assert.deepEqual(desktop.inspect().state.object,before.state.object);
});
test('current spatial view statistics use the displayed source support and existing request without selecting a ROI or changing question/window',async()=>{
 const s=questionWorkspaceFixture();s.research_question={version:1,text:'My selected local question',context_object_id:viewId,frame_object_id:sourceId,recorded_utc:'2026-11-06T20:00:00.000Z'};
 const h=await harness(s);await h.finishWindows();const before=h.inspect(),range=s.object.panels[0].source_rect_xyxy;assert.equal(h.$('view-statistics').hidden,false);assert.equal(h.$('view-statistics').textContent,'全图统计');assert.match(h.$('view-statistics').title,new RegExp(range.join(',')));
 h.$('probe-component').value='raw';h.actionResult(server=>({...server,last_operation:{kind:'statistics',object_id:'7'.repeat(32),request_id:'current-view-stats',parent_object_id:viewId,component:'raw',source_rect_xyxy:range,statistics:{sample_count:128*96,mean:1,stddev:0,minimum:1,maximum:1}}}));
 await h.click('view-statistics');assert.deepEqual(h.calls.map(v=>v.action),['statistics']);assert.equal(h.calls[0].expected_object_id,viewId);assert.deepEqual(h.calls[0].params.selection,{kind:'rectangle',source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:range,panel:s.object.panels[0]});assert.equal(h.calls[0].params.component,'raw');assert.equal(h.inspect().draft,null);assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.server().research_question,s.research_question);assert.equal(h.inspect().state.window_collection?.active_window_id,before.state.window_collection?.active_window_id);assert.equal(h.$('results-tab-statistics').attributes['aria-selected'],'true');
 const saved=await h.nativeAction('save');await h.finishWindows();assert.equal(saved.ok,true,saved.error);assert.equal(h.$('view-statistics').disabled,false);assert.deepEqual(h.calls.map(v=>v.action),['statistics']);
});
test('current view statistics abstain for unknown requests, unapplied questions, unresolved sources and a newer explicit ROI',async()=>{
 for(const kind of ['unknown','question','frame','fft','roi']){
  const s=questionWorkspaceFixture();if(kind==='unknown')s.last_operation={state:'unknown',request_id:'keep-original'};if(kind==='frame')s.frame_identity=null;if(kind==='fft')s.object.panels=[{domain:'frequency',source_object_id:sourceId,image_rect_xyxy:[0,0,128,96],fft_shape_yx:[96,128]}];
  const h=await harness(s);if(kind==='question'){h.$('research-question').value='Do not auto-apply';h.$('research-question').oninput();}if(kind==='roi'){h.draw('rectangle');await h.settle();}
  const writes=h.calls.length,before=h.inspect();await h.click('view-statistics');assert.equal(h.calls.length,writes,kind);assert.deepEqual(h.inspect().draft,before.draft,kind);assert.equal(h.server().research_question,undefined,kind);if(kind==='unknown')assert.equal(h.server().last_operation.request_id,'keep-original');
 }
});
test('research navigation: admitted public entry opens the existing question pane without tool or model dispatch',async()=>{
 const h=await harness(fixture(),{publicResearchEnabled:true}),before=h.inspect(),writes=h.calls.length;
 assert.equal(h.$('public-research-entry').hidden,false);h.$('agent-menu').open=true;await h.click('public-research-entry');assert.equal(h.$('agent-menu').open,false);assert.equal(h.bodyClasses.has('research-open'),true);assert.equal(h.$('research-panel').hidden,false);assert.equal(h.active().id,'public-research-question');assert.equal(h.$('public-research').scrolledIntoView,true);assert.equal(h.calls.length,writes);assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);
});
const sourceId='a'.repeat(32),viewId='b'.repeat(32);
const panel={domain:'spatial_pixels',source_object_id:sourceId,source_rect_xyxy:[20,12,148,108],image_rect_xyxy:[0,0,128,96]};
function fixture(){return {object:{object_id:viewId,kind:'view',panels:[copy(panel)],annotations:[],display:{gamma:1,display_range:[0,255]}},tools:[],png_base64:'synthetic',clean_png_base64:'synthetic-clean',render_base_id:viewId,selection:null,last_operation:null};}
function pixelBytes(w,h){return Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:(i*17+31)%256);}
async function harness(initial=fixture(),{windowStates=[],panelGeometry=false,startupStatusGeometry=false,initialMeasurementRead=null,relationRead=null,draftLeaseAcks=false,editorTimers=false,statisticsHistory=null,leadProjection=null,publicResearchEnabled=false,publicResearchPacket=null,desktopOpen=null,desktopReview=null,desktopStop=null}={}){
 const calls=[],draftCalls=[],actionLeases=[],getCalls=[],frames=new Map(),stats={pow:0,draws:0,uploads:0};let server=copy(initial),frameId=0,waitAction=null,nextActionResult=null,actionSequence=0,actionFailure=null,draftFailure=null,waitDecode=null,waitState=null,waitDraft=null,waitMeasurement=null,waitMeasurementRead=initialMeasurementRead,waitStatisticsHistory=null,measurementResponse=null,recoveryResponse=null;
 const windowMetadataCalls=[],actionTrace=[],savedWindowStates=new Map([[initial.object.object_id,copy(initial)],...windowStates.map(value=>[value.object.object_id,copy(value)])]),activationListeners=[];let waitActivation=null,waitWindowCamera=null,lostActivation=false,activationWork=null,decodeFailure=false,stateFailure=false,activationStarted=0,lostQuestionReply=false,lostLeadReply=false,loseLeadBeforeApply=false,lateLeadCommand=null,loseLeadSettlement=false,waitLeadSettlement=null,echoAppliedTransport=false;const leadTransportReceipts=new Map();
 const canvasContexts=[],probeCalls=[],probeTimers=new Map(),documentListeners=new Map(),windowListeners=new Map(),layoutObservers=[],relationTimers=new Map(),fieldTimers=new Map();let probeTimerId=0,relationTimerId=0,coalesceDrafts=false,activeElement=null,desktopAction=null,cameraIntentCount=0;
 class Context{
  constructor(canvas){this.canvas=canvas;this.lastPixels=null;canvasContexts.push(this);}
  drawImage(image){stats.draws++;this.lastPixels=image.context?.lastPixels??null;}
  getImageData(x,y,w,h){return {data:pixelBytes(w,h),width:w,height:h};}
  putImageData(value){stats.uploads++;this.lastPixels={data:new Uint8ClampedArray(value.data),width:value.width,height:value.height};}
  clearRect(){} fillText(){} strokeRect(){} setLineDash(){} beginPath(){} arc(){} stroke(){} moveTo(){} lineTo(){} closePath(){} save(){} restore(){} fill(){}
 }
 class Element{
  get ownerDocument(){return sandbox.document;}
  constructor(id){this.id=id;this.value='';this.style={};this.dataset={};this.attributes={};this.children=[];this.listeners={};this.classList={toggle(){}};this.textContent='';this.width=128;this.height=96;}
  addEventListener(name,fn){this.listeners[name]=fn;}
  replaceChildren(...children){for(const child of this.children)if(child.parentNode===this)child.parentNode=null;this.children=[];this.append(...children);this.value=children[0]?.value??'';}
  append(...children){for(const child of children){if(child.parentNode)child.parentNode.children=child.parentNode.children.filter(value=>value!==child);this.children.push(child);child.parentNode=this;}}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(value=>value!==this);this.parentNode=null;}
  setAttribute(name,value){this.attributes[name]=value;}
  querySelector(){return null;}
  getContext(){return this.context??=new Context(this);}
  getBoundingClientRect(){if(panelGeometry&&this.id==='viewport')return {left:0,top:0,width:1000-(bodyClasses.has('properties-open')?304:bodyClasses.has('research-open')?360:0),height:500-($('measurement-workspace').open?180:0)-(startupStatusGeometry&&!$('draft-status').hidden?10.5:0)};return {left:0,top:0,width:this.width,height:this.height};}
  setPointerCapture(){}
  showModal(){this.open=true;}
  close(){if(!this.open)return;this.open=false;this.listeners.close?.({target:this});}
  focus(){activeElement=this;}
  scrollIntoView(){this.scrolledIntoView=true;}
 }
 const bodyClasses=new Set(),body={attributes:{},setAttribute(key,value){this.attributes[key]=value;},style:{setProperty(key,value){this[key]=value;}},classList:{add:(...keys)=>keys.forEach(k=>bodyClasses.add(k)),remove:(...keys)=>keys.forEach(k=>bodyClasses.delete(k)),contains:key=>bodyClasses.has(key),toggle:(key,on)=>{const next=on??!bodyClasses.has(key);if(next)bodyClasses.add(key);else bodyClasses.delete(key);return next;}}};
 const elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id);};
 $('brightness').value='0';$('contrast').value='1';$('colormap').value='gray';$('tone-reverse').checked=false;$('zoom').value='1';$('mode').value='line';$('status').value='hypothesized';$('fft-window').value='hann';$('fft-mean').checked=true;
 const math=Object.create(Math);math.pow=(a,b)=>{stats.pow++;return Math.pow(a,b);};
 const sandbox={createJointResearchDialog,ResearchContinuation,CifCandidatesUI,SaedWorkflowUI,installSidebarControls,installThemeControls,...userWorkflow,...coordinates,...viewerState,...viewerRender,...displayTone,...annotationPresentation,...figureExport,...observationContract,...roiEditing,...knownLength,renderSequenceEvidence,renderDomainEvidence,ResearchWorkspace,ResearchLeadsUI,PublicResearchUI,WorkspaceControls,RoiComparisonPanel,settleWorkspaceWindows,ExecutionHistoryPanel,SourceProofPanel,SelectionFftRelations,LiveFftPreview,LiveFftInputChanged,readPanelActionPreflight,WindowWorkspace,readWindowCollection,readWindowCamera,readWindowViewContext,requiresMeasurementJump,measurementReadContext,referenceFromStatistics,console,Math:math,Uint8ClampedArray,performance,crypto:{randomUUID},
  workbenchDesktop:{...(desktopReview?{reviewImage:desktopReview}:{}),...(desktopStop?{stopImageReview:desktopStop}:{}),...(desktopOpen?{openImage:desktopOpen}:{}),onAction(handler){desktopAction=handler;}},
  addEventListener:(name,fn)=>windowListeners.set(name,fn),
  WindowWorkspace:class extends WindowWorkspace{noteCameraIntent(){cameraIntentCount++;super.noteCameraIntent();}},
  MeasurementWorkspace:class extends ProviderMeasurementWorkspace{constructor(options){super({...options,document:sandbox.document});}},
  DataProbes:class extends ProviderDataProbes{constructor(options){super({...options,document:sandbox.document,setTimer:(fn,delay)=>{const id=++probeTimerId;probeTimers.set(id,{fn,delay});return id;},clearTimer:id=>probeTimers.delete(id)});}},
  document:{body,get activeElement(){return activeElement;},getElementById:$,createElement:tag=>new Element(tag),createElementNS:(_namespace,tag)=>new Element(tag),querySelector:selector=>selector==='dialog[open]'?[...elements].find(([id,element])=>id.endsWith('-dialog')&&element.open)?.[1]??null:null,querySelectorAll:()=>[],addEventListener:(name,fn)=>documentListeners.set(name,fn)},
  sessionStorage:{getItem:()=> 'synthetic-token',setItem(){}},location:{hash:'',pathname:'/'},history:{replaceState(){}},
  Option:class{constructor(text,value){this.text=text;this.value=value;}},
  Image:class{constructor(){this.width=128;this.height=96;}async decode(){if(waitDecode)await waitDecode;if(decodeFailure){decodeFailure=false;throw new Error('Controlled image decode failure');}}},
  ImageData:class{constructor(data,width,height){this.data=data;this.width=width;this.height=height;}},
  ResizeObserver:class{constructor(callback){this.callback=callback;this.observed=[];layoutObservers.push(this);}observe(element){this.observed.push(element.id);}},
  requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id),
  fetch:async(url,options)=>{
   if(!options.body){getCalls.push(url);
    if(url==='/api/public-research')return {ok:true,json:async()=>publicResearchPacket?copy(publicResearchPacket):publicResearchEnabled?{enabled:true,notice:'公开合成测试；无真实模型',source:{frame_id:sourceId,shape_yx:[64,64],dtype:'uint16'},status:'idle',active:false,host:{},operations:[],tool_calls:[]}:{enabled:false}};
    if(url.startsWith('/api/statistics-history?')&&statisticsHistory)return {ok:true,json:async()=>{if(waitStatisticsHistory)await waitStatisticsHistory;return {schema_version:1,read_only:true,scope:'same_frame_source_pixels',object_id:server.object.object_id,frame_object_id:sourceId,entries:copy(statisticsHistory),total:statisticsHistory.length,truncated:false};}};
    if(url.startsWith('/api/research-leads?'))return {ok:true,json:async()=>leadProjection?leadProjection(copy(server)):({schema_version:1,read_only:true,object_id:server.object.object_id,question:server.research_question??null,leads:(server.research_leads?.entries??[]).map(record=>({record:copy(record),evidence:record.evidence.map(e=>({...copy(e),validation:'verified_saved_reference',observation:copy(statisticsHistory.find(r=>r.object_id===e.reference.result_id))}))}))})};
if(relationRead&&(url.startsWith('/api/roi-handoff?')||url==='/api/execution-history')){const result=await relationRead(url,copy(server));return {ok:true,json:async()=>result};}if(url==='/api/state'&&stateFailure){stateFailure=false;throw new Error('Controlled current-state read failure');}if(url==='/api/state'&&waitState){const snapshot=copy(server);await waitState;return {ok:true,json:async()=>snapshot};}if(url.startsWith('/api/window-asset?')&&windowStates.length){const query=new URL(url,'http://panel.test').searchParams,entry=server.window_collection.windows.find(value=>value.window_id===query.get('window_id')),saved=entry&&savedWindowStates.get(entry.object_id);return {ok:Boolean(saved),json:async()=>saved?{schema_version:1,window_id:entry.window_id,object_id:entry.object_id,collection_revision:Number(query.get('revision')),object:copy(saved.object),panel_mapping_fingerprint:saved.panel_mapping_fingerprint,png_base64:saved.png_base64}:{error:'Window closed or saved asset missing'}};}if(url.startsWith('/api/measurements?')){const snapshot={current:{...copy(server.object),object_id:server.object.object_id},entries:copy(server.measurement_entries??[]),truncated:false};if(waitMeasurementRead)await waitMeasurementRead;return {ok:true,json:async()=>snapshot};}if(url==='/api/revision')return {ok:true,json:async()=>({joint_research:server.joint_research,state_revision:server.state_revision,object_id:server.object.object_id,pending_result:server.pending_result})};}
   if(options.body){const body=JSON.parse(options.body);actionTrace.push(body.action);
    if(url==='/api/workspace'&&body.action==='resolve-research-lead-update'){
     const original=body.original_update;assert.equal(original.expected_lead_session_id,server.research_lead_session_id);assert.equal(original.expected_panel_id,server.panel_id);assert.ok(server.state_revision>=original.expected_state_revision);
     const record=server.research_leads?.entries.find(e=>e.lead_id===(original.lead_id??original.lead_draft.lead_id));let matched=false;
     if(original.action==='create-research-lead'&&record){const {created_utc,withdrawn_utc,withdrawal_note,...draft}=record;matched=JSON.stringify(draft)===JSON.stringify(original.lead_draft);}else if(original.action==='withdraw-research-lead')matched=Boolean(record?.withdrawn_utc&&record.withdrawal_note===original.withdrawal_note);
     if(server.state_revision===original.expected_state_revision)server.state_revision++;
     if(loseLeadSettlement){loseLeadSettlement=false;throw Error('Controlled lost settlement reply after CAS fence');}
     if(waitLeadSettlement)await waitLeadSettlement;
     return {ok:true,json:async()=>({...copy(server),research_lead_update:{schema_version:1,terminal:true,action:original.action,lead_id:original.lead_id??original.lead_draft.lead_id,state:matched?'applied':'not_present_fenced',fenced_state_revision:server.state_revision,original_update:copy(original)}})};
    }
    if(url==='/api/workspace'&&['create-research-lead','withdraw-research-lead'].includes(body.action)){
     if(loseLeadBeforeApply){loseLeadBeforeApply=false;lateLeadCommand=copy(body);throw Error('Controlled disconnect before lead application');}
     const key=JSON.stringify(body),prior=leadTransportReceipts.get(key);if(prior)return {ok:true,json:async()=>({...copy(server),research_lead_update:{...prior,duplicate_transport_receipt:true}})};
     if(body.expected_panel_id!==server.panel_id||body.expected_lead_session_id!==server.research_lead_session_id||body.expected_state_revision!==server.state_revision)return {ok:true,json:async()=>({...copy(server),research_lead_update:{action:body.action,lead_id:body.lead_id??body.lead_draft.lead_id,attempt_id:body.lead_attempt_id,state:'not_applied',reason:'Old helper or CAS fenced'}})};
     assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);
     if(body.action==='create-research-lead')server.research_leads={version:1,entries:[...(server.research_leads?.entries??[]),{...copy(body.lead_draft),created_utc:'2026-11-06T21:00:00.000Z'}]};
     else server.research_leads.entries=server.research_leads.entries.map(e=>e.lead_id===body.lead_id?{...e,withdrawn_utc:'2026-11-06T21:01:00.000Z',withdrawal_note:body.withdrawal_note}:e);
     server.workspace_analysis={...server.workspace_analysis,working_revision:server.workspace_analysis.working_revision+1,status:'dirty',dirty:true};server.state_revision++;
     leadTransportReceipts.set(key,{action:body.action,lead_id:body.lead_id??body.lead_draft.lead_id,attempt_id:body.lead_attempt_id,state:'applied'});
     if(lostLeadReply){lostLeadReply=false;throw Error('Controlled lost lead reply');}
     if(echoAppliedTransport){echoAppliedTransport=false;return sandbox.fetch(url,options);}
     return {ok:true,json:async()=>({...copy(server),research_lead_update:{action:body.action,lead_id:body.lead_id??body.lead_draft.lead_id,attempt_id:body.lead_attempt_id,state:'applied'}})};
    }
    if(url==='/api/workspace'&&body.action==='set-research-question'){
     assert.equal(body.expected_object_id,server.object.object_id);assert.equal(body.expected_state_revision,server.state_revision);assert.equal(body.draft_revision,server.edit_state.draft_revision);assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);
     server.research_question={version:1,text:body.question_text,context_object_id:body.expected_object_id,frame_object_id:server.frame_identity.frame_object_id,recorded_utc:'2026-11-06T20:00:00.000Z'};server.state_revision++;server.workspace_analysis={...server.workspace_analysis,working_revision:server.workspace_analysis.working_revision+1,status:'dirty',dirty:true};if(lostQuestionReply){lostQuestionReply=false;throw new Error('Controlled lost question apply response');}return {ok:true,json:async()=>copy(server)};
    }
    if(url==='/api/workspace'&&body.action==='park-window'){
     assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);assert.equal(body.working_draft.object_id,server.object.object_id);assert.equal(body.working_draft.panel_mapping_fingerprint,server.panel_mapping_fingerprint);
     const active=server.window_collection.active_window_id;server.workspace_analysis.window_drafts??={};server.workspace_analysis.window_drafts[active]=copy(body.working_draft);server.workspace_analysis.active_window_draft=copy(body.working_draft);if(body.working_draft.content_dirty){server.workspace_analysis.status='dirty';server.workspace_analysis.working_revision++;}
     server.edit_state={...server.edit_state,dirty:false,gesture_active:false,annotation_edit:null,draft_revision:server.edit_state.draft_revision+1};server.state_revision++;return {ok:true,json:async()=>copy(server)};
    }
    if(url==='/api/workspace'&&body.action==='save'){
     assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);server.workspace_analysis={...server.workspace_analysis,status:'clean',save_id:body.save_id,saved_revision:(server.workspace_analysis.saved_revision??0)+1,dirty:false};return {ok:true,json:async()=>copy(server)};
    }
    if(url==='/api/workspace'&&body.action==='discard'){
     assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);const restored=copy(initial);restored.workspace_analysis={...restored.workspace_analysis,working_revision:server.workspace_analysis.working_revision+1,status:'clean',recovery_available:false};restored.edit_state={draft_revision:(server.edit_state?.draft_revision??0)+1,dirty:false,gesture_active:false};restored.state_revision=(server.state_revision??0)+1;if(restored.window_collection)restored.window_collection.revision=Math.max(restored.window_collection.revision,server.window_collection?.revision??0)+1;server=restored;return {ok:true,json:async()=>copy(server)};
    }
    if(url==='/api/workspace'&&body.action==='adopt-source-proof'){
     assert.equal(body.expected_working_revision,server.workspace_analysis.working_revision);const record=server.source_proofs.records.find(value=>value.proof_object_id===body.proof_object_id&&value.manifest_sha256===body.manifest_sha256);assert.ok(record);for(const value of server.source_proofs.records)if(value.proof_object_id===body.replace_proof_id)value.adopted=false;record.adopted=true;server.source_proofs.references=[...server.source_proofs.references.filter(ref=>ref.object_id!==body.replace_proof_id&&ref.object_id!==body.proof_object_id),{kind:'source_proof_reference_v1',object_id:body.proof_object_id,manifest_sha256:body.manifest_sha256}];server.workspace_analysis={...server.workspace_analysis,working_revision:server.workspace_analysis.working_revision+1,status:'dirty',dirty:true};server.state_revision++;if(!body.replace_proof_id)server.edit_state.draft_revision++;return {ok:true,json:async()=>copy(server)};
    }
    if(url==='/api/probe'){probeCalls.push(body);return {ok:true,json:async()=>({object_id:body.expected_object_id,kind:'probe',component:body.component,coordinate_space:body.coordinate_space,samples:[{point:body.coordinates,array_index_xy:body.coordinates,value:17}]})};}
    if(body.action==='draft'){draftCalls.push(body);if(waitDraft)await waitDraft;if(draftFailure){const error=draftFailure;draftFailure=null;return {ok:false,json:async()=>({error})};}if(windowStates.length&&(body.expected_object_id!==server.object.object_id||body.params.draft_revision<(server.edit_state?.draft_revision??0)))return {ok:false,json:async()=>({error:'Stale draft lease'})};if(Object.hasOwn(body.params,'selection'))server.selection=copy(body.params.selection);if(coalesceDrafts)server.draft_persistence={pending:body.params.confirm_persistence!==true&&server.edit_state?.dirty===body.params.dirty&&server.edit_state?.gesture_active===body.params.gesture_active,error:null};server.edit_state={...copy(body.params),base_object_id:server.object.object_id};return {ok:true,json:async()=>body.lightweight?{object_id:server.object.object_id,edit_state:copy(server.edit_state),...(relationRead||draftLeaseAcks?{state_revision:server.state_revision??0}:{})}:copy(server)};}
    if(windowStates.length&&['window-context','window-camera'].includes(body.action)){
     windowMetadataCalls.push(copy(body));if(body.action==='window-camera'&&waitWindowCamera)await waitWindowCamera;if(body.expected_object_id!==server.object.object_id||body.params.collection_revision!==server.window_collection.revision)return {ok:false,json:async()=>({error:'Changed window revision'})};const collection=server.window_collection,entry=collection.windows.find(value=>value.window_id===(body.params.window_id??collection.active_window_id)),saved=savedWindowStates.get(entry?.object_id);
     if(!entry||!saved||body.action==='window-context'&&(server.edit_state?.dirty||server.pending_result||body.draft_revision!==server.edit_state?.draft_revision))return {ok:false,json:async()=>({error:'Window context preflight refused'})};
     const previous=entry.view_context;entry.view_context={version:1,object_id:entry.object_id,panel_mapping_fingerprint:saved.panel_mapping_fingerprint,camera:copy(body.params.camera),...(body.params.ui_panels?{ui_panels:copy(body.params.ui_panels)}:previous?.ui_panels?{ui_panels:copy(previous.ui_panels)}:{}),selection_candidate:body.action==='window-context'?copy(server.selection??null):copy(previous?.selection_candidate??null),selected_annotation_id:body.action==='window-context'?body.params.selected_annotation_id:previous?.selected_annotation_id??null};collection.revision++;server.state_revision++;const reply=copy(server);return {ok:true,json:async()=>reply};
    }
    if(windowStates.length&&body.action==='activate-window'){
     calls.push(copy(body));activationStarted++;for(const resolve of activationListeners.splice(0))resolve();const source=server.object.object_id,revision=server.edit_state?.draft_revision??0,collectionRevision=server.window_collection.revision;
     const execute=async()=>{if(waitActivation)await waitActivation;const entry=server.window_collection.windows.find(value=>value.window_id===body.params.window_id);if(!entry||source!==server.object.object_id||revision!==server.edit_state?.draft_revision||collectionRevision!==server.window_collection.revision||body.params.collection_revision!==collectionRevision||server.edit_state?.dirty||server.edit_state?.gesture_active||server.pending_result||server.last_operation?.state==='submitted')return {ok:false,json:async()=>({error:'Activation preflight or postcheck refused'})};const saved=savedWindowStates.get(entry.object_id);if(!saved)return {ok:false,json:async()=>({error:'Saved target missing'})};savedWindowStates.set(source,copy(server));const context=readWindowViewContext(entry.view_context,saved.object,saved.panel_mapping_fingerprint),selected=context?copy(context.selection_candidate):null;server={...server,object:copy(saved.object),png_base64:saved.png_base64,clean_png_base64:saved.clean_png_base64,panel_mapping_fingerprint:saved.panel_mapping_fingerprint,render_base_id:entry.object_id,selection:selected,state_revision:server.state_revision+1,edit_state:{draft_revision:revision+1,dirty:false,gesture_active:false,selection:selected,annotation_edit:null,base_object_id:entry.object_id},last_operation:{action:'activate-window',object_id:entry.object_id,state:'completed'}};server.window_collection.active_window_id=entry.window_id;if(server.workspace_analysis)server.workspace_analysis.active_window_draft=copy(server.workspace_analysis.window_drafts?.[entry.window_id]??null);server.window_collection.revision++;const reply=copy(server);return {ok:true,json:async()=>reply};};
     activationWork=execute();if(lostActivation){lostActivation=false;throw new Error('Controlled activation response lost');}return activationWork;
    }
    calls.push(body);actionLeases.push({action:body.action,sent:body.draft_revision,persisted:server.edit_state?.draft_revision});assert.equal(body.expected_object_id,server.object.object_id);if(waitAction)await waitAction;if(body.action==='measure'&&waitMeasurement)await waitMeasurement;
    if(actionFailure){const failure=actionFailure;actionFailure=null;if(failure instanceof Error){server.last_operation=body.action==='source-proof'?{action:'source-proof',tool:'image_source_proof',state:'submitted',request_id:body.params.request_id}:{state:'submitted',request_id:'controlled-lost-request'};throw failure;}if(typeof failure==='function')return {ok:false,json:async()=>failure(copy(body))};server.last_operation=body.action==='source-proof'?{action:'source-proof',tool:'image_source_proof',state:'submitted',request_id:body.params.request_id}:{state:'submitted',request_id:'controlled-lost-request'};return {ok:false,json:async()=>({error:failure})};}
    if(['edit','edit-layout'].includes(body.action)&&body.params.auto_commit){
     const previousObject=server.object.object_id;
     const result=nextActionResult?copy(typeof nextActionResult==='function'?nextActionResult(copy(server)):nextActionResult):copy(server);nextActionResult=null;
     for(const update of body.params.updates){const mark=result.object.annotations.find(m=>m.annotation_id===update.annotation_id);assert.ok(mark,'autosave must update an existing stable mark');for(const [field,value]of Object.entries(update)){if(field==='coordinates')mark.anchor.coordinates=copy(value);else if(!['annotation_id','presentation_replace'].includes(field))mark[field]=copy(value);}}
     if(result.object.object_id===server.object.object_id)result.object.object_id=(++actionSequence).toString(16).padStart(32,'0');
     result.state_revision=(server.state_revision??0)+1;result.edit_state=copy(server.edit_state);result.auto_edit_committed=true;server=result;
     if(windowStates.length){const collection=server.window_collection,entry=collection?.windows.find(value=>value.window_id===collection.active_window_id&&value.object_id===previousObject);if(entry){entry.object_id=server.object.object_id;if(entry.view_context)entry.view_context.object_id=server.object.object_id;collection.revision++;savedWindowStates.set(server.object.object_id,copy(server));}}
    }else if(nextActionResult){server=copy(typeof nextActionResult==='function'?nextActionResult(copy(server)):nextActionResult);nextActionResult=null;if(windowStates.length)savedWindowStates.set(server.object.object_id,copy(server));}
    if(body.action==='mark'){const {panel:selectionPanel,...anchor}=body.params.selection;server.object.annotations.push({annotation_id:body.params.annotation_id,kind:anchor.kind,anchor:copy(anchor),text:body.params.text,color:body.params.color,status:body.params.status,note:body.params.note,...(body.params.purpose?{purpose:body.params.purpose,observation_contract_version:1,selection_origin:body.params.selection_origin,selection_origin_basis:'caller_reported_not_authenticated'}:{})});server.object.object_id=(++actionSequence).toString(16).padStart(32,'0');server.state_revision=(server.state_revision??0)+1;server.selection=copy(body.params.selection);}
    if(body.action==='measure'||body.action==='select')server.selection=copy(body.params.selection);
    const measured=['measure','measure-angle'].includes(body.action)&&measurementResponse?(typeof measurementResponse==='function'?measurementResponse(body):copy(measurementResponse)):{};
    if(!['query-source-proof','read-source-proofs'].includes(body.action))server.last_operation=body.action==='source-proof'?{action:'source-proof',tool:'image_source_proof',state:'completed',request_id:body.params.request_id}:body.action==='recover'&&recoveryResponse?copy(recoveryResponse):{...(body.action==='measure'?{kind:'measure',coordinate_space:body.params.selection.coordinate_space,points:[body.params.selection.coordinates.slice(0,2),body.params.selection.coordinates.slice(2)]}:{}),...measured,action:body.action,...(body.action==='mark'?{annotation_ids:[body.params.annotation_id]}:{})};
   }
   return {ok:true,json:async()=>copy(server)};
  }
 };
 if(relationRead||editorTimers){sandbox.setTimeout=(fn,delay)=>{const id=++relationTimerId;if(delay===180)relationTimers.set(id,fn);else if(editorTimers&&delay===350)fieldTimers.set(id,fn);else if(delay<1000)Promise.resolve().then(fn);return id;};sandbox.clearTimeout=id=>{relationTimers.delete(id);fieldTimers.delete(id);};}
 const renderSource=readFileSync(new URL('../ui/image-panel/viewer-render.mjs',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
 const script=renderSource+'\n'+source.replace(/^import .*from '\.\/[^']+\.mjs';\r?\n/gm,'')
  .replace('refresh().then(','globalThis.ready=refresh().then(')
  .replace('void pollPublicResearch();','globalThis.publicResearchReady=publicResearchUI.poll();')
  +'\nglobalThis.publishDraftUI=publishDraft;globalThis.setQuestionDraftState=({dirty,phase})=>{researchWorkspace.questionDirty=dirty;researchWorkspace.questionPhase=phase;diagnostics();};globalThis.selectMeasurementUI=selectMeasurement;globalThis.pollUI=pollRevision;globalThis.activateWindowUI=activateWindow;globalThis.finishWindowMetadata=()=>windowWorkspace.awaitStableMetadata();globalThis.finishRoiSave=()=>typeof roiCreationSave===\'undefined\'?Promise.resolve():roiCreationSave??Promise.resolve();globalThis.finishSaves=async()=>{do{if(autoSaving)await autoSaving;await Promise.resolve();}while(autoSaving);};globalThis.inspectAnnotationLayout=()=>annotationLayout;globalThis.inspect=()=>({draft,drag,editCoordinates,state,pending,selectedId,undoCount:userHistory.undoItems.length,redoCount:userHistory.redoItems.length,dirty:dirty(),view,draftRevision:historyDraft.revision,queuedEdits:[...queuedEdits],autoFailed,busy,windowSwitch,roiCreationRecovery:typeof roiCreationRecovery===\'undefined\'?null:roiCreationRecovery,observationSavePhase});';
 vm.runInNewContext(script,sandbox,{filename:'ui/image-panel/app.mjs'});await sandbox.ready;await sandbox.publicResearchReady;
 const flush=()=>{for(const [id,callback] of [...frames]){frames.delete(id);callback();}};
 const event=(type,x=10,y=10,extra={})=>{$('canvas').listeners[type]?.({clientX:x,clientY:y,pointerId:1,button:0,...extra});};
 const click=async id=>{await $(id).onclick();flush();};
 const draw=(kind='line')=>{$('mode').value=kind;event('pointerdown',10,10);event('pointermove',40,35);event('pointerup',40,35);flush();};
 return {$,bodyClasses,calls,draftCalls,actionLeases,getCalls,windowMetadataCalls,actionTrace,probeCalls,stats,frames,flush,event,click,draw,flushProbes:async()=>{const timers=[...probeTimers];probeTimers.clear();for(const [_id,timer]of timers)timer.fn();for(let i=0;i<8;i++)await Promise.resolve();},poll:()=>sandbox.pollUI(),inspect:()=>copy(sandbox.inspect()),contexts:canvasContexts,
  settle:async()=>{for(let i=0;i<80;i++)await Promise.resolve();flush();},finish:async()=>{await sandbox.finishSaves();flush();},finishRoi:async()=>{await sandbox.finishRoiSave();flush();},
  flushRelations:async()=>{const pending=[...relationTimers.values()];relationTimers.clear();for(const callback of pending)callback();for(let i=0;i<100;i++)await Promise.resolve();flush();},
  flushEditorTimers:async()=>{const pending=[...fieldTimers.values()];fieldTimers.clear();for(const callback of pending)callback();for(let i=0;i<100;i++)await Promise.resolve();flush();},setTextCommand:fn=>{sandbox.document.execCommand=fn;},
  delayAction(promise){waitAction=promise;},delayWindowCamera(promise){waitWindowCamera=promise;},delayDecode(promise){waitDecode=promise;},delayState(promise){waitState=promise;},delayDraft(promise){waitDraft=promise;},selectMeasurement(entry){sandbox.selectMeasurementUI(entry);flush();},
  setQuestionDraftState:value=>sandbox.setQuestionDraftState(value),beforeUnload:()=>{let prevented=false;const event={preventDefault(){prevented=true;},returnValue:undefined};windowListeners.get('beforeunload')?.(event);return {prevented,returnValue:event.returnValue};},
  publishDraft:options=>sandbox.publishDraftUI(options),nativeAction:action=>desktopAction(action),documentEvent:(name,target)=>documentListeners.get(name)?.({target}),cameraIntents:()=>cameraIntentCount,
  failAction(message='Synthetic save failure; query original request'){actionFailure=message;},
  failActionReply(reply){actionFailure=reply;},
  failDraft(message='Controlled draft delivery failure'){draftFailure=message;},
  actionResult(value){nextActionResult=typeof value==='function'?value:copy(value);},
  measureResponse(value){measurementResponse=typeof value==='function'?value:copy(value);},delayMeasurement(promise){waitMeasurement=promise;},delayMeasurementRead(promise){waitMeasurementRead=promise;},delayStatisticsHistory(promise){waitStatisticsHistory=promise;},
  recoverResponse(value){recoveryResponse=copy(value);},
  key:(key,extra={})=>documentListeners.get('keydown')?.({key,code:key===' '?'Space':'',target:activeElement??$('canvas'),ctrlKey:false,metaKey:false,preventDefault(){},...extra}),active:()=>activeElement,layout:()=>copy(sandbox.inspectAnnotationLayout()),
  resizeLayout(){for(const observer of layoutObservers)observer.callback();flush();},layoutObserved:()=>layoutObservers.flatMap(o=>o.observed),
  activateWindow(id){const entry=sandbox.inspect().state.window_collection?.windows.find(value=>value.window_id===id);return sandbox.activateWindowUI(id,entry?.object_id);},finishWindows:()=>sandbox.finishWindowMetadata(),delayActivation(value){waitActivation=value;},loseActivationReply(){lostActivation=true;},activationFinished:()=>activationWork,waitActivationStarted:()=>activationStarted?Promise.resolve():new Promise(resolve=>activationListeners.push(resolve)),failImageDecode(){decodeFailure=true;},failStateRead(){stateFailure=true;},loseQuestionReply(){lostQuestionReply=true;},loseLeadReply(){lostLeadReply=true;},loseLeadBeforeApply(){loseLeadBeforeApply=true;},loseLeadSettlement(){loseLeadSettlement=true;},delayLeadSettlement(value){waitLeadSettlement=value;},echoAppliedTransport(){echoAppliedTransport=true;},lateLead:()=>copy(lateLeadCommand),async deliverLateLead(){const response=await sandbox.fetch('/api/workspace',{body:JSON.stringify(lateLeadCommand)});return response.json();},
  coalesceDrafts(){coalesceDrafts=true;},setServer(value){server=copy(value);},server:()=>copy(server)};
}

function windowActivationFixture(){
 const source=handoffFixture(),target=fixture(),sourceWindow='1'.repeat(32),targetWindow='2'.repeat(32),rawFft='9'.repeat(32),targetId='e'.repeat(32),sourceFingerprint='f'.repeat(64),targetFingerprint='d'.repeat(64);
 source.object.annotations=[];source.panel_mapping_fingerprint=sourceFingerprint;source.selection={kind:'rectangle',coordinate_space:'source_pixels',source_object_id:sourceId,coordinates:[30.2,20.7,61.8,48.4],panel:copy(panel)};
 target.object.object_id=targetId;target.object.kind='fft_view';target.panel_mapping_fingerprint=targetFingerprint;target.object.panels=[{domain:'frequency',source_object_id:rawFft,fft_shape_yx:[29,32],fft_rect_xyxy:[0,0,32,29],image_rect_xyxy:[0,0,128,96]}];target.object.annotations=[{annotation_id:'peak-A',kind:'point',status:'hypothesized',anchor:{coordinate_space:'frequency_cycles_per_pixel',source_object_id:rawFft,coordinates:[.125,0]}}];
 const peak={kind:'point',...copy(target.object.annotations[0].anchor),panel:copy(target.object.panels[0])};
 source.window_collection={schema_version:1,revision:1,frame_object_id:sourceId,active_window_id:sourceWindow,windows:[{window_id:sourceWindow,object_id:source.object.object_id,role:'source',title:'来源图像',layout:{x:0,y:0,width:.5,height:1,z:1},view_context:{version:1,object_id:source.object.object_id,panel_mapping_fingerprint:sourceFingerprint,camera:{scale:1.75,center_image_xy:[60.5,42.25]},selection_candidate:copy(source.selection),selected_annotation_id:null}},{window_id:targetWindow,object_id:targetId,role:'fft',title:'FFT A',layout:{x:.5,y:0,width:.5,height:1,z:2},source_reference:{input_view_object_id:source.object.object_id,frame_object_id:sourceId,raw_fft_object_id:rawFft,processing_rect_xyxy:[30,20,62,49],calibration_relation:'same'},view_context:{version:1,object_id:targetId,panel_mapping_fingerprint:targetFingerprint,camera:{scale:2.25,center_image_xy:[67.5,45.25]},selection_candidate:peak,selected_annotation_id:'peak-A'}}]};
 return {source,target,sourceWindow,targetWindow,peak};
}

test('window activation confirms source context, restores target camera and uses the advanced global draft lease',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const previous=h.inspect().draftRevision;await h.activateWindow(f.targetWindow);await h.settle();
 assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);assert.equal(h.windowMetadataCalls.filter(value=>value.action==='window-context').length,1);assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.inspect().windowSwitch,null);assert.deepEqual(h.inspect().draft.coordinates,f.peak.coordinates);assert.equal(h.$('existing').value,'peak-A');assert.equal(h.inspect().view.scale,2.25);assert.equal(h.inspect().view.x,64-67.5*2.25);assert.equal(h.inspect().view.y,48-45.25*2.25);assert.ok(h.inspect().draftRevision>previous);assert.ok(h.draftCalls.at(-1).params.draft_revision>previous);
});
test('window activation round trip restores the original fractional ROI without using its integer processing support',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const oldSelection=h.inspect().draft;await h.activateWindow(f.targetWindow);await h.activateWindow(f.sourceWindow);await h.settle();assert.deepEqual(h.inspect().draft.coordinates,oldSelection.coordinates);assert.notDeepEqual(h.inspect().draft.coordinates,[30,20,62,49]);assert.equal(h.inspect().view.scale,1.75);assert.equal(h.inspect().state.object.object_id,viewId);const revisions=h.calls.filter(value=>value.action==='activate-window').map(value=>value.draft_revision);assert.ok(revisions[1]>revisions[0]);assert.equal(h.inspect().windowSwitch,null);
});
test('saved-view back and forward activate registered windows without branching their existing history',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await h.activateWindow(f.targetWindow);
 await h.click('view-back');assert.equal(h.inspect().state.object.object_id,f.source.object.object_id);assert.equal(h.inspect().view.scale,1.75);assert.equal(h.$('view-back').disabled,true);assert.equal(h.$('view-forward').disabled,false);
 await h.click('view-forward');assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.inspect().view.scale,2.25);assert.equal(h.$('view-back').disabled,false);assert.equal(h.$('view-forward').disabled,true);
 assert.deepEqual(h.calls.map(value=>value.action),['activate-window','activate-window','activate-window']);assert.deepEqual(h.calls.map(value=>value.params.window_id),[f.targetWindow,f.sourceWindow,f.targetWindow]);assert.equal(h.inspect().windowSwitch,null);
});
test('saved-view navigation keeps an unknown activation frozen and never falls back to show or replays it',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await h.activateWindow(f.targetWindow);h.loseActivationReply();await h.click('view-back');assert.equal(h.inspect().windowSwitch.phase,'recovery');const requests=h.calls.length;
 await h.click('view-back');await h.click('view-forward');assert.equal(h.calls.length,requests);assert.equal(h.calls.some(value=>value.action==='show'),false);assert.equal(h.inspect().windowSwitch.phase,'recovery');
 await h.click('window-switch-check');assert.equal(h.inspect().state.object.object_id,f.source.object.object_id);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.$('view-forward').disabled,false);assert.equal(h.calls.length,requests);
});
test('window activation refuses local reason drafts and pending results without dispatching navigation',async()=>{
 for(const pendingResult of [false,true]){const f=windowActivationFixture();if(pendingResult)f.source.pending_result={object_id:'c'.repeat(32),request_id:'retained-result'};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();if(!pendingResult){h.$('roi-reason').value='Keep this local reason';h.$('roi-reason').oninput();}await assert.rejects(h.activateWindow(f.targetWindow));assert.equal(h.calls.filter(value=>value.action==='activate-window').length,0);assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.inspect().windowSwitch,null);if(!pendingResult)assert.equal(h.$('roi-reason').value,'Keep this local reason');}
});
test('window activation refuses until delayed autosave, remeasurement and numeric-label saving finish, without freezing or dispatching',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=[copy(twoMeasuredLines().object.annotations[0])];const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();
 let releaseEdit,releaseMeasurement;h.delayAction(new Promise(resolve=>{releaseEdit=resolve;}));h.delayMeasurement(new Promise(resolve=>{releaseMeasurement=resolve;}));h.measureResponse(measuredFromSelection);
 selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();assert.equal(h.calls.filter(value=>value.action==='edit').length,1);assert.equal(h.inspect().busy,true);
 await assert.rejects(h.activateWindow(f.targetWindow),/保存或重新测量/);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,0);
 releaseEdit();await h.settle();assert.equal(h.calls.filter(value=>value.action==='measure').length,1);assert.equal(h.server().object.annotations[0].presentation.label.visible,false);
 await assert.rejects(h.activateWindow(f.targetWindow),/保存或重新测量/);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,0);
 releaseMeasurement();await h.finish();await h.finishWindows();const saved=h.server().object.annotations[0];assert.deepEqual(saved.anchor.coordinates,[25,30,85,30]);assert.equal(saved.presentation.label.text,'d = 1.2 nm');assert.equal(saved.presentation.label.visible,true);assert.deepEqual(h.calls.map(value=>value.action),['edit','measure','edit']);assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().windowSwitch,null);
 await h.activateWindow(f.targetWindow);assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);
});
test('window activation keeps scientific inputs frozen after decode failure until a fenced display recovery',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.failImageDecode();await h.activateWindow(f.targetWindow);assert.equal(h.inspect().windowSwitch.phase,'recovery');assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.server().object.object_id,f.target.object.object_id);const before=h.inspect(),count=h.calls.length,mode=h.$('mode').value;h.event('pointerdown',10,10);h.event('pointermove',30,30);h.event('pointerup',30,30);h.key('p');await h.click('fft');await h.click('save-observation');assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.$('mode').value,mode);assert.equal(h.calls.length,count);
 await h.click('window-switch-check');await h.settle();assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);assert.ok(h.draftCalls.at(-1).params.draft_revision>0);
});
test('window activation reply loss never unlocks an old-source GET or replays activate; explicit continuation fences it',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();let release;h.delayActivation(new Promise(resolve=>{release=resolve;}));h.loseActivationReply();await h.activateWindow(f.targetWindow);assert.equal(h.inspect().windowSwitch.phase,'recovery');assert.equal(h.server().object.object_id,viewId);const old=h.server().edit_state.draft_revision;await h.click('window-switch-check');assert.equal(h.inspect().windowSwitch,null);assert.ok(h.server().edit_state.draft_revision>old);release();await h.activationFinished();assert.equal(h.server().object.object_id,viewId);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);
});
test('window activation keeps newer local reasons until an explicit discard after successful current-state reads',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();let release;h.delayActivation(new Promise(resolve=>{release=resolve;}));const changing=h.activateWindow(f.targetWindow);await h.waitActivationStarted();h.$('roi-reason').value='New source reason while navigation is pending';h.$('roi-reason').oninput();release();await changing;assert.equal(h.inspect().windowSwitch.phase,'recovery');assert.equal(h.$('roi-reason').value,'New source reason while navigation is pending');assert.equal(h.inspect().dirty,true);h.failStateRead();await h.click('discard-draft');assert.equal(h.$('roi-reason').value,'New source reason while navigation is pending');await h.click('discard-draft');assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);
});
test('window activation detects target closure and does not rebuild or silently select a replacement',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const closed=h.server();closed.window_collection.windows=closed.window_collection.windows.filter(entry=>entry.window_id!==f.targetWindow);closed.window_collection.revision++;h.setServer(closed);await h.activateWindow(f.targetWindow);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,0);assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.server().window_collection.windows.length,1);assert.equal(h.inspect().windowSwitch.phase,'recovery');
});
test('window activation refuses a changed collection revision without retrying the navigation',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();let release;h.delayActivation(new Promise(resolve=>{release=resolve;}));const switching=h.activateWindow(f.targetWindow);await h.waitActivationStarted();const changed=h.server();changed.window_collection.revision++;h.setServer(changed);release();await switching;assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);assert.equal(h.server().object.object_id,viewId);assert.equal(h.inspect().windowSwitch.phase,'recovery');assert.match(h.$('message').textContent,/preflight or postcheck refused/);
});
test('window activation from a legacy target without context never reconstructs a selection from FFT support',async()=>{
 const f=windowActivationFixture();delete f.source.window_collection.windows[1].view_context;const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await h.activateWindow(f.targetWindow);assert.equal(h.inspect().windowSwitch,null);assert.equal(h.inspect().draft,null);assert.notEqual(h.inspect().view.scale,2.25);assert.equal(h.$('existing').value,'');
});
test('window activation clears a selected mark that does not match the restored candidate anchor',async()=>{
 const f=windowActivationFixture();f.source.window_collection.windows[1].view_context.selection_candidate.coordinates=[.13,0];const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await h.activateWindow(f.targetWindow);assert.deepEqual(h.inspect().draft.coordinates,[.13,0]);assert.equal(h.$('existing').value,'');assert.equal(h.inspect().windowSwitch,null);
});
test('window activation recovery after an ABA lease change adopts the new server selection instead of replaying the old ROI',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();let release;h.delayActivation(new Promise(resolve=>{release=resolve;}));h.loseActivationReply();await h.activateWindow(f.targetWindow);const changed=h.server(),newCoordinates=[70.1,25.4,100.8,80.6];changed.edit_state.draft_revision+=2;changed.selection.coordinates=newCoordinates;changed.window_collection.windows[0].view_context.selection_candidate=copy(changed.selection);changed.window_collection.windows[0].view_context.camera={scale:3,center_image_xy:[80,60]};changed.window_collection.revision++;h.setServer(changed);const priorDrafts=h.draftCalls.length;await h.click('window-switch-check');assert.deepEqual(h.draftCalls[priorDrafts].params.selection.coordinates,newCoordinates);assert.deepEqual(h.inspect().draft.coordinates,newCoordinates);assert.equal(h.inspect().view.scale,3);assert.equal(h.inspect().windowSwitch,null);release();await h.activationFinished();assert.equal(h.server().object.object_id,viewId);assert.equal(h.calls.filter(value=>value.action==='activate-window').length,1);
});
test('window context captures the exact current fractional ROI before an explicit FFT request',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.draw('rectangle');await h.settle();const expected=h.inspect().draft;await h.click('fft');const capture=h.windowMetadataCalls.find(value=>value.action==='window-context'),fft=h.calls.find(value=>value.action==='fft');assert.ok(capture);assert.ok(fft);assert.ok(h.actionTrace.indexOf('window-context')<h.actionTrace.indexOf('fft'));assert.deepEqual(fft.params.selection.coordinates,expected.coordinates);assert.deepEqual(h.server().window_collection.windows[0].view_context.selection_candidate.coordinates,expected.coordinates);assert.equal(h.draftCalls.filter(value=>value.params.confirm_persistence).length>=1,true);
});
test('window context on P3 return uses the FFT historical input A rather than the source latest B working state',async()=>{
 const f=windowActivationFixture(),snapshot=copy(f.source.window_collection.windows[0].view_context),latestB=copy(snapshot);latestB.selection_candidate.coordinates=[70.1,25.4,100.8,80.6];latestB.camera={scale:3.2,center_image_xy:[88,66]};const fft=copy(f.source);fft.object=copy(f.target.object);fft.panel_mapping_fingerprint=f.target.panel_mapping_fingerprint;fft.selection=copy(f.peak);fft.window_collection.active_window_id=f.targetWindow;fft.window_collection.windows[0].view_context=latestB;fft.window_collection.windows[1].source_reference.input_view_context=snapshot;fft.spatial_return={version:1,status:'ready',view_object_id:viewId,frame_object_id:sourceId};const h=await harness(fft,{windowStates:[f.source]});await h.finishWindows();const restored=copy(f.source);restored.window_collection=copy(h.server().window_collection);restored.window_collection.active_window_id=f.sourceWindow;restored.window_collection.revision+=2;restored.state_revision=h.server().state_revision+2;restored.window_collection.windows[0].view_context=snapshot;restored.selection=copy(snapshot.selection_candidate);restored.edit_state.draft_revision=h.server().edit_state.draft_revision+1;h.actionResult(restored);await h.click('return-spatial');assert.deepEqual(h.inspect().draft.coordinates,snapshot.selection_candidate.coordinates);assert.notDeepEqual(h.inspect().draft.coordinates,latestB.selection_candidate.coordinates);assert.equal(h.inspect().view.scale,1.75);assert.equal(h.calls.filter(value=>value.action==='return-spatial').length,1);
});

test('usage help opens and closes without changing drafts, selected ROI, camera, mode or provider calls',async()=>{
 const h=await harness();h.$('viewport').width=512;h.$('viewport').height=512;h.draw('rectangle');
 h.$('roi-reason').value='Keep this unsaved observation';h.$('roi-reason').oninput();h.$('gamma').value='1.8';h.$('gamma').oninput();await h.settle();
 h.$('open-usage-help').focus();const before=h.inspect(),mode=h.$('mode').value,counts=[h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length];
 await h.click('open-usage-help');assert.equal(h.$('usage-dialog').open,true);assert.equal(h.active(),h.$('close-usage-help'));
 for(const key of ['f','v','r','p','l','h','Escape'])h.key(key);
 h.key('z',{ctrlKey:true});assert.equal(h.$('mode').value,mode);assert.deepEqual(h.inspect(),before);
 await h.click('close-usage-help');assert.equal(h.$('usage-dialog').open,false);assert.equal(h.active(),h.$('open-usage-help'));
 assert.equal(h.$('roi-reason').value,'Keep this unsaved observation');assert.equal(h.$('gamma').value,'1.8');assert.deepEqual(h.inspect(),before);
 assert.deepEqual([h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length],counts);
});

test('same-object window layout readback preserves the ROI reason draft, selection and camera',async()=>{
 const initial=fixture();initial.state_revision=1;initial.window_collection={schema_version:1,revision:1,frame_object_id:sourceId,active_window_id:'1'.repeat(32),windows:[{window_id:'1'.repeat(32),object_id:viewId,role:'source',title:'来源图像',layout:{x:0,y:0,width:1,height:1,z:1}}]};
 const h=await harness(initial);h.draw('rectangle');h.$('roi-reason').value='Keep reason and active selection while windows move';h.$('roi-reason').oninput();await h.settle();const before=h.inspect(),mode=h.$('mode').value,calls=h.calls.length;
 const latest=h.server();latest.state_revision++;latest.window_collection.revision++;latest.window_collection.windows[0].layout={x:.1,y:.1,width:.8,height:.8,z:2};h.setServer(latest);await h.click('reload');
 const after=h.inspect();assert.equal(after.state.window_collection.revision,2);assert.deepEqual(after.draft,before.draft);assert.deepEqual(after.view,before.view);assert.equal(after.draftRevision,before.draftRevision);assert.equal(after.dirty,true);assert.equal(h.$('roi-reason').value,'Keep reason and active selection while windows move');assert.equal(h.$('mode').value,mode);assert.equal(h.calls.length,calls);
});

test('window-capacity pending explains closing a display without demanding nonexistent drafts',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'already-saved-result',reason:'window_capacity'};initial.window_collection={schema_version:1,revision:1,frame_object_id:sourceId,active_window_id:'1'.repeat(32),windows:Array.from({length:5},(_,i)=>({window_id:String(i+1).repeat(32),object_id:i===0?viewId:String(i+2).repeat(32),role:i===0?'source':'fft',title:i===0?'来源图像':'FFT '+i,layout:{x:0,y:0,width:1,height:1,z:i+1}}))};
 const h=await harness(initial);assert.match(h.$('pending-message').textContent,/显示窗口已满/);assert.match(h.$('pending-message').textContent,/不会删除科学结果/);assert.doesNotMatch(h.$('pending-message').textContent,/放弃未保存草稿/);assert.equal(h.$('discard-draft').hidden,true);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);
});
test('repeated FFT clicks keep the first capacity-pending identity without dispatching another calculation',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const before=h.inspect().draft,pendingResult=h.server();pendingResult.pending_result={object_id:'c'.repeat(32),request_id:'first-fft-result',reason:'window_capacity'};h.actionResult(pendingResult);await h.click('fft');await h.click('fft');
 assert.equal(h.calls.filter(call=>call.action==='fft').length,1);assert.equal(h.inspect().state.pending_result.request_id,'first-fft-result');assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().draft,before);assert.equal(h.$('fft').disabled,true);assert.match(h.$('message').textContent,/不要重复计算/);
});

test('usage help Escape cancellation restores its invoking focus without consuming a draft or pending result',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'already-saved-result'};
 const h=await harness(initial);h.$('roi-reason').value='Keep reason';h.$('roi-reason').oninput();await h.settle();
 h.$('roi-reason').focus();const before=h.inspect(),counts=[h.calls.length,h.draftCalls.length,h.getCalls.length];
 await h.click('open-usage-help');let prevented=false;h.$('usage-dialog').listeners.cancel({preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(h.$('usage-dialog').open,false);assert.equal(h.active(),h.$('roi-reason'));
 assert.deepEqual(h.inspect(),before);assert.deepEqual([h.calls.length,h.draftCalls.length,h.getCalls.length],counts);
});

test('usage help is a labelled native dialog with a header entry and current navigation/recovery names',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8'),header=html.slice(0,html.indexOf('</header>'));
 assert.match(header,/<button id="open-usage-help"[^>]*aria-haspopup="dialog"[^>]*aria-controls="usage-dialog"[^>]*aria-label="使用说明"/);
 const start=html.indexOf('<dialog id="usage-dialog"'),help=html.slice(start,html.indexOf('</dialog>',start));
 assert.match(help,/aria-labelledby="usage-title"/);assert.match(help,/aria-label="关闭使用说明"/);
 for(const name of ['应用当前 ROI 观察','应用 ROI 观察','完整频谱','全帧（新显示）','前进 →','查询上次原请求','检查 Agent 结果','复制继续提示'])assert.ok(help.includes(name),name);
 assert.match(help,/刷新或重开后不保证保留这条浏览序列/);assert.match(help,/不会自动唤醒模型/);
 assert.doesNotMatch(help,/<script|\sstyle=|on(?:click|keydown)=/i);
});

test('measure then hand off uses the same anchored selection without redrawing',async()=>{
 const h=await harness();h.draw();const selection=h.inspect().draft;
 await h.click('measure');assert.deepEqual(h.inspect().draft.coordinates,selection.coordinates);
 await h.click('share');assert.equal(h.calls.at(-1).action,'select');assert.deepEqual(h.calls.map(call=>call.action),['mark','measure','select']);
 assert.deepEqual(h.calls[2].params.selection.coordinates,selection.coordinates);
 assert.equal(h.calls[2].params.selection.source_object_id,sourceId);
 assert.equal(h.calls[1].params.annotation_id,h.calls[0].params.annotation_id,'measurement is bound to the newly saved scientific mark');
 assert.match(h.$('message').textContent,/选择已交接/);
});

test('export and same-object refresh retain the current locally drawn selection',async()=>{
 const h=await harness();h.draw('rectangle');const selection=h.inspect().draft;
 await h.click('export');assert.deepEqual(h.inspect().draft,selection);
 await h.click('reload');assert.deepEqual(h.inspect().draft,selection);
 assert.equal(h.calls.length,1);
});

test('fresh load restores an explicitly saved server selection using its panel map',async()=>{
 const s=fixture();s.selection={kind:'point',coordinate_space:'source_pixels',source_object_id:sourceId,coordinates:[40,30],panel:copy(panel)};
 const h=await harness(s);assert.deepEqual(h.inspect().draft.rendered,[20,18]);
 await h.click('share');assert.deepEqual(h.calls[0].params.selection.coordinates,[40,30]);
});

test('an older server selection does not replace a newer unsent local selection on export',async()=>{
 const h=await harness();h.draw();await h.click('share');const first=h.inspect().draft.coordinates;
 h.event('pointerdown',50,40);h.event('pointerup',90,60);h.flush();const current=h.inspect().draft.coordinates;
 assert.notDeepEqual(current,first);await h.click('export');assert.deepEqual(h.inspect().draft.coordinates,current);
 await h.click('share');assert.deepEqual(h.calls.at(-1).params.selection.coordinates,current);
});

test('same scientific grid display revision preserves the exact local selection despite its new object ID',async()=>{
 const initial=fixture();initial.object.scientific_grid_identity={array_sha256:'same-scientific-array',source_rect_xyxy:[20,12,148,108]};
 const h=await harness(initial);h.draw();const selected=h.inspect().draft;
 const next=copy(initial);next.object.object_id='c'.repeat(32);next.object.display.gamma=1.7;h.setServer(next);
 await h.click('reload');assert.deepEqual(h.inspect().draft,selected);
 await h.click('share');assert.equal(h.calls.at(-1).expected_object_id,next.object.object_id);assert.deepEqual(h.calls.at(-1).params.selection.coordinates,selected.coordinates);assert.equal(h.calls.at(-1).params.selection.source_object_id,sourceId);
});

test('unrelated scientific image does not inherit a local selection from the older image',async()=>{
 const h=await harness();h.draw();const next=fixture();next.object.object_id='c'.repeat(32);next.object.panels[0].source_object_id='d'.repeat(32);h.setServer(next);
 await h.click('reload');assert.equal(h.inspect().draft,null);
 await h.click('share');assert.equal(h.calls.length,0);
});

test('foreign source or changed grid cannot restore a stale server selection',async()=>{
 for(const mutate of [s=>{s.selection.source_object_id='f'.repeat(32);},s=>{s.object.panels[0].source_rect_xyxy=[0,0,128,96];}]){
  const s=fixture();s.selection={kind:'point',coordinate_space:'source_pixels',source_object_id:sourceId,coordinates:[40,30],panel:copy(panel)};mutate(s);
  const h=await harness(s);assert.equal(h.inspect().draft,null);await h.click('share');assert.equal(h.calls.length,0);
 }
});

test('odd FFT selection retains its original signed frequencies through measure and share',async()=>{
 const s=fixture(),p={domain:'frequency',source_object_id:sourceId,fft_shape_yx:[55,95],fft_rect_xyxy:[38,22,58,34],image_rect_xyxy:[0,0,128,96]};
 s.object.panels=[p];s.object.kind='fft_view';const h=await harness(s);h.draw('point');const before=h.inspect().draft;
 await h.click('measure');await h.click('share');
 assert.deepEqual(h.calls.map(call=>call.action),['mark','measure','select']);
 assert.deepEqual(h.calls[2].params.selection.coordinates,before.coordinates);
 assert.equal(h.calls[2].params.selection.coordinate_space,'frequency_cycles_per_pixel');
});

test('pointer moves coalesce into one animation frame and reuse the tone bitmap',async()=>{
 const h=await harness();const beforePow=h.stats.pow,beforeUploads=h.stats.uploads,beforeDraws=h.stats.draws;
 h.event('pointerdown');for(let i=0;i<50;i++)h.event('pointermove',20+i,25);
 assert.equal(h.frames.size,1);assert.equal(h.stats.draws,beforeDraws);
 h.flush();assert.equal(h.stats.pow,beforePow);assert.equal(h.stats.uploads,beforeUploads);
 assert.equal(h.stats.draws,beforeDraws);assert.equal(h.calls.length,0); // Separate overlay never copies the full image.
 h.event('pointerup',69,25);assert.equal(h.frames.size,0);
});

test('tone draft lookup keeps former RGB arithmetic and alpha bytes exactly',async()=>{
 const h=await harness();h.$('gamma').value='0.65';h.$('low').value='23';h.$('high').value='190';
 h.$('gamma').oninput();h.flush();
 const expected=pixelBytes(128,96);
 for(let i=0;i<expected.length;i+=4)for(let c=0;c<3;c++){
  const normalized=Math.max(0,Math.min(1,(Math.pow(expected[i+c]/255,1)*255-23)/(190-23)));
  expected[i+c]=255*Math.pow(normalized,1/.65);
 }
 const shown=h.$('base-canvas').context.lastPixels;
 assert.deepEqual(shown.data,expected);
 const before=h.stats.pow;h.event('pointerdown');h.event('pointermove',20,30);h.flush();
 assert.equal(h.stats.pow,before);
});

test('a real tone change invalidates the cache once, not on every overlay move',async()=>{
 const h=await harness(),before=h.stats.pow;h.$('gamma').value='2';h.$('gamma').oninput();h.flush();
 assert.ok(h.stats.pow>before);assert.ok(h.stats.pow-before<=512);
 const adjusted=h.stats.pow;h.draw();assert.equal(h.stats.pow,adjusted);
});

test('Shift and Ctrl constrain a new ROI on the source grid using the final pointerup modifier',async()=>{
 for(const modifier of ['shiftKey','ctrlKey']){
  const f=fixture();f.object.panels[0].source_rect_xyxy=[20,12,276,108];const h=await harness(f);h.$('mode').value='rectangle';
  h.event('pointerdown',10.2,10.3);h.event('pointermove',30,15);h.event('pointerup',40,20,{[modifier]:true});h.flush();
  assert.deepEqual(h.inspect().draft.coordinates,[40,22,100,82]);assert.deepEqual(coordinates.selectionRectangle(h.inspect().draft),[40,22,100,82]);
 }
 const h=await harness();h.$('mode').value='rectangle';h.event('pointerdown',10,10);h.event('pointermove',40,20,{shiftKey:true});
 assert.deepEqual(h.inspect().drag.end,[40,40]);h.event('pointerup',40,20);h.flush();assert.deepEqual(h.inspect().draft.coordinates,[30,22,60,32]);
});

test('only Shift constrains new lines and arrows horizontally or vertically on the source grid',async()=>{
 for(const kind of ['line','arrow'])for(const [end,expected]of [[[50,20],[30,22,70,22]],[[15,65],[30,22,30,77]]]){
  const h=await harness();h.$('mode').value=kind;h.event('pointerdown',10,10);h.event('pointerup',...end,{shiftKey:true});h.flush();assert.deepEqual(h.inspect().draft.coordinates,expected);
 }
});

test('unmodified and Ctrl-only line/arrow completion preserve both source coordinates',async()=>{
 for(const kind of ['line','arrow'])for(const modifier of [{},{ctrlKey:true}]){
  const h=await harness();h.$('mode').value=kind;h.event('pointerdown',10,10);h.event('pointermove',50,20,{shiftKey:true});assert.deepEqual(h.inspect().drag.end,[50,10]);h.event('pointerup',50,20,modifier);h.flush();assert.deepEqual(h.inspect().draft.coordinates,[30,22,70,32]);
 }
});

test('Ctrl-click and secondary click never begin lines or suppress normal ROI context selection',async()=>{
 for(const kind of ['line','arrow'])for(const button of [0,2]){
  const h=await harness(overlappingRoiFixture());h.$('mode').value=kind;h.flush();const before=h.inspect();let suppressed=false;h.event('pointerdown',50,50,{button,ctrlKey:true,preventDefault(){suppressed=true;}});assert.equal(h.inspect().drag,null);assert.equal(suppressed,false);h.event('contextmenu',50,50,{ctrlKey:true,preventDefault(){}});assert.equal(h.$('roi-pick-menu').hidden,false);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.calls.length,0);
 }
});

function annotated(){const s=fixture();s.object.annotations=[{annotation_id:'line-a',kind:'line',text:'candidate',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[30,22,60,52]}}];return s;}
async function editHarness(){const h=await harness(annotated());h.$('existing').value='line-a';h.$('existing').onchange();return h;}

test('edit uses pointerup position even with no final pointermove event',async()=>{
 const h=await editHarness();h.event('pointerdown',10,10);h.event('pointermove',12,13);h.event('pointerup',18,19);h.flush();
 await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].params.auto_commit,true);assert.deepEqual(h.calls[0].params.updates[0].coordinates,[38,31,60,52]);
 assert.equal(h.calls[0].params.updates[0].status,undefined,'geometry edit must not resubmit confirmation state');
 assert.equal(h.server().object.annotations[0].status,'hypothesized');
 assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[38,31,60,52]);assert.notEqual(h.inspect().state.object.object_id,viewId);
});

test('Shift and Ctrl do not constrain existing annotation geometry drags',async()=>{
 for(const modifier of ['shiftKey','ctrlKey']){const h=await editHarness();h.event('pointerdown',10,10);h.event('pointerup',18,19,{[modifier]:true});h.flush();await h.finish();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[38,31,60,52]);}
});

test('pointercancel and lost capture roll back the current gesture without saving',async()=>{
 for(const ending of ['pointercancel','lostpointercapture']){
  const h=await editHarness();h.event('pointerdown',10,10);h.event('pointermove',20,20);h.event(ending);h.flush();
  assert.equal(h.inspect().drag,null);assert.equal(h.inspect().editCoordinates,null);assert.equal(h.calls.length,0);
 }
});

test('a second drag starts from the queued edit; cancellation preserves it and the latest edit eventually saves',async()=>{
 const h=await editHarness();let done;h.delayAction(new Promise(resolve=>{done=resolve;}));h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
 const first=h.inspect().queuedEdits[0][1].update.coordinates;assert.deepEqual(first,[38,31,60,52]);
 h.event('pointerdown',18,19);h.event('pointermove',21,22);h.event('pointercancel');h.flush();
 assert.equal(h.inspect().editCoordinates,null);assert.deepEqual(h.inspect().queuedEdits[0][1].update.coordinates,first);
 h.event('pointerdown',18,19);h.event('pointerup',22,23);h.flush();
 assert.deepEqual(h.inspect().queuedEdits[0][1].update.coordinates,[42,35,60,52]);done();await h.settle();
 assert.equal(h.calls.length,2);assert.deepEqual(h.calls.at(-1).params.updates[0].coordinates,[42,35,60,52]);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[42,35,60,52]);assert.equal(h.inspect().dirty,false);
});

test('another pointer cannot take over an in-progress gesture',async()=>{
 const h=await harness();h.event('pointerdown',10,10);h.event('pointermove',120,80,{pointerId:2});h.event('pointerup',120,80,{pointerId:2});
 assert.equal(h.inspect().drag.pointerId,1);h.event('pointerup',30,25);h.flush();
 assert.deepEqual(h.inspect().draft.coordinates,[30,22,50,37]);
});

test('completed gestures publish the exact scientific selection without a model wake or manual handoff',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const final=h.draftCalls.at(-1);
 assert.equal(final.action,'draft');assert.equal(final.params.gesture_active,false);assert.equal(final.params.dirty,false);
 assert.deepEqual(final.params.selection.coordinates,h.inspect().draft.coordinates);assert.equal(h.calls.length,0);
 assert.equal(final.params.selection.source_object_id,sourceId);
});

test('default select mode directly finds and drags an anchored mark with no ID entry',async()=>{
 const h=await harness(annotated());h.$('mode').value='select';h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();
 assert.equal(h.$('existing').value,'line-a');assert.equal(h.$('mark-id').value,'line-a');
 await h.settle();assert.deepEqual(h.calls.at(-1).params.updates[0].coordinates,[38,31,60,52]);assert.equal(h.inspect().queuedEdits.length,0);
});

test('new marks get safe IDs automatically, independent of user text and scientific status',async()=>{
 const h=await harness();assert.match(h.$('mark-id').value,/^mark-[a-f0-9]{24}$/);h.draw('arrow');
 h.$('mark-text').value='same candidate';h.$('mark-text').oninput();await h.click('save-mark');
 assert.match(h.calls.at(-1).params.annotation_id,/^mark-[a-f0-9]{24}$/);assert.equal(h.calls.at(-1).params.status,'hypothesized');
});

test('undo and redo of an autosaved annotation create compensating versions instead of pretending to delete history',async()=>{
 const h=await editHarness();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
 const moved=copy(h.server().object.annotations[0].anchor.coordinates),firstId=h.server().object.object_id;
 await h.click('undo');await h.settle();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[30,22,60,52]);assert.notEqual(h.server().object.object_id,firstId);
 await h.click('redo');await h.settle();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,moved);
 assert.equal(h.calls.length,3);assert.ok(h.calls.every(c=>c.action==='edit'&&c.params.auto_commit));
});

test('refresh and read-only measurement never erase unsaved display or mark drafts',async()=>{
 const h=await editHarness();h.draw('line');h.$('gamma').value='1.5';h.$('gamma').oninput();h.flush();
 const local=h.inspect();await h.click('reload');assert.deepEqual(h.inspect().editCoordinates,local.editCoordinates);assert.equal(h.$('gamma').value,'1.5');
 h.$('mode').value='line';h.event('pointerdown',60,20);h.event('pointerup',90,30);h.flush();await h.click('measure');
 assert.deepEqual(h.inspect().editCoordinates,local.editCoordinates);assert.equal(Number(h.$('gamma').value),1.5);assert.equal(h.inspect().dirty,true);
});

test('a late save cannot erase a newer drag and observation remains enabled while waiting',async()=>{
 const h=await editHarness();let done;h.delayAction(new Promise(resolve=>{done=resolve;}));h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
 assert.equal(h.inspect().busy,true);h.event('pointerdown',18,19);h.event('pointermove',22,23);h.flush();const newer=h.inspect().editCoordinates;
 assert.deepEqual(newer,[42,35,60,52]);done();await h.settle();assert.deepEqual(h.inspect().editCoordinates,newer);assert.ok(h.inspect().drag);
 h.event('pointerup',22,23);h.flush();await h.settle();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,newer);assert.equal(h.inspect().dirty,false);
});

test('saving one mark preserves a separate unsaved display draft',async()=>{
 const h=await editHarness();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();h.$('gamma').value='1.7';h.$('gamma').oninput();h.flush();
 await h.click('save-mark');await h.settle();assert.equal(Number(h.$('gamma').value),1.7);assert.equal(h.inspect().editCoordinates,null);assert.equal(h.inspect().dirty,true);
});

test('FFT scientific settings are visible choices and forwarded rather than silently fixed',async()=>{
 const h=await harness();h.draw('rectangle');h.$('fft-window').value='none';h.$('fft-mean').checked=false;await h.click('fft');
 assert.equal(h.calls.at(-1).params.window,'none');assert.equal(h.calls.at(-1).params.subtract_mean,false);
});

test('ambiguous repeated-source comparison panels reject mark edit without choosing the first panel',async()=>{
 const s=annotated();s.object.panels.push({...copy(panel),image_rect_xyxy:[150,0,278,96]});const h=await harness(s);
 h.$('existing').value='line-a';h.$('existing').onchange();assert.match(h.$('message').textContent,/不唯一/);assert.equal(h.inspect().selectedId,'');h.event('pointerdown',10,10);h.event('pointerup',20,20);h.flush();
 assert.equal(h.inspect().editCoordinates,null);assert.equal(h.calls.length,0);
});

test('fresh browser draft revision advances the existing shared lease instead of restarting at one',async()=>{
 const s=fixture();s.edit_state={draft_revision:77,dirty:false,gesture_active:false};const h=await harness(s);
 assert.ok(h.draftCalls[0].params.draft_revision>77);h.draw('point');await h.settle();assert.ok(h.draftCalls.at(-1).params.draft_revision>78);
});

test('revision polling uses small metadata and automatically presents a new clean result',async()=>{
 const h=await harness(),before=h.getCalls.length;await h.poll();assert.deepEqual(h.getCalls.slice(before),['/api/revision']);
 const next=fixture();next.object.object_id='c'.repeat(32);next.state_revision=2;h.setServer(next);await h.poll();
 assert.deepEqual(h.getCalls.slice(before),['/api/revision','/api/revision','/api/state','/api/measurements?object_id='+next.object.object_id]);assert.equal(h.inspect().state.object.object_id,next.object.object_id);
});

test('Agent result notice never overwrites an unsaved local display draft',async()=>{
 const h=await harness();h.$('gamma').value='1.9';h.$('gamma').oninput();h.flush();const next=fixture();next.object.object_id='c'.repeat(32);next.state_revision=2;h.setServer(next);
 await h.poll();assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.$('gamma').value,'1.9');assert.equal(h.inspect().pending.object.object_id,next.object.object_id);
});

test('reopening a panel with an outstanding dirty lease requires an explicit discard',async()=>{
 const s=fixture();s.edit_state={draft_revision:18,dirty:true,gesture_active:false};const h=await harness(s);assert.equal(h.inspect().dirty,true);
 assert.equal(h.draftCalls.at(-1).params.dirty,true);assert.match(h.$('message').textContent,/先前未保存.*明确撤回/);await h.click('discard-local');assert.equal(h.inspect().dirty,false);
});

test('gesture start publishes a blocking lease while pointer moves stay local and pointerup commits exact coordinates',async()=>{
 const h=await editHarness();h.event('pointerdown',10,10);h.event('pointermove',18,19);h.flush();await h.settle();
 assert.deepEqual(h.draftCalls.at(-1).params.annotation_edit,{annotation_id:'line-a',coordinates:[30,22,60,52]});
 assert.deepEqual(h.inspect().editCoordinates,[38,31,60,52]);
 assert.equal(h.draftCalls.at(-1).params.gesture_active,true);assert.equal(h.calls.length,0);
 h.event('pointerup',18,19);h.flush();await h.settle();assert.equal(h.draftCalls.at(-1).params.annotation_edit,null);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,1);
});

test('text/color/status are returned as unsaved edits without committing a scientific object',async()=>{
 const h=await editHarness();h.$('mark-text').value='a revised candidate';h.$('color').value='orange';h.$('status').value='retracted';h.$('mark-text').oninput();await h.settle();
 assert.deepEqual(h.draftCalls.at(-1).params.annotation_edit,{annotation_id:'line-a',text:'a revised candidate',color:'orange',status:'retracted'});assert.equal(h.calls.length,0);
});

test('choosing another mark queues the prior edit and preserves both edits while a save waits',async()=>{
 const s=annotated();s.object.annotations.push({...copy(s.object.annotations[0]),annotation_id:'line-b',anchor:{...copy(s.object.annotations[0].anchor),coordinates:[90,22,120,52]}});
 const h=await harness(s);let done;h.delayAction(new Promise(resolve=>{done=resolve;}));h.$('existing').value='line-a';h.$('existing').onchange();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
 h.$('existing').value='line-b';h.$('existing').onchange();assert.equal(h.$('existing').value,'line-b');assert.deepEqual(h.inspect().queuedEdits[0][1].update.coordinates,[38,31,60,52]);
 h.$('mode').value='select';h.event('pointerdown',70,10);h.event('pointerup',80,20);h.flush();assert.equal(h.$('existing').value,'line-b');assert.equal(h.inspect().queuedEdits.length,2);
 done();await h.settle();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[38,31,60,52]);assert.deepEqual(h.server().object.annotations[1].anchor.coordinates,[100,32,120,52]);assert.equal(h.inspect().dirty,false);
});

test('failed autosave retains its latest local edit and does not silently replay',async()=>{
 const h=await editHarness();h.failAction();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
 assert.equal(h.inspect().autoFailed,true);assert.equal(h.inspect().dirty,true);assert.deepEqual(h.inspect().queuedEdits[0][1].update.coordinates,[38,31,60,52]);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[30,22,60,52]);
 await h.settle();assert.equal(h.calls.length,1);assert.match(h.$('message').textContent,/失败|保留/);
});

function unsubmittedRecoveryReply(h,requestId,change=()=>{}){
 const reply=h.server();reply.execution_recovery={state:'not_submitted',request_id:requestId,automatic_retry:false};reply.last_operation={state:'not_submitted',request_id:requestId};change(reply);h.actionResult(reply);h.recoverResponse(reply.last_operation);
}
test('not-submitted recovery releases the unknown guard but queued edits require a new explicit save',async()=>{
 const h=await editHarness();h.failAction('Original request_id=controlled-lost-request was rejected; query original');h.event('pointerdown',10,10);h.event('pointerup',18,19);await h.settle();assert.equal(h.inspect().autoFailed,true);const pending=copy(h.inspect().queuedEdits),before=h.calls.length;unsubmittedRecoveryReply(h,'controlled-lost-request');await h.click('recover');await h.settle();
 assert.equal(h.inspect().autoFailed,false);assert.deepEqual(h.inspect().queuedEdits,pending);assert.equal(h.calls.length,before+1);assert.match(h.$('draft-status').textContent,/未提交.*编辑保留.*明确保存/);await h.finish();await h.settle();assert.equal(h.calls.filter(c=>c.action==='edit').length,1,'query/finally cannot replay a positively rejected write');
 await h.click('save-mark');await h.finish();await h.settle();assert.equal(h.calls.filter(c=>c.action==='edit').length,2);assert.equal(h.inspect().queuedEdits.length,0);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[38,31,60,52]);
});
test('not-submitted recovery permits metadata-only desktop close preparation and only explicit Save releases editing',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=annotated().object.annotations;f.source.selection=null;f.source.window_collection.windows[0].view_context.selection_candidate=null;f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};
 const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.$('existing').value='line-a';h.$('existing').onchange();h.failAction('Original request_id=controlled-lost-request; query original');h.event('pointerdown',10,10);h.event('pointerup',18,19);await h.settle();
 assert.equal((await h.nativeAction('prepare-close')).ok,false,'an unknown write still blocks close');unsubmittedRecoveryReply(h,'controlled-lost-request');await h.click('recover');await h.settle();const queue=copy(h.inspect().queuedEdits),writes=h.calls.length;
 assert.equal((await h.nativeAction('prepare-close')).ok,true);await h.settle();assert.deepEqual(h.inspect().queuedEdits,queue);assert.equal(h.calls.length,writes);assert.equal(h.server().workspace_analysis.active_window_draft.content_dirty,true);
 // Returning from the native Save/NoSave/Cancel question via Cancel performs
 // no renderer command. Reopening it still cannot flush the held write.
 assert.equal((await h.nativeAction('prepare-close')).ok,true);await h.finish();await h.settle();assert.deepEqual(h.inspect().queuedEdits,queue);assert.equal(h.calls.length,writes);assert.equal(h.$('workspace-save').disabled,false);
 await h.click('export-figure');assert.match(h.$('message').textContent,/未应用修改.*本地草稿/);assert.doesNotMatch(h.$('message').textContent,/派发前|没有.*科学原请求/);assert.equal(h.calls.length,writes);
 const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);await h.finish();await h.settle();assert.equal(h.calls.filter(c=>c.action==='edit').length,2);assert.equal(h.inspect().queuedEdits.length,0);assert.equal(h.inspect().state.workspace_analysis.status,'clean');assert.equal(h.actionTrace.filter(action=>action==='save').length,1);
});
test('not-submitted recovery permits explicit workspace discard without resubmitting retained edits',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=annotated().object.annotations;f.source.selection=null;f.source.window_collection.windows[0].view_context.selection_candidate=null;f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};
 const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.$('existing').value='line-a';h.$('existing').onchange();h.failAction('Original request_id=controlled-lost-request; query original');h.event('pointerdown',10,10);h.event('pointerup',18,19);await h.settle();unsubmittedRecoveryReply(h,'controlled-lost-request');await h.click('recover');await h.settle();assert.equal((await h.nativeAction('prepare-close')).ok,true);
 await h.click('workspace-discard');await h.settle();await h.finish();assert.equal(h.calls.filter(c=>c.action==='edit').length,1);assert.equal(h.actionTrace.filter(action=>action==='discard').length,1);assert.equal(h.inspect().queuedEdits.length,0);assert.equal(h.inspect().dirty,false);assert.deepEqual(h.inspect().state.object.annotations[0].anchor.coordinates,[30,22,60,52]);assert.equal(h.inspect().state.object.object_id,f.source.object.object_id);
});
for(const [name,change] of [
 ['wrong request identity',r=>{r.execution_recovery.request_id='different-original';}],
 ['automatic retry permitted',r=>{r.execution_recovery.automatic_retry=true;}],
 ['unknown outcome',r=>{r.execution_recovery.state='unknown';}],
 ['unknown receipt field',r=>{r.execution_recovery.extra='not authoritative';}],
 ['missing formal receipt',r=>{delete r.execution_recovery;}],
])test('not-submitted recovery rejects '+name+' and keeps original queued editing',async()=>{
 const h=await editHarness();h.failAction('Text says not_submitted. Original request_id=controlled-lost-request; text is not proof');h.event('pointerdown',10,10);h.event('pointerup',18,19);await h.settle();const before=copy(h.inspect().queuedEdits);unsubmittedRecoveryReply(h,'controlled-lost-request',change);await h.click('recover');await h.settle();assert.equal(h.inspect().autoFailed,true);assert.deepEqual(h.inspect().queuedEdits,before);assert.equal(h.calls.filter(c=>c.action==='edit').length,1);assert.equal(h.inspect().state.object.object_id,viewId);
});

test('saving a mark advances the visible identity even when a separate Agent result remains queued',async()=>{
 const initial=annotated();initial.pending_result={object_id:'d'.repeat(32),request_id:'agent-result'};
 const h=await harness(initial);h.$('existing').value='line-a';h.$('existing').onchange();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();
 const committed=annotated();committed.object.object_id='c'.repeat(32);committed.pending_result=copy(initial.pending_result);committed.object.annotations[0].anchor.coordinates=[38,31,60,52];h.actionResult(committed);await h.click('save-mark');
 assert.equal(h.inspect().state.object.object_id,committed.object.object_id);assert.equal(h.inspect().editCoordinates,null);
 assert.equal(h.inspect().state.pending_result.object_id,'d'.repeat(32));assert.equal(h.$('pending-result').hidden,false);
 assert.equal(h.draftCalls.at(-1).expected_object_id,committed.object.object_id);
});

test('measurement summary prefers valid physical lengths and never prints null as a distance',async()=>{
 const f=annotated(),anchor=f.object.annotations[0].anchor,bound={kind:'measure',object_id:'e'.repeat(32),parent_object_id:viewId,annotation_id:'line-a',coordinate_space:anchor.coordinate_space,points:[anchor.coordinates.slice(0,2),anchor.coordinates.slice(2)]};f.last_operation={...bound,physical_distance:2.5,physical_unit:'nm',distance_pixels:10};
 const h=await harness(f);selectLine(h,'line-a');h.flush();assert.match(h.$('measurement-summary').textContent,/2.5 nm/);
 f.last_operation={...bound,physical_distance:null,period:null,d_spacing:null,distance_pixels:10};h.setServer(f);await h.click('reload');selectLine(h,'line-a');h.flush();
 assert.match(h.$('measurement-summary').textContent,/10 px/);assert.doesNotMatch(h.$('measurement-summary').textContent,/null/);
 f.last_operation={...bound,physical_distance:null,period:2.5,period_unit:'nm',d_spacing:2.5,d_spacing_unit:'nm',distance_pixels:10};h.setServer(f);await h.click('reload');selectLine(h,'line-a');h.flush();
 assert.match(h.$('measurement-summary').textContent,/晶面间距.*2.5 nm/);
});

test('reciprocal calibration form uses the current domain and signed scale, not a real-space default',async()=>{
 const f=fixture();f.tools=[{name:'image_calibrate'}];f.object.xy_calibration={status:'active',scope:'image',coordinate_domain:'reciprocal_space',xy_scale:{x:.2,y:-.4,unit:'1/nm'}};
 const h=await harness(f);assert.equal(Number(h.$('scale-x').value),.2);assert.equal(Number(h.$('scale-y').value),-.4);assert.equal(h.$('unit').value,'1/nm');assert.equal(h.$('scope').value,'image');
 h.$('source').value='Explicit synthetic calibration correction';await h.click('calibrate');
 assert.equal(h.calls.at(-1).params.coordinate_domain,'reciprocal_space');assert.deepEqual(h.calls.at(-1).params.xy_scale,{x:.2,y:-.4,unit:'1/nm'});
});

function knownLengthFixture(){const f=fixture();f.tools=[{name:'image_calibrate'}];f.frame_identity={frame_object_id:sourceId,frame_index:0};return f;}
test('known length dialog open and cancel retain line, camera, history and science; shortcuts do not leak',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect(),calls=h.calls.length;
 assert.equal(h.$('known-length-entry').hidden,false);assert.equal(h.$('known-length-entry').disabled,false);await h.click('known-length-entry');assert.equal(h.$('known-length-dialog').open,true);assert.equal(h.calls.length,calls);h.key('r');h.key('Delete');h.key('s',{ctrlKey:true});assert.deepEqual(h.inspect().draft,before.draft);assert.equal((await h.nativeAction('fft')).ok,false);await h.click('known-length-close');assert.equal(h.$('known-length-dialog').open,false);assert.deepEqual(h.inspect().draft,before.draft);assert.deepEqual(h.inspect().view,before.view);assert.equal(h.inspect().undoCount,before.undoCount);assert.equal(h.calls.length,calls);
});
test('known length requires an explicit isotropic assumption before the existing calibration action',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect();await h.click('known-length-entry');assert.equal(h.$('known-length-isotropic').checked,false);h.$('known-length-value').value=5;await h.click('known-length-apply');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,0);assert.match(h.$('known-length-status').textContent,/确认相同 X\/Y/);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.$('known-length-dialog').open,true);
 h.$('known-length-isotropic').checked=true;await h.click('known-length-apply');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);
});
test('known length applies exact source endpoint scale through existing calibration action only',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect(),pixels=Math.hypot(before.draft.coordinates[2]-before.draft.coordinates[0],before.draft.coordinates[3]-before.draft.coordinates[1]);await h.click('known-length-entry');h.$('known-length-value').value=5;h.$('known-length-unit').value='nm';h.$('known-length-isotropic').checked=true;h.$('known-length-note').value='Public synthetic test ruler';await h.click('known-length-apply');const call=h.calls.find(c=>c.action==='calibrate');assert.ok(call);assert.equal(call.params.scope,'image');assert.equal(call.params.xy_scale.x,5/pixels);assert.equal(call.params.xy_scale.y,5/pixels);assert.deepEqual(JSON.parse(call.params.source_text).endpoints_source_pixels,before.draft.coordinates);assert.equal(h.calls.filter(c=>['measure','fft','mark'].includes(c.action)).length,0);assert.equal(h.$('known-length-dialog').open,false);
});
test('known length invalid form and dirty edits never submit or clear the selected line',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect();await h.click('known-length-entry');for(const value of ['',0,-1,'NaN']){h.$('known-length-value').value=value;h.$('known-length-isotropic').checked=true;await h.click('known-length-apply');}h.$('known-length-value').value=5;h.$('known-length-isotropic').checked=false;await h.click('known-length-apply');h.$('known-length-isotropic').checked=true;h.$('gamma').value='1.2';h.$('gamma').oninput();await h.click('known-length-apply');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,0);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.inspect().dirty,true);assert.equal(h.$('known-length-dialog').open,true);
});
test('known length revalidates after draft delivery and refuses later local editing without scientific writes',async()=>{
 const h=await harness(knownLengthFixture());let release;h.delayDraft(new Promise(resolve=>release=resolve));h.draw('line');await h.click('known-length-entry');h.$('known-length-value').value=5;h.$('known-length-isotropic').checked=true;const revision=h.inspect().draftRevision,applying=h.click('known-length-apply');h.$('roi-reason').value='A later edit must remain';h.$('roi-reason').oninput();assert.equal(h.inspect().dirty,true);release();await applying;assert.equal(h.calls.filter(c=>c.action==='calibrate').length,0);assert.match(h.$('message').textContent,/改变|未提交/);assert.equal(h.$('roi-reason').value,'A later edit must remain');
});
test('known length unknown dispatch survives closing and reopening; it is never automatically replayed',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();await h.click('known-length-entry');h.$('known-length-value').value=5;h.$('known-length-isotropic').checked=true;h.failAction('Lost response. Original request_id=scale-original; query it');await h.click('known-length-apply');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);await h.click('known-length-apply');await h.click('known-length-close');await h.click('known-length-entry');assert.equal(h.$('known-length-dialog').open,false);assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);assert.match(h.$('message').textContent,/原请求/);
 unsubmittedRecoveryReply(h,'scale-original');await h.click('recover');assert.equal(h.calls.at(-1).action,'recover');assert.equal(h.calls.at(-1).params.request_id,'scale-original');await h.click('known-length-entry');assert.equal(h.$('known-length-dialog').open,true);assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);
});
test('known length lost response with no ID binds only its own readback and blocks advanced replacement',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();await h.click('known-length-entry');h.$('known-length-value').value=5;h.$('known-length-isotropic').checked=true;const revision=h.inspect().draftRevision;h.failAction('Controlled network response lost, no request identity');await h.click('known-length-apply');const submitted=h.calls.at(-1),input={source_view_object_id:viewId,draft_revision:revision,parameters:submitted.params};await h.click('known-length-close');await h.click('calibrate');await h.click('withdraw');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);
 const before=h.calls.length;await h.click('recover');assert.equal(h.calls.length,before,'unrelated legacy last operation is not queried');const saved=h.server();saved.last_operation={tool:'image_calibrate',state:'completed',request_id:'own-unknown-scale',calibration_input:copy(input)};h.setServer(saved);unsubmittedRecoveryReply(h,'own-unknown-scale');await h.click('recover');assert.equal(h.calls.at(-1).action,'recover');assert.equal(h.calls.at(-1).params.request_id,'own-unknown-scale');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,1);await h.click('known-length-entry');assert.equal(h.$('known-length-dialog').open,true);
});

test('dragging an independently positioned label saves presentation only and preserves the confirmed scientific anchor',async()=>{
 const f=fixture();f.object.annotations=[{annotation_id:'indexed-peak',kind:'point',text:'(1 -1 0)',color:'white',status:'user_confirmed',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[60,52]},presentation:{category:'A',label:{text:'g₁',offset:[15,12],pinned:true}}}];
 const h=await harness(f),original=copy(f.object.annotations[0]);h.$('mode').value='select';h.flush();
 h.event('pointerdown',57,54);assert.equal(h.inspect().drag.kind,'label');h.event('pointermove',67,62);h.flush();
 assert.deepEqual(h.inspect().state.object.annotations[0].anchor,original.anchor);assert.equal(h.calls.length,0);
 h.event('pointerup',67,62);h.flush();await h.settle();
 assert.equal(h.calls.length,1);const update=h.calls[0].params.updates[0];assert.deepEqual(Object.keys(update).sort(),['annotation_id','presentation','presentation_replace']);assert.equal(update.presentation_replace,true);
 assert.deepEqual(update.presentation.label.offset,[25,20]);assert.equal(update.presentation.label.pinned,true);
 const saved=h.server().object.annotations[0];assert.deepEqual(saved.anchor,original.anchor);assert.equal(saved.status,'user_confirmed');assert.equal(saved.text,original.text);assert.equal(saved.presentation.label.text,original.presentation.label.text);
});

test('moving a measured endpoint hides its stale numeric label until a new measurement record supplies valid units',async()=>{
 for(const result of [{object_id:'new-distance-record',physical_distance:3.2,physical_unit:'nm'},{object_id:'pixel-only-record',physical_distance:null,physical_unit:null,distance_pixels:30}]){
  const f=annotated();f.object.annotations[0].status='user_confirmed';f.object.annotations[0].text='d = 2.5 nm';f.object.annotations[0].presentation={label:{text:'d = 2.5 nm',offset:[40,5],pinned:true,visible:true,measurement_object_id:'old-distance-record',measurement_kind:'distance'}};
  const h=await harness(f);let measured;h.delayMeasurement(new Promise(resolve=>{measured=resolve;}));h.measureResponse(result);
  h.$('existing').value='line-a';h.$('existing').onchange();h.event('pointerdown',10,10);h.event('pointerup',18,19);h.flush();await h.settle();
  const moved=h.server().object.annotations[0];assert.deepEqual(moved.anchor.coordinates,[38,31,60,52]);assert.equal(moved.status,'user_confirmed');assert.equal(moved.presentation.label.visible,false);assert.equal(moved.presentation.label.measurement_object_id,'old-distance-record');
  assert.doesNotMatch(h.$('annotation-layer').innerHTML,/data-part="label"/);
  assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].status,undefined);assert.equal(h.calls[1].action,'measure');assert.deepEqual(h.calls[1].params.selection.coordinates,[38,31,60,52]);
  measured();await h.settle();const saved=h.server().object.annotations[0];assert.equal(saved.status,'user_confirmed');assert.deepEqual(saved.anchor.coordinates,[38,31,60,52]);
  if(result.physical_unit){assert.equal(h.calls.length,3);assert.equal(saved.presentation.label.visible,true);assert.equal(saved.presentation.label.measurement_object_id,'new-distance-record');assert.equal(saved.presentation.label.text,'d = 3.2 nm');assert.match(saved.note,/new-distance-record/);}
  else {assert.equal(h.calls.length,2);assert.equal(saved.presentation.label.visible,false);assert.equal(saved.presentation.label.measurement_object_id,'old-distance-record');assert.match(h.$('message').textContent,/没有可信物理单位/);}
 }
});

test('figure mode locks scientific geometry and new selections while leaving the original anchor available',async()=>{
 const f=annotated();f.object.annotations[0].presentation={label:{visible:false}};const h=await harness(f);await h.click('figure-mode');assert.equal(h.$('figure-mode').textContent,'出图模式');
 h.$('mode').value='select';h.event('pointerdown',10,10);h.event('pointermove',18,19);h.event('pointerup',18,19);h.flush();await h.settle();
 assert.equal(h.inspect().drag,null);assert.equal(h.inspect().editCoordinates,null);assert.equal(h.calls.length,0);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[30,22,60,52]);
 h.$('mode').value='rectangle';h.event('pointerdown',80,60);h.event('pointermove',110,80);h.event('pointerup',110,80);h.flush();await h.settle();
 assert.equal(h.inspect().draft,null);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);assert.doesNotMatch(h.$('annotation-layer').innerHTML,/data-part="handles"/);
});

function twoMeasuredLines(){const f=fixture();f.object.annotations=[['A',[25,30,75,30],'1'],['B',[21,70,146,70],'2.5']].map(([annotation_id,coordinates,value])=>({annotation_id,kind:'line',text:`d = ${value} nm`,color:'white',status:'user_confirmed',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates},presentation:{label:{text:`d = ${value} nm`,offset:[8,20],visible:true,measurement_object_id:annotation_id.toLowerCase().repeat(32),measurement_kind:'distance'}}}));return f;}
function selectLine(h,id){h.$('existing').value=id;h.$('existing').onchange();}
function measuredFromSelection(body){const c=body.params.selection.coordinates;return {object_id:(c[1]===30?'c':'d').repeat(32),physical_distance:Math.hypot(c[2]-c[0],c[3]-c[1])*.02,physical_unit:'nm'};}
test('P0: saving A then selecting B remeasures saved A, never the global B selection',async()=>{
 const f=twoMeasuredLines(),h=await harness(f),originalB=copy(f.object.annotations[1]);let release;h.delayAction(new Promise(r=>{release=r;}));h.measureResponse(measuredFromSelection);
 selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();assert.equal(h.calls[0].action,'edit');
 selectLine(h,'B');h.event('pointerdown',126,58);h.event('pointerup',126,58);h.flush();assert.deepEqual(h.inspect().draft.coordinates,originalB.anchor.coordinates);
 release();await h.settle();const saved=h.server().object.annotations;
 assert.deepEqual(h.calls.find(c=>c.action==='measure').params.selection.coordinates,[25,30,85,30]);
 assert.equal(saved[0].presentation.label.text,'d = 1.2 nm');assert.deepEqual(saved[1],originalB);assert.deepEqual(h.inspect().draft.coordinates,originalB.anchor.coordinates);
});

test('P0: a delayed measurement cannot write an older A revision after A moves again',async()=>{
 const h=await harness(twoMeasuredLines());let release;h.delayMeasurement(new Promise(r=>{release=r;}));h.measureResponse(measuredFromSelection);
 selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();assert.equal(h.calls.filter(c=>c.action==='measure').length,1);
 h.event('pointerdown',65,18);h.event('pointerup',75,18);h.flush();await h.settle();assert.equal(h.server().object.annotations[0].presentation.label.visible,false);
 release();await h.finish();const mark=h.server().object.annotations[0];assert.equal(h.inspect().autoFailed,false,JSON.stringify({calls:h.calls,ui:h.inspect(),message:h.$('message').textContent}));assert.equal(h.inspect().busy,false,JSON.stringify({calls:h.calls,queue:h.inspect().queuedEdits,message:h.$('message').textContent}));assert.deepEqual(mark.anchor.coordinates,[25,30,95,30]);assert.equal(mark.presentation.label.text,'d = 1.4 nm');assert.equal(mark.status,'user_confirmed');
 assert.deepEqual(h.calls.filter(c=>c.action==='measure').map(c=>c.params.selection.coordinates),[[25,30,85,30],[25,30,95,30]]);
 assert.ok(!h.calls.some(c=>c.action==='edit'&&c.params.updates.some(u=>u.text==='d = 1.2 nm')),'stale numeric result must never be persisted');
});

test('P0: consecutive A/B edits each remeasure their own saved anchor; label drag keeps that measurement ID',async()=>{
 const h=await harness(twoMeasuredLines());let release;h.delayMeasurement(new Promise(r=>{release=r;}));h.measureResponse(measuredFromSelection);
 selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();
 selectLine(h,'B');h.event('pointerdown',1,58);h.event('pointerup',11,58);h.flush();release();await h.finish();
 const [a,b]=h.server().object.annotations;assert.equal(a.presentation.label.text,'d = 1.2 nm');assert.equal(b.presentation.label.text,'d = 2.3 nm');assert.deepEqual(b.anchor.coordinates,[31,70,146,70]);
 assert.deepEqual(h.calls.filter(c=>c.action==='measure').map(c=>c.params.selection.coordinates),[[25,30,85,30],[31,70,146,70]]);
 const count=h.calls.filter(c=>c.action==='measure').length,id=a.presentation.label.measurement_object_id,anchor=copy(a.anchor);
 h.$('mode').value='select';h.event('pointerdown',20,45);h.event('pointerup',30,49);h.flush();await h.finish();
 const again=h.server().object.annotations[0];assert.deepEqual(again.anchor,anchor);assert.equal(again.presentation.label.measurement_object_id,id);assert.equal(h.calls.filter(c=>c.action==='measure').length,count);
});

test('P0: unknown measurement response retains drafts and only queries its original request on recovery',async()=>{
 const h=await harness(twoMeasuredLines());let release;h.delayMeasurement(new Promise(r=>{release=r;}));h.measureResponse(measuredFromSelection);
 selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();
 selectLine(h,'B');h.event('pointerdown',1,58);h.event('pointerup',11,58);h.flush();h.failAction('Synthetic response lost. Original request_id=measure-original-42; query it');release();await h.settle();
 assert.equal(h.inspect().autoFailed,true);assert.equal(h.inspect().dirty,true);assert.equal(h.server().object.annotations[0].presentation.label.visible,false);const requests=h.calls.length;
 await h.settle();assert.equal(h.calls.length,requests,'unknown measurement is never automatically replayed');
 h.recoverResponse({kind:'measure',request_id:'measure-original-42',object_id:'e'.repeat(32),coordinate_space:'source_pixels',points:[[25,30],[85,30]],physical_distance:1.2,physical_unit:'nm'});
 await h.click('recover');await h.finish();assert.equal(h.calls.find(c=>c.action==='recover').params.request_id,'measure-original-42');assert.equal(h.inspect().autoFailed,false);
 assert.equal(h.server().object.annotations[0].presentation.label.text,'d = 1.2 nm');assert.equal(h.server().object.annotations[1].presentation.label.text,'d = 2.3 nm');assert.equal(h.calls.filter(c=>c.action==='measure'&&c.params.selection.coordinates[1]===30).length,1);
});
test('not-submitted recovery does not invent a measurement or drain another mark edit',async()=>{
 const h=await harness(twoMeasuredLines());let release;h.delayMeasurement(new Promise(resolve=>{release=resolve;}));h.measureResponse(measuredFromSelection);selectLine(h,'A');h.event('pointerdown',55,18);h.event('pointerup',65,18);h.flush();await h.settle();selectLine(h,'B');h.event('pointerdown',1,58);h.event('pointerup',11,58);h.failAction('Original request_id=measure-original-42; query original');release();await h.settle();assert.equal(h.inspect().autoFailed,true);const queued=copy(h.inspect().queuedEdits),count=h.calls.filter(c=>c.action==='measure').length,draft=copy(h.inspect().draft);unsubmittedRecoveryReply(h,'measure-original-42');await h.click('recover');await h.settle();
 assert.equal(h.inspect().autoFailed,false);assert.deepEqual(h.inspect().queuedEdits,queued);assert.deepEqual(h.inspect().draft,draft);assert.equal(h.calls.filter(c=>c.action==='measure').length,count);assert.equal(h.inspect().state.last_operation.state,'not_submitted');assert.notEqual(h.inspect().state.last_operation.kind,'measure');assert.equal(h.server().object.annotations[0].presentation.label.visible,false);assert.match(h.$('message').textContent,/未提交.*保留/);
});

function figureImportFixture(){
 const saved=annotated();saved.object.display={gamma:1,display_range:[0,255],max_size:128,upscale:false,interpolation:'nearest',scale_bar:false};
 saved.object.annotations[0].status='user_confirmed';saved.object.annotations[0].presentation={marker_shape:'circle',label:{offset:[8,-8],text:'saved label',measurement_object_id:'e'.repeat(32),measurement_kind:'distance'}};
 const recipe=figureExport.makeFigureRecipe(saved,{preset:'real-space',mode:'figure',columns:'single',fontPt:8,layers:{experimental:true,simulation_A:false,simulation_B:false},legend:false,scaleBar:false,letter:'a'}),current=copy(saved);
 current.object.display.gamma=2;current.object.display.display_range=[20,220];current.object.annotations[0].presentation={marker_shape:'diamond',label:{offset:[28,18],text:'later label'}};
 const restored=copy(current);restored.object.object_id='c'.repeat(32);restored.object.display=copy(saved.object.display);restored.render_base_id=restored.object.object_id;
 return {saved,current,restored,recipe};
}

test('P0: paste and file imports await restored display before saving exact presentation replacements',async()=>{
 for(const route of ['paste','file']){
  const {saved,current,restored,recipe}=figureImportFixture(),h=await harness(current);let release;h.delayAction(new Promise(resolve=>{release=resolve;}));h.actionResult(restored);
  const text=JSON.stringify(recipe);let imported;
  if(route==='paste'){h.$('recipe-text').value=text;imported=h.click('load-recipe-text');}
  else{h.$('import-figure').files=[{size:text.length,text:async()=>text}];imported=h.$('import-figure').onchange();}
  await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'restore-figure-display');assert.deepEqual(h.calls[0].params.recipe,recipe);assert.equal(h.inspect().queuedEdits.length,0);assert.deepEqual(h.server().object.annotations[0].presentation,current.object.annotations[0].presentation);
  release();await imported;await h.finish();
  const edit=h.calls.find(c=>c.action==='edit');assert.ok(edit,'presentation saves only after display adoption');assert.equal(edit.expected_object_id,restored.object.object_id);assert.equal(edit.params.updates[0].presentation_replace,true);assert.deepEqual(edit.params.updates[0].presentation,saved.object.annotations[0].presentation);
  assert.equal(h.inspect().state.object.display.gamma,1);assert.deepEqual(h.inspect().state.object.display.display_range,[0,255]);assert.deepEqual(h.server().object.annotations[0].anchor,saved.object.annotations[0].anchor);assert.equal(h.server().object.annotations[0].status,'user_confirmed');assert.equal(h.server().object.annotations[0].presentation.label.measurement_object_id,'e'.repeat(32));assert.equal(h.$('figure-mode').textContent,'出图模式');assert.match(h.$('figure-export-status').textContent,/已恢复底图显示/);
 }
});

test('P0: a local display draft arriving during figure restoration remains intact and blocks label replay',async()=>{
 const {current,restored,recipe}=figureImportFixture(),h=await harness(current);let release;h.delayAction(new Promise(resolve=>{release=resolve;}));h.actionResult(restored);h.$('recipe-text').value=JSON.stringify(recipe);
 const imported=h.click('load-recipe-text');await h.settle();assert.equal(h.calls[0].action,'restore-figure-display');
 h.$('gamma').value='.7';h.$('gamma').oninput();h.flush();const revision=h.inspect().draftRevision;
 release();await imported;await h.finish();
 assert.equal(h.calls.length,1);assert.equal(h.inspect().state.object.object_id,current.object.object_id);assert.equal(h.inspect().pending.object.object_id,restored.object.object_id);assert.equal(h.inspect().draftRevision,revision);assert.equal(Number(h.$('gamma').value),.7);assert.equal(h.inspect().dirty,true);assert.equal(h.inspect().queuedEdits.length,0);assert.deepEqual(h.inspect().state.object.annotations[0].presentation,current.object.annotations[0].presentation);assert.equal(h.$('figure-mode').textContent,'分析模式');assert.match(h.$('figure-export-status').textContent,/尚未安全接续/);
});

test('P0: a provider pending display result cannot apply imported labels or figure preferences',async()=>{
 const {current,restored,recipe}=figureImportFixture(),h=await harness(current),queued=copy(current);queued.pending_result={object_id:restored.object.object_id,request_id:'display-restore-original',reason:'unsaved_draft'};h.actionResult(queued);h.$('recipe-text').value=JSON.stringify(recipe);
 await h.click('load-recipe-text');await h.finish();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'restore-figure-display');assert.equal(h.inspect().state.object.object_id,current.object.object_id);assert.equal(h.inspect().state.pending_result.request_id,'display-restore-original');assert.equal(h.$('pending-result').hidden,false);assert.equal(h.inspect().queuedEdits.length,0);assert.equal(Number(h.$('gamma').value),2);assert.deepEqual(h.inspect().state.object.annotations[0].presentation,current.object.annotations[0].presentation);assert.equal(h.$('figure-mode').textContent,'分析模式');assert.match(h.$('figure-export-status').textContent,/尚未安全接续/);
});


test('P0: recipe layout batch refreshes the selected inspector even when another mark is first',async()=>{
 const {saved,current,restored}=figureImportFixture();
 for(const s of [saved,current,restored])s.object.annotations.push({...copy(s.object.annotations[0]),annotation_id:'line-b'});
 saved.object.annotations[1].presentation.label.font_size=12;current.object.annotations[1].presentation.label.font_size=16;restored.object.annotations[1].presentation.label.font_size=16;
 const recipe=figureExport.makeFigureRecipe(saved,{preset:'real-space',mode:'figure',layers:{experimental:true},fontPt:8}),h=await harness(current);
 h.$('existing').value='line-b';h.$('existing').onchange();assert.equal(h.$('label-size').value,16);
 h.actionResult(restored);h.$('recipe-text').value=JSON.stringify(recipe);await h.click('load-recipe-text');await h.finish();
 assert.ok(h.calls.some(c=>c.action==='edit-layout'));assert.equal(h.$('label-size').value,12);assert.equal(h.$('marker-shape').value,'circle');assert.deepEqual(h.server().object.annotations[1].anchor,saved.object.annotations[1].anchor);
});

test('pointer probe uses the exact source coordinate request and creates no scientific action',async()=>{
 const h=await harness();h.event('pointermove',25,26);await h.flushProbes();assert.equal(h.probeCalls.length,0,'closed numerical inspector performs no backend read');h.$('numeric-data').open=true;h.event('pointermove',25,26);h.event('pointermove',30,28);assert.equal(h.probeCalls.length,0);await h.flushProbes();assert.equal(h.probeCalls.length,1);assert.deepEqual(h.probeCalls[0].coordinates,[50,40]);assert.equal(h.probeCalls[0].source_object_id,sourceId);assert.equal(h.probeCalls[0].component,'raw');assert.equal(h.calls.length,0);assert.match(h.$('probe-value').textContent,/原始数值 17/);h.event('pointermove',40,38);h.event('pointerleave');await h.flushProbes();assert.equal(h.probeCalls.length,1);assert.match(h.$('probe-value').textContent,/尚未读取/);
});

test('historical moved or missing marks expose the same explicit jump requested by selection',async()=>{
 for(const missing of [false,true]){
  const initial=annotated(),saved=copy(initial),oldId='e'.repeat(32),currentId='f'.repeat(32),savedView='d'.repeat(32);
  saved.object.object_id=savedView;saved.object.annotations[0].anchor.coordinates=[30,22,55,50];
  if(missing)initial.object.annotations=[];
  const old={object_id:oldId,kind:'measure',annotation_id:'line-a',name:'old A',status:'historical',points:[[30,22],[55,50]],coordinate_space:'source_pixels',input_object_id:savedView,same_grid:true,visible_in_current_view:true,annotation_matches_current:false};
  const current={...copy(old),object_id:currentId,name:'current A',status:'current',points:[[30,22],[60,52]],input_object_id:viewId,annotation_matches_current:!missing};
  initial.measurement_entries=[old,current];const h=await harness(initial);await h.settle();
  h.$('measurement-history').checked=true;h.$('measurement-history').onchange();
  const row=id=>h.$('measurement-rows').children.find(value=>value.dataset.measurementId===id);
  row(oldId).onclick();await h.settle();
  assert.match(h.$('message').textContent,/跳到结果原视图/);
  assert.equal(h.$('measurement-jump').hidden,false,missing?'missing annotation must allow original-view navigation':'moved annotation must allow original-view navigation');
  assert.equal(h.calls.length,0,'viewing the old result cannot remeasure or switch views');
  assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().state.object.annotations,initial.object.annotations);
  const restored=copy(saved);restored.measurement_entries=[{...copy(old),annotation_matches_current:true},{...copy(current),annotation_matches_current:false}];
  h.actionResult(restored);await h.click('measurement-jump');await h.settle();
  assert.deepEqual(h.calls.map(value=>value.action),['measurement-jump']);assert.equal(h.calls[0].params.measurement_object_id,oldId);
  assert.equal(h.inspect().state.object.object_id,savedView);assert.deepEqual(h.inspect().state.object.annotations,saved.object.annotations);
  assert.equal(row(oldId).attributes['aria-selected'],'true','the old row remains selected, not the newer measurement of that annotation');
  assert.equal(h.$('measurement-jump').hidden,true,'the exact original mark now matches');
  assert.deepEqual(h.server().measurement_entries.map(value=>({object_id:value.object_id,points:value.points})),initial.measurement_entries.map(value=>({object_id:value.object_id,points:value.points})));
 }
 for(const flags of [{same_grid:true,visible_in_current_view:true,annotation_matches_current:true},{same_grid:false,visible_in_current_view:false,annotation_matches_current:false},{same_grid:true,visible_in_current_view:false,annotation_matches_current:true}]){
  const initial=annotated();initial.measurement_entries=[{object_id:'e'.repeat(32),kind:'measure',annotation_id:'line-a',status:'current',points:[[30,22],[60,52]],coordinate_space:'source_pixels',...flags}];
  const h=await harness(initial);await h.settle();h.$('measurement-rows').children[0].onclick();await h.settle();
  assert.equal(h.$('measurement-jump').hidden,!requiresMeasurementJump(initial.measurement_entries[0]));assert.equal(h.calls.length,0);
 }
 assert.equal(requiresMeasurementJump(null),false);
});


// Human workflow regressions: actual app handlers with this file's existing DOM/API shim.
function humanPointFixture(){const s=fixture();s.object.annotations=[{annotation_id:'human-A',kind:'point',text:'A',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[60,50]}}];return s;}
test('human workflow: choosing a mark never leaves a sticky edit mode; blank drag cannot move it',async()=>{
 const h=await harness(humanPointFixture());h.$('mode').value='select';h.event('pointerdown',40,38);h.event('pointerup',40,38);await h.finish();
 assert.equal(h.$('mode').value,'select');const before=copy(h.server().object.annotations[0].anchor);
 h.event('pointerdown',90,70);h.event('pointermove',105,85);h.event('pointerup',105,85);await h.finish();
 assert.equal(h.inspect().draft.kind,'rectangle');assert.deepEqual(h.server().object.annotations[0].anchor,before);assert.equal(h.calls.filter(c=>c.action==='edit').length,0);
 const temporary=copy(h.inspect().draft);h.event('pointerdown',100,75);h.event('pointerup',100,75);await h.finish();assert.deepEqual(h.inspect().draft,temporary,'clicking the temporary ROI keeps it available for the new move/resize interaction');assert.deepEqual(h.server().object.annotations[0].anchor,before);assert.equal(h.calls.filter(c=>c.action==='edit'||c.action==='mark').length,0);
 h.event('pointerdown',5,80);h.event('pointerup',5,80);await h.finish();assert.equal(h.inspect().draft,null,'a click on actual blank canvas still clears the temporary selection');assert.deepEqual(h.server().object.annotations[0].anchor,before);assert.equal(h.calls.filter(c=>c.action==='edit'||c.action==='mark').length,0);
});
test('human workflow: undo newer Gamma before older science geometry; redo follows the same chronological order',async()=>{
 const h=await harness(humanPointFixture());h.$('mode').value='select';h.event('pointerdown',40,38);h.event('pointerup',50,38);await h.finish();
 const moved=copy(h.server().object.annotations[0].anchor.coordinates);assert.deepEqual(moved,[70,50]);
 h.$('gamma').value='2';h.$('gamma').oninput();await h.click('undo');await h.finish();
 assert.equal(Number(h.$('gamma').value),1);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,moved);
 await h.click('undo');await h.finish();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[60,50]);
 await h.click('redo');await h.finish();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,moved);
 await h.click('redo');assert.equal(Number(h.$('gamma').value),2);
});
test('human workflow: a newer marker move is undone before an earlier unsaved Gamma change',async()=>{
 const h=await harness(humanPointFixture());h.$('gamma').value='2';h.$('gamma').oninput();h.$('mode').value='select';h.event('pointerdown',40,38);h.event('pointerup',50,38);await h.finish();
 await h.click('undo');await h.finish();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[60,50]);assert.equal(Number(h.$('gamma').value),2);
 await h.click('undo');assert.equal(Number(h.$('gamma').value),1);
});
test('human workflow: a rectangle measurement is refused before creating a scientific mark',async()=>{
 const h=await harness();h.draw('rectangle');await h.click('measure');assert.equal(h.calls.length,0);assert.equal(h.server().object.annotations.length,0);assert.match(h.$('message').textContent,/线段|ROI/);
});
test('human workflow: saved-view back opens the stored object and never resubmits FFT',async()=>{
 const first=fixture(),h=await harness(first);h.draw('rectangle');const fft=copy(first);fft.object.object_id='c'.repeat(32);fft.object.kind='fft';fft.object.panels=[{domain:'frequency',source_object_id:'d'.repeat(32),fft_shape_yx:[96,128],image_rect_xyxy:[0,0,128,96]}];h.actionResult(fft);await h.click('fft');
 assert.equal(h.$('view-back').disabled,false);h.actionResult(first);await h.click('view-back');assert.equal(h.calls.at(-1).action,'show');assert.equal(h.calls.at(-1).params.object_id,viewId);assert.equal(h.calls.filter(c=>c.action==='fft').length,1);assert.equal(h.inspect().state.object.object_id,viewId);
});
test('directly reopened ROI explicitly requests a fresh full-frame display instead of claiming a saved recipe',async()=>{
 const initial=fixture();initial.frame_identity={frame_object_id:sourceId,frame_index:0};const h=await harness(initial);
 assert.equal(h.$('view-current').textContent,'空间图');assert.equal(h.$('view-original').textContent,'全帧（新显示）');assert.match(h.$('view-original').title,/没有已保存/);
 const full=copy(initial);full.object.object_id='c'.repeat(32);full.object.panels[0].source_rect_xyxy=[0,0,128,96];h.actionResult(full);await h.click('view-original');
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'show');assert.deepEqual(h.calls[0].params,{object_id:sourceId,source_view:true});assert.match(h.$('message').textContent,/未恢复未知的旧显示配方/);assert.equal(h.$('view-original').disabled,true);
});

function returnableFft(){
 const value=fixture();value.object.object_id='c'.repeat(32);value.object.kind='fft';value.object.panels=[{domain:'frequency',source_object_id:'d'.repeat(32),fft_shape_yx:[96,128],image_rect_xyxy:[0,0,128,96]}];value.frame_identity={frame_object_id:sourceId,frame_index:0};value.state_revision=6;
 value.spatial_return={version:1,status:'ready',view_object_id:viewId,frame_object_id:sourceId};return value;
}
test('directly reopened FFT returns through the validated server reference without replaying FFT or preview',async()=>{
 const h=await harness(returnableFft());assert.equal(h.$('view-back').disabled,true);assert.equal(h.$('return-spatial').hidden,false);assert.equal(h.$('return-spatial').disabled,false);
 const saved=fixture();saved.object.annotations=[{annotation_id:'saved-roi',kind:'rectangle',purpose:'roi_observation',text:'ROI 1',note:'saved reason',anchor:{kind:'rectangle',coordinate_space:'source_pixels',source_object_id:sourceId,coordinates:[24,16,80,64]}}];h.actionResult(saved);await h.click('return-spatial');
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'return-spatial');assert.equal(h.calls[0].expected_object_id,'c'.repeat(32));assert.deepEqual(h.calls[0].params,{});
 assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.inspect().state.object.annotations[0].note,'saved reason');assert.equal(h.$('return-spatial').hidden,true);assert.match(h.$('message').textContent,/已返回对应的保存空间观察/);
 assert.equal(h.$('view-back').disabled,false);assert.equal(h.calls.some(c=>['fft','preview'].includes(c.action)),false);
});
test('verified return with active FFT missing comparison reference keeps actual gates and conditional notice',async()=>{
 const f=relationUiFixture({fft:true});f.initial.spatial_return={version:1,status:'ready',view_object_id:viewId,frame_object_id:sourceId};
 const active=f.initial.window_collection.windows.find(entry=>entry.window_id===f.initial.window_collection.active_window_id);assert.equal(active.role,'fft');delete active.source_reference;
 const h=await harness(f.initial,{windowStates:f.windowStates,relationRead:emptyRelationRead});await h.finishWindows();
 assert.equal(h.$('return-spatial').disabled,false);assert.equal(h.$('compare-fft-source').disabled,true);
 const notice=h.$('roi-current').textContent+' '+elementText(h.$('roi-observations'));assert.match(notice,/来源返回关系已核对/);assert.match(notice,/按钮可用时/);assert.doesNotMatch(notice,/原图与 FFT 对照/);assert.equal(h.calls.length,0);
});
test('legacy or unqualified FFT shows why spatial return is unavailable and never guesses from a frame',async()=>{
 for(const code of ['no_saved_return','legacy_checkpoint_missing','different_fft','different_frame','target_unavailable']){
  const initial=returnableFft();initial.spatial_return={version:1,status:'unavailable',reason_code:code};const h=await harness(initial),before=h.inspect();
  assert.equal(h.$('return-spatial').disabled,true);assert.equal(h.$('spatial-return-status').hidden,false);assert.ok(h.$('spatial-return-status').textContent.length>10);
  await h.click('return-spatial');assert.equal(h.calls.length,0);assert.deepEqual(h.inspect(),before);
 }
});
test('spatial return keeps unsaved display and observation drafts and refuses pending results',async()=>{
 for(const draftKind of ['display','reason','pending']){
  const initial=returnableFft();if(draftKind==='pending')initial.pending_result={object_id:'e'.repeat(32),request_id:'pending-other-roi'};
  const h=await harness(initial);if(draftKind==='display'){h.$('gamma').value='1.8';h.$('gamma').oninput();}if(draftKind==='reason'){h.$('roi-reason').value='unsaved reason';h.$('roi-reason').oninput();}await h.settle();
  const before=h.inspect(),reason=h.$('roi-reason').value;assert.equal(h.$('return-spatial').disabled,true);await h.click('return-spatial');
  assert.equal(h.calls.length,0);assert.deepEqual(h.inspect(),before);assert.equal(h.$('roi-reason').value,reason);assert.match(h.$('message').textContent,/先保存或撤销草稿/);
 }
});
test('spatial return is blocked during a live gesture without consuming its coordinates',async()=>{
 const h=await harness(returnableFft());h.$('mode').value='point';h.event('pointerdown',40,35);h.event('pointermove',44,36);const before=h.inspect();await h.click('return-spatial');
 assert.equal(h.calls.length,0);assert.deepEqual(h.inspect(),before);assert.match(h.$('message').textContent,/结束手势/);
});
test('spatial return keeps an unresolved original request visible instead of replacing its recovery state',async()=>{
 const initial=returnableFft();initial.last_operation={state:'submitted',request_id:'unconfirmed-original'};const h=await harness(initial),before=h.inspect();
 assert.equal(h.$('return-spatial').disabled,true);assert.match(h.$('return-spatial').title,/先查询原请求/);await h.click('return-spatial');
 assert.equal(h.calls.length,0);assert.deepEqual(h.inspect(),before);assert.equal(h.inspect().state.last_operation.request_id,'unconfirmed-original');assert.match(h.$('message').textContent,/原请求尚未确认/);
});
test('spatial return does not claim the GUI switched when a newer selection arrived during PNG decoding',async()=>{
 const h=await harness(returnableFft());let release;h.delayDecode(new Promise(resolve=>release=resolve));h.actionResult(fixture());
 const returning=h.click('return-spatial');await h.settle();assert.equal(h.calls.length,1);h.draw('rectangle');const selection=copy(h.inspect().draft);
 release();await returning;await h.settle();
 assert.equal(h.server().object.object_id,viewId);assert.equal(h.inspect().state.object.object_id,'c'.repeat(32));assert.deepEqual(h.inspect().draft,selection);assert.equal(h.inspect().pending.object.object_id,viewId);
 assert.match(h.$('message').textContent,/空间目标已读回.*较新的编辑已保留.*等待明确接纳/);assert.doesNotMatch(h.$('message').textContent,/已返回对应/);assert.equal(h.calls.length,1);
});
test('spatial return qualification failure updates the button while preserving edits made during the lookup',async()=>{
 const initial=returnableFft(),h=await harness(initial);let release;h.delayAction(new Promise(resolve=>release=resolve));const returning=h.click('return-spatial');await h.settle();
 const unavailable=copy(initial);unavailable.state_revision=7;unavailable.spatial_return={version:1,status:'unavailable',reason_code:'target_unavailable'};h.setServer(unavailable);h.failAction('Spatial return unavailable: target_unavailable');
 h.$('gamma').value='1.8';h.$('gamma').oninput();release();await returning;await h.settle();
 assert.equal(h.inspect().state.object.object_id,initial.object.object_id);assert.equal(h.inspect().state.spatial_return.status,'unavailable');assert.equal(h.inspect().state.state_revision,7);assert.equal(Number(h.$('gamma').value),1.8);assert.equal(h.inspect().dirty,true);
 assert.equal(h.$('return-spatial').disabled,true);assert.match(h.$('spatial-return-status').textContent,/暂时无法读回/);assert.equal(h.calls.length,1);assert.ok(h.getCalls.includes('/api/state'));
});
test('spatial return qualification polling updates same-object navigation without clearing an observation draft',async()=>{
 const initial=returnableFft(),h=await harness(initial);h.$('roi-reason').value='Keep this newer reason';h.$('roi-reason').oninput();await h.settle();
 const unavailable=copy(h.server());unavailable.state_revision=7;unavailable.spatial_return={version:1,status:'unavailable',reason_code:'invalid_saved_preview'};h.setServer(unavailable);await h.poll();
 assert.equal(h.inspect().state.object.object_id,initial.object.object_id);assert.equal(h.inspect().state.spatial_return.status,'unavailable');assert.equal(h.inspect().state.state_revision,7);
 assert.equal(h.$('roi-reason').value,'Keep this newer reason');assert.equal(h.inspect().dirty,true);assert.match(h.$('spatial-return-status').textContent,/预览校验未通过/);assert.equal(h.calls.length,0);
});
test('spatial return labels its read-only wait separately from a scientific save',async()=>{
 const h=await harness(returnableFft());let release;h.delayAction(new Promise(resolve=>release=resolve));h.actionResult(fixture());const returning=h.click('return-spatial');await h.settle();
 assert.equal(h.$('autosave-status').textContent,'正在读取空间观察');assert.equal(h.$('draft-status').textContent,'正在读取空间观察');release();await returning;
 assert.match(h.$('message').textContent,/已返回对应/);assert.equal(h.calls.length,1);
});
test('narrow drawer bounds follow the actual viewport without moving camera, ROI or reason drafts',async()=>{
 const h=await harness();h.draw('rectangle');h.$('roi-reason').value='Keep the unsaved reason';h.$('roi-reason').oninput();h.$('gamma').value='1.8';h.$('gamma').oninput();await h.settle();
 const before=h.inspect(),counts=[h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length];for(const id of ['workbench','viewport','pending-result','view-navigation','measurement-content'])assert.ok(h.layoutObserved().includes(id));
 h.$('workbench').getBoundingClientRect=()=>({left:0,top:62,width:760,height:738});h.$('viewport').getBoundingClientRect=()=>({left:56,top:220,width:704,height:310});h.resizeLayout();
 for(const id of ['research-panel','properties-panel']){assert.equal(h.$(id).style.top,'158px');assert.equal(h.$(id).style.bottom,'270px');}
 h.$('viewport').getBoundingClientRect=()=>({left:56,top:260,width:704,height:250});h.resizeLayout();assert.equal(h.$('research-panel').style.top,'198px');assert.equal(h.$('research-panel').style.bottom,'290px');
 h.$('workbench').getBoundingClientRect=()=>({left:0,top:62,width:1200,height:738});h.resizeLayout();assert.equal(h.$('research-panel').style.top,'');assert.equal(h.$('properties-panel').style.bottom,'');
 assert.deepEqual(h.inspect(),before);assert.equal(h.$('roi-reason').value,'Keep the unsaved reason');assert.deepEqual([h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length],counts);
});
test('existing drawers stay mutually exclusive and expose their expanded state without discarding drafts',async()=>{
 const h=await harness();h.draw('rectangle');h.$('roi-reason').value='Keep reason across drawers';h.$('roi-reason').oninput();await h.settle();const selected=h.inspect().draft;
 await h.click('toggle-research');assert.equal(h.$('toggle-research').attributes['aria-expanded'],'true');assert.equal(h.$('toggle-properties').attributes['aria-expanded'],'false');
 await h.click('toggle-settings');assert.equal(h.$('research-panel').hidden,true);assert.equal(h.$('toggle-research').attributes['aria-expanded'],'false');assert.equal(h.$('toggle-properties').attributes['aria-expanded'],'true');assert.equal(h.$('toggle-settings').attributes['aria-expanded'],'true');
 h.$('settings-panel').open=false;h.$('settings-panel').listeners.toggle();assert.equal(h.$('toggle-settings').attributes['aria-expanded'],'false');
 await h.click('close-properties');assert.equal(h.$('toggle-properties').attributes['aria-expanded'],'false');await h.click('toggle-research');assert.equal(h.$('toggle-research').attributes['aria-expanded'],'true');
 assert.deepEqual(h.inspect().draft,selected);assert.equal(h.$('roi-reason').value,'Keep reason across drawers');assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,0);
});
test('expanded narrow results use the remaining height without replacing a manual height or moving the camera',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const before=h.inspect(),counts=[h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length];
 h.$('workbench').getBoundingClientRect=()=>({left:0,top:62,width:760,height:738});h.$('viewport').getBoundingClientRect=()=>({left:56,top:282.59375,width:704,height:160});h.$('measurement-workspace').open=true;h.$('measurement-workspace').getBoundingClientRect=()=>({left:56,top:568.59375,width:704,height:315.796875});h.$('measurement-content').getBoundingClientRect=()=>({left:56,top:604.390625,width:704,height:280});h.$('measurement-content').style.height='280px';h.resizeLayout();
 assert.equal(h.$('measurement-content').style.maxHeight,'195px');assert.equal(h.$('measurement-content').style.height,'280px');
 // More status text moves a minimum-height viewport without resizing it.
 h.$('viewport').getBoundingClientRect=()=>({left:56,top:310,width:704,height:160});h.$('measurement-workspace').getBoundingClientRect=()=>({left:56,top:596,width:704,height:315.796875});h.resizeLayout();assert.equal(h.$('research-panel').style.top,'248px');assert.equal(h.$('measurement-content').style.maxHeight,'168px');
 h.$('measurement-workspace').open=false;h.resizeLayout();assert.equal(h.$('measurement-content').style.maxHeight,'');h.$('measurement-workspace').open=true;h.$('workbench').getBoundingClientRect=()=>({left:0,top:62,width:1200,height:738});h.resizeLayout();assert.equal(h.$('measurement-content').style.maxHeight,'');
 assert.deepEqual(h.inspect(),before);assert.deepEqual([h.calls.length,h.draftCalls.length,h.getCalls.length,h.probeCalls.length],counts);
});
test('explicit pending-result discard clears the submitted observation draft intent and actually adopts the saved result',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};const h=await harness(initial);h.$('roi-reason').value='Draft authorized for discard';h.$('roi-reason').oninput();await h.settle();
 const target=fixture();target.object.object_id='c'.repeat(32);h.actionResult(target);await h.click('discard-draft');
 assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().state.object.object_id,target.object.object_id);assert.equal(h.$('pending-result').hidden,true);assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'accept-result');assert.match(h.$('message').textContent,/已查看保存版本/);
});
for(const button of ['discard-local','discard-draft'])for(const failure of ['state-read','image-decode'])test(`${button} retains unsaved reason and annotation fields when its ${failure} fails`,async()=>{
 const initial=annotated();if(button==='discard-draft')initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};
 const h=await harness(initial);h.$('existing').value='line-a';h.$('existing').onchange();h.$('mark-text').value='Keep this unsaved annotation';h.$('mark-text').oninput();h.$('roi-reason').value='Keep this observation reason';h.$('roi-reason').oninput();await h.settle();
 if(failure==='state-read')h.failStateRead();else h.failImageDecode();await h.click(button);
 assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.$('roi-reason').value,'Keep this observation reason');assert.equal(h.$('mark-text').value,'Keep this unsaved annotation');assert.equal(h.inspect().dirty,true);assert.deepEqual(h.calls,[]);assert.match(h.$('message').textContent,failure==='state-read'?/current-state read failure/:/image decode failure/);
 await h.click('save-mark');await h.finish();assert.equal(h.server().object.annotations[0].text,'Keep this unsaved annotation','failed read must preserve the field edit, not just its visible text');assert.equal(h.$('roi-reason').value,'Keep this observation reason');
});
test('discarding a cached pending display keeps its draft and notice when the fresh saved-state read fails',async()=>{
 const h=await harness(annotated());h.$('roi-reason').value='Keep before checking pending';h.$('roi-reason').oninput();await h.settle();const latest=h.server();latest.object.object_id='d'.repeat(32);h.setServer(latest);await h.click('reload');const pending=h.inspect().pending;assert.ok(pending);
 h.failStateRead();await h.click('discard-draft');assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().pending,pending);assert.equal(h.$('roi-reason').value,'Keep before checking pending');assert.equal(h.inspect().dirty,true);assert.deepEqual(h.calls,[]);
});
test('explicit pending discard never consumes a new observation reason written during its saved-state read',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};const h=await harness(initial);h.$('roi-reason').value='Old draft';h.$('roi-reason').oninput();await h.settle();let release;h.delayState(new Promise(resolve=>release=resolve));
 const discarding=h.click('discard-draft');await h.settle();h.$('roi-reason').value='New reason during discard read';h.$('roi-reason').oninput();release();await discarding;
 assert.equal(h.$('roi-reason').value,'New reason during discard read');assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,0);assert.equal(h.inspect().state.object.object_id,viewId);assert.match(h.$('message').textContent,/读取期间有新操作/);
});
test('a rejected pending acceptance is not reported as a successful view switch',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};const h=await harness(initial);h.$('roi-reason').value='Discard this draft';h.$('roi-reason').oninput();await h.settle();h.failAction('Controlled pending acceptance rejected');await h.click('discard-draft');
 assert.equal(h.inspect().state.object.object_id,viewId);assert.match(h.$('message').textContent,/Controlled pending acceptance rejected/);assert.doesNotMatch(h.$('message').textContent,/已查看保存版本/);
});
test('pending discard preserves an unknown original request and its reason draft until recovery',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};initial.last_operation={state:'submitted',request_id:'unknown-original'};const h=await harness(initial);h.$('roi-reason').value='Keep until original request resolves';h.$('roi-reason').oninput();await h.settle();await h.click('discard-draft');
 assert.equal(h.$('roi-reason').value,'Keep until original request resolves');assert.equal(h.calls.length,0);assert.equal(h.inspect().state.last_operation.request_id,'unknown-original');assert.match(h.$('message').textContent,/先查询原请求/);
});
test('a newly discovered unknown request stops pending acceptance after the saved-state read',async()=>{
 const initial=fixture();initial.pending_result={object_id:'c'.repeat(32),request_id:'saved-pending'};const h=await harness(initial);h.$('roi-reason').value='Explicitly discarded old draft';h.$('roi-reason').oninput();await h.settle();
 const latest=copy(h.server());latest.last_operation={state:'submitted',request_id:'newly-discovered-original'};h.setServer(latest);await h.click('discard-draft');
 assert.equal(h.calls.length,0);assert.equal(h.inspect().state.last_operation.request_id,'newly-discovered-original');assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.$('roi-reason').value,'Explicitly discarded old draft');assert.equal(h.inspect().dirty,true);assert.match(h.$('message').textContent,/读回发现原请求尚未确认/);assert.doesNotMatch(h.$('message').textContent,/已查看保存版本/);
});

test('human workflow: result tabs expose one result type without changing the scientific object',async()=>{
 const h=await harness();await h.click('results-tab-profile');assert.equal(h.$('results-profile').hidden,false);assert.equal(h.$('results-measurements').hidden,true);assert.equal(h.$('numeric-data').open,true);await h.click('results-tab-measurements');assert.equal(h.$('numeric-data').open,false);assert.equal(h.calls.length,0);
});
test('ordinary complex display switches an explicit component and retains the same scientific ROI and marks',async()=>{
 const first=fixture();first.object.dtype='complex64';first.effective_display={...first.object.display,component:'real'};
 const h=await harness(first);assert.equal(h.$('complex-display').hidden,false);assert.match(h.$('identity').textContent,/复数图像/);assert.doesNotMatch(h.$('identity').textContent,/FFT/);assert.match(h.$('complex-display-current').textContent,/实部/);
 h.draw('rectangle');const selected=h.inspect().draft,second=copy(first);second.object.object_id='c'.repeat(32);second.effective_display.component='imag';second.effective_display.display_range=[-5,5];h.actionResult(second);h.$('complex-component').value='imag';await h.click('apply-complex-component');
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'preview');assert.deepEqual(h.calls[0].params,{component:'imag',display_range:null});assert.deepEqual(h.inspect().draft.coordinates,selected.coordinates);assert.deepEqual(h.inspect().state.object.annotations,first.object.annotations);assert.match(h.$('complex-display-current').textContent,/虚部/);
 await h.click('apply-complex-component');assert.equal(h.calls.length,1,'selecting the displayed component must not create another result');
 const overlay=copy(first);overlay.object.kind='annotate';delete overlay.object.dtype;const a=await harness(overlay);assert.equal(a.$('complex-display').hidden,false,'saved component provenance keeps the control available on an annotation wrapper without copied dtype');a.draw('rectangle');assert.equal(a.$('fft').disabled,true);assert.match(a.$('fft').title,/不会丢弃虚部/);await a.click('fft');assert.equal(a.calls.length,0,'a wrapper cannot bypass the complex FFT qualification gate');
});
test('complex component switching refuses an unsaved display draft without discarding it or submitting a request',async()=>{
 const first=fixture();first.object.dtype='complex128';first.effective_display={...first.object.display,component:'amplitude'};const h=await harness(first),before=h.inspect().state.object;
 h.$('gamma').value='1.4';h.$('gamma').oninput();h.flush();h.$('complex-component').value='power';await h.click('apply-complex-component');
 assert.equal(h.calls.length,0);assert.equal(h.$('gamma').value,'1.4');assert.equal(h.inspect().dirty,true);assert.deepEqual(h.inspect().state.object,before);assert.match(h.$('message').textContent,/先保存或撤销.*草稿/);
});
test('scalar images and produced FFTs do not acquire ordinary-complex component controls',async()=>{
 const h=await harness();assert.equal(h.$('complex-display').hidden,true);await h.click('apply-complex-component');assert.equal(h.calls.length,0);
 const spectrum=fixture();spectrum.object.dtype='complex128';spectrum.object.kind='fft_view';spectrum.object.panels=[{domain:'frequency',source_object_id:sourceId,fft_shape_yx:[96,128],fft_rect_xyxy:[0,0,128,96],image_rect_xyxy:[0,0,128,96]}];const f=await harness(spectrum);assert.equal(f.$('complex-display').hidden,true);assert.match(f.$('identity').textContent,/FFT/);assert.equal(f.calls.length,0);
});

test('a baked scientific-preview scale bar is not duplicated by the SVG overlay; clean visible bars retain their halo',async()=>{
 for(const [baked,visible]of [[true,true],[false,true],[false,false]]){
  const initial=fixture();initial.effective_display={...initial.object.display,scale_bar:baked};initial.object.scale_bar={visible,length:.5,unit:'nm',image_endpoints_xyxy:[12,80,62,80]};
  const before=copy(initial.object),h=await harness(initial);h.flush();const overlay=h.$('annotation-layer').innerHTML;
  if(!baked&&visible){assert.match(overlay,/data-part="scale-bar-halo"/);assert.match(overlay,/data-part="scale-bar-line"/);assert.match(overlay,/0.5 nm/);}
  else assert.doesNotMatch(overlay,/data-part="scale-bar/,'an existing PNG bar or unavailable physical bar cannot be drawn again');
  assert.equal(h.calls.length,0,'layer selection must not create another render or scientific request');assert.deepEqual(h.inspect().state.object,before);
 }
});

test('focus and fit retain ROI, unsaved display, marks and history without provider calls',async()=>{
 const h=await harness();h.draw('rectangle');h.$('gamma').value='1.4';h.$('gamma').oninput();h.flush();
 const before=h.inspect(),calls=h.calls.length;h.$('viewport').width=1200;h.$('viewport').height=600;
 await h.click('focus-image');assert.equal(h.$('focus-image').attributes['aria-pressed'],'true');assert.ok(h.inspect().view.scale>2);
 await h.click('fit-canvas');assert.deepEqual(h.inspect().draft,before.draft);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.$('gamma').value,'1.4');assert.equal(h.inspect().dirty,true);
 await h.click('focus-image');assert.equal(h.$('focus-image').attributes['aria-pressed'],'false');assert.deepEqual(h.inspect().view,before.view);assert.equal(h.calls.length,calls);
 await h.click('undo');assert.equal(Number(h.$('gamma').value),1);assert.deepEqual(h.inspect().draft,before.draft);
});

test('first-frame observation with no annotations field still dispatches one bounded save and retains reason on failure',async()=>{
 const initial=fixture();delete initial.object.annotations;
 const h=await harness(initial);h.draw('rectangle');h.$('roi-reason').value='Synthetic operator observation';h.$('roi-reason').oninput();h.failAction('Deliberate save not confirmed; query original request');
 await h.click('save-observation');await h.settle();
 assert.equal(h.calls.length,1,'absent annotation array must not fail before provider dispatch');
 assert.equal(h.calls[0].action,'mark');assert.equal(h.calls[0].params.note,'Synthetic operator observation');
 assert.equal(h.calls[0].params.status,'hypothesized');assert.equal(h.calls[0].params.presentation.layer,'experimental');
 assert.equal(h.$('roi-reason').value,'Synthetic operator observation','an unconfirmed save retains the typed reason');
});

test('display settings replace the evidence sidebar without losing the observation or display draft',async()=>{
 const h=await harness();await h.click('toggle-research');
 h.$('roi-reason').value='Still being written';h.$('roi-reason').oninput();h.$('gamma').value='1.4';h.$('gamma').oninput();
 const before=h.inspect();await h.click('toggle-settings');
 assert.equal(h.bodyClasses.has('research-open'),false);assert.equal(h.bodyClasses.has('properties-open'),true);assert.equal(h.$('research-panel').hidden,true);assert.equal(h.$('settings-panel').open,true);
 await h.click('toggle-research');assert.equal(h.bodyClasses.has('properties-open'),false);assert.equal(h.bodyClasses.has('research-open'),true);
 assert.equal(h.$('roi-reason').value,'Still being written');assert.equal(h.$('gamma').value,'1.4');assert.equal(h.inspect().dirty,true);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.calls.length,0);
});


function handoffFixture(){
 const s=fixture();s.panel_id='c'.repeat(32);s.state_revision=1;
 s.frame_identity={frame_object_id:sourceId,frame_index:0};
 s.edit_state={draft_revision:0,dirty:false,gesture_active:false,annotation_edit:null};
 s.object.annotations=[{annotation_id:'saved-roi',kind:'rectangle',text:'ROI',note:'look here',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[30,20,50,40]}}];
 return s;
}
function emptyRoiFixture(){const s=handoffFixture();s.object.annotations=[];return s;}

function questionWorkspaceFixture(){const s=emptyRoiFixture();s.workspace_analysis={schema_version:1,status:'clean',working_revision:3,save_id:'saved-a',saved_revision:1,dirty:false,recovery_available:false,unresolved_request_id:null};return s;}

function leadUiFixture(){
 const s=questionWorkspaceFixture();s.research_lead_session_id='d'.repeat(16);s.research_question={version:1,text:'What saved contrast observations differ?',context_object_id:viewId,frame_object_id:sourceId,recorded_utc:'2026-11-06T20:00:00.000Z'};
 const entries=[['8',5],['9',8]].map(([id,mean])=>({object_id:id.repeat(32),request_id:'saved-'+id,input_object_id:viewId,frame_object_id:sourceId,manifest_sha256:id.repeat(64),input_manifest_sha256:'f'.repeat(64),statistics_sha256:'e'.repeat(64),source_rect_xyxy:[0,0,2,2],statistics:{sample_count:4,mean,stddev:mean/2},matching_input_annotations:[]}));
 return {s,entries};
}
function fillLeadUi(h){
 for(const [id,text]of [['lead-hypothesis','Descriptive spread hypothesis, not a material conclusion'],['lead-unknowns','Image formation is unknown'],['lead-next-step','Plan comparable observations; not executed']]){h.$(id).value=text;h.$(id).oninput();}
 for(const [i,section]of h.$('lead-evidence-choices').children.entries()){const check=section.children[0].children[0];check.checked=true;check.oninput();section.children[1].value=i?'opposes':'supports';section.children[1].oninput();section.children[2].value='Explicit proposed relation to the exact old result';section.children[2].oninput();}
}
test('lead composer links exact saved observations to a question, cancels safely, saves/reopens and retains old-question history',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');assert.equal(h.$('research-lead-dialog').open,true);assert.equal(h.beforeUnload().prevented,true);assert.equal((await h.nativeAction('inspect-close-state')).ok,false);await h.click('research-question-agent');assert.notEqual(h.$('agent-handoff-dialog').open,true);await h.click('cancel-research-lead');assert.equal(h.beforeUnload().prevented,false);assert.equal(h.server().research_leads,undefined);
 await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();const record=h.server().research_leads.entries[0];assert.equal(record.question.text,s.research_question.text);assert.deepEqual(record.evidence.map(e=>e.reference.request_id),entries.map(e=>e.request_id));assert.deepEqual(record.evidence.map(e=>e.relation),['supports','opposes']);assert.equal(record.next_step,'Plan comparable observations; not executed');assert.equal(h.calls.length,0);
 assert.match(elementText(h.$('research-lead-list')),/提议关系|非.*验证|不是.*验证/);const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');assert.match(html,/同帧 A\/B.*不是独立重复实验/);assert.match(html,/条目数量不增加结论权重/);
 await h.click('research-question-agent');assert.equal(h.$('agent-handoff-dialog').open,true,h.$('message').textContent);assert.match(h.$('agent-prompt').value,/同帧 A\/B.*不是独立重复实验/);assert.match(h.$('agent-prompt').value,/没有实现证据独立性判断、自动加权或自动假设检验/);await h.click('close-agent-handoff');
 const reopened=h.server();reopened.research_question={...reopened.research_question,text:'A different revised question',recorded_utc:'2026-11-06T22:00:00.000Z'};const h2=await harness(reopened,{statisticsHistory:entries});await h2.settle();assert.match(elementText(h2.$('research-lead-list')),/旧问题的历史线索|未自动转为当前问题/);assert.deepEqual(h2.server().research_leads.entries[0].question,s.research_question);
 const withdraw=h2.$('research-lead-list').children[0].children.at(-1);await withdraw.onclick();await h2.click('cancel-research-lead');assert.equal(h2.server().research_leads.entries[0].withdrawn_utc,undefined);
 await h2.$('research-lead-list').children[0].children.at(-1).onclick();h2.$('lead-withdrawal-note').value='Withdraw the interpretation, retain observations';h2.$('lead-withdrawal-note').oninput();await h2.click('apply-research-lead');assert.ok(h2.server().research_leads.entries[0].withdrawn_utc);assert.deepEqual(h2.server().research_leads.entries[0].evidence,record.evidence);
});
test('uncertain lead application only reads its original ID and never replays or discards input',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);h.loseLeadReply();await h.click('apply-research-lead');assert.equal(h.$('check-research-lead').hidden,false);assert.equal(h.beforeUnload().prevented,true);assert.equal((await h.nativeAction('prepare-close')).ok,false);
 await h.click('apply-research-lead');await h.click('cancel-research-lead');assert.equal(h.$('research-lead-dialog').open,true);assert.equal(h.actionTrace.filter(a=>a==='create-research-lead').length,1);
 const pendingScience=h.server();pendingScience.last_operation={state:'submitted',request_id:'retained-original-science'};pendingScience.workspace_analysis.unresolved_request_id='retained-original-science';h.setServer(pendingScience);
 const writes=h.actionTrace.length;await h.click('check-research-lead');assert.equal(h.actionTrace.length,writes+1);assert.equal(h.actionTrace.at(-1),'resolve-research-lead-update');assert.equal(h.$('research-lead-dialog').open,false);assert.equal(h.server().research_leads.entries.length,1);assert.equal(h.calls.length,0);assert.equal(h.inspect().state.last_operation.request_id,'retained-original-science');assert.equal((await h.nativeAction('prepare-close')).ok,false);
});
test('an applied original transport copy returns success to the UI instead of a false not-applied editor',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);h.echoAppliedTransport();await h.click('apply-research-lead');assert.equal(h.$('research-lead-dialog').open,false);assert.equal(h.server().research_leads.entries.length,1);assert.equal(h.actionTrace.filter(a=>a==='create-research-lead').length,2,'two wire deliveries, one semantic application');assert.equal(h.$('check-research-lead').hidden,true);assert.equal(h.$('message').textContent.includes('未应用'),false);assert.equal(h.calls.length,0);
});

test('absent lead stays unknown until an acknowledged CAS fence; late original cannot apply and explicit revised attempt is distinct',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);h.loseLeadBeforeApply();await h.click('apply-research-lead');const original=h.lateLead();assert.equal(h.server().research_leads,undefined);assert.equal((await h.nativeAction('prepare-close')).ok,false);
 await h.click('reload');await h.click('cancel-research-lead');assert.equal(h.$('research-lead-dialog').open,true,'a successful plain absence read does not release the original');
 h.loseLeadSettlement();await h.click('check-research-lead');assert.equal(h.$('cancel-research-lead').disabled,true,'a lost fence receipt is still unknown');assert.equal((await h.nativeAction('prepare-close')).ok,false);
 let release;h.delayLeadSettlement(new Promise(resolve=>{release=resolve;}));const confirmation=h.click('check-research-lead');await h.settle();const queries=h.actionTrace.filter(a=>a==='resolve-research-lead-update').length;assert.equal(h.$('check-research-lead').disabled,true);await h.click('check-research-lead');assert.equal(h.actionTrace.filter(a=>a==='resolve-research-lead-update').length,queries,'a second direct handler cannot queue a stale confirmation');release();await confirmation;assert.equal(h.$('cancel-research-lead').disabled,false);assert.equal(h.$('apply-research-lead').disabled,false);assert.equal(h.$('lead-hypothesis').value,'Descriptive spread hypothesis, not a material conclusion');assert.match(h.$('lead-editor-status').textContent,/原版本已封存/);
 const late=await h.deliverLateLead();assert.equal(late.research_lead_update.state,'not_applied');assert.equal(h.server().research_leads,undefined);await h.click('cancel-research-lead');assert.equal((await h.nativeAction('prepare-close')).ok,true);
 await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');assert.equal(h.server().research_leads.entries.length,1);assert.notEqual(h.server().research_leads.entries[0].lead_id,original.lead_draft.lead_id);await h.deliverLateLead();assert.equal(h.server().research_leads.entries.length,1);assert.equal(h.calls.length,0);
});

test('failed lead reference revalidation removes prior numbers and prevents even direct source navigation',async()=>{
 const {s,entries}=leadUiFixture();let unavailable=false;
 const project=server=>({schema_version:1,read_only:true,object_id:server.object.object_id,question:server.research_question,leads:(server.research_leads?.entries??[]).map(record=>({record,evidence:record.evidence.map(e=>({...e,validation:unavailable?'unavailable':'verified_saved_reference',reason:unavailable?'Controlled changed saved reference':null,observation:unavailable?null:entries.find(r=>r.object_id===e.reference.result_id)}))}))});
 const h=await harness(s,{statisticsHistory:entries,leadProjection:project});await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();assert.match(elementText(h.$('research-lead-list')),/均值 5/);const record=copy(h.server().research_leads);
 unavailable=true;await h.click('refresh-research-leads');await h.settle();const text=elementText(h.$('research-lead-list'));assert.match(text,/不可用.*changed saved reference/);assert.doesNotMatch(text,/均值 5/);assert.deepEqual(h.server().research_leads,record);
 const source=h.$('research-lead-list').children[0].children.find(e=>e.textContent==='返回准确原图输入');assert.equal(source.disabled,true);await source.onclick();assert.equal(h.calls.length,0);assert.deepEqual(h.server().research_leads,record);
});
function leadStatisticsButton(h,index=0){return h.$('research-lead-list').children[0].children.filter(e=>e.textContent==='核查这条原统计')[index];}
test('lead statistics inspection opens only its exact original result and reuses the existing input navigation without adoption',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();
 const saved=copy(h.server().research_leads),question=copy(h.server().research_question),selection=copy(h.inspect().draft),writes=h.actionTrace.length;
 await leadStatisticsButton(h,1).onclick();assert.equal(h.$('statistics-history-dialog').open,true,h.$('message').textContent);assert.equal(h.$('statistics-history-rows').children.length,1);const text=elementText(h.$('statistics-history-rows'));
 assert.match(text,/均值 8/);assert.match(text,/保存 ROI：\[0,0,2,2\]/);assert.match(text,/saved-9/);assert.match(text,new RegExp(entries[1].manifest_sha256));assert.doesNotMatch(text,/saved-8/);assert.match(h.$('statistics-history-status').textContent,/仅显示这一条.*提议/);assert.deepEqual(h.inspect().draft,selection);assert.equal(h.actionTrace.length,writes);
 const row=h.$('statistics-history-rows').children[0],input=row.children.at(-1).children.find(e=>e.textContent==='查看统计时的原图输入');await input.onclick();assert.equal(h.$('statistics-history-dialog').open,false);assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'show');assert.equal(h.calls[0].params.object_id,entries[1].input_object_id);assert.deepEqual(h.server().research_leads,saved);assert.deepEqual(h.server().research_question,question);
 await h.click('open-statistics-history');assert.equal(h.$('statistics-history-rows').children.length,2,'normal history remains unfiltered');
});
test('statistics input navigation keeps the exact refusal instead of inventing a pending view, including repeated attempts',async()=>{
 for(const reason of ['PREVIEW_REQUIRED: open an explicitly saved preview object.','Controlled saved source identity mismatch']){
  const {s,entries}=leadUiFixture();entries[0].input_object_id=sourceId;const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');
  const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看统计时的原图输入'),before=copy(h.inspect().state.object);
  for(let attempt=1;attempt<=2;attempt++){
   h.failActionReply(()=>({error:reason}));await input.onclick();
   assert.equal(h.$('statistics-history-dialog').open,true);assert.equal(input.disabled,false);assert.equal(h.calls.length,attempt);assert.equal(h.calls.at(-1).action,'show');assert.deepEqual(h.calls.at(-1).params,{object_id:sourceId});
   const text=h.$('statistics-history-status').textContent;assert.match(text,/历史输入未打开/);assert.doesNotMatch(text,/待查看|尚未接纳/);assert.deepEqual(h.inspect().state.object,before);assert.equal(h.inspect().pending,null);assert.ok(!h.inspect().state.pending_result);
   if(reason.startsWith('PREVIEW_REQUIRED:')){assert.match(text,/PREVIEW_REQUIRED/);assert.match(text,new RegExp(sourceId));assert.match(text,/没有可直接打开的已保存显示预览/);assert.match(text,/未新建预览/);}else assert.ok(text.includes(reason));
  }
  await h.click('close-statistics-history');assert.equal(h.$('statistics-history-dialog').open,false);
 }
});
test('statistics input navigation distinguishes a real pending view from an unsubmitted same-view refusal',async()=>{
 for(const pending of [false,true]){
  const {s,entries}=leadUiFixture();if(pending)s.pending_result={object_id:'f'.repeat(32),request_id:'retained-pending',reason:'window_capacity'};else s.last_operation={action:'source-proof',state:'submitted',request_id:'unresolved-proof'};
  const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');
  const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看统计时的原图输入');await input.onclick();
  assert.equal(h.calls.length,0);assert.equal(h.$('statistics-history-dialog').open,true,'an unsubmitted show must not close even when the requested object is current');
  const text=h.$('statistics-history-status').textContent;if(pending)assert.match(text,/待查看/);else{assert.match(text,/历史输入未显示/);assert.doesNotMatch(text,/待查看/);}
 }
});
test('legacy raw statistics reveal only the qualified current preview without replacing its identity, ROI or saved input',async()=>{
 const {s,entries}=leadUiFixture();entries[0].input_object_id=sourceId;entries[0].input_display={kind:'same_source_current_preview',object_id:viewId,manifest_sha256:'c'.repeat(64),reason:'同源当前预览；不是统计时的历史显示。'};
 const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');const before=h.inspect(),reads=h.getCalls.length;
 const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看同源当前预览（非历史显示）');assert.ok(input);await input.onclick();
 assert.equal(h.$('statistics-history-dialog').open,false);assert.equal(h.calls.length,0);assert.ok(h.getCalls.length>reads,'revalidate exact result, source and display before revealing');assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);assert.deepEqual(h.inspect().view,before.view);assert.equal(entries[0].input_object_id,sourceId);assert.match(h.$('message').textContent,/非统计时的历史显示/);assert.match(h.$('message').textContent,new RegExp(sourceId));
});
test('statistics display inspection refuses stale results, changed display hashes and edits arriving during revalidation',async()=>{
 for(const change of ['result','display','edit']){
  const {s,entries}=leadUiFixture();entries[0].input_object_id=sourceId;entries[0].input_display={kind:'same_source_current_preview',object_id:viewId,manifest_sha256:'c'.repeat(64),reason:'Current only'};
  const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看同源当前预览（非历史显示）');
  if(change==='result')entries[0].statistics_sha256='0'.repeat(64);if(change==='display')entries[0].input_display.manifest_sha256='0'.repeat(64);
  let release;if(change==='edit')h.delayStatisticsHistory(new Promise(resolve=>{release=resolve;}));const opening=input.onclick();if(release){await h.settle();h.draw('rectangle');release();}await opening;
  assert.equal(h.$('statistics-history-dialog').open,true,change);assert.equal(h.calls.length,0);assert.match(h.$('statistics-history-status').textContent,/变化|改变/);assert.equal(h.inspect().state.object.object_id,viewId);if(change==='edit')assert.ok(h.inspect().draft);
 }
});
test('closing and reopening statistics history cancels a late display revalidation without closing the newer dialog',async()=>{
 const {s,entries}=leadUiFixture();entries[0].input_object_id=sourceId;entries[0].input_display={kind:'same_source_current_preview',object_id:viewId,manifest_sha256:'c'.repeat(64),reason:'Current only'};
 const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看同源当前预览（非历史显示）');let release;h.delayStatisticsHistory(new Promise(resolve=>{release=resolve;}));const opening=input.onclick();await h.settle();await h.click('close-statistics-history');h.delayStatisticsHistory(null);await h.click('open-statistics-history');const before=h.$('statistics-history-status').textContent;release();await opening;
 assert.equal(h.$('statistics-history-dialog').open,true);assert.equal(h.$('statistics-history-status').textContent,before);assert.equal(h.calls.length,0);assert.doesNotMatch(h.$('message').textContent,/正在查看同源/);
});
test('exact statistics navigation rechecks dismissal after draft persistence and before show dispatch without blocking an active valid request',async()=>{
 for(const cancel of [true,false]){
  const {s,entries}=leadUiFixture();entries[0].input_display={kind:'exact_saved_input',object_id:viewId,manifest_sha256:'c'.repeat(64),reason:'Exact saved display'};const h=await harness(s,{statisticsHistory:entries});let release;
  h.delayDraft(new Promise(resolve=>{release=resolve;}));h.draw('rectangle');await h.settle();await h.click('open-statistics-history');const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看统计时的原图输入'),selection=copy(h.inspect().draft),opening=input.onclick();await h.settle();assert.equal(h.calls.length,0);assert.equal(h.inspect().busy,true,'show is waiting for draft persistence');
  if(cancel)await h.click('close-statistics-history');release();await opening;assert.equal(h.inspect().busy,false);assert.equal(h.calls.length,cancel?0:1);if(cancel)assert.deepEqual(h.inspect().draft,selection);else assert.equal(h.calls[0].action,'show');assert.equal(h.$('statistics-history-dialog').open,false);
 }
});
test('qualified exact statistics display uses the saved view ID while unavailable display stays inert',async()=>{
 for(const kind of ['exact_saved_input','unavailable']){
  const {s,entries}=leadUiFixture();entries[0].input_display={kind,object_id:kind==='unavailable'?null:viewId,manifest_sha256:kind==='unavailable'?null:'c'.repeat(64),reason:'Explicit qualification'};
  const h=await harness(s,{statisticsHistory:entries});await h.click('open-statistics-history');const input=h.$('statistics-history-rows').children[0].children.at(-1).children.find(e=>e.textContent==='查看统计时的原图输入');await input.onclick();
  if(kind==='unavailable'){assert.equal(input.disabled,true);assert.equal(h.calls.length,0);assert.equal(h.$('statistics-history-dialog').open,true);}else{assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'show');assert.equal(h.calls[0].params.object_id,viewId);assert.equal(h.$('statistics-history-dialog').open,false);}
 }
});
test('historical lead inspection retains the old question and original statistic rather than adopting it for the revised question',async()=>{
 const {s,entries}=leadUiFixture(),first=await harness(s,{statisticsHistory:entries});await first.click('open-research-lead');fillLeadUi(first);await first.click('apply-research-lead');
 const reopened=first.server();reopened.research_question={...reopened.research_question,text:'A revised independent question'};const h=await harness(reopened,{statisticsHistory:entries});await h.settle();const saved=copy(h.server());await leadStatisticsButton(h).onclick();
 assert.equal(h.$('statistics-history-rows').children.length,1);assert.match(elementText(h.$('statistics-history-rows')),/saved-8/);assert.match(elementText(h.$('research-lead-list')),/旧问题的历史线索/);assert.deepEqual(h.server().research_leads,saved.research_leads);assert.deepEqual(h.server().research_question,saved.research_question);assert.equal(h.calls.length,0);
});
test('lead statistics inspection refuses a missing or changed exact history reference instead of showing another same-frame result',async()=>{
 for(const change of ['missing','request','hash','duplicate']){
  const {s,entries}=leadUiFixture(),original=copy(entries),project=server=>({schema_version:1,read_only:true,object_id:server.object.object_id,question:server.research_question,leads:(server.research_leads?.entries??[]).map(record=>({record,evidence:record.evidence.map(e=>({...e,validation:'verified_saved_reference',observation:original.find(r=>r.object_id===e.reference.result_id)}))}))});
  const h=await harness(s,{statisticsHistory:entries,leadProjection:project});await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();const saved=copy(h.server().research_leads);
  if(change==='missing')entries.shift();else if(change==='request')entries[0].request_id='another-valid-request';else if(change==='hash')entries[0].statistics_sha256='0'.repeat(64);else entries.push(copy(entries[0]));
  await leadStatisticsButton(h).onclick();assert.equal(h.$('statistics-history-dialog').open,true);assert.equal(h.$('statistics-history-rows').children.length,0,change);assert.match(h.$('statistics-history-status').textContent,/未使用另一条结果替代/,change);assert.equal(h.calls.length,0);assert.deepEqual(h.server().research_leads,saved);
 }
});
test('lead statistics inspection preserves typed question drafts and refuses an unavailable reference even through saved handlers',async()=>{
 const {s,entries}=leadUiFixture();let unavailable=false;const project=server=>({schema_version:1,read_only:true,object_id:server.object.object_id,question:server.research_question,leads:(server.research_leads?.entries??[]).map(record=>({record,evidence:record.evidence.map(e=>({...e,validation:unavailable?'unavailable':'verified_saved_reference',observation:unavailable?null:entries.find(r=>r.object_id===e.reference.result_id)}))}))});
 const h=await harness(s,{statisticsHistory:entries,leadProjection:project});await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();const inspect=leadStatisticsButton(h),saved=copy(h.server().research_leads);
 h.$('research-question').value='Keep this unsubmitted question';h.$('research-question').oninput();let reads=h.getCalls.length;await inspect.onclick();assert.equal(h.getCalls.length,reads);assert.notEqual(h.$('statistics-history-dialog').open,true);assert.equal(h.$('research-question').value,'Keep this unsubmitted question');await h.click('cancel-research-question');
 unavailable=true;reads=h.getCalls.filter(url=>url.startsWith('/api/statistics-history?')).length;await inspect.onclick();assert.equal(h.getCalls.filter(url=>url.startsWith('/api/statistics-history?')).length,reads);assert.notEqual(h.$('statistics-history-dialog').open,true);assert.equal(h.calls.length,0);assert.deepEqual(h.server().research_leads,saved);
});

test('lead statistics inspection drops a late reference revalidation after the recorded question changes',async()=>{
 const {s,entries}=leadUiFixture();let release=null,armed=false;
 const project=async server=>{if(armed){armed=false;await new Promise(resolve=>{release=resolve;});}return {schema_version:1,read_only:true,object_id:server.object.object_id,question:server.research_question,leads:(server.research_leads?.entries??[]).map(record=>({record,evidence:record.evidence.map(e=>({...e,validation:'verified_saved_reference',observation:entries.find(r=>r.object_id===e.reference.result_id)}))}))};};
 const h=await harness(s,{statisticsHistory:entries,leadProjection:project});await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();const before=h.getCalls.filter(url=>url.startsWith('/api/statistics-history?')).length,saved=copy(h.server().research_leads);
 armed=true;const reading=leadStatisticsButton(h).onclick();for(let i=0;i<20&&!release;i++)await Promise.resolve();assert.ok(release,'revalidation is in flight');const changed=h.server();changed.state_revision++;changed.research_question={...changed.research_question,text:'An explicitly changed question'};h.setServer(changed);await h.poll();release();await reading;await h.settle();
 assert.equal(h.getCalls.filter(url=>url.startsWith('/api/statistics-history?')).length,before);assert.notEqual(h.$('statistics-history-dialog').open,true);assert.equal(h.calls.length,0);assert.deepEqual(h.server().research_leads,saved);assert.equal(h.server().research_question.text,'An explicitly changed question');
});

test('a changed question cannot silently inherit an in-progress lead proposal',async()=>{
 const {s,entries}=leadUiFixture(),h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);const next=h.server();next.state_revision++;next.research_question={...next.research_question,text:'A newly changed question'};h.setServer(next);await h.poll();await h.settle();
 await h.click('apply-research-lead');assert.equal(h.actionTrace.filter(a=>a==='create-research-lead').length,0);assert.equal(h.$('lead-hypothesis').value,'Descriptive spread hypothesis, not a material conclusion');assert.match(h.$('message').textContent,/问题已修改/);await h.click('cancel-research-lead');assert.equal(h.server().research_leads,undefined);
});

test('lead entry handler preserves recovery, pending and adopted-proof gates even when invoked directly',async()=>{
 for(const mutate of [s=>{s.workspace_analysis={...s.workspace_analysis,status:'recovery_available',recovery_available:true};},s=>{s.pending_result={object_id:'f'.repeat(32),request_id:'retained-pending'};},s=>{s.source_proofs={records:[{proof_object_id:'7'.repeat(32),adopted:true,status:'unavailable',reason:'Exact source unavailable'}],references:[]};}]){
  const {s,entries}=leadUiFixture();mutate(s);const h=await harness(s,{statisticsHistory:entries});await h.settle();const original=copy(h.inspect().state);
  assert.equal(h.$('open-research-lead').disabled,true);await h.click('open-research-lead');assert.notEqual(h.$('research-lead-dialog').open,true);assert.equal(h.actionTrace.includes('create-research-lead'),false);assert.equal(h.calls.length,0);assert.deepEqual(h.inspect().state,original);
 }
});
test('fresh invalid adopted proof refuses lead application before submission while retaining its exact input and proof',async()=>{
 const {s,entries}=leadUiFixture(),proof={proof_object_id:'7'.repeat(32),manifest_sha256:'a'.repeat(64),status:'verified',adopted:true},reference={kind:'source_proof_reference_v1',object_id:proof.proof_object_id,manifest_sha256:proof.manifest_sha256};s.source_proofs={records:[proof],references:[reference]};const h=await harness(s,{statisticsHistory:entries});await h.click('open-research-lead');fillLeadUi(h);
 const latest=h.server();latest.state_revision++;latest.source_proofs.records[0]={...proof,status:'unavailable',reason:'Controlled exact source unavailable'};h.setServer(latest);await h.click('apply-research-lead');assert.equal(h.actionTrace.includes('create-research-lead'),false);assert.equal(h.$('research-lead-dialog').open,true);assert.equal(h.$('lead-hypothesis').value,'Descriptive spread hypothesis, not a material conclusion');assert.equal(h.$('check-research-lead').hidden,true);assert.deepEqual(h.inspect().state.source_proofs,latest.source_proofs);assert.equal(h.$('open-research-lead').disabled,true);await h.click('cancel-research-lead');assert.equal(h.server().research_leads,undefined);
});

test('both Agent entry handlers refuse pending recovery even when invoked directly, then resume after explicit resolution',async()=>{
 const s=questionWorkspaceFixture();s.workspace_analysis={...s.workspace_analysis,status:'recovery_available',recovery_available:true};const h=await harness(s);await h.settle();
 const before={gets:h.getCalls.length,drafts:h.draftCalls.length,actions:h.actionTrace.length};
 for(const entry of ['agent-continue','research-question-agent']){
  assert.equal(h.$(entry).disabled,true,entry);await h.click(entry);assert.notEqual(h.$('agent-handoff-dialog').open,true,entry);assert.match(h.$('message').textContent,/恢复/);
 }
 assert.equal(h.getCalls.length,before.gets);assert.equal(h.draftCalls.length,before.drafts);assert.equal(h.actionTrace.length,before.actions);
 await h.click('workspace-discard-recovery');await h.settle();assert.equal(h.inspect().state.workspace_analysis.recovery_available,false);
 for(const entry of ['agent-continue','research-question-agent']){
  assert.equal(h.$(entry).disabled,false,entry);await h.click(entry);assert.equal(h.$('agent-handoff-dialog').open,true,h.$('message').textContent);await h.click('close-agent-handoff');
 }
 assert.equal(h.calls.length,0);
});

test('both Agent handlers retain an invalid adopted proof and require its exact read revalidation before continuing',async()=>{
 const f=sourceProofUiFixture(),proof={...sourceProofUiRecord(f),adopted:true,status:'unavailable',eligible_for_exact_scope:false,reason:'Controlled temporarily unavailable exact manifest'},reference={kind:'source_proof_reference_v1',object_id:proof.proof_object_id,manifest_sha256:proof.manifest_sha256};
 f.source.source_proofs={schema_version:1,records:[proof],references:[reference]};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const original=copy(h.inspect().state.source_proofs),reads=h.getCalls.length,actions=h.actionTrace.length;
 for(const entry of ['agent-continue','research-question-agent']){assert.equal(h.$(entry).disabled,true,entry);await h.click(entry);assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/来源证明失效/);}
 assert.deepEqual(h.inspect().state.source_proofs,original);assert.equal(h.getCalls.length,reads);assert.equal(h.actionTrace.length,actions);
 h.actionResult(server=>({...server,source_proofs:{...server.source_proofs,records:[{...proof,status:'verified',eligible_for_exact_scope:true,reason:'Controlled exact manifest revalidated'}]}}));await h.click('read-source-proofs');
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'read-source-proofs');assert.deepEqual(h.inspect().state.source_proofs.references,[reference]);assert.equal(h.inspect().state.source_proofs.records[0].proof_object_id,proof.proof_object_id);assert.equal(h.inspect().state.source_proofs.records[0].adopted,true);
 for(const entry of ['agent-continue','research-question-agent']){assert.equal(h.$(entry).disabled,false);await h.click(entry);assert.equal(h.$('agent-handoff-dialog').open,true,h.$('message').textContent);await h.click('close-agent-handoff');}
 assert.equal(h.calls.length,1,'no new proof or scientific request');
});

test('a freshly read invalid adopted proof cannot hide behind a previously enabled Agent entry',async()=>{
 const s=questionWorkspaceFixture(),proof={proof_object_id:'7'.repeat(32),manifest_sha256:'a'.repeat(64),status:'verified',adopted:true},reference={kind:'source_proof_reference_v1',object_id:proof.proof_object_id,manifest_sha256:proof.manifest_sha256};s.source_proofs={schema_version:1,records:[proof],references:[reference]};const h=await harness(s);
 const latest=h.server();latest.state_revision++;latest.source_proofs.records[0]={...proof,status:'unavailable',reason:'Controlled fresh read: exact source unavailable'};h.setServer(latest);
 await h.click('research-question-agent');assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/来源证明失效/);assert.equal(h.$('agent-continue').disabled,true);assert.equal(h.$('research-question-agent').disabled,true);assert.deepEqual(h.inspect().state.source_proofs,latest.source_proofs);assert.equal(h.calls.length,0);
});

test('fresh pending recovery discovered during handoff blocks the prompt and relocks both Agent entries',async()=>{
 const h=await harness(questionWorkspaceFixture()),latest=h.server();latest.state_revision++;latest.workspace_analysis={...latest.workspace_analysis,status:'recovery_available',recovery_available:true};h.setServer(latest);
 await h.click('research-question-agent');assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/恢复/);assert.equal(h.inspect().state.workspace_analysis.recovery_available,true);
 for(const entry of ['agent-continue','research-question-agent'])assert.equal(h.$(entry).disabled,true,entry);assert.equal(h.calls.length,0);
});

test('question-only dirty, saving and unknown states block unload, readonly inspection and normal close without parking or replay',async()=>{
 for(const local of [{dirty:true,phase:''},{dirty:false,phase:'saving'},{dirty:false,phase:'unknown'}]){
  const h=await harness(questionWorkspaceFixture());await h.settle();assert.equal(h.beforeUnload().prevented,false);assert.equal((await h.nativeAction('inspect-close-state')).ok,true);
  h.$('research-question').value='Keep this question locally';h.$('research-question').oninput();
  // The lifecycle flag is independently significant even after text has been
  // acknowledged. This controlled cross-state does not alter backend metadata.
  h.setQuestionDraftState(local);assert.equal(h.inspect().dirty,false,'scientific anchors remain clean');
  const before={gets:h.getCalls.length,actions:h.actionTrace.length,drafts:h.draftCalls.length};
  assert.deepEqual(h.beforeUnload(),{prevented:true,returnValue:''});assert.equal((await h.nativeAction('inspect-close-state')).ok,false);
  const close=await h.nativeAction('prepare-close');assert.equal(close.ok,false);assert.match(close.error,/研究问题/);
  assert.equal(h.$('research-question').value,'Keep this question locally');assert.equal(h.getCalls.length,before.gets);assert.equal(h.actionTrace.length,before.actions);assert.equal(h.draftCalls.length,before.drafts);
 }
});

test('withdrawing question input permits close; an uncertain apply is read-only checked once and must be saved before unload',async()=>{
 const h=await harness(questionWorkspaceFixture());h.$('research-question').value='Withdraw me';h.$('research-question').oninput();await h.click('cancel-research-question');
 assert.equal(h.beforeUnload().prevented,false);assert.equal((await h.nativeAction('inspect-close-state')).ok,true);assert.equal((await h.nativeAction('prepare-close')).ok,true);
 h.$('research-question').value='Read back this exact intent';h.$('research-question').oninput();h.loseQuestionReply();await h.click('apply-research-question');
 assert.equal(h.beforeUnload().prevented,true);assert.equal((await h.nativeAction('inspect-close-state')).ok,false);assert.equal((await h.nativeAction('prepare-close')).ok,false);
 await h.click('apply-research-question');await h.click('cancel-research-question');assert.equal(h.$('research-question').value,'Read back this exact intent');assert.equal(h.actionTrace.filter(a=>a==='set-research-question').length,1);
 const writes=h.actionTrace.length,reads=h.getCalls.length;await h.click('check-research-question');assert.equal(h.actionTrace.length,writes);assert.equal(h.getCalls.length,reads+1);assert.equal(h.actionTrace.filter(a=>a==='set-research-question').length,1);
 assert.equal((await h.nativeAction('inspect-close-state')).ok,true);assert.equal(h.beforeUnload().prevented,true,'applied metadata is still unsaved');
 const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);assert.equal(h.beforeUnload().prevented,false);assert.equal((await h.nativeAction('prepare-close')).ok,true);assert.equal(h.actionTrace.filter(a=>a==='set-research-question').length,1);assert.equal(h.calls.length,0);
});

test('question workflow applies without ROI, preserves science draft semantics, and hands off exact saved intent',async()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');assert.match(html,/使用已核验的保存上下文与已应用研究意图/);assert.doesNotMatch(html,/只读取已保存观察。/);
 const s=emptyRoiFixture();s.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,dirty:false,recovery_available:false,unresolved_request_id:null};
 const h=await harness(s);assert.equal(h.$('agent-continue').disabled,false);
 h.$('research-question').value='  衬度差异有哪些可核查的观察？ 😀\n';h.$('research-question').oninput();
 assert.equal(h.inspect().dirty,false,'intent is not a dirty scientific anchor');assert.equal(h.$('agent-continue').disabled,true);
 await h.click('agent-continue');assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/研究问题/);
 await h.click('apply-research-question');assert.deepEqual(h.calls,[]);assert.equal(h.server().research_question.text,h.$('research-question').value);assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.inspect().state.research_question.context_object_id,viewId);assert.equal(h.$('agent-continue').disabled,false);
 await h.click('research-question-agent');assert.equal(h.$('agent-handoff-dialog').open,true,h.$('message').textContent);assert.match(h.$('agent-prompt').value,/衬度差异有哪些/);assert.match(h.$('agent-prompt').value,/不要求研究者先画框/);assert.match(h.$('agent-prompt').value,/不会自动唤醒/);
 assert.deepEqual(h.calls,[]);assert.ok(h.draftCalls.every(c=>c.params.dirty===false));assert.equal(h.actionTrace.filter(a=>a==='set-research-question').length,1);
 h.$('research-question').value='Cancelled input';h.$('research-question').oninput();await h.click('cancel-research-question');assert.equal(h.$('research-question').value,s.research_question?.text??h.server().research_question.text);assert.equal(h.actionTrace.filter(a=>a==='set-research-question').length,1);
});
test('question source flow: explicit ROI view becomes a pending question context, then existing statistics open without recomputation',async()=>{
 const s=questionWorkspaceFixture(),roiView='e'.repeat(32);s.research_question={version:1,text:'Same intensity question',context_object_id:viewId,frame_object_id:sourceId,recorded_utc:'2026-11-06T20:00:00.000Z'};const entries=[],h=await harness(s,{statisticsHistory:entries});roiStroke(h,'rectangle',[10.2,10.4],[40.7,35.6]);await h.settle();const picked=h.inspect().draft,support=picked.coordinates.map((v,i)=>i<2?Math.floor(v):Math.ceil(v));
 h.actionResult(server=>({...server,object:{...server.object,object_id:roiView,panels:[{...panel,source_rect_xyxy:support}]},selection:null}));await h.click('question-roi');
 assert.equal(h.inspect().state.object.object_id,roiView,h.$('message').textContent);assert.equal(h.bodyClasses.has('research-open'),true,h.$('message').textContent);assert.equal(h.active().id,'research-question');assert.equal(h.server().research_question.context_object_id,viewId,'not silently rewritten');assert.equal(h.$('research-question').value,'Same intensity question');assert.equal(h.beforeUnload().prevented,true);assert.match(h.$('research-question-context').textContent,new RegExp(support.join(', ')));assert.equal(h.calls.filter(c=>c.action==='roi').length,1);assert.deepEqual(h.calls.find(c=>c.action==='roi').params.selection.coordinates,picked.coordinates);
 await h.click('apply-research-question');assert.equal(h.server().research_question.context_object_id,roiView);assert.equal(h.server().research_question.frame_object_id,sourceId);assert.equal(h.server().research_question.text,'Same intensity question');
 entries.push({object_id:'9'.repeat(32),request_id:'original-stat',input_object_id:roiView,frame_object_id:sourceId,source_rect_xyxy:support,statistics:{sample_count:4,mean:5,stddev:1,minimum:4,maximum:6},matching_input_annotations:[]});entries.push({object_id:'8'.repeat(32),request_id:'other-original-stat',input_object_id:viewId,frame_object_id:sourceId,source_rect_xyxy:[20,12,22,14],statistics:{sample_count:4,mean:12,stddev:2},matching_input_annotations:[]});h.draw('rectangle');await h.settle();const currentSelection=h.inspect().draft,writes=h.calls.length;await h.click('research-question-statistics');assert.equal(h.$('statistics-history-dialog').open,true,h.$('message').textContent);assert.ok(h.getCalls.includes('/api/statistics-history?object_id='+roiView));assert.equal(h.calls.length,writes,'no show/write for already-current source');assert.deepEqual(h.inspect().draft,currentSelection,'same-source statistics does not replace the current selection');assert.match(h.$('statistics-history-status').textContent,/不代表当前选区/);assert.equal(h.$('statistics-history-rows').children.length,2,'same-frame history is not silently treated as this question ROI evidence');assert.equal(h.server().research_leads,undefined,'reading does not adopt evidence');
});
test('question source flow: statistics shortcut returns to exact saved question view and does not substitute the current view',async()=>{
 const {s,entries}=leadUiFixture(),current='e'.repeat(32);s.object.object_id=current;const h=await harness(s,{statisticsHistory:entries});h.actionResult(server=>({...server,object:{...server.object,object_id:viewId}}));await h.click('research-question-statistics');assert.equal(h.inspect().state.object.object_id,viewId,h.$('message').textContent);assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'show');assert.equal(h.calls[0].params.object_id,viewId);assert.ok(h.getCalls.includes('/api/statistics-history?object_id='+viewId));assert.ok(!h.getCalls.includes('/api/statistics-history?object_id='+current));assert.equal(h.$('statistics-history-dialog').open,true);
});
test('question source flow: unadopted ROI result and pending question input never prepare or resend another question context',async()=>{
 const h=await harness(questionWorkspaceFixture());h.draw('rectangle');await h.settle();h.actionResult(server=>({...server,pending_result:{object_id:'e'.repeat(32),request_id:'original-roi',reason:'window_capacity'}}));await h.click('question-roi');assert.equal(h.inspect().state.object.object_id,viewId);assert.notEqual(h.bodyClasses.has('research-open'),true);assert.equal(h.calls.filter(c=>c.action==='roi').length,1);assert.match(h.$('message').textContent,/待查看结果/);await h.click('question-roi');assert.equal(h.calls.filter(c=>c.action==='roi').length,1);
 const {s,entries}=leadUiFixture(),draft=await harness(s,{statisticsHistory:entries});draft.draw('rectangle');await draft.settle();draft.$('research-question').value='Keep my unsaved question';draft.$('research-question').oninput();const before={writes:draft.calls.length,reads:draft.getCalls.length};await draft.click('question-roi');await draft.click('research-question-statistics');assert.equal(draft.calls.length,before.writes);assert.equal(draft.getCalls.length,before.reads);assert.equal(draft.$('research-question').value,'Keep my unsaved question');
});
test('question source flow: changed question during source navigation prevents statistics from being attached to the old intent',async()=>{
 const {s,entries}=leadUiFixture();s.object.object_id='e'.repeat(32);const h=await harness(s,{statisticsHistory:entries});h.actionResult(server=>({...server,object:{...server.object,object_id:viewId},research_question:{...server.research_question,text:'Newer recorded intent'}}));await h.click('research-question-statistics');assert.ok(!h.getCalls.some(url=>url.startsWith('/api/statistics-history?')));assert.notEqual(h.$('statistics-history-dialog').open,true);assert.equal(h.server().research_question.text,'Newer recorded intent');assert.match(h.$('message').textContent,/问题已改变/);
});
function roiStroke(h,mode,start,end){h.$('mode').value=mode;h.event('pointerdown',...start);h.event('pointermove',...end);h.event('pointerup',...end);h.flush();}
function savedRectangleFixture(){
 const s=handoffFixture();s.object.annotations=[{annotation_id:'roi-stable',kind:'rectangle',text:'ROI saved',note:'',color:'cyan',status:'hypothesized',purpose:'resumable_observation',observation_contract_version:1,selection_origin:'researcher',selection_origin_basis:'caller_reported_not_authenticated',presentation:{label:{visible:false}},anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[40,32,120,92]}}];return s;
}

function selectSavedRoi(h,annotationId='roi-stable'){
 h.$('existing').value=annotationId;h.$('existing').onchange();h.$('mode').value='select';h.flush();
}
function overlappingRoiFixture({label=false}={}){
 const initial=savedRectangleFixture(),other=copy(initial.object.annotations[0]);other.annotation_id='overlapping-roi';other.anchor.coordinates=[21,13,147,107];other.text='Other ROI';
 other.presentation={label:label?{text:'B label',visible:true,pinned:true,offset:[19,19],font_size:12}:{visible:false}};initial.object.annotations.push(other);return initial;
}

test('direct ROI: a verified new stroke returns to selection before another canvas click',async()=>{
 const h=await harness(emptyRoiFixture());roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.finishRoi();await h.settle();
 assert.equal(h.$('mode').value,'select');const saved=h.server().object.annotations[0];assert.equal(h.inspect().selectedId,saved.annotation_id);assert.equal(h.inspect().roiCreationRecovery,null);assert.equal(h.calls.filter(call=>call.action==='mark').length,1);
});

test('direct ROI: canvas Delete retracts one saved ROI and a single undo restores its stable identity',async()=>{
 const h=await harness(savedRectangleFixture()),original=copy(h.server().object.annotations[0]);selectSavedRoi(h);h.$('canvas').focus();const undoBefore=h.inspect().undoCount;let prevented=0;
 h.key('Delete',{target:h.$('canvas'),preventDefault(){prevented++;}});await h.settle();await h.finish();
 assert.equal(prevented,1);assert.equal(h.server().object.annotations[0].status,'retracted');assert.equal(h.inspect().draft,null);assert.equal(h.inspect().selectedId,'');assert.equal(h.inspect().undoCount,undoBefore+1);
 assert.deepEqual(h.calls.map(call=>call.action),['edit']);assert.equal(h.calls[0].params.updates[0].annotation_id,original.annotation_id);
 await h.click('undo');await h.finish();assert.equal(h.server().object.annotations[0].status,original.status);assert.equal(h.server().object.annotations[0].annotation_id,original.annotation_id);assert.deepEqual(h.server().object.annotations[0].anchor,original.anchor);assert.equal(h.inspect().undoCount,undoBefore);assert.equal(h.calls.some(call=>call.action==='mark'||call.action==='fft'),false);
});

test('direct ROI: canvas Delete clears a temporary box locally and undo restores it without provider writes',async()=>{
 const h=await harness(emptyRoiFixture());roiStroke(h,'rectangle',[20,20],[100,80]);h.$('canvas').focus();const before=copy(h.inspect().draft),undoBefore=h.inspect().undoCount;let prevented=0;
 h.key('Delete',{target:h.$('canvas'),preventDefault(){prevented++;}});h.flush();await h.settle();assert.equal(prevented,1);assert.equal(h.inspect().draft,null);assert.equal(h.inspect().selectedId,'');assert.equal(h.inspect().undoCount,undoBefore+1);assert.equal(h.calls.length,0);
 await h.click('undo');assert.deepEqual(h.inspect().draft,before);assert.equal(h.calls.length,0);assert.equal(h.server().object.annotations.length,0);
});

test('direct ROI: Delete leaves text entry, noncanvas focus, modal help and an empty canvas untouched',async()=>{
 for(const target of ['INPUT','TEXTAREA','SELECT','contenteditable','noncanvas','help','empty']){
  const h=await harness(target==='empty'?emptyRoiFixture():savedRectangleFixture());if(target!=='empty')selectSavedRoi(h);
  let element=h.$('canvas');if(['INPUT','TEXTAREA','SELECT'].includes(target)){element=h.$('typing-control');element.tagName=target;element.value='Text stays editable';}
  if(target==='contenteditable'){element=h.$('editable-text');element.tagName='SPAN';element.isContentEditable=true;element.contentEditable='true';element.textContent='Editable body text';}
  if(target==='noncanvas'){element=h.$('fft');element.tagName='BUTTON';}
  if(target==='help')h.$('usage-dialog').open=true;element.focus();const before=h.inspect(),saved=h.server();let prevented=0;
  h.key('Delete',{target:element,preventDefault(){prevented++;}});await h.settle();await h.finish();
  assert.equal(prevented,0,target);assert.deepEqual(h.inspect().draft,before.draft,target);assert.equal(h.inspect().selectedId,before.selectedId,target);assert.deepEqual(h.server().object.annotations,saved.object.annotations,target);assert.equal(h.calls.length,0,target);
  if(['INPUT','TEXTAREA','SELECT'].includes(target))assert.equal(element.value,'Text stays editable');if(target==='contenteditable')assert.equal(element.textContent,'Editable body text');
 }
});

test('direct ROI: selected resize controls outrank overlapping bodies and labels without promoting the whole box',async()=>{
 for(const [handle,point]of [['nw',[20,20]],['n',[60,20]],['ne',[100,20]],['e',[100,50]],['se',[100,80]],['s',[60,80]],['sw',[20,80]],['w',[20,50]]]){
  const h=await harness(overlappingRoiFixture());selectSavedRoi(h);h.event('pointerdown',...point);assert.equal(h.inspect().selectedId,'roi-stable',handle);assert.equal(h.inspect().drag.kind,'edit',handle);assert.equal(h.inspect().drag.rectangle_handle,handle);h.event('pointercancel');h.flush();await h.finish();assert.equal(h.calls.length,0);
 }
 const labelled=await harness(overlappingRoiFixture({label:true}));selectSavedRoi(labelled);const label=labelled.layout().items.find(item=>item.id==='overlapping-roi').label;assert.equal(label.visible,false,'unselected historical ROI labels do not obscure current resize handles');labelled.event('pointerdown',20,20);assert.equal(labelled.inspect().selectedId,'roi-stable');assert.equal(labelled.inspect().drag.kind,'edit');labelled.event('pointercancel');labelled.flush();
 const body=await harness(overlappingRoiFixture());selectSavedRoi(body);body.event('pointerdown',60,50);assert.equal(body.inspect().selectedId,'overlapping-roi','ordinary body picking still follows paint order');body.event('pointercancel');body.flush();assert.equal(body.calls.length,0);
});

test('direct ROI: many pointer moves form one undo step and Escape restores the selection preceding a new stroke',async()=>{
 const h=await harness(savedRectangleFixture()),original=copy(h.server().object.annotations[0].anchor.coordinates);selectSavedRoi(h);const undoBefore=h.inspect().undoCount;
 h.event('pointerdown',60,50);for(const point of [[62,52],[65,55],[68,58]])h.event('pointermove',...point);h.event('pointerup',70,60);h.flush();await h.settle();await h.finish();assert.equal(h.inspect().undoCount,undoBefore+1);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[50,42,130,102]);
 await h.click('undo');await h.finish();assert.equal(h.inspect().undoCount,undoBefore);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,original);
 const before=copy(h.inspect().draft),selectedId=h.inspect().selectedId,calls=h.calls.length;h.$('mode').value='rectangle';h.event('pointerdown',5,5);h.event('pointermove',15,15);h.key('Escape',{target:h.$('canvas')});h.flush();await h.finish();assert.equal(h.inspect().drag,null);assert.deepEqual(h.inspect().draft,before);assert.equal(h.inspect().selectedId,selectedId);assert.equal(h.inspect().undoCount,undoBefore);assert.equal(h.calls.length,calls);
});

test('direct ROI: undo keeps a still-bound ROI selection aligned without replacing an independently retained temporary box',async()=>{
 for(const independent of [false,true]){
  const h=await harness(savedRectangleFixture()),original=copy(h.server().object.annotations[0].anchor.coordinates);selectSavedRoi(h);h.event('pointerdown',60,50);h.event('pointerup',70,60);h.flush();await h.settle();await h.finish();const moved=copy(h.inspect().draft.coordinates);assert.deepEqual(moved,[50,42,130,102]);
  if(independent){h.$('existing').value='';h.$('existing').onchange();h.flush();assert.equal(h.inspect().selectedId,'');assert.deepEqual(h.inspect().draft.coordinates,moved);}
  await h.click('undo');await h.finish();assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,original);assert.deepEqual(h.inspect().draft.coordinates,independent?moved:original);
  assert.equal(h.server().object.annotations[0].annotation_id,'roi-stable');assert.equal(h.calls.some(call=>call.action==='mark'||call.action==='fft'),false);
 }
});

test('direct ROI: deletion refuses dirty, pending, unknown, unfinished and historical states without losing their selection',async()=>{
 for(const blocked of ['reason','fields','pending','unknown','gesture','historical']){
  const f=blocked==='historical'?windowActivationFixture():null,initial=f?f.source:savedRectangleFixture();if(f){initial.object.annotations=copy(savedRectangleFixture().object.annotations);initial.window_collection.windows[0].latest_observation_view_object_id='7'.repeat(32);}
  if(blocked==='pending')initial.pending_result={object_id:'c'.repeat(32),request_id:'keep-pending-result'};
  if(blocked==='unknown')initial.last_operation={state:'submitted',request_id:'keep-original-unknown'};
  const h=await harness(initial,f?{windowStates:[f.target]}:{});if(f)await h.finishWindows();selectSavedRoi(h);h.$('canvas').focus();
  if(blocked==='reason'){h.$('roi-reason').value='Keep unsaved observation';h.$('roi-reason').oninput();}
  if(blocked==='fields'){h.$('mark-text').value='Keep unsaved annotation label';h.$('mark-text').oninput();}
  if(blocked==='gesture'){h.event('pointerdown',60,50);h.event('pointermove',65,55);}
  await h.settle();const before=h.inspect(),saved=h.server(),calls=h.calls.length;let prevented=0;h.key('Delete',{target:h.$('canvas'),preventDefault(){prevented++;}});await h.settle();
  assert.equal(prevented,0,blocked);assert.equal(h.calls.length,calls,blocked);assert.equal(h.inspect().selectedId,before.selectedId,blocked);assert.deepEqual(h.inspect().draft,before.draft,blocked);assert.deepEqual(h.server().object.annotations,saved.object.annotations,blocked);assert.deepEqual(h.inspect().state.pending_result,before.state.pending_result,blocked);assert.deepEqual(h.inspect().state.last_operation,before.state.last_operation,blocked);
  if(blocked==='reason')assert.equal(h.$('roi-reason').value,'Keep unsaved observation');if(blocked==='fields')assert.equal(h.$('mark-text').value,'Keep unsaved annotation label');if(blocked==='gesture'){h.event('pointercancel');h.flush();}
 }
});

test('direct ROI: the explicit delete button uses the same saved-ROI gate and never deletes a selected peak',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);h.$('delete-roi').focus();await h.click('delete-roi');await h.finish();assert.equal(h.server().object.annotations[0].status,'retracted');assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'edit');
 const peak=await harness(humanPointFixture());peak.$('existing').value='human-A';peak.$('existing').onchange();peak.$('canvas').focus();let prevented=0;peak.key('Delete',{target:peak.$('canvas'),preventDefault(){prevented++;}});await peak.settle();assert.equal(prevented,0);assert.equal(peak.calls.length,0);assert.equal(peak.server().object.annotations[0].status,'hypothesized');
});

test('direct ROI: a retracted ROI cannot be reselected for FFT and becomes selectable only after undo restores its same identity',async()=>{
 const retired=savedRectangleFixture();retired.object.annotations[0].status='retracted';const legacy=await harness(retired);
 selectSavedRoi(legacy);assert.equal(legacy.inspect().selectedId,'');assert.equal(legacy.inspect().draft,null);await legacy.click('fft');assert.equal(legacy.calls.length,0,'a hidden historical rectangle cannot become an FFT input through a forced dropdown change');
 const h=await harness(savedRectangleFixture()),original=copy(h.server().object.annotations[0]);selectSavedRoi(h);h.$('canvas').focus();h.key('Delete',{target:h.$('canvas')});await h.settle();await h.finish();assert.equal(h.server().object.annotations[0].status,'retracted');
 const option=()=>h.$('existing').children.find(value=>value.value===original.annotation_id);assert.equal(option().disabled,true);const count=h.calls.length;selectSavedRoi(h);assert.equal(h.inspect().selectedId,'');assert.equal(h.inspect().draft,null);await h.click('fft');assert.equal(h.calls.length,count);
 await h.click('undo');await h.finish();assert.equal(h.server().object.annotations[0].annotation_id,original.annotation_id);assert.equal(h.server().object.annotations[0].status,original.status);assert.deepEqual(h.server().object.annotations[0].anchor,original.anchor);assert.equal(option().disabled,false);selectSavedRoi(h);assert.equal(h.inspect().selectedId,original.annotation_id);assert.deepEqual(h.inspect().draft.coordinates,original.anchor.coordinates);assert.equal(h.calls.some(call=>call.action==='mark'||call.action==='fft'),false);
 const mixed=savedRectangleFixture(),active=copy(mixed.object.annotations[0]);mixed.object.annotations[0].status='retracted';active.annotation_id='active-roi';active.anchor.coordinates=[70,40,130,100];mixed.object.annotations.push(active);const preserving=await harness(mixed);selectSavedRoi(preserving,'active-roi');const savedSelection=copy(preserving.inspect().draft);selectSavedRoi(preserving);assert.equal(preserving.inspect().selectedId,'active-roi');assert.deepEqual(preserving.inspect().draft,savedSelection);assert.equal(preserving.calls.length,0,'refusing a withdrawn row must not discard an existing legal selection');
});

test('direct ROI: Delete and Undo retire an old camera refusal before FFT and explicit workspace Save',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=copy(savedRectangleFixture().object.annotations);f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};
 const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();selectSavedRoi(h);let release;h.delayWindowCamera(new Promise(resolve=>{release=resolve;}));h.$('zoom').value='2';h.$('zoom').oninput();const oldMetadata=h.finishWindows();await h.settle();const obsolete=h.windowMetadataCalls.filter(value=>value.action==='window-camera').at(-1);assert.equal(obsolete.params.object_id,f.source.object.object_id);
 h.$('canvas').focus();h.key('Delete',{target:h.$('canvas')});await h.settle();await h.finish();assert.equal(h.server().object.annotations[0].status,'retracted');assert.notEqual(h.inspect().state.object.object_id,obsolete.params.object_id);release();await assert.doesNotReject(oldMetadata);h.delayWindowCamera(null);
 await h.click('undo');await h.finish();selectSavedRoi(h);const restored=h.inspect().state.object.object_id;assert.equal(h.server().object.annotations[0].status,'hypothesized');assert.equal(h.inspect().busy,false);assert.equal(h.inspect().autoFailed,false);
 await h.click('fft');const fft=h.calls.find(value=>value.action==='fft');assert.ok(fft,h.$('message').textContent);assert.equal(fft.expected_object_id,restored);assert.deepEqual(fft.params.selection.coordinates,f.source.object.annotations[0].anchor.coordinates);assert.equal(h.windowMetadataCalls.filter(value=>value.action==='window-camera'&&value.params.object_id===obsolete.params.object_id).length,1,'an old preference is never retried');
 const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);assert.equal(h.actionTrace.filter(action=>action==='save').length,1);assert.deepEqual(h.calls.map(value=>value.action),['edit','edit','fft']);
});

test('save status: accepted annotation B stays pending until its final draft publication finishes',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=copy(savedRectangleFixture().object.annotations);f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();selectSavedRoi(h);await h.settle();
 h.$('mark-text').value='ROI B';h.$('mark-text').oninput();await h.settle();assert.match(h.$('workspace-save-status').textContent,/未保存修改/);let actionDone,draftDone;h.delayAction(new Promise(resolve=>{actionDone=resolve;}));const saving=h.click('save-mark');await h.settle();assert.equal(h.calls.at(-1).action,'edit');h.delayDraft(new Promise(resolve=>{draftDone=resolve;}));actionDone();await h.settle();
 assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().busy,false);assert.equal(h.inspect().state.object.annotations[0].text,'ROI B');assert.equal(h.inspect().state.workspace_analysis.status,'clean');const during=h.$('workspace-save-status').textContent;
 draftDone();await saving;await h.finish();h.delayDraft(null);const next=h.server();next.workspace_analysis={...next.workspace_analysis,status:'dirty',dirty:true,working_revision:2};next.state_revision++;h.setServer(next);await h.poll();await h.settle();assert.match(during,/处理中.*待核对/);assert.match(h.$('workspace-save-status').textContent,/未保存修改/);assert.doesNotMatch(h.$('workspace-save-status').textContent,/处理中/);assert.equal(h.actionTrace.filter(action=>action==='save').length,0);
});

test('direct ROI: property retraction clears its still-bound selection but preserves a later independent temporary ROI',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);h.$('status').value='retracted';h.$('status').oninput();await h.click('save-mark');await h.finish();
 assert.equal(h.server().object.annotations[0].status,'retracted');assert.equal(h.inspect().selectedId,'');assert.equal(h.inspect().draft,null);const count=h.calls.length;await h.click('fft');assert.equal(h.calls.length,count,'the retracted saved rectangle cannot remain an implicit FFT selection');assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].annotation_id,'roi-stable');
 const later=await harness(savedRectangleFixture());selectSavedRoi(later);let release;later.delayAction(new Promise(resolve=>{release=resolve;}));later.$('status').value='retracted';later.$('status').oninput();const saving=later.click('save-mark');await later.settle();
 roiStroke(later,'rectangle',[5,5],[15,15]);const temporary=copy(later.inspect().draft);assert.equal(later.inspect().selectedId,'');assert.deepEqual(temporary.coordinates,[25,17,35,27]);release();await saving;await later.finish();
 assert.equal(later.server().object.annotations[0].status,'retracted');assert.equal(later.inspect().selectedId,'');assert.deepEqual(later.inspect().draft,temporary,'a late retraction acknowledgement must preserve a new independent selection');await later.click('fft');const fft=later.calls.find(call=>call.action==='fft');assert.ok(fft);assert.deepEqual(fft.params.selection.coordinates,temporary.coordinates);assert.equal(later.calls.filter(call=>call.action==='edit').length,1);
});

test('ROI tool saves one stable rectangle with an empty reason and verifies it with two real state reads',async()=>{
 const h=await harness(emptyRoiFixture()),reads=h.getCalls.length;roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.finishRoi();await h.settle();
 assert.equal(h.calls.length,1);const save=h.calls[0];assert.equal(save.action,'mark');assert.equal(save.params.note,'');assert.equal(save.params.purpose,'resumable_observation');assert.equal(save.params.selection_origin,'researcher');assert.match(save.params.annotation_id,/^[A-Za-z0-9_-]{1,64}$/);assert.deepEqual(save.params.selection.coordinates,[30.25,23.75,64.625,57.125]);
 assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,2);assert.equal(h.server().object.annotations[0].annotation_id,save.params.annotation_id);assert.deepEqual(h.inspect().draft.coordinates,save.params.selection.coordinates);assert.equal(h.inspect().roiCreationRecovery,null);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.some(call=>call.action==='fft'),false);
});
test('the explicit observation-reason save still refuses blank text for a temporary rectangle',async()=>{
 const h=await harness(emptyRoiFixture());roiStroke(h,'rectangle',[10,10],[40,35]);await h.click('save-observation');assert.equal(h.calls.length,0);assert.equal(h.server().object.annotations.length,0);assert.match(h.$('message').textContent,/填写观察理由/);
});
test('three ROI strokes create independent stable rectangles that remain individually selectable',async()=>{
 const h=await harness(emptyRoiFixture()),strokes=[[[5,5],[25,25]],[[45,8],[65,28]],[[85,45],[110,70]]];
 for(const [start,end]of strokes){roiStroke(h,'roi',start,end);await h.finishRoi();await h.settle();}
 const saved=h.server().object.annotations;assert.equal(saved.length,3);assert.equal(h.calls.filter(call=>call.action==='mark').length,3);assert.equal(new Set(saved.map(mark=>mark.annotation_id)).size,3);assert.deepEqual(saved.map(mark=>mark.anchor.coordinates),[[25,17,45,37],[65,20,85,40],[105,57,130,82]]);
 const count=h.calls.length;for(const mark of saved){h.$('existing').value=mark.annotation_id;h.$('existing').onchange();h.flush();assert.equal(h.$('mark-id').value,mark.annotation_id);assert.deepEqual(h.inspect().draft.coordinates,mark.anchor.coordinates);}assert.equal(h.calls.length,count);assert.equal(h.inspect().roiCreationRecovery,null);
});
test('historical FFT input keeps temporary exploration but refuses ROI creation, geometry edits and reason saves',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=copy(savedRectangleFixture().object.annotations);f.source.window_collection.windows[0].latest_observation_view_object_id='7'.repeat(32);const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();assert.equal(h.$('view-latest-roi').hidden,false);
 roiStroke(h,'roi',[10,10],[40,40]);await h.finishRoi();assert.equal(h.calls.length,0);assert.match(h.$('message').textContent,/查看最新 ROI/);
 h.$('mode').value='select';h.event('pointerdown',60,50);h.event('pointerup',70,60);h.flush();assert.equal(h.calls.length,0);assert.match(h.$('message').textContent,/查看最新 ROI/);
 roiStroke(h,'rectangle',[5,5],[15,15]);assert.deepEqual(h.inspect().draft.coordinates,[25,17,35,27]);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);
 h.$('existing').value='roi-stable';h.$('existing').onchange();h.$('roi-reason').value='Do not overwrite a later ROI revision';h.$('roi-reason').oninput();await h.click('save-observation');assert.equal(h.calls.length,0);assert.match(h.$('message').textContent,/查看最新 ROI/);assert.equal(h.$('roi-reason').value,'Do not overwrite a later ROI revision');
});
test('latest-ROI navigation explicitly opens its saved revision through existing history without computing FFT',async()=>{
 const f=windowActivationFixture(),latestId='7'.repeat(32);f.source.window_collection.windows[0].latest_observation_view_object_id=latestId;const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();
 const showSaved=(object)=>current=>{current.object=copy(object);current.window_collection.windows[0].object_id=object.object_id;current.window_collection.revision++;current.state_revision++;current.edit_state={...current.edit_state,draft_revision:current.edit_state.draft_revision+1,base_object_id:object.object_id};delete current.window_collection.windows[0].view_context;return current;};
 h.actionResult(showSaved({...copy(f.source.object),object_id:latestId}));await h.click('view-latest-roi');assert.equal(h.inspect().state.object.object_id,latestId);assert.equal(h.calls.at(-1).action,'show');assert.equal(h.calls.at(-1).params.object_id,latestId);assert.equal(h.calls.some(call=>call.action==='fft'),false);assert.equal(h.$('view-latest-roi').hidden,true);assert.equal(h.$('view-back').disabled,false);
 h.actionResult(showSaved(f.source.object));await h.click('view-back');assert.equal(h.calls.at(-1).params.object_id,f.source.object.object_id);assert.equal(h.inspect().state.object.object_id,f.source.object.object_id);assert.equal(h.$('view-forward').disabled,false);assert.equal(h.$('view-latest-roi').hidden,false);assert.equal(h.calls.some(call=>['fft','preview'].includes(call.action)),false);
});
test('latest ROI with a moved stable annotation keeps an older floating selection explicitly temporary until the researcher changes it',async()=>{
 const f=windowActivationFixture(),latestId='7'.repeat(32),original=copy(f.source.selection.coordinates),moved=[75.2,25.5,100.7,70.1],annotationId='same-roi-1';
 const roi={annotation_id:annotationId,kind:'rectangle',text:'ROI 1',note:'Original region',status:'hypothesized',purpose:'resumable_observation',observation_contract_version:1,selection_origin:'researcher',selection_origin_basis:'caller_reported_not_authenticated',anchor:{coordinate_space:'source_pixels',source_object_id:sourceId,coordinates:copy(original)}};
 f.source.object.annotations=[roi];f.source.window_collection.windows[0].view_context.selected_annotation_id=annotationId;f.source.window_collection.windows[0].latest_observation_view_object_id=latestId;const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();assert.equal(h.$('existing').value,annotationId);
 h.actionResult(current=>{current.object={...copy(current.object),object_id:latestId,annotations:[{...copy(roi),anchor:{...copy(roi.anchor),coordinates:copy(moved)}}]};current.selection=null;current.window_collection.windows[0].object_id=latestId;delete current.window_collection.windows[0].view_context;current.window_collection.revision++;current.state_revision++;current.edit_state={...current.edit_state,draft_revision:current.edit_state.draft_revision+1,selection:null,annotation_edit:null,base_object_id:latestId};return current;});
 await h.click('view-latest-roi');assert.equal(h.inspect().state.object.object_id,latestId);assert.deepEqual(h.inspect().draft.coordinates,original);assert.equal(h.$('existing').value,'');assert.match(h.$('current-roi').textContent,/临时 ROI/);assert.doesNotMatch(h.$('current-roi').textContent,/当前 ROI：ROI 1/);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,moved);assert.deepEqual(h.calls.map(call=>call.action),['show']);
 await h.click('fft');const fft=h.calls.find(call=>call.action==='fft');assert.ok(fft,'only an explicit FFT click submits the retained temporary selection');assert.deepEqual(fft.params.selection.coordinates,original);assert.deepEqual(coordinates.selectionRectangle(fft.params.selection),[30,20,62,49]);assert.notDeepEqual(coordinates.selectionRectangle(fft.params.selection),[75,25,101,71]);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,moved);assert.deepEqual(f.source.object.annotations[0].anchor.coordinates,original);
});
test('saved rectangle interior movement clamps the whole ROI to the exact source support',async()=>{
 const h=await harness(savedRectangleFixture());h.$('mode').value='select';h.event('pointerdown',60,50);h.event('pointerup',1000,-1000);h.flush();await h.settle();await h.finish();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].annotation_id,'roi-stable');assert.deepEqual(h.calls[0].params.updates[0].coordinates,[68,12,148,72]);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,[68,12,148,72]);assert.equal(h.server().object.annotations[0].annotation_id,'roi-stable');assert.equal(h.calls.some(call=>call.action==='mark'||call.action==='fft'),false);
});
for(const [handle,start,end,expected]of [
 ['nw',[20,20],[-100,-100],[20,12,120,92]],['n',[60,20],[60,-100],[40,12,120,92]],['ne',[100,20],[300,-100],[40,12,148,92]],['e',[100,50],[300,50],[40,32,148,92]],
 ['se',[100,80],[300,300],[40,32,148,108]],['s',[60,80],[60,300],[40,32,120,108]],['sw',[20,80],[-100,300],[20,32,120,108]],['w',[20,50],[-100,50],[20,32,120,92]]
])test(`saved rectangle ${handle} handle resizes only its intended edges and clamps finite coordinates`,async()=>{
 const h=await harness(savedRectangleFixture());h.$('mode').value='select';h.event('pointerdown',...start);h.event('pointerup',...end);h.flush();await h.settle();await h.finish();assert.equal(h.calls.length,1);const update=h.calls[0].params.updates[0];assert.equal(update.annotation_id,'roi-stable');assert.deepEqual(update.coordinates,expected);assert.ok(update.coordinates.every(Number.isFinite));assert.ok(update.coordinates[0]<update.coordinates[2]&&update.coordinates[1]<update.coordinates[3]);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,expected);
});
for(const mode of ['rectangle','select'])test(`legacy ${mode} drawing remains a temporary rectangle that can move and resize without provider writes`,async()=>{
 const h=await harness(emptyRoiFixture());roiStroke(h,mode,[20,20],[100,80]);assert.deepEqual(h.inspect().draft.coordinates,[40,32,120,92]);h.$('mode').value='select';h.event('pointerdown',60,50);h.event('pointerup',65,55);h.flush();assert.deepEqual(h.inspect().draft.coordinates,[45,37,125,97]);
 h.event('pointerdown',105,55);h.event('pointerup',1000,55);h.flush();await h.settle();assert.deepEqual(h.inspect().draft.coordinates,[45,37,148,97]);assert.equal(h.calls.length,0);assert.equal(h.server().object.annotations.length,0);assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().roiCreationRecovery,null);
});
for(const end of [[20.25,20.75],[20.25,60.5]])test(`zero-area ROI ending at ${end.join(',')} does not create a scientific annotation`,async()=>{
 const h=await harness(emptyRoiFixture());roiStroke(h,'roi',[20.25,20.75],end);await h.finishRoi();await h.settle();assert.equal(h.calls.length,0);assert.equal(h.server().object.annotations.length,0);assert.equal(h.inspect().roiCreationRecovery,null);
});
test('new strokes and FFT stay blocked throughout delayed ROI submission and both-readback verification',async()=>{
 const h=await harness(emptyRoiFixture());let submit,read;h.delayAction(new Promise(resolve=>{submit=resolve;}));h.delayState(new Promise(resolve=>{read=resolve;}));const reads=h.getCalls.length;
 roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.settle();assert.equal(h.calls.length,1);assert.equal(h.server().object.annotations.length,0);const exact=copy(h.inspect().draft.coordinates);
 roiStroke(h,'roi',[70,10],[110,65]);await h.click('fft');assert.equal(h.inspect().drag,null);assert.deepEqual(h.inspect().draft.coordinates,exact);assert.equal(h.calls.length,1);
 submit();await h.settle();assert.equal(h.server().object.annotations.length,1);assert.equal(h.inspect().observationSavePhase,'verifying');roiStroke(h,'roi',[75,12],[115,75]);await h.click('fft');assert.deepEqual(h.inspect().draft.coordinates,exact);assert.equal(h.calls.length,1);
 read();await h.finishRoi();await h.settle();assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,2);assert.equal(h.calls.filter(call=>call.action==='mark').length,1);assert.equal(h.calls.some(call=>call.action==='fft'),false);assert.equal(h.inspect().roiCreationRecovery,null);
});
test('ROI readback failure retains the exact rectangle and only an explicit recovery can finish verification',async()=>{
 const h=await harness(emptyRoiFixture());h.failStateRead();roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.finishRoi();await h.settle();const expected=copy(h.calls[0].params.selection.coordinates),originalId=h.calls[0].params.annotation_id;
 assert.equal(h.calls.length,1);assert.equal(h.server().object.annotations.length,1);assert.deepEqual(h.inspect().draft.coordinates,expected);assert.deepEqual(h.inspect().roiCreationRecovery.coordinates,expected);assert.equal(h.inspect().roiCreationRecovery.annotation_id,originalId);assert.equal(h.inspect().dirty,true);
 roiStroke(h,'roi',[75,12],[115,75]);await h.click('fft');await h.settle();assert.equal(h.calls.length,1);assert.deepEqual(h.inspect().draft.coordinates,expected);
 await h.click('recover');await h.finishRoi();await h.settle();assert.equal(h.calls.filter(call=>call.action==='mark').length,1);assert.equal(h.calls.some(call=>call.action==='fft'),false);assert.equal(h.server().object.annotations[0].annotation_id,originalId);assert.deepEqual(h.inspect().draft.coordinates,expected);assert.equal(h.inspect().roiCreationRecovery,null);assert.equal(h.inspect().dirty,false);
});
test('an unknown ROI save preserves stable intent and queries only its original request instead of replaying mark',async()=>{
 const h=await harness(emptyRoiFixture());h.failAction('Synthetic ROI reply lost. Original request_id=roi-original-request; query it');roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.finishRoi();await h.settle();const submitted=h.calls[0],recovery=h.inspect().roiCreationRecovery,expected=copy(submitted.params.selection.coordinates);
 assert.equal(h.calls.length,1);assert.equal(recovery.request_id,'roi-original-request');assert.equal(recovery.annotation_id,submitted.params.annotation_id);assert.deepEqual(recovery.coordinates,expected);assert.deepEqual(h.inspect().draft.coordinates,expected);assert.equal(h.inspect().dirty,true);
 roiStroke(h,'roi',[75,12],[115,75]);await h.click('fft');await h.settle();assert.equal(h.calls.length,1);assert.deepEqual(h.inspect().draft.coordinates,expected);
 const saved=h.server(),{panel:unusedPanel,...anchor}=submitted.params.selection;saved.object.object_id='d'.repeat(32);saved.object.request_id='roi-original-request';saved.object.annotations=[{annotation_id:submitted.params.annotation_id,kind:'rectangle',anchor:copy(anchor),text:submitted.params.text,color:submitted.params.color,status:'hypothesized',note:'',purpose:'resumable_observation',observation_contract_version:1,selection_origin:'researcher',selection_origin_basis:'caller_reported_not_authenticated'}];saved.selection=copy(submitted.params.selection);saved.edit_state={...saved.edit_state,dirty:false,gesture_active:false,annotation_edit:null};h.actionResult(saved);h.recoverResponse({action:'recover',state:'completed',object_id:saved.object.object_id,request_id:'roi-original-request',annotation_ids:[submitted.params.annotation_id]});
 const reads=h.getCalls.length;await h.click('recover');await h.finishRoi();await h.settle();assert.equal(h.calls.find(call=>call.action==='recover').params.request_id,'roi-original-request');assert.equal(h.calls.filter(call=>call.action==='mark').length,1);assert.equal(h.calls.filter(call=>call.action==='recover').length,1);assert.equal(h.calls.some(call=>call.action==='fft'),false);assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,2);assert.equal(h.server().object.annotations[0].annotation_id,submitted.params.annotation_id);assert.deepEqual(h.inspect().draft.coordinates,expected);assert.equal(h.inspect().roiCreationRecovery,null);
});
test('not-submitted recovery leaves ROI temporary and a later explicit save creates the observation',async()=>{
 const h=await harness(emptyRoiFixture());h.failAction('Original request_id=roi-not-submitted; query it');roiStroke(h,'roi',[10.25,11.75],[44.625,45.125]);await h.finishRoi();await h.settle();const geometry=copy(h.inspect().draft.coordinates);assert.ok(h.inspect().roiCreationRecovery);unsubmittedRecoveryReply(h,'roi-not-submitted');const reads=h.getCalls.length;await h.click('recover');await h.finishRoi();await h.settle();
 assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().roiCreationRecovery,null);assert.deepEqual(h.inspect().draft.coordinates,geometry);assert.equal(h.server().object.annotations.length,0);assert.equal(h.calls.filter(c=>c.action==='mark').length,1);assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,0,'not-submitted is not a saved ROI needing a fabricated readback');assert.match(h.$('current-roi').textContent,/临时/);
 await h.click('save-mark');await h.finishRoi();await h.settle();assert.equal(h.calls.filter(c=>c.action==='mark').length,2);assert.equal(h.server().object.annotations.length,1);assert.deepEqual(h.server().object.annotations[0].anchor.coordinates,geometry);assert.equal(h.server().object.annotations[0].purpose,'resumable_observation');assert.equal(h.calls.some(c=>c.action==='fft'),false);
});

test('Agent handoff confirms its draft delivery and rereads current state without science',async()=>{
 const h=await harness(handoffFixture()),reads=h.getCalls.length,posts=h.draftCalls.length;
 await h.click('agent-continue');
 assert.equal(h.$('agent-handoff-dialog').open,true,String(h.$('message').textContent));
 assert.ok(h.draftCalls.length>posts,'Explicit current handoff acknowledgement is required');
 assert.equal(h.draftCalls.at(-1).params.confirm_persistence,true);
 assert.ok(h.getCalls.slice(reads).includes('/api/state'),'Old browser snapshot is not a fresh handoff');
 assert.deepEqual(h.calls,[]);assert.match(h.$('agent-prompt').value,/image_panel_current/);
});

test('failed draft delivery cannot silently produce a continuation prompt; explicit retry can',async()=>{
 const h=await harness(handoffFixture()),reads=h.getCalls.length;h.failDraft();
 await h.click('agent-continue');
 assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/交接.*保存|保存.*确认/);
 assert.deepEqual(h.getCalls.slice(reads),[]);assert.deepEqual(h.calls,[]);
 await h.click('agent-continue');assert.equal(h.$('agent-handoff-dialog').open,true,String(h.$('message').textContent));assert.deepEqual(h.calls,[]);
});

test('result queued after last browser load blocks handoff instead of using stale local readiness',async()=>{
 const h=await harness(handoffFixture()),server=h.server();server.pending_result={object_id:'d'.repeat(32),request_id:'already-computed'};h.setServer(server);
 await h.click('agent-continue');assert.notEqual(h.$('agent-handoff-dialog').open,true);
 assert.match(h.$('message').textContent,/待接纳/);assert.equal(h.server().pending_result.request_id,'already-computed');assert.deepEqual(h.calls,[]);
});

test('changed current view is refused during handoff, not silently adopted',async()=>{
 const h=await harness(handoffFixture()),server=h.server();server.object.object_id='d'.repeat(32);h.setServer(server);
 await h.click('agent-continue');assert.notEqual(h.$('agent-handoff-dialog').open,true);
 assert.match(h.$('message').textContent,/改变|变化/);assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.calls,[]);
});


test('measurement selection during a delayed handoff read invalidates the old prompt and publishes new selection',async()=>{
 const s=handoffFixture();s.object.annotations.push({annotation_id:'point-b',kind:'point',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[70,60]}});
 const h=await harness(s);let release;h.delayState(new Promise(resolve=>release=resolve));
 const handing=h.click('agent-continue');await h.settle();
 const revision=h.inspect().draftRevision;
 h.selectMeasurement({object_id:'e'.repeat(32),annotation_id:'point-b',same_grid:true,visible_in_current_view:true,annotation_matches_current:true});
 await h.settle();release();await handing;
 assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/版本已改变/);
 assert.ok(h.inspect().draftRevision>revision);assert.deepEqual(h.server().selection.coordinates,[70,60]);
 assert.deepEqual(h.calls,[]);
});

test('an action with lost response during a delayed handoff read invalidates its earlier ready snapshot',async()=>{
 const h=await harness(handoffFixture());h.draw('rectangle');await h.settle();
 let release;h.delayState(new Promise(resolve=>release=resolve));
 const handing=h.click('agent-continue');await h.settle();
 h.failAction();await h.click('fft');assert.equal(h.inspect().busy,false);
 release();await handing;
 assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/版本已改变/);
 assert.equal(h.server().last_operation.request_id,'controlled-lost-request');assert.equal(h.calls.length,1);
});

test('selection changed while draft confirmation is in flight requires a new handoff',async()=>{
 const h=await harness(handoffFixture());let release;h.delayDraft(new Promise(resolve=>release=resolve));
 const handing=h.click('agent-continue');await h.settle();h.draw('rectangle');release();await handing;
 assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/版本已改变/);assert.deepEqual(h.calls,[]);
});


test('a stale AI view read cannot clear a human ROI drawn while refresh was waiting',async()=>{
 const h=await harness(handoffFixture()),next=h.server();next.object.object_id='d'.repeat(32);
 next.object.panels=[{domain:'frequency',source_object_id:'e'.repeat(32),fft_shape_yx:[32,32],image_rect_xyxy:[0,0,32,32]}];next.selection=null;next.state_revision=2;h.setServer(next);
 let release;h.delayState(new Promise(resolve=>release=resolve));const refreshing=h.click('reload');await h.settle();
 h.draw('rectangle');const human=h.inspect();assert.ok(human.draft);assert.equal(human.dirty,false);
 release();await refreshing;
 assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().draft,human.draft);
 assert.equal(h.inspect().pending.object.object_id,next.object.object_id,'late view is retained for explicit acceptance');
});


for(const button of ['accept-agent-result','discard-local','discard-draft'])test(`${button} cannot authorize overwriting edits made during its state read`,async()=>{
 const h=await harness(handoffFixture());
 if(button==='accept-agent-result'){
  h.$('gamma').value='1.9';h.$('gamma').oninput();const next=h.server();next.object.object_id='d'.repeat(32);next.state_revision=2;h.setServer(next);
  await h.click('reload');assert.ok(h.inspect().pending);h.$('gamma').value='1';h.$('gamma').oninput();await h.settle();
 }
 let release;h.delayState(new Promise(resolve=>release=resolve));const reading=h.click(button);await h.settle();
 h.draw('rectangle');const human=h.inspect().draft;release();await reading;
 assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().draft,human);assert.deepEqual(h.calls,[]);
 assert.match(h.$('message').textContent,/读取期间有新操作/);
 if(button==='accept-agent-result')assert.ok(h.inspect().pending,'explicit acceptance must not clear the notice before a successful read');
});

test('discarding toward a cached pending view stops after a newer edit during image decoding',async()=>{
 const h=await harness(handoffFixture());h.$('gamma').value='1.9';h.$('gamma').oninput();
 const next=h.server();next.object.object_id='d'.repeat(32);next.object.panels=[{domain:'frequency',source_object_id:'e'.repeat(32),fft_shape_yx:[32,32],image_rect_xyxy:[0,0,32,32]}];next.selection=null;next.state_revision=2;h.setServer(next);await h.click('reload');
 let release;h.delayDecode(new Promise(resolve=>release=resolve));const reading=h.click('discard-draft');await h.settle();h.draw('rectangle');const human=h.inspect().draft;release();await reading;
 assert.equal(h.inspect().state.object.object_id,viewId);assert.deepEqual(h.inspect().draft,human);assert.ok(h.inspect().pending);assert.deepEqual(h.calls,[]);
});


test('cancelled mark selection invalidates an in-flight handoff and publishes its retained selection',async()=>{
 for(const ending of ['pointercancel','lostpointercapture']){
  const s=handoffFixture();s.object.annotations.push({annotation_id:'point-b',kind:'point',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[70,60]}});
  const h=await harness(s);let release;h.delayState(new Promise(resolve=>release=resolve));const handing=h.click('agent-continue');await h.settle();
  h.$('mode').value='select';h.event('pointerdown',50,48);h.event(ending,50,48);await h.settle();release();await handing;
  assert.notEqual(h.$('agent-handoff-dialog').open,true);assert.match(h.$('message').textContent,/版本已改变/);
  assert.deepEqual(h.inspect().draft.coordinates,[70,60]);assert.deepEqual(h.server().selection.coordinates,[70,60]);assert.deepEqual(h.calls,[]);
 }
});

test('resumable save declares stable researcher intent and reads actual handoff before readiness',async()=>{
 const s=handoffFixture();s.object.annotations=[];const h=await harness(s);h.draw('rectangle');
 h.$('roi-reason').value='  Inspect supplied texture, physical cause unknown  ';h.$('roi-reason').oninput();const reads=h.getCalls.length;
 await h.click('save-observation');await h.settle();
 assert.equal(h.calls.length,1);const p=h.calls[0].params;
 assert.match(p.annotation_id,/^[A-Za-z0-9_-]{1,64}$/);assert.equal(p.purpose,'resumable_observation');assert.equal(p.selection_origin,'researcher');assert.equal(p.note,'  Inspect supplied texture, physical cause unknown  ');
 assert.ok(h.getCalls.slice(reads).filter(p=>p==='/api/state').length>=2,'Saved annotation and clean current handoff both need real readback');
 assert.match(h.$('message').textContent,/已记录并读回可接续.*调用者声明.*不确认物相.*Ctrl\+S 保存工作区/);assert.equal(h.inspect().dirty,false);
});
test('a new ROI observation is verified under an existing pending result without accepting that result',async()=>{
 const s=handoffFixture();s.object.annotations=[];s.pending_result={object_id:'d'.repeat(32),request_id:'older-saved-result'};const h=await harness(s);h.draw('rectangle');h.$('roi-reason').value='Save this observation before dealing with the pending result';h.$('roi-reason').oninput();const reads=h.getCalls.length;
 await h.click('save-observation');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'mark');assert.deepEqual(h.server().pending_result,s.pending_result);assert.deepEqual(h.inspect().state.pending_result,s.pending_result);assert.equal(h.inspect().dirty,false);
 assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,2);assert.equal(h.draftCalls.at(-1).params.confirm_persistence,true);assert.equal(h.$('agent-continue').disabled,true);assert.match(h.$('message').textContent,/已保存并读回核对.*待查看结果.*交给 Agent/);assert.equal(JSON.parse(h.$('performance-data').textContent).observation_save.outcome,'saved_handoff_blocked');
});
test('updating a saved observation reason under pending keeps its identity and performs both readbacks',async()=>{
 const s=handoffFixture(),mark=s.object.annotations[0];Object.assign(mark,{purpose:'resumable_observation',observation_contract_version:1,selection_origin:'researcher',selection_origin_basis:'caller_reported_not_authenticated'});s.selection={...copy(mark.anchor),kind:'rectangle',panel:copy(panel)};s.pending_result={object_id:'d'.repeat(32),request_id:'older-saved-result'};
 const h=await harness(s);h.$('existing').value=mark.annotation_id;h.$('existing').onchange();h.$('roi-reason').value='Updated reason, original pending still needs review';h.$('roi-reason').oninput();const saved=h.server();saved.object.object_id='e'.repeat(32);saved.object.annotations[0].note=h.$('roi-reason').value;h.actionResult(saved);const reads=h.getCalls.length;
 await h.click('save-observation');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].annotation_id,mark.annotation_id);assert.equal(h.inspect().state.object.annotations[0].annotation_id,mark.annotation_id);assert.equal(h.inspect().state.object.annotations[0].note,'Updated reason, original pending still needs review');assert.equal(h.inspect().dirty,false);
 assert.deepEqual(h.inspect().state.pending_result,s.pending_result);assert.equal(h.getCalls.slice(reads).filter(url=>url==='/api/state').length,2);assert.equal(h.$('agent-continue').disabled,true);assert.match(h.$('message').textContent,/已保存并读回核对.*待查看结果/);
});
test('a newer reason during pending observation readback remains a draft without replaying the save',async()=>{
 for(const updateExisting of [false,true]){
  const s=handoffFixture(),mark=s.object.annotations[0];if(updateExisting){Object.assign(mark,{purpose:'resumable_observation',observation_contract_version:1,selection_origin:'researcher',selection_origin_basis:'caller_reported_not_authenticated'});s.selection={...copy(mark.anchor),kind:'rectangle',panel:copy(panel)};}else s.object.annotations=[];s.pending_result={object_id:'d'.repeat(32),request_id:'older-saved-result'};const h=await harness(s);if(updateExisting){h.$('existing').value=mark.annotation_id;h.$('existing').onchange();}else h.draw('rectangle');h.$('roi-reason').value='Submitted while pending';h.$('roi-reason').oninput();if(updateExisting){const saved=h.server();saved.object.object_id='e'.repeat(32);saved.object.annotations[0].note='Submitted while pending';h.actionResult(saved);}let release;h.delayState(new Promise(resolve=>{release=resolve;}));
  const saving=h.click('save-observation');await h.settle();assert.equal(h.calls.length,1);assert.equal(h.calls[0].action,updateExisting?'edit':'mark');h.$('roi-reason').value='Newer reason must remain local';h.$('roi-reason').oninput();release();await saving;await h.settle();assert.equal(h.$('roi-reason').value,'Newer reason must remain local');assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,1);assert.deepEqual(h.inspect().state.pending_result,s.pending_result);assert.equal(h.server().object.annotations[0].note,'Submitted while pending');assert.match(h.$('message').textContent,/新编辑.*保留新草稿/);
 }
});

test('observation save confirms coalesced handoff persistence and renders the final readback without reload',async()=>{
 const s=handoffFixture();s.object.annotations=[];const h=await harness(s);h.coalesceDrafts();h.draw('rectangle');
 h.$('roi-reason').value='Saved with actual handoff acknowledgement';h.$('roi-reason').oninput();
 await h.click('save-observation');await h.settle();
 assert.equal(h.calls.length,1);assert.equal(h.draftCalls.at(-1).params.confirm_persistence,true);
 assert.equal(h.server().draft_persistence.pending,false);assert.equal(h.inspect().state.draft_persistence.pending,false);
 assert.equal(h.$('agent-continue').disabled,false);assert.match(h.$('message').textContent,/已记录并读回可接续.*Ctrl\+S 保存工作区/);
 assert.match(h.$('research-count').textContent,/1 处已记录/);
 const trace=JSON.parse(h.$('performance-data').textContent).observation_save;
 assert.equal(trace.outcome,'ready');assert.ok(trace.elapsed_ms.readback_2_end>=trace.elapsed_ms.readback_2_start);
 assert.ok(trace.elapsed_ms.final_ui>=trace.elapsed_ms.readback_2_end);
});

test('saved object awaiting readback is distinguished from submission and keeps reason locked until verification',async()=>{
 const s=handoffFixture();s.object.annotations=[];const h=await harness(s);h.draw('rectangle');
 h.$('roi-reason').value='Retain until checked';h.$('roi-reason').oninput();let submit,read;
 h.delayAction(new Promise(resolve=>submit=resolve));h.delayState(new Promise(resolve=>read=resolve));
 const saving=h.click('save-observation');await h.settle();
 assert.match(h.$('observation-draft-state').textContent,/正在提交/);assert.equal(h.server().object.annotations.length,0);
 submit();await h.settle();assert.equal(h.server().object.annotations.length,1);
 assert.match(h.$('observation-draft-state').textContent,/对象已保存.*核对交接/);
 assert.equal(h.$('roi-reason').disabled,true);assert.equal(h.$('roi-reason').value,'Retain until checked');assert.equal(h.$('agent-continue').disabled,true);
 read();await saving;assert.equal(h.$('roi-reason').disabled,false);assert.equal(h.$('agent-continue').disabled,false);
});

test('pending saved result with no draft never asks for an imaginary discard or invents Agent provenance',async()=>{
 const s=handoffFixture();s.pending_result={object_id:'d'.repeat(32),request_id:'agent-word-in-id-is-not-provenance'};const h=await harness(s);
 assert.equal(h.$('pending-result').hidden,false);assert.equal(h.$('discard-draft').hidden,true);
 assert.equal(h.$('accept-agent-result').disabled,false);assert.match(h.$('pending-message').textContent,/有新结果等待查看/);
 assert.doesNotMatch(h.$('pending-message').textContent,/草稿|Agent/);assert.equal(h.$('accept-agent-result').textContent,'查看保存结果');
 h.$('gamma').value='1.8';h.$('gamma').oninput();assert.equal(h.$('discard-draft').hidden,false);assert.equal(h.$('accept-agent-result').disabled,true);
 assert.match(h.$('pending-message').textContent,/保存、撤销或明确放弃/);
 h.$('gamma').value='1';h.$('gamma').oninput();assert.equal(h.$('discard-draft').hidden,true);assert.equal(h.$('accept-agent-result').disabled,false);
 assert.deepEqual(h.calls,[]);assert.deepEqual(h.server().pending_result,s.pending_result);
});

test('pending result cannot be accepted during a gesture and an orphaned draft still offers explicit discard',async()=>{
 const s=handoffFixture();s.pending_result={object_id:'d'.repeat(32),request_id:'saved-result'};const h=await harness(s);
 h.$('mode').value='rectangle';h.event('pointerdown',10,10);h.flush();assert.equal(h.$('accept-agent-result').disabled,true);
 assert.equal(h.$('discard-draft').hidden,true);assert.match(h.$('pending-message').textContent,/结束当前手势/);
 h.event('pointercancel',10,10);h.flush();assert.equal(h.$('accept-agent-result').disabled,false);assert.deepEqual(h.calls,[]);
 s.edit_state.dirty=true;const orphan=await harness(s);assert.equal(orphan.$('discard-draft').hidden,false);assert.equal(orphan.$('accept-agent-result').disabled,true);
});

test('resumable oversized Unicode draft is retained verbatim with no provider dispatch',async()=>{
 const h=await harness(handoffFixture());h.draw('rectangle');const note='😀'.repeat(501);
 h.$('roi-reason').value=note;h.$('roi-reason').oninput();await h.click('save-observation');
 assert.equal(h.calls.length,0);assert.equal(h.$('roi-reason').value,note);assert.equal(h.inspect().dirty,true);
 assert.match(h.$('message').textContent,/note: actual_length=1002; limit=1000 UTF-16.*no truncation/);
});

test('a later reason edit during observation readback cannot be cleared by the old save',async()=>{
 const s=handoffFixture();s.object.annotations=[];const h=await harness(s);h.draw('rectangle');
 h.$('roi-reason').value='Submitted reason';h.$('roi-reason').oninput();let release;h.delayState(new Promise(resolve=>release=resolve));
 const saving=h.click('save-observation');await h.settle();assert.equal(h.calls.length,1);
 h.$('roi-reason').value='Newer reason during readback';h.$('roi-reason').oninput();release();await saving;await h.settle();
 assert.equal(h.$('roi-reason').value,'Newer reason during readback');assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,1);
 assert.match(h.$('message').textContent,/新编辑.*保留新草稿/);
});

test('changed calibration at save acknowledgement preserves the reason and refuses old readiness',async()=>{
 const s=handoffFixture();s.object.annotations=[];const h=await harness(s);h.draw('rectangle');
 const changed=copy(s);changed.object.xy_calibration={calibration_id:'e'.repeat(32),revision:1,status:'active',coordinate_domain:'real_space',xy_scale:{x:.1,y:.1,unit:'nm'}};h.actionResult(changed);
 h.$('roi-reason').value='Retain on changed calibration';h.$('roi-reason').oninput();await h.click('save-observation');await h.settle();
 assert.equal(h.$('roi-reason').value,'Retain on changed calibration');assert.equal(h.inspect().dirty,true);assert.match(h.$('message').textContent,/标定依赖已改变.*草稿保留/);
 assert.equal(h.calls.length,1);
});

test('new workspace parks reason and display edits across window activation without user Save or recomputation',async()=>{
 const f=windowActivationFixture();f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};
 const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();
 h.$('roi-reason').value='Uncommitted source observation';h.$('roi-reason').oninput();h.$('gamma').value='1.4';h.$('gamma').oninput();
 const sourceObject=h.inspect().state.object.object_id;await h.activateWindow(f.targetWindow);assert.equal(h.inspect().state.object.object_id,f.target.object.object_id);assert.equal(h.$('roi-reason').value,'');
 await h.activateWindow(f.sourceWindow);assert.equal(h.inspect().state.object.object_id,sourceObject);assert.equal(h.$('roi-reason').value,'Uncommitted source observation');assert.equal(Number(h.$('gamma').value),1.4);assert.equal(h.inspect().dirty,true);
 assert.ok(h.actionTrace.includes('park-window'));assert.deepEqual(h.calls.map(c=>c.action),['activate-window','activate-window']);assert.equal(h.inspect().state.workspace_analysis.status,'dirty');
});

function recoveryPendingFixture(){const f=windowActivationFixture();f.source.object.annotations=annotated().object.annotations;f.source.workspace_analysis={schema_version:1,status:'recovery_available',working_revision:3,save_id:'saved-a',saved_revision:1,recovery_available:true,dirty:false,unresolved_request_id:null};return f;}
test('pending recovery copy blocks new ROI, field, reason and scientific execution without disabling resolution',async()=>{
 const f=recoveryPendingFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const original=copy(h.inspect().draft),originalLabel=h.$('mark-text').value;
 for(const id of ['add-roi','fft','measure','roi-reason','mark-text','gamma'])assert.equal(h.$(id).disabled,true,id);
 for(const id of ['workspace-recover','workspace-discard-recovery','workspace-save'])assert.equal(h.$(id).disabled,false,id);
 h.draw('rectangle');h.$('existing').value='line-a';h.$('existing').onchange();h.$('mark-text').value='new D';h.$('mark-text').oninput();h.$('roi-reason').value='new D reason';h.$('roi-reason').oninput();h.$('gamma').value='1.7';h.$('gamma').oninput();await h.click('fft');await h.click('measure');h.key('Delete');await h.settle();
 assert.deepEqual(h.inspect().draft,original);assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().queuedEdits.length,0);assert.equal(h.$('mark-text').value,originalLabel);assert.equal(h.$('roi-reason').value,'');assert.equal(Number(h.$('gamma').value),1);assert.equal(h.calls.length,0);assert.equal(h.inspect().state.workspace_analysis.recovery_available,true);
});
test('pending recovery copy permits camera observation and Save A, then explicit discard enables editing',async()=>{
 const f=recoveryPendingFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const original=copy(h.inspect().draft),before=h.inspect().view;
 assert.equal((await h.nativeAction('pan')).ok,true);h.event('pointerdown',10,10);h.event('pointerup',25,31);await h.settle();assert.notDeepEqual(h.inspect().view,before);h.$('zoom').value='2';h.$('zoom').oninput();await h.settle();assert.equal(h.inspect().view.scale,2);assert.deepEqual(h.inspect().draft,original);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);
 const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);assert.equal(h.inspect().state.workspace_analysis.recovery_available,true);assert.equal(h.$('fft').disabled,true);assert.equal(h.calls.length,0);assert.equal(h.actionTrace.filter(action=>action==='save').length,1);
 await h.click('workspace-discard-recovery');await h.settle();assert.equal(h.inspect().state.workspace_analysis.recovery_available,false);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);assert.equal(h.actionTrace.filter(action=>action==='discard').length,1);h.draw('rectangle');assert.notDeepEqual(h.inspect().draft,original);
});


test('qualified UI panels restore before viewport camera calculation and retain the same visible image location',async()=>{
 const f=windowActivationFixture(),panels={side:'properties',settings:true,results:true},camera={scale:4.126139322916667,center_image_xy:[27.1616898741667,48]};Object.assign(f.source.window_collection.windows[0].view_context,{camera,ui_panels:panels});const h=await harness(f.source,{windowStates:[f.target],panelGeometry:true});await h.finishWindows();
 assert.equal(h.bodyClasses.has('properties-open'),true);assert.equal(h.$('settings-panel').open,true);assert.equal(h.$('measurement-workspace').open,true);assert.ok(Math.abs(h.inspect().view.x-(696/2-camera.center_image_xy[0]*camera.scale))<1e-9);assert.ok(Math.abs(h.inspect().view.y-(320/2-camera.center_image_xy[1]*camera.scale))<1e-9);assert.equal(h.inspect().view.scale,camera.scale);assert.equal(h.calls.length,0);
});
test('panel-only changes persist through the existing metadata queue and Save A without dirtying or executing science',async()=>{
 const f=recoveryPendingFixture(),h=await harness(f.source,{windowStates:[f.target],panelGeometry:true});await h.finishWindows();await h.click('toggle-properties');h.$('settings-panel').open=true;h.$('settings-panel').listeners.toggle();h.$('measurement-workspace').open=true;h.$('measurement-workspace').listeners.toggle();await h.finishWindows();
 const expected={side:'properties',settings:true,results:true};assert.deepEqual(h.server().window_collection.windows[0].view_context.ui_panels,expected);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);assert.equal(h.inspect().state.workspace_analysis.recovery_available,true);assert.equal(h.calls.length,0);
 const after=await harness(h.server(),{windowStates:[f.target],panelGeometry:true});await after.finishWindows();assert.equal(after.bodyClasses.has('properties-open'),true);assert.equal(after.$('measurement-workspace').open,true);assert.equal(after.$('settings-panel').open,true);assert.deepEqual(after.inspect().view,h.inspect().view);assert.equal(after.calls.length,0);
});
test('legacy view without recorded UI panels uses an explicit default instead of inventing historical preferences',async()=>{
 const f=windowActivationFixture(),h=await harness(f.source,{windowStates:[f.target],panelGeometry:true});await h.finishWindows();assert.equal(h.bodyClasses.has('properties-open'),false);assert.equal(Boolean(h.$('measurement-workspace').open),false);assert.match(h.$('toggle-properties').title,/未记录.*默认/);assert.equal(h.server().window_collection.windows[0].view_context.ui_panels,undefined,'initial paint must not manufacture a historical panel preference');
});

test('readonly native close inspection reports loaded revision and refuses a new local selection without fetching or parking',async()=>{
 const f=recoveryPendingFixture();f.source.workspace_analysis={...f.source.workspace_analysis,status:'clean',recovery_available:false};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await h.settle();const before={gets:h.getCalls.length,actions:h.actionTrace.length,draft:h.inspect().draft};const inspected=await h.nativeAction('inspect-close-state');assert.equal(inspected.ok,true,inspected.error);assert.equal(inspected.working_revision,3);assert.equal(h.getCalls.length,before.gets);assert.equal(h.actionTrace.length,before.actions);h.draw('rectangle');await h.settle();const local=h.inspect().draft,afterGets=h.getCalls.length,afterActions=h.actionTrace.length;const held=await h.nativeAction('inspect-close-state');assert.equal(held.ok,false);assert.deepEqual(h.inspect().draft,local);assert.equal(h.getCalls.length,afterGets);assert.equal(h.actionTrace.length,afterActions);
});

test('result menu is dismissed before opening a readonly report and focus returns to its visible summary',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const menu=h.$('research-more'),summary=h.$('results-menu-summary');menu.querySelector=selector=>selector==='summary'?summary:null;menu.open=true;h.$('open-roi-comparisons').focus();const before=h.inspect(),writes=h.calls.length;
 await h.click('open-roi-comparisons');assert.equal(menu.open,false,'a dismissed report must not leave its launch menu over Return');assert.equal(h.$('roi-comparison-dialog').open,true);assert.equal(h.calls.length,writes);assert.deepEqual(h.inspect(),before);
 await h.click('close-roi-comparisons');assert.equal(h.$('roi-comparison-dialog').open,false);assert.equal(h.active(),summary);assert.deepEqual(h.inspect(),before);
});

test('Escape dismisses transient menus before clearing a retained ROI draft',async()=>{
 for(const id of ['research-more','window-index-menu','viewport-menu','agent-menu']){const h=await harness();h.draw('rectangle');await h.settle();const menu=h.$(id),summary=h.$(id+'-summary');menu.querySelector=()=>summary;menu.open=true;summary.focus();const before=h.inspect(),writes=h.calls.length,drafts=h.draftCalls.length;h.key('Escape');
  assert.equal(menu.open,false,id);assert.equal(h.active(),summary,id);assert.deepEqual(h.inspect(),before,id);assert.equal(h.calls.length,writes,id);assert.equal(h.draftCalls.length,drafts,id);
 }
});

test('outside pointer and nested menu-action clicks dismiss menus without synthesizing scientific actions',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const result=h.$('research-more'),windows=h.$('window-index-menu'),inside=h.$('nested-label'),button=h.$('menu-action');button.tagName='BUTTON';inside.parentNode=button;button.parentNode=windows;const before=h.inspect(),writes=h.calls.length;
 result.open=true;windows.open=true;h.documentEvent('pointerdown',inside);assert.equal(result.open,false);assert.equal(windows.open,true);windows.listeners.click({target:inside});assert.equal(windows.open,false);
 result.open=true;h.documentEvent('pointerdown',h.$('fit-canvas'));assert.equal(result.open,false);assert.deepEqual(h.inspect(),before);assert.equal(h.calls.length,writes);
});

test('sidebar context: no selection keeps the ROI list but hides unrelated editing and measurement sections',async()=>{
 const h=await harness(),before=h.inspect();assert.equal(h.$('properties-empty').hidden,false);assert.equal(h.$('selection-properties').hidden,true);assert.equal(h.$('measurement-properties').hidden,true);assert.equal(h.$('discard-local').hidden,true);assert.equal(h.$('properties-title').textContent,'属性');
 assert.equal(h.bodyClasses.has('compact-empty-properties'),true);assert.equal(h.bodyClasses.has('properties-open'),false);assert.equal(Boolean(h.$('measurement-workspace').open),false);
 await h.click('toggle-properties');await h.click('toggle-properties');assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.calls.length,0);
});

test('sidebar context: ROI shows its own geometry and note without a previous measurement or peak symbol',async()=>{
 const initial=savedRectangleFixture();initial.object.annotations[0].note='Use this area; not a phase assignment.';initial.last_operation={action:'measure',annotation_id:'previous-peak',frequency_distance_cycles_per_pixel:.125};const h=await harness(initial);selectSavedRoi(h);await h.settle();
 assert.equal(h.$('properties-empty').hidden,true);assert.equal(h.$('selection-properties').hidden,false);assert.equal(h.$('measurement-properties').hidden,true);assert.equal(h.$('marker-shape-field').hidden,true);assert.equal(h.$('properties-title').textContent,'ROI 属性');assert.match(h.$('properties-geometry').textContent,/位置 40, 32.*大小 80 × 60 px/);assert.ok(h.$('properties-geometry').title.includes(JSON.stringify(initial.object.annotations[0].anchor.coordinates)));assert.match(h.$('properties-roi-note').textContent,/已记录说明：Use this area/);assert.equal(h.$('existing').value,'roi-stable');assert.equal(h.calls.length,0);
 assert.equal(h.bodyClasses.has('compact-empty-properties'),false);assert.equal(h.$('mark-text').value,'ROI saved');
});

test('sidebar context: a selected reciprocal-space point retains its actual measurement and unknown scale',async()=>{
 const initial=sidebarMeasuredPeakFixture();initial.object.annotations[0].annotation_id='peak-one';initial.last_operation.annotation_id='peak-one';const h=await harness(initial);h.$('existing').value='peak-one';h.$('existing').onchange();h.flush();
 assert.equal(h.$('properties-title').textContent,'峰位属性');assert.equal(h.$('measurement-properties').hidden,false);assert.equal(h.$('marker-shape-field').hidden,false);assert.equal(h.$('properties-roi-note').hidden,true);assert.match(h.$('properties-geometry').textContent,/cycles\/px/);assert.match(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);assert.match(h.$('calibration-summary').textContent,/物理标尺未知/);assert.equal(h.calls.length,0);
});

test('sidebar context: opening advanced settings preserves unsaved ROI reason, fields and selection',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);h.$('roi-reason').value='Still an unsaved observation';h.$('roi-reason').oninput();h.$('mark-text').value='Draft ROI label';h.$('mark-text').oninput();h.flush();await h.settle();const before=h.inspect(),calls=h.calls.length;
 assert.match(h.$('properties-roi-note').textContent,/说明草稿（未保存）：Still an unsaved observation/);assert.equal(h.$('discard-local').hidden,false);await h.click('toggle-settings');await h.click('close-properties');await h.click('toggle-properties');
 assert.equal(h.$('roi-reason').value,'Still an unsaved observation');assert.equal(h.$('mark-text').value,'Draft ROI label');assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.inspect().selectedId,before.selectedId);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,calls);
});

test('sidebar context: reformatting a selected ROI never resolves or replays an original unknown request',async()=>{
 const initial=savedRectangleFixture();initial.last_operation={action:'edit',state:'submitted',request_id:'original-outcome-unknown'};const h=await harness(initial);selectSavedRoi(h);const before=h.inspect();await h.click('toggle-settings');await h.click('close-properties');
 assert.equal(h.inspect().state.last_operation.request_id,'original-outcome-unknown');assert.equal(h.inspect().state.last_operation.state,'submitted');assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.calls.length,0);
});

test('sidebar context: live ROI drag shows working coordinates and cancellation restores the old projection without a write',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);const before=h.inspect();h.event('pointerdown',60,50);h.event('pointermove',65,54);h.flush();const changed=h.inspect().editCoordinates;
 assert.ok(changed);assert.notDeepEqual(changed,before.state.object.annotations[0].anchor.coordinates);assert.ok(h.$('properties-geometry').title.includes(JSON.stringify(changed)));assert.deepEqual(h.inspect().state.object,before.state.object);
 h.event('pointercancel');h.flush();assert.ok(h.$('properties-geometry').title.includes(JSON.stringify(before.state.object.annotations[0].anchor.coordinates)));assert.equal(h.calls.length,0);
});

test('native help dismisses its keyboard-opened menu and Escape belongs to the modal without losing a ROI draft',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const menu=h.$('research-more'),summary=h.$('results-menu-summary');menu.querySelector=()=>summary;menu.open=true;summary.focus();const before=h.inspect(),writes=h.calls.length;
 assert.equal((await h.nativeAction('help')).ok,true);assert.equal(menu.open,false);assert.equal(h.$('usage-dialog').open,true);let prevented=false;h.key('Escape',{preventDefault(){prevented=true;}});assert.equal(prevented,false,'background menus must not consume the native modal Escape');h.$('usage-dialog').listeners.cancel({preventDefault(){}});assert.equal(h.$('usage-dialog').open,false);assert.equal(h.active(),summary);assert.deepEqual(h.inspect(),before);assert.equal(h.calls.length,writes);
});

function sidebarMeasuredPeakFixture(){
 const initial=fixture();initial.object.panels=[{domain:'frequency',source_object_id:sourceId,fft_shape_yx:[96,128],fft_rect_xyxy:[0,0,128,96],image_rect_xyxy:[0,0,128,96]}];initial.object.annotations=[{annotation_id:'peak-A',kind:'point',color:'cyan',status:'hypothesized',presentation:{label:{visible:false}},anchor:{source_object_id:sourceId,coordinate_space:'frequency_cycles_per_pixel',coordinates:[.125,0]}}];initial.last_operation={kind:'measure',object_id:'e'.repeat(32),parent_object_id:viewId,annotation_id:'peak-A',coordinate_space:'frequency_cycles_per_pixel',points:[[0,0],[.125,0]],frequency_distance_cycles_per_pixel:.125};return initial;
}

for(const kind of ['point','line'])test(`sidebar provenance: measured A is never presented as a new temporary ${kind} B`,async()=>{
 const h=await harness(sidebarMeasuredPeakFixture());h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.match(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);const before=h.inspect().state.object;h.draw(kind);await h.settle();
 assert.equal(h.inspect().draft.kind,kind);assert.notDeepEqual(h.inspect().draft.coordinates,[.125,0]);assert.equal(h.$('measurement-properties').hidden,false);assert.doesNotMatch(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/,'A result cannot label B coordinates');assert.match(h.$('measurement-summary').textContent,/未测量|未关联/);assert.ok(h.$('properties-geometry').title.includes(JSON.stringify(h.inspect().draft.coordinates)));assert.deepEqual(h.inspect().state.object,before);assert.equal(h.calls.length,0);
});

test('sidebar provenance: moving a measured saved peak marks old values pending rather than attaching them to working coordinates',async()=>{
 const h=await harness(sidebarMeasuredPeakFixture());h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.match(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);const original=h.inspect().state.last_operation;
 h.event('pointerdown',80,48);h.event('pointermove',84,48);h.flush();assert.notDeepEqual(h.inspect().editCoordinates,[.125,0]);assert.match(h.$('measurement-summary').textContent,/待重测|尚未测量/);assert.doesNotMatch(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);assert.deepEqual(h.inspect().state.last_operation,original);assert.equal(h.calls.length,0);
 h.event('pointercancel');h.flush();assert.match(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);assert.equal(h.calls.length,0);
});

test('new selection identity: point, line and arrow detach from saved ROI A, Delete preserves A and one undo restores A',async()=>{
 for(const kind of ['point','line','arrow']){const h=await harness(savedRectangleFixture());selectSavedRoi(h);const before=h.inspect();h.draw(kind);await h.settle();assert.equal(h.inspect().selectedId,'',kind);assert.equal(h.inspect().draft.kind,kind);assert.equal(h.$('mode').value,kind);assert.equal(h.inspect().undoCount,before.undoCount+1,kind);
  h.$('canvas').focus();h.key('Delete',{target:h.$('canvas')});await h.settle();assert.deepEqual(h.server().object.annotations,before.state.object.annotations,kind);assert.equal(h.calls.length,0,kind);h.key('z',{ctrlKey:true});h.flush();assert.equal(h.inspect().selectedId,'roi-stable',kind);assert.deepEqual(h.inspect().draft,before.draft,kind);assert.equal(h.inspect().undoCount,before.undoCount,kind);assert.equal(h.calls.length,0,kind);
 }
});

test('new selection identity: Escape cancels a point, line or arrow gesture and restores the saved ROI selection',async()=>{
 for(const kind of ['point','line','arrow']){const h=await harness(savedRectangleFixture());selectSavedRoi(h);const before=h.inspect();h.$('mode').value=kind;h.event('pointerdown',10,10);h.event('pointermove',18,16);h.flush();assert.equal(h.inspect().selectedId,'',kind);h.key('Escape');h.flush();assert.equal(h.inspect().selectedId,'roi-stable',kind);assert.deepEqual(h.inspect().draft,before.draft,kind);assert.equal(h.inspect().undoCount,before.undoCount,kind);assert.equal(h.calls.length,0,kind);}
});

test('new selection identity: unsaved reason, unsaved fields and unknown request reject new gestures without committing A',async()=>{
 for(const kind of ['point','line','arrow'])for(const protection of ['reason','field','unknown']){const initial=savedRectangleFixture();if(protection==='unknown')initial.last_operation={state:'submitted',request_id:'original-unknown',action:'edit'};const h=await harness(initial);selectSavedRoi(h);if(protection==='reason'){h.$('roi-reason').value='Keep this reason draft';h.$('roi-reason').oninput();}if(protection==='field'){h.$('mark-text').value='Keep this label draft';h.$('mark-text').oninput();}h.flush();const before=h.inspect(),reason=h.$('roi-reason').value,text=h.$('mark-text').value;h.$('mode').value=kind;h.event('pointerdown',10,10);h.event('pointermove',18,16);h.event('pointerup',18,16);h.flush();await h.settle();assert.equal(h.inspect().drag,null,kind+'/'+protection);assert.deepEqual(h.inspect().draft,before.draft,kind+'/'+protection);assert.equal(h.inspect().selectedId,before.selectedId);assert.equal(h.$('roi-reason').value,reason);assert.equal(h.$('mark-text').value,text);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.calls.length,0);assert.match(h.$('message').textContent,/先保存或撤销/);}
});

test('sidebar provenance: only the selected annotation and exact last-result input can supply a current value',async()=>{
 for(const mismatch of ['annotation','view','space','points']){const initial=sidebarMeasuredPeakFixture();if(mismatch==='annotation')initial.last_operation.annotation_id='other-peak';if(mismatch==='view')initial.last_operation.parent_object_id='c'.repeat(32);if(mismatch==='space')initial.last_operation.coordinate_space='source_pixels';if(mismatch==='points')initial.last_operation.points[1]=[.25,0];const h=await harness(initial);h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.doesNotMatch(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/,mismatch);assert.match(h.$('measurement-summary').textContent,/未测量|未关联/,mismatch);assert.equal(h.calls.length,0,mismatch);}
});

test('sidebar provenance: qualified current and historical entries keep their saved values and history labels',async()=>{
 for(const status of ['current','historical']){const initial=sidebarMeasuredPeakFixture(),record=copy(initial.last_operation);initial.last_operation=null;initial.measurement_entries=[{annotation_id:'peak-A',status,same_grid:true,visible_in_current_view:true,annotation_matches_current:true,measurement:record}];const h=await harness(initial);await h.settle();h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.match(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);if(status==='historical')assert.match(h.$('measurement-summary').textContent,/旧版数值.*历史/);else assert.doesNotMatch(h.$('measurement-summary').textContent,/旧版数值/);assert.match(h.$('calibration-summary').textContent,/物理标尺未知/);assert.deepEqual(h.server().measurement_entries,initial.measurement_entries);assert.equal(h.calls.length,0);}
});

test('sidebar provenance: stale entry flags or mismatched endpoints remain historical instead of becoming current values',async()=>{
 for(const mismatch of ['grid','visible','annotation','points']){const initial=sidebarMeasuredPeakFixture(),record=copy(initial.last_operation);initial.last_operation=null;const entry={annotation_id:'peak-A',status:'current',same_grid:true,visible_in_current_view:true,annotation_matches_current:true,measurement:record};if(mismatch==='grid')entry.same_grid=false;if(mismatch==='visible')entry.visible_in_current_view=false;if(mismatch==='annotation')entry.annotation_matches_current=false;if(mismatch==='points')entry.measurement.points[1]=[.25,0];initial.measurement_entries=[entry];const h=await harness(initial);await h.settle();h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.doesNotMatch(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/,mismatch);assert.match(h.$('measurement-summary').textContent,/未关联当前选择/,mismatch);assert.deepEqual(h.server().measurement_entries,initial.measurement_entries);assert.equal(h.calls.length,0);}
});

test('new selection identity: saving temporary B creates a new mark instead of editing the previously selected ROI A',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);const original=copy(h.server().object.annotations[0]);h.draw('line');const geometry=h.inspect().draft.coordinates;await h.click('save-mark');await h.settle();assert.deepEqual(h.calls.map(call=>call.action),['mark']);assert.notEqual(h.calls[0].params.annotation_id,original.annotation_id);assert.deepEqual(h.server().object.annotations[0],original);assert.equal(h.server().object.annotations.length,2);assert.deepEqual(h.server().object.annotations[1].anchor.coordinates,geometry);
});

test('sidebar provenance: malformed historical line endpoints abstain without breaking the property panel',async()=>{
 for(const points of [null,{},'legacy',[[0,0]],[[0,0],null],[[0,0],['unknown',0]]]){const initial=sidebarMeasuredPeakFixture();initial.object.annotations[0].kind='line';initial.object.annotations[0].anchor.coordinates=[0,0,.125,0];initial.last_operation.points=points;const h=await harness(initial);h.$('existing').value='peak-A';h.$('existing').onchange();h.flush();assert.equal(h.$('measurement-properties').hidden,false);assert.doesNotMatch(h.$('measurement-summary').textContent,/0.125 cycles\/pixel/);assert.match(h.$('measurement-summary').textContent,/未测量|未关联/);assert.equal(h.calls.length,0);}
});


test('ROI context pick: reverse paint order, hover and covered selection do not create science writes',async()=>{
 const h=await harness(overlappingRoiFixture());h.flush();const before=h.inspect(),writes=h.calls.length;
 let prevented=false;h.event('contextmenu',50,50,{preventDefault(){prevented=true;}});h.flush();assert.equal(prevented,true);assert.equal(h.$('roi-pick-menu').hidden,false);
 const choices=h.$('roi-pick-menu').children.slice(1);assert.deepEqual(choices.map(button=>button.textContent),['Other ROI','ROI saved']);
 choices[1].listeners.pointerenter();h.flush();assert.equal(h.layout().items.find(item=>item.id==='roi-stable').hovered,true);
 choices[1].onclick();h.flush();await h.settle();assert.equal(h.inspect().selectedId,'roi-stable');assert.deepEqual(h.inspect().draft.coordinates,[40,32,120,92]);assert.equal(h.$('roi-pick-menu').hidden,true);assert.equal(h.calls.length,writes);assert.equal(h.inspect().state.object.object_id,before.state.object.object_id);assert.equal(h.inspect().undoCount,before.undoCount);assert.ok(h.inspect().draftRevision>before.draftRevision,'selection metadata keeps its monotonic CAS revision without a scientific undo item');
});
test('ROI context pick: Escape cancels and pending field edits never flush through selection',async()=>{
 const h=await harness(overlappingRoiFixture());h.flush();const before=h.inspect();h.event('contextmenu',50,50,{preventDefault(){}});h.key('Escape');h.flush();assert.equal(h.$('roi-pick-menu').hidden,true);assert.equal(h.inspect().selectedId,before.selectedId);assert.equal(h.calls.length,0);
 selectSavedRoi(h);h.$('mark-text').value='Unapplied label';h.$('mark-text').oninput();const writes=h.calls.length;h.event('contextmenu',50,50,{preventDefault(){}});assert.equal(h.$('roi-pick-menu').hidden,true);assert.equal(h.$('mark-text').value,'Unapplied label');assert.equal(h.calls.length,writes);
});
test('result disclosure: explicit expansion survives fresh measurement reads',async()=>{
 const h=await harness();h.$('measurement-workspace').open=true;h.$('measurement-workspace').listeners.toggle();await h.poll();await h.settle();assert.equal(h.$('measurement-workspace').open,true);
});
for(const action of ['disclosure','result-tab'])test(`result disclosure: ${action} expansion survives the delayed first table response`,async()=>{
 const initial=fixture();initial.measurement_entries=[{object_id:'7'.repeat(32),request_id:'saved-startup-measurement',name:'saved line',status:'current',same_grid:true,visible_in_current_view:true,annotation_matches_current:true,distance_pixels:20,coordinate_space:'source_pixels'}];
 let release;const h=await harness(initial,{initialMeasurementRead:new Promise(resolve=>{release=resolve;})});assert.equal(h.getCalls.filter(url=>url.startsWith('/api/measurements?')).length,1,'this is the initial read, not a later refresh');assert.equal(Boolean(h.$('measurement-workspace').open),false);assert.equal(h.$('measurement-rows').children.length,0);
 const before=h.inspect();if(action==='disclosure'){h.$('measurement-workspace').open=true;h.$('measurement-workspace').listeners.toggle();}else await h.click('results-tab-statistics');assert.equal(h.$('measurement-workspace').open,true);release();await h.settle();
 assert.equal(h.$('measurement-count').textContent,'1 / 1 条','the initial response actually completed');assert.equal(h.$('measurement-workspace').open,true);assert.deepEqual(h.inspect().draft,before.draft);assert.deepEqual(h.inspect().view,before.view);assert.equal(h.inspect().undoCount,before.undoCount);assert.equal(h.calls.length,0);
});


test('ROI context pick: focus outside dismisses without changing a selection or writing',async()=>{
 const h=await harness(overlappingRoiFixture());h.flush();const before=h.inspect();h.event('contextmenu',50,50,{preventDefault(){}});assert.equal(h.$('roi-pick-menu').hidden,false);h.documentEvent('focusin',h.$('workspace-save'));h.flush();assert.equal(h.$('roi-pick-menu').hidden,true);assert.equal(h.inspect().selectedId,before.selectedId);assert.equal(h.calls.length,0);
});


test('ROI context pick: native help dismisses the picker and modal Escape keeps priority',async()=>{
 const h=await harness(overlappingRoiFixture());h.flush();h.event('contextmenu',50,50,{preventDefault(){}});h.$('roi-pick-menu').children[1].focus();const before=h.inspect();assert.equal((await h.nativeAction('help')).ok,true);assert.equal(h.$('roi-pick-menu').hidden,true);assert.equal(h.$('usage-dialog').open,true);let prevented=false;h.key('Escape',{preventDefault(){prevented=true;}});assert.equal(prevented,false);h.$('usage-dialog').listeners.cancel({preventDefault(){}});assert.equal(h.$('usage-dialog').open,false);assert.equal(h.active(),h.$('canvas'));assert.equal(h.calls.length,0);assert.deepEqual(h.inspect().state.object,before.state.object);
});

test('active camera controls notify user intent while ordinary load, polling and layout do not',async()=>{
 const h=await harness();assert.equal(h.cameraIntents(),0);h.$('viewport').listeners.wheel({clientX:30,clientY:20,deltaY:-30,preventDefault(){}});assert.equal(h.cameraIntents(),1);h.$('zoom').value='1.8';h.$('zoom').oninput();assert.equal(h.cameraIntents(),2);await h.click('fit');assert.equal(h.cameraIntents(),3);await h.click('fit-canvas');assert.equal(h.cameraIntents(),4);h.$('canvas').focus();h.key('f');assert.equal(h.cameraIntents(),5);h.$('mode').value='pan';h.event('pointerdown',30,20);assert.equal(h.cameraIntents(),6);h.event('pointermove',40,25);h.event('pointerup',40,25);await h.click('focus-image');assert.equal(h.cameraIntents(),7);const count=h.cameraIntents();h.resizeLayout();await h.poll();await h.settle();assert.equal(h.cameraIntents(),count);assert.equal(h.calls.length,0,'camera intentions never submit a scientific operation');
});

test('measurement table read survives result-panel camera metadata without another scientific operation',async()=>{
 const f=windowActivationFixture();f.source.object.annotations=annotated().object.annotations;f.source.selection={kind:'line',...copy(f.source.object.annotations[0].anchor),panel:copy(panel)};f.source.window_collection.windows[0].view_context.selection_candidate=copy(f.source.selection);f.source.window_collection.windows[0].view_context.selected_annotation_id='line-a';
 const h=await harness(f.source,{windowStates:[f.target],panelGeometry:true});await h.finishWindows();h.$('existing').value='line-a';h.$('existing').onchange();await h.settle();
 const saved={object_id:'7'.repeat(32),kind:'measure',parent_object_id:viewId,request_id:'saved-line-result',annotation_id:'line-a',name:'line',status:'current',same_grid:true,visible_in_current_view:true,annotation_matches_current:true,distance_pixels:Math.hypot(30,30),coordinate_space:'source_pixels',points:[[30,22],[60,52]]};
 h.actionResult(server=>({...server,measurement_entries:[saved]}));let release;h.delayMeasurementRead(new Promise(resolve=>{release=resolve;}));const reading=h.click('measure');await h.settle();
 const before=h.inspect();h.$('viewport').listeners.wheel({clientX:30,clientY:20,deltaY:-30,preventDefault(){}});await h.finishWindows();assert.ok(h.inspect().state.state_revision>before.state.state_revision,'the controlled response must cross a real window-camera metadata acknowledgement '+JSON.stringify({before:before.state.state_revision,after:h.inspect().state.state_revision,busy:h.inspect().busy,mode:h.inspect().draft?.kind,metadata:h.windowMetadataCalls.length,calls:h.calls.map(c=>c.action),message:h.$('message').textContent}));release();await reading;
 assert.equal(h.$('measurement-rows').children.length,1,'a completed saved measurement must enter the table despite a camera-only revision');assert.equal(h.$('measurement-count').textContent,'1 / 1 条');assert.deepEqual(h.calls.map(call=>call.action),['measure']);
});

test('canvas chrome: View and Agent nested actions close their menus without changing scientific state',async()=>{
 const h=await harness();h.draw('rectangle');await h.settle();const before=h.inspect(),writes=h.calls.length,drafts=h.draftCalls.length;
 for(const [id,action]of [['viewport-menu','fit-canvas'],['agent-menu','share']]){const menu=h.$(id),button=h.$(action),label=h.$(id+'-nested-label');button.tagName='BUTTON';label.parentNode=button;button.parentNode=menu;menu.open=true;menu.listeners.click({target:label});assert.equal(menu.open,false,id);}
 assert.deepEqual(h.inspect(),before);assert.equal(h.calls.length,writes);assert.equal(h.draftCalls.length,drafts);
});

function relationUiFixture({fft=false}={}){
 const f=windowActivationFixture();f.source.multi_roi_handoff_schema_version=1;f.source.object.annotations=[{annotation_id:'roi-a',kind:'rectangle',text:'ROI A',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[30.2,20.7,61.8,48.4]}},{annotation_id:'roi-b',kind:'rectangle',text:'ROI B',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[70.1,25.4,100.8,80.6]}}];
 if(!fft)return {initial:f.source,windowStates:[f.target]};
 const initial=copy(f.source);initial.object=copy(f.target.object);initial.object.annotations=[];initial.panel_mapping_fingerprint=f.target.panel_mapping_fingerprint;initial.render_base_id=initial.object.object_id;initial.selection=null;initial.window_collection.active_window_id=f.targetWindow;initial.window_collection.windows[1].view_context.selection_candidate=null;initial.window_collection.windows[1].view_context.selected_annotation_id=null;return {initial,windowStates:[f.source]};
}
function emptyRelationRead(url,state){
 if(url==='/api/execution-history')return {schema_version:1,read_only:true,records:[]};
 const query=new URL(url,'http://panel.test').searchParams;assert.equal(query.get('expected_object_id'),state.object.object_id,'relationship read must name the current object');assert.equal(Number(query.get('state_revision')),state.state_revision,'relationship read must use the current provider state');assert.equal(Number(query.get('draft_revision')),state.edit_state.draft_revision,'relationship read must use the acknowledged provider draft lease');assert.equal(Number(query.get('collection_revision')),state.window_collection.revision,'relationship read must use the current window collection');return {schema_version:1,read_only:true,validation_status:'validated',panel_id:state.panel_id,helper_session_id:state.helper_session_id??null,panel_generation:state.panel_generation??null,active_view_object_id:query.get('expected_object_id'),frame_object_id:state.frame_identity.frame_object_id,state_revision:Number(query.get('state_revision')),draft_revision:Number(query.get('draft_revision')),collection_revision:Number(query.get('collection_revision')),source_observations:[],fft_relations:[]};
}
const elementText=element=>[element.textContent,...element.children.map(elementText)].join(' ');

test('canvas chrome: a relation GET failure stays read-only and the explicit retry never submits science',async()=>{
 for(const failure of ['handoff','history']){const f=relationUiFixture(),h=await harness(f.initial,{windowStates:f.windowStates,relationRead:(url,state)=>{if(failure==='handoff'&&url.startsWith('/api/roi-handoff?')||failure==='history'&&url==='/api/execution-history')throw new Error('Controlled '+failure+' read failure');return emptyRelationRead(url,state);}});selectSavedRoi(h,'roi-a');await h.flushRelations();assert.equal(h.bodyClasses.has('properties-open'),true);
  assert.equal(h.$('selection-fft-relations').hidden,false,failure);assert.match(elementText(h.$('selection-fft-relations-content')),/读取未完成/,failure);assert.equal(h.calls.length,0,failure);const before=h.inspect(),reads=h.getCalls.length,retry=h.$('selection-fft-relations-content').children.find(child=>child.textContent==='重新读取关联');assert.ok(retry);assert.equal(retry.disabled,false);retry.onclick();await h.settle();assert.ok(h.getCalls.length>reads);assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.calls.length,0,failure);assert.ok(h.getCalls.some(url=>url.startsWith('/api/roi-handoff?')));assert.ok(h.getCalls.includes('/api/execution-history'));
 }
});

test('canvas chrome: changing ROI during a slow old GET eventually displays the new ROI relation read',async()=>{
 const f=relationUiFixture(),handoffReads=[];let releaseOld;const oldRead=new Promise(resolve=>{releaseOld=resolve;});const h=await harness(f.initial,{windowStates:f.windowStates,relationRead:async(url,state)=>{const packet=emptyRelationRead(url,state);if(url.startsWith('/api/roi-handoff?')){handoffReads.push(url);if(handoffReads.length===1)await oldRead;}return packet;}});
 selectSavedRoi(h,'roi-a');await h.flushRelations();assert.equal(handoffReads.length,1);selectSavedRoi(h,'roi-b');await h.settle();assert.equal(h.inspect().selectedId,'roi-b');releaseOld();await h.settle();await h.flushRelations();await h.settle();
 assert.ok(handoffReads.length>=2,'a stale completion must schedule the current ROI read');const oldQuery=new URL(handoffReads[0],'http://panel.test').searchParams,newQuery=new URL(handoffReads.at(-1),'http://panel.test').searchParams;assert.ok(Number(newQuery.get('draft_revision'))>Number(oldQuery.get('draft_revision')));assert.equal(h.inspect().selectedId,'roi-b');assert.deepEqual(h.inspect().draft.coordinates,f.initial.object.annotations[1].anchor.coordinates);assert.match(elementText(h.$('selection-fft-relations-content')),/未找到经过核对的对应 FFT/);assert.doesNotMatch(elementText(h.$('selection-fft-relations-content')),/正在核对/);assert.equal(h.calls.length,0);
});

test('canvas chrome: an active FFT without a selected mark keeps its related-input properties reachable',async()=>{
 const f=relationUiFixture({fft:true}),h=await harness(f.initial,{windowStates:f.windowStates,relationRead:emptyRelationRead});await h.finishWindows();await h.click('toggle-properties');await h.flushRelations();assert.equal(h.inspect().selectedId,'');assert.equal(h.inspect().draft,null);assert.equal(h.bodyClasses.has('compact-empty-properties'),false);assert.equal(h.$('selection-properties').hidden,true);assert.equal(h.$('selection-fft-relations').hidden,false);assert.match(elementText(h.$('selection-fft-relations-content')),/当前 FFT|原图与 FFT 对照/);assert.equal(typeof h.$('compare-fft-source').onclick,'function');assert.equal(h.$('compare-fft-source').disabled,false);assert.equal(h.calls.length,0);
});

test('canvas chrome: the actual compare button handler abstains when no qualified FFT source exists',async()=>{
 const h=await harness(),before=h.inspect();assert.equal(typeof h.$('compare-fft-source').onclick,'function');assert.equal(h.$('compare-fft-source').disabled,true);await h.click('compare-fft-source');assert.match(h.$('message').textContent,/没有已核对的历史来源/);assert.deepEqual(h.inspect(),before);assert.equal(h.calls.length,0);
});

test('canvas chrome: a late old draft acknowledgement never replaces a newer selection or its lease',async()=>{
 const h=await harness(fixture(),{draftLeaseAcks:true}),ackBefore=h.inspect().state.edit_state;let releaseOld,releaseNew;h.delayDraft(new Promise(resolve=>{releaseOld=resolve;}));h.draw('rectangle');await h.settle();const oldRevision=h.draftCalls.at(-1).params.draft_revision;h.draw('point');const selected=h.inspect().draft,currentRevision=h.inspect().draftRevision;assert.ok(currentRevision>oldRevision);
 h.delayDraft(new Promise(resolve=>{releaseNew=resolve;}));releaseOld();await h.settle();assert.deepEqual(h.inspect().draft,selected);assert.deepEqual(h.inspect().state.edit_state,ackBefore,'an old ack cannot become the lease for a newer local selection');assert.equal(h.calls.length,0);
 releaseNew();await h.settle();assert.deepEqual(h.inspect().draft,selected);assert.equal(h.inspect().state.edit_state.draft_revision,currentRevision);assert.equal(h.calls.length,0);
});

test('native reason baseline: help and collapse preserve text, and input undo to saved empty text clears dirty without an edit',async()=>{
 const initial=savedRectangleFixture();initial.object.annotations[0].note='';const h=await harness(initial);selectSavedRoi(h);h.$('roi-reason').value='temporary text';h.$('roi-reason').oninput();assert.equal(h.inspect().dirty,true);await h.click('open-usage-help');h.key('Escape');h.$('usage-dialog').listeners.cancel({preventDefault(){}});assert.equal(h.$('roi-reason').value,'temporary text');await h.click('close-properties');assert.equal(h.$('roi-reason').value,'temporary text');h.$('roi-reason').value='';h.$('roi-reason').oninput();await h.settle();assert.equal(h.inspect().dirty,false);assert.equal(h.draftCalls.at(-1).params.dirty,false);assert.equal(h.calls.length,0);
});

function ownedReasonDraftFixture(reason=''){
 const f=windowActivationFixture(),saved=copy(savedRectangleFixture().object.annotations[0]);saved.note='';f.source.object.annotations=[saved];f.source.selection={kind:'rectangle',...copy(saved.anchor),panel:copy(panel)};Object.assign(f.source.window_collection.windows[0].view_context,{selection_candidate:copy(f.source.selection),selected_annotation_id:saved.annotation_id});f.source.edit_state.dirty=true;
 const draft={version:1,object_id:viewId,panel_mapping_fingerprint:f.source.panel_mapping_fingerprint,selection:copy(f.source.selection),annotation_edit:null,display:{gamma:1,low:0,high:255,axes:false,scale:false},reason,reason_dirty:true,content_dirty:true,selected_id:saved.annotation_id,fields:{id:saved.annotation_id,text:saved.text,color:saved.color,status:saved.status}};
 f.source.workspace_analysis={schema_version:1,status:'dirty',working_revision:2,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null,active_window_draft:draft,window_drafts:{[f.sourceWindow]:draft}};return f;
}
test('native reason baseline: owned hydration reconciles only an unchanged reason-only legacy dirty flag',async()=>{
 const f=ownedReasonDraftFixture();f.source.window_collection.windows[0].latest_observation_view_object_id='8'.repeat(32);const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();assert.equal(h.$('roi-reason').value,'');assert.equal(h.inspect().dirty,false);assert.equal(h.draftCalls.at(-1).params.dirty,false);assert.equal(h.calls.length,0);const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);assert.equal(h.actionTrace.filter(action=>action==='save').length,1);assert.equal(h.calls.length,0,'saving a historical display with unchanged text must not create a note edit');
 const changed=ownedReasonDraftFixture('actual unsaved reason'),kept=await harness(changed.source,{windowStates:[changed.target],draftLeaseAcks:true});await kept.settle();assert.equal(kept.$('roi-reason').value,'actual unsaved reason');assert.equal(kept.inspect().dirty,true);assert.equal(kept.calls.length,0);
});
test('native reason baseline: unchanged reason text never clears other owned edits or an unresolved request',async()=>{
 for(const change of ['field','display','unknown']){const f=ownedReasonDraftFixture();if(change==='field')f.source.workspace_analysis.active_window_draft.fields.text='actual name draft';if(change==='display')f.source.workspace_analysis.active_window_draft.display.gamma=1.9;if(change==='unknown')f.source.last_operation={state:'submitted',request_id:'original-outcome-unknown'};const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();assert.equal(h.inspect().dirty,true,change);assert.equal(h.calls.length,0,change);if(change==='unknown')assert.equal(h.inspect().state.last_operation.request_id,'original-outcome-unknown');}
});
test('native reason authority: unchanged text never clears mismatched field identity or pending authority metadata',async()=>{
 for(const kind of ['field-id','request','save']){const f=ownedReasonDraftFixture();if(kind==='field-id')f.source.workspace_analysis.active_window_draft.fields.id='other-roi';if(kind==='request'){f.source.workspace_analysis.unresolved_request_id='original-source-recheck';f.source.last_operation={state:'source_recheck_pending',request_id:'original-source-recheck'};}if(kind==='save')f.source.workspace_analysis.unresolved_save_id='original-save-unknown';const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();assert.equal(h.inspect().dirty,true,kind);assert.equal(h.calls.length,0,kind);assert.equal(h.actionTrace.includes('save'),false,kind);if(kind==='request')assert.equal(h.inspect().state.workspace_analysis.unresolved_request_id,'original-source-recheck');if(kind==='save')assert.equal(h.inspect().state.workspace_analysis.unresolved_save_id,'original-save-unknown');}
});
test('native field baseline: unapplied name, color and status restored to the effective value are clean',async()=>{
 for(const [id,newValue]of [['mark-text','temporary name'],['color','orange'],['status','user_confirmed']]){const h=await harness(savedRectangleFixture());selectSavedRoi(h);const original=h.$(id).value;h.$(id).value=newValue;h.$(id).oninput();assert.equal(h.inspect().dirty,true,id);h.$(id).value=original;h.$(id).oninput();await h.settle();assert.equal(h.inspect().dirty,false,id);await h.click('save-mark');assert.equal(h.calls.length,0,id);}
});
test('native field baseline: an already applied immutable edit remains the effective baseline',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);h.$('mark-text').value='applied version B';h.$('mark-text').oninput();await h.click('save-mark');await h.finish();assert.equal(h.calls.filter(call=>call.action==='edit').length,1);h.$('mark-text').value='ROI saved';h.$('mark-text').oninput();assert.equal(h.inspect().dirty,true);assert.equal(h.server().object.annotations[0].text,'applied version B');assert.equal(h.calls.filter(call=>call.action==='edit').length,1);
});

function legacySourceUiFixture(){
 const value=fixture();value.frame_identity=null;value.edit_state={draft_revision:0,dirty:false,gesture_active:false,selection:null,annotation_edit:null};value.state_revision=1;
 value.window_collection={schema_version:1,revision:1,frame_object_id:null,active_window_id:null,windows:[]};value.workspace_analysis={schema_version:1,status:'clean',dirty:false,working_revision:3,saved_revision:1,save_id:'legacy-null',recovery_available:false,unresolved_request_id:null,unresolved_save_id:null};
 value.source_recheck={status:'available',reason_code:'legacy_terminal_not_evaluated',records_checked:65};value.frame_resolution={status:'recheck_required',records_checked:65,ancestor_reads:64};return value;
}
test('source recheck UI: exact legacy source has an explicit action while budget exhaustion stays read-only',async()=>{
 const f=legacySourceUiFixture(),h=await harness(f);assert.equal(h.$('source-recheck-notice').hidden,false);assert.equal(h.$('recheck-source').hidden,false);assert.equal(h.$('recheck-source').disabled,false);assert.equal(h.$('recheck-source').textContent,'重新核对来源');assert.match(h.$('source-recheck-message').textContent,/旧保存点|另建保存点/);assert.equal(h.calls.length,0);
 const exceeded=legacySourceUiFixture();delete exceeded.source_recheck;exceeded.frame_resolution.status='ancestry_budget_exhausted';const q=await harness(exceeded);assert.equal(q.$('source-recheck-notice').hidden,false);assert.equal(q.$('recheck-source').hidden,true);assert.match(q.$('source-recheck-message').textContent,/超出本次核对范围/);assert.equal(q.calls.length,0);assert.equal(q.inspect().state.frame_identity,null);
});
test('source recheck UI: an unconfirmed response keeps the original local ID and malformed query never replays it',async()=>{
 const h=await harness(legacySourceUiFixture());h.failAction('Controlled source response unavailable');await h.click('recheck-source');const sent=h.calls.find(call=>call.action==='recheck-source');assert.ok(sent);assert.match(sent.params.request_id,/^source-check-/);assert.equal(sent.params.expected_working_revision,3);assert.equal(h.$('recheck-source').textContent,'查询本次来源核对');
 await h.click('recheck-source');await h.click('recheck-source');assert.deepEqual(h.calls.map(call=>call.action),['recheck-source','query-source-recheck','query-source-recheck']);assert.ok(h.calls.slice(1).every(call=>call.params.request_id===sent.params.request_id));assert.equal(h.$('recheck-source').textContent,'查询本次来源核对');assert.match(h.$('message').textContent,/未知|不自动重发/);assert.equal(h.inspect().state.frame_identity,null);
});
test('source recheck UI: local edits prevent a new qualification without clearing the editor',async()=>{
 const h=await harness(legacySourceUiFixture());h.$('mark-text').value='Keep this unsubmitted label';h.$('mark-text').oninput();const before=h.inspect();await h.click('recheck-source');assert.equal(h.calls.length,0);assert.equal(h.$('mark-text').value,'Keep this unsubmitted label');assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.inspect().dirty,true);assert.match(h.$('message').textContent,/先完成当前编辑/);
});

test('text undo boundary: the name debounce cannot submit while its input owns editing or native undo',async()=>{
 const h=await harness(savedRectangleFixture(),{editorTimers:true});selectSavedRoi(h);const field=h.$('mark-text');field.tagName='INPUT';field.focus();const original=field.value,object=h.inspect().state.object;field.value='temporary local name';field.oninput();await h.flushEditorTimers();assert.equal(h.calls.length,0,'350 ms is not an Apply action while editing');assert.equal(h.inspect().dirty,true);
 h.setTextCommand(command=>{assert.equal(command,'undo');field.value=original;field.oninput();return true;});assert.equal((await h.nativeAction('undo')).ok,true);await h.flushEditorTimers();assert.equal(field.value,original);assert.equal(h.inspect().dirty,false);assert.deepEqual(h.inspect().state.object,object);assert.equal(h.calls.length,0);
});
test('text undo boundary: focused label text and dropdown fields stay local until explicit Apply',async()=>{
 for(const [id,tag,value]of [['label-text','INPUT','local label'],['color','SELECT','orange']]){const h=await harness(savedRectangleFixture(),{editorTimers:true});selectSavedRoi(h);const field=h.$(id);field.tagName=tag;field.focus();field.value=value;field.oninput();await h.flushEditorTimers();assert.equal(h.calls.length,0,id);assert.equal(h.inspect().dirty,true,id);await h.click('save-mark');await h.finish();assert.equal(h.calls.length,1,id);assert.ok(['edit','edit-layout'].includes(h.calls[0].action),id);}
});
test('text undo boundary: keyboard undo and redo leave input, textarea, select and editable focus to the browser',async()=>{
 for(const tag of ['INPUT','TEXTAREA','SELECT','editable']){const h=await harness(savedRectangleFixture());selectSavedRoi(h);const field=h.$('keyboard-editor');field.tagName=tag==='editable'?'SPAN':tag;if(tag==='editable')field.isContentEditable=true;field.focus();const before=h.inspect(),drafts=h.draftCalls.length;let prevented=0;for(const modifiers of [{ctrlKey:true},{metaKey:true},{ctrlKey:true,shiftKey:true}])h.key('z',{target:field,...modifiers,preventDefault(){prevented++;}});await h.settle();assert.equal(prevented,0,tag);assert.deepEqual(h.inspect(),before,tag);assert.equal(h.draftCalls.length,drafts,tag);assert.equal(h.calls.length,0,tag);}
});
test('Ctrl/Cmd+S still saves once after the line constraint shortcut change',async()=>{
 for(const modifier of ['ctrlKey','metaKey']){
  const h=await harness(questionWorkspaceFixture());h.$('canvas').focus();let prevented=0;h.key('s',{[modifier]:true,preventDefault(){prevented++;}});await h.settle();await h.finish();await h.settle();assert.equal(prevented,1);assert.equal(h.actionTrace.filter(action=>action==='save').length,1);assert.equal(h.calls.length,0);
 }
});
test('text undo boundary: canvas focus still uses the existing scientific selection undo and redo',async()=>{
 for(const modifier of ['ctrlKey','metaKey']){const h=await harness();h.draw('rectangle');await h.settle();const rectangle=h.inspect().draft;h.draw('point');await h.settle();const point=h.inspect().draft;h.$('canvas').focus();let prevented=0;h.key('z',{[modifier]:true,preventDefault(){prevented++;}});h.flush();assert.deepEqual(h.inspect().draft,rectangle);h.key('z',{[modifier]:true,shiftKey:true,preventDefault(){prevented++;}});h.flush();assert.deepEqual(h.inspect().draft,point);assert.equal(prevented,2);assert.equal(h.calls.length,0);}
});

function panelPreflightReply(body,change=()=>{}){const proof={schema_version:1,kind:'panel_action_preflight_failure',code:'HISTORICAL_ROI_SOURCE',phase:'before_scientific_dispatch',submission_state:'not_submitted',provider_request_id:null,automatic_retry:false,action:body.action,expected_object_id:body.expected_object_id,draft_revision:body.draft_revision,client_batch_id:body.client_batch_id};change(proof);return {error:'Historical ROI preflight refused',panel_preflight:proof};}
function rejectedEditFixture(){const f=windowActivationFixture();f.source.object.annotations=copy(savedRectangleFixture().object.annotations);f.source.last_operation={action:'return-spatial',state:'completed',request_id:'old-return-spatial'};f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};f.source.window_collection.windows[0].latest_observation_view_object_id='8'.repeat(32);return f;}
async function submitRejectedEdit(h,reply=panelPreflightReply){selectSavedRoi(h);h.$('mark-text').value='local rejected name';h.$('mark-text').oninput();h.failActionReply(reply);await h.click('save-mark');await h.finish();}
test('Panel preflight: an exact refusal retains a local draft without unknown, retry or querying the old return',async()=>{
 const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});const operation=copy(h.inspect().state.last_operation);await submitRejectedEdit(h);assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().dirty,true);assert.equal(h.inspect().queuedEdits.length,1);assert.deepEqual(h.inspect().state.last_operation,operation);await h.settle();await h.click('recover');assert.deepEqual(h.calls.map(call=>call.action),['edit']);assert.match(h.$('message').textContent,/未派发|未提交/);const closing=await h.nativeAction('prepare-close');assert.equal(closing.ok,true,closing.error);assert.deepEqual(h.calls.map(call=>call.action),['edit']);await h.click('workspace-discard');await h.settle();assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().autoFailed,false);const closedAfterDiscard=await h.nativeAction('prepare-close');assert.equal(closedAfterDiscard.ok,true,JSON.stringify(closedAfterDiscard));assert.deepEqual(h.calls.map(call=>call.action),['edit']);
});
test('Panel preflight: Save after another exact refusal terminates with the draft, not an automatic retry loop',async()=>{
 const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});await submitRejectedEdit(h);h.failActionReply(panelPreflightReply);const saving=await h.nativeAction('save');assert.equal(saving.ok,false);assert.match(saving.error,/未派发|未提交|本地草稿/);assert.equal(h.inspect().autoFailed,false);assert.equal(h.calls.filter(call=>call.action==='edit').length,2);assert.equal(h.actionTrace.includes('save'),false);await h.settle();assert.equal(h.calls.filter(call=>call.action==='edit').length,2);
});
test('Panel preflight: a valid late proof covers sent A while preserving newer local batch B',async()=>{
 const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});selectSavedRoi(h);h.$('mark-text').value='batch A';h.$('mark-text').oninput();let release;h.delayAction(new Promise(resolve=>{release=resolve;}));h.failActionReply(panelPreflightReply);const a=h.click('save-mark');await h.settle();h.$('mark-text').value='newer local B';h.$('mark-text').oninput();const b=h.click('save-mark');await h.settle();release();await a;await b;await h.settle();assert.equal(h.inspect().autoFailed,false);assert.equal(h.$('mark-text').value,'newer local B');assert.equal(h.inspect().queuedEdits[0][1].update.text,'newer local B');assert.equal(h.calls.filter(call=>call.action==='edit').length,1);assert.equal(h.inspect().dirty,true);
});
test('Panel preflight: wrong or abnormal scope stays unknown and cannot release any protected request',async()=>{
 for(const [name,change]of [['batch',p=>p.client_batch_id='panel-action-00000000-0000-0000-0000-000000000000'],['action',p=>p.action='mark'],['object',p=>p.expected_object_id='9'.repeat(32)],['draft',p=>p.draft_revision++],['extra',p=>p.inferred=true],['provider',p=>p.provider_request_id='forged-provider'],['phase',p=>p.phase='after_scientific_dispatch'],['retry',p=>p.automatic_retry=true]]){const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});await submitRejectedEdit(h,body=>panelPreflightReply(body,change));assert.equal(h.inspect().autoFailed,true,name);assert.equal(h.inspect().queuedEdits.length,1,name);assert.equal((await h.nativeAction('prepare-close')).ok,false,name);assert.equal(h.calls.filter(call=>call.action==='edit').length,1,name);}
});
test('Panel preflight: ordinary error text and transport failure keep the original unknown guard',async()=>{
 for(const failure of ['409 not_submitted Historical ROI preflight refused',new Error('Response lost after scientific dispatch')]){const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});selectSavedRoi(h);h.$('mark-text').value='local name';h.$('mark-text').oninput();h.failAction(failure);await h.click('save-mark');await h.finish();assert.equal(h.inspect().autoFailed,true);assert.equal(h.inspect().state.last_operation.request_id,'old-return-spatial');assert.equal(h.server().last_operation.request_id,'controlled-lost-request');assert.equal((await h.nativeAction('prepare-close')).ok,false);assert.equal(h.calls.filter(call=>call.action==='edit').length,1);}
});

test('Panel preflight: a new ROI rejected after local qualification retains geometry and permits explicit NoSave',async()=>{
 const f=rejectedEditFixture();f.source.object.annotations=[];f.source.selection=null;f.source.window_collection.windows[0].latest_observation_view_object_id=f.source.object.object_id;const h=await harness(f.source,{windowStates:[f.target]}),operation=copy(h.inspect().state.last_operation);h.failActionReply(panelPreflightReply);roiStroke(h,'roi',[15,15],[40,40]);await h.finishRoi();await h.settle();assert.equal(h.calls[0].action,'mark');assert.match(h.calls[0].client_batch_id,/^panel-action-/);assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().roiCreationRecovery,null);assert.equal(h.inspect().draft.kind,'rectangle');assert.equal(h.$('roi-reason').value,'');assert.equal(h.server().object.annotations.length,0);assert.deepEqual(h.inspect().state.last_operation,operation);await h.click('recover');assert.deepEqual(h.calls.map(call=>call.action),['mark']);assert.equal((await h.nativeAction('prepare-close')).ok,true);await h.click('workspace-discard');await h.settle();const closing=await h.nativeAction('prepare-close');assert.equal(closing.ok,true,closing.error);assert.equal(h.inspect().dirty,false);assert.deepEqual(h.calls.map(call=>call.action),['mark']);
});

test('Panel preflight: observation edit rejection keeps its reason as an explicit local draft',async()=>{
 const f=rejectedEditFixture();f.source.window_collection.windows[0].latest_observation_view_object_id=f.source.object.object_id;const h=await harness(f.source,{windowStates:[f.target]});selectSavedRoi(h);h.$('roi-reason').value='A reason not yet applied';h.$('roi-reason').oninput();h.failActionReply(panelPreflightReply);await h.click('save-observation');await h.settle();assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().roiCreationRecovery,null);assert.equal(h.$('roi-reason').value,'A reason not yet applied');assert.equal(h.inspect().dirty,true);assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].note,'A reason not yet applied');await h.click('recover');assert.equal(h.calls.length,1);assert.equal((await h.nativeAction('prepare-close')).ok,true);
});

test('Panel preflight: mark wrong-batch proof or ordinary error never releases creation recovery',async()=>{
 for(const reply of [body=>panelPreflightReply(body,p=>p.client_batch_id='panel-action-00000000-0000-0000-0000-000000000000'),()=>({error:'409 historical source; not_submitted'})]){const f=rejectedEditFixture();f.source.object.annotations=[];f.source.selection=null;f.source.window_collection.windows[0].latest_observation_view_object_id=f.source.object.object_id;const h=await harness(f.source,{windowStates:[f.target]});h.failActionReply(reply);roiStroke(h,'roi',[15,15],[40,40]);await h.finishRoi();await h.settle();assert.equal(h.inspect().autoFailed,true);assert.ok(h.inspect().roiCreationRecovery);assert.equal(h.inspect().roiCreationRecovery.object_id,null);assert.equal((await h.nativeAction('prepare-close')).ok,false);assert.equal(h.calls.length,1);}
});

test('Panel preflight: an existing scientific unknown is still queried by its original request',async()=>{
 const f=rejectedEditFixture();f.source.last_operation={action:'edit',state:'unknown',request_id:'older-real-unknown'};const h=await harness(f.source,{windowStates:[f.target]});await submitRejectedEdit(h);assert.equal((await h.nativeAction('prepare-close')).ok,false);h.recoverResponse({action:'edit',state:'submitted',request_id:'older-real-unknown'});await h.click('recover');assert.deepEqual(h.calls.map(call=>call.action),['edit','recover']);assert.equal(h.calls[1].params.request_id,'older-real-unknown');assert.equal(h.inspect().state.last_operation.request_id,'older-real-unknown');assert.equal((await h.nativeAction('prepare-close')).ok,false);
});

test('Panel preflight: figure export stops at a retained rejected queue and never spins or resubmits',async()=>{
 const f=rejectedEditFixture(),h=await harness(f.source,{windowStates:[f.target]});await submitRejectedEdit(h);await h.click('export-figure');assert.match(h.$('message').textContent,/未应用修改.*本地草稿/);assert.deepEqual(h.calls.map(call=>call.action),['edit']);assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().queuedEdits.length,1);
});

test('Panel preflight: a subsequent figure-base failure cannot be hidden by an earlier mark refusal',async()=>{
 const f=rejectedEditFixture();f.source.object.annotations=[];f.source.selection=null;f.source.window_collection.windows[0].latest_observation_view_object_id=f.source.object.object_id;const h=await harness(f.source,{windowStates:[f.target]});h.failActionReply(panelPreflightReply);roiStroke(h,'roi',[15,15],[40,40]);await h.finishRoi();await h.settle();assert.equal(h.inspect().dirty,false);h.failAction('Figure base response unknown after dispatch');await h.click('export-figure');await h.click('recover');assert.deepEqual(h.calls.map(call=>call.action),['mark','figure-base','recover']);assert.equal(h.server().object.annotations.length,0);
});

function sourceProofUiFixture(){const f=windowActivationFixture();f.source.tools=[{name:'image_source_proof'},{name:'image_source_proof_info'}];f.source.workspace_analysis={schema_version:1,status:'clean',dirty:false,working_revision:1,save_id:'saved-source',saved_revision:1,recovery_available:false,unresolved_request_id:null,unresolved_save_id:null};f.source.source_proofs={schema_version:1,records:[],references:[]};return f;}
function sourceProofUiRecord(f){return {proof_object_id:'7'.repeat(32),manifest_sha256:'a'.repeat(64),root_object_id:f.source.object.object_id,frame_identity:copy(f.source.frame_identity),purpose:'saved_source',basis:'current',status:'verified',eligible_for_exact_scope:true,eligible_for_strict_reuse:false,adopted:false};}

test('source proof UI: record, adopt and explicit workspace Save remain separate operations',async()=>{
 const f=sourceProofUiFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();const proof=sourceProofUiRecord(f);h.actionResult(server=>({...server,source_proofs:{schema_version:1,records:[proof],references:[]}}));await h.click('record-source-proof');assert.deepEqual(h.calls.map(call=>call.action),['source-proof']);assert.equal(h.calls[0].params.purpose,'saved_source');assert.equal(h.inspect().state.source_proofs.records[0].adopted,false);assert.equal(h.actionTrace.includes('adopt-source-proof'),false);assert.equal(h.actionTrace.includes('save'),false);const adopt=h.$('source-proof-records').children[0].children[1];await adopt.onclick();await h.settle();assert.equal(h.actionTrace.filter(action=>action==='adopt-source-proof').length,1);assert.equal(h.inspect().state.source_proofs.records[0].adopted,true);assert.equal(h.inspect().state.workspace_analysis.status,'dirty');assert.equal(h.actionTrace.includes('save'),false);assert.equal(h.calls.some(call=>['fft','preview','measure'].includes(call.action)),false);await h.click('workspace-discard');await h.settle();assert.equal(h.inspect().state.workspace_analysis.status,'clean');assert.equal(h.calls.some(call=>call.action==='revoke-source-proof'),false);
});

test('source proof UI: recording completion preserves newer local reason and never adopts it automatically',async()=>{
 const f=sourceProofUiFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();let release;h.delayAction(new Promise(resolve=>release=resolve));h.actionResult(server=>({...server,source_proofs:{schema_version:1,records:[sourceProofUiRecord(f)],references:[]}}));const recording=h.click('record-source-proof');await h.settle();h.$('roi-reason').value='New reason while proof is being recorded';h.$('roi-reason').oninput();release();await recording;assert.equal(h.$('roi-reason').value,'New reason while proof is being recorded');assert.equal(h.inspect().dirty,true);assert.equal(h.inspect().state.source_proofs.records[0].adopted,false);assert.equal(h.actionTrace.includes('adopt-source-proof'),false);assert.equal(h.actionTrace.includes('save'),false);assert.deepEqual(h.calls.map(call=>call.action),['source-proof']);
});

test('source proof UI: a lost response blocks NoSave and queries only the frozen original request',async()=>{
 const f=sourceProofUiFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.failAction(new Error('Proof response lost after dispatch'));await h.click('record-source-proof');const sent=h.calls[0],request_id=sent.params.request_id;assert.equal((await h.nativeAction('prepare-close')).ok,false);await h.click('record-source-proof');assert.equal(h.calls.length,1);h.actionResult(server=>({...server,last_operation:{action:'source-proof',state:'completed',request_id,object_id:'7'.repeat(32)},source_proof_query:{schema_version:1,action:'source-proof',request_id,state:'completed',proof_object_id:'7'.repeat(32),automatic_retry:false},source_proofs:{schema_version:1,records:[sourceProofUiRecord(f)],references:[]}}));await h.click('query-source-proof');assert.deepEqual(h.calls.map(call=>call.action),['source-proof','query-source-proof']);assert.equal(h.calls[1].params.request_id,request_id);assert.equal((await h.nativeAction('prepare-close')).ok,true);assert.equal(h.actionTrace.includes('adopt-source-proof'),false);
});

test('source proof UI: only the exact local before-dispatch receipt releases its wait and keeps the old operation',async()=>{
 const f=sourceProofUiFixture();f.source.last_operation={action:'return-spatial',state:'completed',request_id:'old-spatial'};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.failActionReply(()=>({error:'Controlled fresh guard rejected'}));await h.click('record-source-proof');const sent=h.calls[0],receipt={schema_version:1,action:'source-proof',request_id:sent.params.request_id,expected_object_id:sent.expected_object_id,draft_revision:sent.draft_revision,params:copy(sent.params),scope:'current_helper_only',state:'not_submitted',phase:'before_provider_dispatch',provider_request_id:null,automatic_retry:false,reason:'Fresh guard rejected'};assert.equal((await h.nativeAction('prepare-close')).ok,false);h.actionResult(server=>({...server,source_proof_query:{...receipt,request_id:'wrong-batch'}}));await h.click('query-source-proof');assert.equal((await h.nativeAction('prepare-close')).ok,false);h.actionResult(server=>({...server,source_proof_query:receipt}));await h.click('query-source-proof');assert.equal((await h.nativeAction('prepare-close')).ok,true);assert.deepEqual(h.inspect().state.last_operation,f.source.last_operation);assert.deepEqual(h.calls.map(call=>call.action),['source-proof','query-source-proof','query-source-proof']);
});

test('source proof UI: explicit reading shows revoked reasons without clearing notes or offering adoption',async()=>{
 const f=sourceProofUiFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.$('roi-reason').value='Keep this uncommitted note';h.$('roi-reason').oninput();const revoked={...sourceProofUiRecord(f),status:'revoked',eligible_for_exact_scope:false,reason:'Exact parent proof was revoked'};h.actionResult(server=>({...server,source_proofs:{schema_version:1,records:[revoked],references:[]}}));await h.click('read-source-proofs');const row=h.$('source-proof-records').children[0];assert.match(row.children[0].textContent,/已撤回.*Exact parent proof was revoked/);assert.equal(row.children.length,1);assert.equal(h.$('roi-reason').value,'Keep this uncommitted note');assert.equal(h.inspect().dirty,true);assert.deepEqual(h.calls.map(call=>call.action),['read-source-proofs']);
});

test('source proof UI: exact invalid-proof refusal permits metadata repair and never retries retained edits automatically',async()=>{
 const f=sourceProofUiFixture();f.source.object.annotations=copy(savedRectangleFixture().object.annotations);const old={...sourceProofUiRecord(f),adopted:true},oldRef={kind:'source_proof_reference_v1',object_id:old.proof_object_id,manifest_sha256:old.manifest_sha256};f.source.source_proofs={schema_version:1,records:[old],references:[oldRef]};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();await submitRejectedEdit(h,body=>{const server=h.server();server.source_proofs.records[0]={proof_object_id:old.proof_object_id,manifest_sha256:null,adopted_manifest_sha256:oldRef.manifest_sha256,status:'revoked',purpose:null,basis:null,root_object_id:null,frame_identity:null,eligible_for_exact_scope:false,eligible_for_strict_reuse:false,adopted:true,reason:'Old source proof revoked'};h.setServer(server);return panelPreflightReply(body,p=>p.code='SOURCE_PROOF_INVALID');});assert.equal(h.inspect().autoFailed,false);assert.equal(h.inspect().queuedEdits.length,1);assert.equal(h.$('fft').disabled,true);assert.equal(h.inspect().state.source_proofs.records[0].manifest_sha256,null);assert.equal(h.inspect().state.source_proofs.records[0].adopted,true);assert.equal(h.inspect().state.source_proofs.records[0].adopted_manifest_sha256,oldRef.manifest_sha256);assert.equal(h.$('record-source-proof').disabled,false);const fields=h.$('mark-text').value,selection=copy(h.inspect().draft),lease=h.inspect().draftRevision,view=copy(h.inspect().view),newProof={...sourceProofUiRecord(f),proof_object_id:'6'.repeat(32),manifest_sha256:'b'.repeat(64)};h.actionResult(server=>({...server,source_proofs:{schema_version:1,records:[server.source_proofs.records[0],newProof],references:[oldRef]}}));await h.click('record-source-proof');assert.equal(h.$('mark-text').value,fields);h.$('replace-source-proof').value=oldRef.object_id;h.$('replace-source-proof').onchange();const replace=h.$('source-proof-records').children[1].children[1];assert.equal(replace.textContent,'明确替换所选证明引用');assert.equal(replace.disabled,false);await replace.onclick();await h.settle();assert.equal(h.$('mark-text').value,fields);assert.deepEqual(h.inspect().draft,selection);assert.deepEqual(h.inspect().view,view);assert.equal(h.inspect().draftRevision,lease);assert.equal(h.inspect().queuedEdits.length,1);assert.equal(h.inspect().autoFailed,false);assert.deepEqual(h.calls.map(call=>call.action),['edit','source-proof']);assert.equal(h.actionTrace.filter(action=>action==='adopt-source-proof').length,1);assert.deepEqual(h.inspect().state.source_proofs.references,[{kind:'source_proof_reference_v1',object_id:newProof.proof_object_id,manifest_sha256:newProof.manifest_sha256}]);
});

test('source proof UI: provider admission clears only its exact original tool receipt and never a plain state label',async()=>{
 const f=sourceProofUiFixture(),h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();h.failAction(new Error('Admission response lost'));await h.click('record-source-proof');const sent=h.calls[0],request_id=sent.params.request_id,admission={schema_version:1,kind:'image_operation_admission_failure',provider:'external-image-workspace',tool:'image_source_proof',code:'WORKSPACE_WRITE_CONFLICT',submission_state:'not_submitted',request_id,original_request_id:'other-owner',automatic_retry:false},receipt={schema_version:1,action:'source-proof',request_id,expected_object_id:sent.expected_object_id,draft_revision:sent.draft_revision,params:copy(sent.params),state:'not_submitted',phase:'provider_admission',scope:'exact_original_provider_request',provider_request_id:request_id,automatic_retry:false,admission_failure:admission};h.actionResult(server=>({...server,last_operation:{action:'source-proof',request_id,state:'not_submitted'},source_proof_query:{...receipt,admission_failure:{...admission,tool:'image_fft'}}}));await h.click('query-source-proof');assert.equal((await h.nativeAction('prepare-close')).ok,false,'a bare last_operation state or different tool cannot release the local original');h.actionResult(server=>({...server,source_proof_query:receipt}));await h.click('query-source-proof');assert.equal((await h.nativeAction('prepare-close')).ok,true);assert.deepEqual(h.calls.map(call=>call.action),['source-proof','query-source-proof','query-source-proof']);assert.equal(h.inspect().autoFailed,false);assert.equal(h.actionTrace.includes('adopt-source-proof'),false);
});


test('Agent summary reads existing execution history locally, retains #121 facts and marks a failed history read unknown',async()=>{
 for(const mode of ['available','unreadable','late-edit','late-applied','late-applied-no-poll','late-applied-draft','late-source','late-unknown']){
  const unavailable=mode==='unreadable',f=relationUiFixture();f.initial.research_question={version:1,text:'Original applied question',context_object_id:f.initial.object.object_id,frame_object_id:sourceId,recorded_utc:'2026-11-07T10:00:00.000Z'};let historyReads=0,releaseHistory;const h=await harness(f.initial,{windowStates:f.windowStates,relationRead:async(url,state)=>{
   const source=state.window_collection.windows.find(w=>w.role==='fft').source_reference;
   if(url==='/api/execution-history'){historyReads++;if(mode.startsWith('late-'))await new Promise(resolve=>{releaseHistory=resolve;});if(unavailable)throw Error('Controlled local history read failure');return {schema_version:1,read_only:true,records:[{schema_version:1,kind:'gui_fft_input_v1',request_id:'panel-'+'a'.repeat(32)+'-1',input_relative_path:'panel-journals/public/exact.input.json',input_sha256:'b'.repeat(64),qualification:'unavailable',status:'completed',execution_status:'completed',fft_object_id:source.raw_fft_object_id,reason:'Scientific source ancestry exceeds budget',input_snapshot:{schema_version:1,source_view_object_id:source.input_view_object_id,provider_input_object_id:sourceId,frame_object_id:sourceId,float_roi_xyxy:source.processing_rect_xyxy.map((v,i)=>i<2?v+.2:v-.2),processing_rect_xyxy:source.processing_rect_xyxy,recipe:{window:'hann',subtract_mean:true}}}]};}
   const active=panelRoiHandoff(state);return {...emptyRelationRead(url,state),helper_session_id:state.helper_session_id,panel_generation:state.panel_generation,interaction_gate:active.interaction_gate,active_handoff:active,source_observations:[{object_id:state.object.object_id,roles:['active_spatial','fft_input'],status:'validated',frame_object_id:sourceId,handoff:active,observations:[]}],fft_relations:[{window_id:'saved-fft',display_object_id:state.window_collection.windows.find(w=>w.role==='fft').object_id,raw_fft_object_id:source.raw_fft_object_id,input_view_object_id:source.input_view_object_id,status:'validated',reason_code:null,calibration_relation:'unknown',processing_rect_xyxy:source.processing_rect_xyxy,input_float_coordinates:null,input_annotation_id:null,current_observation_matches:[]}]};
  }});await h.finishWindows();const opening=h.click('agent-continue');
  if(mode.startsWith('late-')){
   for(let i=0;i<80&&!releaseHistory;i++)await Promise.resolve();assert.ok(releaseHistory);
   if(mode==='late-edit'||mode==='late-applied-draft'){h.$('research-question').value='Retain this newer local intent';h.$('research-question').oninput();}
   if(mode!=='late-edit'){const next=h.server();next.state_revision++;
    if(mode==='late-source'){next.object.object_id='7'.repeat(32);}
    else if(mode==='late-unknown')next.last_operation={action:'fft',state:'unknown',request_id:'exact-original-pending'};
    else next.research_question={...next.research_question,text:'Newer applied intent',recorded_utc:'2026-11-07T12:00:00.000Z'};
    h.setServer(next);if(mode!=='late-applied-no-poll'&&mode!=='late-unknown')await h.poll();
   }
   releaseHistory();await opening;assert.notEqual(h.$('agent-handoff-dialog').open,true,mode);assert.equal(h.$('agent-prompt').value,'',mode);assert.equal(h.calls.length,0,mode);
   if(mode==='late-edit'||mode==='late-applied-draft'){assert.equal(h.$('research-question').value,'Retain this newer local intent');assert.equal(h.beforeUnload().prevented,true);}
   if(mode==='late-applied'||mode==='late-applied-draft'){assert.equal(h.inspect().state.research_question.text,'Newer applied intent');assert.equal(h.inspect().state.state_revision,h.server().state_revision);}
   continue;
  }
  await opening;assert.equal(h.$('agent-handoff-dialog').open,true,h.$('message').textContent);assert.equal(historyReads,1);const text=h.$('agent-prompt').value;assert.match(text,/strict_reuse_eligibility.*unknown/);assert.match(text,/不自动补算或重发/);if(unavailable)assert.match(text,/execution_history_unavailable/);else{assert.match(text,/Scientific source ancestry exceeds budget/);assert.match(text,/execution_status.*completed/);assert.match(text,/frozen_input_qualification.*unavailable/);assert.match(text,/panel-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1/);}assert.equal(h.calls.length,0);assert.equal(h.server().last_operation,null);
 }
});


test('metadata question polling preserves expanded exact-result trace, ROI, camera and unsaved question',async()=>{
 const f=relationUiFixture(),{s,entries}=leadUiFixture();Object.assign(f.initial,{research_question:s.research_question,workspace_analysis:s.workspace_analysis,research_lead_session_id:s.research_lead_session_id});
 const h=await harness(f.initial,{windowStates:f.windowStates,statisticsHistory:entries});await h.finishWindows();await h.click('open-research-lead');fillLeadUi(h);await h.click('apply-research-lead');await h.settle();
 h.draw('rectangle');await h.settle();h.$('zoom').value='1.8';h.$('zoom').oninput();h.$('mode').value='pan';h.event('pointerdown',30,20);h.event('pointermove',48,29);h.event('pointerup',48,29);await h.settle();await h.finishWindows();h.$('measurement-workspace').open=true;
 h.$('research-question').value='Keep this local Δ question draft';h.$('research-question').oninput();
 const trace=()=>h.$('research-lead-list').children[0].children.find(e=>e.children[0]?.textContent==='原结果、请求与哈希（只读）');trace().open=true;
 const before=h.inspect(),saved=copy(h.server().research_leads),savepoint=copy(h.server().workspace_analysis),next=h.server();next.state_revision++;next.research_question={...next.research_question,text:'New remotely applied question',recorded_utc:'2026-11-07T13:00:00.000Z'};next.workspace_analysis={...next.workspace_analysis,working_revision:next.workspace_analysis.working_revision+1,status:'dirty',dirty:true};h.setServer(next);await h.poll();await h.settle();
 assert.equal(h.inspect().state.research_question.text,'New remotely applied question');assert.equal(h.$('research-question').value,'Keep this local Δ question draft');assert.deepEqual(h.inspect().draft,before.draft);assert.deepEqual(h.inspect().view,before.view);assert.equal(h.inspect().selectedId,before.selectedId);assert.equal(h.$('measurement-workspace').open,true);assert.equal(trace().open,true,'question-only refresh must not collapse the exact result being inspected');assert.match(elementText(trace()),/saved-8/);assert.notEqual(h.$('research-lead-list').children[0].children.filter(e=>e.children[0]?.textContent==='原结果、请求与哈希（只读）')[1].open,true,'other result expansion is independent');assert.match(elementText(h.$('research-lead-list')),/旧问题的历史线索/);assert.deepEqual(h.server().research_leads,saved);
 assert.match(h.$('research-question-status').textContent,/尚未应用/);assert.match(h.$('workspace-save-status').textContent,/未保存修改/);assert.equal(h.inspect().state.workspace_analysis.save_id,savepoint.save_id);assert.equal(h.inspect().state.workspace_analysis.saved_revision,savepoint.saved_revision);assert.equal(h.calls.length,0);assert.equal(h.actionTrace.includes('save'),false);
});


function publicResultLeadFixture(){
 const {s,entries}=leadUiFixture();s.object.panels[0].source_rect_xyxy=[0,0,64,64];s.object.panels[0].image_rect_xyxy=[0,0,64,64];
 for(const entry of entries){entry.request_id='text_tool_'+entry.object_id;entry.input_object_id=sourceId;}
 const e=entries[0],output={status:'completed',request_id:e.request_id,object_id:e.object_id,frame_id:sourceId,manifest_sha256:e.manifest_sha256,input_manifest_sha256:e.input_manifest_sha256,statistics_sha256:e.statistics_sha256,source_rect_xyxy:e.source_rect_xyxy,statistics:e.statistics};
 const packet={enabled:true,status:'completed',active:false,source:{frame_id:sourceId,shape_yx:[64,64],dtype:'uint16'},source_view_id:viewId,host:{thread_id:'public-ledger-thread'},operations:[{id:'public-op',question:'A separate public model question',thread_id:'public-ledger-thread',turn_id:'public-ledger-turn',state:'completed',messages:[{phase:'final_answer',text:'MODEL_INTERPRETATION_NOT_ADOPTED'}]}],tool_calls:[{phase:'completed',tool:'image_statistics',threadId:'public-ledger-thread',turnId:'public-ledger-turn',callId:'public-ledger-call',request_id:e.request_id,output}]};
 return {s,entries,packet};
}
function publicResultUse(h){return h.$('public-research-results').children[0].children.find(e=>e.textContent==='用这条原统计整理线索');}
test('public result handoff locates its ROI and enters the existing explicit lead workflow with exact original provenance',async()=>{
 const {s,entries,packet}=publicResultLeadFixture(),h=await harness(s,{statisticsHistory:entries,publicResearchPacket:packet});h.$('public-research-question').value='Keep separate unsent public draft';
 const card=h.$('public-research-results').children[0];await card.children.find(e=>e.textContent==='定位原图 ROI').onclick();await h.settle();assert.deepEqual(h.inspect().draft.coordinates,entries[0].source_rect_xyxy);const selection=copy(h.inspect().draft),question=copy(h.server().research_question);
 assert.equal(publicResultUse(h).disabled,false);await publicResultUse(h).onclick();assert.equal(h.$('research-lead-dialog').open,true,h.$('public-research-source-status').textContent);assert.equal(h.server().research_leads,undefined);assert.equal(h.$('lead-hypothesis').value,'');assert.equal(h.$('lead-unknowns').value,'');assert.equal(h.$('lead-next-step').value,'');assert.match(h.$('lead-question-binding').textContent,new RegExp(question.text));assert.doesNotMatch(h.$('lead-question-binding').textContent,/separate public model question/);assert.deepEqual(h.inspect().draft,selection);assert.equal(h.$('public-research-question').value,'Keep separate unsent public draft');
 const choices=h.$('lead-evidence-choices').children,first=choices[0];assert.equal(first.children[0].children[0].checked,true);assert.equal(first.children[1].value,'');assert.equal(first.children[2].value,'');assert.equal(choices[1].children[0].children[0].checked,false);assert.equal(h.calls.length,0);assert.equal(h.actionTrace.includes('question'),false);
 for(const [id,value]of [['lead-hypothesis','A human contrast proposal'],['lead-unknowns','Formation and calibration remain unknown'],['lead-next-step','Plan a comparable observation']]){h.$(id).value=value;h.$(id).oninput();}first.children[1].value='unknown';first.children[1].oninput();first.children[2].value='Human-reviewed numerical observation; no material identification';first.children[2].oninput();await h.click('apply-research-lead');await h.settle();
 const record=h.server().research_leads.entries[0];assert.deepEqual(record.question,question);assert.equal(record.evidence.length,1);assert.equal(record.evidence[0].reference.request_id,entries[0].request_id);assert.equal(record.evidence[0].reference.result_id,entries[0].object_id);assert.equal(record.evidence[0].reference.input_view_id,sourceId);assert.equal(record.evidence[0].reference.statistics_sha256,entries[0].statistics_sha256);assert.doesNotMatch(JSON.stringify(record),/MODEL_INTERPRETATION_NOT_ADOPTED/);assert.equal(h.actionTrace.filter(a=>a==='create-research-lead').length,1);assert.equal(h.actionTrace.includes('save'),false);assert.equal(h.calls.length,0);
 const inspect=h.$('research-lead-list').children[0].children.find(e=>e.textContent==='核查这条原统计');await inspect.onclick();assert.equal(h.$('statistics-history-rows').children.length,1);assert.match(elementText(h.$('statistics-history-rows')),new RegExp(entries[0].request_id));assert.match(elementText(h.$('statistics-history-rows')),/保存 ROI：\[0,0,2,2\]/);assert.equal(h.calls.length,0);
});
test('new public result cards carry their explicit saved view through lead selection, application and inspection',async()=>{
 const {s,entries,packet}=publicResultLeadFixture();for(const entry of entries)entry.input_object_id=viewId;packet.tool_calls[0].output.input_object_id=viewId;
 const h=await harness(s,{statisticsHistory:entries,publicResearchPacket:packet});await publicResultUse(h).onclick();assert.equal(h.$('research-lead-dialog').open,true,h.$('public-research-source-status').textContent);assert.equal(h.$('lead-evidence-choices').children[0].children[0].children[0].checked,true);
 h.$('lead-hypothesis').value='Explicit view-bound public result, not a material finding';h.$('lead-hypothesis').oninput();h.$('lead-next-step').value='Plan a comparable check without executing it';h.$('lead-next-step').oninput();h.$('lead-evidence-choices').children[0].children[1].value='supports';h.$('lead-evidence-choices').children[0].children[2].value='The original saved display input is retained';await h.click('apply-research-lead');await h.settle();
 const reference=h.server().research_leads.entries[0].evidence[0].reference;assert.equal(reference.input_view_id,viewId);assert.equal(reference.frame_id,sourceId);assert.equal(reference.input_manifest_sha256,entries[0].input_manifest_sha256);assert.equal(h.calls.length,0);await leadStatisticsButton(h).onclick();assert.equal(h.$('statistics-history-dialog').open,true);assert.match(elementText(h.$('statistics-history-rows')),new RegExp(entries[0].request_id));
});
test('new public result explicit input and original manifest must both match the saved reference',async()=>{
 for(const change of ['input','manifest','invalid-input']){
  const {s,entries,packet}=publicResultLeadFixture();entries[0].input_object_id=viewId;packet.tool_calls[0].output.input_object_id=change==='input'?sourceId:change==='invalid-input'?'not-an-id':viewId;if(change==='manifest')entries[0].input_manifest_sha256='0'.repeat(64);
  const h=await harness(s,{statisticsHistory:entries,publicResearchPacket:packet});await publicResultUse(h).onclick();assert.notEqual(h.$('research-lead-dialog').open,true,change);assert.equal(h.server().research_leads,undefined);assert.equal(h.calls.length,0);
 }
});
test('public result handoff refuses missing, changed, ambiguous or wrong-input saved records without adopting substitutes',async()=>{
 for(const change of ['missing','hash','request','duplicate','wrong-input']){
  const {s,entries,packet}=publicResultLeadFixture();if(change==='missing')entries.shift();else if(change==='hash')entries[0].statistics_sha256='0'.repeat(64);else if(change==='request')entries[0].request_id='text_tool_'+'0'.repeat(32);else if(change==='duplicate')entries.push(copy(entries[0]));else entries[0].input_object_id=viewId;
  const h=await harness(s,{statisticsHistory:entries,publicResearchPacket:copy(packet)});await publicResultUse(h).onclick();assert.notEqual(h.$('research-lead-dialog').open,true,change);assert.equal(h.server().research_leads,undefined);assert.equal(h.calls.length,0);assert.equal(h.actionTrace.includes('create-research-lead'),false);assert.match(h.$('public-research-source-status').textContent,/未整理线索/);
 }
});
test('public result handoff requires a settled same-frame local question and retains its typed draft',async()=>{
 for(const change of ['missing-question','different-frame','local-draft','unknown']){const {s,entries,packet}=publicResultLeadFixture();if(change==='missing-question')delete s.research_question;if(change==='different-frame')s.frame_identity.frame_object_id='7'.repeat(32);if(change==='unknown')s.last_operation={state:'unknown',action:'fft',request_id:'retained-original'};const h=await harness(s,{statisticsHistory:entries,publicResearchPacket:packet});if(change==='local-draft'){h.$('research-question').value='Preserve this unapplied local intent';h.$('research-question').oninput();}const reads=h.getCalls.filter(p=>p.startsWith('/api/statistics-history?')).length;
  await publicResultUse(h).onclick();assert.notEqual(h.$('research-lead-dialog').open,true,change);assert.equal(h.server().research_leads,undefined);assert.equal(h.calls.length,0);assert.equal(h.getCalls.filter(p=>p.startsWith('/api/statistics-history?')).length,reads);if(change==='local-draft')assert.equal(h.$('research-question').value,'Preserve this unapplied local intent');if(change==='unknown')assert.equal(h.server().last_operation.request_id,'retained-original');
 }
});
test('public result handoff drops a changed applied question during history read and coalesces duplicate clicks',async()=>{
 const {s,entries,packet}=publicResultLeadFixture(),h=await harness(s,{statisticsHistory:entries,publicResearchPacket:packet});let release;h.delayStatisticsHistory(new Promise(resolve=>{release=resolve;}));const reads=h.getCalls.filter(p=>p.startsWith('/api/statistics-history?')).length,button=publicResultUse(h),opening=button.onclick();for(let i=0;i<30;i++)await Promise.resolve();await button.onclick();assert.equal(h.getCalls.filter(p=>p.startsWith('/api/statistics-history?')).length,reads+1);
 const next=h.server();next.state_revision++;next.research_question={...next.research_question,text:'A newer applied intent'};h.setServer(next);await h.poll();release();await opening;assert.notEqual(h.$('research-lead-dialog').open,true);assert.equal(h.server().research_question.text,'A newer applied intent');assert.equal(h.server().research_leads,undefined);assert.equal(h.calls.length,0);
});


// Component-only delayed reads: no HTTP, provider, model, native UI or file writes.
function delayedPublicLeadEditor(){
 const {s,entries,packet}=publicResultLeadFixture(),elements=new Map();
 const element=()=>({textContent:'',value:'',hidden:false,children:[],append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;}});
 const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},createElement:element};
 const history={schema_version:1,read_only:true,scope:'same_frame_source_pixels',object_id:s.object.object_id,frame_object_id:sourceId,entries:copy(entries),total:entries.length};
 let reads=0,writes=0,release,secondStarted;const second=new Promise(resolve=>{secondStarted=resolve;}),waiting=new Promise(resolve=>{release=resolve;});
 const ui=new ResearchLeadsUI({document,getState:()=>s,allowEdit:()=>true,requestId:()=> '6'.repeat(32),history:async()=>{if(++reads===2){secondStarted();await waiting;}return copy(history);},read:async()=>{throw Error('Unexpected lead read');},resolve:async()=>{throw Error('Unexpected recovery');},commit:async()=>{writes++;throw Error('Unexpected write');},navigate:async()=>{throw Error('Unexpected navigation');},changed(){},paint(){},error(){}});
 const output=packet.tool_calls[0].output,identity={result_id:output.object_id,request_id:output.request_id,frame_id:output.frame_id,manifest_sha256:output.manifest_sha256,input_manifest_sha256:output.input_manifest_sha256,statistics_sha256:output.statistics_sha256};
 return {s,ui,elements,identity,entries,second,release,reads:()=>reads,writes:()=>writes};
}
test('public result handoff rejects every frozen context change during its second history read',async()=>{
 const changes={
  object:s=>{s.object.object_id='7'.repeat(32);},
  frame:s=>{s.frame_identity.frame_object_id='7'.repeat(32);},
  panel:s=>{s.panel_id='new-panel';},
  helper:s=>{s.helper_session_id='new-helper';},
  generation:s=>{s.panel_generation=(s.panel_generation??0)+1;},
  revision:s=>{s.state_revision=(s.state_revision??0)+1;},
  draft:s=>{s.edit_state={...s.edit_state,draft_revision:(s.edit_state?.draft_revision??0)+1};},
  selection:s=>{s.selection={kind:'rectangle',coordinates:[10,10,12,12]};},
  question:s=>{s.research_question.text='A newer applied question';}
 };
 for(const [name,change]of Object.entries(changes)){
  const h=delayedPublicLeadEditor(),opening=h.ui.openPublicResult(h.identity);await h.second;assert.equal(h.reads(),2,name);assert.equal(h.elements.get('lead-create-fields').hidden,true,name);
  change(h.s);const newer=copy(h.s),rejected=assert.rejects(opening,/问题或历史上下文已改变/,name);h.release();await rejected;
  assert.notEqual(h.elements.get('research-lead-dialog').open,true,name);assert.equal(h.elements.get('lead-evidence-choices').children.length,0,name);assert.equal(h.ui.unsettled,false,name);assert.equal(h.writes(),0,name);assert.deepEqual(h.s,newer,name);
 }
});
test('public result handoff completes a stable second history read with only its exact original selection',async()=>{
 const h=delayedPublicLeadEditor(),opening=h.ui.openPublicResult(h.identity);await h.second;h.release();assert.equal(await opening,true);assert.equal(h.reads(),2);assert.equal(h.writes(),0);
 const choices=h.elements.get('lead-evidence-choices').children;assert.equal(choices[0].children[0].children[0].checked,true);assert.equal(choices[1].children[0].children[0].checked,false);assert.match(elementText(choices[0]),new RegExp(h.entries[0].request_id));assert.equal(h.elements.get('lead-hypothesis').value,'');assert.equal(h.elements.get('lead-create-fields').hidden,false);
});
test('public result handoff late second read cannot close or overwrite a newer editor after cancellation',async()=>{
 const h=delayedPublicLeadEditor(),opening=h.ui.openPublicResult(h.identity);await h.second;h.elements.get('cancel-research-lead').onclick();h.s.panel_generation=(h.s.panel_generation??0)+1;
 assert.equal(await h.ui.open(),true);h.elements.get('lead-hypothesis').value='Keep this newer manual input';h.elements.get('lead-hypothesis').oninput();const choices=h.elements.get('lead-evidence-choices').children;
 h.release();assert.equal(await opening,false);assert.equal(h.elements.get('research-lead-dialog').open,true);assert.equal(h.elements.get('lead-hypothesis').value,'Keep this newer manual input');assert.equal(h.elements.get('lead-evidence-choices').children,choices);assert.equal(h.ui.unsettled,true);assert.equal(h.writes(),0);
});


test('joint native preflight keeps unapplied question local and requires one applied saved-view question',async()=>{
 const s=questionWorkspaceFixture(),sent=[],h=await harness(s,{desktopReview:(...args)=>sent.push(args)});await h.finishWindows();assert.equal(h.$('review-visual-input').hidden,false);assert.equal(h.$('review-visual-input').disabled,true);
 h.$('research-question').value='Keep this explicit question local';h.$('research-question').oninput();assert.equal((await h.nativeAction('prepare-joint-review')).ok,false);assert.equal(h.server().research_question,undefined);assert.equal(h.calls.length,0);
 await h.click('apply-research-question');await h.settle();const r=await h.nativeAction('prepare-joint-review');assert.equal(r.ok,true,r.error);assert.equal(r.working_revision,h.server().workspace_analysis.working_revision);assert.equal(h.$('review-visual-input').disabled,true);assert.equal((await h.nativeAction('finish-joint-review')).ok,true);await h.click('review-visual-input');assert.deepEqual(sent,[],'local evidence dialog is not a native approval or send');assert.equal(h.calls.length,0);
});
test('joint operational revision locks image and question without resetting either; saved statistics and stop remain available',async()=>{
 const {s,entries}=leadUiFixture(),sent=[],h=await harness(s,{statisticsHistory:entries,desktopReview:()=>{},desktopStop:(...args)=>sent.push(args),desktopOpen:()=>{}});await h.finishWindows();const before=h.inspect(),next=h.server();next.joint_research={revision:1,status:'reviewing',locked:true,notice:'真实发送保持关闭；仅本地核对',confirmation:'none',results:[]};h.setServer(next);await h.poll();await h.settle();
 for(const id of ['research-question','apply-research-question','cancel-research-question','workspace-save','view-statistics','desktop-open-image','review-visual-input'])assert.equal(h.$(id).disabled,true,id);assert.equal(h.$('stop-visual-review').hidden,false);assert.equal(h.$('stop-visual-review').disabled,false);assert.deepEqual(h.inspect().state.object,before.state.object);assert.deepEqual(h.inspect().state.research_question,before.state.research_question);
 const writes=h.calls.length;await h.click('open-statistics-history');assert.equal(h.$('statistics-history-dialog').open,true);assert.equal(h.$('statistics-history-rows').children.length,2);await h.click('close-statistics-history');await h.click('stop-visual-review');assert.deepEqual(sent,[[]]);assert.equal(h.calls.length,writes);assert.equal((await h.nativeAction('save')).ok,false);
 const unlocked=h.server();unlocked.joint_research={...next.joint_research,revision:2,status:'cancelled',locked:false};h.setServer(unlocked);await h.poll();await h.settle();assert.equal(h.$('research-question').disabled,false);assert.equal(h.$('stop-visual-review').hidden,true);assert.deepEqual(h.inspect().state.research_question,before.state.research_question);
});

test('native review preparation pauses automatic draft publication and camera gestures until its finish handshake',async()=>{
 const s=questionWorkspaceFixture();s.research_question={version:1,text:'Local applied question',context_object_id:viewId,frame_object_id:sourceId,recorded_utc:'2026-11-08T00:00:00.000Z'};const h=await harness(s,{desktopReview:()=>{}});await h.finishWindows();assert.equal((await h.nativeAction('prepare-joint-review')).ok,true);const drafts=h.draftCalls.length,before=h.inspect();await h.publishDraft({includeSelection:true,urgent:true});h.draw('rectangle');await h.settle();await h.key('f');assert.equal(h.draftCalls.length,drafts);assert.equal(h.inspect().draft,null);assert.deepEqual(h.inspect().view,before.view);
 const server=h.server();server.joint_research={revision:1,status:'reviewing',locked:true,notice:'local only',confirmation:'none'};server.state_revision++;h.setServer(server);await h.poll();await h.publishDraft({urgent:true});assert.equal(h.draftCalls.length,drafts);
 const cancelled=h.server();cancelled.joint_research={...server.joint_research,revision:2,status:'cancelled',locked:false};h.setServer(cancelled);assert.equal((await h.nativeAction('finish-joint-review')).ok,true);await h.publishDraft({includeSelection:true,urgent:true});assert.ok(h.draftCalls.length>drafts);assert.doesNotMatch(h.$('message').textContent,/草稿交接未确认/);assert.equal((await h.nativeAction('prepare-close')).ok,true);
});

test('joint model answer and verified numeric results stay separate with query-scope correction',async()=>{
 const s=questionWorkspaceFixture();s.joint_research={revision:1,review_id:'a'.repeat(32),status:'completed',locked:false,notice:'Public official model trial',confirmation:'native_public_send',review:{question:'Compare'},host:{agent_messages:[{text:'<script>not executable model text</script>',phase:'final_answer'}]},results:[{status:'completed',request_id:'text_tool_'+'1'.repeat(32),object_id:'2'.repeat(32),source_rect_xyxy:[4,4,28,60],statistics:{sample_count:1344,mean:110,stddev:10,minimum:100,maximum:120}},{status:'not_dispatched',code:'QUERY_OUTSIDE_SESSION',queried_request_outcome:'not_checked'}]};
 const h=await harness(s,{desktopReview:()=>{}});await h.finishWindows();assert.equal(h.$('joint-research-answer').children[0].textContent,'<script>not executable model text</script>');assert.match(elementText(h.$('joint-research-statistics')),/均值=110/);assert.match(elementText(h.$('joint-research-statistics')),/text_tool_/);assert.match(h.$('joint-research-query-note').textContent,/不表示原记录失败或不存在/);assert.equal(h.$('joint-research-record').open,true);assert.equal(h.$('review-visual-input').disabled,true);assert.equal(h.calls.length,0);
});
test('reopened joint run renders saved answer without reconnecting or calculating',async()=>{
 const s=questionWorkspaceFixture();s.joint_research={revision:0,status:'idle',locked:false,notice:'Local',confirmation:'none',review:null,history:[{review_id:'a'.repeat(32),status:'completed',question:'Saved comparison',frame_id:sourceId,source_view_id:viewId,notice:'已保存；仅查看，不重算',agent_messages:[{text:'Saved original answer'}],results:[]}]};const sent=[],h=await harness(s,{desktopReview:(...a)=>sent.push(a)});await h.finishWindows();assert.equal(h.$('joint-research-history').value,'a'.repeat(32));assert.equal(h.$('joint-research-answer').children[0].textContent,'Saved original answer');assert.match(h.$('joint-research-record-notice').textContent,/仅查看/);assert.equal(h.calls.length,0);assert.equal(sent.length,0);
});

test('length, angle and diffraction open distinct contextual tools without scientific calls',async()=>{
 const h=await harness();await h.finishWindows();const before=h.inspect().state.object;
 for(const [entry,title]of [['length-tool-entry','通用长度测量'],['angle-tool-entry','通用角度测量'],['diffraction-tool-entry','衍射标定与反射测量']]){await h.click(entry);assert.equal(h.$('measurement-tool-controls').hidden,false);assert.equal(h.$('measurement-tool-title').textContent,title);assert.equal(h.bodyClasses.has('compact-empty-properties'),false);if(entry==='angle-tool-entry')assert.match(h.$('measurement-tool-hint').textContent,/共端点/);if(entry==='length-tool-entry')assert.match(h.$('measurement-tool-hint').textContent,/画线/);}
 assert.equal(h.calls.length,0);assert.deepEqual(h.inspect().state.object,before);
});

for(const open of [false,true])test('measurement preserves the researcher results-dock choice '+open,async()=>{const h=await harness();h.$('measurement-workspace').open=open;h.draw('line');await h.settle();await h.click('measure');await h.settle();assert.equal(h.calls.filter(c=>c.action==='measure').length,1);assert.equal(Boolean(h.$('measurement-workspace').open),open,'continuous point/line work must not unexpectedly resize the image canvas');assert.equal(h.inspect().state.last_operation.kind,'measure');});

test('HAADF candidates require explicit channel/ROI and preserve original source coordinates',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);
 assert.equal(h.$('column-detect').disabled,true);
 h.$('column-haadf').checked=true;h.$('column-haadf').onchange();
 for(const [id,value]of [['column-distance','3'],['column-threshold','0.1'],['column-sigma','0'],['column-prominence','0.05']])h.$(id).value=value;
 assert.equal(h.$('column-detect').disabled,false);
 await h.click('column-detect');assert.equal(h.calls.length,1);const call=h.calls[0];assert.equal(call.action,'column-candidates');assert.equal(call.params.modality,'haadf');assert.deepEqual(call.params.selection.coordinates,[40,32,120,92]);assert.equal(call.params.selection.source_object_id,sourceId);assert.equal(call.params.smooth_sigma,0);assert.match(h.$('column-status').textContent,/保留这些修正/);
});
test('HAADF candidate controls never dispatch on missing declaration, dirty draft or reciprocal image',async()=>{
 const h=await harness(savedRectangleFixture());selectSavedRoi(h);await h.click('column-detect');assert.equal(h.calls.length,0);
 h.$('column-haadf').checked=true;h.$('mark-text').value='Unsubmitted manual correction';h.$('mark-text').oninput();await h.click('column-detect');assert.equal(h.calls.length,0);assert.equal(h.$('mark-text').value,'Unsubmitted manual correction');
 const s=fixture();s.object.panels[0].domain='source_array_indices';const reciprocal=await harness(s);assert.equal(reciprocal.$('column-detect').disabled,true);assert.equal(reciprocal.$('column-add').disabled,true);
});
test('HAADF manual point deletion saves retraction under the stable anchor, never deletes science',async()=>{
 const s=fixture();s.object.annotations=[{annotation_id:'cc-stable',kind:'point',text:'',note:'Original detector provenance',color:'amber',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[60,48]}}];
 const h=await harness(s);h.$('existing').value='cc-stable';h.$('existing').onchange();h.flush();await h.click('column-delete');await h.finish();
 assert.equal(h.calls[0].action,'edit');assert.equal(h.calls[0].params.updates[0].annotation_id,'cc-stable');assert.equal(h.calls[0].params.updates[0].status,'retracted');const mark=h.inspect().state.object.annotations[0];assert.equal(mark.status,'retracted');assert.deepEqual(mark.anchor.coordinates,[60,48]);assert.equal(mark.note,'Original detector provenance');
});
test('HAADF direct entry opens candidates without science, and channel declaration never leaks to another source',async()=>{
 const h=await harness();await h.click('column-candidate-entry');assert.equal(h.$('column-candidate-controls').open,true);assert.equal(h.$('fft-parameters').open,false);assert.equal(h.calls.length,0);
 h.$('column-haadf').checked=true;h.$('column-haadf').onchange();const next=h.server();next.object.object_id='9'.repeat(32);next.object.panels[0].source_object_id='8'.repeat(32);h.setServer(next);await h.click('reload');assert.equal(h.$('column-haadf').checked,false);assert.equal(h.calls.length,0);
});

// Endpoint continuation runs the actual UI handlers. It does not relax the
// backend's exact shared-endpoint check or derive geometry from label text.
function angleContinuationFixture(domain='spatial_pixels'){
 const s=fixture(),p=domain==='frequency'?{domain,source_object_id:sourceId,image_rect_xyxy:[0,0,128,96],fft_shape_yx:[257,511]}:{domain,source_object_id:sourceId,image_rect_xyxy:[0,0,128,96],source_rect_xyxy:[20.25,12.5,276.25,204.5]};
 const points=domain==='frequency'?[[.0135879209671899,-.129576298356191],[.1688694972132587,.213223467161866]]:[[39.12345678901234,28.98765432109876],[159.23456789012345,102.45678901234567]];
 const coordinate_space=coordinates.coordinateSpace(p),entry={kind:'measure',object_id:'d'.repeat(32),measurement_object_id:'d'.repeat(32),measurement_manifest_sha256:'f'.repeat(64),annotation_id:'first-angle-arm',name:'First saved line',status:'current',same_grid:true,visible_in_current_view:true,annotation_matches_current:true,coordinate_space,scientific_grid_identity:{source_grid_object_id:sourceId},points};
 s.object.panels=[p];s.object.annotations=[{annotation_id:entry.annotation_id,kind:'line',text:'First saved line',color:'cyan',status:'hypothesized',coordinates:coordinates.transformCoordinates(points.flat(),p,{inverse:true}),anchor:{source_object_id:sourceId,coordinate_space,coordinates:points.flat()}}];s.measurement_entries=[entry];return {s,p,points,entry};
}
async function selectAngleLine(h){await h.settle();h.$('existing').value='first-angle-arm';h.$('existing').onchange();h.flush();await h.click('angle-tool-entry');await h.settle();}

test('angle continuation copies either saved endpoint exactly across scaled spatial, scalar and FFT panels',async()=>{
 const {measurementAnglePoints}=await import('../lib/image_measurement_records.mjs');
 for(const domain of ['spatial_pixels','source_array_indices','frequency'])for(const endpoint of [0,1]){
  const {s,p,points,entry}=angleContinuationFixture(domain),h=await harness(s);await selectAngleLine(h);const id=endpoint?'angle-reuse-end':'angle-reuse-start';assert.equal(h.$(id).hidden,false);assert.equal(h.$(id).disabled,false,domain);
  await h.click(id);await h.click(id);assert.equal(h.calls.length,0,'arming and repeated clicks cannot create a saved measurement');assert.equal(h.$('angle-cancel-arm').hidden,false);assert.match(h.$('measurement-tool-hint').textContent,/精确端点/);
  h.event('pointerdown',82.3,61.7);h.event('pointerup',82.3,61.7);await h.settle();const draft=h.inspect().draft;
  assert.deepEqual(draft.coordinates.slice(0,2),points[endpoint],domain);assert.ok(draft.coordinates.slice(2).every((value,index)=>Math.abs(value-coordinates.transformCoordinates([82.3,61.7],p)[index])<1e-12));assert.equal(draft.source_object_id,sourceId);assert.equal(draft.coordinate_space,entry.coordinate_space);assert.equal(h.$('angle-cancel-arm').hidden,true);
  assert.equal(h.calls.length,0);await h.click('measure');await h.settle();assert.deepEqual(h.calls.map(call=>call.action),['mark','measure']);assert.deepEqual(h.calls[0].params.selection.coordinates,draft.coordinates);assert.deepEqual(h.calls[1].params.selection.coordinates,draft.coordinates);assert.deepEqual(h.server().object.annotations[0],s.object.annotations[0]);
  const second={...entry,object_id:'e'.repeat(32),measurement_object_id:'e'.repeat(32),points:[draft.coordinates.slice(0,2),draft.coordinates.slice(2)]};
  assert.deepEqual(measurementAnglePoints([entry,second],[entry.object_id,second.object_id]),[points[endpoint],points[1-endpoint],second.points[1]],'unchanged exact backend validation accepts UI-generated vectors');
 }
});

test('angle continuation cancel, Escape, tool switch and interrupted drag retain the first immutable line',async()=>{
 for(const cancel of ['button','escape','tool','pointercancel','lostpointercapture']){
  const {s}=angleContinuationFixture(),h=await harness(s);await selectAngleLine(h);const before=h.inspect().draft;await h.click('angle-reuse-start');
  if(cancel==='button')await h.click('angle-cancel-arm');else if(cancel==='escape')h.key('Escape');else if(cancel==='tool')h.key('l');else{h.event('pointerdown',80,60);h.event(cancel,80,60);}await h.settle();
  assert.equal(h.$('angle-cancel-arm').hidden,true,cancel);assert.doesNotMatch(h.$('measurement-tool-hint').textContent,/已复用精确端点/,cancel);assert.deepEqual(h.inspect().draft,before,cancel);assert.deepEqual(h.server().object.annotations,s.object.annotations);assert.equal(h.calls.length,0,cancel);
  h.event('pointerdown',75,55);h.event('pointerup',85,65);await h.settle();assert.notDeepEqual(h.inspect().draft.coordinates.slice(0,2),s.measurement_entries[0].points[0],'the cancelled endpoint must not leak into a later normal line');
 }
});

test('angle continuation refuses unqualified records, pending edits and unresolved scientific requests',async()=>{
 for(const invalid of ['historical','grid','visible','annotation','foreign','manifest','dirty','unknown']){
  const {s}=angleContinuationFixture(),entry=s.measurement_entries[0];if(invalid==='historical')entry.status='historical';if(invalid==='grid')entry.same_grid=false;if(invalid==='visible')entry.visible_in_current_view=false;if(invalid==='annotation')entry.annotation_matches_current=false;if(invalid==='foreign')entry.scientific_grid_identity.source_grid_object_id='9'.repeat(32);if(invalid==='manifest')delete entry.measurement_manifest_sha256;if(invalid==='unknown')s.last_operation={state:'unknown',request_id:'original-angle-request'};
  const h=await harness(s);await selectAngleLine(h);if(invalid==='dirty'){h.$('mark-text').value='Keep unsaved line name';h.$('mark-text').oninput();}const before=h.inspect().draft;
  assert.equal(h.$('angle-reuse-start').disabled,true,invalid);await h.click('angle-reuse-start');assert.notEqual(h.$('angle-cancel-arm').hidden,false,invalid);assert.deepEqual(h.inspect().draft,before);assert.equal(h.calls.length,0,invalid);
 }
});

test('angle continuation survives zoom/pan but rejects a new image rather than carrying an old endpoint',async()=>{
 const {s,points}=angleContinuationFixture(),h=await harness(s);await selectAngleLine(h);await h.click('angle-reuse-end');h.$('zoom').value='1.8';h.$('zoom').oninput();h.event('pointerdown',30,20,{button:1});h.event('pointermove',40,25,{button:1});h.event('pointerup',40,25,{button:1});await h.settle();h.event('pointerdown',83,62);h.event('pointerup',83,62);await h.settle();assert.deepEqual(h.inspect().draft.coordinates.slice(0,2),points[1]);assert.equal(h.calls.length,0);
 const other=await harness(s);await selectAngleLine(other);await other.click('angle-reuse-start');const next=other.server();next.object.object_id='8'.repeat(32);next.object.annotations=[];next.measurement_entries=[];other.setServer(next);await other.click('reload');await other.settle();assert.equal(other.$('angle-cancel-arm').hidden,true);other.event('pointerdown',75,55);other.event('pointerup',85,65);await other.settle();assert.notDeepEqual(other.inspect().draft.coordinates.slice(0,2),points[0]);assert.equal(other.calls.length,0);
});

test('angle continuation rejects a zero-length second arm and allows retry after an outside-panel click',async()=>{
 const {s,p,points}=angleContinuationFixture(),h=await harness(s);await selectAngleLine(h);const before=h.inspect().draft;await h.click('angle-reuse-start');h.event('pointerdown',-20,-20);h.event('pointerup',-20,-20);await h.settle();assert.deepEqual(h.inspect().draft,before);assert.equal(h.calls.length,0);assert.equal(h.$('angle-cancel-arm').hidden,false);
 const [x,y]=coordinates.transformCoordinates(points[0],p,{inverse:true});h.event('pointerdown',x,y);h.event('pointerup',x,y);await h.settle();assert.deepEqual(h.inspect().draft,before);assert.match(h.$('message').textContent,/重合/);assert.equal(h.calls.length,0);
});

test('angle continuation completes the ordinary draw-save-reuse-save-angle workflow without another endpoint click',async()=>{
 const h=await harness();let count=0;h.measureResponse(body=>{
  const server=h.server(),selection=body.params.selection,id=(++count===1?'d':'e').repeat(32),record={kind:'measure',object_id:id,measurement_object_id:id,parent_object_id:body.expected_object_id,request_id:'ui-angle-arm-'+count,measurement_manifest_sha256:'f'.repeat(64),annotation_id:body.params.annotation_id,status:'current',same_grid:true,visible_in_current_view:true,annotation_matches_current:true,scientific_grid_identity:{source_grid_object_id:selection.source_object_id},coordinate_space:selection.coordinate_space,points:[selection.coordinates.slice(0,2),selection.coordinates.slice(2)],distance_pixels:1};server.measurement_entries=[...(server.measurement_entries??[]),record];h.setServer(server);return record;
 });
 await h.click('angle-tool-entry');h.draw('line');await h.settle();await h.click('measure');await h.settle();assert.equal(h.$('angle-reuse-start').disabled,false,'newly measured first line is immediately reusable');
 const first=copy(h.server().measurement_entries[0]);await h.click('angle-reuse-start');h.event('pointerdown',80,70);h.event('pointerup',80,70);await h.settle();await h.click('measure');await h.settle();assert.deepEqual(h.server().measurement_entries[1].points[0],first.points[0]);assert.deepEqual(h.calls.map(call=>call.action),['mark','measure','mark','measure']);assert.deepEqual(h.server().measurement_entries[0],first,'saving the second arm does not rewrite the first record');
 await h.click('measure-angle');assert.equal(h.$('angle-dialog').open,true);assert.equal(h.$('angle-first').value,'d'.repeat(32));assert.equal(h.$('angle-second').value,'e'.repeat(32));await h.click('angle-apply');assert.deepEqual(h.calls.at(-1).params.measurement_ids,['d'.repeat(32),'e'.repeat(32)]);assert.equal(h.calls.at(-1).action,'measure-angle');
});


function restoredCleanDraftFixture(){
 const f=ownedReasonDraftFixture();f.source.edit_state={draft_revision:1,dirty:false,gesture_active:false,annotation_edit:null};
 Object.assign(f.source.workspace_analysis,{status:'clean',dirty:false});
 const line={annotation_id:'saved-distance-after-context',kind:'line',text:'Saved distance',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[35,25,35,65]}};f.source.object.annotations.push(line);
 // The saved window context still names the earlier ROI, while the parked
 // working draft names a later selected distance, as in the restored workspace.
 Object.assign(f.source.workspace_analysis.active_window_draft,{selection:{kind:'line',...copy(line.anchor),panel:copy(panel)},selected_id:line.annotation_id,fields:{id:line.annotation_id,text:line.text,color:line.color,status:line.status},reason_dirty:false,content_dirty:false});
 f.source.tools=[{name:'image_calibrate'}];f.source.object.xy_calibration={coordinate_domain:'real_space',scope:'frame',xy_scale:{x:.012,y:.012446,unit:'nm'}};return f;
}
function fillRestoredCalibration(h){h.$('scale-y').value=.011314583333333333;h.$('source').value='Synthetic restore lease regression only';}

test('restored draft lease: cold hydration publishes the selected saved fields before calibration',async()=>{
 const f=restoredCleanDraftFixture(),h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();
 assert.equal(h.inspect().draftRevision,3,'load advances 1 to 2, restored selected fields advance to 3');assert.equal(h.inspect().dirty,false);assert.equal(h.inspect().selectedId,f.source.workspace_analysis.active_window_draft.selected_id);
 fillRestoredCalibration(h);await h.click('calibrate');const lease=h.actionLeases.find(entry=>entry.action==='calibrate');assert.ok(lease,h.$('message').textContent);assert.equal(lease.sent,lease.persisted,'calibration must bind the acknowledged restored lease, not an unpublished revision');assert.equal(h.calls.filter(entry=>entry.action==='calibrate').length,1);
});

test('restored draft lease: pending-result acceptance uses the hydrated lease without replaying calibration',async()=>{
 const f=restoredCleanDraftFixture();f.source.pending_result={object_id:'6'.repeat(32),request_id:'restored-calibration-original',reason:'unsaved_draft',scientific_operation_complete:true};f.source.last_operation={action:'recover',state:'completed_pending_view',request_id:'restored-calibration-original'};
 const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();h.actionResult(server=>({...server,object:{...server.object,object_id:'6'.repeat(32)},pending_result:null}));await h.click('accept-agent-result');
 const lease=h.actionLeases.find(entry=>entry.action==='accept-result');assert.ok(lease,h.$('message').textContent);assert.equal(lease.sent,lease.persisted,'the existing pending result must pass the exact draft CAS');assert.deepEqual(h.calls.map(entry=>entry.action),['accept-result']);assert.equal(h.inspect().state.object.object_id,'6'.repeat(32));assert.equal(h.inspect().state.pending_result,null);
});

test('restored draft lease: a failed publication prevents calibration and acceptance, without retrying science',async()=>{
 for(const action of ['calibrate','accept-agent-result']){
  const f=restoredCleanDraftFixture();if(action==='accept-agent-result')f.source.pending_result={object_id:'6'.repeat(32),request_id:'retained-original',reason:'unsaved_draft'};
  const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();h.failDraft('Controlled restored lease delivery failure');await h.publishDraft({includeSelection:true,urgent:true});const before=h.inspect(),drafts=h.draftCalls.length;fillRestoredCalibration(h);await h.click(action);
  assert.equal(h.calls.length,0,action);assert.equal(h.draftCalls.length,drafts,'a failed publication is not automatically retried by a scientific action');assert.deepEqual(h.inspect().draft,before.draft);assert.equal(h.inspect().draftRevision,before.draftRevision);assert.match(h.$('message').textContent,/Controlled restored lease delivery failure/);if(action==='accept-agent-result')assert.equal(h.inspect().state.pending_result.request_id,'retained-original');
 }
});

test('restored draft lease: newer display draft while awaiting publication aborts the stale calibration input',async()=>{
 const f=restoredCleanDraftFixture(),h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();let release;h.delayDraft(new Promise(resolve=>{release=resolve;}));const publication=h.publishDraft({includeSelection:true,urgent:true});fillRestoredCalibration(h);const operation=h.click('calibrate');await h.settle();assert.equal(h.calls.length,0);
 h.$('gamma').value='1.7';h.$('gamma').oninput();const current=h.inspect();assert.ok(current.draftRevision>3);release();await publication;await operation;await h.settle();assert.equal(h.calls.length,0,'do not dispatch science with the earlier captured revision');assert.deepEqual(h.inspect().draft,current.draft);assert.equal(Number(h.$('gamma').value),1.7);assert.equal(h.inspect().dirty,true);assert.equal(h.server().edit_state.draft_revision,current.draftRevision);assert.match(h.$('message').textContent,/草稿.*改变|选区.*改变/);
});

test('restored draft lease: failed draft publication does not block querying the exact unknown original request',async()=>{
 const f=restoredCleanDraftFixture();f.source.last_operation={action:'calibrate',state:'unknown',request_id:'restored-calibration-unknown'};
 const h=await harness(f.source,{windowStates:[f.target],draftLeaseAcks:true});await h.settle();assert.equal(h.calls.length,0);assert.equal(h.inspect().state.last_operation.request_id,'restored-calibration-unknown');
 h.failDraft('Controlled restored lease delivery failure');await h.publishDraft({includeSelection:true,urgent:true});h.recoverResponse({action:'calibrate',state:'unknown',request_id:'restored-calibration-unknown'});await h.click('recover');
 assert.deepEqual(h.calls.map(entry=>entry.action),['recover']);assert.equal(h.calls[0].params.request_id,'restored-calibration-unknown');assert.equal(h.inspect().state.last_operation.request_id,'restored-calibration-unknown');assert.equal(h.inspect().state.last_operation.state,'unknown');
});

test('internal trial input conditions: unknown stays unknown and applying is local versioned context, not calibration',async()=>{
 const h=await harness();assert.match(h.$('source-badge').textContent,/来源性质未知/);await h.click('open-input-context');assert.equal(h.$('input-context-dialog').open,true);assert.equal(h.$('input-origin').value,'unknown');
 h.$('input-origin').value='simulation';h.$('input-modality').value='hrtem';h.$('input-condition-notes').value='Fixture source, not an experiment';h.actionResult(s=>({...s,object:{...s.object,user_context:{input_origin:'simulation',modality:'hrtem',source_text:'Fixture source, not an experiment'}}}));await h.click('apply-input-context');
 const action=h.calls.find(x=>x.action==='input-context');assert.deepEqual(action.params,{input_origin:'simulation',modality:'hrtem',source_text:'Fixture source, not an experiment'});assert.equal(h.calls.some(x=>x.action==='calibrate'),false);assert.equal(h.$('input-context-dialog').open,false);assert.match(h.$('source-badge').textContent,/模拟/);assert.match(h.$('identity').textContent,/HRTEM/);
});
test('internal trial input conditions: native close refuses an unapplied form and cancel preserves the object',async()=>{
 const h=await harness(fixture(),{desktopOpen:()=>{}}),before=h.inspect().state.object;await h.click('open-input-context');h.$('input-condition-notes').value='Not applied';const reply=await h.nativeAction('prepare-close');assert.equal(reply.ok,false);assert.match(reply.error,/来源与条件/);assert.equal(h.$('input-context-dialog').open,true);await h.click('cancel-input-context');assert.equal(h.$('input-context-dialog').open,false);assert.equal(h.calls.length,0);assert.deepEqual(h.inspect().state.object,before);
});
test('internal trial input conditions: BF declaration cannot become HAADF by checking the candidate box',async()=>{
 const s=savedRectangleFixture();s.object.user_context={input_origin:'simulation',modality:'stem_bf'};const h=await harness(s);selectSavedRoi(h);h.$('column-haadf').checked=true;h.$('column-haadf').onchange();assert.equal(h.$('column-detect').disabled,true);await h.click('column-detect');assert.equal(h.calls.length,0);assert.match(h.$('message').textContent,/不是 HAADF/);
});


test('image calibration task: entry and advanced viewing preserve exact unequal axes and history',async()=>{
 const f=knownLengthFixture(),x=.012000927901950438,y=.011314583333333333;f.object.xy_calibration={calibration_id:'c'.repeat(32),status:'active',scope:'image',coordinate_domain:'real_space',revision:3,source_text:'Exact source sampling',xy_scale:{x,y,unit:'nm'}};
 const h=await harness(f),before=h.inspect();await h.click('calibration-entry');assert.equal(h.$('calibration').open,true);assert.equal(h.$('calibration-advanced').open,true);assert.equal(String(h.$('scale-x').value),String(x));assert.equal(String(h.$('scale-y').value),String(y));
 h.$('scale-x').focus();h.$('scale-y').focus();h.$('calibration-advanced').open=false;h.$('calibration-advanced').open=true;h.$('unit').onchange();assert.equal(Number(h.$('scale-x').value),x);assert.equal(Number(h.$('scale-y').value),y);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.calls.length,0);
 await h.click('calibration-draw');h.draw('line');await h.settle();await h.click('calibration-use-line');assert.equal(h.$('known-length-dialog').open,true);assert.equal(h.$('known-length-replace-field').hidden,false);h.$('known-length-value').value='5';h.$('known-length-value').oninput();assert.match(h.$('known-length-preview').textContent,/X = Y/);await h.click('known-length-apply');assert.equal(h.calls.filter(c=>c.action==='calibrate').length,0);assert.match(h.$('known-length-status').textContent,/明确确认/);await h.click('known-length-close');assert.deepEqual(h.inspect().state.object.xy_calibration,f.object.xy_calibration);
});
test('image calibration units convert both axes, cancel returns exact source, unapplied inputs block closing',async()=>{
 const f=knownLengthFixture(),x=.012000927901950438,y=.011314583333333333;f.object.xy_calibration={calibration_id:'c'.repeat(32),status:'active',scope:'image',coordinate_domain:'real_space',xy_scale:{x,y,unit:'nm'},source_text:'Original scale'};const h=await harness(f);
 h.$('unit').value='Å';h.$('unit').onchange();assert.equal(Number(h.$('scale-x').value),x*10);assert.equal(Number(h.$('scale-y').value),y*10);assert.equal(h.calls.length,0);const close=await h.nativeAction('prepare-close');assert.equal(close.ok,false);assert.match(close.error,/标定输入/);await h.click('calibration-reset');assert.equal(Number(h.$('scale-x').value),x);assert.equal(Number(h.$('scale-y').value),y);assert.equal(h.$('unit').value,'nm');assert.equal(h.calls.length,0);
 h.$('scale-y').value=String(y*1.1);h.$('scale-y').oninput();h.$('source').value='Explicit axis edit';await h.click('calibrate');assert.deepEqual(h.calls.at(-1).params.xy_scale,{x,y:y*1.1,unit:'nm'});
});
test('image calibration line preview validates nonpositive input and retains original source endpoints',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect();await h.click('known-length-entry');assert.equal(h.$('known-length-isotropic').checked,false);
 for(const value of ['',0,-1,'NaN']){h.$('known-length-value').value=value;h.$('known-length-value').oninput();assert.match(h.$('known-length-preview').textContent,/大于零/);await h.click('known-length-apply');}assert.equal(h.calls.length,0);
 h.$('known-length-isotropic').checked=true;h.$('known-length-value').value='10';h.$('known-length-unit').value='Å';h.$('known-length-unit').onchange();assert.match(h.$('known-length-preview').textContent,/等值约/);assert.deepEqual(h.inspect().draft,before.draft);await h.click('known-length-apply');const p=h.calls.find(c=>c.action==='calibrate').params;assert.equal(p.xy_scale.unit,'Å');assert.equal(p.xy_scale.x,10/Math.hypot(before.draft.coordinates[2]-before.draft.coordinates[0],before.draft.coordinates[3]-before.draft.coordinates[1]));assert.deepEqual(JSON.parse(p.source_text).endpoints_source_pixels,before.draft.coordinates);
});
test('calibration drawing uses Shift for both axes and Ctrl alone never snaps an existing drag',async()=>{
 const h=await harness(knownLengthFixture());await h.click('calibration-draw');assert.match(h.$('message').textContent,/仅 Shift/);assert.doesNotMatch(h.$('message').textContent,/Shift.*Ctrl/);
 for(const [end,axis] of [[[40,23],1],[[23,45],0]]){h.event('pointerdown',20,20);h.event('pointermove',...end,{shiftKey:true});h.event('pointerup',...end,{shiftKey:true});await h.settle();const p=h.inspect().draft.coordinates;assert.equal(p[axis],p[axis+2]);}
 h.event('pointerdown',20,20);h.event('pointerup',40,23,{ctrlKey:true});await h.settle();const p=h.inspect().draft.coordinates;assert.notEqual(p[0],p[2]);assert.notEqual(p[1],p[3]);
});

test('zero length ruler never publishes invalid endpoints and preserves the previous usable selection',async()=>{
 const h=await harness(knownLengthFixture());await h.click('calibration-draw');h.draw('line');await h.settle();const before=h.inspect().draft,requests=h.calls.length;
 h.event('pointerdown',30,30);h.event('pointerup',30,30);await h.settle();assert.deepEqual(h.inspect().draft,before);assert.match(h.$('message').textContent,/非零源像素长度/);assert.equal(h.calls.length,requests);
 for(const post of h.draftCalls){const sel=post.params?.selection;if(sel?.kind==='line')assert.notDeepEqual(sel.coordinates.slice(0,2),sel.coordinates.slice(2));}
 await h.click('measure');assert.equal(h.calls.at(-1).action,'measure');assert.deepEqual(h.calls.at(-1).params.selection.coordinates,before.coordinates);
});

test('direct angle task captures O A B on the image without creating distance records',async()=>{
 const h=await harness(knownLengthFixture());await h.click('angle-tool-entry');const before=h.inspect().draft;assert.equal(h.$('direct-angle-controls').hidden,false);assert.equal(h.$('angle-existing-tools').open,false);
 for(const [x,y]of [[20,20],[50,20],[20,50]]){h.event('pointerdown',x,y,{preventDefault(){}});h.flush();}assert.equal(h.calls.length,0);assert.equal(h.$('direct-angle-apply').disabled,false);assert.match(h.$('direct-angle-status').textContent,/O 为顶点/);assert.deepEqual(h.inspect().draft,before);
 h.measureResponse({object_id:'f'.repeat(32),measurement_type:'angle',angle_image_degrees:90,physical_angle:false});await h.click('direct-angle-apply');assert.deepEqual(h.calls.map(c=>c.action),['measure-angle']);const arms=h.calls[0].params.selections;assert.equal(arms.length,2);assert.deepEqual(arms[0].coordinates.slice(0,2),arms[1].coordinates.slice(0,2));assert.equal(arms[0].source_object_id,sourceId);assert.equal(arms[0].kind,'line');assert.equal(h.$('direct-angle-status').textContent,'点击“重新画三点”开始。');
});
test('direct angle rejects duplicate points and changed calibration, cancel preserves the previous selection',async()=>{
 const h=await harness(knownLengthFixture());h.draw('line');await h.settle();const before=h.inspect().draft;await h.click('angle-tool-entry');h.event('pointerdown',20,20,{preventDefault(){}});h.flush();h.event('pointerdown',20,20,{preventDefault(){}});h.flush();assert.match(h.$('message').textContent,/不能重合/);assert.equal(h.$('direct-angle-apply').disabled,true);assert.equal((await h.nativeAction('prepare-close')).ok,false);
 const next=h.server();next.object.xy_calibration={calibration_id:'e'.repeat(32),status:'active',xy_scale:{x:.1,y:.2,unit:'nm'}};h.setServer(next);await h.click('reload');h.event('pointerdown',30,20,{preventDefault(){}});h.flush();assert.match(h.$('message').textContent,/标定已改变/);await h.click('direct-angle-cancel');assert.deepEqual(h.inspect().draft,before);assert.equal(h.calls.filter(c=>['measure','measure-angle'].includes(c.action)).length,0);
});
test('direct angle lost outcome cannot be resubmitted by a second apply',async()=>{
 const h=await harness(knownLengthFixture());await h.click('angle-tool-entry');for(const [x,y]of [[20,20],[50,20],[20,50]]){h.event('pointerdown',x,y,{preventDefault(){}});h.flush();}h.failAction('Lost angle reply. Original request_id=angle-original');await h.click('direct-angle-apply');await h.click('direct-angle-apply');assert.equal(h.calls.filter(c=>c.action==='measure-angle').length,1);assert.equal(h.server().last_operation.request_id,'controlled-lost-request');assert.match(h.$('direct-angle-status').textContent,/原请求已提交/);
});
test('choosing a saved line or point switches the actual geometric selection as well as the label',async()=>{
 const h=await harness(annotated());h.draw('line');await h.settle();const mark=h.inspect().state.object.annotations.find(a=>a.annotation_id==='line-a');h.$('existing').value='line-a';h.$('existing').onchange();await h.settle();assert.deepEqual(h.inspect().draft.coordinates,mark.anchor.coordinates);assert.equal(h.inspect().draft.kind,'line');await h.click('measure');assert.equal(h.calls.filter(c=>c.action==='mark').length,0);assert.equal(h.calls.at(-1).params.annotation_id,'line-a');assert.deepEqual(h.calls.at(-1).params.selection.coordinates,mark.anchor.coordinates);
});

test('calibration presentation rounds only display; exact values and source endpoints remain in opt-in details',async()=>{
 const f=knownLengthFixture(),x=.012000927901950438,y=.011314583333333333;f.object.xy_calibration={status:'active',calibration_id:'c'.repeat(32),coordinate_domain:'real_space',scope:'image',xy_scale:{x,y,unit:'nm'},source_text:'Exact source'};const h=await harness(f);const before=h.inspect().state.object;
 assert.match(elementText(h.$('calibration-current-values')),/0.01200093/);assert.doesNotMatch(elementText(h.$('calibration-current-values')),/012000927901950438/);assert.equal(JSON.parse(h.$('calibration-exact').textContent).xy_scale.x,x);h.$('calibration-current-details').open=true;await h.click('calibration-entry');assert.equal(Number(h.$('scale-x').value),x);assert.equal(Number(h.$('scale-y').value),y);assert.deepEqual(h.inspect().state.object,before);assert.equal(h.calls.length,0);
 await h.click('calibration-draw');h.draw('line');await h.settle();await h.click('known-length-entry');h.$('known-length-isotropic').checked=true;const points=h.inspect().draft.coordinates,pixels=Math.hypot(points[2]-points[0],points[3]-points[1]),length=.009687500000000002*pixels;h.$('known-length-value').value=String(length);h.$('known-length-value').oninput();assert.match(h.$('known-length-preview').textContent,/0.0096875 nm/);assert.doesNotMatch(h.$('known-length-line-summary').textContent,/\[/);h.$('known-length-details').open=true;const raw=JSON.parse(h.$('known-length-exact-preview').textContent);assert.equal(raw.scale_x,length/pixels);assert.deepEqual(raw.endpoints_source_pixels,points);assert.equal(h.calls.length,0);
 h.$('known-length-replace').checked=true;await h.click('known-length-apply');assert.equal(h.calls.at(-1).params.xy_scale.x,raw.scale_x);assert.deepEqual(JSON.parse(h.calls.at(-1).params.source_text).endpoints_source_pixels,points);
});

test('task entries focus angle or candidates instead of leaving calibration above the active task',async()=>{
 const f=knownLengthFixture();f.object.xy_calibration={status:'active',scope:'image',xy_scale:{x:.012000927901950438,y:.011314583333333333,unit:'nm'}};const h=await harness(f),before=h.inspect().state.object;await h.click('calibration-entry');assert.equal(h.$('calibration').open,true);await h.click('angle-tool-entry');assert.equal(h.$('calibration').open,false);assert.equal(h.$('direct-angle-controls').hidden,false);await h.click('direct-angle-cancel');await h.click('calibration-entry');await h.click('column-candidate-entry');assert.equal(h.$('calibration').open,false);assert.equal(h.$('column-candidate-controls').open,true);assert.deepEqual(h.inspect().state.object,before);assert.equal(h.calls.length,0);
});


test('manual HAADF add survives drawing identity reset, selects saved point and can retract it',async()=>{
 const h=await harness();await h.click('column-add');const id=h.$('mark-id').value;assert.match(id,/^cc_manual_/);
 h.event('pointerdown',60,48);h.event('pointerup',60,48);await h.settle();assert.equal(h.$('mark-id').value,id);
 h.$('mark-text').value='Manual source point';h.$('mark-text').oninput();await h.click('save-mark');await h.settle();
 const mark=h.server().object.annotations.find(m=>m.annotation_id===id);assert.ok(mark);assert.equal(mark.kind,'point');assert.equal(h.$('existing').value,id);assert.equal(h.$('column-delete').disabled,false);
 await h.click('column-delete');await h.finish();assert.equal(h.server().object.annotations.find(m=>m.annotation_id===id).status,'retracted');
});
test('explicitly selected point takes priority over an overlapping line endpoint',async()=>{
 const s=fixture();s.object.annotations=[{annotation_id:'cc_overlap',kind:'point',text:'Selected column',color:'amber',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[60,48]}},{annotation_id:'later-line',kind:'line',text:'Distance',color:'cyan',status:'hypothesized',anchor:{source_object_id:sourceId,coordinate_space:'source_pixels',coordinates:[60,20,60,48]}}];
 const h=await harness(s);h.$('existing').value='cc_overlap';h.$('existing').onchange();await h.settle();
 h.event('pointerdown',40,36);h.event('pointermove',44,38);h.event('pointerup',44,38);await h.finish();
 const points=h.server().object.annotations;assert.deepEqual(points.find(m=>m.annotation_id==='cc_overlap').anchor.coordinates,[64,50]);assert.deepEqual(points.find(m=>m.annotation_id==='later-line').anchor.coordinates,[60,20,60,48]);assert.equal(h.calls.filter(c=>c.action==='edit').at(-1).params.updates[0].annotation_id,'cc_overlap');
});


test('calibration inspector stays full height without a selection and toggle preserves exact scale',async()=>{
 for(const calibrated of [false,true]){
  const f=knownLengthFixture();if(calibrated)f.object.xy_calibration={calibration_id:'c'.repeat(32),status:'active',scope:'image',coordinate_domain:'real_space',revision:1,source_text:'Exact source sampling',xy_scale:{x:.012000927901950438,y:.011314583333333333,unit:'nm'}};
  const h=await harness(f),before=h.inspect().state.object,camera=h.inspect().view,selection=h.inspect().draft;assert.equal(h.bodyClasses.has('compact-empty-properties'),true);await h.click('calibration-entry');assert.equal(h.$('calibration').open,true);assert.equal(h.bodyClasses.has('compact-empty-properties'),false,'explicit calibration is a real task even without an ROI');
  h.$('calibration-current-details').open=true;h.$('scale-x').focus();h.$('scale-y').focus();assert.deepEqual(h.inspect().state.object,before);assert.equal(h.calls.length,0);
  h.$('calibration').open=false;h.$('calibration').listeners.toggle();assert.equal(h.bodyClasses.has('compact-empty-properties'),true);h.$('calibration').open=true;h.$('calibration').listeners.toggle();assert.equal(h.bodyClasses.has('compact-empty-properties'),false);assert.deepEqual(h.inspect().state.object,before);assert.equal(h.calls.length,0);assert.deepEqual(h.inspect().view,camera);assert.deepEqual(h.inspect().draft,selection);
  if(calibrated){
   assert.equal(Number(h.$('scale-x').value),.012000927901950438);assert.equal(Number(h.$('scale-y').value),.011314583333333333);
   h.$('scale-x').value='.02';h.$('scale-x').oninput();assert.deepEqual(h.inspect().state.object,before);assert.equal((await h.nativeAction('prepare-close')).ok,false);h.$('calibration').open=false;h.$('calibration').listeners.toggle();await h.click('calibration-entry');assert.equal(h.$('scale-x').value,'.02','unapplied axis input survives close/reopen');assert.equal(Number(h.$('scale-y').value),.011314583333333333);await h.click('calibration-reset');assert.equal(Number(h.$('scale-x').value),.012000927901950438);assert.deepEqual(h.inspect().state.object,before);assert.deepEqual(h.inspect().view,camera);assert.deepEqual(h.inspect().draft,selection);assert.equal(h.calls.length,0);
  }
 }
});


test('calibration entries scroll only the inspector without scrolling ancestor viewports',async()=>{
 const h=await harness(knownLengthFixture()),before=h.inspect();let ancestorScrolls=0;h.$('calibration').scrollIntoView=()=>{ancestorScrolls++;};h.$('properties-panel').scrollTop=400;await h.click('calibration-entry');assert.equal(h.$('properties-panel').scrollTop,0);assert.equal(ancestorScrolls,0);assert.deepEqual(h.inspect().view,before.view);
 h.$('properties-panel').scrollTop=300;await h.click('calibration-draw');assert.equal(h.$('properties-panel').scrollTop,0);assert.equal(ancestorScrolls,0);assert.deepEqual(h.inspect().view,before.view);assert.deepEqual(h.inspect().state.object,before.state.object);assert.equal(h.calls.length,0);
});


test('startup status height is synchronized before saved camera restore while unresolved status stays visible',async()=>{
 for(const unresolved of [false,true]){
  const f=windowActivationFixture(),camera={scale:12.697916666666666,center_image_xy:[20.029532403609515,24.413453650533224]},panels={side:'properties',settings:false,results:false};Object.assign(f.source.window_collection.windows[0].view_context,{camera,ui_panels:panels});if(unresolved)f.source.last_operation={action:'fft',state:'unknown',request_id:'original-unresolved'};
  const h=await harness(f.source,{windowStates:[f.target],panelGeometry:true,startupStatusGeometry:true});await h.finishWindows();const height=unresolved?489.5:500;assert.equal(h.$('draft-status').hidden,!unresolved);assert.ok(Math.abs(h.inspect().view.y-(height/2-camera.center_image_xy[1]*camera.scale))<1e-9,'saved camera must use the final status-row height');assert.equal(h.inspect().view.scale,camera.scale);assert.equal(h.calls.length,0);
  const restored=h.server().window_collection.windows[0].view_context.camera;assert.ok(Math.abs(restored.center_image_xy[1]-camera.center_image_xy[1])<1e-12,'startup metadata must not accumulate a status-row offset');
 }
});

test('display tone: rapid local changes are request-free, custom dialog invalid/cancel atomic, reset and undo preserve geometry',async()=>{
 const h=await harness(savedRectangleFixture());await h.settle();const original=h.inspect().state.object,baseline=h.calls.length;
 for(const v of ['0.1','0.2','0.3']){h.$('brightness').value=v;h.$('brightness').oninput();}
 h.$('contrast').value='1.5';h.$('contrast').oninput();h.$('colormap').value='viridis';h.$('colormap').oninput();await h.settle();
 assert.equal(h.calls.length,baseline);assert.equal(h.inspect().dirty,true);assert.deepEqual(h.inspect().state.object,original);
 await h.click('tone-custom');h.$('tone-low-hex').value='invalid';await h.click('tone-confirm');assert.equal(h.$('tone-dialog').open,true);assert.match(h.$('tone-error').textContent,/无效/);assert.equal(h.$('colormap').value,'viridis');
 await h.click('tone-cancel');assert.equal(h.$('tone-dialog').open,false);assert.equal(h.$('colormap').value,'viridis');
 await h.click('tone-custom');h.$('tone-low-hex').value='#123456';h.$('tone-high-hex').value='#ABCDEF';await h.click('tone-confirm');assert.equal(h.$('colormap').value,'custom');assert.equal(h.$('tone-dialog').open,false);
 h.$('gamma').value='2.345678901234567';h.$('gamma').oninput();
 await h.click('reset-display');assert.equal(Number(h.$('brightness').value),0);assert.equal(Number(h.$('contrast').value),1);assert.equal(h.$('colormap').value,'gray');assert.deepEqual(h.inspect().state.object,original);assert.equal(h.$('gamma-label').textContent,'1');assert.equal(h.$('gamma-label').title,'1');
});
test('display tone: parked view restores the exact display recipe',async()=>{
 const f=windowActivationFixture();f.source.workspace_analysis={schema_version:1,status:'clean',working_revision:1,save_id:'saved-a',saved_revision:1,recovery_available:false,unresolved_request_id:null};const h=await harness(f.source,{windowStates:[f.target]});await h.finishWindows();
 h.$('brightness').value='0.25';h.$('brightness').oninput();h.$('colormap').value='magma';h.$('colormap').oninput();
 await h.activateWindow(f.targetWindow);await h.activateWindow(f.sourceWindow);assert.equal(Number(h.$('brightness').value),.25);assert.equal(h.$('colormap').value,'magma');
});
test('display tone: late decoded state cannot overwrite a newer local palette/brightness draft',async()=>{
 const h=await harness();let release;h.delayDecode(new Promise(resolve=>release=resolve));const next=fixture();next.object.object_id='c'.repeat(32);h.setServer(next);const reading=h.click('reload');await h.settle();
 h.$('brightness').value='0.35';h.$('brightness').oninput();h.$('colormap').value='cividis';h.$('colormap').oninput();release();await reading;
 assert.equal(Number(h.$('brightness').value),.35);assert.equal(h.$('colormap').value,'cividis');assert.equal(h.inspect().state.object.object_id,viewId);assert.equal(h.inspect().dirty,true);assert.equal(h.calls.length,0);
});

test('display tone: loading full-precision saved values does not round the draft recipe',async()=>{
 const f=fixture();f.object.display.tone={...displayTone.defaultTone,brightness:.123456789012345,contrast:1.23456789012345};f.object.display.gamma=.123456789012345;
 const h=await harness(f);assert.equal(Number(h.$('brightness').value),.123456789012345);assert.equal(Number(h.$('contrast').value),1.23456789012345);assert.equal(Number(h.$('gamma').value),.123456789012345);assert.equal(h.inspect().dirty,false);assert.equal(h.calls.length,0);
});

test('display tone: visual three-point dialog is staged, position persists, cancel and reset do not touch science',async()=>{
 const h=await harness(fixture()),original=copy(h.inspect().state.object);await h.click('tone-custom');
 h.$('tone-three').checked=true;h.$('tone-three').onchange();
 h.$('tone-low-picker').value='#112233';h.$('tone-low-picker').oninput();
 h.$('tone-mid-picker').value='#ff0000';h.$('tone-mid-picker').oninput();
 h.$('tone-high-picker').value='#fedcba';h.$('tone-high-picker').oninput();
 h.$('tone-mid-position').value='.27';h.$('tone-mid-position').oninput();
 assert.match(h.$('tone-gradient').style.background,/#ff0000 27%/);assert.equal(h.$('tone-low-hex').value,'#112233');
 assert.equal(h.calls.length,0);assert.equal(h.$('colormap').value,'gray');
 await h.click('tone-cancel');assert.equal(h.$('colormap').value,'gray');
 await h.click('tone-custom');h.$('tone-three').checked=true;h.$('tone-three').onchange();h.$('tone-mid-position').value='.27';h.$('tone-mid-position').oninput();await h.click('tone-confirm');
 await h.click('tone-custom');assert.equal(h.$('tone-three').checked,true);assert.equal(Number(h.$('tone-mid-position').value),.27);
 await h.click('tone-reset');assert.equal(h.$('tone-three').checked,false);assert.equal(h.$('tone-mid-position').hidden,true);assert.equal(h.$('tone-mid-picker').disabled,true);await h.click('tone-cancel');
 assert.deepEqual(h.inspect().state.object,original);assert.equal(h.calls.length,0);
});

test('display tone: saved extreme middle stops survive native range sanitization, confirm, save and fresh UI load',async()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8'),tag=html.match(/<input id="tone-mid-position"[^>]*>/)[0];
 const min=Number(tag.match(/min="([^"]+)"/)[1]),max=Number(tag.match(/max="([^"]+)"/)[1]);
 // The fixture's normal Element does not implement HTML range sanitization.
 // Model that browser behavior here using the actual packaged bounds, so the
 // old .01/.99 DOM fails before a no-edit confirmation can overwrite a recipe.
 function nativeRange(h){let v='0.5';Object.defineProperty(h.$('tone-mid-position'),'value',{configurable:true,get:()=>v,set:x=>{v=String(Math.max(min,Math.min(max,Number(x))));}});}
 for(const mid of [.001,.999]){
  const initial=questionWorkspaceFixture(),tone={brightness:0,contrast:1,colormap:'custom',reverse:false,colors:['#102040','#f04010','#f8f0a0'],positions:[0,mid,1]};initial.object.display={...initial.object.display,tone};
  const h=await harness(initial);nativeRange(h);await h.finishWindows();const original=copy(h.inspect().state.object);await h.click('tone-custom');assert.equal(Number(h.$('tone-mid-position').value),mid);
  await h.click('tone-cancel');await h.click('tone-custom');assert.equal(Number(h.$('tone-mid-position').value),mid);await h.click('tone-confirm');
  assert.deepEqual(h.inspect().state.object,original);assert.equal(h.calls.length,0,'no scientific redraw from merely confirming identical saved tone');
  const saved=await h.nativeAction('save');assert.equal(saved.ok,true,saved.error);await h.finishWindows();assert.equal(h.calls.length,0);assert.equal(h.server().object.display.tone.positions[1],mid);
  const fresh=await harness(copy(h.server()));nativeRange(fresh);await fresh.finishWindows();await fresh.click('tone-custom');assert.equal(Number(fresh.$('tone-mid-position').value),mid);await fresh.click('tone-confirm');
  assert.equal(fresh.calls.length,0);assert.equal(fresh.server().object.display.tone.positions[1],mid);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SaedWorkflowUI,parseSaedSpots,saedCurrentnessLabel,saedReviewReason,saedSourceSummary} from '../ui/image-panel/saed-workflow.mjs';

const image='a'.repeat(32),result='b'.repeat(32);
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const element=tag=>({tag,value:'',textContent:'',checked:false,disabled:false,hidden:false,children:[],append(...values){this.children.push(...values);},replaceChildren(...values){this.children=values;},showModal(){this.open=true;},close(){this.open=false;}});
const text=node=>[node.textContent,...node.children.map(text)].join(' ');
function fixture(){
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,element('input'));return elements.get(id);};
 const state={object:{object_id:image,array_domain:'reciprocal',xy_calibration:{status:'active',coordinate_domain:'reciprocal_space',xy_scale:{x:.1,y:-.1,unit:'1/nm'},dc_index_xy:[64,64]}},tools:[{name:'image_saed'}]};
 let data={study:null,selected_index:-1,history:[],run:null,result:null,overlay_png_base64:null,unavailable:null,currentness:'no_result',read_only:true},selection=null;
 const reads=[],actions=[],errors=[];
 const defaults={'saed-center-mode':'stored','saed-spots-mode':'auto','saed-max-spots':'12','saed-min-distance':'3','saed-threshold':'.1','saed-exclude-radius':'5','saed-max-index':'3','saed-relative-tolerance':'.03','saed-angle-tolerance':'2'};
 for(const [id,value]of Object.entries(defaults))el(id).value=value;
 el('saed-model-fcc').checked=true;el('saed-model-bcc').checked=true;
 const ui=new SaedWorkflowUI({getElementById:el,createElement:element},()=>state,async url=>{reads.push(url);return structuredClone(data);},async(name,params)=>{actions.push({name,params:structuredClone(params)});},()=>selection,message=>errors.push(message));
 return {el,ui,state,reads,actions,errors,setData(value){data=value;},selection(value){selection=value;}};
}
function saved({historical=false}={}){
 return {study:{version:1,runs:[]},selected_index:0,history:[{index:0,created_utc:'2026-11-30T10:00:00Z',image_object_id:image}],run:{image_object_id:image,parameters:{source_text:'saved source'},result:{object_id:result}},result:{object_id:result,analysis_status:'NEEDS_REVIEW',review_reasons:['MISSING_ACTIVE_RECIPROCAL_SCALE: retained'],report:{center:{mode:'auto',xy:[63.5,64.25]},spots:[{id:'g1',xy:[74,64]},{id:'g2',xy:[64,74]}],measurement:{spots:[{id:'g1',xy:[74,64],g_xy_cycles_per_nm:[1,0],d_nm:1}],angles:[{from:'g1',to:'g2',angle_deg:90}]},indexing:{chemical_phase_identified:false,model_results:[{requested_model:'HCP',status:'completed',candidates:[{zone_axis_uvtw:[0,0,0,1],lattice_parameter_a_nm:.32,lattice_parameter_c_nm:.52,matched_count:2,rms_relative_vector_residual:.001,observations:[{observation_index:0,matched:true,hkl:[1,0,0],hkil:[1,0,-1,0]},{observation_index:1,matched:false,hkl:null}]}]},{requested_model:'FCC',status:'unavailable',reason:'Missing optional dependency'}]}}},overlay_png_base64:'c2F2ZWQ=',unavailable:null,currentness:historical?'historical_source':'current_saved_image',read_only:true};
}

test('manual source-pixel tables are bounded, finite and retain IDs without inventing crystal indices',()=>{
 assert.deepEqual(parseSaedSpots('g1 1.25, 2.5\n3，4'),[{id:'g1',xy:[1.25,2.5]},{id:'P2',xy:[3,4]}]);
 assert.equal(parseSaedSpots(Array.from({length:128},(_,i)=>`${i} ${i+1}`).join('\n')).length,128);
 for(const input of ['', 'g1 NaN 2\ng2 3 4','g1 1 2\ng1 3 4','g1 1 2\ng2 1 2',Array.from({length:129},(_,i)=>`${i} ${i+1}`).join('\n')])assert.throws(()=>parseSaedSpots(input));
});

test('opening, restoring and refreshing saved result displays never dispatch scientific work',async()=>{
 const h=fixture(),record=saved();h.setData(record);h.el('saed-source').value='Local unexecuted hypothesis';
 h.el('open-saed-workflow').onclick();await settle();h.el('saed-refresh').onclick();await settle();
 assert.equal(h.el('saed-dialog').open,true);
 assert.equal(h.actions.length,0);
 assert.equal(h.el('saed-source').value,'Local unexecuted hypothesis');
 assert.equal(h.el('saed-spots').value,'');
 assert.match(text(h.el('saed-results')),/0\.32/);
 assert.match(text(h.el('saed-results')),/0\.52/);
 assert.match(text(h.el('saed-results')),/\[1, 0, -1, 0\]/);
 assert.match(text(h.el('saed-results')),/未匹配/);
 assert.match(text(h.el('saed-results')),/Missing optional dependency/);
 assert.match(text(h.el('saed-results')),/不确认化学物相/);
 assert.ok(h.reads.every(url=>url==='/api/saed-workflow'));
 assert.deepEqual(h.errors,[]);
});

test('analysis is explicit, uses saved centre by default and leaves indexing disabled until chosen',async()=>{
 const h=fixture(),before=structuredClone(h.state.object);
 await h.ui.refresh();h.el('saed-run').onclick();await settle();
 assert.equal(h.actions.length,0);assert.match(h.errors.pop(),/来源说明/);
 h.el('saed-source').value='Independent standard and observed diffraction image.';h.el('saed-run').onclick();await settle();
 assert.equal(h.actions.length,1);
 const call=h.actions[0];assert.equal(call.name,'saed-run');assert.deepEqual(call.params.center,{mode:'stored'});assert.equal(call.params.spots,'auto');assert.deepEqual(call.params.indexing,{enabled:false});
 assert.deepEqual(h.state.object,before);
 h.el('saed-center-mode').value='auto';h.el('saed-index-enabled').checked=true;h.el('saed-model-bcc').checked=false;h.el('saed-model-hcp').checked=true;h.el('saed-c-over-a').value='1.625';
 h.el('saed-run').onclick();await settle();
 assert.deepEqual(h.actions[1].params.center,{mode:'auto'});
 assert.deepEqual(h.actions[1].params.indexing.models,['FCC','HCP']);
 assert.equal(h.actions[1].params.indexing.c_over_a,1.625);
 assert.equal(h.actions[1].params.indexing.max_unmatched,0);
});

test('manual revision of auto peaks requires an explicit centre choice, never silently adopts the candidate',async()=>{
 const h=fixture();h.setData(saved());await h.ui.refresh();h.el('saed-source').value='Review of saved candidate coordinates';h.el('saed-center-mode').value='auto';
 h.el('saed-load-spots').onclick();
 assert.equal(h.el('saed-center-mode').value,'auto');
 assert.equal(h.el('saed-spots-mode').value,'manual');
 h.el('saed-run').onclick();await settle();
 assert.equal(h.actions.length,0);assert.match(h.errors.pop(),/人工峰位需要/);
 h.el('saed-use-result-center').onclick();
 assert.equal(h.el('saed-center-mode').value,'explicit');
 assert.equal(h.el('saed-center-x').value,'63.5');
 assert.equal(h.el('saed-center-y').value,'64.25');
 assert.deepEqual(h.state.object.xy_calibration.dc_index_xy,[64,64]);
 h.el('saed-run').onclick();await settle();
 assert.deepEqual(h.actions[0].params.center.xy,[63.5,64.25]);
 assert.equal(h.actions[0].params.previous_result_id,result);
 assert.deepEqual(h.actions[0].params.spots,[{id:'g1',xy:[74,64]},{id:'g2',xy:[64,74]}]);
});

test('historical source is clearly labelled and cannot silently seed a current-image revision',async()=>{
 const h=fixture();h.setData(saved({historical:true}));await h.ui.refresh();
 assert.match(text(h.el('saed-results')),/历史来源/);
 assert.equal(h.el('saed-load-spots').disabled,true);assert.equal(h.el('saed-use-result-center').disabled,true);
 h.el('saed-load-spots').onclick();h.el('saed-use-result-center').onclick();
 assert.equal(h.el('saed-spots').value,'');assert.equal(h.el('saed-center-mode').value,'stored');
 assert.equal(h.actions.length,0);
 h.el('saed-export').onclick();await settle();assert.deepEqual(h.actions[0],{name:'saed-export',params:{index:0}});
 h.el('saed-source-view').onclick();await settle();assert.deepEqual(h.actions[1],{name:'show',params:{object_id:image}});
});

test('manual point reuse accepts source pixels only and pending operation exposes original-query action',async()=>{
 const h=fixture();h.selection({kind:'point',coordinate_space:'frequency_cycles_per_pixel',coordinates:[.1,.2]});h.el('saed-pick-center').onclick();assert.match(h.errors.pop(),/FFT/);assert.equal(h.el('saed-center-mode').value,'stored');
 h.selection({kind:'point',coordinate_space:'source_array_indices',coordinates:[12.25,19.5]});h.el('saed-pick-center').onclick();assert.equal(h.el('saed-center-x').value,'12.25');
 const pending={...saved(),study:{version:1,runs:[],pending:{tool:'image_saed',request_id:'original-request'}}};h.setData(pending);await h.ui.refresh();
 assert.equal(h.el('saed-run').disabled,true);assert.equal(h.el('saed-export').disabled,true);assert.equal(h.el('saed-query').hidden,false);
 h.el('saed-query').onclick();await settle();assert.deepEqual(h.actions,[{name:'saed-query',params:{}}]);
});

test('uncalibrated, FFT and partial model states explain the missing evidence without claiming absolute measurements',()=>{
 assert.match(saedSourceSummary({array_domain:'reciprocal'}),/像素候选/);
 assert.match(saedSourceSummary({array_domain:'unknown'}),/尚未声明/);
 assert.match(saedSourceSummary({kind:'fft_view'}),/不能将 FFT/);
 assert.match(saedCurrentnessLabel('historical_source'),/标尺/);
 assert.match(saedReviewReason('INDEXING_REQUIRES_3_TO_12_SELECTED_SPOTS: all retained'),/完整点表仍保留/);
 assert.match(saedReviewReason('MODEL_UNAVAILABLE_HCP'),/HCP.*未完成/);
});

test('every SAED control required by the browser module exists in the shipped Panel HTML',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');
 const code=readFileSync(new URL('../ui/image-panel/saed-workflow.mjs',import.meta.url),'utf8');
 const ids=[...code.matchAll(/this\.el\(['"]([^'"]+)['"]\)/g)].map(match=>match[1]);
 for(const id of [...ids,'saed-model-fcc','saed-model-bcc','saed-model-p','saed-model-hcp'])assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/id="saed-dialog"[^>]*aria-label=/);
 assert.match(html,/id="saed-source"[^>]*maxlength="2000"/);
});

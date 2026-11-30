import type {BrowserDocument,BrowserElement} from './browser-ports.mjs';
type Row=Record<string,any>;
const finite=(text:string,label:string)=>{if(!text.trim()||!Number.isFinite(Number(text)))throw Error(label+'需要有限数值');return Number(text);};
const numberText=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?String(Number(value.toPrecision(6))):'未知';
const vectorText=(value:unknown)=>Array.isArray(value)?'['+value.map(numberText).join(', ')+']':'未知';

export function parseSaedSpots(text:string):{id:string;xy:number[]}[]{
 const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(lines.length<2||lines.length>128)throw Error('手动峰位需要 2–128 个点，每行填写 x y，或 名称 x y');
 const points=lines.map((line,index)=>{const parts=line.split(/[\s,，]+/);if(parts.length!==2&&parts.length!==3)throw Error('第 '+(index+1)+' 行应为 x y，或 名称 x y');const xy=parts.slice(-2).map((value)=>finite(value,'峰位坐标'));return {id:parts.length===3?parts[0]:'P'+(index+1),xy};});
 if(points.some(p=>!p.id||p.id.length>64)||new Set(points.map(p=>p.id)).size!==points.length)throw Error('峰位名称需要唯一且不超过 64 字符');if(new Set(points.map(p=>JSON.stringify(p.xy))).size!==points.length)throw Error('峰位坐标需要互不重复');return points;
}
export function saedSourceSummary(object:Row):string {
 const cal=object.xy_calibration,scale=cal?.xy_scale,center=cal?.dc_index_xy;
 if(object.kind==='fft'||object.kind==='fft_view'||object.scientific_semantics?.status==='tracked_fourier'||object.scientific_context?.status==='tracked_fourier')return '当前视图来自 FFT。此流程需要实测衍射图，不能将 FFT 频率坐标解释为探测器像素；请先打开对应的实测衍射源。';
 if(object.array_domain!=='reciprocal')return '当前图像尚未声明为实测衍射倒空间。请回到“手动标尺与中心”，在衍射标定中画一条独立已知倒易标尺线并明确图像来源，再进行分析。';
 if(cal?.status!=='active'||cal.coordinate_domain!=='reciprocal_space')return '当前衍射图缺少有效倒空间标尺。可以显式选择自动中心并保存像素候选；需要 d 间距时，先回到“手动标尺与中心”，画线并填写有来源的已知倒易长度。';
 return `当前倒空间标尺：${numberText(scale?.x)} × ${numberText(scale?.y)} ${scale?.unit??''}/px；保存中心 ${vectorText(center)}。分析沿用此标尺，候选结构不会反标实验尺度。`;
}
export function saedCurrentnessLabel(value:string):string{return value==='current_saved_image'?'当前保存图的分析结果':value==='historical_source'?'历史来源的分析结果；当前图像、标尺或显示版本已变化':'尚无分析结果';}
export function saedReviewReason(value:unknown):string {
 if(typeof value!=='string')return JSON.stringify(value);
 const explanations:Record<string,string>={MISSING_STORED_CENTER:'尚无保存中心。请明确选择自动中心候选，或填写已核对的中心坐标。',MISSING_ACTIVE_RECIPROCAL_SCALE:'缺少有效倒空间标尺。已保存像素候选；暂不报告绝对 d 间距或绝对索引。',NO_SELECTED_SPOTS:'未得到可用峰位。请调整检测条件或输入人工核对的点表。',INDEXING_REQUIRES_CENTER_SPOTS_AND_INDEPENDENT_SCALE:'索引需要中心、峰位与独立倒空间标尺；先补齐缺少的条件。',INDEXING_REQUIRES_3_TO_12_SELECTED_SPOTS:'有限模型索引需要 3–12 个明确选定的反射。完整点表仍保留，请人工选择后再次分析。',NO_COMPATIBLE_CANDIDATE_IN_COMPLETED_BOUNDED_SEARCH:'已完成的有限搜索中没有相容候选。请复核中心、峰位、标尺、模型和容差；未搜索的模型不能据此排除。'};
 return explanations[value.split(':')[0]]??(value.startsWith('MODEL_UNAVAILABLE_')?'模型 '+value.slice('MODEL_UNAVAILABLE_'.length)+' 的可选依赖尚不可用，未完成比较。':value);
}

// This view edits explicit requests and reads saved provider results. No
// indexing, centre fitting or unit conversion is performed by the browser.
export class SaedWorkflowUI {
 private loading=false;private selected:number|undefined;private data:Row|null=null;
 constructor(private document:BrowserDocument,private state:()=>Row,private read:(url:string)=>Promise<any>,private action:(name:string,params:Row)=>Promise<unknown>,private selection:()=>Row|null,private error:(text:string)=>void){
  this.el('open-saed-workflow').onclick=()=>{this.el('saed-dialog').showModal();void this.refresh();};
  this.el('close-saed-workflow').onclick=()=>this.el('saed-dialog').close();
  this.el('saed-refresh').onclick=()=>void this.refresh();
  this.el('saed-history').onchange=()=>{this.selected=Number(this.el('saed-history').value);void this.refresh();};
  this.el('saed-center-mode').onchange=()=>this.renderInputMode();this.el('saed-spots-mode').onchange=()=>this.renderInputMode();this.el('saed-index-enabled').onchange=()=>this.renderInputMode();
  this.el('saed-run').onclick=()=>void this.perform(async()=>{const input=this.input();await this.action('saed-run',input);this.selected=undefined;});
  this.el('saed-query').onclick=()=>void this.perform(()=>this.action('saed-query',{}));
  this.el('saed-export').onclick=()=>void this.perform(()=>this.action('saed-export',{index:this.data?.selected_index}));
  this.el('saed-load-spots').onclick=()=>this.tryLocal(()=>{const points=this.data?.result?.report?.spots;if(this.data?.currentness!=='current_saved_image'||this.data.unavailable)throw Error('先查看该结果的原来源，再载入峰位修订');if(!Array.isArray(points)||points.length<2)throw Error('先运行或选择一份包含峰位的分析');this.el('saed-spots').value=points.map((p:Row)=>p.id+' '+p.xy.join(' ')).join('\n');this.el('saed-spots-mode').value='manual';this.renderInputMode();});
  this.el('saed-use-result-center').onclick=()=>this.tryLocal(()=>{const xy=this.data?.result?.report?.center?.xy;if(this.data?.currentness!=='current_saved_image'||this.data.unavailable||!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite))throw Error('先查看同一保存来源的有效中心结果');this.el('saed-center-mode').value='explicit';this.el('saed-center-x').value=String(xy[0]);this.el('saed-center-y').value=String(xy[1]);this.renderInputMode();});
  this.el('saed-pick-center').onclick=()=>this.tryLocal(()=>{const xy=this.selectedPoint();this.el('saed-center-mode').value='explicit';this.el('saed-center-x').value=String(xy[0]);this.el('saed-center-y').value=String(xy[1]);this.renderInputMode();});
  this.el('saed-append-point').onclick=()=>this.tryLocal(()=>{const xy=this.selectedPoint(),value=this.el('saed-spots').value.trim(),count=value?value.split(/\r?\n/).length:0;if(count>=128)throw Error('最多保留 128 个点');this.el('saed-spots').value=(value?value+'\n':'')+xy.join(' ');this.el('saed-spots-mode').value='manual';this.renderInputMode();});
  this.el('saed-import-points').onclick=()=>this.tryLocal(()=>{const marks=this.state().object.annotations??[],points=marks.filter((m:Row)=>m.kind==='point'&&m.status!=='retracted'&&m.anchor?.coordinate_space==='source_array_indices');if(points.length<2||points.length>128)throw Error('当前图像需要 2–128 个有效源像素点标注；可在图上增删或移动后再读取');this.el('saed-spots').value=points.map((p:Row,index:number)=>'P'+(index+1)+' '+p.anchor.coordinates.join(' ')).join('\n');this.el('saed-spots-mode').value='manual';this.renderInputMode();});
  this.el('saed-source-view').onclick=()=>void this.perform(async()=>{if(this.data?.run)await this.action('show',{object_id:this.data.run.image_object_id});});
 }
 private el(id:string):BrowserElement{return this.document.getElementById(id)!;}
 private node(tag:string,text?:string){const n=this.document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
 private tryLocal(fn:()=>void){try{fn();}catch(error){this.error((error as Error).message);}}
 private selectedPoint():number[]{const selected=this.selection();if(selected?.kind!=='point'||selected.coordinate_space!=='source_array_indices'||!Array.isArray(selected.coordinates)||selected.coordinates.length!==2)throw Error('先在实测衍射图上选一个点；FFT 频率坐标不能当作探测器像素');return [...selected.coordinates];}
 private renderInputMode(){this.el('saed-explicit-center').hidden=this.el('saed-center-mode').value!=='explicit';this.el('saed-auto-center-note').hidden=this.el('saed-center-mode').value!=='auto';this.el('saed-manual-spots').hidden=this.el('saed-spots-mode').value!=='manual';this.el('saed-index-options').hidden=!this.el('saed-index-enabled').checked;}
 private input():Row {
  const source_text=this.el('saed-source').value.trim();if(!source_text)throw Error('请填写当前衍射图与标定的来源说明');
  const mode=this.el('saed-center-mode').value,center:Row={mode};if(mode==='explicit'){center.xy=[finite(this.el('saed-center-x').value,'中心 X'),finite(this.el('saed-center-y').value,'中心 Y')];center.source_text=source_text;}
  const spots=this.el('saed-spots-mode').value==='manual'?parseSaedSpots(this.el('saed-spots').value):'auto';
  if(mode==='auto'&&spots!=='auto')throw Error('人工峰位需要已保存中心或明确坐标。可点击“引用结果中心供本次修订”并复核；自动候选不会自行成为确认中心。');
  const indexing:Row={enabled:this.el('saed-index-enabled').checked};if(indexing.enabled){indexing.models=['FCC','BCC','P','HCP'].filter(model=>this.el('saed-model-'+model.toLowerCase()).checked);if(!indexing.models.length)throw Error('至少明确选择一种待比较晶格模型');indexing.max_index=finite(this.el('saed-max-index').value,'最大指数');indexing.relative_tolerance=finite(this.el('saed-relative-tolerance').value,'相对容差');indexing.angle_tolerance_deg=finite(this.el('saed-angle-tolerance').value,'角度容差');indexing.max_candidates=20;indexing.max_unmatched=0;if(indexing.models.includes('HCP')&&this.el('saed-c-over-a').value.trim())indexing.c_over_a=finite(this.el('saed-c-over-a').value,'c/a');}
  const request:Row={source_text,center,spots,indexing,detection:{max_spots:finite(this.el('saed-max-spots').value,'最多斑点数'),min_distance:finite(this.el('saed-min-distance').value,'最小峰距'),threshold_rel:finite(this.el('saed-threshold').value,'相对检测阈值'),exclude_radius:finite(this.el('saed-exclude-radius').value,'中心排除半径')}};
  if(this.data?.result?.object_id&&this.data.currentness==='current_saved_image')request.previous_result_id=this.data.result.object_id;
  return request;
 }
 private async perform(fn:()=>Promise<unknown>){if(this.loading)return;this.loading=true;this.el('saed-run').disabled=true;this.el('saed-export').disabled=true;try{await fn();}catch(error){this.error((error as Error).message);}finally{this.loading=false;await this.refresh();}}
 async refresh(){try{this.data=await this.read('/api/saed-workflow'+(this.selected===undefined?'':'?run='+this.selected));this.render(this.data!);}catch(error){this.error((error as Error).message);}}
 private table(headers:string[],rows:string[][]){const table=this.node('table'),head=this.node('tr');for(const label of headers)head.append(this.node('th',label));table.append(head);for(const values of rows){const tr=this.node('tr');for(const value of values)tr.append(this.node('td',value));table.append(tr);}return table;}
 private render(data:Row){
  this.el('saed-input-summary').textContent=saedSourceSummary(this.state().object);this.renderInputMode();
  const pending=data.study?.pending,available=(this.state().tools??[]).some((tool:Row)=>tool.name==='image_saed');this.el('saed-run').disabled=this.loading||Boolean(pending)||!available;
  this.el('saed-query').hidden=!pending;this.el('saed-query').disabled=this.loading;this.el('saed-pending').textContent=!available?'当前科学服务未提供衍射分析，请核对运行版本。':pending?'原操作结果尚未确认；请查询原请求，已提交分析不会自动重跑。':data.study?.last_failure?'上次操作已明确失败：'+String(data.study.last_failure.error?.message??data.study.last_failure.error?.code??'请检查输入')+'。修正后可明确重新运行。':'';
  const history=this.el('saed-history');history.replaceChildren();for(const entry of data.history??[]){const option=this.node('option',(entry.index+1)+' · '+entry.created_utc);option.value=String(entry.index);history.append(option);}history.value=String(data.selected_index);history.disabled=!data.history?.length;
  this.el('saed-export').disabled=this.loading||Boolean(pending)||!data.result||Boolean(data.unavailable);this.el('saed-source-view').disabled=!data.run||this.loading;this.el('saed-load-spots').disabled=!data.result?.report?.spots?.length||this.loading||data.currentness!=='current_saved_image'||Boolean(data.unavailable);this.el('saed-use-result-center').disabled=!data.result?.report?.center?.xy||this.loading||data.currentness!=='current_saved_image'||Boolean(data.unavailable);
  this.el('saed-export-status').textContent=data.study?.last_export?'证据已导出：'+data.study.last_export.output_dir:'';
  const results=this.el('saed-results');results.replaceChildren();results.append(this.node('h3',saedCurrentnessLabel(data.currentness)));
  if(data.unavailable){results.append(this.node('p','保存结果无法核实：'+data.unavailable));return;}if(!data.result){results.append(this.node('p','先检查独立倒空间标尺，再运行自动检测，或输入人工修订后的峰位。'));return;}
  const value=data.result,report=value.report??{},center=report.center??{},measured=report.measurement,review=value.review_reasons??[];
  results.append(this.node('p',value.analysis_status==='COMPLETE'?'当前参数下的分析已完成。':'分析已保存，仍有需要复核的条件。'));
  results.append(this.node('p','本次中心 '+vectorText(center.xy)+' 源像素 · '+({stored:'沿用已保存中心',auto:'自动中心候选',explicit:'显式给定中心'} as Row)[center.mode]+'。此结果未修改原图的中心或标尺。'));
  if(review.length){const list=this.node('ul');for(const reason of review)list.append(this.node('li',saedReviewReason(reason)));results.append(list);}
  if(typeof data.overlay_png_base64==='string'&&data.overlay_png_base64){const image=this.node('img');image.className='saed-overlay';image.src='data:image/png;base64,'+data.overlay_png_base64;image.alt='保存的衍射分析叠加图；标签对应本次峰位与候选中心';results.append(image);}
  const measuredRows=measured?.spots??[];if(measuredRows.length){results.append(this.node('h4','反射测量'),this.table(['斑点','像素坐标','g / nm⁻¹','d / nm'],measuredRows.map((p:Row)=>[String(p.id),vectorText(p.xy),vectorText(p.g_xy_cycles_per_nm),numberText(p.d_nm)])));}
  else if(report.spots?.length)results.append(this.node('h4','像素候选'),this.table(['斑点','源像素坐标'],report.spots.map((p:Row)=>[String(p.id),vectorText(p.xy)])));
  if(measured?.angles?.length)results.append(this.node('h4','反射夹角'),this.table(['两反射','夹角 / °'],measured.angles.map((a:Row)=>[String(a.from)+' → '+String(a.to),numberText(a.angle_deg)])));
  const models=report.indexing?.model_results??[];
  if(models.length){
   results.append(this.node('h4','有限晶格模型的候选索引'));
   for(const model of models){
    const card=this.node('section');card.className='saed-model-result';card.append(this.node('h4',String(model.requested_model)+' · '+(model.status==='completed'?'已比较':'未完成')));
    if(model.status!=='completed')card.append(this.node('p',String(model.reason??model.error?.message??'此模型的计算条件不满足，详见原始记录')));
    const candidates=model.candidates??[];
    if(candidates.length)card.append(this.table(['带轴候选','a / nm','c / nm','匹配数','相对矢量残差'],candidates.map((candidate:Row)=>[vectorText(candidate.zone_axis_uvtw??candidate.zone_axis_uvw),numberText(candidate.lattice_parameter_a_nm??candidate.lattice_parameter_nm),candidate.lattice_parameter_c_nm===undefined?'—':numberText(candidate.lattice_parameter_c_nm),String(candidate.matched_count??'未知'),numberText(candidate.rms_relative_vector_residual)])));
    else if(model.status==='completed')card.append(this.node('p','声明的搜索范围与容差内没有相容候选。'));
    candidates.forEach((candidate:Row,index:number)=>{const assignments=this.node('details');assignments.append(this.node('summary','候选 '+(index+1)+' 的反射分配'),this.table(['实测反射','hkl / hkil','匹配'],(candidate.observations??[]).map((o:Row)=>[String(report.spots?.[o.observation_index]?.id??'反射 '+(Number(o.observation_index)+1)),o.matched?vectorText(o.hkil??o.hkl):'未分配',o.matched?'相容':'未匹配'])));card.append(assignments);});
    const detail=this.node('details');detail.append(this.node('summary','模型参数、搜索范围与歧义'),this.node('pre',JSON.stringify(model,null,2)));card.append(detail);results.append(card);
   }
   results.append(this.node('p','这些是有限晶格模型下的候选索引；多个相容候选保留。几何匹配不确认化学物相，也不替代动力学散射或独立验证。'));
  }
  const detail=this.node('details');detail.append(this.node('summary','本次参数、来源和完整记录'),this.node('pre',JSON.stringify({parameters:data.run?.parameters,result:value},null,2)));results.append(detail);
 }
}

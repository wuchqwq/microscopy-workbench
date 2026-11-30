// Read-only connection inventory and task recipes over the actual ToolRegistry.
// No scientific request, specimen read, installation or alternative engine here.
import {spawn} from 'node:child_process';
import {statSync,mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tool} from './runtime/schema.mjs';
import type {RegistryModule,ToolDefinition,ToolContract} from './runtime/contracts.mjs';
import type {Environment} from '../tools/plugin_server.mjs';

type PythonScope='image'|'structure'|'ptyrad_cli';
type DependencyGroup='image'|'dm_import'|'saed'|'saed_hcp'|'gpa'|'stem_s2'|'structure'|'structure_view'|'structure_simulation'|'scan_hdf5'|'scan_dm'|'ptyrad_cli';
interface DependencyCheck {module:string;distribution:string|null;required_symbols:string[];requirements_file:string|null;version:string|null;constraint:string|null;status:'available'|'unavailable'|'version_mismatch';reason?:string;}
interface GroupResult {ok:boolean;checks:DependencyCheck[];}
export interface DependencyReport {schema_version:1;python_executable?:string;python_version?:string;groups:Partial<Record<DependencyGroup,GroupResult>>;scope?:string;scientific_execution?:false;error?:string;}
export interface DependencyProbeOptions {python:string;scope:PythonScope;groups:DependencyGroup[];probeScript:string;signal?:AbortSignal;}
type DependencyProbe=(options:DependencyProbeOptions)=>Promise<DependencyReport>;
interface CapabilityDefinition {label:string;tools:readonly string[];scope?:PythonScope;group?:DependencyGroup;summary:string;setup:readonly string[];limitations:readonly string[];external?:'cli'|'not_connected';assets?:readonly string[];}
const ptyradDirectory='skills/scientific-agent/ptyrad-reconstruction';
const CATALOG={
 image:{label:'图像读入与定量测量',tools:['image_open','image_frame','image_statistics','image_profile','image_measure','image_export'],scope:'image',group:'image',
  summary:'Read scientific scalar images, measure explicit source geometry/intensities and export immutable results.',setup:['Set MICROSCOPY_PYTHON to the independent image Python; prepare requirements-images.txt in that environment.'],limitations:['A source file, explicit plane/ROI and sourced calibration are admitted separately by the existing tools.']},
 dm_import:{label:'DM3/DM4 科学平面',tools:['image_open','image_frame'],scope:'image',group:'dm_import',
  summary:'External RosettaSciIO catalog and bounded explicit-plane import, independent of DigitalMicrograph.',setup:['Prepare requirements-dm4.txt in the image Python.'],limitations:['Select dataset/axes/indices explicitly when ambiguous; package imports do not verify a particular DM file.','This path differs from the ncempy 4D scan-ROI reader.']},
 fft:{label:'ROI FFT 与峰测量',tools:['image_fft','image_peaks','image_measure','image_remeasure'],scope:'image',group:'image',
  summary:'Existing source-bound ROI FFT, peak candidates and reciprocal geometry.',setup:['Prepare requirements-images.txt in the image Python.'],limitations:['A real-space FFT is not a measured diffraction pattern.','Retain exact source/ROI/window/mean-subtraction/calibration and original request IDs.']},
 reciprocal_measurement:{label:'倒空间尺度、中心与点测量',tools:['image_calibrate','image_center','image_measure','image_remeasure'],scope:'image',group:'image',
  summary:'Apply independently sourced signed inverse-length XY scales and a sourced centre to a reciprocal scalar image.',setup:['Prepare requirements-images.txt in the image Python; supply the scale unit, coordinate domain and source text.'],limitations:['Does not infer a camera constant from an unknown specimen.','Changed centre/scale requires new measurement records; old measurements remain historical.']},
 saed:{label:'SAED 斑点观测与有限候选索引',tools:['image_saed','image_info','image_result','image_export'],scope:'image',group:'saed',
  summary:'Detect or revise spots on a declared reciprocal scalar image and compare explicitly supplied finite lattice candidates.',setup:['Prepare requirements-images.txt in the image Python; open a declared reciprocal source and supply source_text.'],limitations:['Missing independent scale/centre remains NEEDS_REVIEW; detected spots do not establish d-spacing or a phase.','This is bounded spot indexing, not reference-ring/camera-constant calibration, powder indexing or a full orientation search.']},
 saed_hcp:{label:'SAED 六方候选晶格度量',tools:['image_saed'],scope:'image',group:'saed_hcp',
  summary:'Optional ASE metric used by the same image-worker SAED path for explicit hexagonal candidates.',setup:['ASE must be available in MICROSCOPY_PYTHON itself (requirements-crystallography.txt), not only in a separate structure Python.'],limitations:['Missing ASE leaves HCP unavailable/NEEDS_REVIEW while preserving the other SAED evidence.']},
 gpa:{label:'GPA 位移与条件应变场',tools:['image_gpa','image_gpa_view','image_gpa_read'],scope:'image',group:'gpa',
  summary:'Classical two-reflection GPA on a qualified existing unwindowed FFT.',setup:['Prepare requirements-gpa.txt in the image Python.'],limitations:['Requires explicit well-conditioned reflections, masks and reference ROI.','A numerical field is not validated material strain, ptychographic wave phase or depth resolution.']},
 topology:{label:'GPA 投影拓扑读数',tools:['image_gpa','image_gpa_read','image_topology'],scope:'image',group:'gpa',
  summary:'Read projected winding from saved fixed-g GPA and supplied contours.',setup:['Prepare requirements-gpa.txt in the image Python and retain a fixed_g GPA result.'],limitations:['No unique 3D Burgers vector or dislocation conclusion follows from a projected winding alone.']},
 domains:{label:'局部倒易特征与区域比较',tools:['image_spatial_field','image_domain_map','image_feature_field'],scope:'image',group:'image',
  summary:'Bounded sampled reciprocal-geometry features and candidate spatial regions.',setup:['Prepare requirements-images.txt in the image Python.'],limitations:['Candidate domains are not chemical phases or automated specimen interpretation.']},
 stem_candidates:{label:'HAADF 原子柱候选与人工修订',tools:['image_column_candidates','image_annotate','image_statistics','image_profile'],scope:'image',group:'image',
  summary:'Local bright maxima, editable source anchors and original-array ROI/profile evidence.',setup:['Prepare requirements-images.txt in the image Python; supply acquisition modality and an explicit source ROI.'],limitations:['No element, occupancy or defect identification; unresolved pairs are not split and geometry is not subpixel-fitted.']},
 stem_s2:{label:'STEM 条件 S2 固定几何拟合',tools:['image_column_fit','image_statistics','image_info','image_result'],scope:'image',group:'stem_s2',
  summary:'Explicit optional fixed-geometry column fitting alongside the raw target/reference evidence.',setup:['Supply supported HAADF/ADF acquisition context, independently justified count interpretation, fixed geometry/common width and same-image references.'],limitations:['Integer dtype is not evidence of independent Poisson counts.','Unknown model/geometry/noise prerequisites remain UNKNOWN; no occupancy or defect conclusion.']},
 structure:{label:'ASE 晶体结构与几何',tools:['structure_open','structure_measure','structure_orient','structure_result'],scope:'structure',group:'structure',
  summary:'Optional CIF/XYZ snapshots, generic cell metrics and reusable sourced orientation.',setup:['Set absolute MICROSCOPY_STRUCTURE_WORKSPACE to enable the existing structure tools.','Set MICROSCOPY_STRUCTURE_PYTHON (falls back to MICROSCOPY_PYTHON); prepare requirements-structure-tools.txt in that independent environment.'],limitations:['An installed ASE package alone does not register the structure provider.','Only the exact supplied cell and three-index UVW/HKL are used; no phase inference.']},
 structure_view:{label:'ASE 结构投影',tools:['structure_open','structure_view'],scope:'structure',group:'structure_view',
  summary:'Projection of the saved structure through ASE/matplotlib.',setup:['Enable the structure workspace and prepare requirements-structure-tools.txt in its Python.'],limitations:['A projected structure PNG is not an experimental image-formation calculation.']},
 structure_simulation:{label:'diffsims 衍射与 CIF 对照',tools:['structure_open','structure_orient','structure_simulate','structure_register','structure_compare'],scope:'structure',group:'structure_simulation',
  summary:'Pinned diffsims kinematic reflection simulation and source-bound measured-vector comparison.',setup:['Enable the structure workspace and prepare requirements-structure-tools.txt in its Python, including diffsims 0.7.0.'],limitations:['No dynamical/multislice reconstruction or experimental intensity fitting.','Explicit experimental scale, screen parity, candidate orientation and unmatched reflections remain required evidence.']},
 scan_npy:{label:'4D-STEM NPY 扫描 ROI',tools:['image_import_diffraction_roi','image_info','image_export'],scope:'image',group:'image',
  summary:'Read a bounded explicitly selected scan ROI and save its measured detector-intensity mean.',setup:['Provide NPY path, exact storage layout, scan shape where needed and half-open scan ROI.'],limitations:['This is a bounded detector mean, not reconstruction or a full 4D interactive browser.','Detector coordinates/calibration remain distinct from scan coordinates.']},
 scan_hdf5:{label:'4D-STEM HDF5 扫描 ROI',tools:['image_import_diffraction_roi'],scope:'image',group:'scan_hdf5',
  summary:'The same scan-ROI measurement using a selected HDF5 dataset.',setup:['Provide h5py in the image Python plus an exact HDF5 dataset_key.'],limitations:['Dataset shape/layout and ROI budgets are checked on the actual call; importability does not qualify a file.']},
 scan_dm:{label:'4D-STEM DM 扫描 ROI',tools:['image_import_diffraction_roi'],scope:'image',group:'scan_dm',
  summary:'The same bounded scan-ROI route using ncempy for DM files.',setup:['Provide ncempy in the image Python and an explicit DM dataset_index/layout.'],limitations:['This optional reader is separate from RosettaSciIO image_open/image_frame.','Native GMS and particular large experimental DM files are not qualified by this check.']},
 ptyrad_cli:{label:'PtyRAD 数据诊断 CLI',tools:[],scope:'ptyrad_cli',group:'ptyrad_cli',external:'cli',assets:[ptyradDirectory+'/scripts/ptyrad_check.py',ptyradDirectory+'/scripts/diffraction_check.py',ptyradDirectory+'/scripts/phase_tilt.py',ptyradDirectory+'/scripts/calibration_math.py'],
  summary:'Existing standalone CPU disk/rotation/phase-stack diagnostics; not an MCP reconstruction runner.',setup:['Set MICROSCOPY_PTYRAD_PYTHON to the explicit standalone diagnostic Python to inspect its dependencies.','Use the bundled ptyrad-reconstruction Skill and inspect script --help before selecting explicit data arguments.'],limitations:['HDF5/DM diagnostics also need h5py/ncempy in that same external Python; these optional file types are not covered by the base CLI check.','No torch/CUDA/GPU availability or reconstruction is tested.']},
 ptyrad_engine:{label:'PtyRAD GPU 重构引擎',tools:[],external:'not_connected',summary:'No registered GPU reconstruction runner connects this provider to an external PtyRAD environment.',setup:['Use an explicitly configured external PtyRAD project for reconstruction; this provider currently exposes no engine dispatch.'],limitations:['No automatic installation, GPU claim or rerouting to a different numerical engine.']},
 phasefield_pde:{label:'材料相场 PDE 求解器',tools:[],external:'not_connected',summary:'No material phase-field PDE solver is registered in this provider.',setup:['A future PDE connection needs an explicit solver adapter, inputs, output/provenance contract and independent validation.'],limitations:['GPA phase fields and feature fields are not Cahn–Hilliard/Allen–Cahn material simulations.']},
} as const satisfies Record<string,CapabilityDefinition>;
export type ScienceCapability=keyof typeof CATALOG;
export const SCIENCE_CAPABILITY_IDS=Object.freeze(Object.keys(CATALOG) as ScienceCapability[]);

interface WorkflowStep {tool:string;purpose:string;optional?:boolean;when?:string;}
interface WorkflowDefinition {label:string;capabilities:ScienceCapability[];optional_capabilities?:ScienceCapability[];required_inputs:string[];steps:WorkflowStep[];expected_outputs:string[];limits:string[];}
const WORKFLOWS:Record<string,WorkflowDefinition>={
 real_space_measurement:{label:'图像 → 标定 → 长度/强度 → 导出',capabilities:['image'],required_inputs:['Exact source path and selected scientific plane','Source ROI/points; signed XY spatial scale with unit/source if physical length is requested'],steps:[{tool:'image_open',purpose:'Open the explicit source and inspect its catalog.'},{tool:'image_frame',purpose:'Select the explicit scientific plane.'},{tool:'image_calibrate',purpose:'Apply independent spatial calibration when needed.',optional:true},{tool:'image_statistics',purpose:'Save raw ROI/reference statistics.',optional:true},{tool:'image_profile',purpose:'Save a source-array profile.',optional:true},{tool:'image_measure',purpose:'Measure the supplied source points.'},{tool:'image_export',purpose:'Export the named immutable evidence.'}],expected_outputs:['Source/calibration-bound measurement or raw ROI/profile records','NPY/CSV where supported, manifest and provenance'],limits:['Unknown units remain pixel units; no display-pixel intensity measurement.']},
 roi_fft:{label:'选区 → FFT → 峰 → 周期/夹角',capabilities:['image','fft'],required_inputs:['Exact source and immutable ROI','Window/mean-subtraction choices; source XY calibration if physical reciprocal units are requested'],steps:[{tool:'image_fft',purpose:'Compute once for the exact source/ROI/preprocessing; reuse only an exact matching existing result.'},{tool:'image_peaks',purpose:'Record candidate reciprocal peaks.'},{tool:'image_measure',purpose:'Measure DC-to-peak distances or peak angles with explicit point selection.'},{tool:'image_remeasure',purpose:'Create revised measurements after confirmed point/calibration corrections.',optional:true},{tool:'image_export',purpose:'Export the saved evidence.'}],expected_outputs:['FFT and peak objects','Period/angle measurements with explicit source/ROI/calibration'],limits:['Peak appearance alone does not identify material phase; do not FFT a measured SAED image to obtain its reflection geometry.']},
 saed_measurement:{label:'SAED → 斑点 → 人工修订 → 有限索引',capabilities:['image','reciprocal_measurement','saed'],optional_capabilities:['saed_hcp','dm_import'],required_inputs:['Exact declared reciprocal scalar source','Independent signed inverse-length XY scale and sourced centre, or explicit unknown/auto-centre choice','Source text and finite caller-supplied lattice candidates; manual spot revisions when needed'],steps:[{tool:'image_open',purpose:'Open TIFF or optional DM source.'},{tool:'image_frame',purpose:'Select the scientific detector plane.'},{tool:'image_calibrate',purpose:'Apply sourced reciprocal-space calibration; keep unknown scale unknown.'},{tool:'image_center',purpose:'Save a sourced centre when supplied; a mathematical FFT DC cannot be silently changed.',optional:true},{tool:'image_saed',purpose:'Detect spots or use explicit revised spots, record geometry and bounded candidate indexing; review NEEDS_REVIEW/ambiguity.'},{tool:'image_info',purpose:'Read the saved report and point/candidate evidence without recomputing.'},{tool:'image_saed',purpose:'Run a deliberate new revision only after explicit point/centre/candidate corrections; preserve the previous result.',optional:true},{tool:'image_export',purpose:'Export the exact reviewed result and provenance.'}],expected_outputs:['Saved detected/revised spot table','Conditional d/angle and finite candidate indexing evidence','Reviewable exported report; unsupported cases retained'],limits:['No automatic reference-ring/camera-constant calibration, powder indexing, arbitrary phase identification or dynamical simulation.']},
 gpa_topology:{label:'FFT → GPA → 条件场/拓扑 → 导出',capabilities:['image','fft','gpa'],optional_capabilities:['topology'],required_inputs:['Existing unwindowed FFT of a real spatial image','Two noncollinear reflections, masks and reference ROI; explicit physical XY metric if requested'],steps:[{tool:'image_gpa',purpose:'Run the declared GPA recipe and retain validity/assumptions.'},{tool:'image_gpa_view',purpose:'Render the requested saved component.'},{tool:'image_gpa_read',purpose:'Read saved field values and quality evidence.'},{tool:'image_topology',purpose:'Read fixed-g projected winding on an explicit eligible contour.',optional:true,when:'A saved fixed_g GPA result and explicit contour are available.'},{tool:'image_export',purpose:'Export the saved field and conditional interpretation.'}],expected_outputs:['Conditional displacement/strain/rotation fields with masks','Optional projected winding record'],limits:['Material strain, defect identity and 3D Burgers vector remain separate scientific claims.']},
 stem_column_observation:{label:'HAADF → 柱候选 → 修订 → 参考对照',capabilities:['image','stem_candidates'],optional_capabilities:['stem_s2'],required_inputs:['Original HAADF scalar source and explicit ROI','Fixed target/reference sites with source text; count interpretation/geometry only for explicit S2'],steps:[{tool:'image_column_candidates',purpose:'Suggest local bright maxima without assigning elements.'},{tool:'image_annotate',purpose:'Preserve manual add/move/retract corrections with stable anchors.'},{tool:'image_statistics',purpose:'Save fixed raw target/reference ROI values.'},{tool:'image_profile',purpose:'Inspect a chosen raw profile.',optional:true},{tool:'image_column_fit',purpose:'Opt into fixed-geometry S2 only when the declared data/model gates are met.',optional:true,when:'Supported acquisition, count model, fixed centres/width and all references are explicitly supplied.'},{tool:'image_export',purpose:'Export raw evidence and any conditional fit with failed/unknown cases.'}],expected_outputs:['Editable candidate anchors','Saved target/reference raw evidence','Optional explicitly conditional S2 fit'],limits:['No elemental/occupancy/defect identification; the raw baseline remains available when S2 abstains.']},
 cif_comparison:{label:'CIF → 取向 → 衍射 → 实测倒易矢量对照',capabilities:['image','reciprocal_measurement','structure','structure_simulation'],required_inputs:['Explicit CIF/XYZ structure and finite orientation candidate','Voltage/cutoffs plus saved independently calibrated reciprocal image measurements','Screen parity/registration basis and explicit correspondence choices'],steps:[{tool:'structure_open',purpose:'Read the exact structure snapshot.'},{tool:'structure_orient',purpose:'Create a reusable orientation from a supplied three-index zone axis.'},{tool:'structure_simulate',purpose:'Run the existing pinned kinematic reflection simulation.'},{tool:'structure_register',purpose:'Propose proper in-plane rotation from confirmed correspondences, preserving scale and centre.',optional:true},{tool:'structure_compare',purpose:'Compare original measured vectors; preserve unmatched and ambiguous reflections.'},{tool:'structure_info',purpose:'Read exact saved comparison evidence.'}],expected_outputs:['Immutable structure and orientation','Unrastered reflections and geometric match/residual/unmatched evidence'],limits:['No unconstrained phase/orientation search and no FFT/SAED intensity equivalence.']},
 scan_diffraction:{label:'4D 扫描 ROI → 实测衍射均值 → 测量',capabilities:['scan_npy','reciprocal_measurement'],optional_capabilities:['scan_hdf5','scan_dm','saed'],required_inputs:['Explicit scan source, storage axes/layout and half-open scan ROI','HDF5 dataset_key or DM dataset_index where required','Independent detector scale/centre if physical measurements are requested'],steps:[{tool:'image_import_diffraction_roi',purpose:'Save the bounded detector mean; keep scan and detector coordinates separate.'},{tool:'image_info',purpose:'Inspect source identity and any candidate disk fit.'},{tool:'image_calibrate',purpose:'Apply independent reciprocal detector calibration.'},{tool:'image_center',purpose:'Record a sourced detector centre when available.'},{tool:'image_measure',purpose:'Measure explicit detector reflections.'},{tool:'image_saed',purpose:'Optionally perform bounded spot analysis on the saved reciprocal mean.',optional:true},{tool:'image_export',purpose:'Export the mean pattern and evidence.'}],expected_outputs:['Source-hashed measured detector mean','Optional calibrated geometry/SAED evidence'],limits:['Optional reader readiness must match the actual file type; no full-cube reconstruction.']},
 ptyrad_diagnostics:{label:'PtyRAD 外部数据诊断',capabilities:['ptyrad_cli'],required_inputs:['Explicit independent diagnostic Python','Selected dataset/layout or phase stack; command-specific inputs from the bundled Skill'],steps:[],expected_outputs:['Standalone diagnostic JSON and optional explicitly requested arrays'],limits:['Use '+ptyradDirectory+'/scripts/ptyrad_check.py; this recipe never dispatches a CLI process.','The provider has no PtyRAD GPU reconstruction runner.']},
};
export const SCIENCE_WORKFLOW_IDS=Object.freeze(Object.keys(WORKFLOWS));
const root=fileURLToPath(new URL('../',import.meta.url));
const defaultProbeScript=fileURLToPath(new URL('../tools/probe_science_dependencies.py',import.meta.url));
const meaning='Registration, import/version checks, scientific execution and physical validation are separate. No specimen is inspected or calculation submitted by this report.';

function pythonConfiguration(scope:PythonScope,env:Environment){
 if(scope==='structure'&&!env.MICROSCOPY_STRUCTURE_WORKSPACE)return {python:null,source:'MICROSCOPY_STRUCTURE_WORKSPACE is not configured'};
 if(scope==='ptyrad_cli')return {python:env.MICROSCOPY_PTYRAD_PYTHON||null,source:'MICROSCOPY_PTYRAD_PYTHON'};
 const python=scope==='structure'?(env.MICROSCOPY_STRUCTURE_PYTHON||env.MICROSCOPY_PYTHON||'python3'):(env.MICROSCOPY_PYTHON||'python3');
 return {python,source:scope==='structure'&&env.MICROSCOPY_STRUCTURE_PYTHON?'MICROSCOPY_STRUCTURE_PYTHON':env.MICROSCOPY_PYTHON?'MICROSCOPY_PYTHON':'provider default python3'};
}
const row=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
function validatedProbe(value:unknown,groups:DependencyGroup[]):DependencyReport|null{
 if(!row(value)||value.schema_version!==1||!row(value.groups)||typeof value.python_executable!=='string'||typeof value.python_version!=='string'||value.scope!=='imports_and_declared_versions_only'||value.scientific_execution!==false)return null;
 for(const group of groups){
  const result=value.groups[group];
  if(!row(result)||typeof result.ok!=='boolean'||!Array.isArray(result.checks)||!result.checks.length||result.checks.length>40)return null;
  for(const c of result.checks)if(!row(c)||typeof c.module!=='string'||!['available','unavailable','version_mismatch'].includes(String(c.status))||!Array.isArray(c.required_symbols)||!c.required_symbols.every(x=>typeof x==='string')||!Object.hasOwn(c,'version')||!(c.version===null||typeof c.version==='string')||!(c.constraint===null||typeof c.constraint==='string'))return null;
  if(result.ok!==result.checks.every(c=>c.status==='available'))return null;
 }
 return value as unknown as DependencyReport;
}

export async function probeScienceDependencies({python,scope,groups,probeScript=defaultProbeScript,signal}:DependencyProbeOptions):Promise<DependencyReport>{
 const failure=(error:string):DependencyReport=>({schema_version:1,groups:{},error});
 if(signal?.aborted)return failure('cancelled_before_probe');
 const cache=mkdtempSync(path.join(os.tmpdir(),'microscopy-capability-'));
 try{return await new Promise(resolve=>{
  let settled=false,stdout='',stderr='',timer:NodeJS.Timeout|undefined,stopped:string|undefined;
  let child:ReturnType<typeof spawn>|undefined;
  const finish=(report:DependencyReport)=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve(report);};
  const stop=(reason:string)=>{if(settled||stopped)return;stopped=reason;if(child)child.kill('SIGKILL');else finish(failure(reason));};
  const cancel=()=>stop('cancelled');
  // Match the providers' Python lookup policy. Cache isolation affects only
  // disposable import caches, never Python module selection or scientific files.
  const env:NodeJS.ProcessEnv={...process.env,PYTHONDONTWRITEBYTECODE:'1',MPLBACKEND:'Agg',MPLCONFIGDIR:path.join(cache,'matplotlib'),NUMBA_CACHE_DIR:path.join(cache,'numba'),XDG_CACHE_HOME:cache};
  if(scope==='structure')Object.assign(env,{PYTHONHOME:'',PYTHONPATH:'',PYTHONNOUSERSITE:'1',NUMBA_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1'});
  try{
   child=spawn(python,['-B',probeScript,groups.join(',')],{stdio:['ignore','pipe','pipe'],windowsHide:true,env});
   signal?.addEventListener('abort',cancel,{once:true});
   // A fresh packaged ASE/diffsims environment initializes its import caches.
   // Native Mac/Windows release probes exceeded 15 s despite intact packages;
   // allow that cold start while retaining a finite budget and prompt abort.
   const timeoutMs=scope==='structure'?60000:15000;
   timer=setTimeout(()=>stop('probe_timeout_'+(timeoutMs/1000)+'s'),timeoutMs);
   child.stdout?.on('data',(chunk:Buffer)=>{stdout+=chunk.toString('utf8');if(Buffer.byteLength(stdout)>131072)stop('probe_output_limit');});
   child.stderr?.on('data',(chunk:Buffer)=>{stderr+=chunk.toString('utf8');if(Buffer.byteLength(stderr)>65536)stop('probe_error_limit');});
   child.once('error',(error:Error)=>finish(failure(stopped??'python_spawn_failed: '+error.message.slice(0,180))));
   child.once('close',code=>{if(settled)return;if(stopped){finish(failure(stopped));return;}if(code!==0){finish(failure('probe_exit_'+code));return;}
    try{finish(validatedProbe(JSON.parse(stdout),groups)??failure('malformed_probe_result'));}catch{finish(failure('invalid_probe_json'));}});
   if(signal?.aborted)cancel();
  }catch(error){finish(failure('python_spawn_failed: '+String(error).slice(0,180)));}
 });}finally{rmSync(cache,{recursive:true,force:true});}
}

export interface ScienceCapabilitiesOptions {listTools:()=>readonly ToolDefinition[];env?:Environment;probeScript?:string;probe?:DependencyProbe;assetRoot?:string;}
type InspectionArguments={capability?:ScienceCapability|'all';workflow?:string;probe_dependencies?:boolean;};

export function createScienceCapabilitiesModule({listTools,env=process.env,probeScript=defaultProbeScript,probe=probeScienceDependencies,assetRoot=root}:ScienceCapabilitiesOptions):RegistryModule{
 const definitions=[
  tool('science_capabilities','Read actual registered scientific tools and optionally inspect their configured Python imports/declared versions. Reports actionable connection gaps without running science, installing packages or validating specimens.',{capability:{type:'string',enum:['all',...SCIENCE_CAPABILITY_IDS]},probe_dependencies:{type:'boolean'}},[]),
  tool('science_workflows','Read task-oriented recipes over existing tools (image measurement, FFT, SAED, GPA, STEM, CIF, scan ROI and external diagnostics) with actual availability, required inputs and original-request recovery. Does not execute the steps.',{workflow:{type:'string',enum:['all',...SCIENCE_WORKFLOW_IDS]},probe_dependencies:{type:'boolean'}},[]),
 ];
 const contract:ToolContract={backend:'scientific-capability-discovery',inputs:['Selected capability/workflow and optional dependency probe'],outputs:['Actual registry inventory, configured-runtime dependency evidence and declarative existing-tool workflow'],effects:{kind:'inspect',sourceMutation:false,requestId:'none'},gates:['Actual registry names and same configured Python as each provider','Read-only import/version checks; no scientific/workspace operation, installation or GPU probe'],execution:{resourceKeys:[],serialization:'At most one import subprocess per selected Python scope; no provider science worker or journal',budgets:['At most three subprocesses per inspection, each <=15 seconds, stdout <=128 KiB and stderr <=64 KiB'],cancellation:'Stop only the isolated dependency subprocess; never alter or replay a science request'},recovery:{method:'Repeat read-only inspection; recover each real scientific operation through its original provider request ID',scope:'Current registry and configured environments',tool:null,idField:null}};
 return {id:'science-capabilities',enabled:true,instructions:'Use science_workflows to find an existing task chain and science_capabilities to inspect current backend connections. These are read-only reports. Tool registration and import/version readiness are not execution or specimen qualification. Keep original request IDs for all scientific writes; after uncertain outcomes query image_result/structure_result instead of replaying.',tools:definitions.map(definition=>({definition,contract,execute:async(raw,{signal}={})=>{
  const args=raw as InspectionArguments,tools=listTools(),byName=new Map(tools.map(t=>[t.name,t]));
  const workflows=definition.name==='science_workflows'?(args.workflow&&args.workflow!=='all'?[args.workflow]:SCIENCE_WORKFLOW_IDS):[];
  const selected:ScienceCapability[]=definition.name==='science_workflows'?[...new Set(workflows.flatMap(k=>[...WORKFLOWS[k].capabilities,...(WORKFLOWS[k].optional_capabilities??[])]))]:(args.capability&&args.capability!=='all'?[args.capability]:[...SCIENCE_CAPABILITY_IDS]);
  const groups=new Map<PythonScope,Set<DependencyGroup>>(),probes=new Map<PythonScope,DependencyReport>();
  for(const key of selected){const item:CapabilityDefinition=CATALOG[key];if(item.scope&&item.group){if(!groups.has(item.scope))groups.set(item.scope,new Set());groups.get(item.scope)!.add(item.group);}}
  if(args.probe_dependencies===true)await Promise.all([...groups].map(async([scope,needed])=>{
   const {python}=pythonConfiguration(scope,env);
   probes.set(scope,python?await probe({python,scope,groups:[...needed],probeScript,signal}):{schema_version:1,groups:{},error:'runtime_not_configured'});
  }));
  const capabilities=selected.map(capability=>{
   const item:CapabilityDefinition=CATALOG[capability],registered=item.tools.filter(t=>byName.has(t)),missing=item.tools.filter(t=>!byName.has(t));
   const configuration=item.scope?pythonConfiguration(item.scope,env):null,report=item.scope?probes.get(item.scope):undefined;
   const dependency=item.group?report?.groups[item.group]:undefined,missingAssets=(item.assets??[]).filter(p=>{try{return !statSync(path.join(assetRoot,p)).isFile();}catch{return true;}});
   const reasons:{code:string;message:string}[]=[];
   if(item.external==='not_connected')reasons.push({code:'NO_PROVIDER_CONNECTION',message:item.summary});
   if(missing.length)reasons.push({code:'TOOLS_NOT_REGISTERED',message:missing.join(', ')});
   if(missingAssets.length)reasons.push({code:'CLI_ASSET_MISSING',message:missingAssets.join(', ')});
   if(configuration&&!configuration.python)reasons.push({code:'RUNTIME_NOT_CONFIGURED',message:configuration.source});
   if(report?.error)reasons.push({code:'DEPENDENCY_PROBE_FAILED',message:report.error});
   if(dependency&&!dependency.ok)for(const c of dependency.checks.filter(c=>c.status!=='available'))reasons.push({code:c.status==='version_mismatch'?'DEPENDENCY_VERSION_MISMATCH':'DEPENDENCY_UNAVAILABLE',message:c.module+': '+(c.reason??c.status)+(c.constraint?' (required '+c.constraint+', found '+c.version+')':'')});
   let status:string;
   if(item.external==='not_connected')status='not_connected';
   else if(missing.length)status='not_registered';
   else if(missingAssets.length)status='asset_unavailable';
   else if(!configuration?.python)status='not_configured';
   else if(args.probe_dependencies!==true)status=item.external==='cli'?'external_cli_only':'registered_not_probed';
   else if(!dependency?.ok||report?.error)status='dependencies_unavailable';
   else status=item.external==='cli'?'external_cli_dependencies_checked':'dependencies_checked';
   return {id:capability,capability,label:item.label,provider:item.external==='cli'?'standalone_ptyrad_diagnostics':item.external==='not_connected'?'not_connected':item.scope==='structure'?'optional_structure_provider':'image_provider',status,registered_tools:registered,missing_tools:missing,configuration,dependency_probe:report?{python_executable:report.python_executable??null,python_version:report.python_version??null,group:item.group??null,...(dependency??{}),error:report.error??null}:null,blocked_reasons:reasons,next_steps:reasons.length?[...item.setup]:args.probe_dependencies!==true?['Call with probe_dependencies:true before relying on the configured runtime.',...item.setup]:['Inspect the selected input and supply the task prerequisites; imports do not qualify an input.'],summary:item.summary,limitations:item.limitations,external_assets:item.assets??[]};
  });
  const byCapability=new Map(capabilities.map(c=>[c.capability,c]));
  const workflowReports=workflows.map(id=>{const w=WORKFLOWS[id],required=w.capabilities.map(k=>byCapability.get(k)!);
   const blocked=required.filter(c=>!['registered_not_probed','external_cli_only','dependencies_checked','external_cli_dependencies_checked'].includes(c.status));
   const missingTools=[...new Set(w.steps.filter(s=>!s.optional&&!byName.has(s.tool)).map(s=>s.tool))];
   return {id,workflow:id,label:w.label,status:blocked.length||missingTools.length?'blocked':args.probe_dependencies===true?'dependencies_checked':'registered_not_probed',readiness_scope:'Required base recipe only; inspect optional capability status for the actual file type/model.',required_capabilities:w.capabilities,optional_capabilities:w.optional_capabilities??[],blocked_capabilities:blocked.map(c=>c.capability),missing_tools:missingTools,required_inputs:w.required_inputs,steps:w.steps.map((s,index)=>({...s,step:index+1,registered:byName.has(s.tool),required_arguments:byName.get(s.tool)?.inputSchema.required??[],request_id_policy:byName.get(s.tool)?.inputSchema.required?.includes('request_id')?'required_original_id':'read_or_tool_specific'})),expected_outputs:w.expected_outputs,limitations:w.limits};});
  const result={schema_version:1,version:1,read_only:true,kind:definition.name==='science_workflows'?'read_only_science_workflows':'read_only_science_capabilities',checked_scope:'current_registry_and_optional_import_versions',scientific_execution:false,physical_validation:'not_performed',capabilities,workflows:workflowReports,recovery:'For scientific writes, save one request_id before submission; after timeout/unknown outcome query image_result or structure_result with the original ID. These recipes do not replay or batch-submit operations.',meaning};
  return {content:[{type:'text',text:JSON.stringify(result)}]};
 }}))};
}

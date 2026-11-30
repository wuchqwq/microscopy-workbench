// Explicit external image tools. No DM connection or native fallback lives here.
import {spawn} from 'node:child_process';
import {acquireImageWorkspaceWrite,releaseCompletedImageWorkspaceWrite} from './image_workspace_lock.mjs';
import {createHash} from 'node:crypto';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ExecutionCoordinator} from './runtime/execution_coordinator.mjs';
import {readImageMeasurements} from './image_measurement_records.mjs';
import {ImageProbeClient} from './image_probe_client.mjs';
import {readImageFrameAncestry} from './image_frame_ancestry.mjs';
import {checkResumableInputs} from '../ui/image-panel/observation-contract.mjs';
import {automationTools,automationActions} from './image_automation_contract.mjs';
import {sequenceTools,sequenceActions} from './image_sequence_contract.mjs';
import {domainTools,domainActions} from './image_domain_contract.mjs';
import {activeTools,activeActions} from './image_active_contract.mjs';
import {methodTools,methodActions} from './image_method_contract.mjs';
import {discoveryTools,discoveryActions} from './image_discovery_contract.mjs';
import {sourceProofTools,sourceProofActions} from './image_source_proof_contract.mjs';
import {saedTools,saedActions} from './image_saed_contract.mjs';
import {gpaTools,gpaActions} from './image_gpa_contract.mjs';
import {topologyTools,topologyActions} from './image_topology_contract.mjs';
import {evidenceTools,evidenceActions,withCompactEvidence,compactEvidenceTools} from './image_evidence_contract.mjs';
import type {ArgumentSchema} from './runtime/schema.mjs';
import type {ToolContent,ToolDefinition,ToolResult} from './runtime/contracts.mjs';
import type {ExecutionSpec,RecoverySpec,ExecutionWait,FrozenParameters,ProviderScope} from './runtime/execution_coordinator.mjs';
import type {ImageProcess,SpawnImageProcess,ImageRequest,ImageWorkerPromise,MutableImageWorkerPromise} from './image_process_contracts.mjs';
import type {ProbeRequest} from './image_probe_client.mjs';

export interface ImageWorkspaceOptions {
  workspace?: string; python?: string; timeoutMs?: number; workerPath?: string;
  spawnProcess?: SpawnImageProcess; coordinator?: ExecutionCoordinator;
}
export interface ImageWorkspaceProvider {
  readonly workspace: string; readonly requestScope: ProviderScope;
  call(name: string,args: unknown,signal?: AbortSignal): ToolResult | PromiseLike<ToolResult>;
  close?(): void;
}


const id: ArgumentSchema = {type:'string', minLength:1, maxLength:80, pattern:'^[A-Za-z0-9_-]+$'};
const requestId: ArgumentSchema = {...id, maxLength:64, description:'Save this ID before submission; query image_result after timeout/cancellation. Reusing it with different parameters is rejected.'};
const annotationId: ArgumentSchema = {...id, maxLength:64, description:'Stable label identity reused across overlay revisions; distinct from operation request_id and not an image_result query ID.'};
const observationIntent:Record<string,ArgumentSchema>={purpose:{type:'string',enum:['resumable_observation'],description:'Optional new observation intent. Requires caller stable annotation_id and explicit selection_origin; save success still requires actual Panel handoff readback.'},selection_origin:{type:'string',enum:['researcher','agent','unspecified'],description:'Caller-reported author of this selection/scientific revision, not authentication. Omitted actor on a later anchor/note edit becomes unspecified; layout edits preserve origin.'}};
export const annotationPresentation: ArgumentSchema = {type:'object',additionalProperties:false,description:'Optional display-only style. Label offsets use base-render pixels and never change the scientific anchor, mark text or confirmation status. Sparse presentation and nested label patches retain omitted fields.',properties:{
  marker_shape:{type:'string',enum:['circle','square','double_circle','diamond','cross']},
  marker_radius:{type:'number',minimum:4,maximum:12},line_width:{type:'number',minimum:.5,maximum:3},
  category:{type:'string',enum:['A','B','shared','unexplained','none']},layer:{type:'string',enum:['experimental','simulation_A','simulation_B']},
  geometry_visible:{type:'boolean'},label:{type:'object',additionalProperties:false,properties:{
    text:{type:'string',maxLength:256},offset:{type:'array',minItems:2,maxItems:2,items:{type:'number',minimum:-4096,maximum:4096}},
    font_size:{type:'number',minimum:8,maximum:32},leader:{type:'boolean'},pinned:{type:'boolean'},visible:{type:'boolean'},figure_visible:{type:'boolean'},important:{type:'boolean'},
    measurement_object_id:{type:'string',pattern:'^[a-f0-9]{32}$',description:'Saved image_measure reference for a displayed numeric label; format validation does not authenticate its relation to this anchor.'},
    measurement_kind:{type:'string',enum:['distance','period']}
  }}
}};
const annotationUpdates: ArgumentSchema = {
  type:'array',minItems:1,maxItems:100,
  description:'Sparse edits to existing annotation_id values on this exact view. Omitted marks/fields persist. Coordinates use the saved anchor source/frequency space, never the PNG or shortened arrow tail. Use status=retracted to hide a mark; no implicit additions.',
  items:{type:'object',additionalProperties:false,required:['annotation_id'],properties:{
    annotation_id:annotationId,...observationIntent,
    presentation:annotationPresentation,
    presentation_replace:{type:'boolean',description:'Update-only control; requires presentation. True replaces the whole display metadata for exact recipe replay; false/omission merges sparse presentation and label fields. Never stored on an annotation.'},
    coordinates:{type:'array',minItems:2,maxItems:64,items:{type:'number'},description:"Coordinates in this mark's saved anchor coordinate_space; kind and source cannot change."},
    text:{type:'string',maxLength:256},note:{type:'string',maxLength:1000},
    status:{type:'string',enum:['hypothesized','user_confirmed','retracted']},
    color:{type:'string',enum:['white','cyan','orange','amber','green']},
    line_width:{type:'integer',minimum:1,maximum:4},
    arrowhead_size:{type:'integer',minimum:1,maximum:12},
    arrow_length:{type:['integer','null'],minimum:4,maximum:128}
  }}
};
const rect: ArgumentSchema = {type:'array',items:{type:'integer',minimum:0},minItems:4,maxItems:4,description:'Half-open source pixel edges [x0,y0,x1,y1], no clipping.'};
const resolvedPreview:ArgumentSchema={type:'object',additionalProperties:false,required:['request_id'],properties:{request_id:requestId,object_id:id},description:'Explicit continuation after reading the original preview outcome. Completed originals require their exact object_id; unknown originals cannot be acknowledged.'};
const display: Readonly<Record<string,ArgumentSchema>> = {tone:{type:'object',additionalProperties:false,properties:{brightness:{type:'number',minimum:-1,maximum:1},contrast:{type:'number',minimum:0,maximum:4},colormap:{type:'string',enum:['gray','viridis','cividis','magma','custom']},reverse:{type:'boolean'},colors:{type:'array',minItems:2,maxItems:8,items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},positions:{type:'array',minItems:2,maxItems:8,items:{type:'number',minimum:0,maximum:1},description:'Optional explicit stops, strictly increasing from 0 to 1 and matching colors; omitted uses even spacing.'}},description:'Display only: normalize raw range, clamp((n-.5)*contrast+.5+brightness), pow(1/gamma), palette/reverse, round8bit; never changes arrays or quantitative results.'},display_range:{type:['array','null'],items:{type:'number'},minItems:2,maxItems:2,description:'Explicit display limits; image_preview inherits an existing view when omitted. New frames/comparisons or null use auto-range.'},gamma:{type:'number',minimum:0.05,maximum:20},max_size:{type:'integer',minimum:32,maximum:1024}};
const metadata: ArgumentSchema = {type:'object',additionalProperties:false,properties:{
  research_observation:{type:'object',additionalProperties:false,required:['kind','source_text','authority'],properties:{kind:{type:'string',enum:['twinning_present']},source_text:{type:'string',minLength:1,maxLength:1000},authority:{type:'string',enum:['user_confirmed','synthetic_fixture']}}},
  input_origin:{type:'string',enum:['unknown','simulation','experiment'],description:'Caller-declared origin, not independently verified; no scientific units or material identity inferred.'},modality:{type:'string',enum:['unknown','hrtem','stem_haadf','stem_bf','stem_other','other'],description:'Caller-declared imaging mode; not recognized from pixels.'},
  reconstruction_type:{type:['string','null'],maxLength:500},data_meaning:{type:['string','null'],maxLength:500},frame_meaning:{type:['string','null'],maxLength:500},
  xy_scale:{type:['object','null'],additionalProperties:false,properties:{x:{type:'number'},y:{type:'number'},unit:{type:'string',maxLength:40},source:{type:'string',maxLength:1000}},required:['x','y','unit','source']},
  value_unit:{type:['string','null'],maxLength:100},
  frame_scale:{type:['object','null'],additionalProperties:false,properties:{origin:{type:'number'},step:{type:'number'},unit:{type:'string',maxLength:40},source:{type:'string',maxLength:1000}},required:['origin','step','unit','source']},
  source_text:{type:['string','null'],maxLength:2000}}};
const make=(name: string,description: string,properties: Readonly<Record<string,ArgumentSchema>>,required: readonly string[]): ToolDefinition=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}});
const write=(name: string,description: string,properties: Readonly<Record<string,ArgumentSchema>>,required: readonly string[]): ToolDefinition=>make(name,description,{...properties,request_id:requestId},[...required,'request_id']);
const numericComponent: ArgumentSchema={type:'string',enum:['raw','real','imag','amplitude','power'],description:'Scalar scientific arrays use raw; complex FFT requires explicit real/imag/amplitude/power. Never PNG brightness or electron counts.'};
const numericSpace: ArgumentSchema={type:'string',enum:['source_pixels','source_array_indices','frequency_cycles_per_pixel']};
const numericPoints: ArgumentSchema={type:'array',minItems:2,maxItems:2,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}}};
const columnFitGeometry: ArgumentSchema={type:'object',additionalProperties:false,required:['site_centers_xy','supplied_columns_xy','sigma_pixels','source_text'],properties:{
  site_centers_xy:{type:'array',minItems:2,maxItems:9,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}},description:'Fixed source-pixel column centres [X,Y], primary first then each reference in reference_rects order. Caller-supplied and unverified; no centre fitting or bright-peak recentering.'},
  supplied_columns_xy:{type:'array',minItems:1,maxItems:256,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}},description:'All supplied column centres on this exact source grid, including the requested sites. Duplicate/excessive geometry is refused before fitting; neighbours are selected by integrated support mass >=0.005, never a centre-distance prefilter.'},
  sigma_pixels:{type:'number',exclusiveMinimum:0,description:'One supplied isotropic Gaussian sigma in source pixels for every column. Fixed during fitting; not a physical resolution or a verified peak shape.'},
  source_text:{type:'string',minLength:1,maxLength:2000,description:'Actual source and assumptions for the fixed geometry and common width; caller reported, not authenticated.'}
}};
export const imageTools: ToolDefinition[]=[
  ...saedTools,
  ...sourceProofTools,
  ...gpaTools,
  ...topologyTools,
  ...automationTools,
  ...sequenceTools,
  ...domainTools,
  ...activeTools,
  ...methodTools,
  ...discoveryTools,
  ...evidenceTools,
  make('image_probe','Read up to64 original-array samples with a persistent read-only worker; no result object or request journal per probe. Nearest sample uses floor(index+0.5), with no clipping. Bind response to exact immutable object; physical/intensity units are not inferred.',{object_id:id,points:{...numericPoints,minItems:1,maxItems:64},coordinate_space:numericSpace,component:numericComponent},['object_id','points']),
  write('image_statistics','Save original-array ROI statistics: mean, population stddev(ddof0), minimum and maximum with binary64 reductions. Optional reference_comparison saves signed primary mean minus median of1..8 same-shape same-image fixed reference ROI means, with caller source text; requires explicit spatial scalar rect. Reference equivalence is unverified, overlap is reported, no occupancy/SNR/vacancy inference. Source rect and original FFT frequency_rect are distinct; complex component must be explicit. No display gamma/filter is applied.',{object_id:id,rect,frequency_rect:rect,component:numericComponent,reference_comparison:{type:'object',additionalProperties:false,required:['reference_rects','source_text'],properties:{reference_rects:{type:'array',minItems:1,maxItems:8,items:rect},source_text:{type:'string',minLength:1,maxLength:2000}}}},['object_id']),
  write('image_column_fit','Explicit optional S2 count-model observation on one saved spatial scalar plane. Preserve raw fixed 5x5 ROI means separately from fitted full 5x5 means (background and neighbours included) and central-column integrals extrapolated to the whole plane by a unit-integral Gaussian. At most9 fixed 9x9 patch fits use supplied geometry/common sigma, pixel-integrated isotropic Gaussians and four nonnegative bilinear backgrounds. Columns are fitted jointly within each patch, not a global independent target/reference likelihood. Missing/unsupported modality, geometry or count interpretation saves raw evidence plus UNKNOWN, never inferred counts from dtype. Every requested reference must qualify for an overall contrast; no dropped failures, confidence interval, occupancy or defect/phase classification. Read/recover/export saved results without optimizer replay; no Panel or AnalysisContext slot is added.',{
    object_id:id,rect:{...rect,description:'Fixed primary 5x5 readout, half-open source-pixel edges [x0,y0,x1,y1]. Worker checks exact size and surrounding 9x9 fit support without clipping.'},
    reference_comparison:{type:'object',additionalProperties:false,required:['reference_rects','source_text'],properties:{reference_rects:{type:'array',minItems:1,maxItems:8,items:rect,description:'Distinct same-image fixed 5x5 references, in the same order as geometry.site_centers_xy after the primary.'},source_text:{type:'string',minLength:1,maxLength:2000,description:'Actual reference-selection source and same-class assumption. Equivalence and independence remain unverified.'}}},
    acquisition_context:{type:'object',additionalProperties:false,required:['modality','source_text'],properties:{modality:{type:'string',enum:['haadf','adf','abf','bf','idpc','dpc_component','ptychography_reconstruction','other','unknown']},source_text:{type:'string',minLength:1,maxLength:2000,description:'Actual acquisition/channel source. Only caller-declared HAADF/ADF is admitted to the positive-column count model; missing or other modality saves raw baseline plus UNKNOWN, no optimizer.'}}},
    geometry:columnFitGeometry,
    count_interpretation:{type:'object',additionalProperties:false,required:['model','source_text'],properties:{model:{type:'string',minLength:1,maxLength:128,description:'Caller noise/count interpretation. independent_poisson_counts is the narrow supported model; other explicit models are retained with UNKNOWN_UNSUPPORTED_NOISE.'},source_text:{type:'string',minLength:1,maxLength:2000,description:'Actual source of the count/noise interpretation, including acquisition or calibration explanation. Integer dtype alone is insufficient; no implicit gain, exposure or intensity conversion.'}}}
  },['object_id','rect','reference_comparison']),
  write('image_profile','Save an evenly sampled straight width-one nearest-neighbor scientific profile, including original coordinates, sampled indices/values, calibrated path distance when sourced, NPY and CSV. No clipping, no inferred intensity unit; reciprocal path distance is not d-spacing.',{object_id:id,points:numericPoints,coordinate_space:numericSpace,component:numericComponent,sample_count:{type:'integer',minimum:2,maximum:4096},line_width:{type:'integer',enum:[1]},interpolation:{type:'string',enum:['nearest']}},['object_id','points']),
  write('image_open','Open an explicit ordinary grayscale uint8/16/32, int8/16/32 or finite float32/64 TIFF, DM3 or DM4 read-only outside DM; inspect a lazy scientific catalog before bounded decoding. Omitted source_kind detects .dm3/.dm4 by extension, otherwise retains the TIFF path. DM3/DM4 needs optional RosettaSciIO 0.15.0; its actual stored XY dimension tags may activate sourced file calibration. Missing/ambiguous metadata remains pixel-only. Or import an existing verified DM numerical capture. No phase, intensity unit or frame depth is inferred.',{source_path:{type:'string',minLength:1},source_kind:{type:'string',enum:['tiff','capture','dm4','dm3']}},['source_path']),
  write('image_import_diffraction_roi','Save a detector-intensity mean of an explicit 4D-STEM scan ROI as a reciprocal image. Reads NPY, HDF5 (h5py) or DM3/DM4 (ncempy) read-only. The ROI is [y0,y1,x0,x1] with exclusive ends in scan indices; detector coordinates remain separate. An optional radial disk fit records a candidate only. Use image_calibrate (reciprocal_space), then image_center with explicit source text for physical reflection geometry. Use other_diffraction in structure comparison.',{
    source_path:{type:'string',minLength:1,maxLength:4096},
    layout:{type:'string',enum:['scan4d','flat3d'],description:'scan4d=[scan_y,scan_x,detector_y,detector_x]; flat3d flattens scan Y/X in row-major order and requires scan_shape_yx.'},
    scan_roi_y0_y1_x0_x1:{type:'array',items:{type:'integer',minimum:0,maximum:2147483647},minItems:4,maxItems:4},
    scan_shape_yx:{type:'array',items:{type:'integer',minimum:1,maximum:2147483647},minItems:2,maxItems:2},
    dataset_key:{type:'string',minLength:1,maxLength:1024,description:'Required exact local dataset key for HDF5.'},
    dataset_index:{type:'integer',minimum:0,maximum:2147483647,description:'Required zero-based public ncempy dataset index for DM3/DM4.'},
    source_text:{type:'string',minLength:1,maxLength:2000,description:'Actual acquisition or fixture provenance when known.'},
    disk_radius_range_px:{type:'array',items:{type:'number',minimum:1},minItems:2,maxItems:2,description:'Optional radial edge search interval in detector pixels; no center or scale is applied by fitting.'}
  },['source_path','layout','scan_roi_y0_y1_x0_x1']),
  make('image_info','Inspect a saved image/view/context object without running analysis. Optional include_frame_ancestry qualifies the same bounded parent/base/source chain in one worker; absent projection requires ordinary parent reads.',{object_id:id,include_frame_ancestry:{type:'boolean',description:'Optional read-only bounded frame ancestry; no new object, array or inferred identity.'}},['object_id']),
  write('image_center','Create a sourced centre revision of an established reciprocal scalar image, preserving signed XY scale and immutable pixels. center_xy uses original source_array_indices. Tracked native Fourier scalars and external complex FFTs have fixed mathematical DC and cannot be recentered here. Remeasure saved points using the returned wrapper; previous measurements remain historical.',{object_id:id,center_xy:{type:'array',minItems:2,maxItems:2,items:{type:'number'}},coordinate_space:{type:'string',enum:['source_array_indices']},source_text:{type:'string',minLength:1,maxLength:4000}},['object_id','center_xy','coordinate_space','source_text']),
  write('image_remeasure','Reuse a committed measurement on the selected current calibration/centre wrapper. Requires the exact same scientific source/frame/ROI/FFT grid. Omit points to reuse anchors and move only an originally explicit DC endpoint to the corrected centre. Explicit points require source_text and are used as supplied. Returns a new measure object; no FFT recomputation or latest-object guessing.',{object_id:id,measurement_object_id:id,points:{type:'array',minItems:2,maxItems:3,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}}},source_text:{type:'string',minLength:1,maxLength:4000}},['object_id','measurement_object_id']),
  write('image_frame','Select an explicit zero-based TIFF frame, real scalar plane or ordinary stored 2D complex64/complex128 from DM3/DM4, preserving raw dtype and both complex parts. DM requires frame_index:0; rank>2 additionally requires explicit plane_axes/plane_indices; dataset_index is the zero-based scientific catalog index, required when more than one eligible dataset exists. RGB thumbnails are not scientific planes. External file I/O, never a DM native operation.',{object_id:id,frame_index:{type:'integer',minimum:0},dataset_index:{type:'integer',minimum:0,maximum:63},plane_axes:{type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:0,maximum:5},description:'Explicit original NumPy array axis indices [output Y, output X]; required for multidimensional DM. Axis roles are caller-selected, not guessed.'},plane_indices:{type:'array',minItems:2,maxItems:6,items:{type:['integer','null'],minimum:0},description:'One entry per original array axis. null on the two selected plane axes; an explicit zero-based fixed index on every other axis. No navigation flattening or inferred depth.'}},['object_id','frame_index']),
  write('image_preview_acknowledge','Record receipt after receiving a resolved original preview, before deliberate new rendering/composition such as image_discovery on the same fixed input. Requires its original preview_request_id and completed object_id, or a confirmed failed original without object_id. A resolved_preview re-render creates a NEW preview requiring its own receipt; acknowledging an older preview does not resolve the newer one. Unknown originals cannot be acknowledged. This receipt is not proof of visual inspection and creates no scientific object; recover with image_result using this acknowledgement request_id.',{preview_request_id:requestId,object_id:id},['preview_request_id']),
  write('image_preview','Preview writes have durable cross-client admission. After an unknown outcome query the original ID; a new ID or size does not recover it. For a deliberate new render, reference the original completed view as object_id (or resolved_preview), never bypass an unknown original. Render an image/ROI, annotated view or saved comparison; re-render a saved external FFT without recomputing it. Anchored annotations follow size/display changes. Omitted display limits/gamma/size inherit; null range recalculates. FFT representation changes reset only range; FFT uses frequency_rect for display-only zoom; comparison rect is unsupported. PNG is display-only.',{resolved_preview:resolvedPreview,object_id:id,rect,frequency_rect:{type:['array','null'],items:{type:'integer',minimum:0},minItems:4,maxItems:4,description:'FFT display-only zoom: absolute half-open [x0,y0,x1,y1] edges in the original fftshift bin grid, never PNG or previous zoom coordinates. Omit to inherit; null restores full spectrum. Original complex NPY and frequency resolution unchanged.'},...display,component:{type:'string',enum:['real','imag','amplitude','power'],description:'Ordinary imported complex image display only. First preview requires an explicit component; later views inherit it. Source complex NPY is unchanged. Saved FFTs use representation instead.'},interpolation:{type:'string',enum:['lanczos','nearest'],description:'Display resizing only: nearest exposes the original sampled bins without interpolation blur; lanczos is the existing smooth display. Neither adds measured resolution or changes NPY. Omission inherits.'},display_preset:{type:'string',enum:['fft_detail'],description:'General detail-first FFT figure: log amplitude, no smoothing/background subtraction, no large axes, gamma0.8 (slightly darker midtones), enlarged512px and display percentiles5/99.8. Explicit parameters override; scientific data unchanged. Prefer before adding optional filters.'},spectrum_axes:{type:'boolean',description:'Label signed fx/fy axes on saved FFT; active image_calibrate record uses cycles/length-unit, otherwise cycles/pixel; max_size>=256. Original cycles/pixel anchors and complex data never change.'},scale_bar:{type:'boolean',description:'Spatial/comparison display only. Show a sourced horizontal physical bar when operational XY calibration is active (default true); absent/withdrawn calibration never invents a bar. FFT uses spectrum_axes instead.'},upscale:{type:'boolean',description:'Enlarge the display PNG to max_size; adds no measured detail; numeric data unchanged.'},spectrum_filter:{type:['object','null'],additionalProperties:false,properties:{smooth_sigma_bins:{type:'number',minimum:0,maximum:4},background_sigma_bins:{type:'number',minimum:1,maximum:64}},required:['smooth_sigma_bins','background_sigma_bins'],description:'Explicit SciPy Gaussian smoothing then background subtraction/clamp on FFT display representation only; sigma in original FFT bins; background must exceed smooth. null disables; omission inherits.'},representation:{type:'string',enum:['log_amplitude','amplitude','power'],description:'Saved complex FFT display only, not a scientific transform; omit to keep its current representation.'}},['object_id']),
  write('image_compare','Compare 2..4 explicit frames over the same pixel ROI with one fixed shared display range. Return PNG plus raw statistics. Differences do not by themselves establish structural change.',{object_ids:{type:'array',items:id,minItems:2,maxItems:4},rect,...display},['object_ids']),
  write('image_fft','Explicit external NumPy fft2 of a real scalar pixel ROI; imported complex images are refused before casting; returns complex data and a viewable log-amplitude spectrum, cycles/pixel axes. Independent of native FFT, no automatic backend switch, no phase identification.',{object_id:id,rect,window:{type:'string',enum:['none','hann']},subtract_mean:{type:'boolean'},max_size:display.max_size},['object_id']),
  write('image_column_candidates','Append conservative local bright-peak candidates from the original scalar HAADF array within an explicit ROI. Requires caller HAADF declaration. Existing point additions/moves/retractions are protected, including initial detected positions. Does not split unresolved peaks, fill a lattice, fit centres or establish physical column count. Returns an ordinary immutable annotated view and saved detection parameters/evidence; standard annotation edits and workspace save retain corrections. Maximum128 total marks; over-budget is refused without truncation.',{object_id:id,rect,modality:{type:'string',enum:['haadf']},source_text:{type:'string',minLength:1,maxLength:2000},min_distance:{type:'number',minimum:1,maximum:128},threshold_rel:{type:'number',exclusiveMinimum:0,maximum:1},smooth_sigma:{type:'number',minimum:0,maximum:8},prominence_rel:{type:'number',minimum:0,maximum:1}},['object_id','rect','modality','source_text']),
  write('image_peaks','Detect bounded numerical peaks on an existing external complex FFT, never PNG brightness. Returns a GUI-openable annotated FFT, a peak table, explicit DC geometry and sourced calibration; no new FFT or phase assignment. Optional local log-quadratic refinement retains unresolved integer bins. Use image_measure to save selected DC-to-peak measurements for comparison.',{object_id:id,max_peaks:{type:'integer',minimum:1,maximum:32},min_separation_bins:{type:'integer',minimum:1,maximum:32},exclude_dc_radius_bins:{type:'integer',minimum:0,maximum:64},threshold_rel:{type:'number',exclusiveMinimum:0,maximum:1},refinement:{type:'string',enum:['none','quadratic']},max_size:display.max_size},['object_id']),
  write('image_measure','Measure two distance endpoints, or three points [vertex, endpoint A, endpoint B] for an unsigned angle, in source pixel centres, reciprocal scalar-array indices or original saved FFT frequencies. Uses active sourced native/file/user calibration; otherwise returns pixel geometry only. Domains remain distinct: reciprocal-array measurement returns frequency/period, not real-space distance. No FFT recomputation or unique phase assertion.',{object_id:id,source_text:{type:'string',minLength:1,maxLength:4000,description:'Optional caller provenance, kept with the exact request; it is not independent scientific verification.'},coordinate_space:{type:'string',enum:['source_pixels','source_array_indices','frequency_cycles_per_pixel'],description:'Must match actual object domain. Spatial coordinates are source pixel centres inside this view ROI; reciprocal scalar captures use source_array_indices; saved complex FFT uses original signed cycles/pixel, never PNG pixels or physical frequency input. Omission follows the actual domain.'},points:{type:'array',minItems:2,maxItems:3,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}}}},['object_id','points']),
  write('image_calibrate','Create a versioned user-stated XY calibration, revise/withdraw it, or attach an existing exact-scope native/user record to a saved frame/FFT. Never changes pixels/file metadata/intensity/frame depth. New statement requires scope, xy_scale (null withdraws) and actual source_text; alternatively provide only calibration_object_id. After changes preview this new wrapper to redraw physical scales/axes before annotation/export. Old objects/exports remain immutable; saved complex FFT is reused.',{object_id:id,declare_reciprocal:{type:'boolean',description:'Explicit user declaration for a previously unknown scalar image only, together with reciprocal_space, image scope, inverse-length xy_scale and source_text. Cannot override known spatial/native/FFT lineage or an existing reconstruction interpretation.'},coordinate_domain:{type:'string',enum:['real_space','reciprocal_space'],description:'Defaults to real_space for new statements. Reciprocal scalar inputs require reciprocal_space and inverse-length units; withdrawal preserves its prior domain.'},scope:{type:'string',enum:['image','sequence'],description:'image binds one immutable frame; sequence binds one exact opened TIFF source, not every matching filename.'},xy_scale:{type:['object','null'],additionalProperties:false,required:['x','y','unit'],properties:{x:{type:'number',description:'Signed nonzero length or inverse-length per source X index, according to the declared domain; never inferred from Y.'},y:{type:'number',description:'Signed nonzero length or inverse-length per source Y index, according to the declared domain; never inferred from X.'},unit:{type:'string',enum:['m','mm','um','nm','angstrom','Å','Å','Angstrom','µm','μm','1/m','1/mm','1/um','1/nm','1/angstrom','1/Å','1/µm','1/μm']},uncertainty_x:{type:'number',minimum:0,description:'Optional absolute standard uncertainty in stated length/pixel; omission means unknown, not zero.'},uncertainty_y:{type:'number',minimum:0}}},source_text:{type:'string',minLength:1,maxLength:4000,description:'Actual user statement, including scope/XY assumptions; never substitute the example calibration for experimental data.'},calibration_object_id:{...id,description:'Existing image_calibrate wrapper or automatically calibrated native-capture frame; its record must match this exact source/image. Cannot be combined with scope, xy_scale, coordinate_domain or source_text.'}},['object_id']),
  write('image_annotate','Supply exactly one: annotations replaces the entire overlay ([] clears all); updates edits existing stable IDs while preserving omitted marks and fields. Line/arrow endpoints are pixel/bin centres; rectangle/polygon vertices are pixel edges. Default coordinates are rendered PNG pixels; prefer source_pixels or frequency_cycles_per_pixel with the exact panels source_object_id. For a new resumable ROI set purpose=resumable_observation with stable annotation_id and selection_origin; read back image_panel_current and verify the exact handoff after saving. Stable anchors survive preview changes. Hypothesized/confirmed/retracted are explicit, never automatic scientific classification.',{object_id:id,updates:annotationUpdates,annotations:{type:'array',maxItems:100,items:{type:'object',additionalProperties:false,properties:{annotation_id:annotationId,...observationIntent,presentation:annotationPresentation,color:{type:'string',enum:['white','cyan','orange','amber','green'],description:'Display color only; independent of scientific status. Arrows default to cyan. Use orange for a second-phase candidate when explicitly proposed, never as automatic phase confirmation.'},line_width:{type:'integer',minimum:1,maximum:4,description:'Display pixels; arrows default3, other marks1.'},arrowhead_size:{type:'integer',minimum:1,maximum:12,description:'Display pixels; arrows default6.'},arrow_length:{type:['integer','null'],minimum:4,maximum:128,description:'Arrows only: maximum displayed shaft length in PNG pixels, default24; null draws the full anchored segment. Keeps direction/tip/anchors, shortens only the displayed tail, never extends short arrows. Labels follow the displayed tail.'},kind:{type:'string',enum:['point','rectangle','text','line','arrow','polygon']},coordinate_space:{type:'string',enum:['rendered_image_pixels','source_pixels','source_array_indices','frequency_cycles_per_pixel']},source_object_id:id,coordinates:{type:'array',minItems:2,maxItems:64,items:{type:'number'}},text:{type:'string',maxLength:256},status:{type:'string',enum:['hypothesized','user_confirmed','retracted']},note:{type:'string',maxLength:1000}},required:['kind','coordinates','status']}}},['object_id']),
  write('image_context','Record revisable user interpretation separately from storage units. Legacy metadata.xy_scale remains descriptive and is not applied to geometry; use image_calibrate for operational real-space XY. Never rewrites source metadata or relabels uint16 values as radians.',{object_id:id,metadata},['object_id','metadata']),
  write('image_export','Write scientific NPY or saved sparse feature JSON/CSV, available display PNG and provenance to a new output directory under an EXISTING parent. OUTPUT_PARENT_MISSING requires an existing parent, not merely another basename. Refuse overwrite; data handoff, not DM native SaveAs. Saved-band comparison exports also include method-decision.json and available peak-comparison.txt; candidate-review exports include discovery-review.json and available candidate-review.txt. Report export does not include its parent GPA arrays; export each GPA object separately for amplitude/masks.',{object_id:id,output_dir:{type:'string',minLength:1}},['object_id','output_dir']),
  make('image_result','Query the pre-saved request ID without re-executing an operation. A missing/pending/failed record is not success.',{request_id:requestId},['request_id']),
].map(withCompactEvidence);
export const IMAGE_INSTRUCTIONS='Explicit multi-source image tools use an independent Python environment and never connect to DM or replace a failed native operation. Choose source and frame IDs, use pixel ROI and fixed cross-frame display ranges. PNG is display only. Save request_id before every write; after cancellation query image_result. Unknown scale permits pixel exploration, but not nm/Angstrom spacings or physical depth. User context is revisable evidence. Validated native READ captures automatically activate sourced XY records when current axis units/domain agree; inspect calibration_admission and source. Use image_calibrate for user revisions with explicit scope/source_text and reciprocal_space for inverse-length calibration; never relabel real-space scale as diffraction calibration; legacy image_context.xy_scale is descriptive only. Sequence calibration follows selected frames; explicitly attach the record to an older saved FFT if needed. After calibration changes preview the new wrapper to redraw bars/physical frequency axes, then remeasure; old physical measurements/interpretations require review and old exports remain immutable. Physical FFT conversion divides cycles/pixel by signed axis scales, with no2pi; intensity units and physical depth remain separate. Optional crystallography is never required. For frequency zoom use image_preview frequency_rect in the original FFT bin grid; keep the full-spectrum reference and shared display range. Zoom never recomputes FFT, increases resolution, or re-centres DC. For an FFT figure, first try image_preview display_preset=fft_detail and inspect the returned image. Preserve the unfiltered texture/streaks; smoothing and background subtraction are optional explicit display treatments, never a default recipe. Use sparse short cyan arrows by default (3px wide, 6px head, maximum24px shaft); stop outside features. Use color=orange for an explicitly proposed second-phase candidate, keeping its hypothesized/user_confirmed/retracted status separate. Color never establishes a phase. Explicit styling overrides defaults; existing revisions keep their styles. Do not copy literature indices or physical scale onto uncalibrated data. Use image_center only to correct an established reciprocal scalar centre, never the mathematical DC of a saved external complex FFT. Use image_remeasure with the current wrapper and old measurement to reuse valid point anchors; only an originally explicit DC endpoint follows a centre correction. Source/frame/ROI/FFT grid must agree. A previously unknown scalar image can be explicitly declared reciprocal via image_calibrate declare_reciprocal=true with inverse scale and user source; known real-space or reconstruction meaning cannot be silently replaced.';
const actions: Readonly<Record<string,string>>={...saedActions,...sourceProofActions,...discoveryActions,...methodActions,...topologyActions,...gpaActions,...automationActions,...sequenceActions,...domainActions,...activeActions,...evidenceActions,image_import_diffraction_roi:'import_diffraction_roi',image_probe:'probe',image_statistics:'statistics',image_column_fit:'column_fit',image_column_candidates:'column_candidates',image_profile:'profile',image_open:'open',image_info:'get',image_frame:'frame',image_preview:'view',image_preview_acknowledge:'preview_acknowledge',image_compare:'compare',image_fft:'fft',image_peaks:'peaks',image_measure:'measure',image_center:'centre',image_remeasure:'remeasure',image_calibrate:'calibrate',image_annotate:'annotate',image_context:'context',image_export:'export',image_result:'result'};

export class ImageWorkerDiagnosticError extends Error {
 readonly diagnostic:Readonly<Record<string,unknown>>;
 readonly code?:string;readonly submission_state?:string;readonly request_id?:unknown;
 constructor(message:string,diagnostic:Record<string,unknown>){super(message+' '+JSON.stringify(diagnostic));this.name='ImageWorkerDiagnosticError';this.diagnostic=diagnostic;this.request_id=diagnostic.request_id;if(diagnostic.submission_state==='not_submitted'){this.code='IMAGE_WORKER_NOT_SUBMITTED';this.submission_state='not_submitted';}else if(diagnostic.submission_state==='read_only'&&typeof diagnostic.provider_error_code==='string'){this.code=diagnostic.provider_error_code;this.submission_state='read_only';}}
}

export class ImageWorkspace {
  declare readonly workspace: string; declare readonly python: string; declare readonly timeoutMs: number;
  declare readonly workerPath: string; declare readonly spawnProcess: SpawnImageProcess;
  declare readonly coordinator: ExecutionCoordinator; declare readonly resourceKey: string;
  declare readonly requestScope: ProviderScope; declare readonly probeClient: ImageProbeClient;
  constructor({workspace,python=process.env.DM_IMAGE_PYTHON||process.env.DM_ANALYSIS_PYTHON||'python',timeoutMs=120000,workerPath=fileURLToPath(new URL('../tools/image_workspace.py',import.meta.url)),spawnProcess=spawn,coordinator=new ExecutionCoordinator()}: ImageWorkspaceOptions={}) {
    if(!workspace||!path.isAbsolute(workspace)) throw new Error('DM_IMAGE_WORKSPACE must be an explicit absolute output directory');
    this.workspace=path.resolve(workspace);this.python=python;this.timeoutMs=timeoutMs;this.workerPath=workerPath;this.spawnProcess=spawnProcess;this.coordinator=coordinator;
    this.resourceKey='image-workspace:'+this.workspace;
    this.requestScope={provider:'external-image-workspace',workspace:this.workspace,session:'workspace-journal-v1'};
    this.probeClient=new ImageProbeClient({workspace:this.workspace,python:this.python,spawnProcess:this.spawnProcess});
  }
  // Compatibility drain for callers/tests; there is no second image queue.
  get queue(){return this.coordinator.whenIdle(this.resourceKey);}
  inspectMeasurements({objectId,limit}: {objectId?: string;limit?: number}={}): unknown {const parameters={workspace:this.workspace,objectId,limit};return readImageMeasurements(parameters);}
  call(name: string,input: unknown,signal?: AbortSignal): ExecutionWait<ToolResult> {
    // Existing registry/worker admission validates arguments. Unknown scientific
    // fields remain opaque; Coordinator still validates the actual request ID.
    const rawArgs=input as Readonly<Record<string,unknown>>;
    if(name==='image_annotate')checkResumableInputs(rawArgs);
    if(rawArgs.response_detail!==undefined&&(!compactEvidenceTools.has(name)||!['full','compact'].includes(rawArgs.response_detail as string)))throw new Error('response_detail requires an eligible image tool and full or compact');
    const detail=rawArgs.response_detail==='compact'?'compact':'full';
    const args=Object.fromEntries(Object.entries(rawArgs).filter(([key])=>key!=='response_detail'));
    const action=actions[name];if(!action)throw new Error('Unknown external image tool');
    if(action==='probe')return this.coordinator.invoke<Readonly<Record<string,unknown>>,ToolResult>({operation:name,requestId:null,parameters:args,resourceKeys:[],timeoutMs:Math.min(this.timeoutMs,10000),requestScope:this.requestScope,lane:'query'},
      {start:parameters=>{const result=this.probeClient.call(parameters as ProbeRequest);return {result,closed:result.then(()=>{},()=>{}),requestStop:()=>{}};},messages:{queued:'Probe cancelled before submission',cancelled:'Stopped waiting for read-only probe',timeout:'Read-only probe timed out; no scientific write was submitted'}},{signal});
    const payload: ImageRequest={...args,action,workspace:this.workspace};
    if(action==='result'){payload.query_request_id=payload.request_id;delete payload.request_id;}
    if(action==='open'&&(['dm4','dm3'] as readonly unknown[]).includes(payload.source_kind)&&path.extname((payload.source_path??'') as string).toLowerCase()!=='.'+payload.source_kind)throw new Error('Explicit DM source_kind must match the file extension');
    if(action==='open'&&payload.source_kind==='capture')payload.action='import_capture';
    if(action==='open'&&((['dm4','dm3'] as readonly unknown[]).includes(payload.source_kind)||payload.source_kind===undefined&&['.dm4','.dm3'].includes(path.extname((payload.source_path??'') as string).toLowerCase())))payload.action='open_dm';
    delete payload.source_kind;
    // The portable coordinator owns queue/wait/deadline mechanics only.
    // The existing worker remains authoritative for hashes, original IDs,
    // scientific admission and durable completion, including after restart.
    const readonly=action==='result'||action==='get'||action==='evidence'||action==='source_proof_info';
    const spec: ExecutionSpec<ImageRequest>={operation:name,requestId:(readonly?(action==='result'?args.request_id:null):args.request_id) as string | null,
      parameters:payload,resourceKeys:readonly?[]:[this.resourceKey],timeoutMs:this.timeoutMs,
      requestScope:this.requestScope,lane:readonly?'query':'work'};
    const start=(accepted: FrozenParameters<ImageRequest>)=>{const work=this.run(accepted,detail);return {result:work,closed:work.workerDone,requestStop:work.requestStop};};
    const messages={queued:'Cancelled while queued; external operation was not started',
      cancelled:'Stopped waiting; external operation may still finish. Query image_result with the original request_id; do not automatically resubmit.',
      timeout:'External image time limit; state may be incomplete. Query image_result with the original request_id; do not automatically resubmit.'};
    return action==='result'
      ? this.coordinator.recover(spec as RecoverySpec<ImageRequest>,{query:start,messages},{signal})
      : this.coordinator.invoke(spec,{start,messages},{signal});
  }
  close(){this.probeClient.close();}
  run(payload: Readonly<ImageRequest>,detail: 'full'|'compact'='full'): ImageWorkerPromise {
    return payload.action==='view'&&!payload._preview_phase?this.runPreview(payload,detail):this.runWorker(payload,detail);
  }
  private runPreview(payload:Readonly<ImageRequest>,detail:'full'|'compact'):ImageWorkerPromise {
    let active:ImageWorkerPromise|undefined,stopped=false;
    const waiting=(async()=>{
      active=this.runWorker({...payload,_preview_phase:'reserve'},detail);
      const response=await active;await active.workerDone;
      const block=response.content.find(v=>v.type==='text');
      const admission=block?.type==='text'?JSON.parse(block.text) as Record<string,unknown>:null;
      if(admission?.protocol!=='preview-admission-v1')return response; // exact original journal recovery
      const abort=async()=>{const cleanup=this.runWorker({...payload,_preview_phase:'abort',_preview_ticket:admission.ticket},detail);try{await cleanup;}finally{await cleanup.workerDone;}};
      if(stopped){await abort();throw new Error('Preview not dispatched; original request_id='+String(payload.request_id));}
      try{
        active=this.runWorker({...payload,_preview_phase:'dispatch',_preview_ticket:admission.ticket},detail);
        return await active;
      }catch(error){
        if(error instanceof ImageWorkerDiagnosticError&&error.diagnostic.submission_state==='not_submitted'){
          try{await abort();}catch{/* Unknown cleanup stays protected; original error remains visible. */}
        }
        throw error;
      }
    })() as MutableImageWorkerPromise;
    waiting.workerDone=(async()=>{try{await waiting;}catch{}if(active)await active.workerDone;})();
    waiting.requestStop=()=>{stopped=true;return active?.requestStop();};return waiting;
  }
  private runWorker(payload: Readonly<ImageRequest>,detail: 'full'|'compact'='full'): ImageWorkerPromise {
    const raw=JSON.stringify(detail==='compact'?{...payload,response_detail:detail}:payload);if(Buffer.byteLength(raw)>256*1024)throw new Error('Image request exceeds 256 KiB');
    let finishWorker!: () => void,child: ImageProcess | undefined,providerLease:ReturnType<typeof acquireImageWorkspaceWrite>|undefined;
    const workerDone=new Promise<void>(resolve=>{finishWorker=()=>{try{providerLease?.release();}catch{/* Keep a blocked claim fail-closed; query the original completed request. */}resolve();};});
    const waiting=new Promise<ToolResult>((resolve,reject)=>{
      try {if(!['get','result','evidence','source_proof_info'].includes(payload.action))providerLease=acquireImageWorkspaceWrite(this.workspace,payload.request_id);child=this.spawnProcess(this.python,['-B',this.workerPath],{stdio:['pipe','pipe','pipe'],windowsHide:true});}
      catch(error){finishWorker();const code=(error as {code?:string}).code;if(code==='WORKSPACE_WRITE_CONFLICT'||code==='WORKSPACE_METADATA_BUSY'){reject(error);return;}reject(new ImageWorkerDiagnosticError('Image worker spawn failed; original request was not dispatched.',{phase:'spawn',submission_state:'not_submitted',request_id:payload.request_id??null,provider:'external-image-workspace',workspace:this.workspace,reason:String(error)}));return;}
      let chunks: Buffer[]=[],bytes=0,stderr='',settled=false,exitCode:number|null=null,phase='worker_output';let reportedState:unknown,originalFailure:unknown;const stdoutHash=createHash('sha256');
      // Result queries keep the original write's recovery semantics; requestless
      // inspections have no scientific write or request ID to recover.
      const requestlessRead=['get','evidence','source_proof_info'].includes(payload.action);
      const hint=requestlessRead?'Read-only inspection; no scientific write or recovery request was submitted.':'Query image_result with original request_id='+String(payload.request_id??payload.query_request_id??'unknown')+'; do not automatically resubmit.';
      const diagnostic=(error:unknown,state='outcome_unknown',providerErrorCode?:string)=>new ImageWorkerDiagnosticError((error instanceof Error?error.message:String(error))+'. '+hint,{phase,preview_phase:payload._preview_phase??null,preview_dispatch_by_this_attempt:payload._preview_phase==='reserve'?'not_dispatched':'not_inferred',provider_reported_state:reportedState??null,submission_state:state,...(originalFailure?{original_failure:originalFailure}:{}),...(providerErrorCode?{provider_error_code:providerErrorCode}:{}),request_id:payload.request_id??payload.query_request_id??null,provider:'external-image-workspace',workspace:this.workspace,exit_code:exitCode,stdout_bytes:bytes,stdout_sha256:stdoutHash.copy().digest('hex'),stderr_tail:stderr.replace(/((?:token|secret|api[_-]?key|authorization)\s*[:=]\s*)\S+/gi,'$1[REDACTED]').slice(-1024)});
      const finish=<Value,>(fn: (value: Value)=>void,value: Value)=>{if(!settled){settled=true;fn(value);}};
      child!.stdout.on('data',chunk=>{bytes+=chunk.length;stdoutHash.update(chunk);if(bytes>4*1024*1024){try{child!.kill();}catch{}finish(reject,diagnostic('Image worker response exceeds 4 MiB'));}else chunks.push(chunk);});
      child!.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-4096);});
      child!.once('error',err=>{
        // An error can also mean kill failed while the child is still alive.
        // With no PID, spawn positively failed: release this nonce's provider
        // claim before returning not_submitted to another process. The local
        // drain still waits for close; errors on a live child retain its claim.
        if(!child!.pid)try{providerLease?.release();}catch{/* Failed cleanup stays closed until close retries it. */}
        phase='spawn';finish(reject,diagnostic(err,child!.pid?'outcome_unknown':'not_submitted'));
      });
      child!.stdin.on('error',err=>{phase='stdin';finish(reject,diagnostic(err));});
      child!.once('close',code=>{exitCode=code;finishWorker();if(settled)return;try{
        phase='response_decode';const decoded: unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const reply=decoded as Record<string,unknown>;phase='response_validation';if(reply.backend==='external-image-workspace'&&reply.request_id===(payload.request_id??payload.query_request_id))reportedState=reply.state;
        if(payload._preview_phase&&reply.ok===true&&reply.preview_admission){
          const a=reply.preview_admission as Record<string,unknown>;
          if(a.protocol!=='preview-admission-v1'||a.request_id!==payload.request_id||a.phase!==(payload._preview_phase==='abort'?'not_submitted':'reserved')||(a.phase==='reserved'&&(typeof a.ticket!=='string'||!/^[a-f0-9]{64}$/.test(a.ticket))))throw new Error('Invalid preview admission response');
          finish(resolve,{content:[{type:'text',text:JSON.stringify(a)}]});return;
        }
        if(detail==='compact'&&reply.ok===false&&reply.state==='projection_failed'){
          const original=reply.original_result as {tool?: unknown;arguments?: {request_id?: unknown}}|undefined;
          const full=reply.full_record as {tool?: unknown;arguments?: {object_id?: unknown}}|undefined;
          const issue=reply.projection_error as {code?: unknown;message?: unknown}|undefined;
          const identity=payload.action==='get'?reply.object_id===payload.object_id:reply.request_id===(payload.action==='result'?payload.query_request_id:payload.request_id);
          if(reply.backend!=='external-image-workspace'||reply.authoritative_record_state!=='completed'||reply.automatic_retry!==false||!identity||
             typeof reply.object_id!=='string'||!/^[a-f0-9]{32}$/.test(reply.object_id)||typeof reply.request_id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(reply.request_id)||
             original?.tool!=='image_result'||original.arguments?.request_id!==reply.request_id||full?.tool!=='image_info'||full.arguments?.object_id!==reply.object_id||
             issue?.code!=='EVIDENCE_BUDGET_EXCEEDED'||typeof issue.message!=='string'||Buffer.byteLength(JSON.stringify(reply))>16384)throw new Error('Invalid original scientific result identity in projection failure');
          finish(resolve,{isError:true,content:[{type:'text',text:JSON.stringify(reply,null,2)}]});return;
        }
        // A failed/incomplete composition remains an MCP error, but exposes its
        // bounded original child receipts for recovery without filesystem reads.
        if((code===0||code===1)&&reply.ok===false&&payload.action==='result'&&reply.partial_results){
          const partial=reply.partial_results as Record<string,unknown>;
          if(reply.request_id!==payload.query_request_id||partial.parent_request_id!==payload.query_request_id)throw new Error('Partial recovery returned a different original request');
          if(typeof partial!=='object'||Array.isArray(partial)||partial.automatic_retry!==false||
             !['unknown','failed'].includes(reply.state as string)||
             code===1&&reply.backend!=='external-image-workspace'||
             reply.backend!==undefined&&reply.backend!=='external-image-workspace')throw new Error('Invalid original partial recovery evidence');
          finish(resolve,{isError:true,content:[{type:'text',text:JSON.stringify(reply,null,2)}]});return;
        }
        const issue=reply.error as Record<string,unknown>|null;
        if(requestlessRead&&code===1&&reply.ok===false&&reply.state==='failed'&&reply.backend==='external-image-workspace'&&reply.request_id===null&&
           issue&&typeof issue==='object'&&!Array.isArray(issue)&&typeof issue.code==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(issue.code)&&typeof issue.message==='string'&&issue.message.length<=16384){
          reportedState='failed';finish(reject,diagnostic(new Error(issue.code+': '+issue.message),'read_only',issue.code));return;
        }
        if(payload.action==='result'&&code===1&&reply.ok===false&&reply.state==='failed'&&reply.backend==='external-image-workspace'&&reply.request_id===payload.query_request_id)originalFailure=reply.original_failure;
        if(code!==0||reply.ok!==true)throw new Error(((typeof reply.error==='object' ? `${(reply.error as Record<string,unknown>).code}: ${(reply.error as Record<string,unknown>).message}` : reply.error)||stderr||'Image operation failed') as string);
        const outcome=reply.result;if(!outcome||typeof outcome!=='object'||Array.isArray(outcome))throw new Error('Invalid image result');
        const result=outcome as Record<string,unknown>;
        if(result.backend!=='external-image-workspace'||result.state!=='completed')throw new Error('External image operation did not return a completed external result');
        if(detail==='compact'&&(result.evidence_format!=='image-evidence-summary-v1'||result.authoritative_record!==false||result.inline_image!==false||typeof result.manifest_sha256!=='string'||!/^[a-f0-9]{64}$/.test(result.manifest_sha256)))throw new Error('Image worker did not return a manifest-bound compact evidence projection');
        if(payload.action==='source_proof_info'){
          if(result.proof_object_id!==payload.proof_object_id||result.object_id!==payload.proof_object_id||!['verified','revoked','unavailable'].includes(String(result.status)))throw new Error('Image worker returned a different source proof identity or status');
        }else if(payload.action==='get'||payload.action==='evidence'){
          if(result.object_id!==payload.object_id)throw new Error('Image worker returned a different requested object identity');
        }else if(result.request_id!==(payload.action==='result'?payload.query_request_id:payload.request_id)){
          throw new Error('Image worker returned a different original request identity; '+hint);
        }
        if(payload.action==='result'){try{releaseCompletedImageWorkspaceWrite(this.workspace,payload.query_request_id);}catch{/* Read-only completion remains valid; a blocked claim still refuses new writes. */}}
        const checkedPng=(record:Record<string,unknown>):Buffer|null=>{
         if(!record.image_path||record.evidence_format==='image-evidence-summary-v1')return null;
          // Python resolves Windows 8.3 aliases to long paths. Canonicalize
          // both sides through the native filesystem before containment checks.
          const root=realpathSync.native(this.workspace),file=realpathSync.native(record.image_path as string),relative=path.relative(root,file);
          if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Image result escapes workspace');
          if(statSync(file).size>2*1024*1024)throw new Error('PNG exceeds 2 MiB inline budget');
          const png=readFileSync(file);
          if(!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Image result is not PNG');
          return png;
        };
        if(payload.action==='get'&&payload.include_frame_ancestry===true){const ancestry=readImageFrameAncestry(result.frame_ancestry,result);for(const ancestor of ancestry?.slice(1)??[])checkedPng(ancestor);}
        const content: ToolContent[]=[{type:'text',text:JSON.stringify(result,null,2)}],png=checkedPng(result);
        if(png)content.push({type:'image',data:png.toString('base64'),mimeType:'image/png'});
        finish(resolve,{content});
      }catch(err){finish(reject,diagnostic(err,reportedState==='not_submitted'?'not_submitted':reportedState==='failed'?'provider_reported_failure':'outcome_unknown'));}});
      child!.stdin.end(raw);
    }) as MutableImageWorkerPromise;
    waiting.workerDone=workerDone;waiting.requestStop=()=>child?.kill();return waiting;
  }
}

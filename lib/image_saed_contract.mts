import type {ArgumentSchema} from './runtime/schema.mjs';
import type {ToolDefinition} from './runtime/contracts.mjs';
import type {CompositionRecipe} from './image_provider_contracts.mjs';

const id:ArgumentSchema={type:'string',pattern:'^[a-f0-9]{32}$'};
const point:ArgumentSchema={type:'array',minItems:2,maxItems:2,items:{type:'number'}};
const sigma:ArgumentSchema={...point,items:{type:'number',minimum:0}};
const source:ArgumentSchema={type:'string',minLength:1,maxLength:2000};
const spot:ArgumentSchema={type:'object',additionalProperties:false,required:['id','xy'],properties:{
 id:{type:'string',minLength:1,maxLength:64},xy:point,sigma_px:{...sigma,type:['array','null']},
}};
const spots:ArgumentSchema={type:['string','array'],pattern:'^auto$',items:spot,minItems:1,maxItems:128,
 anyOf:[{type:'string',enum:['auto']},{type:'array',items:spot,minItems:1,maxItems:128}],
 description:'Automatic scalar diffraction spots, or explicit source-array pixel centres. Supplied points replace the selection; no silent truncation for indexing.',
};

export const saedTools:ToolDefinition[]=[{
 name:'image_saed',
 description:'Analyse one explicitly reciprocal scalar diffraction image without FFT or a native capture adapter. Reuse the existing spot detector and bounded FCC/BCC/P/HCP indexers with the saved independent signed calibration. Centre defaults to the saved declaration; an explicitly requested automatic centre remains a conditional candidate and never updates calibration. Save spot/d/angle tables, candidate HKLs/zones, unmatched evidence, overlay and source-bound report. Missing scale/centre or non-identifiable geometry retains NEEDS_REVIEW; compatibility is not phase identification. Indexing is opt-in with explicit models and 3..12 noncollinear reflections. Use image_info/image_result to read/recover and image_export to export; reads never rerun analysis.',
 inputSchema:{type:'object',additionalProperties:false,required:['object_id','source_text','request_id'],properties:{
  object_id:id,source_text:source,previous_result_id:id,
  request_id:{type:'string',pattern:'^[A-Za-z0-9_-]{1,64}$',description:'Save before submission. Query image_result with this original ID after timeout or cancellation; never replay an unknown write.'},
  center:{type:'object',additionalProperties:false,properties:{mode:{type:'string',enum:['stored','auto','explicit']},xy:point,sigma_px:sigma,source_text:source},required:['mode']},
  spots,
  detection:{type:'object',additionalProperties:false,properties:{
   max_spots:{type:'integer',minimum:2,maximum:32},min_distance:{type:'integer',minimum:1,maximum:64},
   threshold_rel:{type:'number',exclusiveMinimum:0,exclusiveMaximum:1},exclude_radius:{type:'number',minimum:0,maximum:4096},
   center_tolerance_px:{type:'number',exclusiveMinimum:0,maximum:8},
  }},
  indexing:{type:'object',additionalProperties:false,properties:{
   enabled:{type:'boolean',description:'Defaults to false. Enabled searches require an explicit finite model list and independently calibrated geometry.'},
   models:{type:'array',minItems:1,maxItems:4,items:{type:'string',enum:['FCC','BCC','P','HCP']}},
   max_index:{type:'integer',minimum:1,maximum:4},relative_tolerance:{type:'number',minimum:0.000001,maximum:0.15},
   angle_tolerance_deg:{type:'number',minimum:0.001,maximum:10},max_candidates:{type:'integer',minimum:1,maximum:100},
   max_unmatched:{type:'integer',minimum:0,maximum:9},c_over_a:{type:'number',minimum:0.5,maximum:4},
   c_over_a_candidates:{type:'array',minItems:1,maxItems:13,items:{type:'number',minimum:0.5,maximum:4}},
  }},
 }},
}];

export const saedActions={image_saed:'saed'};
export const saedRecipes:Record<string,CompositionRecipe>={image_saed:{
 inputs:['Immutable explicitly reciprocal scalar image and its active/withdrawn signed calibration','Explicit centre policy, automatic or source-pixel spot selection, optional finite indexing models'],
 outputs:['Immutable source/calibration-bound SAED report, CSV geometry and display-only overlay','Conditional HKL/zone candidates or NEEDS_REVIEW, with original-request recovery'],
 kind:'diffraction-analysis-write',
 gates:['No native capture, source mutation, FFT conversion or candidate-derived experimental calibration','Automatic centre is conditional; absent uncertainty remains unknown; no chemical phase assertion','Existing bounded indexers and input qualification are preserved'],
 budgets:['At most32 automatic spots or128 supplied measurements; indexing3..12 noncollinear vectors','Existing source-array bounds and original request identity; result reads/exports do not rerun algorithms'],
}};

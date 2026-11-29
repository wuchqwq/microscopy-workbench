import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installSidebarControls} from '../ui/image-panel/sidebar-controls.mjs';
import {installDesktopCanvasLayout} from '../ui/image-panel/desktop-canvas-layout.mjs';

function harness(environment={innerWidth:1280}){
 const attributes=new Map(),classes=new Set(),styles=new Map();
 function element(text=''){
  return {textContent:text,title:'',attrs:new Map(),setAttribute(k,v){this.attrs.set(k,v)},setPointerCapture(){}};
 }
 const elements=new Map([
  ['toggle-sidebar',element()],['sidebar-resizer',element()],
  ['open-input-context',element('来源与模态…')],['gpa-entry',element('做 GPA…')],
  ['calibration-entry',element('图像标定')],['column-candidate-entry',element('找柱候选')],
  ['open-results',element('数据结果')],['stem-canvas-target',element('设为目标')],
  ['roi-statistics',element('ROI 统计')],['line-profile',element('强度剖面')],
  ['apply-roi',element('局部查看')],['open-science-parameters',element('分析参数…')],
 ]);
 const body={style:{setProperty(k,v){styles.set(k,v)}},setAttribute(k,v){attributes.set(k,v)},classList:{toggle(k,on){on?classes.add(k):classes.delete(k)}}};
 const document={body,getElementById(id){return elements.get(id)??null}};
 installSidebarControls(document,environment);
 return {elements,classes,styles};
}

function sidebarMarkup(html){
 const match=html.match(/<nav\b[^>]*class="[^"]*\bworkbench-sidebar\b[^"]*"[^>]*>[\s\S]*?<\/nav>/);
 assert.ok(match,'sidebar navigation remains present');
 return match[0];
}

test('sidebar width, collapse, keyboard and pointer resizing remain layout-only',()=>{
 const {elements,classes,styles}=harness();
 const toggle=elements.get('toggle-sidebar'),resizer=elements.get('sidebar-resizer');
 assert.equal(styles.get('--tools'),'172px');
 assert.equal(toggle.attrs.get('aria-expanded'),'true');
 assert.equal(toggle.attrs.get('aria-label'),'折叠工具栏');
 assert.equal(toggle.title,'折叠为图标栏');
 toggle.onclick();
 assert.equal(styles.get('--tools'),'46px');
 assert.equal(toggle.attrs.get('aria-expanded'),'false');
 assert.equal(toggle.attrs.get('aria-label'),'展开工具栏');
 assert.equal(toggle.title,'展开工具名称');
 assert.equal(resizer.attrs.get('aria-valuetext'),'图标栏');
 assert.equal(classes.has('sidebar-collapsed'),true);
 toggle.onclick();
 assert.equal(styles.get('--tools'),'172px');
 const key=key=>resizer.onkeydown({key,preventDefault(){}});
 key('ArrowLeft'); assert.equal(styles.get('--tools'),'160px');
 key('ArrowLeft'); assert.equal(styles.get('--tools'),'152px');
 key('Home'); assert.equal(styles.get('--tools'),'46px');
 key('End'); assert.equal(styles.get('--tools'),'152px');
 resizer.onpointerdown({button:0,pointerId:4,clientX:100,preventDefault(){}});
 resizer.onpointermove({pointerId:4,clientX:500});
 assert.equal(styles.get('--tools'),'280px');
 resizer.onpointerup();
});

test('compact research commands have accessible names and identifying icons',()=>{
 const {elements}=harness();
 for(const id of ['open-input-context','gpa-entry','calibration-entry','column-candidate-entry','open-results','stem-canvas-target','roi-statistics','line-profile','apply-roi','open-science-parameters']){
  const el=elements.get(id);
  assert.ok(el.attrs.get('data-command-icon'),id);
  assert.equal(el.attrs.get('aria-label'),el.textContent,id);
  assert.ok(el.title,id);
 }
});

test('research tools are disclosed without hiding primary result entries',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');
 const group=html.slice(html.indexOf('<section class="sidebar-group sidebar-research">'),html.indexOf('<section class="sidebar-group sidebar-view">'));
 const more=group.indexOf('<details id="sidebar-more"');
 assert.ok(more>0);
 for(const id of ['open-cif-candidates','open-results'])assert.ok(group.indexOf(`id="${id}"`)<more,id);
 for(const id of ['open-input-context','gpa-entry','open-research-continuation','stem-canvas-controls','open-local-question'])assert.ok(group.indexOf(`id="${id}"`)>more,id);
});

test('responsive widths stay in sync and stop auto-changing after a manual choice',()=>{
 const listeners=new Map(),environment={innerWidth:700,addEventListener(name,callback){listeners.set(name,callback)}};
 const {elements,styles}=harness(environment);
 assert.equal(styles.get('--tools'),'46px');
 environment.innerWidth=720;listeners.get('resize')();assert.equal(styles.get('--tools'),'46px');
 environment.innerWidth=761;listeners.get('resize')();assert.equal(styles.get('--tools'),'152px');
 environment.innerWidth=800;listeners.get('resize')();assert.equal(styles.get('--tools'),'152px');
 environment.innerWidth=850;listeners.get('resize')();assert.equal(styles.get('--tools'),'152px');
 environment.innerWidth=1000;listeners.get('resize')();assert.equal(styles.get('--tools'),'172px');
 environment.innerWidth=700;listeners.get('resize')();assert.equal(styles.get('--tools'),'46px');
 elements.get('toggle-sidebar').onclick();
 assert.equal(styles.get('--tools'),'152px');
 environment.innerWidth=1000;listeners.get('resize')();
 environment.innerWidth=700;listeners.get('resize')();
 assert.equal(styles.get('--tools'),'152px');
});

test('stable sidebar buttons retain their IDs and baseline disabled states',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');
 const sidebar=sidebarMarkup(html);
 const expectedDisabled=new Set(['delete-roi','compare-fft-source','agent-continue']);
 const expectedIds=[
  'toggle-sidebar','desktop-scan-position','desktop-tools-toggle','fit','apply-roi','add-roi','select-roi','delete-roi',
  'compare-fft-source','fft','live-fft','roi-statistics','view-statistics','line-profile','column-candidate-entry',
  'open-science-parameters','length-tool-entry','angle-tool-entry','calibration-entry','diffraction-tool-entry',
  'open-cif-candidates','open-results','open-input-context','gpa-entry','open-research-continuation',
  'stem-canvas-rectangle','stem-canvas-point','stem-canvas-target','stem-canvas-reference','stem-canvas-expected',
  'stem-canvas-clear','open-local-question','toggle-properties','toggle-settings','agent-continue','share'
 ];
 const tags=new Map();
 for(const match of sidebar.matchAll(/<button\b[^>]*\bid="([^"]+)"[^>]*>/g))tags.set(match[1],match[0]);
 for(const id of expectedIds){
  const tag=tags.get(id);
  assert.ok(tag,`sidebar button #${id} remains present`);
  assert.equal(/\bdisabled(?:\s|=|>)/.test(tag),expectedDisabled.has(id),`#${id} disabled baseline`);
 }
});

test('sidebar buttons retain a usable accessible name and visible label text',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');
 const sidebar=sidebarMarkup(html);
 for(const match of sidebar.matchAll(/<button\b([^>]*)\bid="([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g)){
  const [,before,id,after,body]=match;
  const attributes=before+after;
  const visible=body.replace(/<svg[\s\S]*?<\/svg>/g,'').replace(/<[^>]+>/g,'').replace(/&[^;]+;/g,' ').trim();
  const explicitName=(attributes.match(/\baria-label="([^"]+)"/)||[])[1];
  const accessible=explicitName||visible;
  assert.ok(accessible,`#${id} has an accessible name`);
  assert.ok(visible||explicitName,`#${id} retains necessary visible text or an explicit accessible name`);
 }
});

test('primary sidebar commands use line icons, retain labels, and ship useful hover descriptions',()=>{
 const html=readFileSync(new URL('../ui/image-panel/index.html',import.meta.url),'utf8');
 const sidebar=sidebarMarkup(html);
 const ids=['fft','live-fft','roi-statistics','view-statistics','line-profile','column-candidate-entry',
  'length-tool-entry','angle-tool-entry','calibration-entry','diffraction-tool-entry','open-cif-candidates',
  'open-results','apply-roi','open-science-parameters','open-input-context','gpa-entry',
  'open-research-continuation','open-local-question'];
 for(const id of ids){
  const button=sidebar.match(new RegExp(`<button\\b(?=[^>]*\\bid="${id}")[^>]*>([\\s\\S]*?)<\\/button>`));
  assert.ok(button,`#${id} exists`);
  assert.match(button[0],/title="[^"]{12,}"/,`#${id} has a descriptive tooltip`);
  assert.match(button[1],/<svg\b[^>]*aria-hidden="true"/,`#${id} uses a decorative SVG icon`);
  assert.match(button[1],/<span>[^<]+<\/span>/,`#${id} keeps a visible text label`);
 }
});

test('collapsed rail hides labels and uses a single readable column for science commands',()=>{
 const css=readFileSync(new URL('../ui/image-panel/style.css',import.meta.url),'utf8');
 assert.match(css,/body:not\(\.desktop-canvas-layout\) \.workbench-sidebar \.science-commands,[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/body\.sidebar-collapsed:not\(\.desktop-canvas-layout\)[\s\S]*?\.workbench-sidebar \.tool-button>span,[\s\S]*?display:none/);
 assert.match(css,/body\.sidebar-collapsed:not\(\.desktop-canvas-layout\)[\s\S]*?\.workbench-sidebar #canvas-context,[\s\S]*?display:none/);
});

test('disabled sidebar commands stay readable in both themes',()=>{
 const css=readFileSync(new URL('../ui/image-panel/style.css',import.meta.url),'utf8');
 const dark=css.match(/body\s*\{[^}]*--muted:\s*(#[0-9a-f]{6})[^}]*--chrome-sidebar:\s*(#[0-9a-f]{6})[^}]*\}/i);
 const light=css.match(/body\[data-theme=light\]\s*\{[^}]*--muted:\s*(#[0-9a-f]{6})[^}]*--chrome-sidebar:\s*(#[0-9a-f]{6})[^}]*\}/i);
 assert.ok(dark,'dark theme defines sidebar and muted text colors');
 assert.ok(light,'light theme defines sidebar and muted text colors');
 const disabled=css.match(/body:not\(\.desktop-canvas-layout\) \.workbench-sidebar button:disabled\{([^}]*)\}/);
 assert.ok(disabled,'sidebar disabled commands have an explicit visual state');
 assert.match(disabled[1],/opacity\s*:\s*1(?:;|\s)/,'disabled state does not fade its text');
 assert.match(disabled[1],/color\s*:\s*var\(--muted\)/,'disabled state uses the contrast-checked muted token');
 assert.match(disabled[1],/filter\s*:\s*none(?:;|\s)/,'disabled state does not wash out its text');
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
 const luminance=hex=>rgb(hex).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const ratio=(foreground,background)=>{
  const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
  return (values[0]+.05)/(values[1]+.05);
 };
 for(const [,muted,sidebar] of [dark,light])assert.ok(ratio(muted,sidebar)>=4.5,`${muted} on ${sidebar} has at least 4.5:1 contrast`);
});

test('icon controls show useful hover details without losing accessible names',()=>{
 const {elements}=harness();
 for(const id of ['open-input-context','gpa-entry','calibration-entry','column-candidate-entry','open-results','stem-canvas-target','roi-statistics','line-profile','apply-roi','open-science-parameters']){
  const el=elements.get(id);
  assert.ok(el.attrs.get('data-command-icon'),id+' has an icon');
  assert.equal(el.attrs.get('aria-label'),el.textContent,id+' keeps its readable name');
  assert.ok(el.title.length>el.textContent.length+8,id+' exposes a useful hover description');
  assert.notEqual(el.title,el.textContent,id+' does not rely on a generic one-word tooltip');
 }
});

test('desktop opens research controls with the existing one-step tools disclosure',()=>{
 const elements=new Map();
 const element=(id='')=>({id,open:false,hidden:true,children:[],attrs:new Map(),append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attrs.set(k,v)}});
 for(const id of ['desktop-toolstrip','desktop-workflow-groups','desktop-tools-toggle','desktop-canvas-tools','desktop-quick-actions','sidebar-more','desktop-scale','fft','gpa-entry','compare-fft-source','calibration-entry','diffraction-tool-entry','open-cif-candidates','toggle-properties','open-results'])elements.set(id,element(id));
 const palette=element('palette'),zoom=element('zoom'),group=element('research-group'),caption=element('caption');
 const sidebar={querySelector(selector){return selector==='.selection-palette'?palette:zoom},querySelectorAll(){return [group]}};
 const document={body:{classList:{add(){}}},getElementById(id){return elements.get(id)},querySelector(selector){return selector==='.workbench-sidebar'?sidebar:caption}};
 installDesktopCanvasLayout(document);
 assert.equal(elements.get('sidebar-more').open,true);
 assert.equal(elements.get('desktop-workflow-groups').hidden,true);
 elements.get('desktop-tools-toggle').onclick();
 assert.equal(elements.get('desktop-workflow-groups').hidden,false);
 assert.equal(elements.get('desktop-tools-toggle').attrs.get('aria-expanded'),'true');
 assert.ok(elements.get('desktop-workflow-groups').children.includes(group));
});

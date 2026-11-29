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
 for(const id of ['open-input-context','gpa-entry','calibration-entry','column-candidate-entry','open-results','stem-canvas-target']){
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

test('narrow viewports start collapsed and resize automatically until the user chooses',()=>{
 const listeners=new Map(),environment={innerWidth:700,addEventListener(name,callback){listeners.set(name,callback)}};
 const {elements,styles}=harness(environment);
 assert.equal(styles.get('--tools'),'46px');
 environment.innerWidth=1000;listeners.get('resize')();
 assert.equal(styles.get('--tools'),'172px');
 environment.innerWidth=700;listeners.get('resize')();
 assert.equal(styles.get('--tools'),'46px');
 elements.get('toggle-sidebar').onclick();
 assert.equal(styles.get('--tools'),'172px');
 environment.innerWidth=1000;listeners.get('resize')();
 environment.innerWidth=700;listeners.get('resize')();
 assert.equal(styles.get('--tools'),'172px');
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

test('icon controls show useful hover details without losing accessible names',()=>{
 const {elements}=harness();
 for(const id of ['open-input-context','gpa-entry','calibration-entry','column-candidate-entry','open-results','stem-canvas-target']){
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

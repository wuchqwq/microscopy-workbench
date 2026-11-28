import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installThemeControls} from '../ui/image-panel/sidebar-controls.mjs';

function harness({saved=null,dark=true,storageError=false}={}){
 const bodyAttributes=new Map(),buttonAttributes=new Map(),writes=[],listeners=new Map();
 const button={setAttribute(k,v){buttonAttributes.set(k,v)},onclick:null};
 const document={body:{setAttribute(k,v){bodyAttributes.set(k,v)}},getElementById(id){return id==='toggle-theme'?button:null}};
 const media={matches:dark,addEventListener(type,fn){listeners.set(type,fn)}};
 const environment={localStorage:{getItem(){if(storageError)throw Error('unavailable');return saved},setItem(k,v){if(storageError)throw Error('unavailable');writes.push([k,v])}},matchMedia(){return media}};
 installThemeControls(document,environment);
 return {button,bodyAttributes,buttonAttributes,writes,listeners,document,environment};
}
test('system preference initializes the interface; toggling saves an accessible next action',()=>{
 const h=harness({dark:false});
 assert.equal(h.bodyAttributes.get('data-theme'),'light');
 assert.match(h.buttonAttributes.get('aria-label'),/深色/);
 h.button.onclick();
 assert.equal(h.bodyAttributes.get('data-theme'),'dark');
 assert.match(h.buttonAttributes.get('title'),/不改变图像/);
 assert.deepEqual(h.writes,[['microscopy-workbench-theme','dark']]);
 h.listeners.get('change')({matches:false});
 assert.equal(h.bodyAttributes.get('data-theme'),'dark','explicit choice is not overridden by system changes');
});
test('saved preference wins on reload; invalid preferences follow system changes',()=>{
 assert.equal(harness({saved:'light',dark:true}).bodyAttributes.get('data-theme'),'light');
 const h=harness({saved:'invalid',dark:true});
 h.listeners.get('change')({matches:false});
 assert.equal(h.bodyAttributes.get('data-theme'),'light');
});
test('theme remains usable when storage is blocked, and missing switch does not throw',()=>{
 const h=harness({storageError:true});h.button.onclick();
 assert.equal(h.bodyAttributes.get('data-theme'),'light');
 assert.doesNotThrow(()=>installThemeControls({getElementById(){return null}},{}));
});
function luminance(hex){
 const components=hex.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);
 return components[0]*0.2126+components[1]*0.7152+components[2]*0.0722;
}
function contrast(a,b){const [lo,hi]=[luminance(a),luminance(b)].sort((a,b)=>a-b);return (hi+0.05)/(lo+0.05)}
test('key text and control palette pairs meet 4.5:1 contrast in both themes',()=>{
 const css=readFileSync(new URL('../ui/image-panel/style.css',import.meta.url),'utf8');
 const section=css.slice(css.indexOf('/* Theme the instrument chrome only:'));
 const dark=section.match(/body \{([\s\S]*?)\n\}/)[1],light=section.match(/body\[data-theme=light\] \{([\s\S]*?)\n\}/)[1];
 for(const [name,block] of [['dark',dark],['light',light]]){
  const color=key=>{const match=block.match(new RegExp(`--${key}:\\s*(#[0-9a-f]{6})\\b`,'i'));assert.ok(match,`${name} ${key}`);return match[1]};
  for(const [fg,bg] of [['text','surface'],['text','chrome-sidebar'],['muted','chrome-footer'],['chrome-label','chrome-sidebar'],['chrome-strong','chrome-active'],['chrome-primary-text','chrome-primary']])
   assert.ok(contrast(color(fg),color(bg))>=4.5,`${name} ${fg} on ${bg}: ${contrast(color(fg),color(bg)).toFixed(2)}`);
 }
});

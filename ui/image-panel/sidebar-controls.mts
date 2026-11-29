import type {BrowserDocument} from './browser-ports.mjs';
// Layout preference only. No source, selection, science or saved-result mutation.
interface SidebarEnvironment {innerWidth?:number;addEventListener?:(name:string,listener:()=>void)=>void;}
export function installSidebarControls(document:BrowserDocument,environment:SidebarEnvironment=globalThis as typeof globalThis & SidebarEnvironment){
 const toggle=document.getElementById('toggle-sidebar'),resizer=document.getElementById('sidebar-resizer');if(!toggle||!resizer)return;
 const initialWidth=environment.innerWidth??Infinity;let width=initialWidth<=900?152:172,collapsed=initialWidth<=760,automatic=true,drag:{pointer:number;x:number;width:number}|null=null;
 const apply=()=>{const value=collapsed?46:width;const style=document.body.style as unknown as {setProperty?:(key:string,value:string)=>void};if(style.setProperty)style.setProperty('--tools',value+'px');else document.body.setAttribute('style','--tools:'+value+'px');document.body.classList.toggle('sidebar-collapsed',collapsed);toggle.textContent=collapsed?'›':'‹';toggle.setAttribute('aria-expanded',String(!collapsed));toggle.setAttribute('aria-label',collapsed?'展开工具栏':'折叠工具栏');toggle.title=collapsed?'展开工具名称':'折叠为图标栏';resizer.setAttribute('aria-valuenow',String(value));resizer.setAttribute('aria-valuetext',collapsed?'图标栏':value+' 像素');};
 toggle.onclick=()=>{automatic=false;collapsed=!collapsed;apply();};
 resizer.onpointerdown=event=>{if(event.button!==0)return;event.preventDefault();automatic=false;collapsed=false;drag={pointer:event.pointerId,x:event.clientX,width};resizer.setPointerCapture(event.pointerId);apply();};
 resizer.onpointermove=event=>{if(!drag||drag.pointer!==event.pointerId)return;width=Math.max(152,Math.min(280,drag.width+event.clientX-drag.x));apply();};
 resizer.onpointerup=resizer.onpointercancel=()=>{drag=null;};
 resizer.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();automatic=false;if(event.key==='Home')collapsed=true;else if(event.key==='End')collapsed=false;else{collapsed=false;width=Math.max(152,Math.min(280,width+(event.key==='ArrowRight'?12:-12)));}apply();};
 const icons:Record<string,string>={'open-cif-candidates':'CIF',fft:'FFT','live-fft':'◉','roi-statistics':'Σ','view-statistics':'▤','line-profile':'∿',measure:'↔','known-length-entry':'↔','open-results':'▤','open-science-parameters':'⚙','apply-roi':'◩','measure-angle':'∠','set-diffraction-center':'⊕','length-tool-entry':'↔','angle-tool-entry':'∠','diffraction-tool-entry':'⊕','calibration-entry':'⊞','column-candidate-entry':'✣','open-input-context':'ⓘ','gpa-entry':'∇','open-research-continuation':'↻','open-local-question':'?','compare-fft-source':'⇄','stem-canvas-rectangle':'□','stem-canvas-point':'•','stem-canvas-target':'◎','stem-canvas-reference':'△','stem-canvas-expected':'✦','stem-canvas-clear':'×'};
 const help:Record<string,string>={
  'open-cif-candidates':'导入 1–3 个 CIF 并关联已保存的衍射反射；只作候选比较，不会自动识别物相。',
  fft:'对当前实空间选区计算 FFT，并保存为独立结果视图；不会覆盖源图。',
  'live-fft':'开启或关闭实时 FFT 预览；ROI 移动或缩放停顿后更新，不覆盖固定结果。',
  'roi-statistics':'计算当前选定 ROI 的原数组统计并保存结果；不改写原图。',
  'view-statistics':'统计当前保存空间图的完整源像素范围；不需要先画 ROI。',
  'line-profile':'在图像上画线，读取原数组强度剖面；未标定时单位未知。',
  measure:'按当前选择的测量工具，在图像上创建长度或角度测量。',
  'known-length-entry':'用图像中的已知标尺建立像素到物理距离的标定；需核对标尺来源。',
  'open-results':'打开数据与测量面板，查看测量、ROI 统计和剖面；不会自动重算。',
  'open-science-parameters':'查看或调整 FFT 与候选检测参数；此入口本身不会运行分析。',
  'apply-roi':'按当前选区更新查看视图；保留原图和已保存结果。',
  'measure-angle':'开启角度测量：依次点击顶点 O、第一边 A、第二边 B。',
  'set-diffraction-center':'在当前衍射图上设置中心；核对位置后再进行距离或角度测量。',
  'length-tool-entry':'开启长度测量：在图像上拖出一条线；物理单位取自有效标定。',
  'angle-tool-entry':'开启角度测量：依次点击顶点 O、第一边 A、第二边 B。',
  'diffraction-tool-entry':'打开衍射测量：核对倒易标尺和中心，再测反射距离与夹角。',
  'calibration-entry':'打开图像标定：沿已知标尺画线，填写真实长度并核对后应用。',
  'column-candidate-entry':'从清晰 HAADF 源图 ROI 中找局部亮峰候选；仍需人工修正，不自动判定原子柱。',
  'open-input-context':'查看图像来源与模态信息；先核实来源，再解释科学结果。',
  'gpa-entry':'打开 GPA 工作流；检查实空间输入、ROI 和标定后再开始分析。',
  'open-research-continuation':'查看有限研究接续状态和下一步；不会自动调用模型或发送图像。',
  'open-local-question':'记录本地研究问题；保存前不会发送内容或调用模型。',
  'compare-fft-source':'切换到准确历史输入并整理已有 FFT 窗口；不重新计算 FFT。',
  'stem-canvas-rectangle':'在原图上绘制矩形，供 STEM 画布角色标记使用。',
  'stem-canvas-point':'在原图上点选位置，供 STEM 画布角色标记使用。',
  'stem-canvas-target':'将当前选区标记为 STEM 目标位置。',
  'stem-canvas-reference':'将当前选区加入 STEM 参考位置。',
  'stem-canvas-expected':'将当前选区标记为 STEM 预期位置。',
  'stem-canvas-clear':'清除 STEM 画布角色标记；不会删除图像或研究结果。',
 };
 for(const [id,icon]of Object.entries(icons)){const el=document.getElementById(id);if(!el)continue;const label=el.textContent?.trim()||id;el.setAttribute('data-command-icon',icon);el.setAttribute('aria-label',label);if(help[id])el.title=help[id];else if(!el.title)el.title=label;}
 environment.addEventListener?.('resize',()=>{if(!automatic)return;const viewport=environment.innerWidth??Infinity;collapsed=viewport<=760;width=viewport<=900?152:172;apply();});
 apply();
}

type Theme = 'light' | 'dark';
interface ThemeEnvironment {
 localStorage?:{getItem(key:string):string|null;setItem(key:string,value:string):void};
 matchMedia?:(query:string)=>{matches:boolean;addEventListener?:(type:'change',listener:(event:{matches:boolean})=>void)=>void};
}
const storageKey='microscopy-workbench-theme';

// Chrome only: never touch the canvas, display-tone state, or scientific data.
export function installThemeControls(document:BrowserDocument,environment:ThemeEnvironment=globalThis as typeof globalThis & ThemeEnvironment){
 const button=document.getElementById('toggle-theme');
 if(!button)return;
 let saved:Theme|null=null;
 try{const value=environment.localStorage?.getItem(storageKey);if(value==='light'||value==='dark')saved=value;}catch{/* Storage may be disabled; the switch still works for this session. */}
 let media:ReturnType<NonNullable<ThemeEnvironment['matchMedia']>>|undefined;
 try{media=environment.matchMedia?.('(prefers-color-scheme: dark)');}catch{/* Default to dark when the environment has no media query support. */}
 let theme:Theme=saved??(media?(media.matches?'dark':'light'):'dark');
 const apply=()=>{
  document.body.setAttribute('data-theme',theme);
  const next=theme==='dark'?'浅色':'深色';
  button.setAttribute('aria-label',`切换到${next}主题`);
  button.setAttribute('title',`切换到${next}主题（仅改变界面，不改变图像）`);
 };
 apply();
 button.onclick=()=>{theme=theme==='dark'?'light':'dark';saved=theme;apply();try{environment.localStorage?.setItem(storageKey,theme);}catch{/* Keep the current session usable without storage. */}};
 media?.addEventListener?.('change',event=>{if(!saved){theme=event.matches?'dark':'light';apply();}});
}

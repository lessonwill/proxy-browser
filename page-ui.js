function savePanel(){
  tools('网页另存为',...['HTMLComplete','HTMLOnly','MHTML'].map((type,i)=>commit(['完整网页','仅 HTML','网页归档 MHTML'][i],()=>call('save-page',type))));
}
function printPanel(){
  const size=options(['A4','A3','A5','Letter','Legal'].map(s=>[s,s])),horizontal=input('checkbox'),bg=input('checkbox',true),margin=input('number',12),scale=input('number',100),range=input('text','','全部，例如 1-3,5');
  const output=op=>call('print-document',{op,size:size.value,horizontal:horizontal.checked,bg:bg.checked,margin:margin.value,scale:scale.value,range:range.value});
  tools('打印与导出',field('纸张',size),field('横向',horizontal),field('背景图形',bg),field('边距 (mm)',margin),field('比例 (%)',scale),field('页码',range),
    cmd('预览并打印',()=>output('preview')),commit('保存为 PDF',()=>output('pdf')),commit('系统打印对话框',()=>call('native-print')));
}
async function readPage(type){
  const raw=await call('read-content',type);
  const text=['reader','source'].includes(type)?raw:new DOMParser().parseFromString(raw,'text/html').body.textContent;
  tools(type==='source'?'网页源代码':'阅读模式',node('pre',text,'reading'));
}
async function takeShot(type){dismissBubble();await api.overlay(false);return call('capture',type);}
async function cropShot(){
  const img=node('img'),rect=node('div'),box=node('div',null,'snip');
  img.src=await takeShot('area');img.draggable=false;
  box.append(img,rect);tools('拖动选择截图区域',box);
  let from;
  function position(e){const b=img.getBoundingClientRect();return [Math.min(1,Math.max(0,(e.clientX-b.left)/b.width)),Math.min(1,Math.max(0,(e.clientY-b.top)/b.height))];}
  const region=e=>{const [x,y]=position(e);return {x:Math.min(x,from[0]),y:Math.min(y,from[1]),width:Math.abs(x-from[0]),height:Math.abs(y-from[1])};};
  box.onpointerdown=e=>{from=position(e);box.setPointerCapture(e.pointerId);};
  box.onpointermove=e=>{if(from){const r=region(e);Object.assign(rect.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.width*100+'%',height:r.height*100+'%'});}};
  box.onpointerup=e=>{if(from){act(call('crop',region(e)));from=null;dismissBubble();}};
}
async function pagePanel(){
  const data=await call('page-options');
  const ua=input('text',data.ua),interval=input('number',data.interval),encoding=options(['gb18030','big5','shift_jis','windows-1252','utf-8'].map(x=>[x,x]));
  tools('网页工具',cmd('网页另存为…',savePanel),cmd('打印与 PDF…',printPanel),
    commit('截取可见区域',()=>takeShot('visible')),cmd('区域截图',cropShot),commit('整页长截图',()=>takeShot('full')),
    cmd('阅读模式',()=>readPage('reader')),cmd('查看源代码',()=>readPage('source')),commit('Google 翻译…',()=>call('translate')),commit('视频画中画',()=>call('pip')),
    field('重新按指定编码读取正文',encoding),cmd('按编码阅读',()=>readPage(encoding.value)),
    field('此标签的 User-Agent，留空恢复默认',ua),field('自动刷新秒数，至少 5 秒，0 关闭',interval),
    commit('应用',()=>call('page-options',{ua:ua.value,interval:interval.value,reload:ua.value!==data.ua})),node('p','按住右键拖动，向左后退，向右前进，向上刷新，向下关闭。','hint'));
}
window.addEventListener('DOMContentLoaded',()=>{$('address').oncontextmenu=e=>{e.preventDefault();act(call('address-menu'));};});

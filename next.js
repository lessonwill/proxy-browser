const call=(name,value)=>api.action(name,value);
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const iconButton=(key,title,onclick)=>{const b=button('',title,onclick);b.setAttribute('aria-label',title);b.append(glyph(key));return b;};
function input(type,value,placeholder){
  const el=node('input');el.type=type;if(type==='checkbox')el.checked=!!value;else el.value=value??'';
  if(placeholder){el.placeholder=placeholder;el.setAttribute('aria-label',placeholder);}return el;
}
function field(title,control){const label=node('label',title);label.append(control);return label;}
function options(list,value){const el=node('select');for(const [key,title] of list)el.append(new Option(title,key));if(value!=null)el.value=value;return el;}
function tools(title,...children){
  dismissBubble();cancelHint();$('tools').replaceChildren(...children);
  act(bubble($('tools'),title));$('tools').querySelector('input:not([type=checkbox])')?.focus();
}
function commit(label,fn){return button(label,label,()=>act(Promise.resolve().then(fn).then(dismissBubble)),'primary');}
let hintTimer,hovered;
function cancelHint(){clearTimeout(hintTimer);hovered=null;act(call('hint',null));}
function enhanceTab(tab,row,select,group){
  if(group)row.style.borderBottom='3px solid '+group.color;
  row.classList.toggle('loading',!!tab.loading);
  row.onmouseenter=()=>{
    cancelHint();hovered=tab.id;
    hintTimer=setTimeout(async()=>{
      const image=await call('preview',tab.id);
      if(hovered===tab.id&&row.isConnected&&!popupNode)act(call('hint',{title:tab.title,host:[tab.tabProxy?.name,tab.url?new URL(tab.url).host:''].filter(Boolean).join(' · '),image,x:row.getBoundingClientRect().left}));
    },480);
  };
  row.onmouseleave=row.onmousedown=cancelHint;
}
function editGroup({id,group}){
  const current=browser.groups[group],name=input('text',current?.name||'新组','组名'),color=input('color',current?.color||'#1767b1');
  tools('标签页组',field('名称',name),field('颜色',color),commit('保存',()=>call('group',{id,group,name:name.value,color:color.value})));name.select();
}
function tabSearch(){
  const q=input('search','','搜索打开和最近关闭的标签页'),list=node('div');
  function refresh(){
    list.replaceChildren();
    for(const [section,items] of [['已打开',browser.tabs],['最近关闭',browser.closedTabs]]){
      list.append(node('h4',section));
      for(const t of items.filter(t=>(t.title+' '+t.url).toLowerCase().includes(q.value.toLowerCase()))){
        const link=button((t.identity?t.identity.name+' · ':'')+(t.title||t.url),t.url,()=>{dismissBubble();act(section==='已打开'?api.activateTab(t.id):call('reopen',t.id));},'choice');
        if(t.url&&!t.internal)link.translate=false;
        link.append(node('small',t.url));list.append(link);
      }
    }
  }
  q.oninput=refresh;q.onkeydown=e=>{if(e.key==='Enter')list.querySelector('button')?.click();};refresh();tools('搜索标签页',q,list);
}
function bookmarkDrop(el,target){
  el.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-bookmark'))e.preventDefault();};
  el.ondrop=e=>{const id=e.dataTransfer.getData('application/x-bookmark');if(id){e.preventDefault();act(call('bookmark-move',{id,...target}));}};
}
function bookmarkDrag(el,item){
  bookmarkIdentity(el,item);
  el.draggable=true;el.ondragstart=e=>e.dataTransfer.setData('application/x-bookmark',item.id);bookmarkDrop(el,{to:item.id});
}
function bookmarkLink(item,cls='choice'){
  const link=button(item.title,item.url,e=>{dismissBubble();act(e.ctrlKey||e.metaKey?api.newTab(item.url):api.navigate(item.url));},cls);link.translate=false;
  if(item.icon){const img=node('img');img.src=item.icon;img.alt='';link.prepend(img);}else link.prepend(glyph('globe'));
  link.onauxclick=e=>{if(e.button===1)act(api.newTab(item.url));};bookmarkDrag(link,item);return link;
}
function quickLinks(){
  const bar=$('quick-bar'),folders=new Map();bar.replaceChildren();
  for(const item of browser.bookmarks.filter(b=>b.pinned)){
    if(!item.folder){bar.append(bookmarkLink(item,'quick-link'));continue;}
    const root=item.folder.split('/')[0];
    if(!folders.has(root)){
      const items=[];folders.set(root,items);
      const folder=button(root,root,()=>tools(root,...items.map(i=>bookmarkLink(i))),'quick-link');
      folder.oncontextmenu=folderContext(root);folder.prepend(glyph('folder'));bookmarkDrop(folder,{folder:root});bar.append(folder);
    }
    folders.get(root).push(item);
  }
  if(!bar.childElementCount)bar.append(button('添加常用网页','添加常用网页',()=>act(editBookmark()),'quick-empty'));
  requestAnimationFrame(fitBar);
}
function fitBar(){
  const bar=$('quick-bar'),more=$('overflow');
  if(!bar.clientWidth)return;
  const links=[...bar.children];links.forEach(b=>b.hidden=false);
  const needed=links.reduce((n,b)=>n+b.offsetWidth+5,0)-5;
  more.hidden=needed<=bar.clientWidth+(more.hidden?0:more.offsetWidth+8);
  let end=0;const extra=[];
  for(const b of links){end+=b.offsetWidth+5;if(end-5>bar.clientWidth){extra.push(b);b.hidden=true;}}
  more.onclick=()=>tools('更多书签',...extra.map(link=>{const b=button(link.textContent,link.title,()=>link.click(),'choice');b.oncontextmenu=link.oncontextmenu;return b;}));
}
function urlDisplay(){
  const text=$('url-text'),url=$('address').value;text.replaceChildren();
  const match=url.match(/^(https?:\/\/)([^/]+)(.*)$/i);
  text.hidden=!match;
  if(match)text.append(match[1],node('strong',match[2]),match[3]);
}
function addressResults(q,history){
  if(!q.trim())return history.slice(0,6);
  const matches=item=>item.url && q.toLowerCase().trim().split(/\s+/).every(word=>(item.title+' '+item.url).toLowerCase().includes(word));
  const list=[...browser.tabs.filter(t=>t!==active()&&matches(t)).map(t=>({...t,tab:t.id,title:(locale==='en'?'Switch to tab · ':'切换标签页 · ')+t.title,kind:'tab'})),
    ...browser.bookmarks.filter(matches).map(b=>({...b,title:(locale==='en'?'Bookmark · ':'收藏 · ')+b.title,kind:'bookmark'})),...history];
  return list.filter((t,i)=>list.findIndex(x=>x.url===t.url)===i).slice(0,6);
}
function applyLook(look={}){
  document.body.classList.toggle('compact',!!look.compact);
  for(const key of ['back','forward','reload','toggle-downloads','star','toggle-settings','site'])$(key).hidden=!!look.hide?.includes(key);
  for(const [key,variable] of [['accent','--blue'],['background','--tab'],['border','--line']])document.documentElement.style.setProperty(variable,look[key]||'');
  document.documentElement.style.setProperty('--radius',(look.radius??24)+'px');
}
function appearance(){
  const v=browser.look||{},compact=input('checkbox',v.compact),radius=input('range',v.radius??24);radius.max=30;
  const colors=[['accent','强调色','#0b57d0'],['background','标签栏','#dce6f5'],['border','边框','#d9e1eb']].map(([key,title,c])=>[key,title,input('color',v[key]||c)]);
  const toggles=['back','forward','reload','toggle-downloads','star','toggle-settings','site'].map(key=>[key,input('checkbox',!v.hide?.includes(key))]);
  tools('自定义工具栏',field('紧凑模式',compact),...toggles.map(([key,el])=>field(key==='site'?'网站信息':key==='toggle-settings'?'代理设置':$(key).title,el)),...colors.map(([,title,el])=>field(title,el)),field('地址栏圆角',radius),
    commit('应用',()=>call('look',{compact:compact.checked,radius:radius.value,hide:toggles.filter(([,el])=>!el.checked).map(([key])=>key),...Object.fromEntries(colors.map(([key,,el])=>[key,el.value]))})),
    commit('恢复默认',()=>call('look',{radius:24})));
}
function handleNext(v){
  if(v.language)setLanguage(v.language);
  if(v.appMode)document.body.classList.add('app-mode');
  if(v.action==='office')act(officePanel());
  if(v.action==='tasks')act(taskManager());
  if(v.action==='pageTools')act(pagePanel());
  if(v.action==='printOptions')printPanel();
  if(v.action==='savePage')savePanel();
  if(v.action==='source')act(readPage('source'));
  if(v.action==='display')act(displayPanelOptions());
  if('reveal' in v)document.body.classList.toggle('reveal',v.reveal);
  if(v.refit)act(api.state().then(renderBrowser));
  if(v.action==='workspaces')act(workspacePanel());
  if(v.action==='customHome')act(customHome());
  if(v.action==='containers')act(containerPanel());
  if(v.action==='profiles')act(profilePicker());
  if(v.action==='privacy')act(privacyPanel());
  if(v.action==='tabSearch')tabSearch();
  if(v.action==='look')appearance();
  if(v.editGroup)editGroup(v.editGroup);
  if('hover' in v&&!popupNode)act(call('hint',v.hover?{link:v.hover}:null));
  if(v.browser && hovered && !v.browser.tabs.some(t=>t.id===hovered))cancelHint();
}
window.addEventListener('DOMContentLoaded',()=>{
  Object.assign(paths,{close:'M6 6l12 12M18 6 6 18',minus:'M5 12h14',chevron:'M5 9l7 7 7-7',audio:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',mute:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',plus:'M5 12h14M12 5v14',more:'M12 5h.2M12 12h.2M12 19h.2',star:'M12 3l3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z'});
  $('tab-search').onclick=tabSearch;
  for(const [id,key] of [['tab-search','chevron'],['new-tab','plus'],['more','more'],['zoom-in','plus'],['zoom-out','minus'],['close-passwords','close'],['end-find','close']])$(id).replaceChildren(glyph(key));
  $('address').addEventListener('blur',urlDisplay);
  new ResizeObserver(fitBar).observe($('quick-bar'));
  window.addEventListener('blur',cancelHint);
  document.addEventListener('pointerdown',cancelHint);
});
async function profilePicker(){
  const {profiles,profile}=await call('profiles'),name=input('text','','新用户名称');
  tools('切换用户',...profiles.map(p=>commit((p.id===profile.id?'✓ ':'')+p.name,()=>call('open-profile',{id:p.id}))),
    node('p','新用户继承当前代理地址，账号和密码需重新设置。浏览数据相互独立。','hint'),name,commit('新建用户',()=>call('open-profile',{name:name.value})));
}
async function cookiePanel(){
  const cookies=await call('cookies'),q=input('search','','按域名或名称搜索'),list=node('div');
  const render=()=>{
    list.replaceChildren();
    for(const cookie of cookies.filter(c=>(c.domain+' '+c.name).includes(q.value)).slice(0,100)){
      const row=node('div',null,'entry');row.append(node('strong',cookie.domain),node('div',cookie.name+' · '+cookie.path+(cookie.secure?' · Secure':'')+(cookie.httpOnly?' · HttpOnly':''),'entry-url'),
        button('删除','删除 Cookie',()=>act(call('cookie-remove',cookie).then(cookiePanel))));list.append(row);
    }
  };
  q.oninput=render;render();tools('Cookie · '+cookies.length,q,list);
}
async function privacyPanel(){
  const {options:o,labels,sites,current,cert}=await call('privacy');
  const items=[...new Set([current,...Object.keys(sites)].filter(Boolean))];
  const select=options(items.map(k=>[k,k])),box=node('div');
  function fill(){
    box.replaceChildren();
    for(const [name,label] of Object.entries(labels)){
      const value=sites[select.value]?.[name],choice=options([['ask',name==='popups'?'默认打开':'询问'],['allow','允许'],['block','阻止']],value===undefined?'ask':value?'allow':'block');
      choice.onchange=()=>act(call('permission',{url:select.value,name,value:choice.value}).then(privacyPanel));
      box.append(field(label,choice));
    }
  }
  if(items.length)fill();select.onchange=fill;
  const https=input('checkbox',o.https),third=input('checkbox',o.third),exceptions=input('text',(o.exceptions||[]).join(','),'例外域名，以逗号分隔');
  const clear=['cookies','history','cache'].map(k=>[k,input('checkbox',o.clear?.includes(k))]);
  tools('隐私与网站设置',button('管理 Cookie','不显示凭据值',()=>act(cookiePanel)),
    field('优先使用 HTTPS',https),field('阻止跨主机请求的 Cookie',third),field('上述两项的例外',exceptions),
    node('h4','关闭窗口时清理'),...clear.map(([k,c],i)=>field(['Cookie 和网站数据','历史记录','缓存'][i],c)),
    commit('保存隐私设置',()=>call('security',{https:https.checked,third:third.checked,exceptions:exceptions.value,clear:clear.filter(([,c])=>c.checked).map(([k])=>k)})),
    node('h4','网站权限'),select,box,node('h4','当前网站证书'),node('pre',cert?[cert.subject,cert.issuer,'到期 '+cert.expires,cert.fingerprint].join('\n'):'暂无本次会话的证书信息','hint'));
}
const windowId=crypto.randomUUID();
window.addEventListener('DOMContentLoaded',()=>{
  $('split-end').onclick=()=>act(call('split',null));
  $('tab-strip').ondragover=e=>e.preventDefault();
  $('tab-strip').ondrop=e=>{e.preventDefault();const token=e.dataTransfer.getData('application/x-browser-window');if(token)act(call('drop',token));};
});
async function workspacePanel(){
  const list=await call('workspaces'),name=input('text','','工作区名称');
  const items=list.flatMap((w,index)=>[commit(w.name+' · '+w.urls.length+' 页',()=>call('workspace',{index})),button('删除','删除工作区',()=>act(call('workspace',{index,remove:true}).then(workspacePanel)))]);
  tools('工作区与会话',name,commit('保存当前网页',()=>call('workspace',{name:name.value})),node('p','恢复工作区会在当前窗口追加标签页。独立代理标签不写入会话。','hint'),...items);
}
async function displayPanelOptions(){
  const d=await call('display');
  const mode=options([['normal','标准'],['fit','适应窗口宽度'],['fixed','固定宽度与横向滚动'],['legacy','兼容模式']],d.mode);
  const controls={mode},rows=[field('显示方式',mode)];
  for(const [key,title,def] of [['zoom','本网站缩放 (%)',100],['defaultZoom','其他网站默认缩放 (%)',100],['width','固定宽度 (px)',1440],['text','文字缩放 (%)',100],['minimum','最小字号 (px)',0],['font','字体',''],['bars','强制显示滚动条',false],['dark','反色深色网页',false]]){
    controls[key]=input(typeof def==='boolean'?'checkbox':typeof def==='number'?'number':'text',d[key]??def);rows.push(field(title,controls[key]));
  }
  tools('网页显示',...rows,commit('应用到此网站',()=>call('display-save',Object.fromEntries(Object.entries(controls).map(([k,c])=>[k,c.type==='checkbox'?c.checked:c.value])))),commit('重置此网站',()=>call('display-save',{mode:'normal',defaultZoom:d.defaultZoom,zoom:d.defaultZoom})));
}
async function taskManager(){
  const s=await call('tasks'),limit=input('number',s.limit),gpu=input('checkbox',s.gpu),list=node('div');
  const draw=data=>{
    list.replaceChildren();
    for(const i of data.items){
      const row=node('div',null,'task-row');
      row.append(node('span',i.title),node('span',i.sleeping?'休眠':'PID '+i.pid+' · '+i.cpu.toFixed(1)+'% · '+Math.round(i.mem/1024)+' MB'),cmd('休眠',()=>call('performance',{id:i.id})));
      list.append(row);
    }
  };
  draw(s);
  tools('任务管理器',node('p','同一进程的标签共享 CPU 和内存统计。','hint'),list,cmd('刷新',async()=>draw(await call('tasks'))),
    node('h3','缓存 · '+bytes(s.cache)),field('缓存上限 (MB)，超限定期清理，0 不限',limit),field('硬件加速，重启生效',gpu),
    commit('保存',()=>call('performance',{limit:limit.value,gpu:gpu.checked})),commit('清理缓存',()=>call('performance',{clear:true})),
    node('h3','近期事件'),...s.logs.slice(0,50).map(i=>node('p',new Date(i.time).toLocaleString()+' · '+i.kind+' · '+i.code,'hint')));
}
function showFailure(failure){
  const panel=$('network-error');panel.hidden=!failure;
  if(!failure)return;
  panel.replaceChildren(node('h1',failure.title),node('p',failure.url),node('p',failure.code,'hint'),cmd('重新加载',()=>call('retry-page')),cmd(locale==='en'?'Tab proxy':'标签页代理',quickProxy),cmd('代理设置',()=>openPanel('settings')));
}
window.addEventListener('online',()=>{if(active()?.failure&&/INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(active().failure.code))act(call('retry-page'));});
async function officePanel(){
  const s=await call('office'),page=active()?.url&&!active()?.internal;
  const urls=node('textarea'),note=node('textarea'),minutes=input('number',s.interval);
  urls.placeholder='每行一个网址，最多 50 个';note.value=s.note;note.placeholder='仅保存在本机';
  const controls=[commit(s.top?'取消置顶':'窗口置顶',()=>call('top')),cmd('工作区与会话',workspacePanel),cmd('自定义快捷键',()=>editKeys(s.keys)),urls,commit('批量打开',()=>call('bulk',urls.value))];
  if(page){
    controls.push(cmd('复制或导出表格',tablePanel),cmd('合并网页 PDF',pdfPanel),commit('整页截图',()=>takeShot('full')),
      commit('高亮选中文字',async()=>{if(!await call('highlight'))throw Error('请先选择网页正文');}),
      commit('独立窗口打开',()=>call('app-window')),commit('创建桌面快捷方式',()=>call('desktop-link')),
      field('网页便签',note),commit('保存便签',()=>call('note',note.value)),
      field('定期重新加载此页并比较正文，间隔分钟数，0 停止',minutes),commit('应用变化提醒',()=>call('monitor',minutes.value)));
  }
  tools('办公工具',...controls);
}
function editKeys(keys){
  const items=Object.entries({office:'办公工具',pageTools:'网页工具',workspaces:'工作区',tasks:'任务管理器',tabSearch:'标签搜索',display:'网页显示'}).map(([k,title])=>[k,title,input('text',keys[k]||'','Ctrl+Alt+字母或数字')]);
  tools('自定义快捷键',...items.map(([,title,el])=>field(title,el)),commit('应用',()=>call('keys',Object.fromEntries(items.map(([k,,el])=>[k,el.value])))));
}
async function tablePanel(){
  const rows=await call('table-list');
  if(!rows.length)throw Error('网页没有标准 HTML 表格');
  const table=options(rows.map((x,i)=>[i,x]));
  tools('网页表格',table,commit('复制到 Excel',()=>call('table',{index:table.value})),commit('导出 CSV',()=>call('table',{index:table.value,csv:true})));
}
function pdfPanel(){
  const pages=browser.tabs.filter(t=>t.url&&!t.internal&&!t.asleep&&!t.failure).map(t=>[t,input('checkbox',true)]);
  tools('按标签顺序合并 PDF',...pages.map(([t,c])=>field(t.title,c)),commit('合并并保存',()=>call('pdf-set',pages.filter(([,c])=>c.checked).map(([t])=>t.id))));
}
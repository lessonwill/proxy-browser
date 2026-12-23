const { app, BrowserWindow, WebContentsView, session, ipcMain, Menu, safeStorage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const resolveAddress = require('./address');
const testPhase = process.argv.find(a => a.startsWith('--self-test='))?.split('=')[1];
const runtimeDir=path.dirname(process.execPath);
const marker=path.join(runtimeDir,'portable.flag');
const portable=app.isPackaged&&fs.existsSync(marker);
const compact=portable&&fs.readFileSync(marker,'utf8').trim()==='sibling-data-v1'&&path.basename(runtimeDir).toLowerCase()==='app';
const portableRoot=compact?path.dirname(runtimeDir):runtimeDir;
const launchExe=compact?path.join(portableRoot,'ProxyBrowser.exe'):process.execPath;
const dataDir=testPhase?path.join(app.isPackaged?path.dirname(process.execPath):__dirname,testPhase==='phase180'?'test-english-defaults':testPhase.startsWith('boxLine')?'test-tab-proxy':testPhase.startsWith('box')?'test-containers':['phase141','phase142','phase143'].includes(testPhase)?'test-resume-data':testPhase==='phase12'?'test-vault-data':'test-user-data'):app.isPackaged?(portable?path.join(portableRoot,'Data'):path.join(app.getPath('appData'),'Personal Proxy Browser')):path.join(__dirname,'user-data');
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);
app.setPath('sessionData', dataDir);
app.setName('Personal Proxy Browser');
// Use Chrome's reduced Windows UA before Electron creates any sessions.
// Per-tab overrides from Page tools still take precedence.
const chromeMajor=process.versions.chrome.split('.')[0];
app.userAgentFallback=`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`;
// Chromium picks its process-wide renderer locale before the first window.
const {languagePreferences,websiteLocale}=require('./controls');
function startupPreferences(){
  const id=process.argv.find(arg=>arg.startsWith('--profile='))?.slice(10);
  const dir=/^[a-f0-9-]{36}$/.test(id)?path.join(dataDir,'profiles',id):dataDir;
  try{return languagePreferences(JSON.parse(fs.readFileSync(path.join(dir,'preferences.json'),'utf8')));}catch{return languagePreferences();}
}
const initialPrefs=startupPreferences();
if(!app.commandLine.hasSwitch('lang'))app.commandLine.appendSwitch('lang',websiteLocale(initialPrefs));
app.enableSandbox();
try{if(JSON.parse(fs.readFileSync(path.join(dataDir,'graphics.json'),'utf8')).gpu===false)app.disableHardwareAcceleration();}catch{}
const rootData=dataDir;
const profilesPath=path.join(rootData,'profiles.json');
const profiles=fs.existsSync(profilesPath)?JSON.parse(fs.readFileSync(profilesPath,'utf8')):[{id:'default',name:'默认用户'}];
const windows=new Set(),profilesInUse=new Map();
function start(isPrivate=false,id='default',extra=false){
  const profile=profiles.find(p=>p.id===id);if(!profile||!/^([a-f0-9-]{36}|default)$/.test(id))throw Error('未知用户');
  const open=[...windows].find(ctx=>ctx.profile===id&&!ctx.isPrivate);
  if(open&&!extra&&!isPrivate){open.win?.show();open.win?.focus();return Promise.resolve();}
  if(!profilesInUse.has(id))profilesInUse.set(id,profileContext(profile));
  return profilesInUse.get(id)(isPrivate,extra);
}
function profileContext(profile){
const dataDir=profile.id==='default'?rootData:path.join(rootData,'profiles',profile.id);
fs.mkdirSync(dataDir,{recursive:true});
const configPath=path.join(dataDir,'proxy-config.json');
const shellURL = pathToFileURL(path.join(__dirname, 'index.html')).href;
function validateConfig(value) {
  if(value?.mode==='pac_script'){
    const url=new URL(value.server);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('请输入 HTTP(S) PAC 地址');
    return {mode:'pac_script',strict:value.strict===true,server:url.href,id:value.id,name:value.name};
  }
  if (!value || !['system', 'fixed_servers'].includes(value.mode)) throw new Error('请选择有效的代理模式。');
  if (value.mode === 'system') return { mode: 'system', server: '' };
  const raw = String(value.server || '').trim();
  const parsed = new URL(raw);
  if (!['http:', 'https:', 'socks5:'].includes(parsed.protocol) || !parsed.hostname ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.pathname && parsed.pathname !== '/') || /[\s;,]/.test(raw)) {
    throw new Error('请输入 http://、https:// 或 socks5:// 地址和端口，不要包含账号密码或路径。');
  }
  const bypass=String(value.bypass||'').trim();
  if(bypass&&!/^[a-z0-9.*:;,\s_-]+$/i.test(bypass))throw Error('代理例外请用逗号分隔域名');
  return { mode:'fixed_servers',server:parsed.protocol+'//'+parsed.host,bypass,id:value.id,name:value.name };
}
function proxyOptions(value) {
  if(value.mode==='pac_script')return {mode:'pac_script',pacScript:value.server};
  return value.mode === 'system' ? { mode: 'system' } : { mode: 'fixed_servers', proxyRules: value.server,proxyBypassRules:value.bypass||'' };
}
const related=()=>[...windows].filter(ctx=>ctx.profile===profile.id);
let config = {mode:'system', server:''}, configError, busy=false;
if(fs.existsSync(configPath)){
  try{config=validateConfig(JSON.parse(fs.readFileSync(configPath,'utf8')));}
  catch(error){configError='代理配置读取失败：'+error.message;config={mode:'fixed_servers',server:'http://127.0.0.1:1'};}
}
let sharedHistory,sharedDownloads,sharedPrefs,sharedSites,webLocale;
const shared={health:new Map(),routes:require('./route-policy').readRoutes(path.join(dataDir,'routes.json'),validateConfig)};
const boxes=require('./containers')({dataDir,profile,saveData:writeProfile,related,getConfig:()=>config,shared,proxyOptions,isBusy:()=>busy});
const lines=shared.lines=require('./tab-proxy')({dataDir,profile,writeProfile,related,shared,boxes,getConfig:()=>config,proxyOptions,busy:()=>busy});
function writeProfile(file,data){
  const temp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(data));
  try{fs.renameSync(temp,file);}
  catch(error){
    if(!['EPERM','EBUSY','EACCES'].includes(error.code))throw error;
    for(let retry=0;;retry++){
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20*(retry+1));
      try{fs.renameSync(temp,file);break;}catch(e){if(retry>=4)throw e;}
    }
  }
}
return async function openWindow(isPrivate=false,extra=false) {
let win, view, browsing, vault, downloads, history;
const context={profile:profile.id,isPrivate, sync:()=>status('',{config})};
const healthKey=()=>config.id||config.server||'system';
const getHealth=id=>shared.health.get(id||healthKey())||((id||healthKey())==='system'?'system':'pending');
function setHealth(tab,value){
  const id=tab?.line?'tab:'+tab.line.key:tab?.route||healthKey();if(id==='system')return;
  shared.health.set(id,value);publish();
}
function openPrivate(){if(busy)return status('代理正在更新，请稍后重试。');return start(true,profile.id).then(()=>true).catch(error=>status(error.message));}
let suggestionsBottom = 0, chromeHeight = 116, overlay = false;
const { nativeImage, dialog, clipboard } = require('electron');
const prefsPath=path.join(dataDir,'preferences.json');
function readData(file,fallback){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return fallback;}
}
function saveData(file,data){
  if(!isPrivate&&['preferences.json','proxy-config.json','site-settings.json','routes.json','profiles.json'].includes(path.basename(file))&&fs.existsSync(file)){
    try{
      const old=fs.readFileSync(file,'utf8');JSON.parse(old);
      if(old!==JSON.stringify(data)){
        for(let i=2;i>0;i--)if(fs.existsSync(file+'.bak'+i))fs.copyFileSync(file+'.bak'+i,file+'.bak'+(i+1));
        if(file===prefsPath){const snapshot=JSON.parse(old);delete snapshot.closedWindows;fs.writeFileSync(file+'.bak1',JSON.stringify(snapshot));}
        else fs.writeFileSync(file+'.bak1',old);
      }
    }catch(e){if(e instanceof SyntaxError)throw Error('配置损坏，已保留原文件 '+path.basename(file));}
  }
  writeProfile(file,data);
}
if(!sharedPrefs){
  const saved=readData(prefsPath,{});
  sharedPrefs={restore:false,bar:true,...saved,...languagePreferences(saved)};
  webLocale=websiteLocale(sharedPrefs);
}
const prefs=isPrivate?{bar:true,security:sharedPrefs.security,language:sharedPrefs.language,webLanguage:sharedPrefs.webLanguage}:sharedPrefs;
const label=(en,zh)=>prefs.language==='zh'?zh:en;
const actions=new Map();
const expose=(name,fn)=>{if(actions.has(name))throw Error(name);actions.set(name,fn);};
const crashPath=path.join(dataDir,'recovery.json');
let split=null,checkpoint,dragToken,selection=[],lastTab,exitApproved=false;
const recovery=!isPrivate&&!extra&&!testPhase?readData(crashPath,null):null;
function tabRecord(t){return {url:t.line&&t.pendingURL||t.failure?.url||t.url,line:t.line||undefined,previousLine:t.previousLine,pinned:t.pinned,group:t.group,locked:t.locked,...(t.route?{container:t.route}:{})};}
function record(){
  const pages=tabs.filter(t=>(t.url||t.line&&(t.failure?.url||t.pendingURL))&&!t.internal&&(!t.route||identities.info(t.route)?.temporary===false));
  const used=new Set(pages.map(t=>t.group).filter(Boolean));
  return {urls:pages.map(tabRecord),groups:Object.fromEntries([...groups].filter(([id])=>used.has(id))),index:Math.max(0,pages.findIndex(t=>t.id===activeTabId))};
}
function scheduleCheckpoint(){
  if(testPhase||isPrivate||extra||closing)return;
  clearTimeout(checkpoint);checkpoint=setTimeout(()=>{try{saveData(crashPath,record());}catch(e){status(e.message);}},1200);
}
async function restoreRecord(doc){
  const restoredGroups=new Map();
  for(const [key,g] of Object.entries(doc.groups||{})){
    const next=groups.has(key)?randomUUID():key;
    restoredGroups.set(key,next);groups.set(next,{...g});
  }
  const ids=[];
  for(const [index,t] of (doc.urls||[]).entries()){
    try{
      const url=targetURL(t.url),route=t.container?boxes.find(t.container).id:routes.match(url);
      const id=t.line?await openLine(url,t.container,t.line,{pinned:!!t.pinned,lazy:index!==(doc.index||0)}):route?await routes.open({id:route,url,pinned:!!t.pinned,lazy:index!==(doc.index||0)}):createTab(url,t.pinned,browsing,null,index!==(doc.index||0)),tab=tabs.find(x=>x.id===id);
      if(!t.line&&tab.route===t.container)tab.previousLine=t.previousLine;
      tab.group=restoredGroups.get(t.group);tab.locked=!!t.locked;ids.push(id);
    }catch{}
  }
  if(ids.length)activateTab(ids[doc.index]||ids[0]);
  return ids;
}
function sideTab(){return tabs.find(t=>t.id===split);}
function splitWith(id){
  const other=tabs.find(t=>t.id===id&&t.id!==activeTabId&&liveContents(t));
  if(other?.asleep){const url=other.asleep;delete other.asleep;other.ready=other.contents.loadURL(url).catch(e=>status(e.message));}
  sideTab()?.view?.setVisible(false);split=view?other?.id:null;
  sideTab()?.view?.setVisible(true);resize();publish();
}
function toggleVertical(){prefs.vertical=!prefs.vertical;updatePrefs();resize();}
function newWindow(){return start(isPrivate,profile.id,true);}
function moveTab(id,other){
  const t=tabs.find(t=>t.id===id);
  if(!t?.url||t.internal||(!t.line&&!t.route&&routes.match(t.url))||t.locked||(t.route&&!identities.info(t.route))||!other||other===context||other.profile!==profile.id||isPrivate||other.isPrivate)return;
  if(!testPhase&&dialog.showMessageBoxSync(win,{message:label('Moving this tab will reload it. Unsaved changes may be lost.','移动时会重新加载网页，未提交的表单可能丢失。'),buttons:[label('Cancel','取消'),label('Move tab','继续移动')],cancelId:0})!==1)return;
  if(t.route||t.line)return other.receive(t.url,t.route,t.line).then(()=>{closeTab(id);other.win.focus();}).catch(e=>status(e.message));
  other.receive(t.url);closeTab(id);other.win.focus();
}
context.receive=(url,route,line)=>{
  const blank=tabs.length===1&&!tabs[0].url?tabs[0]:null;
  if(line)return openLine(url,route,line).then(()=>{if(blank)closeTab(blank.id);});
  if(route)return routes.open({id:route,url}).then(()=>{if(blank)closeTab(blank.id);});
  createTab(url);if(blank)closeTab(blank.id);
};
expose('drag',id=>{dragToken={id,token:randomUUID()};return dragToken.token;});
expose('drop',token=>{const other=related().find(c=>c.drag?.()?.token===token);other?.send(context);});
context.drag=()=>dragToken;
context.send=target=>{if(dragToken)moveTab(dragToken.id,target);dragToken=null;};
expose('detach',async id=>{if(!isPrivate){const next=await newWindow();await moveTab(id,next);}});
expose('split',splitWith);
expose('select',ids=>{selection=ids.filter(id=>tabs.some(t=>t.id===id));publish();});
expose('workspaces',()=>prefs.workspaces||[]);
expose('workspace',({name,index,remove})=>{
  const list=prefs.workspaces||=[];
  if(name?.trim()){list.push({name:name.trim().slice(0,60),...record()});updatePrefs();}
  else if(remove){list.splice(index,1);updatePrefs();}
  else if(list[index])return restoreRecord(list[index]);
});
expose('lock',id=>{const t=tabs.find(t=>t.id===id);if(t)t.locked=!t.locked;publish();});
expose('window',async()=>{await newWindow();});
context.restoreWindow=async doc=>{
  const initial=tabs.length===1&&!tabs[0].url?tabs[0]:null;
  const ids=await restoreRecord(doc);
  if(initial&&ids.length)closeTab(initial.id);
  return ids.length;
};
expose('restore-window',async index=>{
  if(isPrivate||!Number.isInteger(index))return;
  const saved=prefs.closedWindows?.[index];if(!saved)return;
  const doc=Array.isArray(saved)?{urls:saved}:saved;
  const next=await newWindow();
  const count=await next.restoreWindow(doc);
  if(count===doc.urls.length){
    prefs.closedWindows=prefs.closedWindows.filter(item=>item!==saved);updatePrefs();
  }
  return count;
});
expose('vertical',toggleVertical);
function sleepTab(t){
  const wc=liveContents(t);
  if(!wc||t.id===activeTabId||t.id===split||t.edited||t.refresh||t.monitor||t.failure||t.pinned||t.locked||wc.isCurrentlyAudible()||wc.isLoading()||!t.url||t.asleep)return;
  t.asleep=t.url;wc.loadFile('welcome.html').catch(()=>{});publish();
}
const sleepTimer=setInterval(()=>{
  if(prefs.sleep)for(const t of tabs)if(Date.now()-t.used>30*60000)sleepTab(t);
},60000);sleepTimer.unref();
const sessionFile=path.join(dataDir,'tabs.json');
const closedTabs=[];
function updatePrefs(){if(!isPrivate)saveData(prefsPath,prefs);publish();}
const groups=new Map();
expose('look',value=>{
  prefs.look={compact:!!value.compact, hide:['back','forward','reload','toggle-downloads','star','toggle-settings','site'].filter(x=>value.hide?.includes(x))};
  for(const key of ['accent','background','border'])if(/^#[a-f0-9]{6}$/i.test(value[key]))prefs.look[key]=value[key];
  prefs.look.radius=Math.max(0,Math.min(30,Number(value.radius)||0));updatePrefs();
});
expose('group',({id,name,color,group,collapse})=>{
  const t=tabs.find(t=>t.id===id);
  if(collapse){const g=groups.get(group);if(g)g.folded=!g.folded;}
  else if(t&&!t.pinned){
    if(group==='')delete t.group;
    else{
      const gid=groups.has(group)?group:randomUUID();
      if(name?.trim())groups.set(gid,{name:name.trim().slice(0,32),color:/^#[a-f0-9]{6}$/i.test(color)?color:'#246bce',folded:false});
      if(!groups.has(gid))return;
      t.group=gid;
      const peers=tabs.filter(item=>item!==t&&item.group===gid);
      if(peers.length){tabs.splice(tabs.indexOf(t),1);tabs.splice(tabs.indexOf(peers.at(-1))+1,0,t);}
    }
  }
  for(const key of groups.keys())if(!tabs.some(t=>t.group===key))groups.delete(key);
  publish();
});
expose('mute',id=>{const wc=liveContents(tabs.find(t=>t.id===id));if(wc)wc.setAudioMuted(!wc.isAudioMuted());publish();});
expose('reopen',id=>{const i=closedTabs.findIndex(t=>t.id===id);if(i>=0){closedTabs.push(...closedTabs.splice(i,1));return undoClose();}});
expose('bookmark-move',({id,to,folder})=>{
  const list=bookmarks.slice(),i=list.findIndex(t=>t.id===id);if(i<0)return;
  const [item]=list.splice(i,1);
  if(typeof folder==='string')list.splice(i,0,{...item,folder:folder.slice(0,240)});
  else{const j=bookmarks.findIndex(t=>t.id===to);if(j<0)return;list.splice(j,0,item);}
  saveBookmarks(list);
});
async function updateThumb(tab){
  const wc=liveContents(tab);
  if(!wc||tab.asleep||!tab.url||tab.failure||tab.takingThumb)return tab?.thumb;
  const url=tab.url;tab.takingThumb=true;
  try{
    for(let i=0;i<3&&!wc.isDestroyed()&&tab.url===url;i++){
      try{
        const shot=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});
        if(!shot.isEmpty()&&tab.url===url){tab.thumb=shot.resize({width:280}).toDataURL();break;}
      }catch{}
      if(tab.id!==activeTabId)break;
      await new Promise(r=>setTimeout(r,120));
    }
  }finally{tab.takingThumb=false;}
  return tab.thumb;
}
expose('preview',async id=>{
  const tab=tabs.find(t=>t.id===id);
  if(!tab||tab.asleep)return;
  return tab.thumb||updateThumb(tab);
});
function rememberTabs(){
  if(isPrivate || !prefs.restore || (testPhase && !['restore-write','box5','boxLineWrite'].includes(testPhase)))return;
  if(extra)return;
  saveData(sessionFile,record());
}
function undoClose(){
  const last=closedTabs.pop(); if(!last)return;
  if(last.internal)openManager(last.internal);
  else if(last.line)return openLine(last.url,last.route,last.line,{pinned:last.pinned}).catch(e=>status(e.message));
  else if(last.route)return routes.open({id:last.route,url:last.url,pinned:last.pinned}).catch(e=>status(e.message));
  else if(last.url&&routes.match(last.url))routes.open({id:routes.match(last.url),url:last.url}).catch(e=>status(e.message));else createTab(last.url, last.pinned);
}
function reorder({from,to}){
  const a=tabs.findIndex(t=>t.id===from),b=tabs.findIndex(t=>t.id===to);
  if(a<0||b<0||!!tabs[a].pinned!==!!tabs[b].pinned)return;
  tabs.splice(b,0,tabs.splice(a,1)[0]);publish();
}
async function reopenIn({tabId,id}){
  const old=tabs.find(t=>t.id===tabId);
  if(!old||old.internal||old.locked||isPrivate)throw Error('请选择未锁定的普通网页');
  if(old.route===id)return activateTab(tabId);
  if(old.edited&&dialog.showMessageBoxSync(win,{message:label('Switching containers will reload this page. Unsaved changes will be lost.','切换容器将重新加载页面，未提交的内容会丢失。'),buttons:[label('Cancel','取消'),label('Continue','继续')],cancelId:0})!==1)return;
  if(id)boxes.find(id);
  const url=old.url?targetURL(old.url):undefined;
  const next=old.line?await openLine(url,id,{choice:old.line.choice}):id?await routes.open({id,url}):await actions.get('new-address')(url);
  if(!tabs.includes(old))return next;
  const fresh=tabs.find(t=>t.id===next);
  if(!fresh||fresh===old)return next;
  tabs.splice(tabs.indexOf(fresh),1);
  fresh.pinned=old.pinned;fresh.group=old.group;
  tabs.splice(tabs.indexOf(old),0,fresh);
  closeTab(old.id);publish();return next;
}
function containerMenu(url,tab){
  const choose=id=>()=>Promise.resolve().then(()=>tab?reopenIn({tabId:tab.id,id}):routes.open({id,url:targetURL(url),background:true})).catch(e=>status(e.message));
  return {label:tab?'在其他容器中重新打开':'在容器中打开链接',enabled:!tab?.locked,submenu:[
    ...(tab?.route?[{label:'普通标签页',click:choose(null)}]:[]),
    ...boxes.list().map(i=>({label:i.name.replaceAll('&','&&'),enabled:tab?.route!==i.id,click:choose(i.id)})),
    {label:'管理容器…',click:()=>status('',{action:'containers'})}
  ]};
}
expose('container-reopen',reopenIn);
function duplicatePage(id){
  const tab=tabs.find(t=>t.id===id);
  if(!tab?.url)throw Error('请先打开网页');
  return openLink(tab.url,tab,false);
}
expose('duplicate-page',duplicatePage);
function lineInfo(tab){
  if(!tab.line)return;
  const {choice}=tab.line;
  const name=tab.line.missing?label('Blocked','已拦截'):choice==='default'?label('Default','默认'):choice==='system'?label('System','系统'):
    shared.routes.items.find(p=>p.id===choice)?.name||label('Unavailable','不可用');
  return {choice,name};
}
function lineOwner(id){
  if(!id)return null;
  if(id.startsWith('box:'))return boxes.find(id);
  const route=routes.state().items.find(p=>p.id===id);
  if(!route)throw Error(label('Original proxy unavailable','原代理不可用'));
  return route;
}
function openLine(url,owner,line,{pinned=false,lazy=false,background=false}={}){
  return lines.exclusive(async()=>{
    const route=lineOwner(owner);
    const target=await tabSessions.obtain(owner,line,{restoring:true});
    if(testPhase==='boxLineRead'&&!target.ses.fixture){
      target.ses.protocol.handle('https',()=>new Response('<title>Restored</title>',{headers:{'Content-Type':'text/html'}}));
      target.ses.fixture=true;
    }
    if(target.line.missing)shared.health.set('tab:'+target.line.key,'bad');
    return createTab(url,pinned,target.ses,route,lazy,background,target.line);
  });
}
function proxyOptionsFor(tab){
  const selected=tab.line?.missing?null:tab.line?.choice||'shared';
  const base=tab.route?identities.info(tab.route)?.name||tab.routeName:label('Regular tabs','普通标签页');
  const choices=[
    {id:'shared',name:label('Original session','原会话'),detail:base},
    {id:'default',name:label('Browser default','浏览器默认代理'),detail:config.name||config.server||label('System','系统')},
    {id:'system',name:label('System','跟随系统'),detail:'Windows'},
    ...shared.routes.items.map(({id,name,server})=>({id,name,detail:server}))
  ];
  return {choices,selected,separate:tabSessions.sharedTab(tab)};
}
function proxyMenu(tab){
  const {choices,selected}=proxyOptionsFor(tab);
  return {label:label('Tab proxy','标签页代理'),submenu:[
    ...choices.map(({id,name})=>({label:name.replaceAll('&','&&'),type:'radio',checked:selected===id,
      click:()=>switchLine({tabId:tab.id,choice:id}).catch(e=>status(e.message))})),
    {type:'separator'},{label:label('Manage proxies…','管理代理…'),click:()=>status('',{action:'settings'})}
  ]};
}
expose('tab-proxy-options',id=>{
  const tab=tabs.find(t=>t.id===id);
  if(tab&&(!tab.internal||tab.internal==='home'))return proxyOptionsFor(tab);
});
async function switchLine({tabId,choice}){
  const tab=tabs.find(t=>t.id===tabId);
  if(!tab||tab.internal&&tab.internal!=='home')throw Error(label('Select a web tab','请选择网页标签页'));
  if((tab.line?.choice||'shared')===choice&&!tab.line?.missing)return;
  if(!proxyOptionsFor(tab).choices.some(i=>i.id===choice))throw Error(label('Proxy unavailable','代理不可用'));
  if(tab.edited&&dialog.showMessageBoxSync(win,{message:label('Reload this tab? Unsaved changes may be lost.','重新加载此标签页？未提交的内容可能丢失。'),buttons:[label('Cancel','取消'),label('Continue','继续')],cancelId:0})!==1)return;
  return lines.exclusive(async()=>{
    const url=tab.pendingURL||tab.failure?.url||tab.asleep||tab.url||undefined;
    const original=choice==='shared';
    const owner=original&&!tab.route&&url?routes.match(url)||undefined:tab.route;
    const route=lineOwner(owner);
    const reuse=!original&&!tabSessions.sharedTab(tab);
    const wc=liveContents(tab);
    if(reuse)wc.stop();
    const target=original?{ses:owner?await routes.forURL(url,owner):browsing,line:null}:
      await tabSessions.obtain(owner,{choice,key:reuse?tab.line.key:tab.previousLine},{reuse});
    if(!tabs.includes(tab)||closing)return;
    if(reuse){
      tab.line=target.line;
      if(url&&!tab.asleep){
        delete tab.failure;tab.view.setVisible(tab.id===activeTabId||tab.id===split);
        tab.ready=wc.loadURL(url).catch(e=>{if(!closing&&e.errno!==-3)status(e.message);});
      }
    }else{
      createTab(url,tab.pinned,target.ses,route,!!tab.asleep,tab.id!==activeTabId,target.line,tab);
      if(original&&owner===tab.route)tabs.find(t=>t.id===tabId).previousLine=tab.line.key;
    }
    publish();
    if(tab.id===activeTabId&&!url){win.webContents.focus();status('',{action:'address'});}
    return tabId;
  });
}
expose('tab-proxy',switchLine);
function tabMenu(id){
  const tab=tabs.find(t=>t.id===id);if(!tab)return;
  const wc=liveContents(tab);
  const closeMany=list=>list.filter(t=>!t.pinned && t!==tab).forEach(t=>closeTab(t.id));
  const tabItems=[
    {label:'新建标签页',click:()=>actions.get('new-address')()},
    {label:'重新加载',click:()=>wc?.reload(),enabled:!!wc},
    {label:'添加到标签页组',enabled:!tab.pinned,submenu:[
      {label:'新建组…',click:()=>status('',{editGroup:{id}})},
      ...Array.from(groups,([group,g])=>({label:g.name,click:()=>actions.get('group')({id,group})})),
      ...(tab.group?[{label:'编辑组…',click:()=>status('',{editGroup:{id,group:tab.group}})},{label:'从组中移除',click:()=>actions.get('group')({id,group:''})}]:[])
    ]},
    ...(!tab.internal||tab.internal==='home'?[proxyMenu(tab)]:[]),
    ...(!isPrivate&&!tab.internal?[containerMenu(tab.url,tab)]:[]),
    {label:'复制标签页',click:()=>duplicatePage(id).catch(e=>status(e.message)),enabled:!!wc&&!!tab.url},
    {label:tab.pinned?'取消固定':'固定标签页',click:()=>{
      tabs.splice(tabs.indexOf(tab),1);tab.pinned=!tab.pinned;if(tab.pinned)delete tab.group;
      tabs.splice(tabs.filter(t=>t.pinned).length,0,tab);publish();
    }},
    {label:wc?.isAudioMuted()?'取消静音':'标签页静音',enabled:!!wc,click:()=>{wc.setAudioMuted(!wc.isAudioMuted());publish();}},
    {type:'separator'},
    {label:tab.locked?'解除锁定':'锁定标签页',click:()=>actions.get('lock')(id)},
    {label:'与当前页分屏',enabled:!!view&&!!wc&&id!==activeTabId,click:()=>splitWith(id)},
    {label:'休眠标签页',enabled:!!wc&&id!==activeTabId,click:()=>sleepTab(tab)},
    {label:'移到新窗口（重新加载）',enabled:!isPrivate&&(!tab.route||!!identities.info(tab.route))&&!tab.internal&&!tab.locked,click:()=>actions.get('detach')(id)},
    {label:'关闭选中的标签页',enabled:selection.length>1,click:()=>selection.slice().forEach(closeTab)},
    {label:'关闭',click:()=>closeTab(id)},
    {label:'关闭其他标签页',click:()=>closeMany([...tabs])},
    {label:'关闭右侧标签页',click:()=>closeMany(tabs.slice(tabs.indexOf(tab)+1))},
    {label:'重新打开关闭的标签页',enabled:!!closedTabs.length,click:undoClose}
  ];Menu.buildFromTemplate(prefs.language==='en'?require('./language').menu(tabItems):tabItems).popup({window:win});
}
function requestFind(){
  if(!view)return;
  win.webContents.focus();status('',{action:'find'});
}
function printPage(){
  if(!view)return;
  pageTools.signal('printOptions');
}
function fullScreen(){win.setFullScreen(!win.isFullScreen());}
function mainMenu() {
  const page = !activeManager();
  const action = name => () => { win.webContents.focus(); status('', {action:name}); };
  const line = {type:'separator'};
  const menu=[
    {label:'设置',click:()=>openManager('preferences')},
    {label:'新建窗口',accelerator:'Ctrl+N',click:newWindow},
    {label:'办公工具',click:action('office')},
    {label:'任务管理器与性能',accelerator:'Shift+Esc',click:action('tasks')},
    {label:'工作区与会话',click:action('workspaces')},
    {label:'垂直标签栏',type:'checkbox',checked:!!prefs.vertical,click:toggleVertical},
    {label:'结束分屏',enabled:!!split,click:()=>splitWith(null)},
    {label:'自动休眠闲置 30 分钟的网页',type:'checkbox',checked:!!prefs.sleep,click:()=>{prefs.sleep=!prefs.sleep;updatePrefs();}},
    {label:'多账号容器',visible:!isPrivate,click:action('containers')},
    {label:'用户 · '+profile.name,click:action('profiles')},
    {label:'隐私与网站设置',click:action('privacy')},
    {label:'打开新的无痕窗口',accelerator:'Ctrl+Shift+N',click:openPrivate},
    {label:'新建标签页', accelerator:'Ctrl+T', click:()=>actions.get('new-address')()},
    {label:'重新打开关闭的标签页',enabled:!!closedTabs.length,accelerator:'Ctrl+Shift+T',click:undoClose},
    {label:'启动时恢复上次网页',visible:!isPrivate,type:'checkbox',checked:prefs.restore,click:()=>{
      prefs.restore=!prefs.restore;saveData(prefsPath,prefs);
      if(prefs.restore)rememberTabs();else saveData(sessionFile,{urls:[]});
    }},line,
    {label:'历史记录', accelerator:'Ctrl+H', click:()=>openManager('history')},
    {label:'下载内容', accelerator:'Ctrl+J', click:()=>openManager('downloads')},
    {label:'收藏夹管理器', accelerator:'Ctrl+Shift+O', click:()=>openManager('bookmarks')},
    {label:'显示书签栏', type:'checkbox', checked:barVisible, accelerator:'Ctrl+Shift+B', click:toggleBar},
    {label:'填写联系方式',visible:!isPrivate,enabled:page,click:()=>actions.get('contact')({fill:true}).catch(e=>status(e.message))},
    {label:'密码管理',visible:!isPrivate,click:action('passwords')},line,
    {label:'网页显示与自定义缩放…',enabled:page,click:action('display')},
    {label:'缩放',enabled:page,submenu:['out','reset','in'].map((key,i)=>({label:['缩小','恢复 100%','放大'][i],click:()=>changeZoom(key)}))},
    {label:'在网页中查找',enabled:page,accelerator:'Ctrl+F',click:requestFind},
    {label:'网页工具',enabled:page,click:action('pageTools')},
    {label:'网页另存为…',enabled:page,accelerator:'Ctrl+S',click:action('savePage')},
    {label:'打印…',enabled:page,accelerator:'Ctrl+P',click:printPage},
    {label:'全屏',accelerator:'F11',click:fullScreen},
    {label:'删除浏览数据…',accelerator:'Ctrl+Shift+Delete',click:()=>clearBrowsing()},
    {label:'网站权限…',enabled:!!view,click:siteInfo},
    {label:'自定义新标签页',click:action('customHome')},
    {label:'自定义工具栏和颜色…',click:action('look')},
    {label:'外观',visible:!isPrivate,submenu:[['system','跟随系统'],['light','浅色'],['dark','深色']].map(([key,label])=>({
      label,type:'radio',checked:(prefs.theme||'system')===key,click:()=>setTheme(key)
    }))},
    ...(!isPrivate?[{label:'扩展程序',submenu:extensions.menu()}]:[]),
    {label:'检查内核更新',click:checkUpdates},
    {label:'代理设置',click:action('settings')},line,
    {label:'退出',click:()=>win.close()}
  ];Menu.buildFromTemplate(prefs.language==='en'?require('./language').menu(menu):menu).popup({window:win});
}
let barVisible = prefs.bar;
function toggleBar(){ prefs.bar=barVisible=!barVisible;if(!isPrivate)saveData(prefsPath,prefs);publish(); }
async function favicon(tab,url) {
  if (!/^https?:\/\//i.test(url) || !tab.url || new URL(url).origin !== new URL(tab.url).origin) return;
  const page = tab.url;
  try {
    const res = await tab.contents.session.fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4000)});
    if (!res.ok || !res.body) return;
    const parts=[]; let size=0;
    for await(const part of res.body){ size+=part.length; if(size>262144)return; parts.push(part); }
    const icon=nativeImage.createFromBuffer(Buffer.concat(parts));
    if(!icon.isEmpty() && tab.url===page && liveContents(tab)) {
      tab.icon=icon.resize({width:16,height:16}).toDataURL();
      if(bookmarks.some(b=>b.url===page&&b.icon!==tab.icon))saveBookmarks(bookmarks.map(b=>b.url===page?{...b,icon:tab.icon}:b));
      publish();
    }
  } catch { /* A site without an icon uses the default globe. */ }
}
let sidebarVisible = false;

const hiddenBoxes=new Set();
const visibleTabs=()=>tabs.filter(t=>!hiddenBoxes.has(t.route));
const tabs = [];
expose('container-visibility',({id,hide})=>{
  if(isPrivate)throw Error('请使用普通窗口');
  boxes.find(id);
  if(!hide){hiddenBoxes.delete(id);publish();return;}
  hiddenBoxes.add(id);
  selection=selection.filter(k=>visibleTabs().some(t=>t.id===k));
  if(sideTab()?.route===id)splitWith(null);
  if(tabs.find(t=>t.id===activeTabId)?.route===id){
    const next=visibleTabs()[0];if(next)activateTab(next.id);else openManager('home');
  }
  publish();
});
expose('container-sort',()=>{
  if(isPrivate)return;
  const rank=new Map(boxes.list().map((i,k)=>[i.id,k]));
  tabs.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(rank.get(a.route)??-1)-(rank.get(b.route)??-1));
  publish();
});
let activeTabId, nextTabId = 1, closing = false;
const bookmarksPath = path.join(dataDir, 'bookmarks.json');
let bookmarks = [], bookmarksError = '';
try {
  if (!isPrivate && fs.existsSync(bookmarksPath)) {
    const saved = JSON.parse(fs.readFileSync(bookmarksPath, 'utf8'));
    if (!Array.isArray(saved)) throw new Error('收藏文件格式错误');
    bookmarks = saved.map(item => ({ id: String(item.id),icon:item.icon?.startsWith('data:image/png;base64,')?item.icon:null, title: String(item.title), url: targetURL(item.url), pinned: !!item.pinned,tags:item.tags||'',note:item.note||'',folder:String(item.folder||'') }));
  }
} catch (error) { bookmarksError = '收藏无法读取，原文件已保留：' + error.message; }
function snapshot() {
  const current=tabs.find(t=>t.id===activeTabId);
  return { hiddenContainers:[...hiddenBoxes],language:prefs.language,health:getHealth(current?.line?'tab:'+current.line.key:current?.route), tabs: tabs.map(tab => ({ id: tab.id,tabProxy:lineInfo(tab),failure:tab.failure,locked:tab.locked,asleep:!!tab.asleep,route:tab.route, routeName:identities.info(tab.route)?.name||tab.routeName,identity:identities.info(tab.route),redirectFrom:tab.redirectFrom,group:tab.group, audible:liveContents(tab)?.isCurrentlyAudible(), pinned:tab.pinned, muted:liveContents(tab)?.isAudioMuted(), icon: tab.icon, title: tab.title, url: tab.url, internal: tab.internal || null, loading: tab.loading, zoomFactor: liveContents(tab)?.getZoomFactor() || 1 })), activeTabId, bookmarks, bookmarksError, sidebarVisible, barVisible, isPrivate, closedTabs:closedTabs.map(t=>({...t,identity:identities.info(t.route)})).reverse(), groups:Object.fromEntries(groups), look:prefs.look,vertical:prefs.vertical,selection,split };
}
function publish() { if (!closing) {scheduleCheckpoint();status('',{browser:snapshot()});} }
function liveContents(tab) {
  const contents = tab?.contents;
  return contents && !contents.isDestroyed() ? contents : null;
}
function activeContents() {
  if (closing || !win || win.isDestroyed()) throw new Error('浏览器正在关闭。');
  let contents = liveContents(tabs.find(tab => tab.id === activeTabId));
  if (!contents) {
    throw Error('请先打开网页');
  }
  return contents;
}
const managerTitles = { preferences:'设置',passwords:'密码管理',home:'新标签页',bookmarks: '收藏夹', history: '历史记录', downloads: '下载内容' };
function activeManager() { return tabs.find(tab => tab.id === activeTabId)?.internal; }
function openManager(kind) {
  if ((isPrivate&&kind==='passwords')||!Object.hasOwn(managerTitles, kind)) throw new Error('Invalid manager page');
  let tab = kind==='home'?null:tabs.find(item => item.internal === kind);
  if (!tab) {
    tab = { id: nextTabId++, internal: kind, title: managerTitles[kind], url:kind==='home'?'':'browser://' + kind, loading: false };
    tabs.push(tab);
  }
  sidebarVisible = false;
  activateTab(tab.id);
  win.webContents.focus();
  return snapshot();
}
function reloadActive() { if(tabs.find(t=>t.id===activeTabId)?.failure)return actions.get("retry-page")(); if (activeManager()) publish(); else activeContents().reload(); }
function activateTab(id) {
  const tab = tabs.find(item => item.id === id);
  if (!tab) throw new Error('标签页不存在');
  hiddenBoxes.delete(tab.route);
  if (!tab.internal && !liveContents(tab)) { closeTab(id); return activeTabId; }
  if(split){sideTab()?.view?.setVisible(false);split=null;}
  if(tab.asleep){const url=tab.asleep;delete tab.asleep;tab.ready=tab.contents.loadURL(url).catch(e=>status(e.message));}
  if(activeTabId!==id)lastTab=activeTabId;
  tab.used=Date.now();
  if(view){
    const previous=tabs.find(t=>t.id===activeTabId);
    if(previous&&activeTabId!==id)updateThumb(previous).catch(()=>{});
    liveContents(previous)?.stopFindInPage('clearSelection');view.setVisible(false);
  }
  if (activeTabId !== id) { sidebarVisible = false; suggestionsBottom = 0; }
  activeTabId = id; view = tab.view || null;
  overlay = false; view?.setVisible(!tab.failure); resize(); publish();
  return id;
}
function closeTab(id) {
  const index = tabs.findIndex(item => item.id === id);
  if (index < 0) return;
  if(tabs[index].locked&&(tabs[index].internal||liveContents(tabs[index])))return status('标签已锁定，请先右键解除锁定。');
  if(split===id||id===activeTabId)splitWith(null);
  selection=selection.filter(t=>t!==id);
  const [tab] = tabs.splice(index, 1);
  if(!closing && (tab.url||tab.internal||tab.line)){
    closedTabs.push({route:tab.route,line:tab.line,id:tab.id,title:tab.title,url:tab.failure?.url||tab.url,internal:tab.internal,pinned:tab.pinned});
    if(closedTabs.length>30)closedTabs.shift();
  }
  if (tab.view) win.contentView.removeChildView(tab.view);
  liveContents(tab)?.close();
  if (id === activeTabId) {
    view = null;
    if (!closing) {
      const shown=visibleTabs();
      if (shown.length) activateTab(shown[Math.min(index, shown.length - 1)].id);
      else if(tabs.length)openManager('home');
      else if(prefs.home?.mode==='google'&&routes.match('https://www.google.com/'))openManager('home');else createTab();
    }
  }
  publish();
}
const zoomSteps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function changeZoom(action, wc) {
  if (!['in', 'out', 'reset'].includes(action)) throw new Error('Invalid zoom action');
  if (!wc && activeManager()) return 1;
  wc ||= activeContents();
  const current = wc.getZoomFactor();
  const factor = action === 'reset' ? 1 : action === 'in'
    ? zoomSteps.find(step => step > current + 0.001) || 5
    : [...zoomSteps].reverse().find(step => step < current - 0.001) || 0.25;
  wc.setZoomFactor(factor);
  privacy.setZoom(wc.getURL(),factor);
  if(/^https?:/.test(wc.getURL()))for(const tab of tabs){
    const other=liveContents(tab);
    if(other && other!==wc && tab.url && !tab.internal && new URL(tab.url).origin===new URL(wc.getURL()).origin)other.setZoomFactor(factor);
  }
  publish();
  return factor;
}
function shortcuts(event, input) {
  if (input.type !== 'keyDown') return;
  if(input.control&&input.shift&&input.key.toLowerCase()==='p'){event.preventDefault();routes.cycle().catch(e=>status(e.message));return;}
  if(input.control && input.shift && input.key.toLowerCase()==='a'){event.preventDefault();win.webContents.focus();status('',{action:'tabSearch'});return;}
  const k=input.key.toLowerCase(),ctrl=input.control||input.meta;
  const run=fn=>{event.preventDefault();fn();};
  if(input.alt&&ctrl){
    const key=Object.entries(prefs.keys||{}).find(([,code])=>code==='Ctrl+Alt+'+k.toUpperCase());
    if(key)return run(()=>pageTools.signal(key[0]));
  }
  if(input.alt){
    if(view && ['arrowleft','arrowright'].includes(k))return run(()=>{
      const nav=view.webContents.navigationHistory;
      if(k==='arrowleft' && nav.canGoBack())nav.goBack();
      if(k==='arrowright' && nav.canGoForward())nav.goForward();
    });
    return;
  }
  if(view&&(k==='f12'||ctrl&&input.shift&&k==='i'))return run(()=>view.webContents.toggleDevTools());
  if(view&&ctrl&&k==='u')return run(()=>pageTools.signal('source'));
  if(view&&ctrl&&k==='s')return run(()=>pageTools.signal('savePage'));
  if(input.shift&&k==='escape')return run(()=>pageTools.signal('tasks'));
  if(k==='f11')return run(fullScreen);
  if(k==='escape' && win.isFullScreen())return run(fullScreen);
  if(k==='f3'||(ctrl && k==='f'))return run(requestFind);
  if(ctrl && !input.shift && k==='n')return run(newWindow);
  if(ctrl && k==='q' && visibleTabs().some(t=>t.id===lastTab))return run(()=>activateTab(lastTab));
  if(ctrl && input.shift && k==='n')return run(openPrivate);
  if(ctrl && input.shift && k==='delete')return run(clearBrowsing);
  if(ctrl && k==='p')return run(printPage);
  if(ctrl && input.shift && k==='t')return run(undoClose);
  if(ctrl && /^[1-9]$/.test(k))return run(()=>{const shown=visibleTabs(),t=shown[k==='9'?shown.length-1:Number(k)-1];if(t)activateTab(t.id);});
  if(view && (ctrl && k==='f5' || ctrl && input.shift && k==='r'))return run(()=>view.webContents.reloadIgnoringCache());
  const key = input.key.toLowerCase();
  if (key === 'f5' || (key === 'r' && (input.control || input.meta))) {
    event.preventDefault();
    reloadActive();
    return;
  }
  if (!(input.control || input.meta)) return;
  const zoomAction = ['+', '=', 'add'].includes(key) || input.code === 'NumpadAdd' ? 'in'
    : ['-', '_', 'subtract'].includes(key) || input.code === 'NumpadSubtract' ? 'out'
    : key === '0' || input.code === 'Numpad0' ? 'reset' : null;
  if (zoomAction) { event.preventDefault(); changeZoom(zoomAction); return; }
  if (!['t', 'w', 'l', 'd', 'j', 'h', 'tab'].includes(key) && !(['b','o'].includes(key) && input.shift)) return;
  event.preventDefault();
  if (key === 't') {Promise.resolve(actions.get('new-address')()).catch(e=>status(e.message));win.webContents.focus();status('',{action:'address'});}
  if (key === 'w') closeTab(activeTabId);
  if (key === 'j') openManager('downloads');
  if (key === 'h') openManager('history');
  if (key === 'b' && input.shift) toggleBar();
  if (key === 'o' && input.shift) openManager('bookmarks');
  if (key === 'tab') {
    const shown=visibleTabs(),index=shown.findIndex(tab=>tab.id===activeTabId);
    activateTab(shown[(index+(input.shift?shown.length-1:1))%shown.length].id);
  }
  if (key === 'l' || key === 'd') { win.webContents.focus(); status('', { action: key === 'l' ? 'address' : 'bookmark' }); }
}
function createTab(value,pinned=false,ses=browsing,route=null,lazy=false,background=false,line=null,old=null) {
  if(!old&&!line&&!value&&(!testPhase||testPhase==='phase16')&&!route && (extra&&!tabs.length||prefs.home?.mode!=='google')){
    if(prefs.home?.mode==='blank')value='';
    else{openManager('home');return activeTabId;}
  }
  if (closing || !win || win.isDestroyed()) throw new Error('浏览器正在关闭。');
  const url = value ? targetURL(value) : (testPhase||old||line||route||prefs.home?.mode==='blank' ? '' : 'https://www.google.com/');
  if(!line&&!route&&url&&routes.match(url))throw Error('请通过网站代理规则打开此网址');
  const tabView = new WebContentsView({ webPreferences: { session: ses, preload:path.join(__dirname,isPrivate?'gesture.js':'login-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const tab = { id: old?.id??nextTabId++, line, pendingURL:url, view: tabView, contents: tabView.webContents, title: '新标签页', url: '', loading: false };
  tab.pinned=!!pinned;tab.route=route?.id;tab.routeName=route?.name;
  if(old){
    const previous=liveContents(old);
    tab.group=old.group;tab.locked=old.locked;
    if(previous){
      tab.contents.setAudioMuted(previous.isAudioMuted());
      tab.contents.setZoomFactor(previous.getZoomFactor());
    }
    tabs.splice(tabs.indexOf(old),1,tab);
    if(old.view)win.contentView.removeChildView(old.view);
    if(activeTabId===old.id)view=null;
    previous?.close();
  }else if(pinned)tabs.splice(tabs.filter(t=>t.pinned).length,0,tab);else tabs.push(tab);
  win.contentView.addChildView(tabView);
  const wc = tabView.webContents;
  // Apply the same zoom steps and bounds to keys, buttons and mouse wheel.
  wc.setZoomMode('isolated');
  wc.on('zoom-changed', (_event, direction) => changeZoom(direction, wc));
  // A page can close its own WebContents without going through the tab-strip button.
  // Keep the tab registry and active view in sync with the native lifetime.
  wc.once('destroyed', () => { if (!closing && !win.isDestroyed() && tabs.includes(tab)) closeTab(tab.id); });
  const guard = (event, destination) => { try {
    if(event.isMainFrame===false)return;
    const dest=targetURL(typeof destination==='string'?destination:event.url),id=!tab.route&&!tab.line&&routes.match(dest);
    if(id){event.preventDefault();routes.open({id,url:dest}).catch(e=>status(e.message));}
  } catch { event.preventDefault(); } };
  wc.on('will-navigate', guard); wc.on('will-redirect', guard);
  wc.setWindowOpenHandler(({url:destination,disposition})=>{
    if(privacy.blockPopup(wc.getURL())&&disposition!=='background-tab'){status('已阻止弹出窗口');return {action:'deny'};}
    openLink(destination,tab,disposition==='background-tab').catch(e=>status(e.message));
    return {action:'deny'};
  });
  wc.on('focus',()=>{
    if(tab.id===split){const old=activeTabId;activeTabId=tab.id;split=old;view=tab.view;publish();}
  });
  const updateURL = destination => {
    if(tab.asleep)return;
    delete tab.pendingURL;
    tab.url = /^https?:/.test(destination) ? destination : '';
    if (!tab.url) tab.title = '新标签页';
    publish();
  };
  wc.on('login',(event,details,info,callback)=>routes.auth(wc,event,info,callback));
  wc.on('audio-state-changed',publish);
  wc.on('update-target-url',(_,url)=>{if(tab.id===activeTabId)status('',{hover:url.slice(0,600)});});
  wc.on('page-favicon-updated', (_,urls)=>{ if(urls[0]) favicon(tab,urls[0]); });
  // Keep only the origin for an optional new visit. Never replay form data or URL parameters.
  let startOrigin,redirected;
  wc.on('did-start-navigation',event=>{
    if(!event.isMainFrame||event.isSameDocument)return;
    tab.pendingURL=/^https?:/.test(event.url)?event.url:undefined;
    startOrigin=/^https?:/.test(event.url)?new URL(event.url).origin:undefined;
    redirected=false;
  });
  wc.on('did-redirect-navigation',event=>{
    if(event.isMainFrame&&!event.isSameDocument)redirected=true;
  });
  wc.on('did-navigate', (_event, destination,code) => {
    tab.redirectFrom=redirected&&startOrigin&&/^https?:/.test(destination)&&new URL(destination).host!==new URL(startOrigin).host?startOrigin:undefined;
    if(/^https?:/.test(destination)&&code>0)setHealth(tab,'ok');delete tab.thumb;tab.icon=null;privacy.applyZoom(wc,destination,prefs.defaultZoom); updateURL(destination); });
  wc.on('did-navigate-in-page', (_event, destination, mainFrame) => { if (mainFrame) { updateURL(destination); history.visit(destination, wc.getTitle()); } });
  wc.on('did-finish-load', () => {
    if(!tab.asleep){delete tab.thumb;setTimeout(()=>{if(liveContents(tab)&&tab.id===activeTabId)updateThumb(tab).catch(()=>{});},240);}
    display.apply(wc).then(publish).catch(e=>status(e.message));if (tab.url&&!tab.asleep) history.visit(tab.url, wc.getTitle()); });
  wc.on('page-title-updated', (_event, title) => { if(!tab.asleep)tab.title = tab.url ? title : '新标签页'; publish(); });
  wc.on('did-start-loading', () => { tab.loading = true; publish(); });
  wc.on('did-stop-loading', () => { delete tab.pendingURL;tab.loading = false; if (tab.url&&!tab.asleep) tab.title = wc.getTitle() || tab.url; publish(); });
  wc.on('did-fail-load', (_event, code, description, _destination, mainFrame) => {
    if(mainFrame&&code!==-3&&(tab.line||/PROXY|TUNNEL|SOCKS/.test(description)||identities.info(tab.route)?.strict))setHealth(tab,'bad');
    if (mainFrame && code !== -3 && tab.id === activeTabId) status('加载失败：' + description);
  });
  wc.on('found-in-page',(_,result)=>{if(tab.id===activeTabId)status('',{findResult:result});});
  wc.on('before-input-event', shortcuts);
  performanceTools.attach(tab);
  pageTools.attach(tab);
  if(!isPrivate)wc.ipc.on('login-focus',e=>{
    if(e.senderFrame===wc.mainFrame&&wc===view?.webContents&&/^https:/.test(wc.getURL())&&actions.get('suggest-accounts')().length)status('',{action:'accountPicker'});
  });
  if(lazy){
    delete tab.pendingURL;tab.asleep=tab.url=tab.title=url;tabView.setVisible(false);tab.ready=Promise.resolve();tab.used=Date.now();return tab.id;
  }
  if(old&&(split===tab.id||activeTabId===tab.id)){
    if(activeTabId===tab.id){view=tabView;overlay=false;}
    tabView.setVisible(true);tab.used=Date.now();resize();publish();
  }else if(background){tabView.setBounds(view?.getBounds()||{x:0,y:chromeHeight,width:960,height:600});tabView.setVisible(false);tab.used=Date.now();publish();}else activateTab(tab.id);
  tab.ready = (url ? wc.loadURL(url) : wc.loadFile(testPhase?'welcome.html':'blank.html')).catch(error => { if (!closing && error.errno !== -3) status(error.message); });
  return tab.id;
}
let undoBookmarks;
function saveBookmarks(next,remember=true) {
  if(remember)undoBookmarks={before:bookmarks,after:next};
  if (bookmarksError) throw new Error(bookmarksError);
  if(isPrivate){bookmarks=next;publish();return bookmarks;}
  fs.writeFileSync(bookmarksPath + '.tmp', JSON.stringify(next, null, 2));
  fs.renameSync(bookmarksPath + '.tmp', bookmarksPath);
  for(const w of related())if(!w.isPrivate)w.syncBookmarks?.(next);
  return bookmarks;
}
function saveBookmark(value) {
  const url = targetURL(value.url);
  const existing = value.id ? bookmarks.find(item => item.id === value.id) : bookmarks.find(item => item.url === url);
  if (value.id && !existing) throw new Error('收藏不存在');
  const item = { id: existing?.id || randomUUID(),icon:tabs.find(t=>t.url===url)?.icon||(existing?.url===url?existing.icon:null), title: String(value.title || url).trim().slice(0, 200) || url, url, pinned: !!value.pinned,note:String(value.note??existing?.note??'').slice(0,2000),tags:String(value.tags??existing?.tags??'').slice(0,200),folder:String(value.folder??existing?.folder??'').split('/').map(s=>s.trim()).filter(Boolean).join('/').slice(0,240) };
  return saveBookmarks(existing ? bookmarks.map(bookmark => bookmark.id === existing.id ? item : bookmark) : [...bookmarks, item]);
}

function targetURL(value) {
  let raw = String(value || '').trim();
  if (!raw) throw new Error('请输入网页地址。');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'https://' + raw;
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持 HTTP / HTTPS 网页地址。');
  return url.href;
}
function status(message, extra = {}) {
  if (win && !win.isDestroyed()) win.webContents.send('status', { message, ...extra });
}
async function applyProxy(value) {
  if (busy||lines.pending||boxes.locked.size) throw new Error('代理正在更新，请稍后。');
  if(isPrivate)throw Error('请在普通窗口修改共享代理。');
  busy = true;
  const previous = config;
  try {
    const next = validateConfig(value);
    for(const ctx of related())ctx.stop();
    await Promise.all([...new Map(related().map(c=>[c.browsing,c])).values()].map(ctx=>ctx.proxy(next)));
    await boxes.rebind(next);await lines.rebind(next);
    const resolved=await browsing.resolveProxy('https://example.com/');
    saveData(configPath,next);
    config = next;configError=null;for(const item of boxes.list())if(item.proxy==='default')shared.health.delete(item.id);for(const ctx of related())ctx.sync();
    return { config, resolved };
  } catch (error) {
    await Promise.all([...related().map(ctx=>ctx.proxy(previous)),boxes.rebind(previous),lines.rebind(previous)]);
    throw error;
  } finally { busy = false; }
}
function navigate(value) {
  if (busy) throw new Error('代理正在更新，请稍后。');
  const manager = /^browser:\/\/(bookmarks|history|downloads|preferences|passwords|home)\/?$/.exec(String(value).trim());
  if (manager) { if(manager[1]==='passwords'&&view)passwordTarget=activeTabId;openManager(manager[1]); return 'browser://' + manager[1]; }
  const url = targetURL(resolveAddress(value,prefs.home?.engine));
  const current=tabs.find(t=>t.id===activeTabId);
  const id=!current?.line&&!current?.route&&routes.match(url);
  if(id)return routes.open({id,url}).then(()=>url);
  if(activeManager()==='home'){
    const index=tabs.findIndex(t=>t.id===activeTabId);tabs.splice(index,1);
    const id=createTab(url);tabs.splice(index,0,tabs.pop());publish();return url;
  }
  if(activeManager()){createTab(url);return url;}
  activeContents().loadURL(url).catch(error => { if (error.errno !== -3 && !closing) status(error.message); });
  return url;
}
async function checkProxy(value) {
  if (busy) throw new Error('代理正在更新，请稍后。');
  const url = targetURL(value || 'https://example.com/');
  const tab=tabs.find(t=>t.id===activeTabId),id=tab?.line?'tab:'+tab.line.key:tab?.route||routes.match(url);
  const target=tab?.line||tab?.route?view.webContents.session:await routes.forURL(url,id);
  const key=id||healthKey();
  const resolved=await target.resolveProxy(url);
  const started=Date.now();
  try{
    const response=await routes.request(target,url);
    setHealth({route:key},'ok');
    return {resolved,httpStatus:response.status,elapsedMs:Date.now()-started};
  }catch(error){
    setHealth({route:key},'bad');
    return {resolved,error:routes.diagnose(error),elapsedMs:Date.now()-started};
  }
}
function registerIPC(name, handler) {
  win.webContents.ipc.handle(name, async (event, value) => {
    if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== shellURL) {
      throw new Error('Untrusted sender');
    }
    return handler(value);
  });
}
function resize() {
  if(!win||win.isDestroyed())return;
  const [width, height] = win.getContentSize();
  const sidebarWidth = sidebarVisible ? 320 : prefs.vertical&&chromeHeight>0?192:0;
  const top = Math.max(chromeHeight, suggestionsBottom);
  const total=width-sidebarWidth,first=split?Math.floor(total/2)-1:total;
  if(view)view.setBounds({x:sidebarWidth,y:top,width:Math.max(1,first),height:Math.max(1,height-top)});
  if(split)sideTab()?.view?.setBounds({x:sidebarWidth+first+2,y:top,width:total-first-2,height:Math.max(1,height-top)});
}
  context.forget=()=>{closedTabs.length=0;publish();};
  const resetRecent=()=>{
    if(!isPrivate){prefs.closedWindows=[];saveData(prefsPath,prefs);}
    for(const c of related())if(c.isPrivate===isPrivate)c.forget?.();
  };
  history = isPrivate ? {visit(){},search:()=>[],remove(){},clear(){}} : (sharedHistory??=require('./history')({ dataDir,prefs,resetRecent, notify: () => related().filter(w=>!w.isPrivate).forEach(w=>w.win?.webContents.send('status',{historyChanged:true})), message: status }));
  const onFill=(event,filled)=>{
    if(view && event.sender===view.webContents && event.senderFrame===event.sender.mainFrame)status(filled?'已填充账号密码，请确认后登录。':'未找到可填充的标准登录表单。');
  };
  if(!isPrivate)ipcMain.on('login-fill-result',onFill);
  browsing=session.fromPartition(isPrivate?'private-'+randomUUID():profile.id==='default'?'persist:browsing':'persist:profile-'+profile.id);
  context.stop=()=>{for(const tab of tabs)if(tab.line?tab.line.choice==='default':!tab.route||identities.info(tab.route)?.proxy==='default')liveContents(tab)?.stop();};
  context.proxy=async value=>{await browsing.setProxy(proxyOptions(value));await browsing.closeAllConnections();};
  windows.add(context);
  try{if(!related().some(c=>c!==context&&c.browsing===browsing))await context.proxy(config);}catch(error){windows.delete(context);throw error;}
  if(testPhase==='phase141')require('./resume-test').prepare(dataDir);
  downloads=(!isPrivate&&sharedDownloads)||require('./downloads')({ browsing,prefs,app,shell,dialog,owner:()=>BrowserWindow.getFocusedWindow()||win,isPrivate,dataDir,readData,saveData,notify:entries=>{for(const w of related())if(w.isPrivate===isPrivate&&(!isPrivate||w===context))w.win?.webContents.send('status',{downloads:entries});},message:status });
  if(!isPrivate)sharedDownloads=downloads;
  context.downloading=id=>downloads.snapshot().some(i=>i.active&&i.route===id);
  if(testPhase==='phase142')expose('test-preserve',downloads.preserve);
  Menu.setApplicationMenu(null);
  const bounds=!testPhase&&!extra&&!isPrivate&&prefs.bounds&&require('electron').screen.getAllDisplays().some(d=>{const b=d.workArea,p=prefs.bounds;return p.x+80>b.x&&p.x<b.x+b.width-80&&p.y>=b.y&&p.y<b.y+b.height-40;})?prefs.bounds:{};
  win = new BrowserWindow({ width: 1220, height: 840,...bounds, minWidth: 900, minHeight: 650,
    titleBarStyle:'hidden', titleBarOverlay:{color:'#dce6f5',symbolColor:'#202124',height:38},
    show: !testPhase, title: 'Personal Proxy Browser', backgroundColor: '#f4f7fb',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  context.win=win;
  const identities=boxes.bind({expose,isPrivate,context,publish,targetURL,open:opts=>routes.open(opts),
    attach:(ses,id,get)=>routes.attachIdentity(ses,id,get)});
  const routes=require('./routes')({dataDir,shared,isPrivate,identities,boxes,activeLine:id=>tabSessions.retry(id),active:()=>view?.webContents,win,readData,saveData,validateConfig,proxyOptions,expose,applyProxy,getConfig:()=>config,createTab,status,browsing,
    attach:(ses,id,item)=>{
      ses.setPermissionRequestHandler((_wc,_p,done)=>done(false));ses.setPermissionCheckHandler(()=>false);
      securityControls.protect(ses,typeof item==='function'?item:()=>item);downloads.attach(ses,id);
    }});
  const tabSessions=lines.bind(context,routes.attachIdentity);
  const extensions=isPrivate?null:require('./extensions')({win,browsing,dialog,dataDir,readData,saveData,status,shared});
  const extensionError=await extensions?.restore();
  const {nativeTheme}=require('electron');
  function applyTheme(){
    const dark=isPrivate || prefs.theme==='dark' || (prefs.theme!=='light' && nativeTheme.shouldUseDarkColors);
    context.dark=dark;
    win.setTitleBarOverlay({color:dark?'#202124':'#dce6f5',symbolColor:dark?'#e8eaed':'#202124',height:38});
    status('',{dark});
  }
  function setTheme(theme){
    if(!['dark','light','system'].includes(theme))return;
    prefs.theme=theme;if(!isPrivate)saveData(prefsPath,prefs);applyTheme();
  }
  applyTheme();nativeTheme.on('updated',applyTheme);win.once('closed',()=>nativeTheme.off('updated',applyTheme));
  context.active=()=>view?.webContents;
  context.containerSessions=()=>[...boxes.sessions(),...lines.sessions()];
  context.last=()=>!related().some(c=>c!==context&&!c.isPrivate);
  const privacy=require('./privacy')({win,sharedSites:isPrivate?null:sharedSites,owner:wc=>related().find(c=>c.active?.()===wc)?.win,browsing,dialog,isPrivate,dataDir,readData,saveData,active:()=>view?.webContents,history,status,createTab});
  if(!isPrivate)sharedSites=privacy.sites;
  async function openLink(value,tab,background){
    const url=targetURL(value),route=tab?.route||routes.match(url);
    if(tab?.line)return openLine(url,tab.route,tab.line,{background});
    const id=route?await routes.open({id:route,url,background}):createTab(url,false,browsing,null,false,background);
    return id;
  }
  vault=isPrivate?{metadata:()=>({entries:[],pending:null})}:require('./passwords')({safeStorage,ipcMain,tabs,dataDir,notify:passwords=>status('',{passwords}),prefs,updatePrefs,expose,win,dialog,active:()=>view?.webContents,sync:next=>{for(const c of related())if(c!==context&&!c.isPrivate)c.receiveVault?.(next);}});
  context.receiveVault=vault.receive;
  context.openExternal=url=>actions.get("new-address")(targetURL(url));
  context.launchApp=async(url,route,line)=>{
    const first=tabs.length===1&&!tabs[0].url?tabs[0]:null;
    if(line)await openLine(url,route,line);else if(route)await routes.open({id:route,url});else await actions.get('new-address')(url);
    if(first)closeTab(first.id);
    status('',{appMode:true});
  };
  require('./office')({launchExe,win,prefs,profile,boxes,tabs,expose,active:()=>view?.webContents,actions,status,updatePrefs,openApp:async(url,route,line)=>{const next=await newWindow();await next.launchApp(url,route,line);},targetURL,saveData,readData,dataDir,isPrivate});
  require('./product').product({launchExe,win,prefs,expose,updatePrefs,isPrivate,browsing,validateConfig,applyProxy,getConfig:()=>config,status,saveData,dataDir});
  const performanceTools=require('./performance')({tabs,prefs,expose,updatePrefs,win,dataDir,isPrivate,browsing,saveData,readData,rootData,publish,active:()=>view?.webContents,sleepTab,status});
  const pageTools=require('./page')({win,prefs,expose,tabs,active:()=>view?.webContents,actions,status,containerMenu:isPrivate?null:containerMenu,openLink,navigate,printPage,closeTab});
  require('./library')({prefs,win,dialog,history,browsing,expose,updatePrefs,targetURL,saveBookmarks,bookmarks:()=>bookmarks,undo:()=>undoBookmarks,downloads,routes,actions,isPrivate});
  const display=require('./display')({prefs,expose,updatePrefs,privacy,active:()=>view?.webContents,tabs,win,status,resize});
  const {siteInfo,clearBrowsing,checkUpdates}=privacy;
  expose('engine-update',checkUpdates);
  const securityControls=require('./controls')({win,context,webLocale,getProxy:()=>busy?{switching:true}:config,privacy,active:()=>view?.webContents,browsing,expose,prefs,updatePrefs,dialog,history,isPrivate,status});
  Object.assign(context,{win,browsing,tabs,syncBookmarks:next=>{bookmarks=next;publish();}});
  if(prefs.maximized&&!testPhase&&!extra)win.maximize();
  win.on('resize', resize);
  win.prependListener('close',e=>{
    if(exitApproved)return;
    if(!testPhase&&(isPrivate||!related().some(c=>c!==context&&!c.isPrivate))&&downloads.snapshot().some(x=>x.active)&&dialog.showMessageBoxSync(win,{message:label('Downloads are still in progress. Exit anyway?','还有未完成的下载，仍要退出？'),buttons:[label('Keep downloading','继续下载'),label('Exit','退出')],cancelId:0})!==1){e.preventDefault();return;}
    if(!exitApproved&&!testPhase&&tabs.length>=5){
      if(dialog.showMessageBoxSync(win,{message:label('Close all '+tabs.length+' tabs in this window?','关闭此窗口中的 '+tabs.length+' 个标签页？'),buttons:[label('Cancel','取消'),label('Close','关闭')],cancelId:0})!==1){e.preventDefault();return;}
      exitApproved=true;
    }
    exitApproved=true;
    if(!testPhase&&!isPrivate&&context.last())downloads.preserve();
    if((!testPhase||testPhase==="phase8")&&!isPrivate&&!prefs.security?.clear?.includes("history")&&record().urls.length){prefs.closedWindows=[record(),...(prefs.closedWindows||[])].slice(0,6);saveData(prefsPath,prefs);}
    if(!testPhase&&!isPrivate&&!extra){prefs.bounds=win.getNormalBounds();prefs.maximized=win.isMaximized();saveData(prefsPath,prefs);}
  });
  let topTimer,topOpen=false;
  win.on('enter-full-screen',()=>{
    status('',{fullscreen:true});
    topTimer=setInterval(()=>{
      const p=require('electron').screen.getCursorScreenPoint(),b=win.getBounds();
      if(p.x<b.x||p.x>b.x+b.width)return;
      if(!topOpen&&p.y-b.y<3&&p.y>=b.y){topOpen=true;status('',{reveal:true});}
      else if(topOpen&&p.y-b.y>155){topOpen=false;status('',{reveal:false});}
    },120);
  });
  win.on('leave-full-screen',()=>{clearInterval(topTimer);topOpen=false;status('',{reveal:false});});
  win.once('closed',()=>clearInterval(topTimer));
  win.on('leave-full-screen',()=>status('',{fullscreen:false}));
  win.on('close', e => { if(e.defaultPrevented)return;clearInterval(sleepTimer);clearTimeout(checkpoint);try{rememberTabs();if(!isPrivate&&!extra&&!testPhase)saveData(crashPath,null);}catch(error){console.error(error);} closing = true; });
  win.on('closed', () => { windows.delete(context);closing = true;
    ipcMain.off('login-fill-result',onFill);vault.dispose?.();if(isPrivate||!related().some(c=>!c.isPrivate)){downloads.dispose();if(!isPrivate)sharedDownloads=null;}
    if(isPrivate){browsing.setPermissionRequestHandler(null);browsing.setPermissionCheckHandler(null);browsing.clearStorageData().catch(()=>{});}
 for (const tab of tabs) liveContents(tab)?.close(); });
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', shortcuts);
  registerIPC('action',({name,value})=>{const handler=actions.get(name);if(!handler)throw Error('未知操作');return handler(value);});
  const hint=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.contentView.addChildView(hint);hint.setVisible(false);
  const hintReady=hint.webContents.loadFile('hint.html');
  win.once('closed',()=>{if(!hint.webContents.isDestroyed())hint.webContents.close();});
  let hintEpoch=0;
  expose('hint',async data=>{
    const epoch=++hintEpoch;
    if(!data){hint.setVisible(false);return;}
    await hintReady;
    if(epoch!==hintEpoch||closing)return;
    const [width,height]=win.getContentSize();
    const rect=data.link?{x:0,y:height-26,width:Math.min(width-20,Math.max(140,data.link.length*8+22)),height:26}:
      {x:Math.max(0,Math.min(width-288,Math.round(data.x||0))),y:40,width:288,height:data.image?222:68};
    win.contentView.addChildView(hint);
    hint.setBounds(rect);
    await hint.webContents.executeJavaScript('paint('+JSON.stringify({...data,dark:context.dark})+')');
    if(epoch===hintEpoch&&!closing)hint.setVisible(true);
  });
  expose('home-data',()=>({home:prefs.home||{},recent:history.error?.()?[]:history.search(''),frequent:history.frequent?.()||[],health:getHealth(),proxy:config.name||config.server||'跟随系统'}));
  expose('home-save',v=>{
    const engine=String(v.engine||'https://www.google.com/search?q=%s');
    if(!engine.includes('%s')||!targetURL(engine).startsWith('https://'))throw Error('搜索网址须使用 HTTPS，并以 %s 表示关键词');
    const starts=v.starts.map(targetURL),links=v.links.map(l=>({name:String(l.name),url:targetURL(l.url),group:String(l.group||''),icon:String(l.icon||'').slice(0,4)}));
    prefs.home={...prefs.home,mode:v.mode,engine,starts,links,background:v.background,rotate:!!v.rotate};updatePrefs();
  });
  expose('home-image',async()=>{
    const files=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'图片',extensions:['jpg','jpeg','png','webp']}]});
    if(files.canceled)return;
    prefs.wallpapers=files.filePaths.slice(0,20);updatePrefs();
  });
  expose('wallpaper',rotate=>{
    const files=prefs.wallpapers||[];if(!files.length)return;
    const img=nativeImage.createFromPath(files[rotate?Math.floor(Math.random()*files.length):0]);
    if(!img.isEmpty())return 'data:image/jpeg;base64,'+img.resize({width:1600}).toJPEG(82).toString('base64');
  });
  expose('profiles',()=>({profiles,profile}));
  expose('open-profile',async({id,name})=>{
    if(!id){
      if(!name?.trim())throw Error('请输入用户名称');
      id=randomUUID();profiles.push({id,name:name.trim().slice(0,48)});saveData(profilesPath,profiles);
      saveDataForProfile(id,config);
    }
    await start(false,id);
    return id;
  });
  function saveDataForProfile(id,value){
    const folder=path.join(rootData,'profiles',id);fs.mkdirSync(folder,{recursive:true});
    saveData(path.join(folder,'proxy-config.json'),{...value,id:undefined});
  }
  registerIPC('site-info',siteInfo);
  registerIPC('private',openPrivate);
  registerIPC('tab-menu',tabMenu);
  registerIPC('reorder',reorder);
  registerIPC('find',({text,forward,next})=>{
    if(!view)return;
    if(!text)return view.webContents.stopFindInPage('clearSelection');
    return view.webContents.findInPage(text,{forward:forward!==false,findNext:!next});
  });
  registerIPC('menu',mainMenu);
  registerIPC('chrome-height',height=>{
    if(Number.isInteger(height) && height>=0 && height<=240){chromeHeight=height;resize();}
  });
  registerIPC('overlay',async visible=>{
    overlay=!!visible;
    const current=view;
    if(!current) return;
    if(!visible){current.setVisible(!tabs.find(t=>t.view===current)?.failure);sideTab()?.view?.setVisible(true); return;}
    const shot=await current.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true}).catch(()=>null);
    if(current!==view || !overlay) return;
    current.setVisible(false);sideTab()?.view?.setVisible(false);
    return shot?.toDataURL();
  });
  registerIPC('theme',setTheme);
  registerIPC('state', () => ({ dark:context.dark,extensionError,config, version: process.versions.electron, configError, sidebarVisible, passwords: vault.metadata(), downloads: downloads.snapshot(), ...snapshot() }));
  registerIPC('pause-download',id=>downloads.toggle(id));
  registerIPC('cancel-download', id => downloads.cancel(id));
  registerIPC('reveal-download', id => downloads.reveal(id));
  registerIPC('clear-downloads', () => downloads.clear());
  registerIPC('search-history', query => history.search(query));
  registerIPC('delete-history', url => history.remove(url));
  registerIPC('clear-history', () => history.clear());
  registerIPC('history-dropdown', bottom => {
    if (!Number.isFinite(bottom) || bottom < 0 || bottom > 520) throw new Error('Invalid dropdown bounds');
    suggestionsBottom = Math.ceil(bottom); resize();
  });
  registerIPC('save-password', value => vault.save(value));
  registerIPC('confirm-password', id => vault.confirm(id));
  registerIPC('dismiss-password', () => vault.dismiss());
  registerIPC('delete-password', id => vault.remove(id));
  let passwordTarget;
  expose('passwords-page',()=>{if(view)passwordTarget=activeTabId;return openManager('passwords');});
  registerIPC('fill-password', id => { if(activeManager()==='passwords'&&tabs.some(t=>t.id===passwordTarget))activateTab(passwordTarget);if(!view || isPrivate)throw Error('请先打开普通网页。'); activeContents(); return vault.fill(id, view); });
  registerIPC('open-manager', openManager);
  expose('new-address', url => {
    if(!url&&prefs.home?.mode==='google')url='https://www.google.com/';
    const id=url&&routes.match(targetURL(url));return id?routes.open({id,url}):createTab(url);
  });
  registerIPC('new-tab',actions.get('new-address'));
  registerIPC('activate-tab', activateTab);
  registerIPC('close-tab', closeTab);
  registerIPC('save-bookmark', saveBookmark);
  registerIPC('delete-bookmark', id => saveBookmarks(bookmarks.filter(item => item.id !== id)));
  registerIPC('set-sidebar', value => {
    if (typeof value !== 'boolean') throw new Error('Invalid sidebar state');
    sidebarVisible = value;
    resize();
    return sidebarVisible;
  });
  registerIPC('navigate', navigate);
  registerIPC('back', () => { if (activeManager()) return; const wc = activeContents(); if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); });
  registerIPC('forward', () => { if (activeManager()) return; const wc = activeContents(); if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); });
  registerIPC('reload', () => view?.webContents.isLoading() ? view.webContents.stop() : reloadActive());
  registerIPC('zoom', changeZoom);
  registerIPC('apply-proxy', applyProxy);
  registerIPC('check-proxy', checkProxy);
  if(testPhase?.startsWith('restore-')){
    prefs.restore=true;
    browsing.protocol.handle('https',()=>new Response('<title>Session</title>',{headers:{'Content-Type':'text/html'}}));
  }
  if(['box5','box5read','boxLineWrite','boxLineRead'].includes(testPhase))prefs.restore=true;
  if(testPhase==='box5read')for(const item of boxes.list()){
    const ses=await identities.session(item.id);
    ses.protocol.handle('https',()=>new Response('<title>Restored</title>',{headers:{'Content-Type':'text/html'}}));ses.fixture=true;
  }
  let previous=(!testPhase||testPhase==='restore-read'||testPhase==='box5read'||testPhase==='boxLineRead')&&!extra&&!isPrivate&&prefs.restore?readData(sessionFile,{}):{};
  if(recovery?.urls?.length && dialog.showMessageBoxSync(win,{message:label('The browser closed unexpectedly. Restore tabs?','上次没有正常退出，恢复网页？'),buttons:[label('Restore','恢复'),label('Skip','跳过')],cancelId:1})===0)previous=recovery;
  const restored=await restoreRecord(previous);
  if(!testPhase&&!extra&&!isPrivate&&!restored.length&&prefs.home?.starts?.length){
    for(const url of prefs.home.starts)restored.push(await actions.get('new-address')(url));
    activateTab(restored[0]);
  }
  if(!testPhase&&!extra&&!restored.length&&prefs.home?.mode==='google')restored.push(await actions.get('new-address')('https://www.google.com/'));
  const initialTabId=restored.length?activeTabId:createTab();
  if (testPhase) await tabs.find(tab => tab.id === initialTabId).ready;
  await win.loadFile('index.html');
  if (testPhase) fs.mkdirSync(path.join(__dirname,'test-results'),{recursive:true});
  if(isPrivate||extra||profile.id!=='default')return context;
  if (testPhase) await require(testPhase.startsWith('box')?'./container-test':/^phase\d+$/.test(testPhase)?'./phase-test':testPhase.startsWith('restore-') ? './restore-test' : testPhase === 'upgrade' ? './upgrade-test' : testPhase === 'managers' ? './managers-test' : testPhase === 'zoom' ? './zoom-test' : testPhase === 'navigation' ? './navigation-test' : testPhase.startsWith('history-') ? './history-test' : testPhase === 'downloads' ? './downloads-test' : testPhase.startsWith('features-') ? './features-test' : './self-test')({ phase: testPhase, browsing, win, view, tabs, windows, extensions,privacy, config, configPath, app, root: __dirname, dataDir });
  else if (process.argv.includes('--verify-live')) {
    const result = await checkProxy('https://example.com/');
    const folder = path.join(__dirname, 'test-results'); fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'live-proxy.json'), JSON.stringify({ config, ...result, checkedAt: new Date().toISOString() }, null, 2));
    status(result.error ? '代理已保存，但访问 example.com 失败：' + result.error : '代理测试完成：HTTP ' + result.httpStatus);
    await win.webContents.executeJavaScript('document.getElementById("diagnostics").textContent=' + JSON.stringify('代理规则：' + result.resolved + '\n' + (result.error || 'HTTP ' + result.httpStatus)));
    fs.writeFileSync(path.join(folder, 'live-ui.png'), (await win.webContents.capturePage()).toPNG());
    if(view)fs.writeFileSync(path.join(folder, 'live-page.png'), (await view.webContents.capturePage()).toPNG());
  }
}
}
if(testPhase) {
  setTimeout(()=>{console.error('Timed out:', testPhase);app.exit(1);},testPhase==='phase140'?360000:testPhase.startsWith('box')?90000:42000).unref();
  process.on('uncaughtException',error=>{console.error(error);app.exit(1);});
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  async function launchSite(argv){
    if(argv.includes('--private')){await start(true);return true;}
    if(argv.includes('--new-window')){await start(false,'default',true);return true;}
    const link=argv.find(s=>/^https?:\/\//i.test(s));
    if(link){
      let target=[...windows].find(c=>!c.isPrivate&&c.profile==='default');
      if(!target)target=await start(false,'default',true);
      await target.openExternal(link);target.win.show();return true;
    }
    const value=argv.find(s=>s.startsWith('--site='));
    if(!value)return false;
    const url=new URL(decodeURIComponent(value.slice(7)));
    if(!/^https?:$/.test(url.protocol)||url.username||url.password)throw Error('无效网址');
    const id=argv.find(s=>s.startsWith('--profile='))?.slice(10)||'default';
    const box=argv.find(s=>s.startsWith('--container='));
    const route=box?.slice('--container='.length);
    if(box&&!/^box:[0-9a-f-]{36}$/.test(route))throw Error('无效容器快捷方式');
    const ctx=await start(false,id,true);
    try{await ctx.launchApp(url.href,route);}catch(e){require('electron').dialog.showErrorBox('打开快捷方式失败',e.message);}
    return true;
  }
  app.on('second-instance',async(_,argv)=>{if(await launchSite(argv).catch(()=>false))return; const win=[...windows].find(ctx=>!ctx.isPrivate)?.win;
    if(win){if(win.isMinimized())win.restore();win.show();win.focus();}else start().catch(console.error);
  });
  app.whenReady().then(async()=>{if(!testPhase)try{require("./product").integrate(initialPrefs.language,launchExe);}catch(e){console.error(e.message);}if(!await launchSite(process.argv))await start(false);}).catch(error => {
    fs.writeFileSync(path.join(dataDir, 'startup-error.txt'), error.stack || String(error));
    console.error(error);
    if(!testPhase)require('electron').dialog.showErrorBox('Personal Proxy Browser',error.message);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
}

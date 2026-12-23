const path=require('node:path');
module.exports=({win,sharedSites,owner,browsing,dialog,isPrivate,dataDir,readData,saveData,active,history,status,createTab})=>{
  const file=path.join(dataDir,'site-settings.json');
  const sites=sharedSites||new Map(Object.entries(isPrivate?{}:readData(file,{})));
  const persist=()=>{if(!isPrivate)saveData(file,Object.fromEntries(sites));};
  let zoomTimer;
  function flush(){
    clearTimeout(zoomTimer);zoomTimer=null;
    try{persist();}catch(error){status('无法保存网站偏好：'+error.message);}
  }
  win.on('close',()=>{if(zoomTimer)flush();});
  function origin(url){try{return new URL(url).origin;}catch{return '';}}
  function site(url){return sites.get(origin(url))||{};}
  function setZoom(url,zoom){
    const key=origin(url);if(!/^https?:/.test(key))return;
    sites.set(key,{...site(url),zoom});clearTimeout(zoomTimer);zoomTimer=setTimeout(flush,400);
  }
  function applyZoom(wc,url,defaultZoom=100){
    if(/^https?:/.test(url))wc.setZoomFactor(site(url).zoom||defaultZoom/100);
  }
  const labels={video:'摄像头',audio:'麦克风',popups:'弹出窗口',geolocation:'位置',notifications:'通知','clipboard-read':'读取剪贴板',fullscreen:'全屏','pointerLock':'锁定鼠标'};
  const allowed=(wc,url)=>wc && !wc.isDestroyed() && !!owner(wc) && /^https:/.test(url) && origin(url)===origin(wc.getURL());
  browsing.setPermissionCheckHandler((wc,name,url,details)=>
    !!allowed(wc,url) && (!details.embeddingOrigin || origin(details.embeddingOrigin)===origin(url)) && site(url)[name==='media'?details.mediaType:name]===true);
  let asking=false;
  browsing.setPermissionRequestHandler(async(wc,name,done,details)=>{
    const url=details.requestingUrl||'';
    if(!allowed(wc,url)||details.isMainFrame===false||asking)return done(false);
    const types=name==='media'?(details.mediaTypes||[]):[name];
    if(!types.length||types.some(k=>!Object.hasOwn(labels,k)||site(url)[k]===false))return done(false);
    const pending=types.filter(k=>site(url)[k]!==true);
    if(!pending.length)return done(true);
    asking=true;let permit=false;
    try{
      const {response}=await dialog.showMessageBox(owner(wc),{type:'question',title:'网站权限',
        message:origin(url)+' 请求使用'+pending.map(k=>labels[k]).join('和'),buttons:['仅允许这次','允许此网站','阻止此网站','取消'],defaultId:3,cancelId:3});
      if(allowed(wc,url)){
        permit=response===0||response===1;
        if(response===1||response===2){ sites.set(origin(url),{...site(url),...Object.fromEntries(pending.map(k=>[k,permit]))});persist(); }
      }
    }catch{permit=false;}finally{asking=false;done(permit);}
  });
  async function siteInfo(){
    const wc=active();if(!wc)return;
    const url=wc.getURL(),key=origin(url);
    if(!/^https?:/.test(key))return status('当前页面没有网站权限。');
    const info=site(url);
    const details=Object.keys(labels).map(k=>labels[k]+'   '+(info[k]===true?'允许':info[k]===false?'阻止':'询问'));
    const {response}=await dialog.showMessageBox(win,{title:'网站信息',message:key,detail:details.join('\n')+'\n缩放   '+Math.round(100*(info.zoom||1))+'%',
      buttons:['关闭','重置权限','清除此网站数据'],cancelId:0});
    if(response===1){sites.set(key,{zoom:info.zoom});persist();status('网站权限已重置');}
    if(response===2)await clearBrowsing(key,wc.session);
  }
  async function clearBrowsing(key,target=active()?.session||browsing){
    if(typeof key!=='string')key=null;
    const options=key?['清除网站数据','取消']:['仅缓存','Cookie 和网站数据','浏览历史','全部三项','取消'];
    const {response}=await dialog.showMessageBox(win,{title:'删除浏览数据',message:key?'清除 '+key+' 的网站数据？':'选择要删除的数据（缓存和网站数据仅限当前会话，历史记录为此用户共享）',
      detail:'清除 Cookie 和网站数据可能会退出登录，操作无法撤销。',buttons:options,defaultId:options.length-1,cancelId:options.length-1});
    if(response===options.length-1)return;
    if(key)await target.clearData({origins:[key],dataTypes:['cookies','localStorage','indexedDB','serviceWorkers','cache']});
    else{
      if(response===0||response===3)await target.clearCache();
      if(response===1||response===3)await target.clearStorageData();
      if(response===2||response===3)history.clear();
    }
    status('已清除所选数据');
  }
  async function checkUpdates(){
    try{
      const res=await browsing.fetch('https://registry.npmjs.org/electron/latest',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!res.ok)throw Error('HTTP '+res.status);
      const {version}=await res.json();
      if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('无效版本');
      const current=process.versions.electron;
      const newer=version.localeCompare(current,'en',{numeric:true})>0;
      const {response}=await dialog.showMessageBox(win,{title:'关于浏览器',message:newer?'有新版 Electron 可用':'当前内核版本不低于发布版本',
        detail:'当前 '+current+'   最新稳定版 '+version+'\n此源码版需手动升级并重启。',buttons:['关闭','查看官方发布说明'],cancelId:0});
      if(response===1)createTab('https://github.com/electron/electron/releases/tag/v'+version);
    }catch(error){status('暂时无法检查更新：'+error.message);}
  }
  return {siteInfo,clearBrowsing,checkUpdates,setZoom,applyZoom,labels,sites,site,
    setDisplay(url,display){sites.set(origin(url),{...site(url),display});flush();},
    blockPopup:url=>site(url).popups===false,
    change({url,name,value}){
      const key=origin(url);if(!/^https?:/.test(key)||!Object.hasOwn(labels,name))throw Error('网站或权限无效');
      const next={...site(url)};
      if(value==='ask')delete next[name];else next[name]=value==='allow';
      sites.set(key,next);persist();
    }};

};
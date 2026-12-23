// Chromium proxy settings belong to a Session. Never reconfigure a partition
// while another tab, window or download is using it.
const {session}=require('electron');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const valid=key=>typeof key==='string'&&/^[a-f0-9-]{36}$/.test(key);
module.exports=({dataDir,profile,writeProfile,related,shared,boxes,getConfig,proxyOptions,busy})=>{
  const file=path.join(dataDir,'tab-sessions.json');
  const registry=new Map(),slots=new Map();
  if(fs.existsSync(file)){
    for(const {key,owner} of JSON.parse(fs.readFileSync(file,'utf8'))){
      if(!valid(key)||registry.has(key)||owner!==null&&typeof owner!=='string')throw Error('Invalid tab session index');
      registry.set(key,owner);
    }
  }
  function remember(key,owner){
    const entries=Array.from(registry,([key,owner])=>({key,owner}));
    writeProfile(file,[...entries,{key,owner}]);registry.set(key,owner);
  }
  const partition=(key,persistent)=>session.fromPartition((persistent?'persist:':'')+'tab-'+profile.id+'-'+key);
  const sessions=()=>Array.from(registry.keys(),k=>partition(k,true));
  const inUse=key=>related().some(w=>w.tabs?.some(t=>t.line?.key===key)||w.downloading?.('tab:'+key));
  const downloading=key=>related().some(w=>w.downloading?.('tab:'+key));
  function uses(choice){
    return [...slots.values()].some(s=>s.choice===choice&&inUse(s.key));
  }
  function config(choice,base=getConfig()){
    const item=choice==='default'?base:choice==='system'?{mode:'system',server:''}:shared.routes.items.find(i=>i.id===choice);
    if(!item)throw Error('Proxy unavailable. Choose another tab proxy.');
    return {...item,strict:item.mode!=='system'||!!item.strict};
  }
  // Keep requests blocked through authentication cleanup and connection teardown.
  async function set(slot,choice,base){
    const next=config(choice,base);
    slot.blocked=true;
    if(slot.cfg)await slot.ses.clearAuthCache();
    await slot.ses.setProxy(proxyOptions(next));
    await slot.ses.closeAllConnections();
    slot.choice=choice;slot.cfg=next;slot.blocked=false;
    shared.health.delete('tab:'+slot.key);
  }
  async function rebind(base){
    const results=await Promise.allSettled([...slots.values()].filter(s=>s.choice==='default').map(s=>set(s,'default',base)));
    const error=results.find(r=>r.status==='rejected');if(error)throw error.reason;
  }
  let pending=false;
  async function exclusive(fn){
    if(pending||busy()||boxes.locked.size)throw Error('Proxy update in progress. Try again.');
    pending=true;
    try{return await fn();}finally{pending=false;}
  }
  async function wipe(owner,remove){
    const keys=new Set([...registry.keys(),...slots.keys()]);
    for(const key of keys){
      const s=slots.get(key);
      if((s?.owner??registry.get(key))!==owner)continue;
      if(inUse(key))throw Error('Close tabs and downloads in this container first.');
      const ses=s?.ses||partition(key,true);
      if(s)s.blocked=true;
      await ses.closeAllConnections();await ses.clearStorageData();await ses.clearCache();await ses.clearAuthCache();
      if(remove){slots.delete(key);registry.delete(key);}
      else if(s)s.blocked=false;
    }
    if(remove)writeProfile(file,Array.from(registry,([key,owner])=>({key,owner})));
  }
  function bind(context,attach){
    const scope=context.isPrivate?context:null;
    function connect(s){
      attach(s.ses,'tab:'+s.key,()=>{
        if(s.blocked||s.choice==='default'&&busy())return {switching:true};
        if(s.owner?.startsWith('box:')&&boxes.find(s.owner).strict)return {...s.cfg,strict:true};
        return s.cfg;
      });
    }
    async function obtain(owner,line,{reuse=false,restoring=false}={}){
      owner=owner||null;
      const {choice}=line;
      const missing=!['system','default'].includes(choice)&&!shared.routes.items.some(p=>p.id===choice);
      if(missing&&!restoring)throw Error('Proxy unavailable. Choose another tab proxy.');
      const box=owner?.startsWith('box:')?boxes.find(owner):null;
      const persistent=!scope&&(!owner||box&&!box.temporary);
      let key=line.key,s=slots.get(key);
      if(key&&(!valid(key)|| (s?s.scope!==scope||s.owner!==owner:!persistent||registry.get(key)!==owner)))throw Error('Tab session unavailable');
      // A saved workspace may reference the same partition with an older choice.
      if(s&&s.choice!==choice&&!reuse&&inUse(key)){key=null;s=null;}
      if(!s){
        if(!key){key=randomUUID();if(persistent)remember(key,owner);}
        s={key,owner,scope,ses:partition(key,persistent),blocked:true};
        connect(s);
        if(missing)s.choice=choice;
        else await set(s,choice);
        slots.set(key,s);
      }else{
        connect(s);
        if(missing){
          s.blocked=true;s.choice=choice;
          await s.ses.closeAllConnections();
        }else if(s.choice!==choice||s.blocked){
          const previous=s.choice;
          try{await set(s,choice);}catch(e){if(s.cfg)await set(s,previous);throw e;}
        }
      }
      return {ses:s.ses,line:{key,choice,...(missing?{missing:true}:{})}};
    }
    function sharedTab(t){
      return !t.line||downloading(t.line.key)||related().some(w=>w.tabs?.some(other=>other!==t&&other.line?.key===t.line.key));
    }
    function retry(id){
      const s=slots.get(id.slice(4));
      if(!s||s.scope!==scope||s.blocked||pending)throw Error('Tab session unavailable');
      connect(s);return s.ses;
    }
    if(scope)context.win.once('closed',()=>{
      for(const [key,s] of slots)if(s.scope===scope){
        s.blocked=true;slots.delete(key);
        s.ses.closeAllConnections().then(()=>s.ses.clearStorageData()).catch(()=>{});
      }
    });
    return {obtain,sharedTab,retry};
  }
  return {bind,uses,sessions,exclusive,wipe,rebind,get pending(){return pending;}};
};

// Identity belongs to a browser profile. Network settings never determine the partition.
const {session,dialog}=require('electron');
const {normalizeRules}=require('./route-policy');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const prefix='box:';
const valid=id=>typeof id==='string'&&/^box:[0-9a-f-]{36}$/.test(id);
function assignments(items,rules){
  const result=normalizeRules(items.filter(i=>!i.temporary),rules);
  if(result.some(r=>r.id==='system'))throw Error('只能将网站分配给永久容器');
  return result;
}
function backup(items,rules){
  return {format:'proxy-browser-containers-1',items:items.filter(i=>!i.temporary).map(({id,name,color,icon,proxy,strict})=>({id,name,color,icon,proxy,strict})),rules};
}
function decode(doc,existing,proxies){
  if(doc?.format!=='proxy-browser-containers-1'||!Array.isArray(doc.items)||!doc.items.length||doc.items.length>500)throw Error('无效或空的容器配置');
  const ids=new Map(),names=new Set(existing.map(i=>i.name));
  const imported=doc.items.map(row=>{
    if(!valid(row.id)||ids.has(row.id)||typeof row.name!=='string'||typeof row.proxy!=='string')throw Error('容器配置格式有误');
    const item=clean({...row,temporary:false},prefix+randomUUID());
    if(!['default','system'].includes(item.proxy)&&!proxies.some(p=>p.id===item.proxy))item.proxy='unbound';
    const stem=item.name.slice(0,24);
    for(let n=2;names.has(item.name);n++)item.name=stem+' ('+n+')';
    names.add(item.name);ids.set(row.id,item.id);return item;
  });
  if(!Array.isArray(doc.rules))throw Error('网站规则格式有误');
  return {imported,rules:assignments(imported,doc.rules.map(r=>({domain:r.domain,id:ids.get(r.id)})))};
}
const colors=['#1a73e8','#c26401','#168451','#9334e6','#c52255','#00838f','#64748b'];
const icons=['person','case','home','star','book','shop','shield'];
function clean(value,id){
  const name=String(value.name||'').trim().slice(0,32);
  if(!name)throw Error('请填写容器名称');
  return {id,name,temporary:!!value.temporary,color:colors.includes(value.color)?value.color:colors[0],
    icon:icons.includes(value.icon)?value.icon:icons[0],proxy:value.proxy||'default',strict:!!value.strict};
}
module.exports=function createStore({dataDir,profile,saveData,related,getConfig,shared,proxyOptions,isBusy}){
  const file=path.join(dataDir,'containers.json');
  let items=[],rules=[];
  const runtime=new Map(),locked=new Set();
  if(fs.existsSync(file)){
    const doc=JSON.parse(fs.readFileSync(file,'utf8'));
    if(doc.version!==1||!Array.isArray(doc.items)||doc.items.some(i=>!valid(i.id)||i.temporary)||new Set(doc.items.map(i=>i.id)).size!==doc.items.length)throw Error('容器配置损坏，未覆盖原文件');
    items=doc.items.map(i=>clean(i,i.id));
    rules=assignments(items,doc.rules||[]);
  }
  function list(){return items;}
  function find(id){const item=items.find(i=>i.id===id);if(!item)throw Error('容器已删除或临时容器已过期');return item;}
  function commit(next,nextRules=rules){
    saveData(file,{version:1,items:next.filter(i=>!i.temporary),rules:nextRules});
    items=next;rules=nextRules;
    for(const w of related())if(!w.isPrivate)w.refreshBoxes?.();
  }
  const inUse=id=>related().some(w=>w.tabs?.some(t=>t.route===id)||w.downloading?.(id));
  function network(item,cfg=getConfig()){
    if(item.proxy==='system')cfg={mode:'system',server:''};
    else if(item.proxy!=='default')cfg=shared.routes.items.find(i=>i.id===item.proxy);
    if(!cfg)throw Error('此容器的代理配置不存在，请重新选择');
    return {...cfg,strict:item.strict||!!cfg.strict};
  }
  async function configure(slot,item,cfg){
    slot.blocked=true;
    const next=network(item,cfg);
    if(slot.config)await slot.ses.clearAuthCache();
    await slot.ses.setProxy(proxyOptions(next));
    await slot.ses.closeAllConnections();
    slot.config=next;slot.blocked=false;
  }
  async function forId(id,attach){
    const item=find(id);
    if(locked.has(id)||isBusy())throw Error('正在更新，请稍后再试');
    let slot=runtime.get(id);
    if(!slot){
      const ses=partition(item);
      slot={ses,blocked:true};
      runtime.set(id,slot);
      slot.ready=configure(slot,item).catch(e=>{runtime.delete(id);throw e;});
    }
    await slot.ready;
    if(locked.has(id)||slot.blocked||!items.includes(item))throw Error('容器已更新，请重试');
    attach(slot.ses,id,()=>slot.blocked||isBusy()?{switching:true}:slot.config);
    return slot.ses;
  }
  async function rebind(cfg){
    const results=await Promise.allSettled(Array.from(runtime,async([id,s])=>{
      const item=find(id);
      if(item.proxy!=='default')return;
      await s.ready;await configure(s,item,cfg);
    }));
    const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  }
  async function wipe(id,remove){
    if(shared.lines.pending||locked.size||inUse(id)||isBusy())throw Error('请先关闭此容器的全部标签页，等待下载和代理更新完成');
    const item=find(id);
    locked.add(id);
    try{
      await shared.lines.wipe(id,remove);
      const s=runtime.get(id);
      if(s)await s.ready;
      const ses=s?.ses||partition(item);
      if(s)s.blocked=true;
      await ses.closeAllConnections();
      await ses.clearStorageData();await ses.clearCache();await ses.clearAuthCache();
      if(remove){
        commit(items.filter(i=>i.id!==id),rules.filter(r=>r.id!==id));
        runtime.delete(id);
      }
    }finally{
      const slot=runtime.get(id);
      if(slot?.config)slot.blocked=false;
      locked.delete(id);
    }
  }
  async function save(value){
    const old=value.id?find(value.id):null;
    if(shared.lines.pending||old&&locked.has(old.id)||isBusy())throw Error('正在更新，请稍后再试');
    const item=clean({...old,...value,temporary:old?.temporary??value.temporary},old?.id||prefix+randomUUID());
    if(items.some(i=>i.id!==item.id&&i.name===item.name))throw Error('容器名称已存在');
    network(item);
    const slot=runtime.get(item.id);
    const switching=slot&&(item.proxy!==old.proxy||item.strict!==old.strict||slot.blocked);
    if(locked.size)throw Error('请等待当前操作完成');
    locked.add(item.id);
    try{
      if(switching){
        await slot.ready;
        for(const w of related())for(const t of w.tabs||[])if(t.route===item.id&&!t.line&&!t.contents.isDestroyed())t.contents.stop();
        await configure(slot,item);
        shared.health.delete(item.id);
      }
      commit(old?items.map(i=>i===old?item:i):[...items,item]);
      return item;
    }catch(e){
      if(switching)await configure(slot,old);
      throw e;
    }finally{locked.delete(item.id);}
  }
  function match(host){
    return rules.find(r=>host===r.domain||host.endsWith('.'+r.domain))?.id;
  }
  const partition=i=>session.fromPartition((i.temporary?'':'persist:')+'identity-'+profile.id+'-'+i.id.slice(prefix.length));
  function sessions(){return items.map(partition);}
  function bind({expose,isPrivate,context,attach,publish,open,targetURL}){
    const requireNormal=()=>{if(isPrivate)throw Error('请在普通窗口使用容器');};
    const info=id=>items.find(i=>i.id===id);
    context.refreshBoxes=publish;
    expose('containers',()=>{requireNormal();return {items,colors,icons,rules,proxies:shared.routes.items.map(({name,id})=>({name,id}))};});
    expose('container-save',value=>{requireNormal();return save(value);});
    expose('container-clear',id=>{requireNormal();return wipe(id,false);});
    expose('container-rules',next=>{
      requireNormal();
      const normalized=assignments(items,next);
      if(normalized.some(r=>shared.routes.rules.some(p=>r.domain===p.domain||r.domain.endsWith('.'+p.domain))))throw Error('该域名已有网站代理规则，请先检查代理设置');
      commit(items,normalized);
    });
    expose('container-export',async()=>{
      requireNormal();
      const {filePath}=await dialog.showSaveDialog(context.win,{defaultPath:'containers.json',filters:[{name:'JSON',extensions:['json']}]});
      if(filePath)fs.writeFileSync(filePath,JSON.stringify(backup(items,rules),null,2));
    });
    expose('container-import',async()=>{
      requireNormal();
      const {filePaths}=await dialog.showOpenDialog(context.win,{properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
      if(!filePaths[0])return;
      if(fs.statSync(filePaths[0]).size>1000000)throw Error('容器配置过大');
      const doc=JSON.parse(fs.readFileSync(filePaths[0],'utf8'));
      const {imported,rules:incoming}=decode(doc,items,shared.routes.items);
      const before=items,oldRules=rules,proxies=shared.routes.items;
      const fresh=incoming.filter(r=>!rules.some(old=>old.domain===r.domain)&&!shared.routes.rules.some(p=>r.domain===p.domain||r.domain.endsWith('.'+p.domain)));
      const detail='已有同域规则会保留。缺少的代理需要手动重新绑定。\n'+fresh.map(r=>r.domain).join('\n').slice(0,1000);
      const result=await dialog.showMessageBox(context.win,{message:'导入 '+imported.length+' 个新容器和 '+fresh.length+' 条网站规则？',detail,buttons:['取消','导入'],cancelId:0});
      if(result.response!==1)return;
      if(before!==items||oldRules!==rules||proxies!==shared.routes.items||locked.size)throw Error('配置已更新，请重试');
      const next=[...items,...imported];
      commit(next,assignments(next,[...rules,...fresh]));
    });
    expose('container-delete',id=>{requireNormal();return wipe(id,true);});
    expose('container-open',({id,url})=>{requireNormal();find(id);return open({id,url:url?targetURL(url):undefined});});
    return {info,session:id=>{requireNormal();return forId(id,attach);}};
  }
  return {list,find,bind,rebind,locked,match,sessions};
};
Object.assign(module.exports,{backup,decode,assignments});

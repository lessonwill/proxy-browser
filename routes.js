const {session,safeStorage,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {isIP}=require('node:net');
function diagnose(e){
  const message=String(e?.cause?.message||e?.message||e);
  return (/PROXY|TUNNEL|SOCKS/i.test(message)?'代理':/RESOLV|DNS/i.test(message)?'DNS':/CERT|SSL|TLS/i.test(message)?'证书或 TLS':'连接')+' · '+message;
}
module.exports=function routes({dataDir,identities,boxes,win,readData,saveData,validateConfig,proxyOptions,expose,applyProxy,getConfig,createTab,status,attach,browsing,shared,isPrivate,active,activeLine}){
  const file=path.join(dataDir,'routes.json');
  const saved=shared.routes;
  const {normalizeRules,proxyAllowed}=require('./route-policy');
  const list=()=>[{id:'system',name:'跟随系统',mode:'system',server:''},...saved.items];
  function byId(id){const item=list().find(p=>p.id===id);if(!item)throw Error('找不到代理配置');return item;}
  const publicItem=({id,name,server,mode,bypass,strict})=>({id,name,server,mode,bypass,strict});
  const latency=new Map();
  const state=()=>({items:list().map(p=>({...publicItem(p),auth:!!p.secret,latency:latency.get(p.id)})),rules:saved.rules,current:getConfig()});
  const persist=next=>{if(isPrivate)throw Error("请在普通窗口管理代理");saveData(file,next);Object.assign(saved,next);return state();};
  const login=new WeakMap();
  function configuration(ses){const v=login.get(ses);return typeof v==='function'?v():v||getConfig();}
  function attachIdentity(ses,id,get){if(!login.has(ses)){login.set(ses,get);attach(ses,id,get);}}
  const attempts=new Map();
  function credentials(ses,info){
    if(!info.isProxy)return;
    const cfg=configuration(ses);
    const p=saved.items.find(x=>x.id===cfg.id&&x.server===cfg.server);
    if(!p?.secret||p.mode!=='fixed_servers')return;
    const url=new URL(p.server);
    if(url.hostname!==info.host||Number(url.port||(url.protocol==='https:'?443:80))!==info.port)return;
    return p;
  }
  function respond(p,callback){
    try{
      const [user,pass]=JSON.parse(safeStorage.decryptString(Buffer.from(p.secret,'base64')));
      callback(user,pass);
    }catch{callback();status('无法解密代理凭据');}
  }
  function auth(wc,event,info,callback){
    const p=credentials(wc.session,info);if(!p)return;
    const key=wc.id+':'+p.id;
    event.preventDefault();
    if(Date.now()-(attempts.get(key)||0)<1500){callback();return;}
    attempts.set(key,Date.now());
    setTimeout(()=>attempts.delete(key),1500).unref();
    respond(p,callback);
  }
  function request(ses,url,ip=false){
    return new Promise((resolve,reject)=>{
      const req=require('electron').net.request({url,session:ses,useSessionCookies:false,redirect:'manual',headers:{'Cache-Control':'no-cache'}});
      let answered=false,finished=false;
      const timer=setTimeout(()=>finish(Error('ERR_TIMED_OUT')),10000);
      function finish(err,status,address){
        if(finished)return;finished=true;clearTimeout(timer);
        if(err)reject(err);else resolve({status,address});
        req.abort();
      }
      req.on('error',finish);
      req.on('login',(info,callback)=>{
        const p=credentials(ses,info);
        if(answered||!p)return callback();
        answered=true;respond(p,callback);
      });
      req.on('redirect',code=>finish(null,code));
      req.on('response',res=>{
        res.on('error',finish);
        if(res.statusCode===407)return finish(Error('ERR_PROXY_AUTH_REQUESTED'));
        if(!ip)return finish(null,res.statusCode);
        let body='';
        res.on('data',chunk=>{body+=chunk;if(body.length>128)finish(Error('IP response too long'));});
        res.on('end',()=>finish(null,res.statusCode,body.trim()));
      });
      req.end();
    });
  }
  function make(value){
    const cfg=validateConfig(value),name=String(value.name||'').trim().slice(0,60);
    if(!name||cfg.mode==='system')throw Error('请填写名称并选择固定代理或 PAC');
    return {...cfg,id:randomUUID(),name};
  }
  expose('routes',state);
  expose('save-route',v=>{
    const item=make(v);
    if(v.user||v.password){
      if(!v.user||!v.password||item.mode!=='fixed_servers'||item.server.startsWith('socks5:'))throw Error('用户名和密码仅支持 HTTP / HTTPS 代理，请完整填写');
      if(!safeStorage.isEncryptionAvailable())throw Error('系统加密不可用');
      item.secret=safeStorage.encryptString(JSON.stringify([v.user,v.password])).toString('base64');
    }
    return persist({...saved,items:[...saved.items,item]});
  });
  expose('remove-route',id=>{
    if(shared.lines.pending||shared.lines.uses(id))throw Error('A tab is using this proxy. Switch it first.');
    if(boxes.locked.size||boxes.list().some(i=>i.proxy===id))throw Error('容器正在使用该代理，请先更换容器代理');
    if(getConfig().id===id)throw Error('请先切换到其他配置');
    return persist({items:saved.items.filter(p=>p.id!==id),rules:saved.rules.filter(r=>r.id!==id)});
  });
  expose('rules',rules=>persist({...saved,rules:normalizeRules(saved.items,rules)}));
  function match(url){
    const host=new URL(url).hostname.replace(/\.$/,'');
    return saved.rules.find(r=>host===r.domain||host.endsWith('.'+r.domain))?.id||(!isPrivate?boxes.match(host):undefined);
  }
  const isolated=new Map();
  async function forURL(url,id=match(url)){
    if(id?.startsWith('tab:'))return activeLine(id);
    if(!id)return browsing;
    if(id.startsWith('box:'))return identities.session(id);
    const item=byId(id);
    if(!isolated.has(id)){
      const ses=session.fromPartition('route-'+randomUUID());
      const ready=ses.setProxy(proxyOptions(item)).then(()=>{
        login.set(ses,item);attach(ses,id,item);return ses;
      }).catch(error=>{isolated.delete(id);throw error;});
      isolated.set(id,ready);
    }
    return isolated.get(id);
  }
  async function open({id,url,background=false,requireProxy=false,pinned=false,lazy=false}){
    const ses=await forURL(url,id);
    if(requireProxy&&(byId(id).mode!=='fixed_servers'||!await proxyAllowed(ses,url)))throw Error('此地址未使用固定代理，请检查代理例外。');
    return createTab(url,pinned,ses,id.startsWith('box:')?boxes.find(id):byId(id),lazy,background);
  }
  expose('route-tab',open);
  expose('activate-route',id=>applyProxy(publicItem(byId(id))));
  expose('export-routes',async()=>{
    const dest=await dialog.showSaveDialog(win,{defaultPath:'proxy-list.json',filters:[{name:'JSON',extensions:['json']}]});
    if(!dest.canceled)fs.writeFileSync(dest.filePath,JSON.stringify({items:saved.items.map(publicItem),rules:saved.rules},null,2));
  });
  expose('import-routes',async()=>{
    const from=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
    if(from.canceled)return state();
    const source=readData(from.filePaths[0],null);if(!Array.isArray(source?.items)||source.items.length>100)throw Error('配置文件错误');
    const items=source.items.map(make);
    const ids=new Map(source.items.map((item,i)=>[item.id,items[i].id]));
    if(ids.size!==items.length||ids.has('system')||ids.has(undefined))throw Error('代理配置重复或无效');
    const incoming=(source.rules||[]).map(r=>({domain:r.domain,id:r.id==='system'?'system':ids.get(r.id)}));
    const rules=normalizeRules([...saved.items,...items],[...saved.rules,...incoming]);
    const {response}=await dialog.showMessageBox(win,{message:'添加 '+items.length+' 个代理和 '+incoming.length+' 条网站规则？',detail:items.map(i=>i.name+'  '+i.server).join('\n'),buttons:['取消','添加'],cancelId:0});
    if(response!==1)return state();
    return persist({items:[...saved.items,...items],rules});
  });
  async function test(ses,url,ip=false){
    const start=Date.now();
    try{
      if(configuration(ses)?.switching||configuration(ses)?.strict&&!await proxyAllowed(ses,url))throw Error("代理禁止直连");
      const response=await request(ses,url,ip);
      let detail='HTTP '+response.status;
      if(ip){if(!isIP(response.address))throw Error('未得到有效 IP');detail=response.address;}
      return {ok:response.status>=200&&response.status<400,detail,ms:Date.now()-start};
    }catch(error){return {ok:false,detail:diagnose(error),ms:Date.now()-start};}
  }
  expose('probe',async({id,ip})=>{
    const ses=id?session.fromPartition('probe-'+randomUUID()):active()?.session||browsing;
    if(id){await ses.setProxy(proxyOptions(byId(id)));login.set(ses,byId(id));}
    try{
      const result=await test(ses,ip?'https://api.ipify.org/':'https://example.com/',ip);
      if(id&&!ip)latency.set(id,{ok:result.ok,ms:result.ms});
      return result;
    }
    finally{if(id)await ses.closeAllConnections();}
  });
  async function cycle(){
    const items=list(),i=getConfig().mode==='system'?0:items.findIndex(x=>x.id===getConfig().id);
    const item=items[(i+1)%items.length];await applyProxy(publicItem(item));status('已切换至 '+item.name);
  }
  return {attachIdentity,forURL,auth,match,open,cycle,state,diagnose,request};
};
const {domainToASCII}=require('node:url');
function normalizeDomain(input){
  const raw=String(input||'').trim().replace(/^\*\./,'').replace(/\.$/,'');
  const domain=/^[\p{Letter}\p{Number}\p{Mark}.-]+$/u.test(raw)?domainToASCII(raw).toLowerCase():'';
  if(!domain||domain.length>253||domain.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))throw Error('请输入有效域名');
  return domain;
}
function normalizeRules(items,rules){
  const ids=new Set(['system',...items.map(item=>item.id)]);
  if(!Array.isArray(rules)||ids.size!==items.length+1)throw Error('代理配置重复或无效');
  const unique=new Map();
  for(const rule of rules){
    const domain=normalizeDomain(rule.domain);
    if(!ids.has(rule.id))throw Error('找不到代理配置');
    if(unique.has(domain)&&unique.get(domain)!==rule.id)throw Error('网站规则冲突：'+domain);
    unique.set(domain,rule.id);
  }
  return Array.from(unique,([domain,id])=>({domain,id})).sort((a,b)=>b.domain.length-a.domain.length);
}
function readRoutes(file,validate){
  const fs=require('node:fs');
  try{
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    const items=data.items.map(item=>{
      if(!item.id||typeof item.id!=='string'||!item.name||typeof item.name!=='string'||item.mode==='system')throw Error('代理配置无效');
      return {...validate(item),secret:item.secret};
    });
    return {items,rules:normalizeRules(items,data.rules)};
  }catch(e){
    if(e.code==='ENOENT')return {items:[],rules:[]};
    throw Error('无法安全读取网站代理规则，已停止启动并保留原文件。请检查文件和 .bak 备份。\n'+file+'\n'+e.message);
  }
}
async function proxyAllowed(ses,url){
  try{
    const result=await ses.resolveProxy(url);
    return result.split(';').every(part=>/^(?:PROXY|HTTPS|SOCKS4?|SOCKS5|QUIC) \S+$/i.test(part.trim()));
  }catch{return false;}
}
module.exports={normalizeRules,readRoutes,proxyAllowed};

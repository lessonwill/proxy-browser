function languagePreferences(prefs){
  return {
    language:prefs?.language==='zh'?'zh':'en',
    webLanguage:['zh','ui'].includes(prefs?.webLanguage)?prefs.webLanguage:'en'
  };
}
function websiteLocale(prefs){
  const {language,webLanguage}=languagePreferences(prefs);
  return (webLanguage==='ui'?language:webLanguage)==='zh'?'zh-CN':'en-US';
}
module.exports=({win,context,getProxy,privacy,active,browsing,expose,prefs,updatePrefs,dialog,history,isPrivate,status,webLocale=websiteLocale(prefs)})=>{
  const certificates=new Map();
  const options=()=>prefs.security||{};
  function protect(browsing,config=getProxy){
  browsing.setUserAgent(browsing.getUserAgent(),webLocale==='en-US'?'en-US,en':'zh-CN,zh,en-US,en');
  browsing.setCertificateVerifyProc((req,done)=>{
    done(-3);
    const c=req.certificate;
    if(c && req.verificationResult==='net::OK')certificates.set(req.hostname,{subject:c.subjectName,issuer:c.issuerName,expires:new Date(c.validExpiry*1000).toLocaleDateString(),fingerprint:c.fingerprint});
  });
  function third(info){
    if(!options().third||info.resourceType==='mainFrame')return false;
    try{
      const a=new URL(info.webContents?.getURL()||info.referrer),b=new URL(info.url);
      return a.hostname!==b.hostname && !options().exceptions.includes(b.hostname);
    }catch{return false;}
  }
  browsing.webRequest.onBeforeSendHeaders((info,done)=>{
    if(third(info))for(const k of Object.keys(info.requestHeaders))if(k.toLowerCase()==='cookie')delete info.requestHeaders[k];
    done({requestHeaders:info.requestHeaders});
  });
  browsing.webRequest.onHeadersReceived((info,done)=>{
    if(third(info))for(const k of Object.keys(info.responseHeaders||{}))if(k.toLowerCase()==='set-cookie')delete info.responseHeaders[k];
    done({responseHeaders:info.responseHeaders});
  });
  browsing.webRequest.onBeforeRequest((info,done)=>{
    if(config().switching&&/^(https?|wss?):/.test(info.url))return done({cancel:true});
    if(options().https && info.resourceType==='mainFrame' && info.url.startsWith('http://') && !options().exceptions.includes(new URL(info.url).hostname)){
      return done({redirectURL:info.url.replace(/^http:/,'https:')});
    }
    if(config().strict && /^(https?|wss?):/.test(info.url)){
      return require('./route-policy').proxyAllowed(browsing,info.url).then(ok=>{
        if(!ok&&info.resourceType==='mainFrame')status('未返回纯代理路径，已阻止直连');
        done({cancel:!ok||!!config().switching});
      });
    }
    done({});
  });
  }
  protect(browsing);
  const currentSession=()=>active()?.session||browsing;
  expose('privacy',async()=>{
    const current=active()?.getURL()||'';
    const url=/^https?:/.test(current)?new URL(current):null;
    return {options:options(),sites:Object.fromEntries(privacy.sites),labels:privacy.labels,current:url?.origin,cert:url?.protocol==='https:'?certificates.get(url.hostname):null};
  });
  expose('permission',data=>privacy.change(data));
  expose('cookies',async()=> (await currentSession().cookies.get({})).map(({domain,name,path,secure,httpOnly,expirationDate})=>({domain,name,path,secure,httpOnly,expirationDate})));
  expose('cookie-remove',async({name,domain,path,secure})=>{
    const url=(secure?'https://':'http://')+domain.replace(/^\./,'')+path;
    await currentSession().cookies.remove(url,name);
  });
  expose('security',value=>{
    prefs.security={third:!!value.third,https:!!value.https,exceptions:String(value.exceptions||'').toLowerCase().split(/[\s,;]+/).filter(Boolean),clear:['cache','cookies','history'].filter(k=>value.clear?.includes(k))};
    updatePrefs();
  });
  let cleaning=false;
  win.prependListener('close',e=>{
    const clear=options().clear||[];if(cleaning||isPrivate||!context.last()||!clear.length||e.defaultPrevented)return;
    e.preventDefault();cleaning=true;
    const tasks=[];
    if(clear.includes('history'))history.clear();
    if(clear.includes('cache')||clear.includes('cookies'))for(const s of [browsing,...context.containerSessions()]){
      if(clear.includes('cache'))tasks.push(s.clearCache());
      if(clear.includes('cookies'))tasks.push(s.clearStorageData());
    }
    Promise.allSettled(tasks).then(results=>{
      if(results.some(r=>r.status==='rejected'))dialog.showErrorBox('清理失败','未能完成退出清理。');
      if(!win.isDestroyed())win.close();
    });
  });
  return {protect};
};
module.exports.websiteLocale=websiteLocale;
module.exports.languagePreferences=languagePreferences;
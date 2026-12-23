const {app}=require('electron'),path=require('node:path'),fs=require('node:fs');
module.exports=({tabs,prefs,expose,updatePrefs,win,dataDir,isPrivate,browsing,saveData,readData,rootData,publish,active,sleepTab,status})=>{
  const logFile=path.join(dataDir,'events.json'),gpuFile=path.join(rootData,'graphics.json');
  const log=(kind,code)=>{
    if(isPrivate)return;
    try{saveData(logFile,[{time:Date.now(),kind,code:String(code).slice(0,80)},...readData(logFile,[])].slice(0,200));}catch{}
  };
  async function enforce(){
    if(prefs.cacheMB>0&&await browsing.getCacheSize()>prefs.cacheMB*1048576){
      await browsing.clearCache();log('缓存清理',prefs.cacheMB+' MB');
    }
  }
  const timer=setInterval(()=>enforce().catch(()=>{}),300000);
  win.once('closed',()=>clearInterval(timer));
  expose('tasks',async()=>{
    const metrics=app.getAppMetrics();
    return {cache:await browsing.getCacheSize(),limit:prefs.cacheMB||0,gpu:readData(gpuFile,{}).gpu!==false,logs:isPrivate?[]:readData(logFile,[]),items:tabs.filter(t=>t.contents&&!t.contents.isDestroyed()).map(t=>{
      const pid=t.contents.getOSProcessId(),metric=metrics.find(m=>m.pid===pid);
      return {pid,id:t.id,title:t.title,sleeping:!!t.asleep,mem:metric?.memory.workingSetSize||0,cpu:metric?.cpu.percentCPUUsage||0};
    })};
  });
  expose('performance',async d=>{
    if(d.clear)return browsing.clearCache();
    if(d.id)return sleepTab(tabs.find(t=>t.id===d.id));
    if(!isPrivate)saveData(gpuFile,{gpu:d.gpu!==false});
    prefs.cacheMB=Math.max(0,Math.round(+d.limit||0));updatePrefs();await enforce();
  });
  function retry(tab){
    if(!tab?.failure||!tab.contents||tab.contents.isDestroyed())return;
    const url=tab.failure.url;delete tab.failure;tab.view.setVisible(true);publish();
    tab.contents.loadURL(url).catch(()=>{});
  }
  expose('retry-page',()=>retry(tabs.find(t=>t.contents===active())));
  function attach(tab){
    const wc=tab.contents;
    wc.setBackgroundThrottling(true);
    wc.ipc.on('edited',e=>{if(e.senderFrame===wc.mainFrame)tab.edited=true;});
    function fail(url,code){
      if(!/^https?:/.test(url)||tab.asleep)return;
      const title=/CRASH/.test(code)?'网页进程意外退出':/TIMED_OUT/.test(code)?'连接超时':/PROXY|TUNNEL|SOCKS/.test(code)?'无法连接代理':/CERT|SSL|TLS/.test(code)?'证书或加密连接错误':/NAME_NOT_RESOLVED/.test(code)?'域名解析失败':'无法访问此网站';
      tab.failure={title,code,url};log(title,code);tab.view.setVisible(false);publish();
    }
    wc.on('render-process-gone',(_,info)=>fail(tab.url,'CRASH · '+info.reason));
    wc.on('did-fail-load',(_,code,description,url,main)=>{if(main&&code!==-3)fail(url,description);});
    wc.on('did-navigate',(_,url,code)=>{
      if(code<0||!/^https?:/.test(url))return;
      tab.edited=false;
      if(tab.failure){delete tab.failure;if(active()===wc)tab.view.setVisible(true);publish();}
    });
  }
  return {attach,retry,log};
};
const {BrowserWindow,Menu,clipboard,dialog,app,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
async function debug(wc,fn){
  const d=wc.debugger;if(d.isAttached())throw Error('请先关闭调试会话');
  d.attach('1.3');
  try{return await fn((...args)=>d.sendCommand(...args));}
  finally{if(!wc.isDestroyed()&&d.isAttached())d.detach();}
}
async function full(wc){
  if(wc.debugger.isAttached())throw Error("请先关闭调试会话");
  let timer;
  const kick=setInterval(()=>{if(!wc.isDestroyed())wc.capturePage(undefined,{stayHidden:true,stayAwake:true}).catch(()=>{});},450);
  try{return await Promise.race([captureLong(wc),new Promise((_,reject)=>{timer=setTimeout(()=>{if(!wc.isDestroyed()&&wc.debugger.isAttached())wc.debugger.detach();reject(Error('长截图超时，请保持网页可见后再试'));},7500);})]);}
  finally{clearTimeout(timer);clearInterval(kick);}
}
async function captureLong(wc){
  return debug(wc,async send=>{
    const {cssContentSize:{width,height}}=await send('Page.getLayoutMetrics');
    if(width*height>40000000||height>32000||width>32000)throw Error('页面尺寸过大，请分段截取');
    const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1}});
    return Buffer.from(data,'base64');
  });
}
function printOptions(d={}){
  const m=Math.min(2,Math.max(0,(Number(d.margin??12)||0)/25.4));
  return {pageSize:['A3','A4','A5','Letter','Legal'].includes(d.size)?d.size:'A4',landscape:!!d.horizontal,scale:Math.min(2,Math.max(.1,(+d.scale||100)/100)),pageRanges:d.range||'',printBackground:d.bg!==false,margins:{top:m,left:m,right:m,bottom:m}};
}
async function source(wc){
  return debug(wc,async send=>{
    await send('Page.enable');
    const {frameTree:{frame}}=await send('Page.getResourceTree');
    const data=await send('Page.getResourceContent',{frameId:frame.id,url:frame.url});
    return data.base64Encoded?Buffer.from(data.content,'base64').toString():data.content;
  });
}
module.exports=({win,prefs,expose,tabs,active,actions,status,containerMenu,openLink,navigate,printPage,closeTab})=>{
  const signal=action=>{win.webContents.focus();status('',{action});};
  const run=fn=>()=>Promise.resolve().then(fn).catch(e=>status(e.message));
  const file=async(name,write)=>{
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:name});
    if(filePath){await write(filePath);status('已保存 '+path.basename(filePath));}
  };
  const page=()=>{const wc=active();if(!wc||!/^https?:/.test(wc.getURL()))throw Error('请先打开网页');return wc;};
  expose('save-page',async type=>{
    const wc=page();
    if(!['HTMLComplete','HTMLOnly','MHTML'].includes(type))throw Error('格式无效');
    return file(type==='MHTML'?'page.mhtml':'page.html',p=>wc.savePage(p,type));
  });
  expose('print-document',async d=>{
    const wc=page(),opts=printOptions(d);
    const bytes=await wc.printToPDF(opts);
    if(d.op==='pdf')return file('page.pdf',p=>fs.promises.writeFile(p,bytes));
    const temp=path.join(app.getPath('temp'),'preview-'+randomUUID()+'.pdf');
    fs.writeFileSync(temp,bytes);
    const preview=new BrowserWindow({parent:win,width:940,height:830,title:'打印预览',autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,plugins:true,partition:'preview-'+randomUUID()}});
    preview.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    preview.webContents.on('will-navigate',e=>e.preventDefault());
    preview.once('closed',()=>fs.promises.unlink(temp).catch(()=>{}));
    await preview.loadFile(temp);
  });
  expose('native-print',()=>page().print({printBackground:true},(ok,reason)=>{if(!ok&&reason)status(reason);}));
  async function visible(wc){
    for(let i=0;i<4;i++){
      try{const shot=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(!shot.isEmpty())return shot;}catch{}
      await new Promise(r=>setTimeout(r,130));
    }
    if(wc.debugger.isAttached())throw Error('请先关闭调试会话');
    let timer;
    try{
      return await Promise.race([debug(wc,async send=>{
        const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        return nativeImage.createFromBuffer(Buffer.from(data,'base64'));
      }),new Promise((_,reject)=>{timer=setTimeout(()=>{
        if(!wc.isDestroyed()&&wc.debugger.isAttached())wc.debugger.detach();
        reject(Error('截图超时，请稍后重试'));
      },6500);})]);
    }finally{clearTimeout(timer);}
  }
  let image;
  expose('capture',async type=>{
    const wc=page();
    if(type==='area'){image=await visible(wc);return image.toDataURL();}
    const bytes=type==='full'?await full(wc):(await visible(wc)).toPNG();
    return file('screen.png',p=>fs.promises.writeFile(p,bytes));
  });
  expose('crop',async rect=>{
    if(!image)return;
    const src=image;image=null;
    if(!rect)return;
    const size=src.getSize(),clip={};
    for(const k of ['x','y','width','height'])clip[k]=Math.round(rect[k]*size[['y','height'].includes(k)?'height':'width']);
    if(clip.width>0&&clip.height>0)await file('selection.png',p=>fs.promises.writeFile(p,src.crop(clip).toPNG()));
  });
  expose('read-content',async type=>{
    const wc=page();
    if(type==='source')return source(wc);
    if(type==='reader')return wc.executeJavaScript("(document.querySelector('article,main,[role=main]')||document.body).innerText.slice(0,1500000)");
    if(!['gb18030','big5','shift_jis','windows-1252','utf-8'].includes(type))throw Error('编码无效');
    const res=await wc.session.fetch(wc.getURL(),{redirect:'error',cache:'force-cache',credentials:'omit'});
    if(!res.ok)throw Error('无法以此编码读取页面');
    return new TextDecoder(type).decode(await res.arrayBuffer());
  });
  expose('page-options',d=>{
    const wc=page(),t=tabs.find(i=>i.contents===wc);
    if(!d)return {ua:wc.getUserAgent(),interval:t.interval||0};
    if(d.ua!==undefined)wc.setUserAgent(String(d.ua||wc.session.getUserAgent()).replace(/[\r\n]/g,''));
    clearInterval(t.refresh);t.interval=0;
    if(+d.interval>=5){
      t.interval=Math.min(+d.interval,86400);
      t.refresh=setInterval(()=>{if(!wc.isDestroyed()&&!t.asleep&&!wc.isLoading())wc.reload();},t.interval*1000);
    }
    if(d.reload)wc.reload();
  });
  expose('pip',()=>page().executeJavaScript("document.pictureInPictureElement?document.exitPictureInPicture():document.querySelector('video').requestPictureInPicture().then(()=>true)",true));
  async function translate(text){
    const wc=page(),url=wc.getURL();
    if((await dialog.showMessageBox(win,{message:text?'将所选文字发送到 Google 翻译？':'将此页面网址发送到 Google 翻译？',detail:(text||url).slice(0,350),buttons:['取消','翻译'],cancelId:0})).response!==1)return;
    const dest=text?'https://translate.google.com/?sl=auto&tl=zh-CN&text='+encodeURIComponent(text.slice(0,4500)):'https://translate.google.com/translate?sl=auto&tl=zh-CN&u='+encodeURIComponent(url);
    await openLink(dest,tabs.find(t=>t.contents===wc),false);
  }
  expose('translate',()=>translate());
  expose('address-menu',()=>Menu.buildFromTemplate([{role:'undo'},{role:'cut'},{role:'copy'},{role:'paste'},{label:prefs.language==='en'?'Paste and go or search':'粘贴并访问或搜索',click:run(()=>navigate(clipboard.readText()))},{role:'selectAll'}]).popup({window:win}));
  function attach(tab){
    const wc=tab.contents;
    wc.once('destroyed',()=>clearInterval(tab.refresh));
    wc.ipc.on('gesture',(e,key)=>{
      if(wc!==active()||e.senderFrame!==wc.mainFrame)return;
      const nav=wc.navigationHistory;
      if(key==='left'&&nav.canGoBack())nav.goBack();
      if(key==='right'&&nav.canGoForward())nav.goForward();
      if(key==='up')wc.reload();
      if(key==='down'&&!tab.locked)closeTab(tab.id);
    });
    wc.on('context-menu',(_,p)=>{
      const items=[],add=(label,fn)=>items.push({label,click:run(fn)});
      if(/^https?:/.test(p.linkURL)){
        add('在新标签页中打开链接',()=>openLink(p.linkURL,tab,true));add('复制链接地址',()=>clipboard.writeText(p.linkURL));
        if(containerMenu)items.push(containerMenu(p.linkURL));
        add('链接另存为…',()=>wc.downloadURL(p.linkURL));
      }
      if(p.mediaType==='image'){
        add('复制图片',()=>wc.copyImageAt(p.x,p.y));
        if(/^https?:/.test(p.srcURL)){
          add('在新标签页中打开图片',()=>openLink(p.srcURL,tab,true));add('图片另存为…',()=>wc.downloadURL(p.srcURL));add('复制图片地址',()=>clipboard.writeText(p.srcURL));
        }
      }
      if(p.mediaType==='video')add('画中画',()=>actions.get('pip')());
      if(p.isEditable)items.push(...['undo','redo','cut','copy','paste','pasteAndMatchStyle','selectAll'].map(role=>({role})));
      if(p.selectionText){
        if(!p.isEditable)items.push({role:'copy'});
        add('复制纯文本',()=>clipboard.writeText(p.selectionText));
        add('搜索“'+p.selectionText.slice(0,30)+'”',()=>openLink((prefs.home?.engine||'https://www.google.com/search?q=%s').replace('%s',()=>encodeURIComponent(p.selectionText)),tab,false));
        add('翻译所选文字…',()=>translate(p.selectionText));
      }
      if(!items.length){
        const nav=wc.navigationHistory;
        items.push({label:'后退',enabled:nav.canGoBack(),click:()=>nav.goBack()},{label:'前进',enabled:nav.canGoForward(),click:()=>nav.goForward()});
        add('重新加载',()=>wc.reload());add('另存为…',()=>signal('savePage'));add('打印…',printPage);
        add('翻译成中文…',()=>translate());add('查看网页源代码',()=>signal('source'));
      }
      add('网页工具',()=>signal('pageTools'));add('检查',()=>wc.inspectElement(p.x,p.y));
      Menu.buildFromTemplate(prefs.language==='en'?require('./language').menu(items):items).popup({window:win});
    });
  }
  return {attach,signal};
};
Object.assign(module.exports,{full,printOptions,source});

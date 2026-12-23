const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

module.exports = ({ browsing,prefs, app, shell, dialog,owner, notify, message, isPrivate, dataDir, readData, saveData }) => {
  const file=path.join(dataDir,'downloads.json');
  const route=new WeakMap(),resuming=new Map();
  const entries=isPrivate?[]:readData(file,[]).map(x=>x.active?{...x,active:false,state:'interrupted'}:x);
  function persist(){
    if(!isPrivate)try{saveData(file,entries.slice(0,500));}
    catch{message('下载记录写入失败');}
  }
  const live = new Map();
  const snapshot = () => entries.map(entry => ({ ...entry }));
  const publish = () => notify(snapshot());
  const onDownload=(ses,_event, item) => {
    const filename = path.basename(item.getFilename()).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download';
    if(/\.(exe|scr|msi|cmd|bat|reg|vbs|js|ps1|com|lnk|hta|jar|dll)$/i.test(filename)){
      const choice=dialog.showMessageBoxSync(owner(),{type:'warning',message:'此文件可运行程序，确认下载？',detail:filename,buttons:['取消','保留'],defaultId:0,cancelId:0});
      if(choice!==1){_event.preventDefault();return;}
    }
    const opts=prefs.files||{};
    const resume=resuming.get(item.getSavePath());
    let dir=opts.dir||app.getPath('downloads');
    const ext=path.extname(filename).toLowerCase();
    const kind=/^\.(xlsx?|csv|xlsm)$/.test(ext)?'Excel':ext==='.pdf'?'PDF':/^\.(jpe?g|png|gif|webp|svg)$/.test(ext)?'图片':'其他';
    if(opts.category)dir=path.join(dir,kind);
    const unique=()=>{
      fs.mkdirSync(dir,{recursive:true});
      const stem=path.basename(filename,path.extname(filename));
      let dest=path.join(dir,filename),n=0;
      while(fs.existsSync(dest)||entries.some(x=>x.active&&x.path===dest))dest=path.join(dir,stem+' ('+(++n)+')'+ext);
      return dest;
    };
    if(!resume){
      let ask=opts.ask!==false;
      if(!ask)try{item.setSavePath(unique());}catch{ask=true;}
      if(ask)item.setSaveDialogOptions({title:'保存下载文件',defaultPath:path.join(dir,filename)});
    }
    const chain=item.getURLChain();
    const entry=resume||{id:randomUUID(),kind,time:Date.now(),filename,received:0,total:item.getTotalBytes(),path:item.getSavePath(),route:route.get(ses),url:/^https?:/.test(chain[0])?chain[0]:null};
    entry.active=true;entry.state='progressing';
    if(!resume)entries.unshift(entry);else resuming.delete(entry.path);
    live.set(entry.id,item);publish();
    let saved=0;
    const update = state => {
      entry.paused = entry.active && item.isPaused();
      entry.state = state; entry.received = item.getReceivedBytes(); entry.total = item.getTotalBytes();
      entry.speed=item.getCurrentBytesPerSecond();
      entry.path = item.getSavePath();
      if(entry.url&&entry.path&&entry.total>entry.received&&entry.received>0){
        entry.resume={path:entry.path,urlChain:chain,mimeType:item.getMimeType(),offset:entry.received,length:entry.total,lastModified:item.getLastModifiedTime(),eTag:item.getETag(),startTime:item.getStartTime()};
      }else delete entry.resume;
      if(entry.active&&Date.now()-saved>2000){saved=Date.now();persist();}
      if (entry.path) entry.filename = path.basename(entry.path);
      publish();
    };
    item.on('updated', (_event, state) => update(state));
    item.once('done', (_event, state) => {
      live.delete(entry.id); entry.active = false; update(state);
      if(state==='completed'&&entry.original&&entry.path!==entry.original){
        try{
          let dest=entry.original,i=1;const ext=path.extname(dest);
          while(fs.existsSync(dest))dest=path.join(path.dirname(dest),path.basename(entry.original,ext)+' ('+(i++)+')'+ext);
          fs.linkSync(entry.path,dest);fs.unlinkSync(entry.path);entry.path=dest;entry.filename=path.basename(dest);delete entry.original;
        }catch{message('已完成，请手动重命名 .partial 文件');}
      }
      persist();publish();
      if(state==='completed'&&prefs.files?.notify&&!isPrivate)new (require('electron').Notification)({title:'下载完成',body:entry.filename}).show();
      message(state === 'completed' ? '下载完成：' + entry.filename : state === 'cancelled' ? '已取消下载：' + entry.filename : '下载中断：' + entry.filename);
    });
    if(resume)setImmediate(()=>{if(live.has(entry.id)&&item.canResume())item.resume();});
  };
  function preserve(){
    if(isPrivate)return;
    for(const [id,item] of live){
      const entry=entries.find(i=>i.id===id);
      if(!entry?.resume||!entry.path||!entry.resume.eTag&&!entry.resume.lastModified)continue;
      try{
        item.pause();
        const source=[entry.path+'.crdownload',entry.path].find(p=>fs.existsSync(p)&&fs.statSync(p).size===item.getReceivedBytes());
        if(!source)continue;
        const size=fs.statSync(source).size;
        if(!size||size>=entry.total)continue;
        const partial=entry.path+'.'+id+'.partial';
        fs.copyFileSync(source,partial,fs.constants.COPYFILE_EXCL);
        entry.original??=entry.path;entry.path=partial;entry.resume.path=partial;entry.resume.offset=entry.received=size;
        entry.state='interrupted';entry.active=false;entry.paused=false;
        live.delete(id);item.removeAllListeners('updated');item.removeAllListeners('done');item.cancel();
      }catch(e){message('无法保留部分下载 '+entry.filename);}
    }
    persist();
  }
  const attached=new Map();
  function attach(ses,id){if(!attached.has(ses)){route.set(ses,id);const handler=onDownload.bind(null,ses);attached.set(ses,handler);ses.on('will-download',handler);}}
  attach(browsing);
  return {
    attach,preserve,
    retry(ses,item){
      const e=entries.find(x=>x.id===item.id);
      if(!e||e.active||!e.url)return;
      if(e.resume&&(e.resume.eTag||e.resume.lastModified)&&fs.existsSync(e.path)&&fs.statSync(e.path).size===e.resume.offset&&!resuming.has(e.path)&&dialog.showMessageBoxSync(owner(),{message:'尝试从已有文件继续下载？',detail:e.path,buttons:['重新下载','续传'],cancelId:0})===1){
        resuming.set(e.path,e);
        try{return ses.createInterruptedDownload(e.resume);}catch{resuming.delete(e.path);}
      }
      ses.downloadURL(e.url);
    },
    dispose(){persist();for(const [ses,fn] of attached)ses.off('will-download',fn);for(const item of live.values())item.cancel();},
    snapshot,
    toggle(id){
      const item=live.get(id),entry=entries.find(x=>x.id===id);
      if(!item||!entry)return;
      if(item.isPaused() || item.getState()==='interrupted'){
        if(!item.canResume())throw Error('服务器不支持继续下载。');
        item.resume();
      }else item.pause();
      entry.paused=item.isPaused();publish();
    },
    cancel(id) { const item = live.get(id); if (item) item.cancel(); return snapshot(); },
    reveal(id) {
      const entry = entries.find(item => item.id === id);
      if (!entry || entry.state !== 'completed' || !entry.path || !fs.existsSync(entry.path)) throw new Error('下载文件不存在或尚未完成。');
      shell.showItemInFolder(entry.path);
    },
    clear() { for (let i = entries.length - 1; i >= 0; i--) if (!live.has(entries[i].id)) entries.splice(i, 1);persist(); publish(); return snapshot(); }
  };
};

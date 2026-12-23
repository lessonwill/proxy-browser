const fs=require('node:fs'),{randomUUID}=require('node:crypto');
module.exports=({prefs,win,dialog,history,browsing,expose,updatePrefs,targetURL,saveBookmarks,bookmarks,undo,downloads,routes,actions,isPrivate})=>{
  const confirm=async message=>(await dialog.showMessageBox(win,{message,buttons:['取消','继续'],cancelId:0})).response===1;
  expose('choose-bookmarks',async()=>{
    const {filePaths}=await dialog.showOpenDialog(win,{title:'选择 Chrome 或 Edge 导出的书签 HTML 或 Bookmarks 文件',properties:['openFile']});
    const file=filePaths[0];if(!file)return;
    if(fs.statSync(file).size>30000000)throw Error('文件过大');
    return fs.readFileSync(file,'utf8');
  });
  expose('bookmarks-batch',async({op,ids=[],items=[],folder,tags,from})=>{
    const current=bookmarks(),selected=new Set(ids),rows=current.filter(i=>selected.has(i.id));
    if(op==='undo'){
      const last=undo();if(!last||last.after!==current)throw Error('没有可撤销的修改');
      return saveBookmarks(last.before,false);
    }
    if(op==='import'){
      if(!items.length||items.length>50000)throw Error('未找到可导入的链接或超过 5 万条');
      const incoming=items.map(x=>({url:targetURL(x.url),id:randomUUID(),title:String(x.title||x.url).slice(0,250),folder:String(x.folder||'').slice(0,240),note:String(x.note||'').slice(0,2000),tags:String(x.tags||'').slice(0,200),pinned:!!x.pinned}));
      if(await confirm('添加 '+incoming.length+' 条收藏？'))return saveBookmarks([...bookmarks(),...incoming]);
    }else if(op==='rename'&&from){
      const dest=String(folder).trim().split('/').filter(Boolean).join('/');
      if(!dest||dest.length>200)throw Error('请输入有效的文件夹路径');
      saveBookmarks(current.map(i=>i.folder===from||i.folder?.startsWith(from+'/')?{...i,folder:dest+i.folder.slice(from.length)}:i));
    }else if(op==='merge'){
      const map=new Map();
      for(const item of current){
        const prev=map.get(item.url);
        if(!prev)map.set(item.url,item);
        else map.set(item.url,{...prev,pinned:prev.pinned||item.pinned,tags:[...new Set([prev.tags,item.tags].filter(Boolean))].join(' '),note:[...new Set([prev.note,item.note].filter(Boolean))].join('\n')});
      }
      if(map.size===current.length)throw Error('没有重复网址');
      if(await confirm('合并 '+(current.length-map.size)+' 条重复网址，保留首项的文件夹和名称？')&&current===bookmarks())saveBookmarks([...map.values()]);
    }else if(op==='delete'||op==='edit'){
      if(!rows.length)throw Error('请先勾选收藏');
      saveBookmarks(op==='delete'?current.filter(i=>!selected.has(i.id)):current.map(i=>!selected.has(i.id)?i:{...i,folder:folder??i.folder,tags:tags??i.tags}));
    }else if(op==='open'){
      if(rows.length>10&&!await confirm('打开 '+rows.length+' 个标签页？'))return;
      for(const i of rows)await actions.get('new-address')(i.url);
    }else if(op==='check'){
      if(!rows.length||rows.length>30)throw Error('每次请选择 1 到 30 个收藏');
      if(!await confirm('访问选定的 '+rows.length+' 个网址检查状态？仅请求响应头，不发送 Cookie。'))return;
      const report=[];
      for(const i of rows){
        try{
          const ses=await routes.forURL(i.url);
          const res=await ses.fetch(i.url,{method:'HEAD',credentials:'omit',redirect:'manual',signal:AbortSignal.timeout(5000)});
          report.push(i.title+' · HTTP '+res.status);
        }catch{report.push(i.title+' · 连接失败');}
      }
      return report;
    }
  });
  expose('timeline',q=>history.timeline?.(q)||[]);
  expose('remove-visits',ids=>history.removeMany?.(ids));
  expose('library-settings',()=>({days:prefs.days,closed:(prefs.closedWindows||[]).map(doc=>Array.isArray(doc)?doc:doc.urls),...prefs.files}));
  expose('choose-directory',async()=> (await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})).filePaths[0]);
  expose('library-save',async d=>{
    if(d.days!=null){
      const days=Math.min(36500,Math.max(0,Math.round(+d.days||0)));
      if(days&&!await confirm('永久清除 '+days+' 天前的历史并应用保留期限？'))return;
      prefs.days=days;history.prune?.();
    }else prefs.files={dir:d.dir,ask:d.ask,notify:d.notify,category:d.category};
    updatePrefs();
  });
  expose('library-export',async({html,q})=>{
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:html?'bookmarks.html':'history.json'});
    if(filePath)fs.writeFileSync(filePath,html||JSON.stringify(history.timeline?.({...q,limit:-1})||[],null,2));
  });
  expose('download-action',async({id,op})=>{
    const item=downloads.snapshot().find(x=>x.id===id);if(!item)return;
    if(op==='open'&&item.state==='completed'&&fs.existsSync(item.path)&&await confirm('用默认程序打开此文件？\n'+item.path)){
      const failure=await require('electron').shell.openPath(item.path);if(failure)throw Error(failure);
    }
    if(!item.url)return;
    if(op==='copy')require('electron').clipboard.writeText(item.url);
    if(op==='retry'){
      const ses=await routes.forURL(item.url,item.route);
      downloads.retry(ses,item);
    }
  });
};

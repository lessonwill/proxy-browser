const {app,dialog,clipboard,shell,Notification}=require('electron');
const path=require('node:path'),fs=require('node:fs');
const textValue=v=>/^[\s]*[=+\-@]/.test(v)?"'"+v:v;
const encode=(rows,csv)=>rows.map(row=>row.map(value=>{
  const v=textValue(String(value).replace(/[\r\n\t]+/g,' '));
  return csv?'"'+v.replaceAll('"','""')+'"':v;
}).join(csv?',':'\t')).join('\r\n');
async function merge(pages){
  const {PDFDocument}=require('pdf-lib'),doc=await PDFDocument.create();
  for(const wc of pages){
    const pdf=await PDFDocument.load(await wc.printToPDF({printBackground:true,pageSize:'A4'}));
    for(const p of await doc.copyPages(pdf,pdf.getPageIndices()))doc.addPage(p);
  }
  return doc.save();
}
function shortcutArgs(url,profile,identity){
  return (app.isPackaged?'':'"'+app.getAppPath()+'" ')+'--site='+encodeURIComponent(url)+' --profile='+profile+(identity?' --container='+identity:'');
}
module.exports=({launchExe=process.execPath,win,prefs,profile,boxes,tabs,expose,active,actions,status,updatePrefs,openApp,targetURL,saveData,readData,dataDir,isPrivate})=>{
  const notes=path.join(dataDir,'notes.json');
  let memory={};
  const entries=()=>isPrivate?memory:readData(notes,{});
  const current=()=>tabs.find(t=>t.contents&&t.contents===active());
  const page=()=>{const t=current();if(!t?.url)throw Error('请打开网页');return t;};
  expose('office',()=>({top:win.isAlwaysOnTop(),interval:current()?.minutes||0,note:entries()[current()?.url]||'',keys:prefs.keys||{}}));
  expose('top',()=>win.setAlwaysOnTop(!win.isAlwaysOnTop()));
  expose('bulk',async text=>{
    const urls=text.trim().split(/\s+/).filter(Boolean).map(targetURL);
    if(!urls.length||urls.length>50)throw Error('请输入 1–50 个网址');
    for(const url of urls)await actions.get('new-address')(url);
  });
  expose('table-list',()=>page().contents.executeJavaScript("Array.from(document.tables||document.querySelectorAll('table'),t=>(t.caption?.innerText||t.rows[0]?.innerText||'').slice(0,80)+' · '+t.rows.length+' 行')"));
  expose('table',async({index,csv})=>{
    if(!Number.isInteger(+index))throw Error('请选择表格');
    const data=await page().contents.executeJavaScript("Array.from(document.querySelectorAll('table')["+Number(index)+"].rows,r=>Array.from(r.cells,c=>c.innerText))");
    if(!csv){clipboard.writeText(encode(data,false));status('已复制，可粘贴到 Excel');return;}
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'table.csv'});
    if(filePath)fs.writeFileSync(filePath,'\ufeff'+encode(data,true));
  });
  expose('pdf-set',async ids=>{
    const selected=tabs.filter(t=>ids.includes(t.id)&&t.url&&!t.internal&&!t.asleep&&!t.failure);
    if(!selected.length||selected.length!==ids.length)throw Error('请先加载所选网页');
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'pages.pdf'});
    if(filePath)await fs.promises.writeFile(filePath,await merge(selected.map(t=>t.contents)));
  });
  expose('note',text=>{
    const url=page().url,all=entries();
    if(text.trim())all[url]=text.slice(0,20000);else delete all[url];
    if(isPrivate)memory=all;else saveData(notes,all);
  });
  expose('highlight',()=>page().contents.executeJavaScript("(()=>{const s=getSelection();if(!s.rangeCount||s.isCollapsed)return false;const r=s.getRangeAt(0);const mark=document.createElement('mark');mark.append(r.extractContents());r.insertNode(mark);s.removeAllRanges();return true})()"));
  expose('monitor',async minutes=>{
    const t=page(),wc=t.contents,url=t.url;
    clearInterval(t.monitor);t.minutes=0;t.monitor=null;
    if(!(+minutes>=1))return;
    const read=()=>wc.executeJavaScript("document.body.innerText.slice(0,500000)");
    let last=await read();
    t.minutes=Math.min(+minutes,1440);
    t.monitor=setInterval(async()=>{
      if(wc.isDestroyed()||t.url!==url||t.edited){clearInterval(t.monitor);t.monitor=null;t.minutes=0;return;}
      if(wc.isLoading())return;
      try{
        await wc.loadURL(url);if(wc.getURL()!==url)return;
        const next=await read();if(last!==next){last=next;status('监控的网页有变化');if(!isPrivate)new Notification({title:'网页有变化',body:t.title}).show();}
      }catch{status('未能检查网页变化');}
    },60000*t.minutes);
    wc.once('destroyed',()=>clearInterval(t.monitor));
  });
  expose('keys',keys=>{
    const shortcuts={};
    for(const [name,code] of Object.entries(keys))if(code&&['office','pageTools','workspaces','tasks','tabSearch','display'].includes(name)){
      if(!/^Ctrl\+Alt\+[A-Z0-9]$/.test(code)||Object.values(shortcuts).includes(code))throw Error('请使用不重复的 Ctrl+Alt+字母或数字');
      shortcuts[name]=code;
    }
    prefs.keys=shortcuts;updatePrefs();
  });
  expose('app-window',()=>openApp(page().url,page().route,page().line));
  expose('desktop-link',async()=>{
    const t=page();
    const box=t.route&&boxes.list().find(i=>i.id===t.route);
    if(t.line)throw Error("Shortcuts cannot store a tab proxy.");
    if(isPrivate||t.route&&(!box||box.temporary))throw Error('请使用普通标签页或永久容器创建快捷方式');
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('desktop'),((box?box.name+' - ':'')+t.title).replace(/[<>:"/\\|?*]/g,'_').slice(0,70)+'.lnk'),filters:[{name:'快捷方式',extensions:['lnk']}]});
    if(!filePath)return;
    const args=shortcutArgs(t.url,profile.id,box?.id);
    if(!shell.writeShortcutLink(filePath,'create',{target:launchExe,args,description:'独立应用窗口'}))throw Error('无法创建快捷方式');
  });
};
Object.assign(module.exports,{merge,encode,shortcutArgs});

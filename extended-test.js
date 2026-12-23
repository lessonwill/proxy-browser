const {app,Menu,dialog,BrowserWindow}=require('electron'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');

module.exports=async ctx=>{
  const {win,browsing,tabs,root}=ctx;
  const ui=source=>win.webContents.executeJavaScript(source);
  const invoke=(method,v)=>ui('browserAPI['+JSON.stringify(method)+']('+JSON.stringify(v)+')');
  const call=(name,v)=>ui('browserAPI.action('+JSON.stringify(name)+','+JSON.stringify(v)+')');
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wc=tabs[0].contents;
  const wait=async fn=>{for(let n=0;n<80;n++){if(await fn())return;await delay(65);}throw Error('Timeout '+fn);};
  const mock=async(req)=>new Response('<!DOCTYPE html><title>Audit</title><a href="https://sample.invalid/">Sample</a><main><h1>Reader Test</h1><input autocomplete="name"></main>',{headers:{'Content-Type':'text/html'}});
  await browsing.protocol.handle('https',mock);
  const http=require('node:http');
  const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Test</title><main><h1>Reader Test</h1><p>Local web page for saving.</p></main>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  await wc.loadURL('http://127.0.0.1:'+server.address().port+'/');
  await delay(400);
  const saved=path.join(root,'test-results','audit-'+Date.now());fs.mkdirSync(saved,{recursive:true});
  const choose=dialog.showSaveDialog,open=dialog.showOpenDialog,confirm=dialog.showMessageBox;
  try{
    dialog.showMessageBox=async()=>({response:1});
    for(const type of ['HTMLOnly','HTMLComplete','MHTML']){
      const filename=path.join(saved,'audit-'+type+(type==='MHTML'?'.mhtml':'.html'));
      dialog.showSaveDialog=async()=>({filePath:filename});
      await call('save-page',type);
      await wait(()=>fs.existsSync(filename));assert.ok(fs.statSync(filename).size>80);console.log(type,'PASS');
    }
    server.close();await wc.loadURL('https://example.invalid/');
    const pdf=path.join(saved,'audit.pdf');dialog.showSaveDialog=async()=>({filePath:pdf});
    await call('print-document',{op:'pdf',size:'A5',horizontal:true,scale:85,range:'1',margin:8});
    const doc=await require('pdf-lib').PDFDocument.load(fs.readFileSync(pdf));
    assert.equal(doc.getPageCount(),1);const size=doc.getPage(0).getSize();assert.ok(size.width>size.height);
    console.log('Landscape PDF page',size);
    const id=await invoke('newTab','https://two.invalid');await tabs[1].ready;
    win.setSkipTaskbar(true);win.setPosition(-15000,-15000);win.showInactive();await delay(850);await invoke('activateTab',tabs[0].id);
    await call('mute',id);assert.equal(tabs[1].contents.isAudioMuted(),true);
    await call('select',[id,tabs[0].id]);assert.equal((await invoke('state')).selection.length,2);
    let preview;
    await wait(async()=>!!(preview=await call('preview',id)));assert.match(preview,/^data:image/);assert.ok(require('electron').nativeImage.createFromDataURL(preview).getSize().width>=275);
    console.log('Hover image, mute, multiselect passed');
    await call('contact',{name:'Fictional contact'});await call('contact',{fill:true});
    await wait(()=>wc.executeJavaScript("document.querySelector('input').value==='Fictional contact'"));
    console.log('Contact field passed');
    const routeFile=path.join(saved,'route-audit.json');
    dialog.showSaveDialog=async()=>({filePath:routeFile});
    const route=await call('save-route',{name:'temporary',mode:'fixed_servers',server:'http://127.0.0.1:8081',user:'test',password:'synthetic'});
    await call('rules',[{domain:'audit.invalid',id:route.items.at(-1).id}]);
    await call('export-routes');const doc2=JSON.parse(fs.readFileSync(routeFile));
    assert.ok(!doc2.items.some(i=>'secret' in i));await call('remove-route',route.items.at(-1).id);
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[routeFile]});
    const now=await call('import-routes');assert.equal(now.rules.at(-1).id,now.items.at(-1).id);
    await call('remove-route',now.items.at(-1).id);console.log('Route round trip passed');
    const savedMenu=Menu.prototype.popup;let entries;Menu.prototype.popup=function(){entries=this.items;};
    try{await invoke('menu');assert.ok(entries.find(e=>e.label==='设置'));}finally{Menu.prototype.popup=savedMenu;}
    const n=await call('tasks');
    assert.ok(n.items.some(i=>i.pid>0&&i.mem>0));
    await call('performance',{clear:true});
    console.log('Metrics and clear passed');
  }finally{Object.assign(dialog,{showSaveDialog:choose,showOpenDialog:open,showMessageBox:confirm});}
  console.log('Extended verification PASS');
};

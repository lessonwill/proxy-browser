
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
module.exports=async({win,tabs,browsing,app,root})=>{
 const ui=code=>win.webContents.executeJavaScript(code);
 const invoke=(method,value)=>ui('window.browserAPI['+JSON.stringify(method)+']('+JSON.stringify(value)+')');
 const wait=async check=>{for(let i=0;i<100;i++){if(await check())return;await new Promise(r=>setTimeout(r,30));}throw Error('Manager timeout');};
 const original=tabs[0];
 await browsing.protocol.handle('https',()=>new Response('<title>管理页面测试</title><h1>Original page</h1>',{headers:{'Content-Type':'text/html; charset=utf-8'}}));
 await original.contents.loadURL('https://manager.browser-test.invalid/');
 await invoke('saveBookmark',{title:'管理页面测试',folder:'工作/测试',url:'https://manager.browser-test.invalid/',pinned:true});
 await ui("document.getElementById('star').click()");
 await wait(()=>ui("!document.getElementById('bookmark-editor').hidden"));
 assert.equal(await ui("document.getElementById('bookmark-url').value"),'https://manager.browser-test.invalid/');
 assert.equal(await ui("$('bookmark-folder').value"),'工作/测试');
 await ui("document.getElementById('cancel-bookmark').click()");
 for(const kind of ['bookmarks','history','downloads']){
   await ui("document.getElementById('toggle-"+kind+"').click()");
   if(kind==='downloads'){await wait(()=>ui("!$('bubble').hidden"));await ui("$('all-downloads').click()");}
   await wait(async()=>{const s=await invoke('state');return s.tabs.find(t=>t.id===s.activeTabId)?.internal===kind;});
   await wait(()=>ui("!document.getElementById('"+kind+"-panel').hidden"));
   const state=await invoke('state'); assert.equal(state.sidebarVisible,false);
   const before=state.tabs.length; await invoke('openManager',kind); assert.equal((await invoke('state')).tabs.length,before);
   const bounds=await ui("(()=>{const r=document.getElementById('"+kind+"-panel').getBoundingClientRect();return {x:r.x,width:r.width,total:innerWidth};})()");
   assert.equal(bounds.x,0);assert.ok(Math.abs(bounds.width-bounds.total)<1);
   await invoke('reload');assert.equal((await invoke('state')).tabs.length,before);
 }
 await invoke('openManager','bookmarks');
 await ui("document.getElementById('bookmark-search').value='不存在的收藏';document.getElementById('bookmark-search').dispatchEvent(new Event('input'))");
 assert.equal(await ui("document.querySelectorAll('#bookmark-list .entry').length"),0);
 await ui("document.getElementById('bookmark-search').value='';document.getElementById('bookmark-search').dispatchEvent(new Event('input'))");
 await invoke('openManager','history');
 await wait(()=>ui("document.querySelectorAll('#history-list .entry').length>0"));
 await invoke('activateTab',original.id);
 assert.equal(await ui("document.getElementById('history-panel').hidden"),true);
 assert.equal(original.view.getBounds().x,0);
 for(const [key,kind]of [['h','history'],['j','downloads']]){
  win.webContents.sendInputEvent({type:'keyDown',keyCode:key,modifiers:['control']});
  win.webContents.sendInputEvent({type:'keyUp',keyCode:key,modifiers:['control']});
  await wait(async()=>{const s=await invoke('state');return s.tabs.find(t=>t.id===s.activeTabId)?.internal===kind;});
 }
 await invoke('openManager','history'); const count=tabs.length;
 await invoke('navigate','https://manager.browser-test.invalid/opened');
 assert.equal(tabs.length,count+1); await tabs[tabs.length-1].ready;
 assert.equal(original.contents.isDestroyed(),false);
 await invoke('openManager','downloads');
 await ui("renderDownloads([{filename:'项目资料.pdf',path:'C:/Downloads/项目资料.pdf',state:'completed',received:20480,total:20480,active:false,id:'fixture'}])");
 win.setContentSize(900,650); await new Promise(r=>setTimeout(r,100));
 await wait(()=>ui("document.getElementById('downloads-panel').getBoundingClientRect().width>=innerWidth-0.99"));
 const folder=path.join(root,'test-results');fs.mkdirSync(folder,{recursive:true});
 fs.writeFileSync(path.join(folder,'manager-downloads.png'),(await win.webContents.capturePage()).toPNG());
 await invoke('openManager','bookmarks');
 fs.writeFileSync(path.join(folder,'manager-bookmarks.png'),(await win.webContents.capturePage()).toPNG());
 await invoke('openManager','history');
 fs.writeFileSync(path.join(folder,'manager-history.png'),(await win.webContents.capturePage()).toPNG());
 for(const tab of [...tabs]) if(!tab.internal) await invoke('closeTab',tab.id);
 for(const tab of [...tabs]) if(tab.internal) await invoke('closeTab',tab.id);
 assert.equal(tabs.length,1); assert.ok(tabs[0].contents);
 const state=await invoke('state');const fixture=state.bookmarks.find(b=>b.url==='https://manager.browser-test.invalid/');
 if(fixture)await invoke('deleteBookmark',fixture.id);
 console.log('MANAGERS TEST PASSED: full width, reuse, bookmark source, search, shortcuts, switching, navigation, last-tab close');
 app.quit();
};

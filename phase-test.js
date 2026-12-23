const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async ctx=>{
  const {win,tabs,phase,browsing,app,root,dataDir}=ctx;
  const ui=code=>win.webContents.executeJavaScript(code);
  const invoke=(method,value)=>ui('browserAPI['+JSON.stringify(method)+']('+JSON.stringify(value)+')');
  const call=(name,value)=>ui('browserAPI.action('+JSON.stringify(name)+','+JSON.stringify(value)+')');
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async fn=>{for(let i=0;i<120;i++){if(await fn())return;await delay(40);}throw Error('Timeout '+fn);};
  const capture=async name=>{
    for(let attempt=1;attempt<=4;attempt++){
      await delay(350);
      try{
        const image=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
        if(image.isEmpty())throw Error('Empty capture');
        fs.writeFileSync(path.join(root,'test-results',name+'.png'),image.toPNG());return;
      }catch(error){if(attempt===4)throw error;}
    }
  };
  const fixture=async()=>{await browsing.protocol.handle('https',()=>new Response('<title>Example</title><h1>Hello</h1>',{headers:{'Content-Type':'text/html'}}));await tabs[0].contents.loadURL('https://demo.invalid/');};
  await wait(()=>ui("typeof browser!=='undefined' && !!active()"));
  if(phase==='phase181'){
    assert(app.isPackaged);
    const bin=path.dirname(process.execPath);
    assert.equal(path.basename(bin),'App');
    assert.equal(fs.readFileSync(path.join(bin,'portable.flag'),'utf8'),'sibling-data-v1');
    assert.deepEqual(fs.readdirSync(path.join(bin,'locales')).sort(),['en-US.pak','zh-CN.pak']);
    assert(require.resolve('pdf-lib').startsWith(path.join(bin,'resources','app','node_modules')+path.sep));
    assert.deepEqual(fs.readdirSync(path.dirname(bin)).sort(),['App','Data','ProxyBrowser.exe']);
    console.log('Portable layout, offline PDF module and locale files checked');
  }else if(phase==='phase180'){
    const pref=await call('product');
    assert.equal(pref.language,'en');assert.equal(pref.webLanguage,'en');
    await wait(()=>ui("document.documentElement.lang==='en'"));
    await ui('settingsPage()');
    assert.deepEqual(await ui("Array.from($('preferences-panel').querySelectorAll('select'),s=>s.value).slice(0,2)"),['en','en']);
    assert.equal(await ui("$('preferences-panel').querySelector('h1').textContent"),'Settings');
    const {websiteLocale,languagePreferences}=require('./controls');
    assert.equal(websiteLocale({language:'zh'}),'en-US');
    assert.equal(websiteLocale({language:'zh',webLanguage:'ui'}),'zh-CN');
    assert.equal(websiteLocale({language:'en',webLanguage:'zh'}),'zh-CN');
    assert.deepEqual(languagePreferences({}),{language:'en',webLanguage:'en'});
    const {Menu}=require('electron'),popup=Menu.prototype.popup;
    let labels;
    try{Menu.prototype.popup=function(){labels=this.items.map(i=>i.label);};await invoke('menu');assert.ok(labels.includes('Settings')&&labels.includes('Multi-account containers'));}
    finally{Menu.prototype.popup=popup;}
    const http=require('node:http'),seen=[];
    const server=http.createServer((req,res)=>{seen.push(req.headers['accept-language']);res.end('Local language test');});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const url='http://127.0.0.1:'+server.address().port+'/';
    try{
      const box=await call('container-save',{name:'Language check',temporary:true});
      const id=await call('container-open',{id:box.id});
      const t=tabs.find(t=>t.id===id);await t.ready;
      await invoke('openPrivate');
      const incognito=[...ctx.windows].find(w=>w.isPrivate);
      for(const tab of [tabs[0],t,incognito.tabs[0]]){
        await tab.contents.loadURL(url);
        assert.equal(await tab.contents.executeJavaScript('navigator.language'),'en-US');
      }
      assert(seen.length>=3&&seen.every(h=>/^en-US/.test(h)));
      console.log('English UI, settings, menus and website languages verified in regular, container and private tabs');
      incognito.win.close();
      await invoke('openManager','home');
      await wait(()=>ui("!!document.querySelector('#home-page form')"));
      await wait(()=>ui("document.querySelector('#home-page input').placeholder.includes('Search')"));
      await wait(()=>ui("!$('home-page').hidden && document.querySelector('.tab.active .tab-label').textContent.includes('New tab')"));
      await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
      await delay(500);
      await capture('english-default-home');
    }finally{server.closeAllConnections();server.close();}
  }else if(phase==='phase5'){
    await fixture();
    console.log('Device scale',await ui('devicePixelRatio'));
    const id=await invoke('newTab','https://two.invalid/');await tabs[1].ready;
    await call('group',{id,name:'Work',color:'#1668bb'});
    const group=tabs[1].group;assert.ok(group);
    await call('group',{group,collapse:true});await invoke('activateTab',tabs[0].id);
    await wait(()=>ui("document.querySelectorAll('.tab').length===1"));
    await call('group',{group,collapse:true});
    await invoke('closeTab',id);await ui("$('tab-search').click()");
    await wait(()=>ui("$('tools').innerText.includes('two.invalid')"));
    await ui("dismissBubble()");await call('reopen',id);await tabs.at(-1).ready;
    const list=await invoke('saveBookmark',{url:'https://demo.invalid/',title:'test bookmark',folder:'Folder',pinned:true});
    await wait(()=>ui("document.querySelector('.quick-link')!==null"));
    assert.equal(await ui("addressResults('demo',[])[0].kind"),'tab');
    await call('bookmark-move',{id:list.find(x=>x.title==='test bookmark').id,folder:'Examples'});
    await call('look',{compact:true,radius:12,hide:['forward']});
    await wait(()=>ui("$('forward').hidden && $('chrome').offsetHeight===104"));
    await call('hint',{link:'https://demo.invalid'});await call('hint',null);
    await call('look',{radius:24});
    await invoke('openManager','bookmarks');win.setContentSize(900,660);
    await wait(()=>ui("$('chrome').offsetHeight===116"));
    assert.equal(await ui("document.documentElement.scrollWidth<=innerWidth+1"),true);
    await capture('phase5');
    await invoke('deleteBookmark',list.find(x=>x.title==='test bookmark').id);
  }else if(phase==='phase7'){
    const http=require('node:http');
    let authenticated=false;
    const server=http.createServer((req,res)=>{
      if(req.url==='/block.pac'){
        res.writeHead(200,{'Content-Type':'application/x-ns-proxy-autoconfig'});
        res.end('function FindProxyForURL(url,host){return "DIRECT";}');return;
      }
      if(req.url==='/pac'){
        res.writeHead(200,{'Content-Type':'application/x-ns-proxy-autoconfig'});
        res.end('function FindProxyForURL(url,host){return "PROXY 127.0.0.1:'+server.address().port+'";}');return;
      }
      if(req.url.includes('secure.route.invalid')){
        if(!req.headers['proxy-authorization']){res.writeHead(407,{'Proxy-Authenticate':'Basic realm="local"'});res.end();return;}
        authenticated=req.headers['proxy-authorization']==='Basic '+Buffer.from('user:synthetic-password').toString('base64');
      }
      res.end('<title>routed</title>');
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    try{
      const serverURL='http://127.0.0.1:'+server.address().port;
      const state=await call('save-route',{name:'Test',server:serverURL,mode:'fixed_servers',bypass:'*.skip.invalid',user:'user',password:'synthetic-password'});
      assert.ok(!JSON.stringify(state).includes('synthetic-password'));
      assert.ok(!fs.readFileSync(path.join(dataDir,'routes.json'),'utf8').includes('synthetic-password'));
      const id=state.items.at(-1).id;
      await call('rules',[{domain:'route.invalid',id}]);
      await invoke('navigate','http://work.route.invalid/path');
      await tabs.at(-1).ready;
      assert.equal(tabs.at(-1).contents.getTitle(),'routed');
      assert.notEqual(tabs.at(-1).contents.session,browsing);
      assert.equal(await tabs.at(-1).contents.session.resolveProxy('https://a.skip.invalid'),'DIRECT');
      await tabs.at(-1).contents.loadURL('http://secure.route.invalid/auth');
      assert.equal(authenticated,true);
      console.log('HTTP 407 challenge and Basic authentication passed');
      authenticated=false;
      await call('activate-route',id);
      await invoke('activateTab',tabs[0].id);
      await call('rules',[]);
      assert.equal((await invoke('checkProxy','http://secure.route.invalid/probe')).httpStatus,200);
      assert.ok(authenticated);console.log('Authenticated proxy diagnostic PASS');
      assert.equal(await browsing.resolveProxy('https://demo.invalid/'),'PROXY '+new URL(serverURL).host);
      await call('activate-route','system');await call('remove-route',id);
      await invoke('applyProxy',{mode:'pac_script',server:serverURL+'/pac'});
      assert.equal(await browsing.resolveProxy('https://pac.invalid/'),'PROXY '+new URL(serverURL).host);
      console.log('Local PAC verified');
      await invoke('applyProxy',{mode:'pac_script',strict:true,server:serverURL+'/pac'});
      assert.equal((await browsing.fetch('http://test.invalid/')).status,200);
      await invoke('applyProxy',{mode:'pac_script',strict:true,server:serverURL+'/block.pac'});
      await assert.rejects(browsing.fetch(serverURL+'/forbidden'));
      const policy=require('./route-policy');
      assert.equal(await policy.proxyAllowed({resolveProxy:async()=>'PROXY proxy.invalid:80; DIRECT'},serverURL),false);
      assert.deepEqual(policy.normalizeRules([{id:'a'}],[{domain:'*.Example.com',id:'system'},{domain:'work.example.com.',id:'a'}]).map(r=>r.id),['a','system']);
      assert.throws(()=>policy.normalizeRules([{id:'a'}],[{domain:'example.com',id:'system'},{domain:'Example.com.',id:'a'}]));
      const bad=path.join(dataDir,'invalid-routes-test.json');fs.writeFileSync(bad,'{"items":');
      assert.throws(()=>policy.readRoutes(bad,x=>x));assert.equal(fs.readFileSync(bad,'utf8'),'{"items":');
      console.log('Strict PAC, rule precedence and corrupt file protection PASS');
      await invoke('applyProxy',{mode:'system'});
      await ui("$('toggle-settings').click()");await wait(()=>ui("!$('bubble').hidden&&$('tools').innerText.includes(locale==='en'?'System':'跟随系统')"));
      await ui("$('toggle-settings').dispatchEvent(new MouseEvent('contextmenu'))");await wait(()=>ui("!!$('routes').childElementCount"));
    }finally{server.closeAllConnections();server.close();}
  }else if(phase==='phase13'){
    await fixture();
    await call('permission',{url:'https://demo.invalid',name:'audio',value:'allow'});
    await call('permission',{url:'https://demo.invalid',name:'video',value:'block'});
    const state=await call('privacy');
    assert.equal(state.sites[state.current].video,false);assert.equal(state.sites[state.current].audio,true);
    await browsing.cookies.set({url:'https://demo.invalid',name:'marker',value:'private'});
    const cookies=await call('cookies');const marker=cookies.find(t=>t.name==='marker');
    assert.ok(marker&&!('value' in marker));
    const id=await call('open-profile',{name:'Isolated'});
    const other=[...ctx.windows].find(w=>w.profile===id);
    assert.notEqual(other.browsing,browsing);
    assert.equal((await other.browsing.cookies.get({name:'marker'})).length,0);
    await other.win.webContents.executeJavaScript("browserAPI.applyProxy({mode:'system'})");
    assert.deepEqual((await invoke('state')).config,ctx.config);
    await call('cookie-remove',marker);assert.ok(!(await call('cookies')).some(t=>t.name==='marker'));
    other.win.close();
    await ui('privacyPanel()');await wait(()=>ui("!$('bubble').hidden"));
  }else if(phase==='phase8'){
    await fixture();const id=await invoke('newTab','https://second.invalid/');await tabs[1].ready;
    await call('split',tabs[0].id);
    assert.ok(tabs[0].view.getBounds().x>=tabs[1].view.getBounds().width);
    await call('split',null);await call('vertical');assert.equal(tabs[1].view.getBounds().x,192);
    await call('vertical');await call('lock',id);await invoke('closeTab',id);assert.equal(tabs.length,2);
    await call('lock',id);await call('workspace',{name:'Work'});assert.equal((await call('workspaces')).at(-1).urls.length,2);
    await call('window');const other=[...ctx.windows].find(c=>c.win!==win);
    assert.ok(other&&other.browsing===browsing);
    const token=await call('drag',id);
    await other.win.webContents.executeJavaScript("browserAPI.action('drop',"+JSON.stringify(token)+")");
    await wait(()=>tabs.length===1&&other.tabs.some(t=>t.url==='https://second.invalid/'));
    const execOther=code=>other.win.webContents.executeJavaScript(code);
    const first=other.tabs[0].id;
    await execOther("browserAPI.action('group',{name:'Restored group',color:'#136bc4',id:"+first+"})");
    await execOther("browserAPI.newTab('https://third.invalid/')");await other.tabs.at(-1).ready;
    await execOther('browserAPI.activateTab('+first+')');
    other.win.close();await wait(()=>!ctx.windows.has(other));
    assert.equal((await call('library-settings')).closed[0].length,2);
    assert.equal(await call('restore-window',0),2);
    const restored=[...ctx.windows].find(c=>c.win!==win);
    const snapshot=await restored.win.webContents.executeJavaScript('browserAPI.state()');
    assert.equal(snapshot.tabs.length,2);
    assert.equal(snapshot.groups[snapshot.tabs[0].group].name,'Restored group');
    assert.equal(snapshot.activeTabId,snapshot.tabs[0].id);assert.equal(tabs.length,1);
    restored.win.close();
    console.log('Closed window restored with group and active tab PASS');
  }else if(phase==='phase6'){
    await fixture();
    await call('home-save',{mode:'local',engine:'https://www.bing.com/search?q=%s',starts:[],links:[{name:'Docs',url:'https://docs.invalid/',group:'工作'}]});
    await invoke('openManager','home');
    await wait(()=>ui("$('home-page').innerText.includes('Docs')"));
    win.setContentSize(960,710);
    await wait(()=>ui("$('home-page').getBoundingClientRect().width>800"));
    await capture('phase6');
    await ui("document.querySelector('.add-shortcut').click(); const fields=document.querySelectorAll('#tools input');fields[0].value='News';fields[1].value='news.invalid';fields[2].value='工作';$('tools').querySelector('.primary').click()");
    await wait(()=>ui("document.querySelectorAll('.home-links [draggable=true]').length===2"));
    await ui("(()=>{const [a,b]=document.querySelectorAll('.home-links [draggable=true]'),dataTransfer=new DataTransfer();b.dispatchEvent(new DragEvent('dragstart',{dataTransfer}));a.dispatchEvent(new DragEvent('drop',{dataTransfer}));})()");
    await wait(async()=>(await call('home-data')).home.links[0].name==='News');
    await wait(()=>ui("document.querySelector('.home-links [draggable=true] span')?.textContent==='News'"));
    await ui("document.querySelector('.home-links [draggable=true]').dispatchEvent(new MouseEvent('contextmenu'))");
    assert.equal(await ui("document.querySelector('#tools input').value"),'News');
    await ui("dismissBubble()");
    console.log('Add, drag and edit shortcuts PASS');
    const count=tabs.length;await invoke('navigate','test query');
    await wait(()=>tabs.some(t=>t.url==='https://www.bing.com/search?q=test%20query'));
    assert.equal(tabs.length,count);
    await call('home-save',{mode:'local',starts:[],links:[]});
  }else if(phase==='phase10'){
    await fixture();const wc=tabs[0].contents;
    await call('display-save',{mode:'fixed',width:2050,zoom:115,text:125,bars:true,defaultZoom:95});
    await wait(()=>wc.executeJavaScript('document.documentElement.scrollWidth>=2050'));
    const position=await wc.executeJavaScript('window.scrollTo(1600,0);window.scrollX');
    assert.ok(position>300);console.log('Horizontal scroll',position);
    assert.ok(Math.abs(wc.getZoomFactor()-1.15)<0.001);
    await call('display-save',{mode:'normal',zoom:100,text:100,defaultZoom:100});
    await wait(()=>wc.executeJavaScript('document.documentElement.scrollWidth<=innerWidth+1'));
    await wc.executeJavaScript("document.body.style.minWidth='1900px'");
    await call('display-save',{mode:'fit',zoom:100,text:100,defaultZoom:100});
    assert.ok(wc.getZoomFactor()<0.85);
    await call('display-save',{mode:'normal',zoom:100,text:100,defaultZoom:100});
  }else if(phase==='phase11'){
    await fixture();
    const before=await call('timeline',{query:'demo.invalid'});
    await tabs[0].contents.loadURL('https://demo.invalid/');
    await wait(async()=> (await call('timeline',{query:'demo.invalid'})).length>before.length);
    const visits=await call('timeline',{query:'demo.invalid'});
    await call('remove-visits',[visits[0].id]);
    assert.equal((await call('timeline',{query:'demo.invalid'})).length,visits.length-1);
    const b=await ui("decodeBookmarks(encodeBookmarks([{url:'https://a.test/',title:'A & B',folder:'工作/书签',note:'<text>',tags:'one'}]))");
    assert.equal(b[0].folder,'工作/书签');assert.equal(b[0].note,'<text>');
    assert.equal(await ui("decodeBookmarks('<a href=javascript:alert()>bad</a>').length"),0);
    const id=(await invoke('saveBookmark',b[0])).find(i=>i.url===b[0].url).id;
    await call('bookmarks-batch',{op:'delete',ids:[id]});
    assert.ok((await call('bookmarks-batch',{op:'undo'})).some(i=>i.id===id));
    const dialog=require('electron').dialog,ask=dialog.showMessageBox;
    dialog.showMessageBox=async()=>({response:1});
    try{
      await call('bookmarks-batch',{op:'import',items:b});
      assert.equal((await invoke('state')).bookmarks.filter(i=>i.url===b[0].url).length,2);
      await call('bookmarks-batch',{op:'merge'});
      assert.equal((await invoke('state')).bookmarks.filter(i=>i.url===b[0].url).length,1);
      await call('bookmarks-batch',{op:'rename',from:'工作/书签',folder:'新建/目录'});
      assert.equal((await invoke('state')).bookmarks.find(i=>i.id===id).folder,'新建/目录');
    }finally{dialog.showMessageBox=ask;}
    await invoke('deleteBookmark',id);
    await invoke('openManager','history');await wait(()=>ui("!!document.querySelector('#history-list h3')"));win.setContentSize(1020,760);await wait(()=>ui("!$('history-panel').hidden&&innerWidth<1100"));await capture('phase11');
  }else if(phase==='phase9'){
    await fixture();const wc=tabs[0].contents;
    console.log('Reader');assert.match(await call('read-content','reader'),/Hello/);
    console.log('Source');assert.match(await call('read-content','source'),/h1/);
    await wc.executeJavaScript('document.body.style.height="2400px"');
    win.setContentSize(1030,730);await delay(250);console.log('Full');const page=require('./page'),bytes=await page.full(wc);
    assert.ok(require('electron').nativeImage.createFromBuffer(bytes).getSize().height>=2400);
    console.log("Print");assert.ok((await wc.printToPDF(page.printOptions({size:'A4',range:'1'}))).length>500);
    const dest=path.join(root,'test-results','sample.mhtml');
    console.log('Save');await wc.savePage(dest,'MHTML');assert.ok(fs.statSync(dest).size>100);
    await call('page-options',{ua:'test',interval:5});
    assert.equal((await call('page-options')).ua,'test');await call('page-options',{ua:'',interval:0});
    await wc.executeJavaScript("window.open('https://second.invalid/','_blank')",true).catch(()=>{});
    await wait(()=>tabs.length>1);await tabs.at(-1).ready;
    const dialog=require('electron').dialog,ask=dialog.showMessageBox;
    try{
      const count=tabs.length;
      dialog.showMessageBox=async()=>({response:0});await call('translate');assert.equal(tabs.length,count);
      dialog.showMessageBox=async()=>({response:1});await call('translate');await tabs.at(-1).ready;
      const dest=new URL(tabs.at(-1).url);
      assert.equal(dest.hostname,'translate.google.com');
      assert.equal(dest.searchParams.get('u'),'https://second.invalid/');
      console.log('Translation consent and local interception PASS');
    }finally{dialog.showMessageBox=ask;}
    await ui('printPanel()');await wait(()=>ui("!$('bubble').hidden"));
    assert.match(await ui("$('tools').innerText"),/PDF/);
  }else if(phase==='phase14'){
    await fixture();
    const initial=(await call('tasks')).items.length;
    for(let i=0;i<16;i++){
      const id=await invoke('newTab','https://demo.invalid/'+i);
      await tabs.at(-1).ready;await invoke('closeTab',id);
    }
    assert.equal((await call('tasks')).items.length,initial);
    const wc=tabs[0].contents;
    await call('workspace',{name:'perf'});
    await call('workspace',{index:(await call('workspaces')).length-1});
    await tabs.at(-1).ready;
    await call('performance',{id:tabs[0].id});await wait(()=>!!tabs[0].asleep);
    await invoke('activateTab',tabs[0].id);await tabs[0].ready;
    assert.equal(wc.getURL(),'https://demo.invalid/');
    await call('performance',{limit:200,gpu:true});
    assert.equal((await call('tasks')).limit,200);
    wc.forcefullyCrashRenderer();
    await wait(()=>ui("!$('network-error').hidden"));
    await call('retry-page');
    await wait(()=>ui("$('network-error').hidden"));
    await wait(()=>!wc.isLoading());assert.match(await wc.executeJavaScript('document.title'),/Example/);
    console.log('Tab churn, sleep, crash recovery, cache and metrics passed');
    const http=require('node:http'),local=http.createServer((req,res)=>res.end('<title>Recovered</title>'));
    await new Promise(r=>local.listen(0,'127.0.0.1',r));const port=local.address().port;
    await new Promise(r=>local.close(r));
    await invoke('applyProxy',{mode:'fixed_servers',server:'http://127.0.0.1:'+port});
    try{
      await wc.loadURL('http://offline.invalid/').catch(()=>{});
      await wait(()=>ui("!$('network-error').hidden"));
      assert.match(tabs[0].failure.code,/PROXY/);
      await new Promise(r=>local.listen(port,'127.0.0.1',r));
      await call('retry-page');
      await wait(()=>wc.getTitle()==='Recovered'&&!tabs[0].failure);
      console.log('Offline proxy error and recovery PASS');
    }finally{local.closeAllConnections();local.close();await invoke('applyProxy',{mode:'system'});}
  }else if(phase==='phase140'){
    const http=require('node:http'),size=64*1024*1024;
    const server=http.createServer((req,res)=>{
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':size,'Content-Disposition':'attachment; filename="large.bin"'});
      let sent=0;
      const timer=setInterval(()=>{if(res.writableNeedDrain)return;res.write(Buffer.alloc(256*1024,7));sent+=256*1024;if(sent>=size){clearInterval(timer);res.end();}},500);
      res.once('close',()=>clearInterval(timer));
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const dest=path.join(root,'test-results','large.bin');
    browsing.once('will-download',(_,item)=>item.setSavePath(dest));
    await invoke('applyProxy',{mode:'fixed_servers',server:'http://127.0.0.1:'+server.address().port});
    await fixture();await invoke('clearDownloads');
    browsing.downloadURL('http://large.invalid/file');
    const start=Date.now(),counts=[],memory=[];
    for(let i=0;i<150;i++){
      const id=await invoke('newTab','https://demo.invalid/stress'+i);await tabs.at(-1).ready;
      await invoke('closeTab',id);
      if(!(i%15)){
        counts.push(require('electron').webContents.getAllWebContents().length);
        memory.push(Math.round(process.memoryUsage().rss/1048576));
        console.log(i,'tabs, live contents',counts.at(-1),'RSS MB',memory.at(-1));
      }
      await delay(900);
    }
    const row=(await invoke('state')).downloads[0];assert.equal(row.state,'completed');
    assert.equal(fs.statSync(dest).size,size);
    assert.ok(fs.readFileSync(dest).every(x=>x===7));
    assert.ok(counts.at(-1)<=counts[0]+2);
    await invoke('applyProxy',{mode:'system'});await invoke('clearDownloads');server.close();
    console.log('64 MiB, 150 tabs, duration',Math.round((Date.now()-start)/1000),'s');
    fs.unlinkSync(dest);
  }else if(phase==='phase12'){
    await fixture();
    const origin='https://demo.invalid';
    for(const username of ['first','second'])await invoke('savePassword',{origin,username,password:'synthetic-test'});
    assert.equal((await call('suggest-accounts')).length,2);
    await call('passwords-page');await wait(()=>ui("!$('passwords-panel').hidden"));
    assert.equal(await ui("$('passwords-panel').getBoundingClientRect().left"),0);
    assert.equal(await ui("generatePassword(25,['ABC','123']).length"),25);
    await ui("$('password-search').value='second';renderPasswords()");
    assert.equal(await ui("$('password-list').childElementCount"),1);
    await call('contact',{name:'Fictional User',tel:'123456'});
    assert.equal((await call('contact')).name,'Fictional User');
    assert.ok(!fs.readFileSync(path.join(dataDir,'contact.enc')).includes('Fictional User'));
    await invoke('activateTab',tabs[0].id);
    const wc=tabs[0].contents;
    await wc.executeJavaScript(`document.body.innerHTML='<form><input name=username><input type=password></form>';document.forms[0].onsubmit=e=>e.preventDefault();document.querySelector('input').value='first';document.querySelector('[type=password]').value='updated';document.forms[0].requestSubmit();`);
    await wait(async()=>!!(await invoke('state')).passwords.pending?.update);
    await wait(()=>ui("!!document.querySelector('#bubble #password-pending') && $('confirm-password').textContent==='更新密码'"));
    assert.equal((await invoke('state')).activeTabId,tabs[0].id);
    await call('never',origin);assert.ok((await invoke('state')).passwords.blocked.includes(origin));
    await call('never',origin);
    const dialog=require('electron').dialog,save=dialog.showSaveDialog,open=dialog.showOpenDialog,ask=dialog.showMessageBox;
    const file=path.join(dataDir,'vault-backup-test.enc');
    try{
      dialog.showSaveDialog=async()=>({filePath:file});
      dialog.showOpenDialog=async()=>({filePaths:[file]});dialog.showMessageBox=async()=>({response:1});
      await call('password-backup');
      assert.ok(!fs.readFileSync(file).includes('synthetic-test'));
      await invoke('deletePassword',(await invoke('state')).passwords.entries[0].id);
      assert.equal((await invoke('state')).passwords.entries.length,1);
      await call('password-restore');
      assert.equal((await invoke('state')).passwords.entries.length,2);
      const helloPath=require.resolve('./hello');require(helloPath);
      const original=require.cache[helloPath].exports;
      let allow=false,shown=0;
      try{
        require.cache[helloPath].exports=async()=>{if(!allow)throw Error('verification canceled');};
        await invoke('activateTab',tabs[0].id);
        const account=(await call('suggest-accounts')).find(a=>a.username==='first');
        dialog.showMessageBox=async(_,box)=>{assert.equal(box.detail,'synthetic-test');shown++;return {response:0};};
        await assert.rejects(call('view-password',account.id));assert.equal(shown,0);
        allow=true;await call('hello',true);await call('view-password',account.id);assert.equal(shown,1);
        allow=false;await assert.rejects(invoke('fillPassword',account.id));await assert.rejects(call('hello',false));
        assert.equal((await invoke('state')).passwords.hello,true);
        allow=true;await invoke('fillPassword',account.id);
        await wait(()=>wc.executeJavaScript("document.querySelector('[type=password]').value==='synthetic-test'"));
        console.log('Simulated Hello approval, rejection, display and secure fill PASS');
      }finally{
        allow=true;await call('hello',false);require.cache[helloPath].exports=original;
      }
    }finally{Object.assign(dialog,{showSaveDialog:save,showOpenDialog:open,showMessageBox:ask});}
  }else if(phase==='phase15'){
    await fixture();const wc=tabs[0].contents;
    await wc.executeJavaScript("document.body.innerHTML='<table><tr><td>测试</td><td>=1</td></tr></table>'");
    assert.equal((await call('table-list')).length,1);
    const office=require('./office');
    assert.equal(office.encode([['A','=2']],false),"A\t'=2");
    await call('note','local');assert.equal((await call('office')).note,'local');await call('note','');
    await call('keys',{office:'Ctrl+Alt+Q'});assert.equal((await call('office')).keys.office,'Ctrl+Alt+Q');
    await call('bulk','https://demo.invalid/a\nhttps://demo.invalid/b');await Promise.all(tabs.map(t=>t.ready));
    assert.equal(tabs.length,3);
    const pdf=await require('pdf-lib').PDFDocument.load(await office.merge(tabs.map(t=>t.contents)));
    assert.equal(pdf.getPageCount(),3);
    await call('monitor',5);assert.equal((await call('office')).interval,5);await call('monitor',0);
    await call('app-window');await wait(()=>ctx.windows.size===2);
    const other=[...ctx.windows].find(w=>w.win!==win);
    await wait(()=>other.win.webContents.executeJavaScript("document.body.classList.contains('app-mode')"));other.win.close();
  }else if(phase==='phase16'){
    assert.equal(tabs[0].internal,'home');
    await wait(()=>ui("!!document.querySelector('#home-page form')"));
    await invoke('openManager','preferences');
    await wait(()=>ui("!!document.querySelector('#preferences-panel h2')"));
    await call('preferences',{language:'en',restore:false,tray:false,feed:''});
    await wait(()=>ui("$('preferences-panel').innerText.includes('Settings')"));
    assert.ok(require('./product').compare('1.10.0','1.2.0'));
    assert.ok(!require('./product').compare('bad','1.2.0'));
    await assert.rejects(call('preferences',{feed:'http://untrusted.invalid/'}));
    win.setContentSize(995,740);await capture('phase16');
    const dialog=require('electron').dialog,save=dialog.showSaveDialog,open=dialog.showOpenDialog,ask=dialog.showMessageBox;
    const file=path.join(dataDir,'settings-backup-test.json');
    try{
      dialog.showSaveDialog=async()=>({filePath:file});
      dialog.showOpenDialog=async()=>({filePaths:[file]});dialog.showMessageBox=async()=>({response:1});
      await call('settings-backup');
      assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).settings.language,'en');
      await call('preferences',{language:'zh',webLanguage:'zh',restore:false,tray:false,feed:''});
      await call('settings-reset',false);
      assert.equal((await call('product')).language,'en');
      assert.equal((await call('product')).webLanguage,'en');
      await call('settings-reset',true);
      assert.equal((await call('product')).language,'en');
      const {signed,verifyPublisher}=require('./product');
      await assert.rejects(signed(file));
      await assert.rejects(verifyPublisher(process.execPath,file));
      await verifyPublisher('current','candidate',async()=> 'A'.repeat(40));
      await assert.rejects(verifyPublisher('current','candidate',async path=>path==='current'?'A'.repeat(40):'B'.repeat(40)));
      await assert.rejects(verifyPublisher('current','candidate',async()=>{throw Error('untrusted');}));
      console.log('Real unsigned rejection and simulated publisher match/mismatch PASS');
    }finally{Object.assign(dialog,{showSaveDialog:save,showOpenDialog:open,showMessageBox:ask});}
    await call('preferences',{language:'zh',restore:false,tray:false,feed:''});
    await wait(()=>ui("$('preferences-panel').innerText.includes('设置')"));
  }else if(['phase142','phase143'].includes(phase)){
    await require('./resume-test').real({phase,browsing,call,invoke,wait,dataDir,delay});
  }else if(phase==='phase17'){
    await fixture();const wc=tabs[0].contents;
    const {Menu,dialog,nativeImage}=require('electron'),popup=Menu.prototype.popup,save=dialog.showSaveDialog;
    const dest=path.join(root,'test-results','crop.png');
    try{
      win.setContentSize(960,700);await delay(300);
      let labels,menu;Menu.prototype.popup=function(){menu=this;labels=this.items.map(i=>i.label);};
      await call('address-menu');assert.ok(labels.includes('粘贴并访问或搜索'));
      wc.emit('context-menu',{}, {linkURL:'https://link.invalid/',selectionText:'Hello',mediaType:'image',srcURL:'https://img.invalid/foo'});
      assert.ok(labels.includes('复制图片')&&labels.includes('复制纯文本')&&labels.includes('复制链接地址'));
      menu.items[0].click();await wait(()=>tabs.length===2);
      await tabs[1].ready;assert.equal((await invoke('state')).activeTabId,tabs[0].id);
      console.log('Background link passed');
      console.log('Ready to capture',tabs[0].view.getBounds(),wc.getURL());
      const png=await call('capture','area'),original=nativeImage.createFromDataURL(png).getSize();
      dialog.showSaveDialog=async()=>({filePath:dest});
      await call('crop',{x:.2,y:.2,width:.5,height:.5});
      const cropped=nativeImage.createFromPath(dest).getSize();
      assert.ok(cropped.width>0&&Math.abs(cropped.width/original.width-.5)<.03);
      console.log('Crop',cropped);
      const csv=path.join(root,'test-results','test-table.csv');
      dialog.showSaveDialog=async()=>({filePath:csv});
      await wc.executeJavaScript("document.body.innerHTML='<table><tr><td>Report</td><td>=X</td></tr></table>'");
      await call('table',{index:0,csv:true});assert.match(fs.readFileSync(csv,'utf8'),/"Report","'=X"/);
      await wc.executeJavaScript("getSelection().selectAllChildren(document.querySelector('td'))");
      assert.equal(await call('highlight'),true);assert.equal(await wc.executeJavaScript("document.querySelector('mark').textContent"),'Report');
      const {BrowserWindow}=require('electron');
      await call('top');assert.equal(win.isAlwaysOnTop(),true);await call('top');
      await call('security',{https:true,third:true,exceptions:'except.invalid',clear:[]});
      assert.equal((await call('privacy')).options.https,true);
      await call('security',{https:false,third:false,exceptions:'',clear:[]});
      await call('display-save',{mode:'legacy',width:1600,zoom:135,minimum:22,bars:true,text:150,dark:true});
      assert.match(await wc.executeJavaScript('getComputedStyle(document.documentElement).filter'),/invert/);
      await wc.loadURL('https://demo.invalid/again');await wait(()=>wc.executeJavaScript('document.body.offsetWidth>=1600'));
      assert.ok(Math.abs(wc.getZoomFactor()-1.35)<0.001);
      await call('display-save',{mode:'normal',zoom:100,text:100});
      await call('workspace',{name:'lazy-test'});
      await call('workspace',{index:(await call('workspaces')).length-1});
      assert.ok(tabs.at(-1).asleep);
      assert.equal(tabs.at(-1).contents.getURL(),'');
      await invoke('activateTab',tabs.at(-1).id);await tabs.at(-1).ready;
      assert.equal(tabs.at(-1).contents.getURL(),'https://link.invalid/');
      console.log('CSV, highlights, topmost, display persistence and deferred loading passed');
    }finally{Menu.prototype.popup=popup;dialog.showSaveDialog=save;}
  }else if(phase==='phase170'){
    await require('./extended-test')(ctx);
  }else if(phase==='phase141'){
    await require('./resume-test').run({invoke,call,wait});
  }else if(phase==='phase171'){
    await fixture();
    const wc=tabs[0].contents;
    await wc.executeJavaScript("document.title='设置'");
    await wait(()=>tabs[0].title==='设置');
    const lang=language=>call('preferences',{language,restore:false,tray:false,feed:''});
    try{
      await lang('en');await wait(()=>ui("document.documentElement.lang==='en'"));
      assert.equal(await ui("document.querySelector('.tab-label').textContent"),'设置');
      assert.equal(await ui("translateLabel('constructor')"),'constructor');
      await ui("settingsPage()");await ui("renderRoutes()");
      const untranslated=selector=>ui("Array.from(document.querySelectorAll("+JSON.stringify(selector)+")).flatMap(x=>[x.textContent,...Array.from(x.querySelectorAll('[placeholder],[aria-label],[title]')).flatMap(b=>[b.placeholder,b.getAttribute('aria-label'),b.title])]).filter(t=>t&&/[\\u4e00-\\u9fff]/.test(t.replaceAll('简体中文','')))");
      assert.deepEqual(await untranslated('#preferences-panel,#settings-panel,#proxy-form,#findbar'),[]);
      for(const action of ['customHome','privacyPanel','printPanel','appearance','generator','displayPanelOptions','libraryOptions']){
        await ui(action+'()');await delay(80);
        assert.deepEqual(await untranslated('#tools'),[],action+' '+JSON.stringify(await untranslated('#tools')));
        await ui("dismissBubble()");
      }
      await ui("$('back').title='下一页示例';$('forward').title='前进'");
      assert.equal(await ui("$('forward').title"),'Forward');
      console.log('English settings, proxy, privacy, new tab, print, password generator, display and downloads PASS');
    }finally{await lang('zh');}
    await wait(()=>ui("document.documentElement.lang==='zh-CN'"));
    assert.equal(await ui("$('back').title"),'下一页示例');
    assert.equal(await ui("$('forward').title"),'前进');
  }else if(phase==='phase138'){
    // Local proxy fixture. Do not contact the actual site or use a real user's profile.
    const http=require('node:http'),headers=new Map();
    const server=http.createServer((req,res)=>{
      headers.set(req.url,req.headers['user-agent']);
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
      res.end('<title>Test</title>');
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const serverURL='http://127.0.0.1:'+server.address().port;
      await invoke('applyProxy',{mode:'fixed_servers',server:serverURL});
      const wc=tabs[0].contents;
      const expected='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/'+process.versions.chrome.split('.')[0]+'.0.0.0 Safari/537.36';
      assert.equal(browsing.getUserAgent(),expected);
      const visit=async(contents,host,ua=expected)=>{
        const url='http://'+host+'/fixture';
        await contents.loadURL(url);
        assert.equal(headers.get(url),ua);
        assert.equal(await contents.executeJavaScript('navigator.userAgent'),ua);
        assert.equal(contents.getUserAgent(),ua);
      };
      for(const host of ['sample.invalid','www.sample.invalid','cdn.sample.invalid','normal.invalid'])await visit(wc,host);
      const resource='http://normal.invalid/subresource';
      await wc.executeJavaScript('fetch("/subresource").then(r=>r.text())');
      assert.equal(headers.get(resource),expected);
      const response=await browsing.fetch('http://diagnostic.invalid/check');
      await response.text();
      assert.equal(headers.get('http://diagnostic.invalid/check'),expected);
      const custom='MyCustomBrowser/1.0';
      await call('page-options',{ua:custom,interval:0});
      await visit(wc,'sample.invalid',custom);
      await invoke('openPrivate');
      const incognito=[...ctx.windows].find(w=>w.isPrivate);
      assert.notEqual(incognito.browsing,browsing);
      await visit(incognito.tabs[0].contents,'private.invalid');
      assert.equal(await incognito.tabs[0].contents.executeJavaScript('navigator.language'),await wc.executeJavaScript('navigator.language'));
      incognito.win.close();
      await call('page-options',{ua:'',interval:0});
      await visit(wc,'reset.invalid');
      const route=await call('save-route',{mode:'fixed_servers',server:serverURL,name:'UA Test'});
      const id=route.items.at(-1).id;
      const url='http://www.sample.invalid/isolated';
      await call('route-tab',{url,id});await tabs.at(-1).ready;
      assert.equal(headers.get(url),expected);
      assert.equal(await tabs.at(-1).contents.executeJavaScript('navigator.userAgent'),expected);
      await call('remove-route',id);
      console.log('Chrome UA verified for request headers, navigator, subresources, session fetch, private window, overrides, reset and isolated proxy:',expected);
    }finally{
      await invoke('applyProxy',{mode:'system'});
      server.closeAllConnections();server.close();
    }
  }else if(phase==='phase1381'){
    const http=require('node:http'),source='http://start.invalid',target='http://other.invalid/landing';
    const seen=[new Map(),new Map()];
    const proxies=seen.map((requests,index)=>http.createServer((req,res)=>{
      requests.set(req.url,req.headers['accept-language']);
      res.setHeader('Cache-Control','no-store');
      if(!index&&req.url.startsWith(source+'/go'))res.writeHead(302,{Location:target});
      else if(req.url===source+'/internal')res.writeHead(302,{Location:source+'/new'});
      else res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      res.end(index?'<title>中文首页</title>':'<title>Landing</title>');
    }));
    for(const p of proxies)await new Promise(r=>p.listen(0,'127.0.0.1',r));
    const [first,second]=proxies.map(p=>'http://127.0.0.1:'+p.address().port);
    const ids=[];
    try{
      await invoke('applyProxy',{mode:'fixed_servers',server:first});
      const wc=tabs[0].contents;
      await wc.loadURL(source+'/go?private=value');
      assert.equal(wc.getURL(),target);
      assert.equal(tabs[0].redirectFrom,source);
      const pref=await call('product');
      const en=(pref.webLanguage==='ui'?pref.language:pref.webLanguage)==='en';
      const lang=seen[0].get(target);
      const primary=en?'en-US':'zh-CN';
      assert.equal(await wc.executeJavaScript('navigator.language'),primary);
      console.log('Website language',lang,await wc.executeJavaScript('navigator.languages'));
      assert.match(lang,en?/^en-US/:/^zh-CN/);
      await wait(()=>ui('active()?.redirectFrom').then(x=>x===source));
      await ui('quickProxy()');
      assert.ok(await ui("$('tools').textContent.includes('start.invalid')&&!$('tools').textContent.includes('private=value')"));
      await ui('dismissBubble()');
      const save=async(name,bypass)=>{
        const data=await call('save-route',{mode:'fixed_servers',server:second,name,bypass});
        const id=data.items.at(-1).id;ids.push(id);return id;
      };
      const blocked=await save('Excluded','start.invalid');
      await assert.rejects(call('route-tab',{id:blocked,url:source+'/',requireProxy:true}));
      const id=await save('Alternative');
      await ui('quickProxy()');
      const click=async label=>{
        const query=`[...$('tools').querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)})`;
        await wait(()=>ui('!!'+query));await ui(query+'.click()');
      };
      await click(pref.language==='en'?'Open original homepage with another proxy':'用其他独立代理打开原站首页');
      await click('Alternative');
      await wait(()=>tabs.at(-1).route===id);
      const alt=tabs.at(-1);await alt.ready;
      assert.equal(alt.contents.getURL(),source+'/');
      assert.equal(alt.contents.getTitle(),'中文首页');
      assert.equal(seen[1].get(source+'/'),lang);
      assert.equal(await alt.contents.executeJavaScript('navigator.languages[0]'),primary);
      assert.ok(!seen[1].has(source+'/go?private=value'));
      assert.equal((await call('routes')).current.server,first);
      assert.equal(wc.getURL(),target);
      await wc.loadURL(source+'/internal');
      assert.equal(wc.getURL(),source+'/new');
      assert.equal(tabs[0].redirectFrom,undefined);
      console.log('Redirect preserved, explicit isolated retry, bypass guard and default proxy verified');
    }finally{
      for(const id of ids)await call('remove-route',id);
      await invoke('applyProxy',{mode:'system'});
      for(const p of proxies){p.closeAllConnections();p.close();}
    }
  }else throw Error(phase);
  console.log(phase,'PASS');app.quit();
};
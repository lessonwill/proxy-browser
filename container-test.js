const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
module.exports=async({app,phase,win,browsing,tabs,windows,dataDir,root})=>{
  const ui=s=>win.webContents.executeJavaScript(s);
  const api=(fn,v)=>ui('browserAPI.'+fn+'('+JSON.stringify(v)+')');
  const call=(n,v)=>ui('browserAPI.action('+JSON.stringify(n)+','+JSON.stringify(v)+')');
  const wait=async fn=>{for(let i=0;i<120;i++){if(await fn())return;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout: '+fn);};
  await wait(()=>ui("typeof browser!=='undefined' && !!active()"));
  const open=async(item,url)=>{const id=await call('container-open',{id:item.id,url});const t=tabs.find(x=>x.id===id);await t.ready;return t;};
  const close=t=>api('closeTab',t.id);
  const local=async t=>{
    const ses=t.contents.session;
    if(!ses.fixture){ses.protocol.handle('https',()=>new Response('<title>Demo</title><a href="/next">Link</a>',{headers:{'Content-Type':'text/html'}}));ses.fixture=true;}
    await t.contents.loadURL('https://demo.invalid/');
    return s=>t.contents.executeJavaScript(s);
  };
  const save=(name,opts)=>call('container-save',{name,...opts});
  const list=async()=>(await call('containers')).items;
  const capture=async name=>{
    const file=path.join(root,'test-results',name+'.png');
    for(let n=0;n<6;n++){
      await new Promise(r=>setTimeout(r,240));
      const image=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
      const bytes=image.toPNG();
      if(!image.isEmpty()&&n>=2&&await ui("!$('bubble').hidden && $('bubble').getBoundingClientRect().height>100")){fs.writeFileSync(file,bytes);return;}
    }
    throw Error('Missing panel capture: '+name);
  };
  if(['box2','box3','box4','box5','boxLine','boxLineWrite'].includes(phase)){
    for(const i of await list())await call('container-delete',i.id);
  }
  if(phase==='box1'){
    for(const i of await list())await call('container-delete',i.id);
    const a=await save('A'),b=await save('B',{temporary:true});
    const ta=await open(a),tb=await open(b);
    const first=await local(ta),second=await local(tb);
    assert.notEqual(ta.contents.session,browsing);
    await first("localStorage.setItem('marker','A');document.cookie='marker=A; Max-Age=3600; Secure';true");
    await second("localStorage.setItem('marker','B');document.cookie='marker=B; Max-Age=3600; Secure';true");
    assert(await first("localStorage.marker==='A' && document.cookie==='marker=A'"));
    await first("new Promise((ok,fail)=>{const req=indexedDB.open('onlyA',1);req.onerror=fail;req.onsuccess=()=>{req.result.close();ok(true)}})");
    assert(await second("indexedDB.databases().then(list=>!list.some(d=>d.name==='onlyA'))"));
    assert(await second("localStorage.marker==='B' && document.cookie==='marker=B'"));
    assert.equal((await open(a)).contents.session,ta.contents.session);
    await assert.rejects(call('container-delete',a.id));
    await save('Saved',{id:a.id});
    await ta.contents.session.cookies.flushStore();ta.contents.session.flushStorageData();
    assert.equal((await list()).length,2);
  }else if(phase==='box1read'){
    const items=await list();assert.deepEqual(items.map(i=>i.name),['Saved']);
    const ta=await open(items[0]),first=await local(ta);
    assert(await first("localStorage.marker==='A' && document.cookie==='marker=A'"));
    assert(await first("indexedDB.databases().then(list=>list.some(d=>d.name==='onlyA'))"));
    await close(ta);await call('container-delete',items[0].id);
    await ui("$('new-tab').dispatchEvent(new MouseEvent('contextmenu'));true");
    await wait(()=>ui("!!document.querySelector('#bubble #tools button')"));
    await ui("document.querySelector('#bubble #tools button').click();true");
    await wait(()=>ui("!!document.querySelector('#bubble .swatch')"));
    await ui("document.querySelector('#tools input').value='Quick';document.querySelector('#tools .primary').click();true");
    await wait(()=>tabs.at(-1)?.routeName==='Quick');
    const quick=tabs.at(-1);await quick.ready;
    await close(quick);await call('container-delete',quick.route);
    assert.equal((await list()).length,0);
  }else if(phase==='box2'){
    const a=await save('Work '+Date.now()),b=await save('Life '+Date.now());
    await ui("$('new-tab').dispatchEvent(new MouseEvent('contextmenu',{cancelable:true}));true");
    await wait(()=>ui("!!document.querySelector('#bubble .identity-choice')"));
    await ui("document.querySelectorAll('#bubble .identity-choice')[document.querySelectorAll('#bubble .identity-choice').length-2].click();true");
    await wait(()=>tabs.length>1);const ta=tabs.at(-1);await ta.ready;
    assert.equal(ta.route,a.id);
    await local(ta);
    const id=await call('duplicate-page',ta.id),dup=tabs.find(t=>t.id===id);
    await dup.ready;assert.equal(dup.contents.session,ta.contents.session);
    const tb=await open(b);await local(tb);
    const fresh=await call('container-reopen',{tabId:dup.id,id:b.id});
    const t=tabs.find(t=>t.id===fresh);await t.ready;
    assert.equal(t.contents.session,tb.contents.session);assert(!tabs.includes(dup));
    await ui("bookmarkLink({title:'Test',url:'https://demo.invalid/book'}).dispatchEvent(new MouseEvent('contextmenu'));true");
    await wait(()=>ui("!!document.querySelector('#bubble .identity-choice')"));
    await ui("document.querySelector('#bubble .identity-choice').click();true");
    await wait(()=>tabs.some(t=>t.url==='https://demo.invalid/book'&&t.route===a.id));
    await api('activateTab',ta.id);
    await ta.contents.executeJavaScript("document.querySelector('a').target='_blank';document.querySelector('a').click();true",true);
    await wait(()=>tabs.some(t=>t.url.endsWith('/next')&&t.route===a.id));
    const originalSession=ta.contents.session;
    await call('detach',ta.id);
    const other=[...windows].find(w=>w.win!==win);
    await wait(()=>other.tabs.some(t=>t.route===a.id&&t.url==='https://demo.invalid/'));
    assert.equal(other.tabs.find(t=>t.route===a.id).contents.session,originalSession);
    other.win.close();
  }else if(phase==='box3'){
    const a=await save('个人',{color:'#168451',icon:'home'}),ta=await open(a);await local(ta);
    const b=await save('Office',{color:'#9334e6',icon:'case'}),tb=await open(b);await local(tb);
    await wait(()=>ui("$('identity').textContent==='Office'"));
    assert(await ui("document.querySelectorAll('.tab.identity-tab').length===2 && $('identity').querySelector('svg')!==null"));
    await ui("$('identity').click();true");
    await wait(()=>ui("!!document.querySelector('#bubble .identity-choice')"));
    await capture('containers-picker');
    await ui("containerPanel().then(()=>true)");
    await ui("document.querySelector('#tools .identity-row button:last-child').click();true");
    await wait(()=>ui("!!document.querySelector('#tools .swatch')"));
    await ui("document.querySelectorAll('#tools .swatch')[1].click();document.querySelectorAll('#tools .identity-icon')[4].click();true");
    await capture('containers-edit');
    await ui("document.querySelector('#tools .primary').click();true");
    await wait(async()=> (await list()).some(i=>i.id===a.id&&i.color==='#c26401'&&i.icon==='book'));
    await api('activateTab',tabs[0].id);assert(await ui("$('identity').hidden"));
  }else if(phase==='box4'){
    const http=require('node:http'),hits=[0,0,0];
    const servers=hits.map((_,i)=>http.createServer((req,res)=>{
      hits[i]++;res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<title>Via '+i+'</title>');
    }));
    for(const s of servers)await new Promise(r=>s.listen(0,'127.0.0.1',r));
    const fixed=i=>({mode:'fixed_servers',server:'http://127.0.0.1:'+servers[i].address().port});
    const ids=[];
    try{
      for(const i of [0,1])ids.push((await call('save-route',{...fixed(i),name:'Local '+i})).items.at(-1).id);
      await api('applyProxy',fixed(0));
      const a=await save('Follow '+Date.now()),b=await save('Fixed '+Date.now(),{proxy:ids[1],strict:true});
      const url='http://container.invalid/';
      const ta=await open(a,url),tb=await open(b,url);
      assert.equal(ta.contents.getTitle(),'Via 0');assert.equal(tb.contents.getTitle(),'Via 1');
      await ta.contents.executeJavaScript("localStorage.test='A'");
      await api('applyProxy',fixed(1));
      await ta.contents.loadURL(url+'follow');assert.equal(ta.contents.getTitle(),'Via 1');
      await save(b.name,{id:b.id,proxy:ids[0]});await tb.contents.loadURL(url+'changed');assert.equal(tb.contents.getTitle(),'Via 0');
      assert.equal(await ta.contents.executeJavaScript('localStorage.test'),'A');
      assert.equal(await tb.contents.executeJavaScript('localStorage.test'),undefined);
      await assert.rejects(call('remove-route',ids[0]));
      const direct=fixed(2).server;
      await assert.rejects(tb.contents.loadURL(direct+'/blocked'));
      assert.equal(hits[2],0);
      const before=hits[1];
      servers[0].closeAllConnections();await new Promise(r=>servers[0].close(r));
      await assert.rejects(tb.contents.loadURL(url+'offline'));
      assert.equal(hits[1],before);
      await save(b.name,{id:b.id,proxy:'system',strict:false});
      await tb.contents.loadURL(direct+'/allowed');assert.equal(tb.contents.getTitle(),'Via 2');
      await close(tb);await close(ta);
      await call('container-delete',a.id);await call('container-delete',b.id);
    }finally{
      await api('applyProxy',{mode:'system'});
      for(const s of servers){s.closeAllConnections();s.close();}
      for(const id of ids)await call('remove-route',id).catch(()=>{});
    }
  }else if(phase==='box5'){
    const {dialog,shell}=require('electron');
    const a=await save('个人'),b=await save('工作',{color:'#c26401',icon:'case'}),tmp=await save('临时',{temporary:true});
    const ta=await open(a),tb=await open(b),temp=await open(tmp);
    const first=await local(ta),second=await local(tb);await local(temp);
    await first("localStorage.marker='A';document.cookie='mock=active; Secure';true");await second("localStorage.marker='B'");
    await assert.rejects(call('container-rules',[{id:tmp.id,domain:'test.invalid'}]));
    await call('container-rules',[{domain:'*.Demo.Invalid',id:b.id}]);
    const id=await api('newTab','https://work.demo.invalid/');
    const assigned=tabs.find(t=>t.id===id);await assigned.ready;assert.equal(assigned.route,b.id);
    await call('container-visibility',{id:b.id,hide:true});
    assert.equal((await api('state')).hiddenContainers[0],b.id);
    assert.equal(await ui("document.querySelectorAll('.identity-tab').length"),2);
    await call('container-visibility',{id:b.id,hide:false});
    await call('container-sort');assert.deepEqual(tabs.filter(t=>t.route).map(t=>t.route),[a.id,b.id,b.id,tmp.id]);
    await close(assigned);await call('reopen',assigned.id);
    const restored=tabs.at(-1);await restored.ready;assert.equal(restored.route,b.id);
    const dir=path.join(root,'test-results'),backup=path.join(dir,'box-export.json'),shortcut=path.join(dir,'box-test.lnk');
    const original=[dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox];
    try{
      dialog.showSaveDialog=async()=>({filePath:backup});
      await call('container-export');
      const doc=JSON.parse(fs.readFileSync(backup,'utf8'));assert.equal(doc.items.length,2);
      assert(!/password|cookie|secret|marker|mock=|session|server|username/i.test(JSON.stringify(doc)));
      assert.equal(doc.rules[0].domain,'demo.invalid');
      await api('activateTab',tb.id);
      dialog.showSaveDialog=async()=>({filePath:shortcut});
      await call('desktop-link');const link=shell.readShortcutLink(shortcut);
      if(app.isPackaged&&path.basename(path.dirname(process.execPath))==='App'){
        assert.equal(link.target.toLowerCase(),path.resolve(path.dirname(process.execPath),'..','ProxyBrowser.exe').toLowerCase());
      }
      assert(link.args.includes('--container='+b.id)&&link.args.includes('--profile=default')&&link.args.includes(encodeURIComponent(tb.url)));
      dialog.showOpenDialog=async()=>({filePaths:[backup]});dialog.showMessageBox=async()=>({response:1});
      await call('container-import');
      const data=await call('containers');assert.equal(data.items.length,5);assert.equal(data.rules.length,1);assert.equal(data.rules[0].id,b.id);
      assert.equal(new Set(data.items.map(i=>i.id)).size,5);
      const policy=require('./containers');assert.throws(()=>policy.decode({...doc,rules:[{domain:'a.invalid',id:'bad'}]},[],[]));
      doc.items[0].proxy='unknown';assert.equal(policy.decode(doc,[],[]).imported[0].proxy,'unbound');
    }finally{[dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox]=original;}
    await close(ta);await call('container-clear',a.id);
    const fresh=await open(a),c=await local(fresh);
    assert(await c("!localStorage.marker && !document.cookie"));assert(await second("localStorage.marker==='B'"));
    await second("document.cookie='restore=B; Max-Age=3600; Secure';true");await tb.contents.session.cookies.flushStore();
    await api('activateTab',tb.id);await wait(()=>ui("active()?.identity?.name==='工作'"));
    await ui("containerPanel().then(()=>true)");await wait(()=>ui("!$('bubble').hidden && document.querySelectorAll('#bubble .identity-row').length===5"));
    await capture('containers-manage');
    await ui("dismissBubble();true");
    await call('workspace',{name:'saved'});
    const record=(await call('workspaces')).at(-1);
    assert(record.urls.some(t=>t.container===b.id));assert(!record.urls.some(t=>t.container===tmp.id));
    console.log('box5 PASS');win.close();return;
  }else if(phase==='box5read'){
    const items=await list(),b=items.find(i=>i.name==='工作');
    assert.equal(items.length,4);
    const state=await api('state'),active=tabs.find(t=>t.id===state.activeTabId);
    assert.equal(active.route,b.id);assert.equal(active.contents.getTitle(),'Restored');
    assert(await active.contents.executeJavaScript("document.cookie==='restore=B' && localStorage.marker==='B'"));
    assert.equal(tabs.length,3);
    assert.equal(tabs.filter(t=>t.route===b.id).length,2);
    console.log('Real quit/restart restores active container, isolated cookies and lazy tabs');
  }else if(phase==='boxLine'){
    const http=require('node:http'),hits=[0,0,0];
    const servers=hits.map((_,i)=>http.createServer((req,res)=>{
      hits[i]++;res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
      res.end('<title>Via '+i+'</title><a target="_blank" href="/child">new</a>');
    }));
    for(const s of servers)await new Promise(r=>s.listen(0,'127.0.0.1',r));
    const fixed=i=>({mode:'fixed_servers',server:'http://127.0.0.1:'+servers[i].address().port});
    const ids=[],url='http://tab.invalid/';
    const change=async(t,choice)=>{
      await call('tab-proxy',{tabId:t.id,choice});
      const next=tabs.find(x=>x.id===t.id);await next.ready;return next;
    };
    const title=(t,i)=>assert.equal(t.contents.getTitle(),'Via '+i);
    const mark=(t,v)=>t.contents.executeJavaScript("localStorage.marker='"+v+"'; document.cookie='marker="+v+"; Max-Age=3600';true");
    const signed=(t,v)=>t.contents.executeJavaScript("localStorage.marker==='"+v+"' && document.cookie==='marker="+v+"'");
    try{
      for(const i of [0,1])ids.push((await call('save-route',{...fixed(i),name:'Local '+i})).items.at(-1).id);
      await api('applyProxy',fixed(0));
      const box=await save('Work '+Date.now(),{proxy:ids[0]});
      let a=await open(box,url),b=await open(box,url);
      title(a,0);title(b,0);await mark(b,'shared');assert(await signed(a,'shared'));
      const original=b.contents.session;
      const {Menu}=require('electron'),build=Menu.buildFromTemplate;
      let menu;
      try{
        Menu.buildFromTemplate=template=>{menu=template;return {popup(){}};};
        await api('tabMenu',a.id);
      }finally{Menu.buildFromTemplate=build;}
      const submenu=menu.find(i=>i.label==='Tab proxy'||i.label==='标签页代理').submenu;
      assert(submenu.some(i=>i.label==='Local 1'&&i.type==='radio'));
      assert(submenu[0].checked);
      await api('activateTab',a.id);
      await ui("$('toggle-settings').click();true");
      await wait(()=>ui("!!document.querySelector('.tab-route')"));
      await ui("document.querySelector('[data-choice=\""+ids[1]+"\"]').click();true");
      await wait(()=>tabs.some(t=>t.id===a.id&&t.line));
      a=tabs.find(t=>t.id===a.id);await a.ready;title(a,1);title(b,0);
      const ses=a.contents.session;assert.notEqual(ses,original);
      assert.equal(a.route,box.id);assert(await signed(b,'shared'));assert(!await signed(a,'shared'));
      await mark(a,'independent');
      await wait(()=>ui("document.querySelector('.tab-proxy-badge')?.textContent==='Local 1'"));
      await ui("quickProxy().then(()=>true)");await capture('tab-proxy');await ui('dismissBubble()');
      await assert.rejects(call('remove-route',ids[1]));
      a=await change(a,ids[0]);title(a,0);assert.equal(a.contents.session,ses);assert(await signed(a,'independent'));
      a=await change(a,ids[1]);title(a,1);assert(await signed(a,'independent'));
      await api('applyProxy',fixed(1));
      await b.contents.loadURL(url+'b');title(b,0);
      a=await change(a,'default');title(a,1);await api('applyProxy',fixed(0));
      await a.contents.loadURL(url+'a');title(a,0);
      a=await change(a,ids[1]);title(a,1);
      const clone=await call('duplicate-page',a.id);
      let child=tabs.find(t=>t.id===clone);await child.ready;
      assert.equal(child.contents.session,ses);assert(await signed(child,'independent'));
      child=await change(child,ids[0]);title(child,0);
      assert.notEqual(child.contents.session,ses);await a.contents.loadURL(url+'same');title(a,1);
      assert(await signed(a,'independent'));await close(child);
      const direct=fixed(2).server;
      await assert.rejects(a.contents.loadURL(direct+'/blocked'));assert.equal(hits[2],0);
      a=await change(a,'system');title(a,2);
      await a.contents.loadURL(direct+'/test');title(a,2);
      a=await change(a,ids[1]);await a.contents.loadURL(url+'back');title(a,1);
      assert(await signed(a,'independent'));
      const before=hits[0];servers[1].closeAllConnections();await new Promise(r=>servers[1].close(r));
      await assert.rejects(a.contents.loadURL(url+'offline'));assert.equal(hits[0],before);
      a=await change(a,ids[0]);title(a,0);
      a=await change(a,'shared');assert.equal(a.contents.session,original);assert(await signed(a,'shared'));
      a=await change(a,ids[0]);assert.equal(a.contents.session,ses);assert(await signed(a,'independent'));
      const other=await save('Personal');
      const movedId=await call('container-reopen',{tabId:a.id,id:other.id});
      const moved=tabs.find(t=>t.id===movedId);await moved.ready;
      assert.equal(moved.line.choice,ids[0]);assert.equal(moved.route,other.id);title(moved,0);
      assert(!await signed(moved,'independent'));await close(moved);
      await call('container-delete',other.id);
      await close(b);await call('container-clear',box.id);
      await call('container-delete',box.id);
      const temp=await save('Temp',{temporary:true});
      const tmp=await change(await open(temp),ids[0]);assert(!tmp.contents.session.isPersistent());await close(tmp);await call('container-delete',temp.id);
      await api('openPrivate');
      const privateWin=[...windows].find(w=>w.isPrivate);
      await privateWin.win.webContents.executeJavaScript("browserAPI.action('tab-proxy',{tabId:1,choice:'"+ids[0]+"'})");
      assert(!privateWin.tabs[0].contents.session.isPersistent());
      privateWin.win.close();
      const blank=await change(tabs[0],ids[0]);await blank.contents.loadURL(url+'regular');title(blank,0);
      const blankSession=blank.contents.session;await close(blank);await call('reopen',blank.id);const resumed=tabs.find(t=>t.line);await resumed.ready;
      assert.equal(resumed.contents.session,blankSession);
      await close(resumed);
      await call('remove-route',ids[0]);
      await call('reopen',resumed.id);
      const missing=tabs.find(t=>t.line);await missing.ready;
      assert(missing.line.missing);assert(missing.failure);
      assert.equal(missing.contents.session,blankSession);
      await close(missing);
      await api('openManager','home');
      const home=tabs.at(-1);
      const fresh=await change(home,'system');
      assert(!fresh.internal);assert.equal(fresh.line.choice,'system');
      await api('navigate',fixed(2).server+'/from-home');
      await wait(()=>fresh.contents.getTitle()==='Via 2');
      await close(fresh);
    }finally{
      await api('applyProxy',{mode:'system'});
      for(const s of servers){s.closeAllConnections();s.close();}
      for(const id of ids)await call('remove-route',id).catch(()=>{});
    }
  }else if(phase==='boxLineWrite'){
    const box=await save('Work');
    const routes=await call('save-route',{name:'Restore route',mode:'fixed_servers',server:'http://127.0.0.1:18654'});
    const id=routes.items.at(-1).id;
    const setup=async(t,choice,marker)=>{
      await call('tab-proxy',{tabId:t.id,choice});
      const next=tabs.find(x=>x.id===t.id);await next.ready;
      const page=await local(next);
      await page("localStorage.marker='"+marker+"';document.cookie='marker="+marker+"; Max-Age=3600; Secure';true");
      await next.contents.session.cookies.flushStore();next.contents.session.flushStorageData();return next;
    };
    const plain=await setup(tabs[0],'system','regular');
    const work=await setup(await open(box),id,'work');
    const tmp=await setup(await open(await save('Temporary',{temporary:true})),id,'temporary');
    assert(!tmp.contents.session.isPersistent());
    await api('activateTab',work.id);
    await call('workspace',{name:'Lines'});
    const saved=(await call('workspaces')).at(-1);
    assert.equal(saved.urls.length,2);assert.equal(saved.urls[0].line.key,plain.line.key);
    assert.equal(saved.urls[1].line.choice,id);assert(!JSON.stringify(saved).includes('marker'));
    console.log('boxLineWrite PASS');win.close();return;
  }else if(phase==='boxLineRead'){
    assert.equal(tabs.length,2);
    const [plain,work]=tabs;assert(plain.asleep);
    assert.equal((await api('state')).activeTabId,work.id);
    assert.equal(work.route,(await list())[0].id);
    assert.equal(work.contents.getTitle(),'Restored');
    assert.match(await work.contents.session.resolveProxy('https://demo.invalid/'),/127\.0\.0\.1:18654/);
    assert(await work.contents.executeJavaScript("localStorage.marker==='work' && document.cookie==='marker=work'"));
    assert.equal(plain.line.choice,'system');await api('activateTab',plain.id);await plain.ready;
    assert(await plain.contents.executeJavaScript("localStorage.marker==='regular' && document.cookie==='marker=regular'"));
    await call('detach',work.id);
    const other=[...windows].find(w=>w.win!==win);
    await wait(()=>other.tabs.some(t=>t.line?.key===work.line.key));
    const moved=other.tabs.find(t=>t.line);await moved.ready;
    assert(await moved.contents.executeJavaScript("localStorage.marker==='work'"));
    other.win.close();
    console.log('Restart, lazy tabs, workspace, account isolation and cross-window move PASS');
  }else throw Error(phase);
  console.log(phase,'PASS');app.quit();
};

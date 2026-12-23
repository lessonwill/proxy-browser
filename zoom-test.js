
const assert = require('node:assert/strict');
module.exports = async ({ win, tabs, browsing, app }) => {
  const invoke = (method, value) => win.webContents.executeJavaScript('window.browserAPI[' + JSON.stringify(method) + '](' + JSON.stringify(value) + ')');
  const wait = async check => { for (let i=0;i<100;i++) { if(await check()) return; await new Promise(r=>setTimeout(r,30)); } throw Error('Zoom test timeout'); };
  const first = tabs[0].contents;
  const near = (actual, expected) => assert.ok(Math.abs(actual-expected)<0.001, actual+' != '+expected);
  const viewport = () => first.executeJavaScript('({ width: innerWidth, ratio: devicePixelRatio })');
  const baseline = await viewport();
  await invoke('zoom','in'); near(first.getZoomFactor(),1.1);
  await wait(async () => {
    const current = await viewport();
    return Math.abs(current.width - baseline.width / 1.1) <= 2
      && Math.abs(current.ratio / baseline.ratio - 1.1) < 0.01;
  });
  console.log('Rendered viewport at 100% / 110%:', baseline, await viewport());
  await wait(()=>win.webContents.executeJavaScript("document.getElementById('zoom-reset').textContent === '110%'"));
  await invoke('zoom','reset'); near(first.getZoomFactor(),1);
  for(let i=0;i<25;i++) await invoke('zoom','out');
  near(first.getZoomFactor(),0.25);
  for(let i=0;i<30;i++) await invoke('zoom','in');
  near(first.getZoomFactor(),5);
  await assert.rejects(invoke('zoom','invalid'));
  await invoke('zoom','reset');
  for(const wc of [first,win.webContents]) {
    wc.sendInputEvent({type:'keyDown',keyCode:'=',modifiers:['control']});
    wc.sendInputEvent({type:'keyUp',keyCode:'=',modifiers:['control']});
    await wait(()=>first.getZoomFactor()>1);
    wc.sendInputEvent({type:'keyDown',keyCode:'0',modifiers:['control']});
    wc.sendInputEvent({type:'keyUp',keyCode:'0',modifiers:['control']});
    await wait(()=>Math.abs(first.getZoomFactor()-1)<0.001);
  }
  first.emit('zoom-changed', {}, 'in'); near(first.getZoomFactor(),1.1);
  first.emit('zoom-changed', {}, 'out'); near(first.getZoomFactor(),1);
  await invoke('zoom','in');
  const secondId=await invoke('newTab'); const second=tabs.find(t=>t.id===secondId); await second.ready;
  near(second.contents.getZoomFactor(),1); near(first.getZoomFactor(),1.1);
  await invoke('activateTab',tabs[0].id);
  await wait(()=>win.webContents.executeJavaScript("document.getElementById('zoom-reset').textContent === '110%'"));
  await browsing.protocol.handle('https',()=>new Response('<h1>Zoom fixture</h1>',{headers:{'Content-Type':'text/html'}}));
  await first.loadURL('https://zoom.browser-test.invalid/');
  await invoke('zoom','in'); const factor=first.getZoomFactor();
  await first.reload(); await wait(()=>!first.isLoading()); near(first.getZoomFactor(),factor);
  near(win.webContents.getZoomFactor(),1);
  await win.webContents.executeJavaScript("document.getElementById('zoom-reset').click()");
  await wait(()=>Math.abs(first.getZoomFactor()-1)<0.001);
  await wait(async () => Math.abs((await viewport()).ratio - baseline.ratio) < 0.01);
  console.log('ZOOM TEST PASSED: bounds, IPC validation, keyboard, wheel handler, tab isolation, reload, toolbar reset');
  app.quit();
};


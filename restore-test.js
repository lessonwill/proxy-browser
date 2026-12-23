const assert=require('node:assert/strict');
module.exports=async({phase,tabs,win,app})=>{
  if(phase==='restore-write'){
    await tabs[0].contents.loadURL('https://restore.invalid/first');
    await win.webContents.executeJavaScript("browserAPI.newTab('https://restore.invalid/second')");
    await tabs[1].ready;
    await win.webContents.executeJavaScript('browserAPI.activateTab('+tabs[0].id+')');
  }else{
    await Promise.all(tabs.map(t=>t.ready));
    assert.deepEqual(tabs.map(t=>t.url),['https://restore.invalid/first','https://restore.invalid/second']);
    assert.equal((await win.webContents.executeJavaScript('browserAPI.state()')).activeTabId,tabs[0].id);
  }
  console.log('Session test passed',phase);app.quit();
};
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ browsing, win, view, app, root }) => {
  const invoke = (method, value) => win.webContents.executeJavaScript('window.browserAPI[' + JSON.stringify(method) + '](' + JSON.stringify(value) + ')');
  const wait = async check => { for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error('Download test timed out'); };
  await invoke('clearDownloads');
  const folder = path.join(root, 'test-results', 'download-files'); fs.mkdirSync(folder, { recursive: true });
  const payload = Buffer.from('Browser download test\n中文内容完整性校验\n', 'utf8');
  const requests = [], dialogOptions = [];
  let sequence = 0;
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    const url = new URL(req.url);
    if (url.pathname === '/file') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': payload.length, 'Content-Disposition': 'attachment; filename="sample.txt"' }); res.end(payload);
    } else if (url.pathname === '/slow') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': 1024 * 1024, 'Content-Disposition': 'attachment; filename="slow.bin"' });
      let sent = 0; const timer = setInterval(() => { res.write(Buffer.alloc(16384)); sent += 16384; if (sent >= 1024 * 1024) { clearInterval(timer); res.end(); } }, 100);
      res.on('close', () => clearInterval(timer));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>Download fixture</title><a id="file" href="/file">Download</a><a id="slow" href="/slow">Slow</a>');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browsing.on('will-download', (_event, item) => {
    dialogOptions.push(item.getSaveDialogOptions());
    // Override only inside the isolated test, avoiding a user-facing file picker.
    item.setSavePath(path.join(folder, (++sequence) + '-' + path.basename(item.getFilename())));
  });
  try {
    await invoke('applyProxy', { mode: 'fixed_servers', server: 'http://127.0.0.1:' + server.address().port });
    await view.webContents.loadURL('http://download-check.invalid/');
    await view.webContents.executeJavaScript('document.getElementById("file").click()', true);
    await wait(async () => (await invoke('state')).downloads.some(item => item.state === 'completed'));
    const completed = (await invoke('state')).downloads.find(item => item.state === 'completed');
    assert.deepEqual(fs.readFileSync(completed.path), payload);
    assert.ok(requests.includes('http://download-check.invalid/file'));
    assert.equal(dialogOptions[0].title, '保存下载文件');
    assert.equal(path.dirname(dialogOptions[0].defaultPath), app.getPath('downloads'));
    await view.webContents.executeJavaScript('document.getElementById("slow").click()', true);
    await wait(async () => (await invoke('state')).downloads.some(item => item.active && item.received > 0));
    const slow = (await invoke('state')).downloads.find(item => item.active);
    await invoke('pauseDownload',slow.id);
    await wait(async()=> (await invoke('state')).downloads.find(item=>item.id===slow.id)?.paused);
    await invoke('pauseDownload',slow.id);
    await wait(async()=> !(await invoke('state')).downloads.find(item=>item.id===slow.id)?.paused);
    await invoke('cancelDownload', slow.id);
    await wait(async () => (await invoke('state')).downloads.some(item => item.id === slow.id && item.state === 'cancelled'));
    await view.webContents.executeJavaScript('const blob=new Blob(["generated-export-content"],{type:"text/plain"});const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download="export.txt";document.body.append(link);link.click()', true);
    await wait(async () => (await invoke('state')).downloads.filter(item => item.state === 'completed').length === 2);
    const exported = (await invoke('state')).downloads.find(item => item.filename.endsWith('export.txt'));
    assert.equal(fs.readFileSync(exported.path, 'utf8'), 'generated-export-content');
    await assert.rejects(invoke('revealDownload', 'untracked-id'));
    await win.webContents.executeJavaScript('document.getElementById("toggle-downloads").click()');
    await wait(()=>win.webContents.executeJavaScript("document.querySelectorAll('#recent-list .entry').length===3"));
    await win.webContents.executeJavaScript("document.getElementById('all-downloads').click()");
    await wait(() => win.webContents.executeJavaScript('!document.getElementById("downloads-panel").hidden && document.querySelectorAll("#download-list .entry").length === 3'));
    const managerState = await invoke('state');
    assert.equal(managerState.sidebarVisible, false);
    assert.equal(managerState.tabs.find(tab => tab.id === managerState.activeTabId).internal, 'downloads');
    const size=await win.webContents.executeJavaScript("[document.getElementById('downloads-panel').getBoundingClientRect().width,innerWidth]");
    console.log('Download page and window widths',size);
    assert.ok(Math.abs(size[0]-size[1])<1);
    win.setSkipTaskbar(true); win.setPosition(-15000, -15000); win.showInactive();
    await new Promise(resolve => setTimeout(resolve, 300));
    fs.writeFileSync(path.join(root, 'test-results', 'downloads-ui.png'), (await win.webContents.capturePage()).toPNG());
    await invoke('clearDownloads');
    assert.equal((await invoke('state')).downloads.length, 0);
    assert.ok(fs.existsSync(completed.path));
    fs.writeFileSync(path.join(root, 'test-results', 'downloads.json'), JSON.stringify({ passed: true, checks: ['Download through configured proxy', 'Byte-for-byte file verification', 'Native save dialog configured', 'Progress and cancellation', 'Blob export download', 'Downloads management tab', 'Untracked path rejected', 'Clearing history preserves files'] }, null, 2));
    console.log('DOWNLOAD TEST PASSED');
  } finally { await browsing.closeAllConnections(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  app.quit();
};

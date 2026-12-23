const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ phase, browsing, win, view, config, configPath, app, root }) => {
  console.log('Proxy test: started');
  const results = [];
  const proxy = http.createServer((req, res) => {
    results.push({ receivedByProxy: req.url });
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>Proxy test passed</title><h1>Local proxy received this request</h1>');
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const port = proxy.address().port;
  const invoke = (method, value) => win.webContents.executeJavaScript('window.browserAPI[' + JSON.stringify(method) + '](' + JSON.stringify(value) + ')');
  try {
    if (phase === 'read') {
      assert.equal(config.mode, 'fixed_servers');
      assert.equal(await browsing.resolveProxy('http://proxy-check.invalid/'), 'PROXY ' + new URL(config.server).host);
      results.push({ restartRestoredSavedProxy: true });
    }
    const changed = await invoke('applyProxy', { mode: 'fixed_servers', server: 'http://127.0.0.1:' + port });
    console.log('Proxy test: configuration applied');
    assert.equal(changed.resolved, 'PROXY 127.0.0.1:' + port);
    assert.equal(JSON.parse(fs.readFileSync(configPath)).server, 'http://127.0.0.1:' + port);
    const check = await invoke('checkProxy', 'http://proxy-check.invalid/');
    assert.equal(check.httpStatus, 200);
    console.log('Proxy test: fetch succeeded');
    await view.webContents.loadURL('http://proxy-check.invalid/browser');
    console.log('Proxy test: page loaded');
    assert.equal(await view.webContents.executeJavaScript('typeof process'), 'undefined');
    assert.equal(await view.webContents.executeJavaScript('typeof window.browserAPI'), 'undefined');
    assert.equal(await view.webContents.executeJavaScript('document.title'), 'Proxy test passed');
    results.push({ savedAndApplied: true, realRequestViaProxy: true, remotePageIsolated: true });
    await assert.rejects(invoke('navigate', 'file:///C:/Windows/win.ini'));
    await assert.rejects(invoke('applyProxy', { mode: 'fixed_servers', server: 'http://user:password@localhost:8888' }));
    await assert.rejects(view.webContents.executeJavaScript("window.browserAPI.applyProxy({mode:'system'})"));
    await invoke('applyProxy', { mode: 'fixed_servers', server: 'socks5://127.0.0.1:1080' });
    assert.match(await browsing.resolveProxy('https://example.com/'), /^SOCKS5 /);
    await invoke('applyProxy', { mode: 'system' });
    await invoke('applyProxy', { mode: 'fixed_servers', server: 'http://127.0.0.1:' + port });
    await browsing.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
    const failed = await invoke('checkProxy', 'http://proxy-check.invalid/closed');
    assert.ok(failed.error);
    assert.equal(failed.resolved, 'PROXY 127.0.0.1:' + port);
    results.push({ switchModes: true, invalidInputsRejected: true, unavailableProxyFails: true });
    await view.webContents.loadFile('welcome.html');
    const folder = path.join(root, 'test-results'); fs.mkdirSync(folder, { recursive: true });
    const screenshot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(folder, 'ui-' + phase + '.png'), screenshot.toPNG());
    fs.writeFileSync(path.join(folder, phase + '.json'), JSON.stringify({ passed: true, electron: process.versions.electron, results }, null, 2));
    console.log('SELF-TEST PASSED: ' + phase);
    app.quit();
  } catch (error) { proxy.close(); throw error; }
};

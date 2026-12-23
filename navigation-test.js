const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ browsing, win, tabs, app, root }) => {
  const invoke = (method, value) => win.webContents.executeJavaScript('window.browserAPI[' + JSON.stringify(method) + '](' + JSON.stringify(value) + ')');
  const wait = async check => { for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error('Navigation test timed out'); };
  const active = async () => { const state = await invoke('state'); return tabs.find(tab => tab.id === state.activeTabId); };
  await browsing.protocol.handle('https', () => new Response('<!doctype html><title>Navigation fixture</title><h1>Working</h1>', { headers: { 'Content-Type': 'text/html' } }));
  async function navigate(suffix) {
    const url = 'https://navigation.browser-test.invalid/' + suffix;
    await invoke('navigate', url);
    await wait(async () => { const tab = await active(); return tab?.contents && !tab.contents.isDestroyed() && tab.contents.getURL() === url && !tab.contents.isLoading(); });
  }
  await navigate('initial');
  const first = await active();
  const secondId = await invoke('newTab');
  await (await active()).ready;
  await navigate('second');
  await invoke('activateTab', first.id);
  await navigate('switched');
  await invoke('activateTab', secondId);
  // Reproduce the native destruction that previously left view.webContents undefined.
  (await active()).contents.close();
  await wait(async () => (await invoke('state')).tabs.length === 1);
  await navigate('after-native-close');
  (await active()).contents.close();
  await wait(async () => { const tab = await active(); return tab && tab.id !== first.id; });
  await (await active()).ready;
  await navigate('after-last-native-close');
  await invoke('reload');
  await wait(async () => !(await active()).contents.isLoading());
  const backgroundId = (await active()).id;
  await invoke('newTab'); await (await active()).ready;
  tabs.find(tab => tab.id === backgroundId).contents.close();
  await navigate('after-background-close');
  await invoke('closeTab', (await active()).id);
  await (await active()).ready;
  await navigate('after-last-button-close');
  await invoke('back'); await invoke('forward');
  assert.equal((await invoke('state')).tabs.length, 1);
  const folder = path.join(root, 'test-results'); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'navigation.json'), JSON.stringify({ passed: true, checks: ['New and switched tabs navigate', 'Native active/background WebContents close', 'Last native tab automatically replaced', 'Last button-closed tab replaced', 'Reload/back/forward remain callable'] }, null, 2));
  console.log('NAVIGATION TEST PASSED'); app.quit();
};

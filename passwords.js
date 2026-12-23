const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
module.exports = ({ safeStorage, ipcMain, tabs, dataDir, notify, prefs, updatePrefs,expose,win,dialog,active,sync }) => {
  const file = path.join(dataDir, 'passwords.enc');
  let records = [], pending = null, error = '';
  const available = safeStorage.isEncryptionAvailable() && process.platform === 'win32';
  const originOf = raw => { const url = new URL(raw); if (url.protocol !== 'https:') throw new Error('密码只支持 HTTPS 网站。'); return url.origin; };
  try {
    if (!available) throw new Error('Windows 密码加密不可用。');
    if (fs.existsSync(file)) {
      records = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      if (!Array.isArray(records)) throw new Error('Invalid vault');
    }
  } catch { error = '密码库暂不可用，已有文件未被改写。'; }
  const metadata = () => ({ hello:!!prefs.hello,blocked:prefs.noSave||[], available: available && !error, error, entries: records.map(({ id, origin, username }) => ({ id, origin, username })), pending: pending ? { update:records.some(r=>r.username===pending.username&&r.origin===pending.origin),id: pending.id, origin: pending.origin, username: pending.username } : null });
  function commit(next) {
    if (!available || error) throw new Error(error || '密码加密不可用。');
    const encrypted = safeStorage.encryptString(JSON.stringify(next));
    fs.writeFileSync(file + '.tmp', encrypted);
    fs.renameSync(file + '.tmp', file); records = next;
    sync(next);notify(metadata());
  }
  function save(value) {
    const origin = originOf(value.origin);
    const username = String(value.username || '').trim(), password = String(value.password || '');
    if (!username || !password || username.length > 500 || password.length > 4096) throw new Error('请填写有效的账号和密码。');
    const existing = records.find(item => item.origin === origin && item.username === username);
    const entry = { id: existing?.id || randomUUID(), origin, username, password };
    commit(existing ? records.map(item => item.id === existing.id ? entry : item) : [...records, entry]);
    return metadata();
  }
  const onCandidate = (event, value) => {
    try {
      const tab = tabs.find(item => item.view?.webContents === event.sender);
      if (!tab || active()!==event.sender || event.senderFrame !== event.sender.mainFrame || !available || error) return;
      const origin = originOf(event.senderFrame.url);
      if (prefs.noSave?.includes(origin)||origin !== value.origin || typeof value.username !== 'string' || typeof value.password !== 'string' ||
          !value.username.trim() || !value.password || value.username.length > 500 || value.password.length > 4096) return;
      if (records.some(item => item.origin === origin && item.username === value.username && item.password === value.password)) return;
      pending = { id: randomUUID(), origin, username: value.username, password: value.password, expires: Date.now() + 300000 };
      notify(metadata());
    } catch { /* Ignore malformed page messages. */ }
  };
  ipcMain.on('login-candidate',onCandidate);
  const verify=async()=>{if(prefs.hello)await require('./hello')();};
  expose('hello',async enabled=>{await require('./hello')();prefs.hello=!!enabled;updatePrefs();notify(metadata());});
  expose('never',origin=>{
    const list=new Set(prefs.noSave||[]);
    origin=originOf(origin);
    if(list.has(origin))list.delete(origin);
    else if(pending?.origin===origin){list.add(origin);pending=null;}
    prefs.noSave=[...list];updatePrefs();notify(metadata());
  });
  expose('view-password',async id=>{
    await require('./hello')();
    const item=records.find(r=>r.id===id);
    if(!item)throw Error('账号不存在');
    await dialog.showMessageBox(win,{title:'密码 · '+item.origin,message:item.username,detail:item.password,buttons:['关闭'],noLink:true});
  });
  expose('password-backup',async()=>{
    if(error||!available||!fs.existsSync(file))throw Error('没有可备份的密码库');
    await verify();
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'passwords.enc',title:'备份到加密文件，仅同一 Windows 用户可用'});
    if(filePath&&filePath!==file)fs.copyFileSync(file,filePath);
  });
  expose('password-restore',async()=>{
    await verify();
    const {filePaths}=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Windows 加密备份',extensions:['enc']}]});
    if(!filePaths.length)return;
    const data=JSON.parse(safeStorage.decryptString(fs.readFileSync(filePaths[0])));
    if(!Array.isArray(data)||data.some(d=>!d||originOf(d.origin)!==d.origin||typeof d.username!=='string'||typeof d.password!=='string'))throw Error('备份不可用');
    if((await dialog.showMessageBox(win,{message:'从备份添加 '+data.length+' 个账号？已存在的账号保持原样。',buttons:['取消','恢复'],cancelId:0})).response===1){
      const next=[...records];for(const {origin,username,password} of data)if(!next.some(r=>r.origin===origin&&r.username===username))next.push({id:randomUUID(),origin,username,password});
      commit(next);
    }
  });
  const contactFile=path.join(dataDir,'contact.enc');
  const contact=()=>fs.existsSync(contactFile)?JSON.parse(safeStorage.decryptString(fs.readFileSync(contactFile))):{};
  expose('contact',async d=>{
    await verify();
    if(!d)return contact();
    if(d.fill){
      const wc=active(),origin=originOf(wc.getURL());
      if((await dialog.showMessageBox(win,{message:'向 '+origin+' 填写联系方式？',buttons:['取消','填充'],cancelId:0})).response===1&&active()===wc&&originOf(wc.getURL())===origin)wc.send('fill-contact',{origin,values:contact()});
      return;
    }
    const value=Object.fromEntries(['name','street-address','tel','email','postal-code'].map(k=>[k,String(d[k]||'').slice(0,500)]));
    fs.writeFileSync(contactFile+'.tmp',safeStorage.encryptString(JSON.stringify(value)));fs.renameSync(contactFile+'.tmp',contactFile);
  });
  expose('suggest-accounts',()=>{
    const wc=active();if(!wc)return [];
    const origin=originOf(wc.getURL());return metadata().entries.filter(r=>r.origin===origin);
  });
  return {
    dispose:()=>ipcMain.off('login-candidate',onCandidate),
    metadata, save,receive(next){records=next;notify(metadata());},
    confirm(id) {
      if (!pending || pending.id !== id || Date.now() > pending.expires) { pending = null; throw new Error('保存请求已过期，请重新登录或手动添加。'); }
      save(pending); pending = null; notify(metadata()); return metadata();
    },
    dismiss() { pending = null; notify(metadata()); return metadata(); },
    remove(id) { commit(records.filter(item => item.id !== id)); return metadata(); },
    async fill(id, view) {
      await verify();
      if(view?.webContents!==active())throw Error('标签已切换');
      const record = records.find(item => item.id === id);
      if (!record || originOf(view.webContents.getURL()) !== record.origin) throw new Error('请先打开该账号对应的 HTTPS 网站。');
      view.webContents.send('fill-login', record);
      return true;
    }
  };
};

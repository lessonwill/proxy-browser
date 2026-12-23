const {app,dialog,Menu,Tray,shell,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),cmd=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
async function signed(file){
  const script="$s=Get-AuthenticodeSignature -LiteralPath $env:PP_FILE; if($s.Status -ne 'Valid'){exit 1}; $s.SignerCertificate.Thumbprint";
  const {stdout}=await exec(cmd,['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,env:{...process.env,PP_FILE:file}});
  if(!/^[A-F0-9]{40,64}$/i.test(stdout.trim()))throw Error('无法验证发布者');
  return stdout.trim();
}
async function verifyPublisher(application,installer,check=signed){
  const signer=await check(application).catch(()=>null);
  if(!signer||await check(installer).catch(()=>null)!==signer)throw Error('签名验证失败或发布者不匹配，已停止更新');
}
function compare(a,b){return /^\d+\.\d+\.\d+$/.test(a)&&a.localeCompare(b,'en',{numeric:true})>0;}
const id='PersonalProxyBrowser.Desktop';
function integrate(language='en',launchExe=process.execPath){
  if(!app.isPackaged)return;
  app.setAppUserModelId(id);
  app.setJumpList([{type:'tasks',items:(language==='zh'?['新建窗口','新建无痕窗口']:['New window','New private window']).map((title,i)=>({type:'task',title,program:launchExe,args:i?'--private':'--new-window',iconPath:launchExe,iconIndex:0}))}]);
}
async function register(launchExe){
  if(!app.isPackaged)throw Error('请使用 EXE 版');
  const reg=path.join(process.env.SystemRoot,'System32','reg.exe');
  const set=(key,name,value)=>exec(reg,['add','HKCU\\Software\\'+key,...(name?['/v',name]:['/ve']),'/t','REG_SZ','/d',value,'/f'],{windowsHide:true});
  const prog='PersonalProxyBrowser.URL',root='Clients\\StartMenuInternet\\PersonalProxyBrowser',cap=root+'\\Capabilities';
  const open='"'+launchExe+'" "%1"';
  await set('Classes\\'+prog,'','URL:Personal Proxy Browser');await set('Classes\\'+prog,'URL Protocol','');
  await set('Classes\\'+prog+'\\shell\\open\\command','',open);
  await set(root,'','Personal Proxy Browser');await set(root+'\\DefaultIcon','',launchExe+',0');
  await set(root+'\\shell\\open\\command','','"'+launchExe+'"');
  await set(cap,'ApplicationName','Personal Proxy Browser');
  await set(cap,'ApplicationDescription','Independent proxy browser');
  for(const protocol of ['https','http'])await set(cap+'\\URLAssociations',protocol,prog);
  await set('RegisteredApplications','PersonalProxyBrowser','Software\\'+cap);
  await shell.openExternal('ms-settings:defaultapps');
}
function product({launchExe=process.execPath,win,prefs,expose,updatePrefs,isPrivate,browsing,validateConfig,applyProxy,getConfig,status,saveData,dataDir}){
  let tray;
  const language=()=>prefs.language==='zh'?'zh':'en';
  function setup(){
    if(tray){tray.destroy();tray=null;}
    if(!prefs.tray||isPrivate)return;
    tray=new Tray(path.join(__dirname,'browser.ico'));
    const show=()=>{win.show();win.restore();win.focus();};
    tray.on('click',show);tray.setToolTip('Personal Proxy Browser');
    tray.setContextMenu(Menu.buildFromTemplate([{label:language()==='en'?'Restore':'恢复窗口',click:show},{label:language()==='en'?'Close':'关闭窗口',click:()=>win.close()}]));
  }
  setup();win.on('minimize',()=>{if(tray)win.hide();});win.once('closed',()=>tray?.destroy());
  expose('product',()=>({language:language(),webLanguage:prefs.webLanguage||'en',version:app.getVersion(),engine:process.versions.electron,tray:!!prefs.tray,restore:!!prefs.restore,packaged:app.isPackaged,feed:prefs.feed||''}));
  expose('preferences',d=>{
    if(d.feed&&new URL(d.feed).protocol!=='https:')throw Error('仅允许 HTTPS 更新源');
    Object.assign(prefs,{feed:d.feed||'',language:d.language==='zh'?'zh':'en',tray:!!d.tray,restore:!!d.restore});
    if(['ui','zh','en'].includes(d.webLanguage))prefs.webLanguage=d.webLanguage;
    setup();updatePrefs();status('',{language:language()});
  });
  expose('register-app',async()=>{if(isPrivate)throw Error('请使用普通窗口');await register(launchExe);});
  const confirm=async (zh,en)=>(await dialog.showMessageBox(win,{message:language()==='en'?en:zh,buttons:language()==='en'?['Cancel','OK']:['取消','确定'],cancelId:0})).response===1;
  const keys=['bar','restore','theme','vertical','look','home','keys','defaultZoom','language','webLanguage','sleep','cacheMB'];
  expose('settings-backup',async()=>{
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'browser-settings.json'});
    if(!filePath)return;
    const {id,...proxy}=getConfig();
    fs.writeFileSync(filePath,JSON.stringify({format:1,settings:Object.fromEntries(keys.map(k=>[k,prefs[k]])),proxy},null,2));
  });
  expose('settings-reset',async restore=>{
    if(isPrivate)throw Error('请使用普通窗口');
    let incoming={bar:true,restore:false};
    if(restore){
      const {filePaths}=await dialog.showOpenDialog(win,{properties:['openFile']});if(!filePaths[0])return;
      if(fs.statSync(filePaths[0]).size>2000000)throw Error('备份过大');
      const backup=JSON.parse(fs.readFileSync(filePaths[0],'utf8'));
      if(backup.format!==1||!backup.settings)throw Error('无法识别备份');
      const proxy=validateConfig(backup.proxy),v=backup.settings;
      if(v.home){
        if(!Array.isArray(v.home.links)||!Array.isArray(v.home.starts))throw Error('首页设置无效');
        for(const url of [...v.home.starts,...v.home.links.map(i=>i.url),v.home.engine].filter(Boolean))if(!/^https?:$/.test(new URL(url).protocol))throw Error('无效网址');
      }
      if(v.look&&!Array.isArray(v.look.hide))throw Error('外观设置无效');
      if(!await confirm('恢复偏好设置并应用代理 '+(proxy.server||proxy.mode)+'？请仅使用可信备份。','Restore preferences and apply proxy '+(proxy.server||proxy.mode)+'? Only use a trusted backup.'))return;
      await applyProxy(proxy);incoming=v;
    }else if(!await confirm('重置外观、启动、语言和性能偏好？独立代理、隐私、密码及浏览数据将保留。','Reset appearance, startup, language and performance settings? Proxy, privacy, passwords and browsing data will be kept.'))return;
    for(const k of keys){delete prefs[k];if(Object.hasOwn(incoming,k))prefs[k]=incoming[k];}
    Object.assign(prefs,require('./controls').languagePreferences(prefs));
    setup();updatePrefs();status(language()==='en'?'Settings saved. Restart the browser to apply changes.':'设置已保存，请重启浏览器。',{language:language()});
  });
  expose('update-app',async local=>{
    if(!app.isPackaged)throw Error('请使用已签名的安装版');
    let file;
    if(local){
      const {filePaths}=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Windows 安装程序',extensions:['exe']}]});
      file=filePaths[0];if(!file)return;
    }else{
      const url=new URL(prefs.feed);if(url.protocol!=='https:')throw Error('请先设置 HTTPS 更新源');
      const get=async url=>{
        const res=await browsing.fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(120000)});
        if(!res.ok)throw Error('HTTP '+res.status);return res;
      };
      const feed=await (await get(url.href)).json();
      if(!compare(feed.version,app.getVersion()))return status('没有更新');
      const dest=new URL(feed.url,url);
      if(dest.origin!==url.origin||!await confirm('下载并验证版本 '+feed.version+'？','Download and verify version '+feed.version+'?'))return;
      const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'ppbrowser-'));
      file=path.join(dir,'Setup.exe');
      await require('node:stream/promises').pipeline((await get(dest.href)).body,fs.createWriteStream(file,{flags:'wx'}));
    }
    await verifyPublisher(process.execPath,file);
    if(!await confirm('签名已验证。启动安装包并关闭浏览器？','Signature verified. Start the installer and close the browser?'))return;
    const error=await shell.openPath(file);if(error)throw Error(error);app.quit();
  });
}
module.exports={product,integrate,compare,signed,verifyPublisher};

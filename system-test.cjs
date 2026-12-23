// Run with Node. Windows interactions are represented by in-memory test doubles.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(__dirname,'test-results','product-'));
const actions={},registry=[],opened=[],fetches=[];
let tasks,quit=false,signatures=true,otherOrigin=false,trayMenu;
const app={isPackaged:true,setAppUserModelId(){},setJumpList(items){tasks=items[0].items;},getVersion:()=>'1.0.0',getPath:()=>root,quit(){quit=true;}};
const shell={openPath:async file=>{opened.push(file);return '';},openExternal:async url=>{opened.push(url);}};
const dialog={showMessageBox:async()=>({response:1})};
const listeners={};
class Tray{
  on(){}setToolTip(){}setContextMenu(items){trayMenu=items;}destroy(){}
}
const win={on:(key,fn)=>listeners[key]=fn,once:(key,fn)=>listeners[key]=fn,hide(){this.hidden=true;},show(){this.hidden=false;},restore(){},focus(){}};
const browsing={fetch:async url=>{
  fetches.push(url);
  if(url.endsWith('.json'))return Response.json({version:'1.0.1',url:otherOrigin?'https://other.invalid/app.exe':'Setup.exe'});
  return new Response('dummy installation content');
}};
function execFile(file,args,options,done){
  if(file.endsWith('reg.exe')){registry.push(args);done(null,{});return;}
  const same=signatures||options.env.PP_FILE.endsWith('ProxyBrowser.exe');
  done(null,{stdout:(same?'A':'B').repeat(40)});
}
const context={module:{exports:{}},process:{execPath:'C:\\Example App\\ProxyBrowser.exe',env:{SystemRoot:'C:\\Windows'}},URL,AbortSignal,__dirname,
  require(name){
    if(name==='electron')return {app,shell,dialog,Menu:{buildFromTemplate:items=>items},Tray};
    if(name==='node:child_process')return {execFile};
    if(['node:fs','node:path','node:util','node:stream/promises'].includes(name))return require(name);
    throw Error(name);
  }
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'product.js'),'utf8'),context);
(async()=>{
  const {integrate,product}=context.module.exports;
  integrate();
  assert.deepEqual(Array.from(tasks,t=>t.args),['--new-window','--private']);
  product({win,browsing,prefs:{tray:true,feed:'https://updates.invalid/releases.json'},expose:(name,fn)=>actions[name]=fn});
  listeners.minimize();assert.equal(win.hidden,true);trayMenu[0].click();assert.equal(win.hidden,false);
  await actions['register-app']();
  assert.ok(registry.every(command=>command[1].startsWith('HKCU\\Software\\')));
  for(const scheme of ['http','https'])assert.ok(registry.some(command=>command.includes(scheme)&&command.includes('PersonalProxyBrowser.URL')));
  assert.ok(registry.some(command=>command.includes('"C:\\Example App\\ProxyBrowser.exe" "%1"')));
  assert.equal(opened.pop(),'ms-settings:defaultapps');
  otherOrigin=true;await actions['update-app'](false);assert.equal(fetches.length,1);assert.equal(opened.length,0);
  otherOrigin=false;signatures=false;await assert.rejects(actions['update-app'](false));assert.ok(!quit&&opened.length===0);
  signatures=true;await actions['update-app'](false);assert.ok(quit&&opened.length===1);
  assert.equal(fs.readFileSync(opened[0],'utf8'),'dummy installation content');
  console.log('PASS simulated Windows registration, URL quoting, jump list, tray, origin restriction, update mismatch rejection and matching publisher flow');
})().catch(e=>{console.error(e);process.exitCode=1;});

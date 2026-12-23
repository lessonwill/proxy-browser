let locale='zh';
const originals=new WeakMap();
function translateNode(node,key){
  const value=node[key];
  if(locale==='en'){
    const translated=translateLabel(value);
    if(value!==translated){originals.set(node,value);node[key]=translated;}
  }else if(originals.has(node)){
    const original=originals.get(node);
    if(value===translateLabel(original))node[key]=original;
    originals.delete(node);
  }
}
function localize(el){
  if(el.nodeType===3){
    const owner=el.parentElement;
    if(!owner||owner.closest('script,style,textarea,pre:not(#diagnostics):not(.hint),.entry-title,.entry strong,.home-links,#url-text,.suggestion,.group,.quick-link,.task-row span:first-child,#folders,[translate=no]'))return;
    if(owner.closest('.entry-url')&&!owner.closest('#download-list,#recent-list'))return;
    translateNode(el,'data');return;
  }
  if(el.nodeType!==1||el.getAttribute('translate')==='no')return;
  for(const key of ['placeholder','title','aria-label']){
    const attr=el.getAttributeNode(key);if(attr)translateNode(attr,'value');
  }
  el.childNodes.forEach(localize);
}
new MutationObserver(changes=>{
  if(locale!=='en')return;
  for(const change of changes){
    if(change.type==='attributes'){
      const attr=change.target.getAttributeNode(change.attributeName);
      if(attr&&!change.target.closest('[translate=no]'))translateNode(attr,'value');
    }else if(change.type==='characterData')localize(change.target);
    else change.addedNodes.forEach(localize);
  }
}).observe(document.body,{childList:true,subtree:true,characterData:true,attributeFilter:['placeholder','title','aria-label']});
function setLanguage(language){
  if(locale===language)return;
  locale=language;document.documentElement.lang=language==='en'?'en':'zh-CN';localize(document.body);
  const clock=document.querySelector('#home-page .clock');if(clock)clock.textContent=homeTime();
}
async function settingsPage(){
  const root=$('preferences-panel'),s=await call('product');
  const lang=options([['zh','简体中文'],['en','English']],s.language),tray=input('checkbox',s.tray),restore=input('checkbox',s.restore),feed=input('url',s.feed,'更新清单 HTTPS 地址');
  const webLanguage=options([['ui','跟随界面语言'],['zh','简体中文'],['en','English']],s.webLanguage);
  function group(title,...nodes){
    const el=node('section');el.append(node('h2',title),...nodes);return el;
  }
  root.replaceChildren(node('h1','设置'),
    group('用户与隐私',cmd('切换用户',profilePicker),cmd('隐私与网站设置',privacyPanel),cmd('代理设置',()=>openPanel('settings')),...(browser.isPrivate?[]:[cmd('多账号容器',containerPanel),cmd('密码管理',()=>openPanel('passwords'))])),
    group('启动与显示',cmd('自定义新标签页',customHome),cmd('自定义工具栏',appearance),cmd('任务管理器',taskManager),cmd('工作区与会话',workspacePanel)),
    group('偏好设置',field('语言',lang),field('网页首选语言（重启生效）',webLanguage),field('最小化到系统托盘',tray),field('启动时恢复上次网页',restore),field('更新清单 HTTPS 地址',feed),cmd('应用',async()=>{await call('preferences',{language:lang.value,webLanguage:webLanguage.value,restore:restore.checked,tray:tray.checked,feed:feed.value});await settingsPage();})),
    group('备份与恢复',cmd('备份设置',()=>call('settings-backup')),cmd('恢复设置',()=>call('settings-reset',true)),cmd('恢复默认设置',()=>call('settings-reset',false))),
    group('关于与更新',node('p','Personal Proxy Browser '+s.version+' · Electron '+s.engine),cmd('注册并打开默认应用设置',()=>call('register-app')),cmd('检查更新',()=>s.feed?call('update-app',false):api.action('engine-update')),cmd('验证本地更新包',()=>call('update-app',true))));
}

function routeStatus(cfg){
  $('strict').checked=!!cfg.strict;
  $('bypass').value=cfg.bypass||'';$('toggle-settings').dataset.health=cfg.mode==='system'?'system':'pending';
}
async function renderRoutes(){
  const data=await call('routes'),root=$('routes');root.replaceChildren(node('strong','代理配置'));
  const current=active()?.url;
  const name=input('text','','配置名称'),user=input('text','','代理账号（可选）'),password=input('password','','代理密码（可选）');
  user.autocomplete=password.autocomplete='off';
  const refresh=async promise=>{await promise;await renderRoutes();};
  const pick=()=>options(data.items.map(i=>[i.id,i.name]));
  for(const item of data.items){
    const box=node('div',null,'route-row');
    const isActive=data.current.id===item.id||data.current.mode==='system'&&item.id==='system';
    box.append(button((isActive?'✓ ':'')+item.name,item.server||item.name,()=>act(refresh(call('activate-route',item.id))),'route-pick'));
    if(item.id!=='system')box.firstChild.translate=false;
    box.append(button('独立标签','使用隔离登录会话打开当前地址',()=>act(call('route-tab',{id:item.id,url:/^https?:/.test(current)?current:undefined}))));
    if(item.id!=='system')box.append(button('×','移除配置',()=>act(refresh(call('remove-route',item.id)))));
    root.append(box);
  }
  const report=node('pre','Ctrl+Shift+P 切换下一组。独立标签使用单独登录会话，固定使用选定代理。');
  report.className='hint';
  const probe=async ip=>{
    report.textContent='正在检测…';
    if(ip){const result=await call('probe',{ip:true});report.textContent=result.detail;return;}
    report.textContent='';
    for(const item of data.items){
      const result=await call('probe',{id:item.id});
      report.textContent+=item.name+' · '+result.detail+' · '+result.ms+' ms\n';
      if(item.id===data.current.id)$('toggle-settings').dataset.health=result.ok?'ok':'bad';
    }
  };
  root.append(name,user,password,button('保存为配置','保存上方地址和凭据',()=>act(refresh(call('save-route',{name:name.value,user:user.value,password:password.value,mode:$('mode').value,server:$('server').value,strict:$('strict').checked,bypass:$('bypass').value})))),
    button('测速','逐个请求 example.com',()=>act(probe(false))),button('出口 IP','访问 api.ipify.org 检测当前会话',()=>act(probe(true))),report);
  root.append(button('导入','导入 JSON',()=>act(refresh(call('import-routes')))),button('导出','导出 JSON，不含账号和密码',()=>act(call('export-routes'))));
  const host=input('text','','网站域名'),select=pick();
  root.append(node('h3','网站规则'),node('p','普通标签打开匹配域名时进入独立标签，包含子域名。独立标签内的请求沿用该标签配置。','hint'));
  for(const rule of data.rules)root.append(button(rule.domain+' → '+data.items.find(x=>x.id===rule.id)?.name+' ×','删除规则',()=>act(refresh(call('rules',data.rules.filter(x=>x!==rule))))));
  root.append(host,select,button('添加规则','保存域名设置',()=>act(refresh(call('rules',[...data.rules.filter(r=>r.domain!==host.value),{domain:host.value,id:select.value}])))));
}
async function quickProxy(){
  const tab=active(),en=locale==='en';
  const [{items,current},options]=await Promise.all([call('routes'),call('tab-proxy-options',tab?.id)]);
  if(active()?.id!==tab?.id)return;
  const choices=(options?.choices||[]).map(({id,name,detail})=>{
    const chosen=options.selected===id;
    const b=commit((chosen?'✓ ':'')+name,()=>call('tab-proxy',{tabId:tab.id,choice:id}));
    b.className='choice tab-route';b.dataset.choice=id;b.translate=false;
    b.setAttribute('aria-pressed',String(chosen));
    b.title=name+' · '+detail;b.append(node('small',detail));return b;
  });
  const rows=items.map(item=>{
    const chosen=item.id===(current.id||(current.mode==='system'?'system':''));
    const b=commit((chosen?'✓ ':'')+item.name,()=>call('activate-route',item.id));
    if(item.id!=='system')b.translate=false;
    const speed=item.latency?(item.latency.ok?' · '+item.latency.ms+' ms':' · ×'):'';
    b.className='choice';b.append(node('small',(item.server||'Windows')+speed));b.disabled=browser.isPrivate;
    return b;
  });
  const mode={system:'跟随系统',pac_script:'PAC',fixed_servers:current.server?.split(':')[0]?.toUpperCase()};
  const result=node('p','','hint');
  const globalInfo=node('p',mode[current.mode]+(current.server?' · '+current.server:''),'hint');
  const check=cmd('检测连接',async()=>{
    check.disabled=true;result.textContent='正在检测…';
    try{
      const test=await call('probe',{ip:false});
      result.textContent=test.detail+' · '+test.ms+' ms';
      $('toggle-settings').dataset.health=test.ok?'ok':'bad';
    }finally{check.disabled=false;}
  });
  const manage=async()=>{dismissBubble();await openPanel('settings');};
  const redirect=[];
  if(tab?.identity){
    const i=tab.identity;
    const label=i.proxy==='default'?'跟随浏览器默认代理':items.find(p=>p.id===i.proxy)?.name||'代理不可用';
    const identity=node('p',(en?'Container · ':'容器 · ')+i.name+' · '+label+(i.strict?(en?' · Block direct':' · 禁止直连'):''),'hint');
    redirect.push(identity,cmd('更改容器代理',async()=>containerEditor(await call('containers'),i)));
  }
  if(tab?.redirectFrom&&/^https?:/.test(tab.url)){
    const origin=tab.redirectFrom;
    const alternatives=items.filter(item=>item.mode==='fixed_servers'&&item.id!==(tab.tabProxy?.choice||tab.route||current.id));
    const sites=node('p',origin+' → '+new URL(tab.url).origin,'hint');
    sites.translate=false;
    redirect.push(node('strong','跨站跳转'),sites);
    if(!alternatives.length){
      if(!browser.isPrivate)redirect.push(cmd('添加其他固定代理',manage));
    }else redirect.push(cmd('用其他独立代理打开原站首页',()=>{
      const choices=alternatives.map(item=>{
        const b=commit(item.name,()=>call('route-tab',{id:item.id,url:origin+'/',requireProxy:true}));
        b.translate=false;
        return b;
      });
      tools('用其他独立代理打开原站首页',node('p',origin,'hint'),...choices,cmd('管理配置与网站规则',manage));
    }));
  }
  const settings=cmd('管理配置与网站规则',manage);
  if(!options)return tools('切换默认代理',...rows,globalInfo,settings);
  const hint=!options.selected?(en?'Saved proxy unavailable. Requests are blocked until you choose another route.':'已保存的代理不可用。请选择其他线路，当前请求已拦截。'):options.separate?
    (en?'A separate session may require sign-in. Original session returns to your shared login.':'分离会话后可能需要重新登录。选择原会话可恢复共享登录。'):
    (en?'Changing routes reloads only this tab. Original session returns to your shared login.':'切换线路只会重新加载此标签页。选择原会话可恢复共享登录。');
  const global=cmd(en?'Change browser default…':'更改浏览器默认代理…',()=>tools('切换默认代理',...rows,globalInfo,settings));
  tools(en?'Tab proxy':'标签页代理',...choices,node('p',hint,'hint'),check,result,...redirect,...(browser.isPrivate?[]:[global,settings]));
}
window.addEventListener('DOMContentLoaded',()=>{
  const b=$('toggle-settings');
  b.onclick=()=>{if(panel==='settings')act(openPanel(null));else act(quickProxy());};
  b.oncontextmenu=e=>{e.preventDefault();dismissBubble();act(openPanel('settings'));};
});

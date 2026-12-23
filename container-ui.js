function identityMark(item){
  const mark=node('span',null,'identity-mark');
  mark.style.setProperty('--identity',item.color);mark.append(glyph(item.icon));return mark;
}
function identityLabel(el,item){
  el.replaceChildren(identityMark(item),node('span',item.name,'identity-name'));
  el.querySelector('.identity-name').translate=false;el.style.setProperty('--identity',item.color);
  el.title=item.name+(item.temporary?' · 临时':'');
}
function paintIdentity(tab){
  const chip=$('identity');
  chip.hidden=!tab?.identity;
  if(!chip.hidden){
    identityLabel(chip,tab.identity);
    chip.onclick=()=>act(chooseContainer({tab}));
  }
}
function appearancePicker(data,item){
  const selection={color:item?.color||data.colors[data.items.length%data.colors.length],icon:item?.icon||'person'};
  function buttons(key,values,labels){
    const row=node('div',null,'identity-options');
    for(const [index,value] of values.entries()){
      const b=button('',labels[index],()=>{selection[key]=value;paint();},key==='color'?'swatch':'identity-icon');
      b.setAttribute('aria-label',labels[index]);
      if(key==='color')b.style.setProperty('--choice',value);else b.append(glyph(value));
      b.dataset.value=value;row.append(b);
    }
    function paint(){
      for(const b of row.children)b.setAttribute('aria-pressed',String(b.dataset.value===selection[key]));
    }
    paint();return row;
  }
  return {selection,fields:[node('label','标签颜色'),buttons('color',data.colors,['蓝色','橙色','绿色','紫色','玫红','青色','灰色']),
    node('label','容器图标'),buttons('icon',data.icons,['个人','工作','家庭','收藏','学习','购物','安全'])]};
}
async function chooseContainer({urls,tab}={}){
  if(browser.isPrivate)return;
  const data=await call('containers');
  const choices=data.items.map(item=>{
    const b=commit(item.name,async()=>{
      if(tab)return call('container-reopen',{tabId:tab.id,id:item.id});
      if(urls){for(const url of urls)await openContainer(item.id,url);return;}
      return openContainer(item.id);
    });
    b.disabled=tab?.route===item.id;
    b.className='choice identity-choice';identityLabel(b,item);
    if(item.temporary)b.append(node('small','临时'));
    if(b.disabled)b.append(node('small','当前'));
    return b;
  });
  const other=[];
  if(tab?.identity&&!tab.identity.temporary&&tab.url){
    other.push(commit('创建桌面快捷方式',()=>call('desktop-link')));
  }
  if(tab?.route)other.push(commit('普通标签页',()=>call('container-reopen',{tabId:tab.id,id:null})));
  tools(tab?'在其他容器中重新打开':urls?'在容器中打开收藏':'新建容器标签页',...other,...choices,
    cmd('新建容器',()=>containerEditor(data,null,{urls,tab})),cmd('管理容器…',containerPanel));
}
function bookmarkIdentity(el,item){
  el.oncontextmenu=e=>{
    if(browser.isPrivate)return;
    e.preventDefault();e.stopPropagation();act(chooseContainer({urls:[item.url]}));
  };
}
function folderIdentity(items){
  return browser.isPrivate?[]:[cmd('在容器中全部打开',()=>chooseContainer({urls:items.map(i=>i.url)}))];
}
window.addEventListener('DOMContentLoaded',()=>{
  Object.assign(paths,{
    person:'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21v-2a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v2',
    case:'M3 7h18v13H3zM8 7V4h8v3M3 12h18M12 11v3',
    home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
    book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    shop:'M4 8h16l1 13H3zM8 10V7a4 4 0 0 1 8 0v3',
    shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5'
  });
  $('new-tab').title='新建标签页 (Ctrl+T) · 右键选择容器';
  $('new-tab').oncontextmenu=e=>{e.preventDefault();act(chooseContainer());};
});
async function containerRules(){
  const data=await call('containers');
  const permanent=data.items.filter(i=>!i.temporary);
  const host=input('text',active()?.url?new URL(active().url).hostname:'','例如 chatgpt.com');
  const select=options(permanent.map(i=>[i.id,i.name]),active()?.identity?.temporary?undefined:active()?.identity?.id);
  select.translate=false;
  if(!select.value&&permanent.length)select.selectedIndex=0;
  const rows=data.rules.map(r=>{
    const row=node('div',null,'identity-row'),label=node('span',r.domain+' → '+permanent.find(i=>i.id===r.id).name);
    label.translate=false;
    row.append(label,cmd('移除',async()=>{await call('container-rules',data.rules.filter(x=>x!==r));await containerRules();}));
    return row;
  });
  const add=cmd('添加规则',async()=>{
    await call('container-rules',[...data.rules,{domain:host.value,id:select.value}]);await containerRules();
  });
  add.disabled=!permanent.length;add.className='primary';
  tools('容器网站规则',node('p','从普通标签进入网站时自动使用指定永久容器，包含子域名。已有代理规则优先。手动打开的容器保持当前身份。','hint'),...rows,
    field('网站域名',host),field('永久容器',select),cmd('返回',containerPanel),add);
}
async function containerPanel(){
  const data=await call('containers'),rows=[];
  for(const item of data.items){
    const row=node('div',null,'identity-row');
    const open=commit(item.name,()=>openContainer(item.id));
    open.className='choice identity-choice';identityLabel(open,item);
    if(item.temporary)open.append(node('small','临时'));
    const hidden=browser.hiddenContainers?.includes(item.id);
    const count=browser.tabs.filter(t=>t.route===item.id).length;
    row.append(open);
    if(count)row.append(cmd((hidden?'显示':'隐藏')+' ('+count+')',async()=>{
      await call('container-visibility',{id:item.id,hide:!hidden});
      renderBrowser(await api.state());await containerPanel();
    }));
    row.append(cmd('编辑',()=>containerEditor(data,item)));
    rows.push(row);
  }
  const add=cmd('新建容器',()=>containerEditor(data));add.className='primary';
  const organize=commit('按容器整理',()=>call('container-sort'));organize.className='';
  const io=node('div',null,'identity-actions');
  io.append(cmd('导入配置',async()=>{await call('container-import');await containerPanel();}),cmd('导出配置',()=>call('container-export')));
  tools('多账号容器',...rows,node('p','不同容器的登录状态相互独立。临时容器在退出浏览器时失效。','hint'),add,cmd('网站规则',containerRules),organize,io);
}
async function openContainer(id,url){
  await call('container-open',{id,url});
  if(!url){$('address').focus();$('address').select();}
}
function containerEditor(data,item,launch){
  const name=input('text',item?.name,'容器名称');
  name.maxLength=32;
  const temporary=input('checkbox',item?.temporary);
  temporary.disabled=!!item;
  const look=appearancePicker(data,item);
  const proxy=options([['default','跟随浏览器默认代理'],['system','跟随系统'],...data.proxies.map(i=>[i.id,i.name])],item?.proxy||'default');
  if(!proxy.value){proxy.prepend(new Option('请选择可用代理','',true,true));proxy.value='';}
  for(const option of proxy.options)if(option.value&&!['default','system'].includes(option.value))option.translate=false;
  const strict=input('checkbox',item?.strict);
  const fields=[field('名称',name),...look.fields,field('容器代理',proxy),field('禁止直连（包括代理例外）',strict),
    node('p','可在代理设置中保存更多配置。切换代理会断开原有连接，刷新网页后生效。','hint'),field('临时容器',temporary)];
  const save=cmd(launch?'保存并打开':'保存',async()=>{
    if(!proxy.value)throw Error('请选择可用代理');
    const result=await call('container-save',{id:item?.id,proxy:proxy.value,strict:strict.checked,...look.selection,name:name.value,temporary:temporary.checked});
    if(!launch)return containerPanel();
    dismissBubble();
    if(launch.tab)return call('container-reopen',{tabId:launch.tab.id,id:result.id});
    if(launch.urls){for(const url of launch.urls)await openContainer(result.id,url);return;}
    await openContainer(result.id);
  });
  save.className='primary';
  const actions=[cmd('返回',containerPanel),save];
  if(item)actions.unshift(cmd('清除数据',()=>tools('清除此容器的网站数据？',node('p','此容器将退出网站登录。请先关闭该容器的全部标签页。'),cmd('取消',containerPanel),cmd('确认清除',async()=>{await call('container-clear',item.id);await containerPanel();show('已清除容器网站数据');}))));
  if(item)actions.unshift(cmd('删除',()=>tools('删除容器？',node('p','将清除本容器的网站数据，无法撤销。'),cmd('取消',containerPanel),cmd('确认删除',async()=>{await call('container-delete',item.id);await containerPanel();}))));
  tools(item?'编辑容器':'新建容器',...fields,...actions);
  name.onkeydown=e=>{if(e.key==='Enter')save.click();};
}

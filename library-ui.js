function decodeBookmarks(source){
  const rows=[];
  function add(url,title,folder,props={}){
    try{const u=new URL(url);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password)rows.push({url:u.href,title,folder,...props});}catch{}
  }
  if(source.trim().startsWith('{')){
    function walk(x,path){
      if(x.type==='url')add(x.url,x.name,path);
      else for(const child of x.children||[])walk(child,[path,x.name].filter(Boolean).join('/'));
    }
    Object.values(JSON.parse(source).roots).forEach(x=>walk(x,''));return rows;
  }
  const template=node('template');template.innerHTML=source;
  for(const a of template.content.querySelectorAll('a[href]')){
    const path=[];
    for(let dl=a.closest('dl');dl;dl=dl.parentElement?.closest('dl')){
      const title=dl.previousElementSibling;
      if(title?.tagName==='H3')path.unshift(title.textContent);
    }
    add(a.getAttribute('href'),a.textContent,path.join('/'),{tags:a.getAttribute('tags'),note:a.dataset.note,pinned:a.dataset.pinned==='1'});
  }
  return rows;
}
function encodeBookmarks(rows){
  const escape=s=>String(s||'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function tree(list){
    const children=new Map();let html='<DL><p>\n';
    for(const i of list){
      if(!i.folder){html+='<DT><A HREF="'+escape(i.url)+'" TAGS="'+escape(i.tags)+'" DATA-NOTE="'+escape(i.note)+'" DATA-PINNED="'+(+!!i.pinned)+'">'+escape(i.title)+'</A>\n';continue;}
      const [name,...rest]=i.folder.split('/');
      if(!children.has(name))children.set(name,[]);
      children.get(name).push({...i,folder:rest.join('/')});
    }
    for(const [key,items] of children)html+='<DT><H3>'+escape(key)+'</H3>\n'+tree(items);
    return html+'</DL><p>\n';
  }
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n'+tree(rows);
}
const marked=area=>[...$(area+'-list').querySelectorAll('input:checked')].map(el=>el.value);
function mark(id,title){
  const c=input('checkbox',false);c.value=id;c.setAttribute('aria-label','选择 '+title);return c;
}
const cmd=(name,fn)=>button(name,name,()=>act(Promise.resolve().then(fn)));
function batch(op,options={}){return call('bookmarks-batch',{op,ids:marked('bookmark'),...options});}
function toggleChecks(area){
  const list=[...$(area+'-list').querySelectorAll('input[type=checkbox]')],on=list.some(x=>!x.checked);
  list.forEach(x=>x.checked=on);
}
function folderContext(folder){
  return e=>{
    e.preventDefault();
    const items=browser.bookmarks.filter(i=>i.folder===folder||i.folder?.startsWith(folder+'/'));
    const path=input('text',folder,'文件夹路径');
    tools(folder,...folderIdentity(items),commit('全部打开 ('+items.length+')',()=>batch('open',{ids:items.map(i=>i.id)})),
      field('移动文件夹或重命名',path),commit('保存',()=>batch('rename',{from:folder,folder:path.value})));
  };
}
function folderTree(){
  const root=node('div'),folders=new Map([['',root]]);
  for(const item of browser.bookmarks){
    let prefix='';
    for(const name of (item.folder||'').split('/').filter(Boolean)){
      const path=[prefix,name].filter(Boolean).join('/');
      if(!folders.has(path)){
        const branch=node('details'),title=node('summary'),select=cmd(name,()=>{selectedFolder=path;renderBookmarks();dismissBubble();});
        const open=()=>batch('open',{ids:browser.bookmarks.filter(i=>i.folder===path||i.folder.startsWith(path+'/')).map(i=>i.id)});
        title.oncontextmenu=e=>{e.preventDefault();tools(path,...folderIdentity(browser.bookmarks.filter(i=>i.folder===path||i.folder?.startsWith(path+'/'))),commit('全部打开',open));};
        title.append(select,cmd('全部打开',open));branch.append(title);bookmarkDrop(title,{folder:path});folders.get(prefix).append(branch);folders.set(path,branch);
      }
      prefix=path;
    }
  }
  tools('收藏目录',root);
}
function groupDate(ts){
  if(!ts)return '较早';
  const now=new Date(),date=new Date(ts).toLocaleDateString();if(date===now.toLocaleDateString())return '今天';
  now.setDate(now.getDate()-1);return date===now.toLocaleDateString()?'昨天':date;
}
function historyQuery(){
  const date=(id,plus)=>{if(!$(id).value)return;const d=new Date($(id).value+'T00:00:00');return d.setDate(d.getDate()+plus);};
  return {query:$('history-search').value,from:date('start-date',0),to:date('end-date',1),limit:historyLimit};
}
let historyLimit=500;
async function libraryOptions(history){
  const s=await call('library-settings');
  if(history){
    const days=input('number',s.days||0);
    tools('历史记录',field('保留天数，0 表示不限',days),commit('保存',()=>call('library-save',{days:days.value})),node('h3','最近关闭的窗口'),...s.closed.map((list,index)=>commit(list.length+' 个标签 · '+list[0].url,()=>call('restore-window',index))),node('h3','最近关闭的标签'),...browser.closedTabs.filter(t=>t.url).map(t=>cmd(t.title||t.url,()=>call('reopen',t.id))));return;
  }
  const dir=input('text',s.dir||'','系统下载文件夹'),ask=input('checkbox',s.ask!==false),notify=input('checkbox',s.notify),category=input('checkbox',s.category);
  dir.readOnly=true;
  tools('下载设置',dir,cmd('选择文件夹',async()=>dir.value=await call('choose-directory')||dir.value),field('每次询问保存位置',ask),field('按文件类型保存到子目录',category),field('完成时通知',notify),commit('保存',()=>call('library-save',{dir:dir.value,ask:ask.checked,notify:notify.checked,category:category.checked})));
}
window.addEventListener('DOMContentLoaded',()=>{
  function bar(before,...children){const el=node('div',null,'library-bar');el.append(...children);$(before).before(el);}
  bar('folder-bar',cmd('目录',folderTree),cmd('导入',async()=>{const s=await call('choose-bookmarks');if(s)await batch('import',{items:decodeBookmarks(s)});}),cmd('导出 HTML',()=>call('library-export',{html:encodeBookmarks(browser.bookmarks)})),cmd('合并重复',()=>batch('merge')),cmd('全选',()=>toggleChecks('bookmark')),cmd('批量编辑',()=>{
    const folder=input('text',selectedFolder,'目标文件夹'),tags=input('text','','新标签');
    tools('批量编辑',folder,commit('移动',()=>batch('edit',{folder:folder.value})),tags,commit('替换标签',()=>batch('edit',{tags:tags.value})));
  }),cmd('检查链接',async()=>{const res=await batch('check');if(res)tools('检查结果 · 部分网站不支持 HEAD 请求',node('pre',res.join('\n')));}),cmd('删除选中',()=>batch('delete')),cmd('撤销',()=>batch('undo')));
  const start=input('date'),end=input('date'),sort=options([['date','按日期'],['domain','按网站']]);
  start.id='start-date';end.id='end-date';sort.id='history-order';
  for(const el of [start,end,sort])el.onchange=()=>act(renderHistory());
  bar('history-list',start,'至',end,sort,cmd('全选',()=>toggleChecks('history')),cmd('删除选中',()=>call('remove-visits',marked('history').map(Number))),cmd('导出',()=>call('library-export',{q:historyQuery()})),cmd('最近关闭及设置',()=>libraryOptions(true)));
  const type=options([['date','按日期'],['kind','按类型']]);type.id='download-order';type.onchange=()=>renderDownloads();
  bar('download-list',type,cmd('下载设置',()=>libraryOptions(false)));
});

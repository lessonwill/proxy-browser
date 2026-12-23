const homeTime=()=>new Date().toLocaleTimeString(locale==='en'?'en-US':'zh-CN',{hour:'2-digit',minute:'2-digit'});
const engines=[['https://www.google.com/search?q=%s','Google'],['https://www.bing.com/search?q=%s','Bing'],['https://www.baidu.com/s?wd=%s','百度']];
let homeRevision=0;
async function renderHome(){
  const revision=++homeRevision;
  const data=await call('home-data'),el=$('home-page');
  if(el.hidden||revision!==homeRevision)return;
  const h=data.home;
  el.replaceChildren();el.style.backgroundColor=h.background||'';
  const picture=await call('wallpaper',h.rotate);
  if(el.hidden||revision!==homeRevision)return;
  el.style.backgroundImage=picture?'linear-gradient(#15213855,#15213866),url("'+picture+'")':'';
  el.classList.toggle('photo',!!picture);
  const clock=node('div',homeTime(),'clock');
  const search=node('form'),q=input('search','','搜索或输入网址');
  const engine=options(engines.some(e=>e[0]===h.engine)||!h.engine?engines:[...engines,[h.engine,'自定义']],h.engine);
  engine.onchange=()=>act(call('home-save',{...h,links:h.links||[],starts:h.starts||[],engine:engine.value}));
  search.append(engine,q);search.onsubmit=e=>{e.preventDefault();if(q.value.trim())act(api.navigate(q.value));};
  el.append(clock,search);
  const shortcuts=h.links||[];
  const store=async links=>{
    const {home:latest}=await call('home-data');
    if(JSON.stringify(latest.links||[])!==JSON.stringify(shortcuts)){
      await renderHome();throw Error('快捷方式已在其他窗口更改，请重试');
    }
    await call('home-save',{...latest,starts:latest.starts||[],links});await renderHome();
  };
  function edit(index=-1){
    const old=shortcuts[index]||{};
    const name=input('text',old.name),url=input('url',old.url,'https://example.com'),group=input('text',old.group),icon=input('text',old.icon);
    icon.maxLength=4;
    const buttons=index<0?[]:[commit('删除',()=>store(shortcuts.filter((_,i)=>i!==index)))];
    tools(index<0?'添加快捷方式':'编辑快捷方式',field('名称',name),field('网址',url),field('组名',group),field('图标文字',icon),...buttons,cmd('取消',dismissBubble),commit('保存',()=>{
      const value=url.value.trim();
      if(!value)throw Error('请输入网址');
      const address=new URL(/^[a-z]+:\/\//i.test(value)?value:'https://'+value);
      const next=[...shortcuts];
      next[index<0?next.length:index]={name:name.value.trim()||address.host,url:address.href,group:group.value.trim(),icon:icon.value.trim()};
      return store(next);
    }));
  }
  const section=(title,links,editable=false)=>{
    if(!links.length)return;
    const rail=node('div',null,'home-links');
    for(const item of links){
      const b=button('',item.url,()=>act(item.id?call('reopen',item.id):api.navigate(item.url)));
      b.append(node('b',item.icon||item.name?.slice(0,1)||item.title?.slice(0,1)||'↗'),node('span',item.name||item.title||item.url));rail.append(b);
      if(!editable)continue;
      const index=shortcuts.indexOf(item),type='application/x-home-shortcut';
      b.draggable=true;
      b.oncontextmenu=e=>{e.preventDefault();edit(index);};
      b.ondragstart=e=>e.dataTransfer.setData(type,String(index));
      b.ondragover=e=>{if(e.dataTransfer.types.includes(type))e.preventDefault();};
      b.ondrop=e=>{
        e.preventDefault();
        const raw=e.dataTransfer.getData(type),from=Number(raw);
        if(!raw||from===index||!shortcuts[from])return;
        const next=shortcuts.slice();const [moved]=next.splice(from,1);
        next.splice(index,0,{...moved,group:item.group});
        act(store(next));
      };
    }
    const heading=node('h3',title||'快捷方式');if(editable&&title)heading.translate=false;
    el.append(heading,rail);
  };
  for(const group of new Set(shortcuts.map(x=>x.group)))section(group,shortcuts.filter(x=>x.group===group),true);
  el.append(button('添加快捷方式','右键编辑快捷方式，拖动排序',()=>edit(),'add-shortcut'));
  section('常用网站',data.frequent.slice(0,6));
  section('最近访问',data.recent.slice(0,6));section('最近关闭',browser.closedTabs.slice(0,6));
  el.append(button('代理 · '+data.proxy+' · '+({system:'系统模式',pending:'待检测',ok:'连接成功',bad:'连接失败'}[data.health]||'待检测'),'管理代理',()=>act(openPanel('settings'))),button('自定义首页','添加快捷方式和更换背景',()=>act(customHome())));
}
setInterval(()=>{const el=document.querySelector('.clock');if(el)el.textContent=homeTime();},15000);
async function customHome(){
  const {home:h}=await call('home-data');
  const mode=options([['local','本地首页'],['blank','空白页'],['google','Google 网站']],h.mode||'local');
  const engine=input('url',h.engine||engines[0][0]),color=input('color',h.background||'#e7eef8'),rotate=input('checkbox',h.rotate);
  const starts=node('textarea'),links=node('textarea');
  starts.value=(h.starts||[]).join('\n');links.value=(h.links||[]).map(l=>[l.name,l.url,l.group,l.icon].join('|')).join('\n');
  const lines=el=>el.value.split('\n').map(s=>s.trim()).filter(Boolean);
  tools('自定义新标签页',field('打开方式',mode),field('搜索引擎地址（%s 代表关键词）',engine),
    field('启动网址，每行一个，留空使用新标签页',starts),field('快捷方式，每行填写 名称|网址|组名|图标文字',links),
    field('背景颜色',color),field('随机轮换图片',rotate),button('选择本地背景图片','支持多选',()=>act(call('home-image'))),
    commit('保存',async()=>{await call('home-save',{mode:mode.value,engine:engine.value,starts:lines(starts),links:lines(links).map(line=>{const [name,url,group,icon]=line.split('|');return {name,url,group,icon};}),background:color.value,rotate:rotate.checked});if(!$('home-page').hidden)await renderHome();}));
}
const $ = id => document.getElementById(id);
const api = window.browserAPI;
let browser = { tabs: [], bookmarks: [], activeTabId: null }, panel = null, passwords = { entries: [], pending: null };
let toast;
const show = text => {
  if(!text || text==='就绪')return;
  $('status').textContent=text;
  clearTimeout(toast);toast=setTimeout(()=>{ $('status').textContent=''; },5000);
};
const act = promise => promise.catch(error => show(error.message));
const active = () => browser.tabs.find(tab => tab.id === browser.activeTabId);
function button(text, title, handler, className = '') {
  const result = document.createElement('button'); result.type = 'button'; result.textContent = text; result.title = title; result.className = className;
  result.onclick = handler; return result;
}
const managers = ['preferences','bookmarks', 'history', 'downloads','passwords'];
function displayPanel(next) {
  panel = next;
  document.body.classList.toggle('has-sidebar', next==='settings');
  for (const name of ['settings', ...managers, 'passwords']) {
    $(name + '-panel').hidden = name !== panel && name !== active()?.internal;
    $('toggle-' + name).setAttribute('aria-expanded', String(name === panel || name === active()?.internal));
  }
  $('toggle-settings').setAttribute('aria-pressed', String(panel === 'settings'));
  $('toggle-settings').textContent=panel==='settings'?'收起代理':active()?.tabProxy?(locale==='en'?'Proxy · ':'代理 · ')+active().tabProxy.name:active()?.identity?'代理':active()?.routeName?'独立 · '+active().routeName:'代理';
}
async function openPanel(next) {
  if (managers.includes(next)) {
    hideSuggestions();
    renderBrowser(next==='passwords'?await call('passwords-page'):await api.openManager(next));
    return;
  }
  await api.setSidebar(!!next); displayPanel(next);if(next==='settings')await renderRoutes();

  hideSuggestions();
  if (panel === 'history') await renderHistory();
}
for (const name of ['settings', 'bookmarks', 'passwords', 'downloads', 'history']) $('toggle-' + name).onclick = () => act(openPanel(managers.includes(name) ? name : panel === name ? null : name));
function bytes(value) {
  if (value < 1024) return value + ' B';
  if (value < 1048576) return (value / 1024).toFixed(1) + ' KB';
  return (value / 1048576).toFixed(1) + ' MB';
}
let downloadEntries = [];
function renderDownloads(entries = downloadEntries) {
  downloadEntries = entries;
  const count = entries.filter(item => item.state === 'progressing').length;
  $('toggle-downloads').dataset.count = count || '';
  $('download-list').replaceChildren();
  const query = $('download-search').value.trim().toLowerCase();
  $('recent-list').replaceChildren();
  function controls(item){
    const actions=document.createElement('div');actions.className='row';
    if(item.active){
      const label=item.paused||item.state==='interrupted'?'继续':'暂停';
      actions.append(button(label,label+'下载',()=>act(api.pauseDownload(item.id))),button('取消','取消下载',()=>act(api.cancelDownload(item.id))));
    }
    if(item.state==='completed')actions.append(button('打开所在文件夹',item.path,()=>act(api.revealDownload(item.id))));
    const perform=op=>call('download-action',{id:item.id,op});
    if(item.state==='completed')actions.append(cmd('打开',()=>perform('open')));
    if(!item.active&&item.state!=='completed'&&item.url)actions.append(cmd('重试',()=>perform('retry')));
    if(item.url)actions.append(cmd('复制链接',()=>perform('copy')));
    return actions;
  }
  function downloadCard(item){
    const card=document.createElement('div');card.className='entry';
    const title=document.createElement('strong');title.textContent=item.filename;
    const details=document.createElement('div');details.className='entry-url';
    const states={progressing:'下载中',completed:'已完成',cancelled:'已取消',interrupted:'已中断'};
    details.textContent=(item.paused?'已暂停':states[item.state]||item.state)+' · '+bytes(item.received)+(item.total?' / '+bytes(item.total):'');
    if(item.active&&!item.paused&&item.speed>0)details.textContent+=' · '+bytes(item.speed)+'/s'+(item.total?' · 剩余 '+Math.ceil((item.total-item.received)/item.speed)+' 秒':'');
    card.append(title,details);
    if(item.active){
      const progress=document.createElement('progress');progress.max=item.total||1;
      if(item.total)progress.value=item.received;
      progress.setAttribute('aria-label',item.filename+' 下载进度');card.append(progress);
    }
    card.append(controls(item));return card;
  }
  for(const item of entries.slice(0,5))$('recent-list').append(downloadCard(item));
  if(!entries.length)$('recent-list').textContent='暂无下载记录';
  const byType=$('download-order')?.value==='kind';
  const list=byType?[...entries].sort((a,b)=>String(a.kind).localeCompare(b.kind)):entries;
  let last;
  for (const item of list.filter(item => (item.filename + ' ' + (item.path || '')).toLowerCase().includes(query))) {
    const group=byType?item.kind||'其他':groupDate(item.time);
    if(last!==group)$('download-list').append(node('h3',group));last=group;
    $('download-list').append(downloadCard(item));
  }
  if (!$('download-list').childElementCount) $('download-list').textContent = query ? '未找到匹配的下载。' : '本次还没有下载。';
}
$('download-search').oninput = () => renderDownloads();
$('clear-downloads').onclick = () => act(api.clearDownloads());
function renderTabs() {
  const fragment = document.createDocumentFragment();
  let lastGroup;
  for (const tab of browser.tabs) {
    if(browser.hiddenContainers?.includes(tab.route))continue;
    const group=browser.groups?.[tab.group];
    if(group && lastGroup!==tab.group){
      const chip=button(group.name,'折叠或展开组',()=>act(api.action('group',{group:tab.group,collapse:true})),'group');
      chip.style.backgroundColor=group.color;chip.oncontextmenu=e=>{e.preventDefault();editGroup(tab);};fragment.append(chip);
    }
    lastGroup=tab.group;
    if(group?.folded && tab.id!==browser.activeTabId)continue;
    const row = document.createElement('div'); row.className = 'tab' + (tab.id === browser.activeTabId ? ' active' : '');
    const select = button(tab.title, tab.url || tab.title, () => act(api.activateTab(tab.id)), 'tab-label');
    if(!tab.internal&&tab.url)select.translate=false;
    row.draggable=true;
    row.oncontextmenu=e=>{e.preventDefault();act(api.tabMenu(tab.id));};
    row.onpointerdown=e=>{if(e.button===0)call('drag',tab.id).then(token=>row.dataset.token=token);};
    row.ondragstart=e=>{e.dataTransfer.setData('application/x-tab',String(tab.id));e.dataTransfer.setData('application/x-browser-window',row.dataset.token||'');e.dataTransfer.setData('application/x-window-id',String(windowId));};
    row.ondragend=e=>{if(e.dataTransfer.dropEffect==='none' && (e.clientX<0||e.clientX>innerWidth||e.clientY<0||e.clientY>innerHeight))act(call('detach',tab.id));};
    row.ondragover=e=>e.preventDefault();
    row.ondrop=e=>{e.preventDefault();if(e.dataTransfer.getData('application/x-window-id')!==String(windowId))return;e.stopPropagation();act(api.reorder({from:Number(e.dataTransfer.getData('application/x-tab')),to:tab.id}));};
    row.classList.toggle('pinned',!!tab.pinned);
    enhanceTab(tab,row,select,group);
    if(tab.identity){row.classList.add('identity-tab');row.style.setProperty('--identity',tab.identity.color);select.title=tab.identity.name+' · '+select.title;}
    row.classList.toggle('selected',browser.selection?.includes(tab.id));
    if(tab.locked||tab.asleep)select.textContent=(tab.locked?'▣ ':'◌ ')+select.textContent;
    select.onclick=e=>{
      if(e.shiftKey||e.ctrlKey){
        const a=browser.tabs.indexOf(active()),b=browser.tabs.indexOf(tab),ids=new Set(browser.selection?.length?browser.selection:[browser.activeTabId]);
        if(e.shiftKey)browser.tabs.slice(Math.min(a,b),Math.max(a,b)+1).forEach(t=>ids.add(t.id));
        else if(ids.has(tab.id))ids.delete(tab.id);else ids.add(tab.id);
        act(call('select',[...ids]));
      }else{if(browser.selection?.length)act(call('select',[]));act(api.activateTab(tab.id));}
    };
    if(tab.icon){const img=document.createElement('img');img.src=tab.icon;img.alt='';select.prepend(img);}
    else select.prepend(glyph(tab.internal?'folder':'globe'));
    select.setAttribute('role', 'tab'); select.setAttribute('aria-selected', String(tab.id === browser.activeTabId));
    const close=iconButton('close','关闭标签页',()=>act(api.closeTab(tab.id)));close.className='tab-close';row.append(select,close);
    if(tab.tabProxy){
      const title=(locale==='en'?'Tab proxy · ':'标签页代理 · ')+tab.tabProxy.name;
      select.title=title+' · '+select.title;
      const badge=node('span',tab.tabProxy.name,'tab-proxy-badge');
      badge.translate=false;badge.title=title;badge.setAttribute('aria-label',title);
      badge.onclick=()=>act(api.activateTab(tab.id).then(()=>quickProxy()));
      row.insertBefore(badge,close);
    }
    if(tab.audible||tab.muted){const sound=button('',tab.muted?'取消静音':'静音',()=>act(api.action('mute',tab.id)),'sound');sound.append(glyph(tab.muted?'mute':'audio'));row.insertBefore(sound,row.lastChild);}
    row.onauxclick = event => { if (event.button === 1) { event.preventDefault(); act(api.closeTab(tab.id)); } };
    fragment.append(row);
  }
  $('tabs').replaceChildren(fragment);
  $('star').replaceChildren(glyph('star'));$('star').classList.toggle('saved',browser.bookmarks.some(item=>item.url===active()?.url));
}
let selectedFolder='';
function renderBookmarks() {
  const folders=new Set();
  for(const item of browser.bookmarks){
    let prefix='';
    for(const part of (item.folder||'').split('/').filter(Boolean)){
      prefix=prefix?prefix+'/'+part:part;folders.add(prefix);
    }
  }
  if(!folders.has(selectedFolder))selectedFolder='';
  $('folders').replaceChildren();$('folder-bar').replaceChildren();
  for(const folder of ['',...folders]){
    if(folder)$('folders').append(new Option(folder,folder));
    const chip=button(folder||'全部收藏',folder||'全部收藏',()=>{selectedFolder=folder;renderBookmarks();});
    if(folder){chip.translate=false;chip.oncontextmenu=folderContext(folder);}
    chip.setAttribute('aria-pressed',String(selectedFolder===folder));bookmarkDrop(chip,{folder});$('folder-bar').append(chip);
  }
  quickLinks();
  $('bookmark-list').replaceChildren();
  const query = $('bookmark-search').value.toLowerCase();
  for (const item of browser.bookmarks.filter(item => (!selectedFolder || item.folder===selectedFolder || item.folder?.startsWith(selectedFolder+'/')) && [item.title,item.url,item.folder,item.note,item.tags].join(' ').toLowerCase().includes(query))) {
    const card = document.createElement('div'); card.className = 'entry';
    const url = document.createElement('div'); url.className = 'entry-url'; url.textContent = (item.folder ? item.folder+' · ' : '') + item.url;
    const actions = document.createElement('div'); actions.className = 'row';
    actions.append(mark(item.id,item.title),button('新标签', '在新标签打开', () => act(api.newTab(item.url))), button('编辑', '编辑收藏', () => act(editBookmark(item))), button('删除', '删除收藏', () => act(api.deleteBookmark(item.id))));
    card.append(button((item.pinned ? '★ ' : '') + item.title, item.url, () => act(api.navigate(item.url)), 'entry-title'), url, actions);
    bookmarkDrag(card,item);$('bookmark-list').append(card);
  }
  if (!$('bookmark-list').childElementCount) $('bookmark-list').textContent = browser.bookmarksError || '暂无匹配的收藏。';
}
async function editBookmark(item) {
  const current = active()?.internal ? null : active();
  const popup=active()?.internal!=='bookmarks';
  item ||= browser.bookmarks.find(entry => entry.url === current?.url);
  $('bookmark-tags').value=item?.tags||'';$('bookmark-note').value=item?.note||'';
  $('bookmark-folder').value=item?.folder || selectedFolder;
  $('bookmark-id').value = item?.id || '';
  $('bookmark-title').value = item?.title || (current?.url ? current.title : '');
  $('bookmark-url').value = item?.url || current?.url || '';
  $('bookmark-pinned').checked = item ? item.pinned : true;
  $('bookmark-editor').hidden = false;
  if(popup) await bubble($('bookmark-editor'), item?'编辑收藏':'收藏此网页');
  if(!$('bookmark-editor').hidden)$('bookmark-title').focus();
}
function renderPasswords() {
  $('add-password').disabled=!!browser.isPrivate;
  $('toggle-passwords').textContent = passwords.pending ? '密码 · 待保存' : '密码';
  $('password-pending').hidden = !passwords.pending;
  $('confirm-password').textContent=passwords.pending?.update?'更新密码':'保存密码';
  renderVaultTools();if (passwords.pending) $('password-pending-text').textContent = (passwords.pending.update?'更新 ':'保存 ') + passwords.pending.origin + ' 的账号 ' + passwords.pending.username + '？请确认登录成功后保存。';
  $('password-list').replaceChildren();
  for (const item of passwords.entries.filter(i=>(i.origin+' '+i.username).toLowerCase().includes($('password-search').value.trim().toLowerCase()))) {
    const card = document.createElement('div'); card.className = 'entry';
    const title = document.createElement('strong'); title.textContent = item.username;
    const site = document.createElement('div'); site.className = 'entry-url'; site.textContent = item.origin;
    const actions = document.createElement('div'); actions.className = 'row';
    actions.append(cmd('查看',()=>call('view-password',item.id)),button('打开网站', item.origin, () => act(api.newTab(item.origin))), button('填充', '填充当前网页的登录表单', () => act(api.fillPassword(item.id))), button('删除', '删除此账号', () => act(api.deletePassword(item.id))));
    card.append(title, site, actions); $('password-list').append(card);
  }
  if (!$('password-list').childElementCount) $('password-list').textContent = passwords.error || '尚未保存账号。';
}
function renderBrowser(next) {
  const switched = next.activeTabId !== browser.activeTabId;
  const previousURL = active()?.url;
  const bookmarksChanged = JSON.stringify(next.bookmarks) !== JSON.stringify(browser.bookmarks);
  browser = next;setLanguage(next.language);showFailure(active()?.failure);
  if(switched&&active()?.internal==='preferences')act(settingsPage());
  $('home-page').hidden=active()?.internal!=='home';
  if(!$('home-page').hidden && switched)act(renderHome());
  applyLook(next.look);
  document.body.classList.toggle('vertical',!!next.vertical);
  $('split-end').hidden=!next.split;
  document.body.classList.toggle('private',!!next.isPrivate);
  if (switched) { hideSuggestions(); dismissBubble(); $('findbar').hidden=true; $('matches').textContent=''; }
  $('quick-row').hidden=next.barVisible===false;
  $('toggle-settings').dataset.health=next.health;
  $('toggle-settings').title=active()?.tabProxy?(locale==='en'?'Tab proxy · ':'标签页代理 · ')+active().tabProxy.name:active()?.identity?'容器代理设置':active()?.routeName?'独立标签 · '+active().routeName:'切换代理，右键管理配置';
  $('site').title=active()?.url || '新标签页';
  $('reload').replaceChildren(glyph(active()?.loading?'stop':'reload'));
  if (switched || next.sidebarVisible === false) displayPanel(active()?.internal || null);
  if (active()?.internal === 'history') act(renderHistory());
  const internal = !!active()?.internal;
  for (const name of ['back', 'forward', 'star', 'zoom-reset']) $(name).disabled = internal;
  if (switched || (document.activeElement !== $('address') && previousURL !== active()?.url)) $('address').value = active()?.url || '';
  urlDisplay();
  const percent = Math.round((active()?.zoomFactor || 1) * 100);
  $('zoom-controls').hidden=percent===100;
  $('zoom-reset').textContent = percent + '%';
  $('zoom-out').disabled = internal || percent <= 25;
  $('zoom-in').disabled = internal || percent >= 500;
  paintIdentity(active());renderTabs(); if (bookmarksChanged || !$('quick-bar').childElementCount) renderBookmarks();
  if (switched) $('tabs').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const syncMode = () => { $('strict-label').hidden=$('mode').value!=='pac_script'; $('server').disabled = $('mode').value === 'system';$('bypass').disabled=$('mode').value!=='fixed_servers'; };
$('mode').onchange = syncMode;
api.state().then(state => {
  document.documentElement.classList.toggle('dark',state.dark);
  if(state.extensionError)show(state.extensionError);
  renderBrowser(state); passwords = state.passwords; renderPasswords(); renderDownloads(state.downloads);
  routeStatus(state.config);
  $('mode').value = state.config.mode; $('server').value = state.config.server;
  $('version').textContent = 'Electron ' + state.version + ' · ' + (state.isPrivate?'无痕窗口':'普通窗口');
  syncMode(); show(state.configError || '就绪');
}).catch(error => show(error.message));
$('navigation').onsubmit = event => { event.preventDefault(); hideSuggestions(); $('address').blur(); act(api.navigate($('address').value)); };
for (const action of ['back', 'forward', 'reload']) $(action).onclick = () => act(api[action]());
for (const action of ['in', 'out', 'reset']) $('zoom-' + action).onclick = () => act(api.zoom(action));
$('new-tab').onclick = () => act(api.newTab().then(()=>{$('address').focus();$('address').select();}));
$('star').onclick = () => act(editBookmark());
$('add-bookmark').onclick = () => act(editBookmark());
$('bookmark-search').oninput = renderBookmarks;
$('cancel-bookmark').onclick = () => { dismissBubble(); $('bookmark-editor').hidden = true; };
$('bookmark-editor').onsubmit = async event => {
  event.preventDefault();
  try { await api.saveBookmark({ id: $('bookmark-id').value || undefined, title: $('bookmark-title').value, url: $('bookmark-url').value, note:$('bookmark-note').value,tags:$('bookmark-tags').value,folder:$('bookmark-folder').value,pinned: $('bookmark-pinned').checked }); $('bookmark-editor').hidden = true; dismissBubble(); show('收藏已保存'); }
  catch (error) { show(error.message); }
};
$('close-passwords').onclick=()=>act(api.closeTab(active().id));
$('add-password').onclick = () => { $('password-editor').reset(); $('password-origin').value = active()?.url || ''; $('password-editor').hidden = false; };
$('cancel-password').onclick = () => { $('password-editor').reset(); $('password-editor').hidden = true; };
$('password-editor').onsubmit = async event => {
  event.preventDefault();
  try { passwords = await api.savePassword({ origin: $('password-origin').value, username: $('password-username').value, password: $('password-value').value }); $('password-editor').reset(); $('password-editor').hidden = true; renderPasswords(); show('密码已加密保存'); }
  catch (error) { show(error.message); }
};
$('confirm-password').onclick = () => act(api.confirmPassword(passwords.pending?.id));
$('dismiss-password').onclick = () => act(api.dismissPassword());
$('proxy-form').onsubmit = async event => {
  event.preventDefault(); $('save').disabled = true;
  try { const result = await api.applyProxy({ mode: $('mode').value, server: $('server').value,strict:$('strict').checked,bypass:$('bypass').value }); $('server').value = result.config.server; $('diagnostics').textContent = 'example.com 的代理规则：\n' + result.resolved; show('已应用到普通标签页。独立标签保持原代理。'); }
  catch (error) { show('保存失败：' + error.message); } finally { $('save').disabled = false; }
};
$('check').onclick = async () => {
  $('check').disabled = true; $('diagnostics').textContent = '正在检测…';
  try { const result = await api.checkProxy(active()?.internal?'':$('address').value); $('toggle-settings').dataset.health=result.error?'bad':'ok';$('diagnostics').textContent = '代理规则：' + result.resolved + '\n' + (result.error ? '连接失败：' + result.error : 'HTTP 状态：' + result.httpStatus) + '\n耗时：' + result.elapsedMs + ' ms'; }
  catch (error) { $('diagnostics').textContent = error.message; } finally { $('check').disabled = false; }
};
api.onStatus(value => {
  handleNext(value);
  if('dark' in value)document.documentElement.classList.toggle('dark',value.dark);
  if(value.config){routeStatus(value.config);$('mode').value=value.config.mode;$('server').value=value.config.server;syncMode();}
  if(value.action==='find'){
    $('findbar').hidden=false;$('find-text').focus();$('find-text').select();searchPage();
  }
  if(value.findResult)$('matches').textContent=value.findResult.activeMatchOrdinal+' / '+value.findResult.matches;
  if('fullscreen' in value)document.body.classList.toggle('fullscreen',value.fullscreen);
  show(value.message); if (value.browser) renderBrowser(value.browser);
  if (value.downloads) renderDownloads(value.downloads);
  if(value.action==='passwords')act(openPanel('passwords'));if(value.action==='settings')act(openPanel(panel==='settings'?null:'settings'));
  if(value.action==='accountPicker')act(accountPicker());
  if (value.action === 'downloads') act(openPanel('downloads'));
  if (value.action === 'history') act(openPanel('history'));
  if (value.historyChanged && active()?.internal === 'history') act(renderHistory());
  if(value.passwords){
    const previous=passwords.pending?.id;
    passwords=value.passwords;renderPasswords();
    if(!passwords.pending&&popupNode===$('password-pending'))dismissBubble();
    if(passwords.pending&&previous!==passwords.pending.id&&!browser.isPrivate&&active()?.internal!=='passwords'){
      act(bubble($('password-pending'),passwords.pending.update?'更新密码':'保存密码'));
    }
  }
  if (value.action === 'address') { $('address').focus(); $('address').select(); }
  if (value.action === 'bookmark') act(editBookmark());
});

let suggestions = [], suggestionIndex = -1, suggestionEpoch = 0, historyEpoch = 0;
$('address').setAttribute('role', 'combobox');
$('address').setAttribute('aria-autocomplete', 'list');
$('address').setAttribute('aria-controls', 'address-history');
$('address').setAttribute('aria-expanded', 'false');
$('address').setAttribute('autocomplete', 'off');
function hideSuggestions() {
  suggestionEpoch++; suggestionIndex = -1; suggestions = [];
  $('address-history').hidden = true;
  $('address').setAttribute('aria-expanded', 'false');
  $('address').removeAttribute('aria-activedescendant');
  act(api.historyDropdown(0));
}
function selectSuggestion(index) {
  suggestionIndex = index;
  [...$('address-history').children].forEach((row, i) => {
    row.classList.toggle('selected', i === index);
    row.setAttribute('aria-selected', String(i === index));
  });
  if (index >= 0) $('address').setAttribute('aria-activedescendant', 'suggestion-' + index);
  else $('address').removeAttribute('aria-activedescendant');
}
function visitSuggestion(index) {
  const entry = suggestions[index]; if (!entry) return;
  $('address').value = entry.url; hideSuggestions(); $('address').blur(); act(entry.tab?api.activateTab(entry.tab):api.navigate(entry.url));
}
async function showSuggestions(query = $('address').value) {
  const epoch = ++suggestionEpoch;
  const matches = addressResults(query,await api.searchHistory(query));
  if (epoch !== suggestionEpoch || document.activeElement !== $('address')) return;
  suggestions = matches; suggestionIndex = -1; $('address-history').replaceChildren();
  if (!matches.length) { hideSuggestions(); return; }
  matches.forEach((entry, index) => {
    const row = document.createElement('div'); row.className = 'suggestion'; row.id = 'suggestion-' + index;
    row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false');
    const text = document.createElement('div'); text.className = 'suggestion-text';
    const title = document.createElement('strong'); title.textContent = entry.title;
    const url = document.createElement('span'); url.textContent = entry.url;
    text.append(title, url); row.append(text);
    if(!entry.kind)row.append(button('×', '删除这条历史记录', event => { event.stopPropagation(); act(api.deleteHistory(entry.url).then(() => showSuggestions(query))); }, 'history-remove'));
    row.onmousedown = event => event.preventDefault(); row.onclick = () => visitSuggestion(index);
    $('address-history').append(row);
  });
  const bounds = $('address').getBoundingClientRect();
  $('address-history').style.left = bounds.left + 'px';
  $('address-history').style.top = (bounds.bottom + 4) + 'px';
  $('address-history').style.width = bounds.width + 'px';
  await api.historyDropdown(Math.min(520, bounds.bottom + 4 + matches.length * 54 + 12));
  if (epoch !== suggestionEpoch) return;
  $('address-history').hidden = false; $('address').setAttribute('aria-expanded', 'true');
}
$('address').addEventListener('focus', () => act(showSuggestions('')));
$('address').addEventListener('input', () => act(showSuggestions()));
$('address').addEventListener('blur', hideSuggestions);
$('address').addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') { event.preventDefault(); hideSuggestions(); return; }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    if ($('address-history').hidden) act(showSuggestions('').then(() => { if (suggestions.length) selectSuggestion(step > 0 ? 0 : suggestions.length - 1); }));
    else selectSuggestion((suggestionIndex + step + suggestions.length) % suggestions.length);
  } else if (event.key === 'Enter' && suggestionIndex >= 0 && !$('address-history').hidden) {
    event.preventDefault(); visitSuggestion(suggestionIndex);
  } else if (event.key === 'Delete' && event.shiftKey && suggestionIndex >= 0) {
    event.preventDefault(); act(api.deleteHistory(suggestions[suggestionIndex].url).then(() => showSuggestions()));
  }
});
window.addEventListener('resize', () => { if (!$('address-history').hidden) act(showSuggestions()); });
async function renderHistory() {
  const epoch = ++historyEpoch;
  const entries=await call('timeline',historyQuery());
  if (epoch !== historyEpoch) return;
  $('history-list').replaceChildren();
  const domain=$('history-order').value==='domain',host=i=>new URL(i.url).hostname;
  if(domain)entries.sort((a,b)=>host(a).localeCompare(host(b)));
  let last;
  for (const item of entries) {
    const group=domain?host(item):groupDate(item.visitedAt);
    if(last!==group)$('history-list').append(node('h3',group));last=group;
    const card = document.createElement('div'); card.className = 'entry';
    const title = button(item.title, item.url, () => act(api.navigate(item.url)), 'entry-title');
    const details = document.createElement('div'); details.className = 'entry-url';
    details.textContent = item.url + ' · ' + new Date(item.visitedAt).toLocaleString();
    const actions = document.createElement('div'); actions.className = 'row';
    actions.append(mark(item.id,item.title),button('新标签', '在新标签页打开', () => act(api.newTab(item.url))), button('删除', '删除这条历史记录', () => act(call('remove-visits',[item.id]).then(renderHistory))));
    card.append(title, details, actions); $('history-list').append(card);
  }
  if(entries.length===historyLimit)$('history-list').append(cmd('更多记录',()=>{historyLimit+=500;return renderHistory();}));
  if (!entries.length) $('history-list').textContent = '暂无匹配的历史记录。';
}
$('history-search').oninput = () => act(renderHistory());
$('clear-history').onclick = () => { $('history-confirm').hidden = false; };
$('cancel-clear-history').onclick = () => { $('history-confirm').hidden = true; };
$('confirm-clear-history').onclick = () => act(api.clearHistory().then(() => { $('history-confirm').hidden = true; hideSuggestions(); show('历史记录已清除'); return renderHistory(); }));

function searchPage(next=false,forward=true){
  const text=$('find-text').value;
  if(!text)$('matches').textContent='';
  act(api.find({text,next,forward}));
}
$('find-text').oninput=()=>searchPage();
$('next-match').onclick=()=>searchPage(true);
$('prev-match').onclick=()=>searchPage(true,false);
$('end-find').onclick=()=>{$('findbar').hidden=true;act(api.find({text:''}));};
$('find-text').onkeydown=e=>{
  if(e.key==='Enter')searchPage(true,!e.shiftKey);
  if(e.key==='Escape')$('end-find').click();
};
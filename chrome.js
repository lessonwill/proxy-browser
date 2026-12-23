const paths={
 back:'M20 12H4m7-7-7 7 7 7',forward:'M4 12h16m-7-7 7 7-7 7',
 reload:'M20 10a8 8 0 1 0-1 7M20 4v6h-6', stop:'M6 6l12 12M18 6 6 18',
 site:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
 downloads:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 globe:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0m0 0h18M12 3q-8 9 0 18 8-9 0-18',
 folder:'M3 6h7l2 2h9v11H3Z'
};
function glyph(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
let popupNode, placeholder, popupEpoch=0;
function dismissBubble(){
  popupEpoch++;
  if(!popupNode)return;
  placeholder.replaceWith(popupNode);
  if(popupNode.id==='bookmark-editor')popupNode.hidden=true;
  popupNode=null;
  $('bubble').hidden=$('shade').hidden=$('preview').hidden=true;
  $('preview').removeAttribute('src');act(api.overlay(false));
}
async function bubble(node,title){
  dismissBubble();hideSuggestions();
  const epoch=++popupEpoch;
  placeholder=document.createComment('panel');node.replaceWith(placeholder);popupNode=node;
  $('bubble-title').textContent=title;$('bubble-content').replaceChildren(node);
  $('shade').hidden=$('bubble').hidden=false;
  const url=await api.overlay(true);
  if(epoch===popupEpoch && url){$('preview').src=url;$('preview').hidden=false;}
}
window.addEventListener('DOMContentLoaded',()=>{
  for(const key of ['back','forward','reload','site','downloads']){
    const el=$(key==='downloads'?'toggle-downloads':key);el.replaceChildren(glyph(key));el.setAttribute('aria-label',el.title);
  }
  $('toggle-downloads').onclick=()=>act(bubble($('recent-downloads'),'最近的下载记录'));
  $('all-downloads').onclick=()=>{dismissBubble();act(openPanel('downloads'));};
  $('more').onclick=()=>act(api.menu());
  $('site').onclick=()=>act(api.siteInfo());
  $('shade').onclick=dismissBubble;
  document.addEventListener('keydown',e=>{if(e.key==='Escape')dismissBubble();});
  new ResizeObserver(()=>{
    const height=$('chrome').offsetHeight;
    document.documentElement.style.setProperty('--top',height+'px');act(api.chromeHeight(height));
  }).observe($('chrome'));
});
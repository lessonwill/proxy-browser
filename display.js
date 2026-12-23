module.exports=({prefs,expose,updatePrefs,privacy,active,tabs,win,status,resize})=>{
  const rules=new WeakMap();
  const config=url=>privacy.site(url).display||{};
  const clamp=(v,min,max,fallback)=>Number.isFinite(+v)&&v!==''?Math.max(min,Math.min(max,+v)):fallback;
  const pending=new WeakMap();
  function apply(wc){
    const task=(pending.get(wc)||Promise.resolve()).catch(()=>{}).then(()=>doApply(wc));
    pending.set(wc,task);return task;
  }
  async function doApply(wc){
    if(!wc||wc.isDestroyed()||!/^https?:/.test(wc.getURL()))return;
    const url=wc.getURL(),d=config(url),last=rules.get(wc);
    if(last)await wc.removeInsertedCSS(last).catch(()=>{});
    if(wc.isDestroyed()||wc.getURL()!==url)return;
    const css=[];
    if(d.mode==='fixed'||d.mode==='legacy')css.push('html{overflow-x:auto!important}body{min-width:'+d.width+'px!important;max-width:none!important;overflow:visible!important}');
    if(d.bars||d.mode==='legacy')css.push('html{overflow:scroll!important;scrollbar-width:auto!important}html::-webkit-scrollbar{display:block!important;width:14px!important;height:14px!important}');
    if(d.font)css.push('body,body :is(p,li,td,span,input,textarea){font-family:"'+d.font+'",sans-serif!important}');
    if(d.minimum||(d.text&&d.text!==100)){
      const sizes=await wc.executeJavaScript(`(()=>{let a=new Map();for(const el of [...document.querySelectorAll("body,body *")].slice(0,12000)){if(![...el.childNodes].some(c=>c.nodeType===3&&c.textContent.trim()))continue;const f=parseFloat(getComputedStyle(el).fontSize);if(!Number.isFinite(f))continue;const n=Math.max(${d.minimum||0},f*${(d.text||100)/100});if(n!==f){el.setAttribute('data-local-font',String(n));a.set(n,true)}else el.removeAttribute('data-local-font')}return [...a.keys()]})()`);
      for(const n of sizes)if(Number.isFinite(n))css.push('[data-local-font="'+n+'"]{font-size:'+n+'px!important}');
    }
    if(d.dark)css.push('html{background:white!important;filter:invert(1) hue-rotate(180deg)!important}img,video,picture,canvas,svg{filter:invert(1) hue-rotate(180deg)!important}');
    if(css.length)rules.set(wc,await wc.insertCSS(css.join('\n'),{cssOrigin:'author'}));
    if(d.mode==='fit')await fit(wc);
  }
  async function fit(wc){
    if(!wc||wc.isDestroyed()||config(wc.getURL()).mode!=='fit')return;
    const [width,total]=await wc.executeJavaScript('[innerWidth,Math.max(document.documentElement.scrollWidth,document.body?.scrollWidth||0)]');
    if(total>0&&width>0)wc.setZoomFactor(Math.max(.25,Math.min(1,wc.getZoomFactor()*width/total)));
  }
  expose('display',()=>({...config(active()?.getURL()),zoom:Math.round(100*(active()?.getZoomFactor()||1)),defaultZoom:prefs.defaultZoom||100}));
  expose('display-save',async d=>{
    const wc=active();if(!wc||!/^https?:/.test(wc.getURL()))throw Error('请打开网页再设置显示方式');
    const url=wc.getURL();
    prefs.defaultZoom=clamp(d.defaultZoom,25,500,100);
    const clean={mode:d.mode,width:clamp(d.width,320,8192,1440),text:clamp(d.text,50,300,100),minimum:clamp(d.minimum,0,40,0),font:String(d.font||'').replace(/[^a-z0-9 \u4e00-\u9fa5-]/gi,'').slice(0,80),dark:!!d.dark,bars:!!d.bars};
    privacy.setDisplay(url,clean);const factor=clamp(d.zoom,25,500,100)/100;
    privacy.setZoom(url,factor);
    for(const t of tabs)if(t.contents&&!t.contents.isDestroyed()&&t.url&&!t.internal&&new URL(t.url).origin===new URL(url).origin){
      t.contents.setZoomFactor(factor);await apply(t.contents);
    }
    updatePrefs();
  });
  let timer;
  function refit(){clearTimeout(timer);timer=setTimeout(()=>{resize();fit(active()).then(()=>status('',{refit:true})).catch(()=>{});},220);}
  win.on('resize',refit);
  win.on('moved',refit);win.once('closed',()=>clearTimeout(timer));
  return {apply};
};
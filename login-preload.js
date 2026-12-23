const { ipcRenderer } = require('electron');
function fields(root = document) {
  const passwords = [...root.querySelectorAll('input[type="password"]')].filter(input => !input.disabled && input.getClientRects().length && input.autocomplete !== 'new-password');
  if (passwords.length !== 1 || root.querySelector('input[autocomplete="new-password"]')) return null;
  const password = passwords[0], form = password.form || root;
  const candidates = [...form.querySelectorAll('input')].filter(input => ['text', 'email', 'tel'].includes(input.type) && !input.disabled && input.getClientRects().length);
  const username = candidates.find(input => input.autocomplete === 'username') || candidates.find(input => /user|email|login|account/i.test(input.name + ' ' + input.id)) || candidates[0];
  return username ? { username, password } : null;
}
document.addEventListener('submit', event => {
  if (window.top !== window || location.protocol !== 'https:') return;
  const pair = fields(event.target);
  if (pair?.username.value && pair.password.value) ipcRenderer.send('login-candidate', { origin: location.origin, username: pair.username.value, password: pair.password.value });
}, true);
ipcRenderer.on('fill-login', (_event, value) => {
  if (window.top !== window || location.protocol !== 'https:' || location.origin !== value.origin) return;
  const pair = fields();
  if (!pair) { ipcRenderer.send('login-fill-result', false); return; }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const [input, text] of [[pair.username, value.username], [pair.password, value.password]]) {
    setter.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  ipcRenderer.send('login-fill-result', true);
});

let startGesture;
window.addEventListener('mousedown',e=>{if(e.isTrusted&&e.button===2)startGesture=[e.clientX,e.clientY];},true);
window.addEventListener('contextmenu',e=>{
  if(!startGesture||!e.isTrusted||e.button!==2)return;
  const dx=e.clientX-startGesture[0],dy=e.clientY-startGesture[1];startGesture=null;
  if(Math.max(Math.abs(dx),Math.abs(dy))<70)return;
  e.preventDefault();e.stopImmediatePropagation();
  ipcRenderer.send('gesture',Math.abs(dx)>Math.abs(dy)?dx<0?'left':'right':dy<0?'up':'down');
},true);
document.addEventListener('input',e=>{if(e.isTrusted)ipcRenderer.send('edited');},{capture:true,once:true});
document.addEventListener('focusin',e=>{
  if(e.isTrusted&&location.protocol==='https:'&&e.target.type==='password'&&fields()?.password===e.target)ipcRenderer.send('login-focus');
});
ipcRenderer.on('fill-contact',(_,data)=>{
  if(location.protocol!=='https:'||location.origin!==data.origin||window.top!==window)return;
  for(const el of document.querySelectorAll('input[autocomplete],textarea[autocomplete]')){
    const k=el.autocomplete.split(' ').at(-1);
    if(!Object.hasOwn(data.values,k)||el.value||!data.values[k]||el.disabled||el.readOnly||!el.getClientRects().length||!['text','textarea','email','tel'].includes(el.type))continue;
    el.value=data.values[k];el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  }
});
const {ipcRenderer}=require('electron');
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
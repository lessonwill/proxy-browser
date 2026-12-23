function generatePassword(length,sets){
  if(!sets.length)throw Error('请至少选择一种字符');
  length=Math.min(128,Math.max(12,Math.floor(+length||20)));
  const random=n=>{let value;do{value=crypto.getRandomValues(new Uint16Array(1))[0];}while(value>=65536-65536%n);return value%n;};
  const pick=s=>s[random(s.length)],all=sets.join(''),result=sets.map(pick);
  while(result.length<length)result.push(pick(all));
  for(let i=result.length-1;i>0;i--){const j=random(i+1);[result[i],result[j]]=[result[j],result[i]];}
  return result.join('');
}
function generator(){
  const size=input('number',20),sets=['ABCDEFGHJKLMNPQRSTUVWXYZ','abcdefghijkmnopqrstuvwxyz','23456789','!@#$%&*+-=?'],checks=sets.map(()=>input('checkbox',true));
  tools('随机密码',field('长度 12–128',size),...checks.map((c,i)=>field(['大写字母','小写字母','数字','符号'][i],c)),commit('填入账号编辑器',()=>{
    const value=generatePassword(size.value,sets.filter((_,i)=>checks[i].checked));
    if($('password-editor').hidden)$('add-password').click();
    $('password-value').value=value;$('password-editor').scrollIntoView({block:'center'});
  }));
}
async function accountPicker(){
  if(popupNode||browser.isPrivate)return;
  const accounts=await call('suggest-accounts');if(!accounts.length)return;
  tools('选择账号 · '+accounts[0].origin,...accounts.map(a=>Object.assign(commit(a.username,()=>api.fillPassword(a.id)),{translate:false})));
}
async function editContact(){
  const data=await call('contact'),keys=['name','street-address','tel','email','postal-code'],controls=keys.map(k=>input('text',data[k]));
  tools('联系方式',...controls.map((c,i)=>field(['姓名','街道地址','电话','电子邮件','邮政编码'][i],c)),
    commit('加密保存',()=>call('contact',Object.fromEntries(keys.map((k,i)=>[k,controls[i].value])))));
}
function renderVaultTools(){
  $('password-tools').replaceChildren(cmd('生成密码',generator),cmd('联系方式',editContact),cmd('加密备份',()=>call('password-backup')),cmd('恢复备份',()=>call('password-restore')),cmd((passwords.hello?'停用':'启用')+' Windows Hello',()=>call('hello',!passwords.hello)),
    ...(passwords.blocked||[]).map(k=>cmd('恢复询问 '+k,()=>call('never',k))));
}
window.addEventListener('DOMContentLoaded',()=>{
  $('password-search').oninput=renderPasswords;
  $('never-password').onclick=()=>act(call('never',passwords.pending.origin));
});
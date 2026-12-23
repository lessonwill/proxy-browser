const path=require('node:path');
module.exports=({win,browsing,dialog,dataDir,readData,saveData,status,shared})=>{
  const file=path.join(dataDir,'extensions.json');
  const api=browsing.extensions;
  const disabled=shared.disabledExtensions??=new Set();
  const persist=()=>saveData(file,[...api.getAllExtensions().map(e=>e.path),...[...disabled].map(directory=>({directory,disabled:true}))]);
  async function load(directory){
    const ext=await api.loadExtension(directory,{allowFileAccess:false});
    return ext;
  }
  async function choose(){
    const {canceled,filePaths}=await dialog.showOpenDialog(win,{title:'选择解压后的扩展目录',properties:['openDirectory']});
    if(canceled)return;
    const manifest=readData(path.join(filePaths[0],'manifest.json'),{});
    if(!manifest.name||!manifest.version)throw Error('未找到有效的 manifest.json');
    const {response}=await dialog.showMessageBox(win,{title:'添加本地扩展',message:String(manifest.name)+' '+manifest.version,
      detail:filePaths[0]+'\n扩展可能读取和修改网页内容。仅加载你信任的本地扩展。Electron 仅兼容部分 Chrome 扩展 API。',buttons:['取消','加载'],cancelId:0,defaultId:0});
    if(response!==1)return;
    const ext=await load(filePaths[0]);persist();status('已加载 '+ext.name+'，刷新网页后使用');
  }
  function menu(){
    return [{label:'加载已解压的扩展…',click:()=>choose().catch(e=>status(e.message))},
      ...api.getAllExtensions().map(ext=>({label:ext.name+' '+ext.version,submenu:[
        {label:'查看声明权限',click:()=>dialog.showMessageBox(win,{message:ext.name,detail:JSON.stringify({permissions:ext.manifest.permissions,hosts:ext.manifest.host_permissions,content:ext.manifest.content_scripts?.map(x=>x.matches)},null,2)})},
        {label:'停用',click:()=>{disabled.add(ext.path);api.removeExtension(ext.id);persist();}},
        {label:'移除',click:()=>{api.removeExtension(ext.id);persist();status('已移除 '+ext.name);}}
      ]})),...[...disabled].map(dir=>({label:'已停用 · '+path.basename(dir),submenu:[
        {label:'启用',click:()=>load(dir).then(()=>{disabled.delete(dir);persist();}).catch(e=>status(e.message))},
        {label:'移除',click:()=>{disabled.delete(dir);persist();}}
      ]}))];
  }
  async function restore(){
    const errors=[];
    for(const directory of readData(file,[])){
      if(directory.disabled){disabled.add(directory.directory);continue;}
      if(api.getAllExtensions().some(e=>e.path===directory))continue;
      try{await load(directory);}catch(error){errors.push(error.message);}
    }
    return errors.join(' / ');
  }
  return {menu,restore,load};
};
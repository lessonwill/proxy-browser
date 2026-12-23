const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const size=1024*512,offset=65536,url='http://files.invalid/video.bin';
exports.prepare=dir=>{
  const file=path.join(dir,'partial.bin');
  fs.writeFileSync(file,Buffer.alloc(offset,17));
  const resume={path:file,urlChain:[url],offset,length:size,eTag:'"test-file"',startTime:Date.now()/1000,mimeType:'application/octet-stream'};
  fs.writeFileSync(path.join(dir,'downloads.json'),JSON.stringify([{url,id:'test',active:true,path:file,filename:'partial.bin',resume,received:offset,total:size}]));
};
exports.run=async({invoke,call,wait})=>{
  let range;
  const server=http.createServer((req,res)=>{
    range=req.headers.range;const start=range?parseInt(range.split('=')[1]):0;
    console.log('Requested range',range);
    res.writeHead(start?206:200,{'ETag':'"test-file"','Accept-Ranges':'bytes','Content-Length':size-start,'Content-Range':'bytes '+start+'-'+(size-1)+'/'+size,'Content-Type':'application/octet-stream'});res.end(Buffer.alloc(size-start,17));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const dialog=require('electron').dialog,old=dialog.showMessageBoxSync;
  try{
    await invoke('applyProxy',{mode:'fixed_servers',server:'http://127.0.0.1:'+server.address().port});
    const row=(await invoke('state')).downloads.find(x=>x.id==='test');assert.equal(row.state,'interrupted');
    dialog.showMessageBoxSync=()=>1;
    await call('download-action',{op:'retry',id:row.id});
    await wait(async()=> (await invoke('state')).downloads.some(x=>x.state==='completed'));
    assert.equal(range,'bytes=65536-');assert.equal(fs.statSync(row.path).size,size);
    assert.ok(fs.readFileSync(row.path).every(x=>x===17));console.log('Range verified');
  }finally{dialog.showMessageBoxSync=old;server.close();}
};
exports.real=async({phase,browsing,call,invoke,wait,dataDir,delay})=>{
  const dialog=require('electron').dialog,old=dialog.showMessageBoxSync;
  let offset;
  const server=http.createServer((req,res)=>{
    offset=Number(req.headers.range?.match(/\d+/)?.[0]||0);
    const headers={'ETag':'"stable"','Accept-Ranges':'bytes','Content-Length':size-offset,'Content-Disposition':'attachment; filename="sample.bin"','Content-Type':'application/octet-stream'};
    if(offset)headers['Content-Range']='bytes '+offset+'-'+(size-1)+'/'+size;
    res.writeHead(offset?206:200,headers);
    if(phase==='phase142')res.write(Buffer.alloc(size/2,21));
    else res.end(Buffer.alloc(size-offset,21));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    await invoke('applyProxy',{mode:'fixed_servers',server:'http://127.0.0.1:'+server.address().port});
    if(phase==='phase142'){
      await invoke('clearDownloads');
      await call('library-save',{dir:dataDir,ask:false});
      browsing.downloadURL('http://files.invalid/sample.bin');
      await wait(async()=> (await invoke('state')).downloads[0]?.received===size/2);
      await delay(400);
      await call('test-preserve');
      const d=(await invoke('state')).downloads[0];
      console.log('Saved',d.state,d.received,d.path.endsWith('.partial'));
      assert.ok(!d.active&&fs.existsSync(d.path)&&d.path.endsWith('.partial'));
    }else{
      const row=(await invoke('state')).downloads[0];assert.equal(row.state,'interrupted');
      dialog.showMessageBoxSync=()=>1;
      await call('download-action',{id:row.id,op:'retry'});
      await wait(async()=> (await invoke('state')).downloads[0]?.state==='completed');
      const file=(await invoke('state')).downloads[0].path;
      assert.equal(offset,size/2);assert.ok(!file.endsWith('.partial'));
      assert.equal(fs.statSync(file).size,size);assert.ok(fs.readFileSync(file).every(x=>x===21));
      console.log('Resumed at',offset,'verified bytes',size);
    }
  }finally{dialog.showMessageBoxSync=old;server.closeAllConnections();server.close();}
};

const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
module.exports=({dataDir,notify,message,prefs,resetRecent})=>{
  const file=path.join(dataDir,'history.json');
  let db,error='';
  const cutoff=()=>prefs.days>0?Date.now()-prefs.days*86400000:0;
  try{
    db=new DatabaseSync(path.join(dataDir,'history.sqlite'));
    db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY,url TEXT,title TEXT,visitedAt INTEGER,count INTEGER); CREATE INDEX IF NOT EXISTS visit_url ON visits(url); CREATE INDEX IF NOT EXISTS visit_time ON visits(visitedAt)');
    if(!db.prepare('PRAGMA user_version').get().user_version){
      const old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
      if(!Array.isArray(old))throw Error();
      db.exec('BEGIN');
      for(const i of old.reverse())if(/^https?:/.test(i?.url)&&Number.isFinite(i.visitedAt))insert(i.url,i.title||i.url,i.visitedAt,i.visits||1);
      db.exec('PRAGMA user_version=1; COMMIT');
    }
    if(cutoff())prune();
  }catch(e){error='历史记录无法读取，已保留原文件。';message(error);}
  function insert(url,title,time,count){db.prepare('INSERT INTO visits(url,title,visitedAt,count) VALUES (?,?,?,?)').run(url,title,time,count);}
  function search(query='',limit=100){
    if(error)throw Error(error);
    const words=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0,12);
    const conditions=words.map(()=>"instr(lower(url||' '||title),?)>0").join(' AND ')||1;
    return db.prepare('SELECT url,title,MAX(visitedAt) visitedAt,SUM(count) visits FROM visits WHERE '+conditions+' GROUP BY url ORDER BY visitedAt DESC LIMIT ?').all(...words,limit);
  }
  function commit(){
    fs.writeFileSync(file+'.tmp',JSON.stringify(search('',1000)));
    fs.renameSync(file+'.tmp',file);notify();
  }
  function prune(){if(error)throw Error(error);db.prepare('DELETE FROM visits WHERE visitedAt<?').run(cutoff());commit();}
  function timeline({query='',from=0,to=Date.now()+1,limit=500}={}){
    if(error)throw Error(error);
    const words=query.toLowerCase().split(/\s+/).filter(Boolean).slice(0,12);
    const extra=words.map(()=>" AND instr(lower(url||' '||title),?)>0").join('');
    return db.prepare('SELECT * FROM visits WHERE visitedAt>=? AND visitedAt<?'+extra+' ORDER BY visitedAt DESC,id DESC LIMIT ?').all(Math.max(from||0,cutoff()),to||Date.now()+1,...words,limit);
  }
  function removeMany(ids){
    if(error)throw Error(error);
    db.prepare('DELETE FROM visits WHERE id IN (SELECT value FROM json_each(?))').run(JSON.stringify(ids));commit();
  }
  return {search,timeline,removeMany,prune,error:()=>error,
    frequent:()=>error?[]:db.prepare('SELECT url,title,MAX(visitedAt) visitedAt,SUM(count) visits FROM visits GROUP BY url ORDER BY visits DESC LIMIT 10').all(),
    visit(raw,title){
      try{
        const u=new URL(raw);
        if(error||!['http:','https:'].includes(u.protocol)||u.username||u.password)return;
        insert(u.href,String(title||u.href).slice(0,250),Date.now(),1);
        if(cutoff())prune();else commit();
      }catch(e){message('历史记录未保存 '+e.message);}
    },
    remove(url){if(error)throw Error(error);db.prepare('DELETE FROM visits WHERE url=?').run(url);commit();},
    clear(){if(error)throw Error(error);db.exec('DELETE FROM visits');commit();resetRecent?.();}
  };
};

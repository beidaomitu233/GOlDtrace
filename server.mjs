import {startResearch} from './scripts/news.mjs'
import {createEngine} from './scripts/engine.mjs'
import http from 'node:http'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {buildResearch,inventory,validateChain,stages} from './research.mjs'
import {catalog,classify,fields} from './catalog.mjs'
import {siteAccess} from './site-access.mjs'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT||4321)
mkdirSync('local',{recursive:true})
const db=new DatabaseSync(process.env.GOLD_DB||'local/atlas.sqlite')
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS prices(symbol TEXT, date TEXT, close REAL, source TEXT, PRIMARY KEY(symbol,date));
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, date TEXT, body TEXT);
CREATE INDEX IF NOT EXISTS event_date ON events(date);
CREATE TABLE IF NOT EXISTS chains(id TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS forecasts(id INTEGER PRIMARY KEY, body TEXT);
CREATE TABLE IF NOT EXISTS keys(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,hash TEXT UNIQUE,created TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, stamp TEXT, agent TEXT, kind TEXT, body TEXT);
`)
const sql=s=>db.prepare(s),all=(s,...p)=>sql(s).all(...p)
const preview=process.env.GOLD_SITE==='preview'&&!process.env.GOLD_SITE_ORIGIN
const publicPaths=new Set(['/','/app.js','/icons.js','/style.css','/library.js','/impact.js','/compare.js','/predict.js','/api/v1/predictions','/api/v1/version','/api/v1/history','/api/v1/catalog','/api/v1/chains'])
const site=preview?((req,res,send,path)=>req.method==='GET'&&publicPaths.has(path)?true:send({error:'本地预览只读'},403)):process.env.GOLD_SITE==='1'?siteAccess(db,port):null
const library=catalog(db)
function transaction(f){
 db.exec('BEGIN IMMEDIATE')
 try{let result=f();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
}
const seed=JSON.parse(readFileSync('data/history.json'))
const research=JSON.parse(readFileSync('data/research.json'))
const geography=JSON.parse(readFileSync('data/geopolitics.json'))
const comparisons=JSON.parse(readFileSync('data/comparisons.json'))
const arcs=new Map(geography.filter(e=>e.arc).map(e=>[e.arc,e]))
const names=Object.keys(seed.series)
const insertP=sql('INSERT OR IGNORE INTO prices VALUES(?,?,?,?)'),insertE=sql('INSERT OR IGNORE INTO events VALUES(?,?,?)')
transaction(()=>{
 db.exec('CREATE TABLE IF NOT EXISTS comparison_sets(id TEXT PRIMARY KEY, body TEXT NOT NULL)')
 const addSet=sql('INSERT INTO comparison_sets VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE body<>excluded.body')
 for(const group of comparisons)addSet.run(group.id,JSON.stringify(group))
 for(let [s,rows] of Object.entries(seed.series))for(let [d,v] of rows)insertP.run(s,d,v,s==='SH'?'上海黄金交易所':'Yahoo Finance')
 for(let e of [...seed.events,...research.events])insertE.run(e.id,e.date,JSON.stringify(e))
 const refreshSeed=sql("UPDATE events SET date=?, body=? WHERE id=? AND body<>? AND json_extract(body,'$.agent') IS NULL")
 const revised=[]
 for(const e of geography){
  const body=JSON.stringify(e)
  if(!insertE.run(e.id,e.date,body).changes&&refreshSeed.run(e.date,body,e.id,body).changes)revised.push(e)
 }
 for(const e of revised)library.save(e,need)
 for(const {body} of all('SELECT body FROM events WHERE id NOT IN (SELECT event_id FROM event_catalog)'))library.save(JSON.parse(body),need)
 const insert=sql('INSERT OR IGNORE INTO chains VALUES(?,?)')
 const upgrade=sql("UPDATE chains SET body=? WHERE id=? AND json_extract(body,'$.version')=1 AND json_extract(body,'$.agent') IS NULL AND json_extract(body,'$.paths') IS NULL")
 for(const c of research.chains){
  const body=JSON.stringify({...c,version:1})
  if(!insert.run(c.id,body).changes)upgrade.run(body,c.id)
 }
})
const digest=s=>createHash('sha256').update(s).digest('hex')
function need(ok,message,status=400){if(!ok)throw Object.assign(new Error(message),{status})}
const str=(v,max=100)=>typeof v==='string'&&v.trim()&&v.length<=max
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
function write(kind,b,agent){
 need(b&&typeof b==='object','需要 JSON 对象')
 const {date,source,id,symbol,close,title,summary,region,category,url,time,model,direction,reason}=b
 if(kind!=='chains')need(day(date)&&date<=today(),'请检查记录日期')
 const created=new Date().toISOString()
 let record
 if(kind==='chains'){
  const ids=Array.isArray(b.steps)?b.steps.map(s=>s?.eventId).filter(id=>typeof id==='string'):[]
  need(ids.length<=80,'节点过多')
  need(str(id,90),'检查事件链编号')
  const old=sql('SELECT body FROM chains WHERE id=?').get(id)
  const {version,highlights,paths}=old?JSON.parse(old.body):{version:0}
  need((b.version??0)===version,'版本已变更，读取最新链后重试',409)
  const find=sql('SELECT date FROM events WHERE id=?')
  const chain=validateChain({highlights,paths,...b},{get:id=>typeof id==='string'&&find.get(id)},need,today())
  record={...chain,created,agent,version:version+1}
  sql('INSERT OR REPLACE INTO chains VALUES(?,?)').run(id,JSON.stringify(record))
 }else if(kind==='events'){
  need(str(id,90)&&/^[\w.-]+$/.test(id)&&str(title,140)&&str(summary,1600)&&str(source),'请检查事件标识、标题、摘要和来源')
  need(['国际','国内'].includes(region)&&['央行政策','经济数据','地缘局势','资金流向','黄金需求','市场解读'].includes(category),'请检查地区和分类')
  need(str(url,1000)&&URL.canParse(url)&&['http:','https:'].includes(new URL(url).protocol),'需要 http(s) 来源链接')
  need(time===undefined||str(time,40)&&Number.isFinite(Date.parse(time)),'时间格式错误')
  const old=sql('SELECT date,body FROM events WHERE id=?').get(id)
  need(!old||old.date===date,'同一事件编号不能更改日期，请新建事件并修订链',409)
  const weight=Number.isInteger(b.weight)&&b.weight>=1&&b.weight<=100?b.weight:95
  record={id,date,title,summary,region,category,source,url,time,weight,agent,created,...fields(old?JSON.parse(old.body):{},need),...fields(b,need)}
  const prior=old?JSON.parse(old.body):{}
  const arc=b.arc??prior.arc
  if(arc!==undefined){
   const ref=arcs.get(arc)
   need(ref&&geography.find(e=>e.id===ref.originId).date<=date,'请使用已有主线并检查起始日')
   const phase=b.phase??prior.phase??'后续进展'
   need(str(phase,48),'阶段名称过长')
   const stage=geography.find(e=>e.arc===arc&&e.phase===phase)
   const phaseNote=stage?.phaseNote??b.phaseNote??(prior.phase===phase?prior.phaseNote:undefined)??'按时间追踪后续公开进展。'
   need(str(phaseNote,320),'阶段说明过长')
   Object.assign(record,{arc,phase,phaseNote,originId:ref.originId,arcIntro:ref.arcIntro})
  }
  const notes=b.linkNotes??prior.linkNotes
  if(notes){
   need(typeof notes==='object'&&!Array.isArray(notes),'检查关联说明')
   record.linkNotes=Object.fromEntries(Object.entries(notes).filter(([p])=>record.related?.includes(p)).map(([p,s])=>{need(str(s,300),'检查关联说明');return [p,s]}))
  }
  sql('INSERT OR REPLACE INTO events VALUES(?,?,?)').run(id,date,JSON.stringify(record))
  library.save(record,need)
 }else if(kind==='prices'){
  need(names.includes(symbol)&&Number.isFinite(close)&&close>0&&close<1e9&&str(source),'请检查品种、收盘价和来源')
  record={date,symbol,close,source}
  sql('INSERT OR REPLACE INTO prices VALUES(?,?,?,?)').run(symbol,date,close,source)
 }else{
  need(str(model)&&['涨','跌','平'].includes(direction)&&str(reason,1600),'请检查模型版本、方向和依据')
  need(sql("SELECT MAX(date) d FROM prices WHERE symbol='GC'").get().d===date,'请使用最新国际金价交易日作为基准')
  record={date,model,direction,reason,agent,created}
  sql('INSERT INTO forecasts(body) VALUES(?)').run(JSON.stringify(record))
 }
 sql('INSERT INTO audit(stamp,agent,kind,body) VALUES(?,?,?,?)').run(created,agent,kind,JSON.stringify(record))
 return record
}
function snapshot(){
 const series=Object.fromEntries(names.map(s=>[s,all('SELECT date,close,source FROM prices WHERE symbol=? ORDER BY date',s).map(r=>[r.date,r.close,r.source])]))
 const events=all('SELECT body FROM events ORDER BY date DESC').map(x=>{let e=JSON.parse(x.body);if(site)delete e.agent;return {...e,...classify(e)}})
 const chains=all('SELECT body FROM chains ORDER BY rowid DESC').map(x=>{let c=JSON.parse(x.body);if(site)delete c.agent;return c})
 return {series,events,...buildResearch(series,chains,events)}
}
const engine=createEngine(db,need)
transaction(()=>engine.refresh())
if(!site&&process.env.GOLD_DB!==':memory:'&&process.env.GOLD_NEWS!=='off')startResearch(db,transaction)
const revision=()=>sql("SELECT coalesce(max(id),0)||'/'||(SELECT coalesce(max(body->>'news.at'),'') FROM decisions) n FROM audit").get().n
const files={'/predict.js':['predict.js','text/javascript'],'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css'],'/api.md':['api.md','text/plain'],'/daily.md':['daily.md','text/plain'],'/validation.html':['validation.html','text/html'],'/icons.js':['icons.js','text/javascript']}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 const send=(data,status=200,type='application/json')=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});res.end(Buffer.isBuffer(data)?data:JSON.stringify(data))}
 try{
  const host=req.headers.host
  if(!site||preview)need(['localhost:'+port,'127.0.0.1:'+port].includes(host)&&(!req.headers.origin||req.headers.origin==='http://'+host),'仅允许本机同源访问',403)
  let {pathname:path,searchParams:p}=new URL(req.url,'http://'+host)
  if(site&&await site(req,res,send,path)!==true)return
  if(req.method==='GET'){
   if(path==='/library.js')return send(readFileSync('public/library.js'),200,'text/javascript')
   if(path==='/impact.js')return send(readFileSync('public/impact.js'),200,'text/javascript')
   if(path==='/compare.js')return send(readFileSync('public/compare.js'),200,'text/javascript')
   if(path==='/api/v1/catalog'){
    const result=library.query(p)
    if(site)for(const e of result.events)delete e.agent
    return send(result)
   }
   if(Object.hasOwn(files,path)){let [file,type]=files[path];return send(readFileSync('public/'+file),200,type)}
   if(path==='/api/v1/version')return send({revision:revision()})
   if(path==='/api/v1/predictions')return send({...engine.view(!!site),dotReady:site?undefined:existsSync('local/dot/dot-daily.xml')&&!!sql("SELECT 1 FROM keys WHERE name='Dot-Daily'").get()})
   if(path==='/api/v1/weekly_model'){
    if(existsSync('reports/weekly_live.json'))return send(JSON.parse(readFileSync('reports/weekly_live.json','utf8')))
    return send({status:'unavailable',error:'请先运行 scripts/weekly_live.py 生成模型二数据'})
   }
   if(path==='/api/v1/work')return send({...inventory(snapshot()),stages,reviews:engine.queue()})
   if(path==='/api/v1/chains'){
    const id=p.get('id'),date=p.get('date')
    const {chains,events}=snapshot()
    const selected=chains.filter(c=>(!id||c.id===id)&&(!date||c.from<=date&&c.to>=date))
    const ids=new Set(selected.flatMap(c=>[...c.steps.map(s=>s.eventId),...(c.paths||[]).flatMap(p=>p.eventIds)]))
    return send({chains:selected,events:events.filter(e=>ids.has(e.id))})
   }
   if(path==='/api/v1/history'){
    let from=p.get('from')||'0000',to=p.get('to')||'9999'
    const data=snapshot(),inside=d=>d>=from&&d<=to
    return send({series:Object.fromEntries(names.map(s=>[s,data.series[s].filter(r=>inside(r[0]))])),
    events:data.events.filter(e=>inside(e.date)),points:data.points.filter(e=>inside(e.date)),chains:data.chains.filter(c=>c.from<=to&&c.to>=from),
    comparisons,revision:revision(),analogs:!p.has('from')&&!p.has('to')?engine.loadMatches():undefined,site:!!site,preview,forecasts:site?[]:all('SELECT body FROM forecasts ORDER BY id DESC').map(x=>JSON.parse(x.body)),changes:site?0:sql('SELECT count(*) n FROM audit').get().n})
   }
   if(path==='/api/keys')return send(all('SELECT id,name,created FROM keys'))
  }
  if(req.method==='POST'){
   need(req.headers['content-type']?.startsWith('application/json'),'需要 application/json',415)
   let raw='';req.setEncoding('utf8')
   for await(let chunk of req){raw+=chunk;need(raw.length<=500000,'请求过大',413)}
   let body
   try{body=JSON.parse(raw)}catch{need(false,'JSON 格式错误')}
   if(path==='/api/feedback'){
    need(!site&&req.headers.origin==='http://'+host&&req.headers['x-atlas']==='local','仅本机看板可标记',403)
    return send(transaction(()=>engine.feedback(body||{})))
   }
   if(path==='/api/keys'||path==='/api/revoke'){
    need(req.headers.origin==='http://'+host&&req.headers['x-atlas']==='local','请在本机页面管理密钥',403)
    if(path==='/api/revoke'){need(Number.isInteger(body?.id),'编号错误');sql('DELETE FROM keys WHERE id=?').run(body.id);return send({ok:true})}
    need(str(body?.name,40),'请输入应用名')
    let key='gt_'+randomBytes(32).toString('hex')
    sql('INSERT INTO keys(name,hash,created) VALUES(?,?,?)').run(body.name,digest(key),new Date().toISOString())
    return send({key})
   }
   if(/^\/api\/v1\/(prices|events|forecasts|chains|daily)$/.test(path)){
    let key=req.headers.authorization?.match(/^Bearer (gt_[a-f0-9]{64})$/)?.[1]
    let agent=key&&sql('SELECT name,id FROM keys WHERE hash=?').get(digest(key))
    need(agent,'密钥无效或已撤销',401)
    if(path==='/api/v1/daily'){
     const kinds=['prices','events','chains','reviews']
     need(body&&typeof body==='object'&&Object.keys(body).every(k=>kinds.includes(k))&&kinds.every(k=>!(k in body)||Array.isArray(body[k])),'批次字段仅支持 prices、events、chains 和 reviews 数组')
     const count=kinds.reduce((n,k)=>n+(body[k]?.length||0),0)
     need(count>0&&count<=500,'每批 1 到 500 条')
     return send(transaction(()=>{
      const owner=agent.name+' #'+agent.id
      const changes=Object.fromEntries(kinds.slice(0,3).map(k=>[k,(body[k]||[]).map(b=>write(k,b,owner))]))
      engine.refresh(changes.events)
      changes.reviews=(body.reviews||[]).map(b=>engine.review(b,owner))
      return changes
     }))
    }
    let items=Array.isArray(body)?body:[body]
    need(items.length&&items.length<=500,'每批 1 到 500 条')
    return send(transaction(()=>{
     const kind=path.split('/').pop()
     const result=items.map(b=>write(kind,b,agent.name+' #'+agent.id))
     engine.refresh(kind==='events'?result:[])
     return result
    }))
   }
  }
  send({error:'路径不存在'},404)
 }catch(e){if(!e.status)console.error(e);send({error:e.status?e.message:'服务异常'},e.status||500)}
})
server.listen(port,'127.0.0.1',()=>console.log('GoldTrace  http://127.0.0.1:'+port))

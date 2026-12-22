import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {cpSync,mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'gold-web-'))
for(const file of ['public','data','scripts','server.mjs','site.mjs','catalog.mjs','site-access.mjs','research.mjs'])cpSync(file,join(dir,file),{recursive:true})
for(const file of ['app.js','library.js','impact.js','compare.js','predict.js','login.js'])execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync('public/'+file)})
function rotate(){return execFileSync(process.execPath,['scripts/site-code.mjs','--rotate'],{cwd:dir,encoding:'utf8'}).trim()}
const code=rotate()
assert.match(code,/^\d{6}$/)
const port=48357,origin='http://127.0.0.1:'+port
const proc=spawn(process.execPath,['site.mjs'],{cwd:dir,env:{...process.env,SITE_PORT:String(port),GOLD_SITE_ORIGIN:'',GOLD_DB:':memory:'}})
try{
 await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('启动失败')})])
 let cookie=''
 const get=path=>fetch(origin+path,{headers:{cookie}})
 const post=(path,code,source=origin)=>fetch(origin+path,{method:'POST',headers:{origin:source,cookie,'Content-Type':'application/json'},body:JSON.stringify({code})})
 for(const path of ['/api/v1/history','/api/v1/catalog','/api/v1/chains','/api/keys','/app.js','/compare.js','/predict.js','/api/v1/predictions'])assert.equal((await get(path)).status,401)
 assert.equal((await post('/login',code,'https://example.org')).status,403)
 const login=await post('/login',code)
 assert.equal(login.status,200)
 const header=login.headers.get('set-cookie')
 assert.match(header,/HttpOnly; SameSite=Lax/)
 cookie=header.split(';')[0]
 assert.equal((await get('/api/keys')).status,403)
 for(const path of ['/api/v1/daily','/api/feedback','/api/keys','/api/v1/events','/api/revoke'])assert.equal((await post(path)).status,403)
 const data=await (await get('/api/v1/history')).json()
 assert.equal(data.site,true)
 assert.equal((await get('/api/v1/predictions')).status,200)
 const cases=data.events.filter(e=>e.recordType==='重点事件')
 assert(cases.length>=110)
 const stories=cases.filter(e=>e.arc)
 assert(stories.length>=380)
 assert(new Set(stories.map(e=>e.arc)).size>=10)
 const byId=new Map(stories.map(e=>[e.id,e]))
 for(const e of stories){
  assert(e.phase&&e.phaseNote&&e.arcIntro&&e.thread)
  assert(byId.get(e.originId)?.date<=e.date)
  assert(new URL(e.url).protocol==='https:')
  for(const id of e.related)assert(e.linkNotes[id]&&byId.get(id)?.date<=e.date)
 }
 const branch=await (await get('/api/v1/catalog?arc=俄乌战线&thread=库尔斯克跨境战事')).json()
 assert(branch.events.some(e=>e.id==='kurs250111'&&e.related.includes('ruaid241028')))
 for(const e of data.events){
  assert(e.topic&&e.action&&e.recordType&&Array.isArray(e.actors))
  for(const id of e.related)assert(data.events.some(p=>p.id===id&&p.date<=e.date))
 }
 const matches=await (await get('/api/v1/catalog?topic=俄乌局势&actor=欧盟&recordType=重点事件')).json()
 assert(matches.total>=25)
 assert(matches.events.every(e=>e.actors.includes('欧盟')&&e.topic==='俄乌局势'))
 console.log(data.events.length,'条资料',cases.length,'个重点事件',new Set(cases.map(e=>e.thread)).size,'条专题时间线')
 await post('/logout')
 assert.equal((await get('/api/v1/history')).status,401)
 cookie=(await post('/login',code)).headers.get('set-cookie').split(';')[0]
 rotate()
 assert.equal((await get('/api/v1/history')).status,401)
 for(let n=0;n<5;n++)assert.equal((await post('/login','not-a-code')).status,401)
 assert.equal((await post('/login','not-a-code')).status,429)
 console.log('通过 · 登录、授权、分类、引用、访客只读、退出、换码、限流')
}finally{proc.kill()}

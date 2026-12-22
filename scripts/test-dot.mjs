import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
const root=mkdtempSync(join(tmpdir(),'gold-dot-test-'))
mkdirSync(join(root,'scripts'))
const port=48351,origin='http://127.0.0.1:'+port
copyFileSync('research.mjs',join(root,'research.mjs'))
copyFileSync('catalog.mjs',join(root,'catalog.mjs'))
copyFileSync('scripts/daily.mjs',join(root,'scripts/daily.mjs'))
writeFileSync(join(root,'scripts/dot.ps1'),readFileSync('scripts/dot.ps1','utf8').replaceAll('4321',String(port)))
const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),GOLD_DB:':memory:'}})
const file='20261222-catchup-01.json'
function run(mode,success=true){
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File','scripts/dot.ps1',mode,...(['Apply','Check'].includes(mode)?[file]:[])],{cwd:root,encoding:'utf8',timeout:20000})
 const output=result.stdout+result.stderr
 assert(!output.includes('gt_'),'unexpected secret in output')
 assert.equal(result.status===0,success,output)
 console.log(mode,success?'OK':'blocked')
}
const save=obj=>writeFileSync(join(root,'local/dot',file),JSON.stringify(obj))
try{
 await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('无法启动测试服务')})])
 run('Status')
 run('Setup')
 run('Setup')
 assert.equal((await fetch(origin+'/api/keys').then(r=>r.json())).length,1)
 const c=(await fetch(origin+'/api/v1/chains?id=atlas-260129').then(r=>r.json())).chains[0]
 const e={id:'dot-sandbox',date:'2026-02-10',region:'国内',category:'市场解读',title:'沙盒验证',summary:'沙盒验证',source:'示例',url:'https://example.com',weight:30,actors:['中国'],topic:'交易风控',action:'风险应对',thread:'测试时间线',related:[c.steps.at(-1).eventId],recordType:'重点事件'}
 const price={symbol:'GC',date:'2026-12-22',close:1234,source:'示例'}
 const next={...c,to:e.date,steps:[...c.steps,{eventId:e.id,stage:'后续进展',track:'国内',note:'补充节点'}]}
 save({events:[e],chains:[{...next,highlights:[]}]})
 run('Check',false)
 const follow={...e,id:'dot-follow',title:'测试追加分支',region:'国际',category:'地缘局势',topic:'俄乌局势',actors:['乌克兰','俄罗斯'],thread:'库尔斯克跨境战事',arc:'俄乌战线',phase:'回读测试',phaseNote:'在内存数据库验证分阶段续写。',related:['kurs250318'],linkNotes:{kurs250318:'关联说明测试'}}
 save({events:[{...follow,arc:'无此主线'}]})
 run('Check',false)
 save({prices:[price],events:[e,follow],chains:[next]})
 run('Check')
 run('Apply')
 run('Apply',false)
 const list=await fetch(origin+'/api/v1/catalog?arc=俄乌战线&phase=回读测试').then(r=>r.json())
 assert.equal(list.total,1)
 assert.equal(list.events[0].originId,'geo-uk-220224')
 assert.deepEqual(list.events[0].linkNotes,follow.linkNotes)
 const updated=(await fetch(origin+'/api/v1/chains?id='+c.id).then(r=>r.json())).chains[0]
 assert.equal(updated.version,2)
 assert.equal(updated.steps.at(-1).eventId,e.id)
 assert.deepEqual(updated.highlights,c.highlights)
 const records=await fetch(origin+'/api/v1/predictions').then(r=>r.json())
 const decision=records.records.find(r=>!r.external&&r.actual)
 if(decision){
  await fetch(origin+'/api/feedback',{method:'POST',headers:{Origin:origin,'X-Atlas':'local','Content-Type':'application/json'},body:JSON.stringify({id:decision.id,value:'不准'})})
  const job=(await fetch(origin+'/api/v1/work').then(r=>r.json())).reviews[0]
  const critique={id:job.id,target:job.to,eventIds:[job.eventIds[0]],summary:'测试批次复核'}
  save({reviews:[critique]})
  run('Check')
  run('Apply')
  run('Apply',false)
  assert.equal((await fetch(origin+'/api/v1/work').then(r=>r.json())).reviews.length,0)
 }
 console.log('内存库测试通过')
}finally{proc.kill()}


// Only public keywords and the relevant calendar dates leave the local service.
const day=86400000
const shift=(date,n)=>new Date(Date.parse(date)+n*day).toISOString().slice(0,10)
function decode(value){
 return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&(?:amp|quot|apos|lt|gt|#39|#x27);/g,k=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&#x27;':"'"}[k]))
}
export function parseNews(xml,from,to){
 const items=[],seen=new Set()
 for(const unit of xml.split('<item>').slice(1,151)){
  const read=key=>decode(unit.match(new RegExp('<'+key+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+key+'>'))?.[1]||'').trim()
  const title=read('title'),source=read('source'),url=read('link')
  const stamp=Date.parse(read('pubDate'))
  if(!Number.isFinite(stamp)||!url.startsWith('https://news.google.com/rss/articles/')||!source||!title||/[?？]/.test(title)||!/\bgold\b/i.test(title)||seen.has(source))continue
  const date=new Date(stamp).toISOString().slice(0,10)
  if(date<from||date>to)continue
  const tags=[['美元',/dollar|USD/i],['美债与利率',/yield|Fed\b|interest rate/i],['能源',/oil|energy/i],['地缘风险',/war\b|conflict|Iran|Ukraine|attack|ceasefire/i],['通胀',/inflation|CPI/i],['就业',/jobs|payroll/i]].filter(([,re])=>re.test(title)).map(([k])=>k)
  items.push({title:title.slice(0,240),date,source:source.slice(0,90),url,tags})
  seen.add(source)
  if(items.length===6)break
 }
 return items
}
export async function lookupNews(from,to){
 const url=new URL('https://news.google.com/rss/search')
 url.search=new URLSearchParams({q:'gold prices dollar after:'+shift(from,-1)+' before:'+shift(to,1),hl:'en-US',gl:'US',ceid:'US:en'})
 const res=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'})
 if(!res.ok)throw Error('news '+res.status)
 const items=parseNews(await res.text(),from,to)
 return {items,tags:[...new Set(items.flatMap(v=>v.tags))]}
}
export function startResearch(db,transaction){
 const pending=db.prepare("SELECT id,body FROM decisions WHERE body->>'analysis' IS NOT NULL AND body->>'actual' IS NOT NULL AND body->>'review' IS NULL AND body->>'news.status' IS NOT 'ready' AND coalesce(body->>'news.attempt',0)<3 AND coalesce(body->>'news.retry',0)<? ORDER BY rowid DESC LIMIT 1")
 let running=false
 async function run(){
  if(running)return
  running=true
  try{
   const hit=pending.get(Date.now())
   if(!hit)return
   const item=JSON.parse(hit.body),attempt=(item.news?.attempt||0)+1
   let news
   try{
    const result=await lookupNews(item.date,item.actual.date)
    news={...result,status:result.items.length?'ready':'empty'}
   }catch{news={status:'offline',items:[]}}
   transaction(()=>{
    const latest=JSON.parse(db.prepare('SELECT body FROM decisions WHERE id=?').get(hit.id).body)
    if(latest.review||!latest.analysis||latest.actual?.date!==item.actual.date)return
    latest.news={...news,attempt,retry:Date.now()+3600000,at:new Date().toISOString()}
    db.prepare('UPDATE decisions SET body=? WHERE id=?').run(JSON.stringify(latest),hit.id)
   })
  }catch(e){console.error('新闻补查暂缓',e.message)}
  finally{running=false}
 }
 setInterval(run,20000).unref()
 run()
}

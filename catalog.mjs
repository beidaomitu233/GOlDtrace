// The source record and its editorial classification are stored separately.
export function classify(e) {
 const t=e.title, is=rx=>rx.test(t)
 const people=[]
 const who={'中国':/中国|人民银行|央行购金|上金所|人民币|上海金|北京|降准|中美/,'美国':/美国|美联储|联储|鲍威尔|特朗普|美债|美伊|美以|美方|白宫|沃什|美军|中美|非农|美英|芝商所/,'俄罗斯':/俄罗斯|俄乌|美俄|俄军|俄方/,'乌克兰':/乌克兰|俄乌/,'欧盟':/欧盟|欧委会/,'伊朗':/伊朗|伊以|以伊|美伊|伊核/,'以色列':/以色列|以黎|黎以|以伊|伊以|美以/,'黎巴嫩':/黎巴嫩|黎以|以黎/,'巴勒斯坦':/巴勒斯坦|加沙|哈马斯/,'也门':/也门|胡塞/,'英国':/英国|美英|英国央行/,'日本':/日本|日银/}
 for(const [actor,rx] of Object.entries(who))if(is(rx))people.push(actor)
 if(e.region==='国内'&&e.category!=='市场解读'&&!people.includes('中国'))people.push('中国')
 let topic=e.category
 if(is(/俄乌|乌克兰|俄罗斯/))topic='俄乌局势'
 else if(is(/胡塞|红海|也门/))topic='红海与也门'
 else if(is(/伊朗|霍尔木兹|美伊|以伊|伊以|海峡|美以|海湾/))topic='伊朗与海湾'
 else if(is(/加沙|巴勒斯坦|以黎|黎以|黎巴嫩|中东/))topic='中东与巴以'
 else if(is(/关税|贸易|经贸|进口税/))topic='贸易政策'
 else if(is(/非农|就业|失业|初请|职位空缺/))topic='就业市场'
 else if(is(/通胀|物价|CPI|PCE|PPI/))topic='通胀数据'
 else if(is(/黄金储备|增持|央行购金/))topic='央行购金'
 else if(is(/保证金|交易所|芝商所|上金所|休市/))topic='交易风控'
 else if(is(/ETF|持仓/))topic='持仓与资金'
 else if(is(/选举|停摆|司法调查|信用评级/))topic='政治与财政'
 else if(is(/美联储|降息|加息|利率|降准|LPR/))topic='货币政策'
 else if(e.id.startsWith('boc-'))topic='银行金评'
 const recordType=e.id.startsWith('boc-')?'金评索引':e.id.startsWith('tv-')||e.category==='经济数据'?'经济日历':e.id.startsWith('sge-')?'交易所公告':'市场资料'
 return {topic:e.topic||topic,actors:e.actors||people,action:e.action||e.stage||(recordType==='经济日历'?'数据披露':e.category),recordType:e.recordType||recordType,...(e.thread?{thread:e.thread}:{}),related:e.related||[]}
}
export function fields(b,need){
 const txt=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n
 for(const k of ['topic','action','thread','recordType'])if(b[k]!==undefined)need(txt(b[k],k==='thread'?80:30),'检查分类字段 '+k)
 for(const k of ['actors','related'])if(b[k]!==undefined)need(Array.isArray(b[k])&&b[k].length<=30&&new Set(b[k]).size===b[k].length&&b[k].every(v=>txt(v,k==='related'?90:30)),'检查列表 '+k)
 return Object.fromEntries(['topic','action','thread','recordType','actors','related'].filter(k=>b[k]!==undefined).map(k=>[k,b[k]]))
}
export function catalog(db){
 db.exec('CREATE TABLE IF NOT EXISTS event_catalog(event_id TEXT PRIMARY KEY,topic TEXT,action TEXT,kind TEXT,thread TEXT,actors TEXT); CREATE INDEX IF NOT EXISTS event_topic ON event_catalog(topic,action); CREATE TABLE IF NOT EXISTS event_links(event_id TEXT,prior_id TEXT,PRIMARY KEY(event_id,prior_id)); CREATE INDEX IF NOT EXISTS event_previous ON event_links(prior_id);')
 const put=db.prepare('INSERT OR REPLACE INTO event_catalog VALUES (?,?,?,?,?,?)'),clear=db.prepare('DELETE FROM event_links WHERE event_id=?'),link=db.prepare('INSERT INTO event_links VALUES(?,?)'),find=db.prepare('SELECT date FROM events WHERE id=?')
 function save(e,need){
  const c=classify(e)
  put.run(e.id,c.topic,c.action,c.recordType,c.thread||null,JSON.stringify(c.actors))
  clear.run(e.id)
  for(const id of c.related){
   need(id!==e.id&&find.get(id)?.date<=e.date,'关联事件须已入库且日期不晚于新事件')
   link.run(e.id,id)
  }
 }
 function query(p){
  let tests=[],args=[]
  for(const [k,col,op] of [['topic','topic','='],['actor','actor.value','='],['action','action','='],['thread','thread','='],['recordType','kind','='],['from','date','>='],['to','date','<=']]){
   if(!p.get(k))continue
   tests.push(k==='actor'?'EXISTS(SELECT 1 FROM json_each(c.actors) actor WHERE actor.value=?)':col+op+'?')
   args.push(p.get(k))
  }
  if(p.get('q')){tests.push("instr(lower(e.body||c.topic||c.actors||c.action),lower(?))>0");args.push(p.get('q'))}
  for(const key of ['arc','phase'])if(p.get(key)){tests.push("json_extract(e.body,'$."+key+"')=?");args.push(p.get(key))}
  let from=' FROM events e JOIN event_catalog c ON e.id=c.event_id'+(tests.length?' WHERE '+tests.join(' AND '):'')
  const limit=Math.min(200,Math.max(1,parseInt(p.get('limit'))||50)),offset=Math.max(0,parseInt(p.get('offset'))||0)
  let total=db.prepare('SELECT count(*) n'+from).get(...args).n
  const events=db.prepare('SELECT e.body'+from+' ORDER BY date DESC,e.id LIMIT ? OFFSET ?').all(...args,limit,offset).map(({body})=>{const e=JSON.parse(body);return {...e,...classify(e)}})
  return {total,limit,offset,events}
 }
 return {save,query}
}

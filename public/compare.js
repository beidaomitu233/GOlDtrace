// Align by the selected market's sessions. Only observations in the series are plotted.
const day=86400000
const distance=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/day
const byDate=(a,b)=>a.date.localeCompare(b.date)
const colors=['#3679d9','#db7729','#0a9e8f','#9162cc']
const timeLabel=n=>n===0?'T':n<0?'T−'+(-n):'T+'+n
const clean=v=>v.toLowerCase().replace(/\s+/g,'').replaceAll('俄国','俄罗斯')
export function align(rows,date,delay=false){
 const first=rows.findIndex(row=>row[0]>=date)
 const i=first+(delay?1:0)
 if(first<1||!rows[i])return null
 const [baseDay,base]=rows[i-1]
 const at=n=>{
  const row=rows[i+n]
  if(!row)return null
  return {date:row[0],price:row[1],ret:(row[1]/base-1)*100}
 }
 return {i,baseDay,base,at,relative:d=>{
  const j=rows.findIndex(row=>row[0]>=d)
  return j<0||d<rows[0][0]?null:j-i
 }}
}
export function book(db){
 const events=new Map(db.events.map(e=>[e.id,e]))
 const groups=db.comparisons
 const curated=new Map(groups.flatMap(g=>g.cases.map(c=>[c.eventId,{...c,group:g.id}])))
 const chains=new Map(db.chains.map(c=>[c.id,c]))
 const citations=new Map()
 for(const c of db.chains)for(const e of c.steps){
  if(!citations.has(e.eventId))citations.set(e.eventId,[])
  citations.get(e.eventId).push(c)
 }
 const usable=(id,s)=>events.has(id)&&!!align(db.series[s],events.get(id).date)
 function entry(id){
  const a=events.get(id)
  if(!a)return
  const stored=curated.get(id)
  const c=stored?chains.get(stored.chainId):citations.get(id)?.find(c=>c.from<=a.date&&a.date<=c.to)||
   citations.get(id)?.[0]||db.chains.find(c=>c.from<=a.date&&a.date<=c.to)
  const path=c?.paths?.find(p=>p.eventIds.includes(id))
  const near=db.events.filter(e=>e!==a&&e.thread&&e.thread===a.thread&&distance(e.date,a.date)<=45)
  const links=db.events.filter(e=>a.related?.includes(e.id)||e.related?.includes(id))
  const local=(stored?.eventIds||path?.eventIds||[]).map(n=>events.get(n)).filter(Boolean)
  const candidates=[...new Set([...links,...near,...(c?.steps||[]).map(t=>events.get(t.eventId)).filter(Boolean)])]
    .filter(e=>e!==a&&!local.includes(e)&&distance(e.date,a.date)<=30).sort((x,y)=>distance(x.date,a.date)-distance(y.date,a.date))
  const prior=candidates.filter(e=>e.date<a.date)
  const later=candidates.filter(e=>e.date>a.date)
  const extra=stored?[]:[...prior.slice(0,2),...later.slice(0,2),...candidates.filter(e=>e.date===a.date).slice(0,1)]
  const steps=[...new Set([a,...local,...extra])].sort(byDate)
  return {a,c,steps,label:stored?.label||a.title,factor:stored?.factor||path?.name||(c?'同期复盘 · '+c.title:a.thread||a.topic),
    note:stored?.note||path?.note||c?.summary||a.summary,curated:!!stored}
 }
 function similar(id,s){
  const a=events.get(id)
  if(!a||!usable(id,s))return []
  const stored=curated.get(id)
  if(stored)return groups.find(g=>g.id===stored.group).cases.map(c=>c.eventId).filter(n=>usable(n,s))
  const indicator=e=>e.title.replace(/\s*[-+]?\d[\d,.]*(?:%| 千人| 万亿美元)?$/,'').trim()
  const series=a.id.startsWith('tv-')?indicator(a):''
  const score=e=>{
   if(e===a||e.topic!==a.topic||distance(e.date,a.date)<14)return 0
   if(series&&series!==a.title&&indicator(e)!==series)return 0
   return (e.thread&&e.thread===a.thread?10:0)+(e.arc&&e.arc===a.arc?4:0)+(e.action===a.action?8:0)+
    (e.recordType===a.recordType?2:0)+Math.min(3,(e.actors||[]).filter(v=>a.actors?.includes(v)).length)
  }
  const matches=db.events.map(e=>({e,n:score(e)})).filter(m=>m.n>=6)
    .sort((u,v)=>v.n-u.n||Number(curated.has(v.e.id))-Number(curated.has(u.e.id))||byDate(v.e,u.e))
  const picked=[a]
  for(const {e} of matches){
   if(picked.every(p=>distance(p.date,e.date)>=14)&&usable(e.id,s))picked.push(e)
   if(picked.length===4)break
  }
  return picked.map(e=>e.id)
 }
 return {events,groups,curated,entry,similar,usable}
}
export function mountCompare({db,esc,icon,fmt,pct,cls,notice,review}){
 const root=document.getElementById('compare'),find=selector=>root.querySelector(selector)
 const {groups,events,entry,similar,usable,curated}=book(db)
 const query=new URLSearchParams(location.search)
 const prices=Object.fromEntries(Object.entries(db.series).map(([k,rows])=>[k,new Map(rows.map(a=>[a[0],a[1]]))]))
 let market=query.get('symbol')==='SH'?'SH':'GC',group=groups.find(g=>g.id===query.get('group'))||groups[0]
 let ids=group.cases.map(c=>c.eventId),span=10,lock=5,hover=null,models=[],level=-1,delays=new Set()
 let editing=-1,buffer=[],notes='',width=0,height=0
 const sharedIds=[...new Set((query.get('cases')||'').split(',').filter(id=>usable(id,market)))].slice(0,4)
 if(sharedIds.length){ids=sharedIds;group=null}
 const options=[...events.values()].map(e=>({e,text:clean([e.title,e.date,e.thread,e.tag,e.topic,e.arc,e.action,...(e.actors||[])].join(' '))}))
 const delta=n=>Number.isFinite(n)?`<b class="${cls(n)}">${pct(n)}</b>`:'<span>—</span>'
 const dateName=(row,n)=>row.t.at(n)?.date||'—'
 const dot=(row)=>`<i class="cmpDot" style="--case:${row.color}"></i>`
 const clipped=(v,n=13)=>v.length>n?v.slice(0,n)+'…':v
 const option=(n)=>[5,10,20].includes(n)?n:10
 const selected=()=>hover??lock
 const factor=(item,n,s)=>{
  const d=prices[s].get(dateName(item,n)),base=prices[s].get(item.t.baseDay)
  if(!d||!base)return '—'
  if(s==='TN'){
   const bp=(d-base)*100
   return `<b class="${cls(bp)}">${bp>0?'+':''}${fmt(bp,1)} bp</b>`
  }
  return delta((d/base-1)*100)
 }
const recent=[...events.values()].sort((a,b)=>byDate(b,a)||b.weight-a.weight)
 const latest=recent.filter(e=>e.created).sort((a,b)=>b.created.localeCompare(a.created))[0]||
  recent.find(e=>db.analogs?.[e.id]?.length>=2)||recent[0]
 let automatic=null
 function autoSet(id,s){
  automatic=events.get(id)||latest
  group=null;market=s;notes=''
  ids=[automatic.id,...(db.analogs?.[automatic.id]||[]).map(r=>r.id).filter(n=>usable(n,s)).slice(0,3)]
  delays.clear();lock=0
 }
 if(events.has(query.get('auto')))autoSet(query.get('auto'),market)
 else if(!query.has('group')&&!sharedIds.length)autoSet(latest.id,market)
 function environment(e){
  const prior=db.series[market].filter(row=>row[0]<e.date)
  const a=prior.at(-6)?.[0],b=prior.at(-1)?.[0]
  return [[market,'金价'],['DX','美元'],['TN','美债收益率'],['FX','美元兑人民币']].map(([s,name])=>{
   const x=prices[s].get(a),y=prices[s].get(b)
   const v=x&&y?(s==='TN'?(y-x)*100:(y/x-1)*100):null
   return {name,v,unit:s==='TN'?' bp':'%',a,b}
  })
 }
 function autoPanel(){
  const base=environment(automatic),links=db.analogs?.[automatic.id]||[]
  const pending=!usable(automatic.id,market)
  const available=[automatic,...recent.filter(e=>e.id!==automatic.id).slice(0,150)]
  const background=e=>[...new Set(recent.filter(n=>n.date<e.date&&Date.parse(e.date)-Date.parse(n.date)<=7*day&&n.weight>=75&&n.topic!==e.topic).map(n=>n.topic))].slice(0,3)
  const reference=background(automatic)
  const compose=(id,j)=>{
   const e=events.get(id),factors=environment(e)
   const why=links.find(r=>r.id===id)?.why||[]
   const common=[],diff=[]
   for(const [i,f] of factors.entries()){
    if(f.v==null||base[i].v==null)continue
    const sign=Math.sign(f.v)
    if(sign===Math.sign(base[i].v))common.push(f.name+(sign>0?'升':sign<0?'降':'持平'))
    else diff.push(f.name+(sign>0?'升':sign<0?'降':'持平'))
   }
   const concurrent=background(e),context=concurrent.join('、')
   if(j)for(const t of concurrent)(reference.includes(t)?common:diff).push(esc(t))
   return `<article style="--case:${colors[j]}"><small>${j?'历史对照 '+j:'本次事件'}　${e.date}</small>
   <button data-event="${esc(id)}">${esc(e.title)} ${icon('right',13)}</button>
   <div class="autoTags">${esc(j?[...why].slice(0,3).join(' · '):[e.topic,e.action].join(' · '))}</div>
   <small>${factors[0].a?factors[0].a.slice(5)+' 至 '+factors[0].b.slice(5):'历史行情不足'}</small>
   ${factors.map(({name,v,unit})=>`<div class="autoLine"><span>${name}</span><strong class="${v===null?'':cls(v)}">${v===null?'—':(v>0?'+':'')+fmt(v,unit==='%'?2:1)+unit}</strong></div>`).join('')}
   ${j?`<p><b>共同点</b> ${common.join('、')||'暂无同向指标'}</p><p><b>差异</b> ${diff.join('、')||'其余可比项同向'}</p>`:`<p><b>历史匹配</b> ${ids.length-1} 条可比记录</p><p>${pending?'事件后报价待更新':'下方曲线以本次事件为参照'}</p>`}
   <p><b>同期背景</b> ${esc(context||'暂无其他重点专题')}</p></article>`
  }
  return `<div class="autoTitle"><div><h3>事件前 5 个交易日的市场环境</h3><p>同一专题内按事件分支、行动和参与方匹配，样本至少相隔 14 天。同期背景取事前一周。</p></div>
   <select aria-label="最近入库事件" id="autoPick">${available.map(e=>`<option value="${esc(e.id)}">${e.date}　${esc(clipped(e.title,28))}${db.analogs?.[e.id]?.length?'':' · 暂无匹配'}</option>`).join('')}</select></div>
   <div class="autoGrid" style="--total:${ids.length}">${ids.map(compose).join('')}</div>
   ${ids.length<2?'<p class="autoWait">历史库中暂无符合条件的可比报价，可通过自选事件补充。</p>':''}`
 }
 function build(){
  models=ids.map((id,j)=>{
   const item=entry(id),t=align(db.series[market],item.a.date,delays.has(id))
   if(!t)return
   return {...item,t,id,color:colors[j],points:item.steps.map(e=>({e,n:e===item.a?0:t.relative(e.date)}))}
  }).filter(Boolean)
  hover=null;level=-1
  const defaults=group?.cases.map(c=>c.eventId)||[]
  const original=!!group&&ids.join()===defaults.join()
  root.innerHTML=`<div class="cmpHeader"><h2>${icon('layers',21)} 相似事件对比</h2>
   <div class="cmpTools"><div class="cmpSwitch">${['GC','SH'].map(s=>`<button data-market-choice="${s}" aria-pressed="${market===s}">${s==='GC'?'国际金价':'上海金'}</button>`).join('')}</div>
   <button data-custom class="outline">${icon('search',15)} 自选事件</button></div></div>
   <div class="cmpGroups"><button data-automatic aria-pressed="${!!automatic}">自动关联</button>${groups.map(g=>`<button data-group-id="${g.id}" aria-pressed="${original&&g===group}">${esc(g.name)}</button>`).join('')} ${!original&&!automatic?'<b>自选对照</b>':''}</div>
   ${automatic?autoPanel():''}<div class="cmpLead"><div><h3>${esc(automatic?'事件前后的金价走势':original?group.title:'所选事件前后的金价走势对比')}</h3><p>${esc(original?group.summary:notes||'曲线按各次事件的交易日对齐，下方列出同期市场变化和前后事件。')}</p></div>
   <div class="cmpSwitch">${[5,10,20].map(n=>`<button data-span-choice="${n}" aria-pressed="${span===n}">±${n} 日</button>`).join('')}</div></div>
   <div class="cmpGrid"><div class="cmpPlot">
   <div class="cmpKeys">${models.map((m,j)=>`<button data-emphasis="${j}" title="${esc(m.a.title)}" aria-pressed="false">${dot(m)}${m.a.date.slice(0,7).replace('-','.')}　${esc(clipped(m.label,10))}</button>`).join('')}</div>
   <div id="cmpGraph" role="slider" tabindex="0" aria-label="事件相对交易日，方向键移动日期" aria-valuemin="-${span}" aria-valuemax="${span}"></div>
   <div class="cmpAxis"><span>以 T−1 报价为基准　·　横轴为交易日</span><span>移动查看，点击锁定</span></div></div>
   <aside class="cmpRead"><div class="cmpReadHead"><b id="cmpDay"></b><div><button data-shift="-1" aria-label="前一个交易日">${icon('left',15)}</button><button data-shift="1" aria-label="后一个交易日">${icon('right',15)}</button></div></div>
   <div class="cmpJumps">${[0,1,3,5,10,20].filter(n=>n<=span).map(n=>`<button data-pin="${n}">${timeLabel(n)}</button>`).join('')}</div>
   <div id="cmpValues"></div><div id="cmpGap"></div></aside></div>
   <div class="cmpSub"><h3>事件链对照</h3><small>点击节点日期对齐曲线，点击标题查阅原文与脉络</small></div>
   <div class="cmpCases" style="--count:${Math.max(1,models.length)}">${models.map(column).join('')}${models.length<2?'<button class="outline" data-custom>＋ 选择更多事件</button>':''}</div>
   <div class="cmpNote">按各市场交易日对齐。T 默认取事件当日，休市顺延至下一报价日。可单独顺延起点，观察收盘后消息。美元指数、十年美债收益率和美元兑人民币沿用所选金价的起止日期，美债变动单位为基点。缺少数据时留空。<button data-copy>复制对照链接 ${icon('link',13)}</button></div>`
  if(automatic){
   find('#autoPick').onchange=e=>{autoSet(e.target.value,market);build()}
   if(!models.length){
    for(const selector of ['.cmpGrid','.cmpLead','.cmpSub','.cmpCases'])find(selector).hidden=true
   }
  }
  observer.disconnect()
  observer.observe(find('#cmpGraph'))
  draw()
 }
 function column(m,j){
  const before=m.t.at(-6)
  const fact=before?(m.t.base/before.price-1)*100:null
  const lines=m.points.map(({e,n})=>{
   const anchor=e.id===m.id
   const actual=e.date!==m.t.at(n)?.date
   return `<div class="cmpNode ${anchor?'anchor':''}" ${n!==null?'data-relative="'+n+'"':''}>
    <button data-pin="${n}" ${n===null||Math.abs(n)>20?'disabled':''} title="${e.date}${actual&&n!==null?' · 对齐至 '+dateName(m,n):''}">${e.date.slice(5)}　${anchor?'事件起点':n===null?'':timeLabel(n)}</button>
    <button data-event="${esc(e.id)}" title="${esc(e.summary)}">${esc(e.title)} ${icon('right',12)}</button></div>`
  }).join('')
  return `<article style="--case:${m.color}">
   <div class="cmpColTop"><strong>${dot(m)}${m.a.date}</strong><button data-change="${j}">更换</button></div>
   <button data-event="${esc(m.id)}" class="cmpName" title="${esc(m.a.title)}">${esc(m.label)} ${icon('right',14)}</button>
   <div class="cmpBasis">T　${dateName(m,0)}<button data-delay="${j}" aria-pressed="${delays.has(m.id)}">${delays.has(m.id)?'恢复起点':'顺延 1 日'}</button></div>
   <div class="cmpMini"><span>事前 5 日${delta(fact)}</span><span>首日${delta(m.t.at(0).ret)}</span><span>T+5 累计${delta(m.t.at(5)?.ret)}</span></div>
   <div class="cmpFactors" data-factors="${j}"></div>
   <div class="cmpFactor"><b>${esc(m.factor)}</b><p>${esc(m.note)}</p></div>
   <div class="cmpNodes">${lines}</div>
   <button class="textlink cmpOpen" data-review-case="${j}">查看单次联动复盘 ${icon('arrow',14)}</button></article>`
 }
 function readout(n){
  find('#cmpDay').textContent=timeLabel(n)+(n===0?' · 首个交易日':n<0?' · 事件前':' · 累计涨跌')
  find('#cmpGraph').setAttribute('aria-valuenow',n)
  for(const el of root.querySelectorAll('.cmpJumps button'))el.setAttribute('aria-pressed',+el.dataset.pin===n)
  const points=models.map(m=>m.t.at(n))
  find('#cmpValues').innerHTML=models.map((m,j)=>{
   const p=points[j]
   const first=m.t.at(0).ret
   const flip=n>0&&first*p?.ret<0?(first>0?'由涨转跌':'由跌转涨'):''
   const latest=m.points.findLast(t=>t.n!=null&&t.n<=n)
   const news=p&&latest?timeLabel(latest.n)+' · '+latest.e.title:'暂无此前节点'
   return `<button data-emphasis="${j}" aria-pressed="${level===j}" title="${esc(m.a.title+'　'+news)}">${dot(m)}<span>${esc(clipped(m.label,10))}${flip?'<em>'+flip+'</em>':''}<small>${p?p.date+'　'+fmt(p.price):'暂无该日报价'}</small><small class="cmpLast">${p?esc(news):'—'}</small></span>${delta(p?.ret)}</button>`
  }).join('')
  const values=points.filter(Boolean).map(p=>p.ret)
  const range=Math.max(...values)-Math.min(...values)
  find('#cmpGap').innerHTML=values.length<2?'可比数据不足':`<span>${values.filter(v=>v>0).length} 次上涨　${values.filter(v=>v<0).length} 次下跌</span><b>相差 ${fmt(range)} 个百分点</b>`
  for(const [j,m] of models.entries()){
   find('[data-factors="'+j+'"]').innerHTML=`<small>${timeLabel(n)} 同期市场</small>${[['DX','美元指数'],['TN','十年美债'],['FX','美元兑人民币']].map(([s,label])=>`<div>${label}<span>${factor(m,n,s)}</span></div>`).join('')}`
  }
  for(const el of root.querySelectorAll('[data-relative]'))el.classList.toggle('current',+el.dataset.relative===n)
 }

 function draw(){
  const box=find('#cmpGraph')
  if(!box||!box.clientWidth||!models.length)return
  const w=box.clientWidth,h=box.clientHeight,small=w<540
  width=w;height=h
  const left=small?43:53,right=w-(small?13:22),top=32,bottom=h-34
  const x=n=>left+(right-left)*(n+span)/(2*span)
  const offsets=Array.from({length:span*2+1},(_,k)=>k-span)
  const series=models.map(m=>offsets.map(n=>({...m.t.at(n),n})).filter(p=>p.date))
  const all=series.flat().map(v=>v.ret),high=Math.max(0,...all),low=Math.min(0,...all)
  const rough=(high-low||1)/5,mag=10**Math.floor(Math.log10(rough)),step=mag*[1,1.5,2,2.5,3,4,5,6,8,10].find(n=>mag*n>=rough)
  const max=Math.ceil(high/step)*step,min=Math.floor(low/step)*step
  const y=v=>top+(bottom-top)*(max-v)/(max-min||1)
  let html=`<rect x="${left}" y="${top-8}" width="${x(0)-left}" height="${bottom-top+8}" fill="var(--soft)"/>
   <text x="${left+3}" y="14">累计涨跌</text><text x="${x(0)}" y="14" class="cmpZero" text-anchor="middle">事件起点 T</text>`
  for(let tick=min;tick<=max+step*.01;tick+=step){
   const v=Math.abs(tick)<step/100?0:tick
   html+=`<path d="M${left} ${y(v)}H${right}" stroke="${v?'var(--line)':'var(--dim)'}" stroke-dasharray="${v?'3 4':'5 3'}"/>
   <text x="${left-7}" y="${y(v)+4}" text-anchor="end">${+v.toFixed(2)}%</text>`
  }
  const stride=small?span===5?2:span/2:span===5?1:span===10?2:5
  for(const n of offsets.filter(n=>n%stride===0||Math.abs(n)===span&&stride!==2)){
   html+=`<text x="${x(n)}" y="${h-9}" text-anchor="middle" class="${n?'':'cmpZero'}">${timeLabel(n)}</text>`
  }
  html+=`<path d="M${x(0)} 20V${bottom}" stroke="var(--accent)" stroke-dasharray="3 4"/>`
  for(const [j,pts] of series.entries()){
   const m=models[j],selected=level===j
   const path=pts.map((p,k)=>(k?'L':'M')+x(p.n).toFixed(2)+' '+y(p.ret).toFixed(2)).join(' ')
   const nodes=new Set(m.points.map(p=>p.n))
   html+=`<g opacity="${level<0||selected?1:.16}" stroke="${m.color}"><path d="${path}" fill="none" stroke-width="${selected?3.5:2.45}" stroke-linecap="round" stroke-linejoin="round"/>
    ${pts.filter(p=>p.n===0||p===pts.at(-1)||selected&&nodes.has(p.n)).map(p=>`<circle cx="${x(p.n)}" cy="${y(p.ret)}" r="${!p.n?4:3}" stroke-width="1.8" fill="var(--card)"/>`).join('')}</g>`
  }
  box.innerHTML=`<svg width="${w}" height="${h}" aria-label="多次历史事件前后的金价累计涨跌叠加曲线">${html}<g class="cmpProbe"></g></svg>`
  const toIndex=e=>Math.max(-span,Math.min(span,Math.round((e.clientX-box.getBoundingClientRect().left-left)/(right-left)*2*span-span)))
  function show(n){
   find('.cmpProbe').innerHTML=`<path d="M${x(n)} 22V${bottom}" stroke="var(--sub)" stroke-dasharray="2 3"/>`+models.map((m,j)=>{
    const value=m.t.at(n)
    if(!value)return ''
    return `<circle cx="${x(n)}" cy="${y(value.ret)}" r="4.5" fill="${m.color}" stroke="var(--card)" stroke-width="1.7" opacity="${level<0||level===j?1:.24}"/>`
   }).join('')
   readout(n)
  }
  show(selected())
  box.onpointermove=e=>{if(e.pointerType==='touch')return;const n=toIndex(e);if(n!==hover){hover=n;show(n)}}
  box.onpointerleave=()=>{hover=null;show(lock)}
  box.onclick=e=>{lock=toIndex(e);hover=null;show(lock)}
  box.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return
   e.stopPropagation();e.preventDefault()
   lock=Math.min(span,Math.max(-span,lock+(e.key==='ArrowLeft'?-1:1)))
   hover=null;show(lock)
  }
 }
 const picker=document.createElement('dialog')
 picker.className='cmpPicker'
 picker.setAttribute('aria-label','选择对照事件')
 document.body.append(picker)
 const list=selector=>picker.querySelector(selector)
 function results(){
  const tokens=clean(list('input').value.trim()).split(/[,，]/).filter(Boolean)
  const picked=buffer.map(id=>events.get(id))
  const match=options.filter(x=>tokens.every(k=>x.text.includes(k))).sort((a,b)=>{
   const rank=x=>curated.has(x.e.id)?3:citationsOf(x.e.id)?2:x.e.arc?1:0
   return rank(b)-rank(a)||byDate(b.e,a.e)
  })
  list('.cmpChosen').innerHTML=picked.map((e,j)=>`<button data-remove-id="${j}" title="移除 ${esc(e.title)}">${e.date} ${esc(clipped(e.title,10))} ×</button>`).join('')||'还未选择事件'
  list('.cmpAvail').textContent='已选 '+buffer.length+' / 4　·　匹配 '+match.length+' 条'
  list('[data-confirm]').disabled=buffer.length<2
  list('.cmpResults').innerHTML=match.slice(0,100).map(({e})=>{
   const chosen=buffer.includes(e.id),disabled=!chosen&&(!usable(e.id,market)||editing<0&&buffer.length===4)
   return `<button data-choose="${esc(e.id)}" aria-pressed="${chosen}" ${disabled?'disabled':''}><time>${e.date}</time><span>${esc(e.title)}<small>${esc(e.thread||e.topic)} · ${esc(e.action)}</small></span><b>${chosen?'✓':editing>=0?'替换':'＋'}</b></button>`
  }).join('')||'<div class="empty">暂无匹配记录</div>'
 }
 const indexed=new Set(db.chains.flatMap(c=>c.steps.map(t=>t.eventId)))
 const citationsOf=id=>indexed.has(id)
 function choose(j){
  editing=j;buffer=models.map(m=>m.id)
  picker.innerHTML=`<div class="cmpHeader"><h2>${j<0?'自选 2 至 4 个事件':'替换 · '+esc(clipped(models[j].label))}</h2><button data-close-picker aria-label="关闭">${icon('close',18)}</button></div>
   <div class="cmpChosen"></div>
   <input type="search" aria-label="搜索历史事件" placeholder="输入日期、事件或参与方，用逗号组合关键词">
   <div class="cmpAvail"></div><div class="cmpResults"></div>
   <div class="cmpTools"><button data-clear>清空选择</button><button class="primary" data-confirm>开始对比</button></div>`
  picker.showModal();results();list('input').focus()
  list('input').oninput=()=>{results();list('.cmpResults').scrollTop=0}
 }
 picker.onclick=e=>{
  const d=e.target.closest('button')?.dataset
  if(!d)return
  if('closePicker'in d)return picker.close()
  if('clear'in d){buffer=[];editing=-1;list('h2').textContent='自选 2 至 4 个事件'}
  if(d.removeId!=null){buffer.splice(+d.removeId,1);editing=-1;list('h2').textContent='自选 2 至 4 个事件'}
  if(d.choose){
   if(buffer.includes(d.choose)){
    if(editing>=0)return
    buffer=buffer.filter(id=>id!==d.choose)
   }else if(editing>=0){buffer[editing]=d.choose;editing=-1;list('h2').textContent='自选 2 至 4 个事件'}
   else if(buffer.length<4)buffer.push(d.choose)
  }
  if('confirm'in d&&buffer.length>=2){
   ids=buffer;automatic=null;group=null;notes='';delays.clear();picker.close();build();return
  }
  results()
 }
 function changeMarket(s){
  if(automatic){autoSet(automatic.id,s);build();return}
  if(ids.some(id=>!usable(id,s))){notice('该市场缺少部分起点的前收盘价，请更换事件');return}
  market=s;delays.clear();build()
 }
 root.onclick=async e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if('automatic'in d){autoSet(latest.id,market);build()}
  if(d.groupId){
   automatic=null
   group=groups.find(g=>g.id===d.groupId)
   ids=group.cases.map(c=>c.eventId)
   delays.clear();lock=5;build()
  }
  if(d.marketChoice)changeMarket(d.marketChoice)
  if(d.spanChoice){span=option(+d.spanChoice);lock=Math.max(-span,Math.min(lock,span));build()}
  if(d.change!=null)choose(+d.change)
  if('custom'in d)choose(-1)
  if(d.delay!=null){
   const id=models[+d.delay].id
   if(delays.has(id))delays.delete(id)
   else if(align(db.series[market],events.get(id).date,true))delays.add(id)
   else return notice('该市场暂无下一交易日数据')
   build()
  }
  if(d.reviewCase!=null)review(market,dateName(models[+d.reviewCase],0))
  if(d.emphasis!=null){
   level=level===+d.emphasis?-1:+d.emphasis
   for(const btn of root.querySelectorAll('.cmpKeys button'))btn.setAttribute('aria-pressed',+btn.dataset.emphasis===level)
   draw()
  }
  if(d.shift||d.pin!=null){
   const target=d.shift?lock+(+d.shift):+d.pin
   if(Math.abs(target)>20)return
   if(Math.abs(target)>span){if(d.shift)return;span=Math.abs(target)>10?20:10;lock=target;build()}
   else {lock=target;hover=null;draw()}
   if(b.closest('.cmpNode'))find('.cmpGrid').scrollIntoView({block:'center'})
  }
  if('copy'in d){
   const q=new URLSearchParams({symbol:market,span:String(span),pin:String(lock)})
   if(automatic)q.set('auto',automatic.id)
   else if(group)q.set('group',group.id)
   else q.set('cases',ids.join(','))
   if(delays.size)q.set('later',[...delays].join(','))
   const url=location.origin+location.pathname+'?'+q+'#compare'
   try{await navigator.clipboard.writeText(url);notice('对照链接已复制')}catch{window.prompt('复制对照链接',url)}
  }
 }
 function fromEvent(id,s){
  if(db.analogs&&events.has(id)){autoSet(id,s);build();return}
  const next=similar(id,s)
  if(!next.length){notice('这条事件缺少基准行情，请另选日期');return}
  market=s;group=groups.find(g=>g.id===curated.get(id)?.group)||null;ids=next
  const a=events.get(id)
  notes='按「'+a.topic+'」内的分支、动作和参与方匹配，事件间隔至少 14 天。'+(next.length<2?'可用自选事件补充比较对象。':'')
  delays.clear();lock=5;build()
  if(next.length<2)choose(-1)
 }
 function fromDate(date,s){
  const c=db.chains.find(c=>c.from<=date&&c.to>=date&&(!c.symbol||c.symbol===s))
  const exact=options.find(x=>curated.has(x.e.id)&&align(db.series[s],x.e.date)?.at(0).date===date)
  const sample=groups.flatMap(g=>g.cases).filter(p=>p.chainId===c?.id)
    .sort((a,b)=>distance(events.get(a.eventId).date,date)-distance(events.get(b.eventId).date,date))[0]
  const e=exact?.e||db.events.find(e=>e.date===date&&db.analogs?.[e.id]?.length)||events.get(sample?.eventId)||options.filter(x=>x.e.date===date&&indexed.has(x.e.id))[0]?.e||
   db.events.find(e=>e.date===date&&e.weight>15)||events.get(c?.steps.slice().sort((a,b)=>distance(events.get(a.eventId).date,date)-distance(events.get(b.eventId).date,date))[0]?.eventId)
  if(e){fromEvent(e.id,s);if(e.date!==date)notice('根据所选阶段对照 '+e.date+' 的「'+clipped(e.title,15)+'」')}
  else choose(-1)
 }
 span=option(+query.get('span'))
 const pin=Number(query.get('pin'))
 if(query.has('pin')&&Number.isInteger(pin)&&Math.abs(pin)<=span)lock=pin
 for(const id of (query.get('later')||'').split(','))if(ids.includes(id)&&align(db.series[market],events.get(id).date,true))delays.add(id)
 const observer=new ResizeObserver(([{target}])=>{if(target.clientWidth!==width||target.clientHeight!==height)draw()})
 build()
 return {fromEvent,fromDate,market:changeMarket,destroy(){observer.disconnect();picker.remove();root.onclick=null}}
}

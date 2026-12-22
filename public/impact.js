const day=86400000
const offset=(d,n)=>new Date(Date.parse(d)+n*day).toISOString().slice(0,10)
const distance=(a,b)=>(Date.parse(a)-Date.parse(b))/day
const palette=['#467fe0','#df7348','#119e8b','#9767cc','#b78025','#69819c']
const dates=(a,b)=>a.date.localeCompare(b.date)
export function investigate(db,symbol,date){
 const active=db.chains.filter(c=>c.from<=date&&date<=c.to&&(!c.symbol||c.symbol===symbol))
 const events=new Map(db.events.map(e=>[e.id,e]))
 const steps=new Map(),focus=new Set(),lanes=[]
 const attach=(p,c)=>{
  const items=p.eventIds.map(id=>events.get(id)).filter(Boolean).sort(dates)
  if(items.length)lanes.push({...p,chain:c?.id,items,color:palette[lanes.length%palette.length]})
 }
 for(const c of active){
  const h=c.highlights?.find(h=>h.date===date)
  for(const id of h?.eventIds||[])focus.add(id)
  for(const s of c.steps)steps.set(s.eventId,s)
  const used=new Set()
  for(const p of c.paths||[]){
   attach(p,c)
   for(const id of p.eventIds)used.add(id)
  }
  const rest=c.steps.map(s=>s.eventId).filter(id=>!used.has(id))
  if(rest.length)attach({name:used.size?'新增进展':c.topic,note:c.summary,eventIds:rest},c)
 }
 // A concurrent story needs an observed event in the preceding week, never a future-only match.
 const primary=new Set(lanes.flatMap(l=>l.items.map(e=>e.id)))
 const adjacent=[]
 if(active.length)for(const before of [true,false]){
  const missing=!lanes.some(l=>l.items.some(e=>before?e.date<date:e.date>date))
  const other=db.chains.filter(c=>(!c.symbol||c.symbol===symbol)&&(before?c.to<date:c.from>date))
   .sort((a,b)=>before?b.to.localeCompare(a.to):a.from.localeCompare(b.from))[0]
  if(!other)continue
  const common=other.steps.filter(s=>steps.has(s.eventId)).map(s=>events.get(s.eventId)).filter(Boolean)
  const quotes=db.series[symbol].filter(([d])=>d>=other.from&&d<=other.to)
  const target=(before?quotes.at(-1):quotes[0])?.[0]
  if(!target)continue
  const name=before?'前段复盘':'下段复盘'
  adjacent.push({name,other,target,common})
  if(!missing)continue
  const seq=other.steps.map(s=>events.get(s.eventId)).filter(e=>e&&!primary.has(e.id)&&(before?e.date<date:e.date>date)).sort(dates)
  const items=before?seq.slice(-3):seq.slice(0,3)
  if(!items.length)continue
  for(const e of items){
   primary.add(e.id)
   steps.set(e.id,other.steps.find(s=>s.eventId===e.id))
  }
  lanes.push({name,items,adjacent:true,color:'#7386a0',note:other.title+'。'+(common.length?'共同节点为“'+common[0].title+'”。':'按时间接续，供前后对照。')})
 }
 const concurrent=new Map()
 for(const e of db.events){
  if(!e.arc||primary.has(e.id)||e.date>date||e.date<offset(date,-7))continue
  if(!concurrent.has(e.arc)||concurrent.get(e.arc).date<e.date)concurrent.set(e.arc,e)
 }
 const context=[...concurrent.values()].sort((a,b)=>dates(b,a)).map(last=>{
  const items=db.events.filter(e=>e.arc===last.arc&&!primary.has(e.id)&&Math.abs(distance(e.date,date))<=30).sort(dates)
  return {name:last.arc,note:last.title,items,last,color:'#8d74ba',background:true}
 })
 if(!lanes.length&&!context.length){
  const items=db.events.filter(e=>Math.abs(distance(e.date,date))<=7&&e.weight>15).sort(dates)
  if(items.length)context.push({name:'周边事件',items,color:'#8d74ba',background:true,note:'所选交易日前后七天的公开记录。'})
 }
 return {active,steps,focus,lanes,context,adjacent,point:db.points.find(p=>p.symbol===symbol&&p.date===date)}
}
export function explorer({esc,icon,fmt,cls,pct,move,markets,at,select}){
 const el=document.getElementById('replay')
 const label=d=>d.slice(5).replace('-','/')
 const button=(d,title)=>`<button data-recenter="${d}">${title}</button>`
 let data,symbol,date,r,i,model,windowDays=14,selected=-1,extra=0,pinned,available,prev,next
 const delta=n=>n?`<b class="${cls(n)}">${pct(n)}</b>`:'0.00%'
 const shift=(a,b)=>r[a]&&r[b]?delta((r[b][1]/r[a][1]-1)*100):'—'
 function open(db,s,d){
  data=db;symbol=s;date=d;r=db.series[s];i=r.findIndex(row=>row[0]===date)
  if(i<0)return
  model=investigate(db,s,d)
  const points=db.points.filter(p=>p.symbol===s).sort(dates)
  prev=points.findLast(p=>p.date<date);next=points.find(p=>p.date>date)
  selected=-1;extra=0;pinned=null
  if(!el.open){windowDays=14;el.showModal()}
  draw()
  el.scrollTop=0
  el.querySelector('[data-exit]').focus({preventScroll:true})
 }
 function jump(d){
  if(!r.some(a=>a[0]===d))return
  select(d);open(data,symbol,d)
 }
 function selection(l){
  if(!l||!pinned)return ''
  const entries=l.items.filter(e=>e.date===pinned)
  const days=[...new Set(l.items.map(e=>e.date))]
  const n=days.indexOf(pinned)
  const price=r.find(row=>row[0]===pinned)
  const nextSession=!price&&r.find(row=>row[0]>pinned)
  return `<div id="rpSelection" style="--lane:${l.color}">
   <div class="rpTools"><b>${esc(l.name)}　${pinned}</b><div>
   <button data-follow="-1" ${n===0?'disabled':''}>‹ 上一节点</button>
   <button data-follow="1" ${n===days.length-1?'disabled':''}>下一节点 ›</button>
   <button data-dismiss aria-label="收起节点">${icon('close',14)}</button></div></div>
   ${entries.map(e=>`<button class="rpTitle" data-event="${esc(e.id)}">${esc(e.title)} ${icon('right',14)}</button>
    <p>${esc(model.steps.get(e.id)?.note===e.title?e.summary:model.steps.get(e.id)?.note||e.summary)}</p>`).join('')}
   <div class="rpFoot">${price?button(pinned,'当日金价 '+fmt(price[1])+' '+at(symbol,pinned)+' ↗'):nextSession?button(nextSession[0],'当日无报价 · 下一交易日 '+nextSession[0]+' '+at(symbol,nextSession[0])+' ↗'):'当日无报价'}
   <button data-read>查看出处和前后进展 ↓</button></div></div>`
 }
 function card(e){
  const step=model.steps.get(e.id)
  const time=e.time&&Number.isFinite(Date.parse(e.time))?new Date(Date.parse(e.time)+8*3600000).toISOString().slice(0,16).replace('T',' '):''
  const late=symbol==='SH'&&time&&time>date+' 15:00'&&e.date===date
  const links=available.map((l,j)=>l.items.includes(e)?`<button data-lane="${j}" style="--lane:${l.color}">${esc(l.name)}</button>`:'').join('')
  const note=step?.note&&step.note!==e.title?step.note:e.summary
  const k=r.findIndex(a=>a[0]===e.date)
  return `<article data-entry="${esc(e.id)}" class="${pinned===e.date?'pin':''}"><div class="rpStamp"><time>${e.date}</time>${k<0?'<small>休市或无报价</small>':k===i?at(symbol,e.date):button(e.date,at(symbol,e.date)+' ↗')}${model.focus.has(e.id)?'<em>重点引用</em>':''}</div>
   <div class="rpTags">${links}</div>
   <button class="rpTitle" data-event="${esc(e.id)}">${esc(e.title)} ${icon('right',13)}</button>
   <p>${esc(note)}</p>${time?`<small>北京时间 ${time}${late?' · 上海午盘后':''}</small>`:''}
   <div class="rpFoot"><a target="_blank" rel="noreferrer noopener" href="${esc(e.url)}">${esc(e.source)} ${icon('external',12)}</a>${e.arc?`<button data-event="${esc(e.id)}">追溯主线 →</button>`:''}</div>
  </article>`
 }
 function draw(){
  available=[...model.lanes,...(model.context[extra]?[model.context[extra]]:[])]
  const {active,point,context}=model
  const focus=available[selected]
  const needles=focus?[focus]:available
  const unique=[...new Set(needles.flatMap(l=>l.items))].sort(dates)
  const parts=[unique.filter(e=>e.date<date).reverse(),unique.filter(e=>e.date===date),unique.filter(e=>e.date>date)]
  const change=move(r,i)
  const line=(label,target)=>`<button ${target?'data-recenter="'+target.date+'" title="'+target.date+'"':'disabled'}>${label}</button>`
  const cap=point?.labels.join(' · ')||'选中交易日'
  el.innerHTML=`<div class="rpHeader"><h2 id="rpLabel">${icon('timeline',20)} 金价联动复盘</h2><div><button data-analyseday="yes" class="compareLink">${icon("layers",15)} 相似事件</button>${line('‹ 上个关键点',prev)}${line('下个关键点 ›',next)}<button data-exit aria-label="关闭复盘">${icon('close',20)}</button></div></div>
  <div class="rpBody">
  <div class="rpQuote"><div><time>${date}</time><em>${cap}</em><span>${markets[symbol][0]}</span><strong>${fmt(r[i][1])}</strong>${i?delta(change):'—'}</div>
  <div class="rpReturns"><span>此前 5 日 ${shift(i-5,i)}</span><span>随后 1 日 ${shift(i,i+1)}</span><span>随后 5 日 ${shift(i,i+5)}</span></div></div>
  <div class="rpGrid">
   <section class="rpLeft">
   <div class="rpTools"><b>金价与事件时间轴</b><div>${[7,14,30].map(n=>`<button data-span="${n}" class="${windowDays===n?'chosen':''}">±${n} 天</button>`).join('')}</div></div>
   <div id="rpCanvas"></div>
   <div class="rpLegend"><span>实点 · 截至当日</span><span>空心 · 后续</span><span>点选圆点查看事件</span></div>
   ${selection(focus)}
   ${context.length?`<div class="rpContext"><b>同期背景</b>${context.map((l,j)=>`<button data-extra="${j}" class="${extra===j?'chosen':''}">${esc(l.name)}</button>`).join('')}</div>`:''}
   <div class="rpStats">${[symbol==='SH'?'GC':'SH','DX','TN','FX'].map(s=>`<span>${s==='FX'?'美元兑人民币':s==='TN'?'十年美债':markets[s][0]}<strong>${at(s,date)}</strong></span>`).join('')}</div>
   </section>
   <section class="rpRight"><div class="rpIntro">
    ${active.map(c=>`<button data-trace="${esc(c.id)}">${esc(c.title)} ${icon('right',16)}</button><p>${esc(c.highlights?.find(h=>h.date===date)?.note||c.summary)}</p>`).join('')||'<b>同期记录</b><p>这个交易日尚无专题复盘，可查看附近的公开事件与行情。</p>'}
   </div>
   <div class="rpTools"><b>多条影响路径对照</b><button data-lane="-1" class="${selected<0?'chosen':''}">全部对照</button></div>
   ${available.map((l,j)=>{
     const mark=l.items.some(e=>model.focus.has(e.id))
     const later=l.items.every(e=>e.date>date)
     return `<button class="rpLens ${selected===j?'picked':''}" data-lane="${j}" style="--lane:${l.color}"><span><b>${esc(l.name)}</b><small>${l.adjacent?'相邻阶段':l.background?'同期背景':later?'后续进展':mark?'当日复盘引用':'阶段线索'} · ${l.items.length} 节点</small></span>
     <p>${l.last?l.last.date+'　':''}${esc(l.note)}</p></button>`
    }).join('')}
   </section>
  </div>
  <div class="rpBreak"><h3>${focus?esc(focus.name):'事件演变'} <small>${unique.length} 条记录</small></h3>
  ${selected>=0?'<button class="textlink" data-lane="-1">恢复全部</button>':''}
  <small>各市场按当地交易日对照 · 前后涨跌按交易日累计</small></div>
  <div class="rpStream">${parts.map((list,n)=>`<section><h4>${['此前 · 由近及远','所选日','后续 · 按时间'][n]} <small>${list.length}</small></h4>${list.map(card).join('')||`<p>${['这组资料中没有更早节点。','当日没有单独收录的节点，可对照前后进展。','这组资料中暂未收录后续节点。'][n]}</p>`}</section>`).join('')}</div>
  <div class="rpAdjacent">${model.adjacent.map(({name,other,target,common})=>`<button data-recenter="${target}"><small>${name}　${other.from} — ${other.to}</small><strong>${esc(other.title)} →</strong>${common.length?'<small>共同事件　'+esc(common.map(e=>e.title).join('、'))+'</small>':''}</button>`).join('')}</div>
  <div class="rpNotes">时间轴按自然日排列，金价连线取自${symbol==='SH'?'上海金午盘基准价':'国际黄金期货收盘价'}。同期背景取所选日及此前七天有记录的主线，独立展示前后 30 天的动态。日线按各市场当地交易日对照。</div></div>`
  paint()
 }
 function paint(){
  const box=el.querySelector('#rpCanvas')
  if(!el.open||!box)return
  const W=box.clientWidth
  if(W<100)return
  const slim=W<540,per=34,top=30,bottom=slim?171:194,base=bottom+48,H=base+per*available.length-10
  const left=slim?75:102,right=W-(slim?12:20),scale=(right-left)/(2*windowDays)
  const start=offset(date,-windowDays),end=offset(date,windowDays)
  const series=r.filter(a=>a[0]>=start&&a[0]<=end)
  const values=series.map(a=>a[1]),min=Math.min(...values),max=Math.max(...values)
  const x=d=>left+distance(d,start)*scale,y=v=>max===min?(top+bottom)/2:top+(max-v)/(max-min)*(bottom-top),pivot=x(date)
  const path=series.map(([d,v],n)=>(n?'L':'M')+x(d)+' '+y(v)).join(' ')
  let svg=`<defs><linearGradient id="rpFill" x2="0" y2="1"><stop stop-color="#dea124" stop-opacity=".25"/><stop offset="1" stop-color="#dea124" stop-opacity=".01"/></linearGradient></defs>
  <rect x="${pivot}" y="18" width="${right-pivot}" height="${H-18}" fill="var(--soft)" opacity=".74"/>`
  for(let n=0;n<4;n++){
   const v=min+(max-min)*n/3
   svg+=`<path d="M${left} ${y(v)}H${right}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="${left-12}" y="${y(v)+4}" text-anchor="end">${fmt(v,slim?0:1)}</text>`
   if(min===max)break
  }
  const ticks=slim?2:4
  for(let n=0;n<=ticks;n++){
   const d=offset(start,Math.round(2*windowDays*n/ticks))
   svg+=`<text x="${x(d)}" y="${bottom+23}" class="${d===date?'accent':''}" text-anchor="${n===ticks?'end':n===0?'start':'middle'}">${label(d)}</text>`
  }
  svg+=`<path d="${path}V${bottom+4}H${x(series[0][0])}Z" fill="url(#rpFill)"/><path d="${path}" fill="none" stroke="var(--gold)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`
  let buttons=''
  const captions=[]
  for(const [j,l] of available.entries()){
   const yy=base+j*per,on=selected===j||selected<0
   const between=l.items.filter(e=>e.date>=start&&e.date<=end)
   const days=[...new Set(between.map(e=>e.date))]
   const a=l.items[0].date,b=l.items.at(-1).date
   const fade=on?1:.32
   svg+=`<path d="M${left} ${yy}H${right}" stroke="var(--line)"/>`
   if(days.length&&a!==b)svg+=`<path d="M${Math.max(left,x(a))} ${yy}H${Math.min(x(b),right)}" stroke="${l.color}" opacity="${fade*.6}" stroke-width="2" ${l.background?'stroke-dasharray="4 4"':''}/>`
   if(!days.length)svg+=`<text x="${left+5}" y="${yy-4}">窗口外 · ${l.items.length} 个节点</text>`
   buttons+=`<button data-lane="${j}" class="rpLane" title="${esc(l.name)}" style="top:${yy}px;width:${left-8}px;opacity:${fade};--lane:${l.color}">${esc(l.name)}</button>`
   for(const d of days){
    const px=x(d),v=series.find(a=>a[0]===d)?.[1]
    const entries=between.filter(e=>e.date===d)
    if(on&&!l.background&&!l.adjacent){
     const cited=entries.find(e=>model.focus.has(e.id))
     captions.push({d,j,px,l,e:cited||entries[0],score:(cited?100:0)+(d===date?20:0)-Math.abs(distance(d,date))})
    }
    if(on&&(selected===j||entries.some(e=>model.focus.has(e.id)))){
     svg+=`<path d="M${px} ${v?y(v):bottom}V${yy}" stroke="${l.color}" stroke-dasharray="3 3" opacity=".53"/>`
     if(v)svg+=`<circle cx="${px}" cy="${y(v)}" r="4" stroke="var(--card)" stroke-width="1.5" fill="${l.color}"/>`
    }
    const txt=d+' · '+entries.map(e=>e.title).join(' / ')
    buttons+=`<button class="rpDot ${d>date?'later':''} ${d===pinned&&on?'pin':''}" data-spot="${j}" data-when="${d}" aria-label="${esc(txt)}" style="top:${yy}px;left:${px}px;opacity:${fade};--lane:${l.color}"><i>${entries.length>1?entries.length:''}</i></button>`
   }
  }
  // Keep labels away from the price curve, even where a holiday falls between sessions.
  const boxes=[],tagWidth=slim?116:156
  const samples=series.map(([d,v])=>({px:x(d),py:y(v)}))
  for(const item of captions.sort((a,b)=>b.score-a.score)){
   const {d,j,px,l,e}=item
   if(boxes.length>=(slim?2:3)||boxes.some(o=>o.d===d||Math.abs(o.px-px)<scale*.9))continue
   const quote=series.find(a=>a[0]===d)
   const baseY=quote?y(quote[1]):bottom
   let bx,by
   for(const dx of [tagWidth/2,tagWidth-8,8]){
    bx=Math.max(left,Math.min(right-tagWidth,px-dx))
    const inBand=samples.filter((s,n)=>s.px>=bx-8&&s.px<=bx+tagWidth+8||s.px<bx&&samples[n+1]?.px>=bx||s.px>bx+tagWidth&&samples[n-1]?.px<=bx+tagWidth)
    by=[20,bottom-30].find(by=>{
     if(!quote&&by===20)return false
     return inBand.every(s=>s.py<by-10||s.py>by+36)&&boxes.every(o=>Math.abs(o.bx-bx)>tagWidth+5||Math.abs(o.by-by)>32)
    })
    if(by!==undefined)break
   }
   if(by===undefined)continue
   const short=e.title.split(/[ ，、]/)[0]
   const txt=label(d)+' '+(short.length>=5&&short.length<=10?short:e.title)
   boxes.push({d,px,bx,by})
   svg+=`<path d="M${px} ${baseY}V${by+13}" stroke="${l.color}" opacity=".72" stroke-dasharray="3 3"/>`
   buttons+=`<button class="rpCall" data-spot="${j}" data-when="${d}" aria-label="${esc(txt)}" style="left:${bx}px;top:${by}px;--lane:${l.color};width:${tagWidth}px"><span>${esc(txt)}</span></button>`
  }
  svg+=`<path d="M${pivot} 19V${bottom+6} M${pivot} ${bottom+30}V${H}" stroke="var(--accent)" stroke-dasharray="3 3"/><circle cx="${pivot}" cy="${y(r[i][1])}" r="10" fill="var(--gold)" opacity=".22"/><circle cx="${pivot}" cy="${y(r[i][1])}" r="5" fill="var(--gold)" stroke="var(--card)" stroke-width="2"/><text class="accent" x="${pivot}" y="12" text-anchor="middle">${fmt(r[i][1])}</text>`
  box.innerHTML=`<svg width="${W}" height="${H}" role="img" aria-label="所选日期前后${windowDays}天的价格与事件">${svg}</svg>${buttons}<div class="rpHint" hidden></div><i class="rpCursor" hidden></i>`
  const hint=box.querySelector('.rpHint'),cursor=box.querySelector('.rpCursor')
  function probe(ev){
   const rect=box.getBoundingClientRect(),target=ev.target.closest('[data-spot]')
   const dayIndex=Math.max(0,Math.min(2*windowDays,Math.round((ev.clientX-rect.left-left)/scale)))
   const d=target?.dataset.when||offset(start,dayIndex)
   const v=series.find(a=>a[0]===d)
   const found=(target?[available[+target.dataset.spot]]:available).flatMap(l=>l.items.filter(e=>e.date===d))
   hint.innerHTML=`<b>${d}　${v?fmt(v[1]):'无报价'}</b>${[...new Set(found)].slice(0,4).map(e=>`<div>${esc(e.title)}</div>`).join('')}`
   hint.hidden=false;cursor.hidden=false
   hint.style.left=Math.max(0,Math.min(W-hint.offsetWidth,x(d)+(x(d)>W*.6?-hint.offsetWidth-10:10)))+'px'
   hint.style.top=Math.max(0,Math.min(H-hint.offsetHeight,ev.clientY-rect.top-36))+'px'
   cursor.style.left=x(d)+'px'
   return v?.[0]
  }
  box.onpointermove=ev=>{if(ev.pointerType!=='touch')probe(ev)}
  box.onpointerleave=()=>{hint.hidden=cursor.hidden=true}
  box.onclick=ev=>{if(!ev.target.closest('button')&&ev.clientY-box.getBoundingClientRect().top<=bottom+26){const d=probe(ev);if(d)jump(d)}}
 }
 el.onclick=ev=>{
  if(ev.target===el){
   const rc=el.getBoundingClientRect()
   if(ev.clientX<rc.left||ev.clientX>rc.right||ev.clientY<rc.top||ev.clientY>rc.bottom)el.close()
  }
  const b=ev.target.closest('button')
  if(!b)return
  const d=b.dataset
  if('exit'in d)return el.close()
  if(d.recenter)return jump(d.recenter)
  if('read'in d)return el.querySelector('article.pin')?.scrollIntoView({block:'center',behavior:'smooth'})
  if(d.span)windowDays=Number(d.span)
  else if('dismiss'in d)pinned=null
  else if(d.follow){
   const days=[...new Set(available[selected].items.map(e=>e.date))]
   pinned=days[days.indexOf(pinned)+Number(d.follow)]
   const gap=Math.abs(distance(pinned,date))
   windowDays=Math.max(windowDays,gap>14?30:gap>7?14:7)
  }
  else if(d.lane!==undefined){selected=selected===+d.lane?-1:+d.lane;pinned=null}
  else if(d.extra!==undefined){extra=+d.extra;selected=model.lanes.length;pinned=null}
  else if(d.spot!==undefined){selected=+d.spot;pinned=d.when}
  else return
  const top=el.scrollTop
  draw();el.scrollTop=top
  if(d.spot!==undefined||d.follow)el.querySelector('#rpSelection')?.scrollIntoView({block:'nearest',behavior:'smooth'})
 }
 el.addEventListener('keydown',ev=>{
  if(ev.key==='ArrowLeft'||ev.key==='ArrowRight'){
   ev.preventDefault();ev.stopPropagation()
   const target=ev.key==='ArrowLeft'?prev:next
   if(target)jump(target.date)
  }
 })
 new ResizeObserver(()=>paint()).observe(el)
 return open
}

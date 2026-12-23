import {mountPredictions} from './predict.js'
import {explorer} from './impact.js'
import {icon} from './icons.js'
import {mountCompare} from './compare.js'
import {mountLibrary} from './library.js'
const $=id=>document.getElementById(id),set=(id,v)=>$(id).innerHTML=v
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=(x,n=2)=>x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
const cls=n=>n>0?'up':n<0?'dn':'',sign=n=>(n>0?'+':'')+fmt(n),pct=n=>sign(n)+'%'
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b)),diff=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000
const cats={'央行政策':['bank','#487fe4'],'经济数据':['chart','#8a65d8'],'地缘局势':['globe','#e47845'],'资金流向':['trend','#12a593'],'黄金需求':['gold','#d7a024'],'市场解读':['news','#7989a5']}
const markets={GC:['国际金价','黄金期货','gold','#ca941f',2],SH:['上海金','元/克','gold','#c28d23',2],DX:['美元指数','DXY','dollar','#437ede',2],TN:['美国十年期国债','收益率','bank','#8164d9',3],SI:['国际白银','美元/盎司','layers','#69839e',3],FX:['美元兑人民币','USD/CNY','coins','#159986',4]}
let openStory,db,symbol='GC',rows,idx,lo,hi,selectedRange=6,region='全部',show=true,hidden=new Set(),lookup,visible=[],timer,drag,geom,chartDrag,suppressChartClick=false
const current=()=>rows[idx][0],move=(r,i)=>i?(r[i][1]/r[i-1][1]-1)*100:0
const on=b=>b?'on':'',inRegion=e=>region==='全部'||region===e.region
const closest=d=>Math.max(0,rows.findLastIndex(r=>r[0]<=d))
const replay=explorer({esc,icon,fmt,cls,pct,move,markets,at,select:d=>go(closest(d))})
let picked='',pointMap=new Map(),compare
const types=['阶段高点','阶段低点','大涨','大跌']
function inspect(){
 if($('modal').open)$('modal').close()
 $('plot').classList.remove('enlarged')
 replay(db,symbol,current())
}
function notice(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,2900)}
function dialog(title,body){$('modtitle').textContent=title;set('content',body);if(!$('modal').open)$('modal').showModal();$('modal').scrollTop=0}
async function request(path,body){
 if(window.GOLD_STATIC){
  if(body)throw Error('静态分享版为只读，不能保存修改')
  const key=path.split('?')[0].replaceAll('/','_')
  let r=await fetch('./api/'+key+'.json')
  let data=await r.json();if(!r.ok)throw Error(data.error||'静态数据读取失败');return data
 }
 let r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Atlas':'local'},body:JSON.stringify(body)}:{})
 if(r.status===401){location.reload();throw Error('授权已过期')}
 let data=await r.json();if(!r.ok)throw Error(data.error);return data
}
function theme(dark){
 document.documentElement.classList.toggle('dark',dark);set('theme',icon(dark?'sun':'moon',20));localStorage.theme=dark?'dark':'light'
}
async function load(){
 let prev=rows&&idx!==rows.length-1?current():null
 db=await request('v1/history')
 const displayTitles=new Map([
  ['纠结于加息是否停歇 黄金反弹遇阻回落','加息前景不明，黄金反弹遇阻回落'],
  ['能否停止加息成疑 黄金延续跌势','暂停加息仍存疑，黄金延续跌势'],
  ['王毅：与谁交朋友要由拉美国家自己决定','王毅表示拉美国家自主决定对外交往对象']
 ])
 for(const e of db.events){
  e.title=displayTitles.get(e.title)||e.title
  if(e.id.startsWith('tv-')&&e.title.startsWith('美国非农')&&db.events.some(b=>b.id==='bls-'+e.date)){
   e.title='日历修订口径 · '+e.title;e.weight=10;e.summary='数据日历的后续版本。复盘当日请查看劳工统计局首发值。'
  }else if(e.id.startsWith('tv-')&&!e.title.includes('利率')&&!e.title.includes('LPR')){
   e.summary=e.summary.replace('公布 ','日历值 ')
  }
 }
 lookup=new Map()
 db.events.sort((a,b)=>b.weight-a.weight)
 for(let e of db.events){if(!lookup.has(e.date))lookup.set(e.date,[]);lookup.get(e.date).push(e)}
 $('loading').hidden=true;$('dashboard').hidden=false
 init(prev);lab()
 if(db.site){
  $('open').hidden=true
  if(!db.preview&&!$('signout')){
   const exit=document.createElement('button')
   exit.id='signout'
   exit.textContent='退出登录'
   exit.onclick=async()=>{await fetch('/logout',{method:'POST'});location.replace('/');location.reload()}
   document.querySelector('.tools').append(exit)
  }
 }
 openStory=mountLibrary(db,{esc,dialog,icon,detail})
 compare?.destroy()
 compare=mountCompare({db,esc,icon,fmt,pct,cls,notice,review:(s,d)=>{
  if(s!==symbol){symbol=s;init(d)}else go(closest(d))
  inspect()
 }})
 await mountPredictions({db,esc,fmt,pct,cls,icon,request,notice})
 navState()
}
let refreshing=false
setInterval(async()=>{
 if(window.GOLD_STATIC)return
 if(!db||refreshing||document.hidden||document.querySelector('dialog[open]')||document.activeElement?.matches('input,select'))return
 refreshing=true
 try{if((await request('v1/version')).revision!==db.revision){await load();notice('新行情与历史对照已更新')}}catch{}finally{refreshing=false}
},60000)
function init(d){
 pointMap=new Map(db.points.filter(p=>p.symbol===symbol).map(p=>[p.date,p]))
 rows=db.series[symbol];idx=d?closest(d):rows.length-1
 $('day').min=rows[0][0];$('day').max=rows.at(-1)[0]
 set('instrument',markets[symbol][0]+icon('down',16));set('unit',symbol==='GC'?'COMEX · 美元/盎司':'上海金午盘基准 · 元/克')
 range(selectedRange||6)
}
function range(n){
 selectedRange=n
 hi=Math.min(rows.length-1,Math.max(idx,Math.round(n*21)))
 let d=new Date(rows[hi][0]);d.setUTCMonth(d.getUTCMonth()-n)
 lo=clamp(closest(d.toISOString().slice(0,10)),0,Math.min(idx,hi-6));render()
}
function zoomChart(kind){
 const width=hi-lo,next=clamp(Math.round(width*(kind==='in'?.62:1.55)),8,rows.length-1)
 if(next===width)return
 const center=clamp(idx,lo,hi)
 lo=clamp(Math.round(center-next/2),0,rows.length-1-next);hi=lo+next
 idx=clamp(idx,lo,hi);selectedRange=0;render()
}
function go(i,scroll=false){
 idx=clamp(i,0,rows.length-1)
 if(idx<lo||idx>hi){
  let width=hi-lo;lo=clamp(idx-Math.floor(width/2),0,rows.length-width-1);hi=lo+width;selectedRange=0
 }
 render()
 if(scroll){$('replay').close();$('modal').close();$('plot').classList.remove('enlarged');window.scrollTo({top:0,behavior:'smooth'})}
}
function byDate(d,scroll=true){go(closest(d),scroll);if(d!==current())notice('该日无报价，已定位至 '+current())}
function render(){
 const [date,v,src]=rows[idx],delta=idx?v-rows[idx-1][1]:0
 $('day').value=date;$('daytext').textContent=date.replaceAll('-',' / ')
 $('prev').disabled=!idx;$('next').disabled=idx===rows.length-1
 set('quote',`<strong>${fmt(v)}</strong>`+(idx?`<span class="${cls(delta)}">${sign(delta)}</span><em class="${cls(delta)}">${pct(move(rows,idx))}</em>`:''))
 $('quote').title=src+' · 较上一交易日'
 set('ranges',[1,3,6,12,36,60].map(n=>`<button data-range="${n}" class="${on(n===selectedRange)}">${n<12?n+'月':n/12+'年'}</button>`).join(''))
 $('toggle').className=on(show);$('toggle').setAttribute('aria-pressed',show)
 set('legend',Object.entries(cats).map(([c,[,color]])=>`<button style="--color:${color}" data-cat="${c}" class="${!show||hidden.has(c)?'off':''}"><b></b>${c}</button>`).join(''))
 graph();timeline();related();review()
}
function linePath(a,x,y){return a.map((v,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(v).toFixed(2)).join('')}
function gradient(id,color,start=.26){return `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity="${start}"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs>`}
function mini(array,id,color,w=130,h=50){
 let a=array.map(r=>r[1]),min=Math.min(...a),max=Math.max(...a)
 const path=linePath(a,i=>i*w/Math.max(1,a.length-1),v=>h-3-(h-6)*(v-min)/(max-min||1))
 return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="spark">${gradient(id,color,.18)}<path d="${path}L${w} ${h}H0Z" fill="url(#${id})"/><path d="${path}" fill="none" stroke="${color}" stroke-width="${id==='navgrad'?1.1:1.7}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`
}
function graph(){
 const W=$('chart').clientWidth,H=$('chart').clientHeight
 if(!W)return
 const small=W<520,L=small?6:10,R=W-(small?54:70),B=H-32,T=24
 const data=rows.slice(lo,hi+1),a=data.map(r=>r[1]),min=Math.min(...a),max=Math.max(...a),spread=max-min||1
 let step=10**Math.floor(Math.log10(spread/4))
 step*=[1,1.5,2,2.5,3,4,5,6,8,10].find(s=>s*step>=spread/5)
 let bottom=min-spread*.14,top=max+spread*.15
 const x=i=>L+(R-L)*i/(hi-lo),y=v=>T+(top-v)/(top-bottom)*(B-T)
 geom={L,R,x,y};$('tip').hidden=true
 let html=gradient('goldfill','#f3b532',.32)
 for(let tick=Math.ceil(bottom/step)*step;tick<=top;tick+=step){
  let cy=y(tick)
  html+=`<path d="M${L} ${cy}H${R}" stroke="var(--line)" stroke-dasharray="4 4"/>`
  if(Math.abs(cy-y(rows[idx][1]))>20)html+=`<text x="${W-3}" y="${cy+4}" text-anchor="end">${fmt(tick,step<1?2:step%1?1:0)}</text>`
 }
 let n=Math.min(hi-lo,Math.floor((R-L)/(small?60:95)))
 for(let j=0;j<=n;j++){
  let i=Math.round(j*(hi-lo)/n),d=data[i][0]
  html+=`<text x="${x(i)}" y="${H-5}" text-anchor="${j===0?'start':j===n?'end':'middle'}">${a.length>252?d.slice(0,7).replace('-','/'):d.slice(5).replace('-','/')}</text>`
 }
 let path=linePath(a,x,y),xx=x(idx-lo),yy=y(rows[idx][1])
 html+=`<path d="${path} V${B} H${L}Z" fill="url(#goldfill)"/><path d="${path}" stroke="var(--gold)" fill="none" stroke-width="2.55" stroke-linejoin="round" stroke-linecap="round"/>
 <path d="M${L} ${yy}H${R+4}" stroke="var(--gold)" opacity=".65" stroke-dasharray="4 4"/>
 <rect x="${R+3}" y="${yy-12}" width="${W-R}" height="24" rx="5" fill="#d79921"/><text class="tag" x="${(R+W)/2+3}" y="${yy+4}" text-anchor="middle">${fmt(rows[idx][1])}</text>`
 if(idx<hi)html+=`<path d="M${xx} 10V${B}" stroke="var(--dim)" stroke-dasharray="4 4"/>`
 let marks='',used=[],ex=[a.indexOf(max),a.indexOf(min)]
 for(let i of ex){
  let px=x(i),py=y(a[i]),dir=i===ex[0]?-1:1
  html+=`<circle cx="${px}" cy="${py}" r="4" fill="var(--card)" stroke="var(--gold)" stroke-width="2"/><path d="M${px} ${py+dir*5}v${dir*10}" stroke="var(--dim)"/><text class="ext" x="${clamp(px,L+30,R-32)}" y="${py+dir*25+4}" text-anchor="middle">${fmt(a[i])}</text>`
 }
const dots=[],keys=[]
 for(let i=0;i<data.length;i++){
  const point=pointMap.get(data[i][0])
  if(point)keys.push({i,point})
 }
 set('pickers',`<div>${types.map((type,k)=>`<button aria-pressed="${picked===type}" data-pick="${type}" class="kind${k}"><i></i>${type.replace('阶段','')}<small>${keys.filter(e=>e.point.labels.includes(type)).length}</small></button>`).join('')}</div><button data-action="library" class="textlink">三年关键点 ${icon('right',13)}</button><button class="compareLink" data-analog>${icon("layers",15)} 相似事件</button><button data-inspect class="replayBtn">${icon('timeline',15)} 联动复盘</button>`)
 for(const i of ex){
  const px=x(i),py=y(a[i]),dir=i===ex[0]?-1:1
  marks+=`<button data-mark="${lo+i}" class="extBtn" aria-label="区间${dir<0?'高点':'低点'} ${data[i][0]} 复盘" style="left:${clamp(px,L+30,R-32)}px;top:${py+dir*25}px"></button>`
 }
 keys.sort((a,b)=>Number(ex.includes(b.i))-Number(ex.includes(a.i))||Math.abs(b.point.change)-Math.abs(a.point.change))
 for(const {i,point} of keys){
  if(picked&&!point.labels.includes(picked))continue
  const type=picked||types.find(t=>point.labels.includes(t)),px=x(i),py=y(a[i])
  if(dots.some(p=>Math.abs(p.px-px)<17&&Math.abs(p.py-py)<17))continue
  if(ex.some(j=>i!==j&&Math.abs(px-clamp(x(j),L+30,R-32))<42&&Math.abs(py-y(a[j])-(j===ex[0]?-25:25))<15))continue
  dots.push({px,py})
  marks+=`<button type="button" class="turnDot kind${types.indexOf(type)}" data-mark="${lo+i}" aria-label="${point.date} ${point.labels.join(' ')} ${pct(point.change)} 联动复盘" style="left:${px}px;top:${py}px"><i></i></button>`
 }
 const candidates=data.map(([d],i)=>({i,e:lookup.get(d)?.find(e=>inRegion(e)&&!hidden.has(e.category))})).filter(o=>o.e)
 if(show&&!picked)for(let {i,e} of candidates.sort((a,b)=>b.e.weight-a.e.weight)){
  let px=x(i),py=y(a[i])
  if(px<L+13||px>R-20||ex.some(j=>Math.abs(px-x(j))<38)||used.some(j=>Math.abs(px-j)<(small?52:83)))continue
  let [ic,color]=cats[e.category],cy=py-53
  if(cy<17||a.some((v,j)=>Math.abs(x(j)-px)<16&&y(v)<cy+17))cy=py+50
  if(cy>B-5||a.some((v,j)=>Math.abs(x(j)-px)<16&&Math.abs(y(v)-cy)<16))continue
  if(dots.some(p=>Math.abs(p.px-px)<23&&Math.abs(p.py-cy)<23))continue
  used.push(px)
  html+=`<path d="M${px} ${py}V${cy}" stroke="${color}" stroke-dasharray="3 3"/><circle cx="${px}" cy="${py}" r="4.5" fill="${color}" stroke="var(--card)" stroke-width="2"/>`
  marks+=`<button type="button" class="marker" data-mark="${lo+i}" title="${esc(e.title)}" style="left:${px}px;top:${cy}px;--color:${color}">${icon(ic,16)}</button>`
 }
 html+=`<circle cx="${xx}" cy="${yy}" r="10" fill="var(--gold)" opacity=".18"/><circle cx="${xx}" cy="${yy}" r="5" fill="var(--gold)" stroke="var(--card)" stroke-width="2"/><g id="hover"></g>`
 set('graph',html);set('marks',marks)
 let k=100/(rows.length-1)
 set('navigator',mini(rows,'navgrad','#bea16d',W,42)+`<div class="selection" style="left:${lo*k}%;width:${(hi-lo)*k}%"><i class="handle" data-side="lo">Ⅱ</i><i class="handle" data-side="hi">Ⅱ</i></div>`)
}
function hit(e){let m=e.target.closest('[data-mark]');return m?+m.dataset.mark:clamp(lo+Math.round((e.clientX-$('chart').getBoundingClientRect().left-geom.L)/(geom.R-geom.L)*(hi-lo)),lo,hi)}
function showTip(i){
 let [d,v]=rows[i],x=geom.x(i-lo),y=geom.y(v),t=$('tip'),events=lookup.get(d)?.filter(e=>inRegion(e)&&!hidden.has(e.category))
 set('hover',`<path d="M${x} 12V${$('chart').clientHeight-32}" stroke="var(--dim)" stroke-dasharray="3 3"/><circle cx="${x}" cy="${y}" r="4" fill="var(--gold)"/>`)
 t.style.left=(x+195>$('chart').clientWidth?Math.max(0,x-195):x+13)+'px';t.style.top=Math.max(0,Math.min(y-55,$('chart').clientHeight-135))+'px';t.hidden=false
 const point=pointMap.get(d),chain=point&&linked(d)[0]
 t.innerHTML=`<small>${d}</small><br><strong>${fmt(v)}</strong> <span class="${cls(move(rows,i))}">${pct(move(rows,i))}</span>`+(point?`<p>${point.labels.join(" · ")}　${chain?.paths?.length||0} 条路径</p><p>${esc(chain?.title||"联动复盘")}</p>`:events?.length?`<p>${esc(events[0].title.slice(0,34))}</p>`:'')
}
const chartEl=$('chart'),chartTouches=new Map()
chartEl.onpointerdown=e=>{
 if(e.pointerType!=='touch')return
 chartEl.setPointerCapture(e.pointerId)
 chartTouches.set(e.pointerId,{x:e.clientX,y:e.clientY})
 if(chartTouches.size===1)chartDrag={mode:'pan',startX:e.clientX,startY:e.clientY,lo,hi,width:hi-lo,moved:false}
 else if(chartTouches.size===2){
  const pts=[...chartTouches.values()],rect=chartEl.getBoundingClientRect()
  const centerX=(pts[0].x+pts[1].x)/2,distance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y)
  chartDrag={mode:'pinch',distance,center:clamp((centerX-rect.left-geom.L)/(geom.R-geom.L),0,1),lo,hi,width:hi-lo,moved:true}
 }
}
chartEl.onpointermove=e=>{
 if(chartTouches.has(e.pointerId))chartTouches.set(e.pointerId,{x:e.clientX,y:e.clientY})
 if(chartDrag){
  if(chartDrag.mode==='pinch'&&chartTouches.size>=2){
   const pts=[...chartTouches.values()],distance=Math.max(30,Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y))
   const width=clamp(Math.round(chartDrag.width*chartDrag.distance/distance),8,rows.length-1)
   const center=chartDrag.lo+chartDrag.center*chartDrag.width
   lo=clamp(Math.round(center-chartDrag.center*width),0,rows.length-1-width);hi=lo+width
  }else if(chartDrag.mode==='pan'){
   const dx=e.clientX-chartDrag.startX,dy=e.clientY-chartDrag.startY
   if(Math.abs(dx)>7&&Math.abs(dx)>Math.abs(dy)*1.15)chartDrag.moved=true
   if(chartDrag.moved){
    const width=chartDrag.width,delta=Math.round(dx/Math.max(1,geom.R-geom.L)*width)
    lo=clamp(chartDrag.lo-delta,0,rows.length-1-width);hi=lo+width
   }
  }
  if(chartDrag.moved){idx=clamp(idx,lo,hi);selectedRange=0;graph()}
  return
 }
 if(e.pointerType==='touch')return
 showTip(hit(e))
}
function endChartTouch(e){
 if(!chartTouches.has(e.pointerId))return
 chartTouches.delete(e.pointerId)
 if(!chartDrag)return
 if(chartTouches.size===1){
  const rest=[...chartTouches.values()][0]
  chartDrag={mode:'pan',startX:rest.x,startY:rest.y,lo,hi,width:hi-lo,moved:true}
  return
 }
 if(!chartTouches.size){
  suppressChartClick=chartDrag.moved
  chartDrag=null;selectedRange=0;render()
  setTimeout(()=>suppressChartClick=false,350)
 }
}
chartEl.onpointerup=endChartTouch
chartEl.onpointercancel=endChartTouch
$('chart').onpointerleave=()=>{if(!chartDrag){$('tip').hidden=true;set('hover','')}}
$('chart').onclick=e=>{
 if(suppressChartClick){suppressChartClick=false;return}
 let i=hit(e),marker=e.target.closest('[data-mark]')
 showTip(i);go(i)
 if(marker?.classList.contains('marker'))detail(lookup.get(current()).find(e=>inRegion(e)&&!hidden.has(e.category)))
 else if(marker||pointMap.has(current()))inspect()
}
const nav=$('navigator')
nav.onpointerdown=e=>{
 let at=(e.clientX-nav.getBoundingClientRect().left)/nav.clientWidth*(rows.length-1),width=hi-lo
 drag={at,lo,hi,side:e.target.dataset.side};nav.setPointerCapture(e.pointerId)
 if(!drag.side&&!e.target.closest('.selection')){drag.lo=clamp(Math.round(at-width/2),0,rows.length-width-1);drag.hi=drag.lo+width;nav.onpointermove(e)}
}
nav.onpointermove=e=>{
 if(!drag)return
 let delta=Math.round((e.clientX-nav.getBoundingClientRect().left)/nav.clientWidth*(rows.length-1)-drag.at)
 if(drag.side==='lo')lo=clamp(drag.lo+delta,0,hi-6)
 else if(drag.side==='hi')hi=clamp(drag.hi+delta,lo+6,rows.length-1)
 else {lo=clamp(drag.lo+delta,0,rows.length-1-(drag.hi-drag.lo));hi=lo+drag.hi-drag.lo}
 idx=clamp(idx,lo,hi);selectedRange=0;graph()
}
nav.onlostpointercapture=()=>{drag=null;render()}

function bubble(ic,color){return `<i class="bubble" style="--color:${color}">${icon(ic)}</i>`}
function story(e){
 let [ic,color]=cats[e.category]
 return `<button class="story" data-event="${esc(e.id)}" style="--color:${color}">${bubble(ic,color)}<span class="storymain"><span class="metadata">${e.date.replaceAll('-','.')}<em>${e.category}</em> ${e.region}</span><strong>${esc(e.title)}</strong><span class="desc">${esc(e.summary)}</span></span></button>`
}
const empty='<div class="empty">该范围内暂无事件</div>'
function timeline(){
 feature()
 set('regions',['全部','国际','国内'].map(c=>`<button data-region="${c}" class="${on(region===c)}">${c}</button>`).join(''))
 let date=current(),win=+$('window').value
 visible=db.events.filter(e=>inRegion(e)&&Math.abs(diff(e.date,date))<=win).sort((a,b)=>b.date.localeCompare(a.date))
 let past=visible.filter(e=>e.date<=date&&e.weight>15)
 let future=visible.filter(e=>e.date>date&&e.weight>15).sort((a,b)=>a.date.localeCompare(b.date))
 let reports=visible.filter(e=>e.weight<=15)
 if(!past.some(e=>e.date===date)&&reports[0]?.date===date)past.unshift(reports.shift())
 const section=(a,title)=>a.length?('<div class="metadata divider">'+title+'</div>'+a.map(story).join('')):''
 set('stories',past.map(story).join('')+section(future,'后续进展')+section(reports,'金市分析索引')||empty)
 $('stories').scrollTop=0
}
function detail(e,quote=false){
 if(e.arc&&!quote)return openStory(e.id)
 const parent=linked().find(c=>c.steps.some(s=>s.eventId===e.id))||db.chains.find(c=>c.steps.some(s=>s.eventId===e.id))
 let i=closest(e.date)
 let m=[-3,0,3].map(j=>{
  let a=rows[i+j]
  return `<div><small>${j===0?'对应交易日':j<0?'前 3 个交易日':'后 3 个交易日'}</small><h3>${a?fmt(a[1]):'—'}</h3>${a?.[0]||''}</div>`
 }).join('')
 dialog('事件详情',`<small>${e.date}　${e.region} · ${e.category}</small><h3>${esc(e.title)}</h3><p>${esc(e.summary)}</p>
 <button class="outline compareLink" data-analog="${esc(e.id)}">对比相似事件 ${icon('layers',15)}</button>
 <a class="textlink" target="_blank" rel="noopener noreferrer" href="${esc(e.url)}">${esc(e.source)}${e.time?' · 来源网站':''} ${icon('external',15)}</a>
 <p>${e.time?'数据发布于 '+esc(e.time)+(e.id.startsWith('tv-')?' · TradingView 经济日历':''):''}${e.agent?'录入方 '+esc(e.agent):''}</p>
 ${e.arc?`<button class="textlink" data-story="${esc(e.id)}">回到事件脉络 · ${esc(e.arc)} →</button>`:""}
 ${parent?'<button class="outline" data-context="'+parent.id+'">查看事件链 · '+esc(parent.title)+'</button><br>':''}<b>${markets[symbol][0]} · 收盘价</b><div class="split">${m}</div>
 <div class="row"><button class="primary" data-date="${e.date}">定位到走势图 ${icon('arrow',16)}</button><button class="outline" data-action="archive">事件档案</button></div>`)
}
function archive(linked=false){
 let list=linked?visible:[...db.events].sort((a,b)=>b.date.localeCompare(a.date))
 dialog(linked?'关联事件 · '+current():'事件档案',`<div class="row filters"><input id="query" placeholder="搜索关键词、来源或 YYYY-MM-DD"><select id="reg"><option value="">全部地区</option><option>国内</option><option>国际</option></select><select id="cat"><option value="">全部类别</option>${Object.keys(cats).map(k=>`<option>${k}</option>`).join('')}</select></div><p id="total"></p><div id="results"></div>`)
 let limit=50
 function search(){
  let q=$('query').value.trim().toLowerCase()
  let a=list.filter(e=>(!$('reg').value||$('reg').value===e.region)&&(!$('cat').value||$('cat').value===e.category)&&[e.date,e.source,e.title,e.summary,e.category].join(' ').toLowerCase().includes(q))
  set('total',`共 ${a.length} 条记录`+(/^\d{4}-\d\d-\d\d$/.test(q)?`<button class="textlink" data-date="${q}">查看该日行情</button>`:''))
  set('results',a.slice(0,limit).map(story).join('')||empty)
  if(a.length>limit){$('results').insertAdjacentHTML('beforeend','<button class="textlink" id="loadmore">加载更多</button>');$('loadmore').onclick=()=>{limit+=50;search()}}
 }
 for(let id of ['reg','cat','query'])$(id).oninput=()=>{limit=50;search();$('results').scrollTop=0}
 search();$('query').focus()
}
function related(){
 $('asof').textContent=current()+'  ·  近 30 个交易日'
 set('markets',[symbol==='GC'?'SH':'GC','DX','TN','SI'].map(s=>{
  let [name,unit,ic,color,n]=markets[s],r=db.series[s],i=r.findLastIndex(a=>a[0]<=current())
  if(i<0)return `<div class="panel market">${name} · 暂无报价</div>`
  let [d,v]=r[i],delta=move(r,i)
  return `<button class="panel market" data-market="${s}" title="${d} · ${esc(r[i][2])}"><span class="marketname">${bubble(ic,color)}${name}<small>${unit}</small></span><span class="split"><span><strong>${fmt(v,n)}${s==='TN'?'%':''}</strong><span class="change ${cls(delta)}">${i?pct(delta):'—'}${d!==current()?' · '+d.slice(5):''}</span></span>${mini(r.slice(Math.max(0,i-29),i+1),'spark'+s,color)}</span></button>`
 }).join(''))
}
function market(s){
 let [name,unit,,color,n]=markets[s],r=db.series[s].filter(a=>a[0]<=current()),last=r.at(-1)
 dialog(name,`<small>${last[0]} · ${unit} · ${esc(last[2])}</small><h3>${fmt(last[1],n)}${s==='TN'?'%':''}　${pct(move(r,r.length-1))}</h3><div style="margin:22px 0">${mini(r.slice(-90),'detailgrad',color,510,145).replace('class="spark"','style="width:100%;height:145px"')}</div><p>近 90 个交易日 · ${r.at(-90)?.[0]||r[0][0]} — ${last[0]}</p>${['GC','SH'].includes(s)?`<button data-symbol="${s}" class="primary">设为主图</button>`:''}`)
}
function review(){
 let a=rows.slice(lo,hi+1).map(([d,v],j)=>({i:j+lo,d,v,p:move(rows,j+lo)}))
 let byV=[...a].sort((a,b)=>b.v-a.v),byP=a.filter(t=>t.i).sort((a,b)=>b.p-a.p)
 $('scope').textContent=rows[lo][0]+' — '+rows[hi][0]
 const ret=(rows[hi][1]/rows[lo][1]-1)*100
 set('return','区间涨跌 <b class="'+cls(ret)+'">'+pct(ret)+'</b>')
 set('extremes',[byV[0],byV.at(-1),byP.find(t=>t.p>0),byP.findLast(t=>t.p<0)].map((t,i)=>{
 let label=['收盘高点','收盘低点','最大单日涨幅','最大单日跌幅'][i]
 return t?`<button data-date="${t.d}">${label}<strong class="${i>1?cls(t.p):''}">${i>1?pct(t.p):fmt(t.v)}</strong><small>${t.d}</small></button>`:`<button disabled>${label}<strong>—</strong></button>`
 }).join(''))
 let items=byP.sort((a,b)=>Math.abs(b.p)-Math.abs(a.p)).slice(0,5)
 set('reviewlist',items.map(t=>{
  let events=db.events.filter(e=>Math.abs(diff(e.date,t.d))<=3)
  const score=e=>e.weight-18*Math.abs(diff(t.d,e.date))
  let near=linked(t.d)[0]||events.sort((a,b)=>score(b)-score(a))[0]
  return `<button class="line" data-date="${t.d}"><span>${t.d}</span><b class="pct ${cls(t.p)}">${pct(t.p)}</b><small>±3 天 · ${events.length} 条</small><span class="eventtitle">${near?esc(near.title):'暂无周边记录'}</span>${icon('right',15)}</button>`
 }).join(''))
}
function direction(p){return p>.3?'涨':p<-.3?'跌':'平'}
function lab(){
 $('dbstats').textContent=db.events.length.toLocaleString()+' 条事件 · '+db.chains.length+' 条事件链'
 $('lab').textContent='国际金价更新至 '+db.series.GC.at(-1)[0]+'。检查遗漏的关键点，将政策、执行和意外变化分开记录。'
}
async function keys(secret=''){
 let data=await request('keys')
 dialog('管理 API 密钥',`<form class="row" id="newkey"><input placeholder="应用名称，如 Dot" maxlength="40" required id="name"><button class="primary">创建密钥</button></form>
 <p>密钥可写入行情、事件和传导链。请仅交给可信应用。</p>${secret?`<b>密钥仅显示一次，请立即保存</b><code class="secret">${secret}</code><p><button class="textlink" id="copy">复制密钥</button></p>`:''}<div id="msg"></div>`+data.map(k=>`<div class="line"><span>${esc(k.name)}</span><span>${k.created.slice(0,10)}</span><button data-revoke="${k.id}">撤销</button></div>`).join(''))
 if(secret)$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(secret);$('copy').textContent='已复制'}catch{$('copy').textContent='请选中上方密钥复制'}}
 $('newkey').onsubmit=async e=>{e.preventDefault();try{let {key}=await request('keys',{name:$('name').value.trim()});keys(key)}catch(err){$('msg').textContent=err.message}}
}
function sources(){
 dialog('数据来源与统计口径',`<p>主图使用交易日收盘价。选择无报价日时定位到前一条报价，早于首日则使用首日。涨跌幅相对上一条报价，红涨绿跌。联动市场按各自交易日取值。</p>
 <a class="textlink" href="https://finance.yahoo.com/quote/GC%3DF/history/" target="_blank">Yahoo Finance ${icon('external',14)}</a><p>国际黄金 GC=F 与白银 SI=F 为 COMEX 期货序列，换月可能产生价差。美元指数 DX-Y.NYB，美国十年期国债收益率 ^TNX，美元兑人民币 CNY=X。</p>
 <a class="textlink" href="https://www.sge.com.cn/sjzx/jzj" target="_blank">上海黄金交易所 ${icon('external',14)}</a><p>上海金采用午盘基准价，单位为人民币元/克。</p>
 <a class="textlink" href="https://www.tradingview.com/economic-calendar/" target="_blank">TradingView 经济日历 ${icon('external',14)}</a><p>中美经济数据按 UTC 发布日期记录，原始数值可能修订。事件链展示阶段背景、同期观点与后续进展。按当地交易日对照，发布时刻晚于收盘时请看下一个交易日。图标优先显示重要事件。市场解读为同期观点。</p>
 <p>本地历史库截至 ${db.series.GC.at(-1)[0]}（国际黄金）。刷新按钮重新读取本地库。新增数据通过开放接口写入。</p>`)
}
const actions={
 archive:()=>archive(),allEvents:sequence,close:()=>$('modal').close(),
 events:()=>{show=!show;render()},expand:()=>$('plot').classList.toggle('enlarged'),
 theme:()=>theme(localStorage.theme!=='dark'),refresh:async()=>{await load();notice('已重新读取本地历史库')},
 symbol:()=>dialog('选择黄金市场',['GC','SH'].map(s=>`<button data-symbol="${s}" class="line"><span>${markets[s][0]}</span><span>${s==='GC'?'COMEX 期货 · 美元/盎司':'午盘基准 · 元/克'}</span>${icon('right')}</button>`).join('')),
 sources,keys,practice,library,work
}
document.addEventListener('click',async e=>{
 if(e.target===$('modal')){let r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close()}
 let b=e.target.closest('button')
 if(!b)return
 let d=b.dataset
 try{
 if(d.action)await actions[d.action]()
 if(d.analog!==undefined||d.analyseday!==undefined){
  $('modal').close();$('replay').close();$('plot').classList.remove('enlarged')
  if(d.analog)compare.fromEvent(d.analog,symbol)
  else if(d.analyseday)compare.fromDate(current(),symbol)
  else compare.market(symbol)
  if(location.hash!=='#compare')location.hash='compare'
  else $('compare').scrollIntoView()
 }
 if(d.pick!==undefined){picked=d.pick===picked?'':d.pick;graph()}
 if('inspect'in d)inspect()
 if(d.step)go(idx+Number(d.step))
 if(d.range)range(+d.range)
 if(d.zoom)zoomChart(d.zoom)
 if(d.region){region=d.region;timeline();graph()}
 if(d.cat){if(!show){show=true;hidden.clear()}else if(hidden.has(d.cat))hidden.delete(d.cat);else hidden.add(d.cat);render()}
 if(d.story)openStory(d.story)
 if(d.event)detail(db.events.find(a=>a.id===d.event))
 if(d.date){
  if($('overview').hidden)location.hash='overview'
  const reviewClick=b.closest('#review')
  region='全部'
  if(+$('window').value<3)$('window').value='3'
  byDate(d.date)
  if(reviewClick)inspect()
 }
 if(d.market)market(d.market)
 if(d.trace)trace(d.trace)
 if(d.context){
  const c=db.chains.find(x=>x.id===d.context)
  if(!linked().includes(c)){
   const point=pickPoint(c)
   if(!point){notice('该事件链暂无对应的交易日');return}
   symbol=point.symbol;init(point.date)
  }
  trace(c.id)
 }
 if(d.filter)trace(d.id,d.filter)
 if(d.visit)byDate(d.visit)
 if(d.jump){
  if($('overview').hidden)location.hash='overview'
  region='全部'
  if(d.s!==symbol){symbol=d.s;init(d.jump)}
  byDate(d.jump)
  if(b.classList.contains('point'))inspect()
  else if(d.id)trace(d.id)
 }
 if(d.symbol){$('replay').close();$('modal').close();let day=current();symbol=d.symbol;init(day)}
 if(d.revoke){
  if(b.textContent==='撤销'){b.textContent='确认撤销';return}
  await request('revoke',{id:+d.revoke});keys()
 }
 }catch(err){if($('modal').open)dialog('操作失败',esc(err.message));else notice(err.message)}
})
$('day').onchange=e=>{if(e.target.value)byDate(e.target.value,false)}
$('window').onchange=timeline
document.onkeydown=e=>{
 if($('modal').open||$('replay').open||e.target.matches('input,select')||!$('predict').hidden)return
 if(e.key==='Escape')$('plot').classList.remove('enlarged')
 if(e.key==='/'){e.preventDefault();archive()}
 if(['ArrowLeft','ArrowRight'].includes(e.key))go(idx+(e.key==='ArrowLeft'?-1:1))
}
function navState(){
 let hash=location.hash||(location.search.match(/[?&](event|topic|thread|action|actor|year|recordType)=/)?'#database':'#overview')
 if(db?.site&&hash==='#open')hash='#overview'
 if(hash.startsWith('#predict/'))hash='#predict'
 $('database').hidden=hash!=='#database'||!db
 $('predict').hidden=hash!=='#predict'||!db
 $('overview').hidden=['#database','#predict'].includes(hash)&&!!db
 if(hash==='#predict'&&db){
  $('predict').pfRoute?.()
  window.scrollTo({top:0,behavior:'instant'})
 }
 if(db&&!$('overview').hidden)requestAnimationFrame(()=>{graph();if(['#review','#open','#compare'].includes(hash))document.querySelector(hash).scrollIntoView()})
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash===(['#database','#predict'].includes(hash)?hash:'#overview')))
}
window.onhashchange=navState
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i,i.closest('h2')?21:i.closest('.tools')?19:16))
theme(localStorage.theme==='dark');navState()
load().then(()=>{
 new ResizeObserver(graph).observe($('chart'))
 const q=new URLSearchParams(location.search),date=q.get('date')
 if(date&&/^\d{4}-\d\d-\d\d$/.test(date)){
  symbol=q.get('symbol')==='SH'?'SH':'GC'
  init(date)
  if(q.get('view')==='impact')inspect()
  if(q.get('view')==='chain'&&linked().length)trace(linked()[0].id)
 }
 if(q.get('view')==='points')library()
 if(['#open','#review','#compare'].includes(location.hash))document.querySelector(location.hash).scrollIntoView()
}).catch(e=>{$('loading').hidden=false;$('loading').textContent='加载失败 · '+e.message;console.error(e)})
function practice(){
 let pool=rows.map((r,i)=>i).filter(i=>i>30&&i<rows.length-1&&lookup.get(rows[i][0])?.some(e=>e.time&&e.weight>=70))
 let i=pool[Math.floor(Math.random()*pool.length)],date=rows[i][0]
 let events=db.events.filter(e=>e.time&&Date.parse(e.time)<=Date.parse(date+(symbol==='SH'?'T07:00Z':'T23:00Z'))&&diff(date,e.date)<=4).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3)
 dialog('历史练习 · '+markets[symbol][0],`<div class="split"><strong>${date} 收盘　${fmt(rows[i][1])}</strong><small>此前 30 个交易日</small></div>
 ${mini(rows.slice(i-29,i+1),'exercise','#e0a329',500,110).replace('class="spark"','style="width:100%;height:110px"')}
 ${events.map(e=>`<div class="line"><span>${e.date}</span><span>${esc(e.title)}</span></div>`).join('')}
 <div id="answer"><p>本次练习以次日收盘价的涨跌方向为准，涨跌幅在 ±0.3% 以内计为平。</p>
 <div class="row">${['涨','平','跌'].map(k=>`<button class="outline" data-guess="${k}">${k}</button>`).join('')}</div></div>`)
 document.querySelectorAll('[data-guess]').forEach(b=>b.onclick=()=>{
  let p=move(rows,i+1),actual=direction(p),match=b.dataset.guess===actual,d=rows[i+1][0]
  set('answer',`<h3>${match?'判断正确':'你选了「'+b.dataset.guess+'」'}，实际为「${actual}」</h3><p>${d} 收盘 ${fmt(rows[i+1][1])}　<b class="${cls(p)}">${pct(p)}</b></p>
  <div class="row"><button data-date="${d}" class="primary">回看当日事件</button><button class="outline" data-action="practice">再试一次</button></div>`)
 })
}

function sequence(){
 const date=current(),win=+$('window').value
 let sections=[]
 for(let k=-win;k<=win;k++){
  let d=new Date(Date.parse(date)+k*86400000).toISOString().slice(0,10)
  let events=(lookup.get(d)||[]).filter(inRegion)
  let price=rows.findIndex(r=>r[0]===d)
  if(price===-1&&!events.length)continue
  const delta=s=>{
   let r=db.series[s],i=r.findIndex(a=>a[0]===d)
   if(i<=0)return '—'
   let v=s==='TN'?(r[i][1]-r[i-1][1])*100:move(r,i)
   return `<b class="${cls(v)}">${s==='TN'?sign(v)+' bp':pct(v)}</b>`
  }
  sections.push(`<section class="chain ${!k?'focus':''}">
  <div class="split"><b>${d}${!k?' · 所选日':''}</b>${price===-1?'无报价':`<button data-date="${d}">${fmt(rows[price][1])} ${delta(symbol)} ${icon('right',15)}</button>`}</div>
  <div class="row">美元指数 ${delta('DX')}　十年美债 ${delta('TN')}</div>
  ${events.map(e=>`<button class="chainitem" data-event="${esc(e.id)}"><b style="color:${cats[e.category][1]}">${e.region}</b> ${esc(e.title)}</button>`).join('')||'<small>暂无当日事件</small>'}
  </section>`)
 }
 dialog('逐日复盘 · '+markets[symbol][0],`<small>${region} · ${visible.length} 条事件 · 美债收益率变动以基点计</small><div id="sequence">${sections.join('')}</div>`)
 let focus=$('sequence').querySelector('.focus')
 $('sequence').scrollTop=Math.max(0,focus.offsetTop-$('sequence').offsetTop-130)
}

// Only persisted editorial links are shown as a chain.
function linked(date=current(),s=symbol){
 return db.chains.filter(c=>c.from<=date&&date<=c.to&&(!c.symbol||c.symbol===s))
}
function feature(){
 const c=linked()[0],key=pointMap.get(current())
 set('feature',c?`<button class="feature" data-inspect><span class="metadata">${icon('link',15)} ${esc(c.topic)} · ${c.paths?.length?c.paths.length+" 条路径":c.steps.length+" 个节点"}　${key?.labels.join(' / ')||'联动复盘'}</span><strong>${esc(c.title)} ${icon('right',16)}</strong><span class="brief">${esc(c.highlights?.find(h=>h.date===current())?.note||c.summary)}</span></button>`:'')
}
function at(s,d){
 let r=db.series[s],i=r.findIndex(a=>a[0]===d)
 if(i<1)return '—'
 let v=s==='TN'?(r[i][1]-r[i-1][1])*100:move(r,i)
 return `<b class="${cls(v)}">${s==='TN'?sign(v)+' bp':pct(v)}</b>`
}
function pickPoint(c){
 for(const s of c.symbol?[c.symbol]:[symbol,symbol==='GC'?'SH':'GC']){
  const p=db.points.find(p=>p.symbol===s&&p.chains.includes(c.id))
  if(p)return p
  const row=db.series[s].find(a=>a[0]>=c.from&&a[0]<=c.to)
  if(row)return {symbol:s,date:row[0]}
 }
}
function relatedChains(c){
 const links=db.chains.filter(x=>x!==c&&x.steps.some(s=>c.steps.some(t=>t.eventId===s.eventId))).sort((x,y)=>x.from.localeCompare(y.from))
 const items=links.map(x=>{
  const p=pickPoint(x)
  if(!p)return ''
  const titles=x.steps.filter(s=>c.steps.some(t=>s.eventId===t.eventId)).map(s=>db.events.find(e=>e.id===s.eventId)?.title)
  return `<button class="related" data-jump="${p.date}" data-s="${p.symbol}" data-id="${x.id}"><span>${x.from}　${esc(x.title)}<small>共同事件　${esc(titles.join('、'))}</small></span>${icon('right',16)}</button>`
 }).join('')
 return items?'<h3>沿同一事件继续复盘</h3>'+items:''
}
function phaseDates(c){
 const list=db.points.filter(p=>p.symbol===symbol&&p.chains.includes(c.id))
 if(list.length<2)return ''
 return '<div class="phaseDays"><small>本段关键日</small>'+list.map(p=>`<button class="${on(p.date===current())}" data-jump="${p.date}" data-s="${p.symbol}" data-id="${c.id}">${p.date.slice(5)} <b class="${cls(p.change)}">${pct(p.change)}</b></button>`).join('')+'</div>'
}
function forwardReturns(date){
 const body=['GC','SH'].map(s=>{
  const a=db.series[s],i=a.findIndex(row=>row[0]===date)
  const cells=[1,3,5].map(n=>{
   if(i<0||!a[i+n])return '<span>—</span>'
   const change=(a[i+n][1]/a[i][1]-1)*100
   return '<span><b class="'+cls(change)+'">'+pct(change)+'</b><small>'+a[i+n][0].slice(5)+'</small></span>'
  })
  return '<span>'+markets[s][0]+'</span>'+cells.join('')
 })
 return '<details class="forward"><summary>查看两市随后 1、3、5 个交易日的累计涨跌</summary><div><small>以所选日为基准</small><small>后 1 日</small><small>后 3 日</small><small>后 5 日</small>'+body.join('')+'</div></details>'
}
function trace(id,filter='全部'){
 const c=db.chains.find(a=>a.id===id)
 if(!c)return
 let date=current(),key=db.points.find(p=>p.date===date&&p.symbol===symbol)
 const focal=c.highlights?.find(h=>h.date===date)
 const cards=c.steps.map(s=>({...s,e:db.events.find(e=>e.id===s.eventId)})).filter(s=>s.e&&(filter==='全部'||s.track===filter))
 const all=linked()
 const value=(s,label)=>`<div><small>${label}</small>${at(s,date)}</div>`
 const top=`<div class="split lead"><span>${esc(c.topic)}　·　${c.from} 至 ${c.to}</span><span>${esc(c.agent||'金迹研究库')} · v${c.version}</span></div>
 <h3 class="headline">${esc(c.title)}</h3><p class="overview">${esc(c.summary)}</p>
 <div class="facts"><div><small>${date}　${key?.labels.join(' / ')||'所选日'}</small><strong>${markets[symbol][0]}　${fmt(rows[idx][1])}　${at(symbol,date)}</strong></div>${value(symbol==='GC'?'SH':'GC',symbol==='GC'?'上海金':'国际金价')}${value('DX','美元指数')}${value('TN','十年美债')}${value('FX','美元兑人民币')}</div>
 ${focal?`<div class="focal"><b>关键日解读</b>${esc(focal.note)}</div>`:""}
 ${phaseDates(c)}${forwardReturns(date)}
 <div class="split tracebar"><div class="row">${['全部','国际','国内'].map(a=>`<button data-filter="${a}" data-id="${id}" class="${on(a===filter)}">${a}</button>`).join('')}</div><small>同日行情 · 各市场按当地交易日</small></div>`
 let items='',prev=''
 for(let {stage,track,note,e} of cards){
  const after=e.date>date,active=e.date===date
  let heading=active?'所选日':after?'后续进展':'此前脉络'
  if(prev!==heading)items+=`<div class="divider metadata">${heading}</div>`
  prev=heading
  let group=['突发事件','预期转向'].includes(stage)?'shock':['按期执行','政策发布'].includes(stage)?'plan':stage==='市场反应'?'reaction':'context'
  let time=e.time?new Date(Date.parse(e.time)+28800000).toISOString().slice(0,16).replace('T',' '):''
  let late=symbol==='SH'&&time&&time>date+' 15:00'&&active
  items+=`<article class="node ${group} ${active?'isday':''}"><div class="rail"><b>${e.date.slice(5).replace('-',' / ')}</b><small>${e.date.slice(0,4)}</small></div>
  <div class="nodebody"><div class="row"><span class="stage">${stage}</span>${focal?.eventIds.includes(e.id)?'<b class="keytag">关键节点</b>':''}<small>${track}${time?' · 北京时间 '+time:''}${late?' · 午盘后':''}</small></div>
  <h4>${esc(e.title)}</h4><p>${esc(note===e.title?e.summary:note)}</p>
  <div class="nodefoot"><a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.source)} ${icon('external',12)}</a>
  <span>国际 ${at('GC',e.date)}　上海 ${at('SH',e.date)}</span>
  <button class="textlink" data-visit="${e.date}">看行情 ${icon('arrow',13)}</button></div></div></article>`
 }
 dialog('事件传导链',`<div id="trace">${all.length>1?'<div class="row switches">'+all.map(a=>`<button data-trace="${a.id}" class="${on(id===a.id)}">${esc(a.title)}</button>`).join('')+'</div>':''}${top}${items||empty}${relatedChains(c)}
 <div class="split"><button class="primary" data-inspect>联动复盘</button><button class="outline" data-action="library">三年关键点</button><button class="outline" data-action="allEvents">逐日行情对照 ${icon('arrow',14)}</button></div></div>`)
}
function library(){
 dialog('三年关键点',`<div class="row filters"><select id="instrumentFilter"><option value="GC">国际金价</option><option value="SH">上海金</option></select><select id="labelFilter"><option value="">全部波动</option>${['大涨','大跌','阶段高点','阶段低点'].map(v=>`<option>${v}</option>`).join('')}</select>
 <select id="topicFilter"><option value="">全部主题</option>${[...new Set(db.chains.map(c=>c.topic))].map(t=>`<option>${esc(t)}</option>`).join('')}</select><select id="sortFilter"><option>日期倒序</option><option>幅度优先</option></select></div>
 <p>单日涨跌幅达到 2%，或收盘价为前后各 10 个交易日内的高点、低点。</p><small id="count"></small><div id="pointlist"></div>`)
 $('instrumentFilter').value=symbol
 $('labelFilter').value=picked
 function update(){
  let s=$('instrumentFilter').value,label=$('labelFilter').value,t=$('topicFilter').value
  let matches=db.points.filter(p=>p.symbol===s&&(!label||p.labels.includes(label))).map(p=>({...p,c:linked(p.date,s).find(c=>!t||c.topic===t)})).filter(p=>!t||p.c)
  matches.sort((a,b)=>$('sortFilter').value==='日期倒序'?b.date.localeCompare(a.date):Math.abs(b.change)-Math.abs(a.change))
  $('count').textContent=matches.length+' 个交易日 · '+matches.filter(p=>p.c).length+' 个已关联'
  set('pointlist',matches.map(p=>`<button class="point" data-jump="${p.date}" data-s="${s}" data-id="${p.c?.id||''}"><span>${p.date}<small>${p.labels.join(' · ')}</small></span><b class="${cls(p.change)}">${pct(p.change)}</b><span>${esc(p.c?.title||'查看同期行情')}<small>${p.c?esc(p.c.topic)+' · '+p.c.steps.length+' 个节点':'待补链'}</small></span>${icon('right',14)}</button>`).join('')||empty)
 }
 for(let el of document.querySelectorAll('#content select'))el.onchange=update
 update()
}
async function work(){
 const w=await request('v1/work')
 dialog('每日资料维护',`<h3>各品种最近记录</h3><p>${Object.entries(w.latest).map(([k,d])=>markets[k][0]+'　'+d).join('<br>')}</p>
 <h3>三年关键点</h3><p>${w.coverage.map(a=>markets[a.symbol][0]+'　'+a.linked+' / '+a.total+' 已关联，'+a.annotated+' 个有解读，'+a.within3Days+' 个在前后 3 天有链节点').join('<br>')}</p><h3>待补资料 · ${w.pending.length}</h3>
 ${w.pending.map(p=>`<button class="line" data-jump="${p.date}" data-s="${p.symbol}">${markets[p.symbol][0]}　${p.date}　${p.reason}</button>`).join('')||'<p>已检查事件链、关键日解读和前后 3 天的节点。</p>'}<a class="textlink" href="./daily.md" target="_blank">打开每日更新指南 ${icon('external',14)}</a>`)
}


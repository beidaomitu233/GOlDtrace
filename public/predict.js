export async function mountPredictions({db,esc,fmt,pct,cls,icon,request,notice}){
 const root=document.getElementById('predict')
 const sign=n=>(n>0?'+':'')+fmt(n,1)
 const tone=v=>v==='涨'?'up':v==='跌'?'dn':''
 const stamp=t=>new Date(t).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'})
 const facts=f=>f.delta==null?'数据不足':f.key==='TN'?sign(f.delta)+' bp':pct(f.delta)
 const flag=v=>`<strong class="${tone(v)}">${v==='涨'?'↗ 涨':v==='跌'?'↘ 跌':'→ 平'}</strong>`
 let data=await request('v1/predictions'),filter='all',selected='',expanded='',limit=15,metric=-1,working=false
 let weekly=null
 try{weekly=await request('v1/weekly_model')}catch{}
let page='main',horizon=1
 const step=(r,n)=>r.outlook?.path[n-1]
 const mood=d=>d==='涨'?'偏涨':d==='跌'?'偏跌':'震荡'
 const toneFor=n=>n>0?'var(--red)':n<0?'var(--green)':'var(--dim)'
 function drawChart(r){
  const el=root.querySelector('.pfVisual')
  if(!el||!el.clientWidth)return
  const history=db.series.GC.filter(([date])=>date<=r.date).slice(-17)
  if(history.length<2)return
  const path=r.outlook?.path||[],w=el.clientWidth,h=el.clientHeight
  const small=w<515,left=small?4:10,right=w-(small?14:30),top=30,bottom=h-31
  const values=[...history.map(v=>v[1]),...path.flatMap(p=>[p.low,p.high,p.center]).filter(Number.isFinite),r.base]
  const lo=Math.min(...values),hi=Math.max(...values)
  const scale=(hi-lo)||1
  const y=v=>top+(bottom-top)*(hi-v)/scale
  const x=i=>left+i*(right-left)/(history.length-1+path.length)
  const f=n=>x(history.length-1+n)
  const hist=history.map((p,i)=>[x(i),y(p[1])])
  const points=ps=>'M'+ps.map(p=>p.join(',')).join('L')
  const start=[f(0),y(r.base)]
  const line=points(hist)
  const color=r.direction==='跌'?'var(--green)':r.direction==='涨'?'var(--red)':'#73819a'
  const p=step(r,horizon)
  const guide=[0,.33,.67,1].map(q=>`<path d="M${left} ${y(lo+q*scale)}H${right}" stroke="var(--line)" stroke-dasharray="4 5"/>`).join('')
  const band=path.length?points([start,...path.map(p=>[f(p.n),y(p.high)]),...path.slice().reverse().map(p=>[f(p.n),y(p.low)])])+'Z':''
  const median=points([start,...path.filter(p=>p.center!=null).map(p=>[f(p.n),y(p.center)])])
  const marks=[0,Math.floor(history.length/2),history.length-1]
  const at=[...new Set([values.indexOf(hi),values.indexOf(lo)])].filter(i=>i>=0&&i<history.length-2)
  el.innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="国际金价历史收盘价与五日情景区间">
   <defs><linearGradient id="pfFade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#e7ac35" stop-opacity=".24"/><stop offset="1" stop-color="#e7ac35" stop-opacity="0"/></linearGradient></defs>
   ${guide}<path d="${line}V${bottom}H${left}Z" fill="url(#pfFade)"/>
   <path d="${line}" fill="none" stroke="#dda22e" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
   ${marks.map(i=>`<text x="${x(i)}" y="${h-7}" text-anchor="${i?'middle':'start'}">${history[i][0].slice(5).replace('-','/')}</text>`).join('')}
   ${at.map(i=>`<text x="${Math.max(32,x(i))}" y="${hist[i][1]+(history[i][1]===hi?-12:17)}" text-anchor="middle">${fmt(history[i][1],1)}</text>`).join('')}
   ${p?`<path d="M${f(0)} 14V${bottom}" stroke="var(--dim)" stroke-dasharray="3 4"/>
    <path d="${band}" fill="${color}" opacity=".13"/>
    <path d="${median}" stroke="${color}" stroke-width="2.7" fill="none" stroke-dasharray="5 5" stroke-linecap="round"/>
    <path d="M${f(horizon)} ${y(p.low)}V${y(p.high)}" stroke="${color}" opacity=".6" stroke-width="1.6"/>
    ${[p.low,p.high].map(v=>`<path d="M${f(horizon)-5} ${y(v)}h10" stroke="${color}" stroke-width="1.6"/>`).join('')}
    ${path.map(m=>`<g>${m.center==null?'':`<circle cx="${f(m.n)}" cy="${y(m.center)}" r="${m.n===horizon?5:2.5}" fill="${color}" stroke="var(--card)" stroke-width="1.5"/>`}
     <rect data-horizon="${m.n}" x="${f(m.n)-.5*(f(1)-f(0))}" y="0" width="${f(1)-f(0)}" height="${h}" fill="transparent"><title>第 ${m.n} 日 · ${fmt(m.low)} – ${fmt(m.high)}</title></rect></g>`).join('')}
    <text x="${f(5)}" y="${h-7}" text-anchor="end">+5 日</text>`:''}
    <circle cx="${f(0)}" cy="${start[1]}" r="4.5" fill="#dda22e" stroke="var(--card)" stroke-width="2"/>
    ${history.map(([date,v],i)=>`<circle cx="${x(i)}" cy="${y(v)}" fill="transparent" r="9"><title>${date}　${fmt(v)}</title></circle>`).join('')}
   </svg>`
  el.onclick=e=>{
   const n=e.target.closest('[data-horizon]')?.dataset.horizon
   if(n){horizon=Number(n);render()}
  }
 }
 function focus(r){
  const p=step(r,horizon)
  const drivers=r.factors.filter(f=>Math.abs(f.points)>.05).sort((a,b)=>Math.abs(b.points)-Math.abs(a.points)).slice(0,3)
  const color=toneFor(r.direction==='平'?0:r.score)
  const delta=p?.center!=null?(p.center/r.base-1)*100:null
  return `<div class="pfBetween pfHeading"><div><h1>国际金价预测</h1><small>${r.date} 收盘　·　${fmt(r.base)} 美元 / 盎司</small></div>
    <div class="row"><button class="outline" data-model2jump>预测模型二</button><button class="outline" data-pf-page="records">${icon('history',16)} 预测记录</button></div></div>
   <section class="panel pfFocus" style="--signal:${color}">
   <div class="pfMain">
   <div class="pfMainText">
    <div class="pfMood ${tone(r.direction)}"><span>下一交易日</span><strong>${mood(r.direction)} ${r.direction==='平'?'':icon('trend',30)}</strong></div>
    ${p?`<div class="pfWhen">${[1,2,3,4,5].map(n=>`<button data-horizon="${n}" aria-pressed="${horizon===n}">第 ${n} 日</button>`).join('')}</div>
      <div class="pfTarget"><small>第 ${horizon} 个交易日情景价</small>
       <div>${delta==null?'—':`${fmt(p.center)} <b class="${cls(delta)}">${pct(delta)}</b>`}</div></div>
      <div class="pfBounds"><small>历史参考区间</small><b>${fmt(p.low)} – ${fmt(p.high)}</b></div>`:
      `<div class="pfTarget"><small>方向得分</small><div>${sign(r.score)}</div></div>`}
   </div>
   <div class="pfFigure">
    <div class="pfKey"><span>历史收盘</span>${p?'<span>情景走势</span><span>参考区间</span>':''}</div>
    <div class="pfVisual"></div>
   </div></div>
   <div class="pfBase pfBetween"><h2>主要影响因素</h2><button class="textlink" data-pf-page="factors">预测依据 ${icon('right',14)}</button></div>
   <div class="pfForces">${drivers.map(f=>`<button data-factor-jump="${r.factors.indexOf(f)}">
     <span>${esc(f.name)}</span><b class="${cls(f.points)}">${f.points>0?'推高':'压低'} ${fmt(Math.abs(f.points),1)} 分</b>
     <i><i style="width:${Math.abs(f.points/drivers[0].points)*100}%;background:${toneFor(f.points)}"></i></i></button>`).join('')||'暂无明显的方向信号'}</div>
   </section>`
 }
 function weeklyPanel(){
  if(!weekly)return ''
  if(weekly.status!=='ok')return `<section class="panel wm2"><div class="pfBetween"><h2>预测模型二 · 未来5个交易日</h2><small>本次导出暂未生成，行情数据仍会正常更新</small></div></section>`
  const f=weekly.forecast,metrics=weekly.metrics||{},recent=weekly.recent||[]
  const lm=metrics.linear_mean||{},rc=metrics.robust_consensus||{}
  const directionP=f.direction==='涨'?f.ensemble_p:1-f.ensemble_p
  const recent60=recent.slice(-60),hits=recent60.filter(r=>r.hit).length
  const decision=f.consensus?(f.high_confidence?'一致参与':'一致但谨慎参与'):'分歧观望'
  const prob=x=>x==null?'—':fmt(x*100,1)+'%'
  const bars=recent.slice(-72).map(r=>`<span class="${r.hit?'hit':'miss'}" title="${r.date}　上涨概率 ${fmt(r.p*100,1)}%　实际${r.y?'涨':'跌'}　${r.hit?'命中':'偏差'}"></span>`).join('')
  return `<section class="panel wm2" id="weeklyModel">
   <div class="wmHead"><div><h2>预测模型二 · 未来5个交易日</h2><small>多模型滚动集成　·　${f.date} 收盘 ${fmt(f.base)} 美元 / 盎司</small></div>
   <a class="outline" href="./validation.html" target="_blank">验证报告 ${icon('external',13)}</a></div>
   <div class="wmMain">
    <div class="wmCall ${tone(f.direction)}"><small>明确结果</small><strong>${f.direction==='涨'?'↗ 偏涨':'↘ 偏跌'}</strong><span>上涨概率 ${prob(f.ensemble_p)}</span></div>
    <div class="wmStats">
     <div><small>操作结论</small><b>${decision}</b><small>${f.consensus?'四个模型方向一致':'四个模型方向不一致'}</small></div>
     <div><small>方向概率</small><b>${prob(directionP)}</b><small>${f.high_confidence?'达到高置信阈值':'低于高置信阈值'}</small></div>
     <div><small>模型一致性</small><b>${f.agreement} / ${f.model_count}</b><small>同向模型数量</small></div>
     <div><small>近60次样本外</small><b>${recent60.length?fmt(hits/recent60.length*100,1)+'%':'—'}</b><small>${hits} / ${recent60.length} 次命中</small></div>
    </div>
   </div>
   <div class="wmModels">
    ${f.models.map(m=>`<div class="wmModel"><span>${esc(m.name)}</span><div class="wmAxis"><i style="left:${m.p>=.5?'50%':fmt(m.p*100,1)+'%'};width:${fmt(Math.abs(m.p-.5)*100,1)}%;background:${m.p>=.5?'var(--red)':'var(--green)'}"></i></div><b class="${tone(m.direction)}">${prob(m.p)} ${m.direction}</b></div>`).join('')}
   </div>
   <div class="wmEvidence">
    <div><small>全样本平衡准确率</small><b>${prob(lm.balanced_accuracy)}</b></div>
    <div><small>一致参与命中率</small><b>${prob(rc.accuracy)}</b></div>
    <div><small>一致参与覆盖率</small><b>${prob(rc.coverage)}</b></div>
    <div><small>基准：永远看涨</small><b>${prob(metrics.always_up?.accuracy)}</b></div>
   </div>
   <div class="wmTapeHead"><small>最近 ${Math.min(72,recent.length)} 次严格样本外结果</small><small><i class="hit"></i>命中　<i class="miss"></i>偏差</small></div>
   <div class="wmTape">${bars}</div>
   <p class="wmNote">${esc(weekly.method||'')} 训练样本 ${f.training_rows} 条，训练标签截至 ${f.training_end}。该模型是独立第二视角，不覆盖原预测模型；低置信或模型分歧时应以观望为主。</p>
  </section>`
 }
 function learning(){
  return `<section class="pfSample panel"><div class="pfBetween"><h2>因素自动调整</h2><small>按实际收盘更新</small></div>
   ${(data.candidates||[]).map(c=>`<div class="pfCandidate"><strong>${esc(c.name)}</strong><span>${c.count} 次验证</span>
    <span>${c.count?'均方误差变化 '+fmt(-c.gain,4):'等待结算'}</span><b>${c.weight?(c.active?'已启用':'逐步减权')+' · '+fmt(c.weight)+'%':'观察中'}</b></div>`).join('')}
   <details><summary>自动调整规则</summary><p>每次结算按方向误差小幅调整原有因素。新因素先独立记录信号，最近 30 至 60 次有效结算中，加入 5% 试验权重后，前后两段平均平方误差均下降超过 0.002 且总命中数未减少，才有资格入选。最多两项同时增权，每次调整 0.25 个百分点，单项上限 5%。</p></details></section>`
 }
 function scenario(r){
  const a=r.outlook
  if(!a)return ''
  return `<section class="pfSample panel"><h2>价格情景</h2>
   ${a.path.map(p=>`<div class="pfCandidate"><strong>第 ${p.n} 日</strong><span>情景价 ${p.center==null?'—':fmt(p.center)}</span>
    <span>${fmt(p.low)} – ${fmt(p.high)}</span><span>实际 ${r.realized?.[p.n-1]?fmt(r.realized[p.n-1].close):'—'}</span></div>`).join('')}
   <p>按五项行情信号和近期波动筛选 ${a.count} 个互不重叠的历史窗口。参考区间取各日累计涨跌的第 10 至 90 百分位。${a.aligned} 次首日方向与模型一致，${a.aligned>=8?'情景价取这些样本的各日中位数。':'样本不足 8 次，情景价留空。'}${r.addedAt?'情景计算于 '+stamp(r.addedAt)+'。':''}</p></section>`
 }
 function breakdown(r){
  return `<section class="panel pfDrivers"><div class="pfBetween"><h2>因素贡献</h2><small>${esc(r.model)}　·　方向得分 ${sign(r.score)}</small></div>
    <div class="pfRow pfLegend"><span>影响因素</span><span>观测变化</span><span>权重</span><span>看跌　 /　 看涨</span><span>贡献分</span></div>
    ${r.factors.map((f,i)=>`<button class="pfRow" data-factor="${i}" aria-expanded="${metric===i}">
     <b>${esc(f.name)}</b><span>${facts(f)}</span><span>${fmt(f.share*100,1)}%</span>
     <i><i style="${f.points<0?'right':'left'}:50%;width:${Math.min(50,Math.abs(f.points)*1.5)}%;background:var(${f.points<0?'--green':'--red'})"></i></i>
     <strong class="${cls(f.points)}">${sign(f.points)}</strong></button>
     ${metric===i?`<div class="pfInfo">${esc(f.source||'该日缺少同步报价')}　${f.sample?'样本 '+f.sample.length+' 次，取次日涨跌幅中位数。至少需要两次历史观察。':!f.prev?'':f.prev+' 至 '+f.end+'　'+(f.from??'—')+' → '+(f.to??'—')}</div>`:''}`).join('')}
   </section>`
 }
 function sample(r){
  const sample=r.factors.find(f=>f.key==="events")?.sample||[]
  const ids=[...new Set(sample.map(s=>s.id))]
  return `<div class="panel pfSample"><div class="pfBetween"><h2>参与预测的历史对照</h2><small>${sample.length} 个历史交易日</small></div>
   ${ids.map(id=>{
    const rows=sample.filter(x=>x.id===id),e=rows[0]
    return `<div class="pfCase"><button data-analog="${esc(id)}">${esc(e.title)} ${icon('right',14)}</button>
    <div>${rows.map(x=>`<button data-event="${esc(x.ref)}" title="${esc(x.past+' · '+x.why.join('、'))}">${x.date}<b class="${cls(x.move)}">${pct(x.move)}</b></button>`).join('')}</div></div>`
   }).join('')||'<p>近期事件暂无可用的历史次日行情。</p>'}
   </div>`
 }
 function check(row){
  const a=row.actual
  if(db.site)return a?'自动核对':'待实际报价'
  if(!a)return '<div class="pfVote" title="实际报价入库后开放人工标记"><button disabled>准</button><button disabled>不准</button></div>'
  return `<div class="pfVote">${['准','不准'].map(v=>`<button aria-pressed="${row.feedback===v}" data-vote="${v}" data-key="${esc(row.id)}">${v}</button>`).join('')}</div>`
 }
 function details(r){
  const a=r.actual,analysis=r.analysis,verified=r.review
  const links=arr=>arr.map(e=>`<button data-event="${esc(e.id)}">${e.date}　${esc(e.title)} · ${esc(e.source)} ${icon('right',12)}</button>`).join('')
  return `<div class="pfDetails"><div class="pfBetween"><b>${esc(r.model)}　·　${stamp(r.created)}</b>
    ${!r.external?`<button class="textlink" data-show-pred="${r.id}">查看当时的预测依据 ${icon('arrow',14)}</button>`:''}</div>
   <p>基准价 ${fmt(r.base)}　${a?'实际收盘 '+fmt(a.price)+'　'+esc(a.source):'下一笔国际金价收盘数据入库后自动结算。'}${r.feedback?'　人工标记 '+r.feedback+' · '+stamp(r.feedbackAt):''}</p>
   ${r.external?'<p>'+esc(r.reason)+'</p>':''}
   ${analysis?`<h3>自动复盘　<small>${verified?'Dot 已复核':'Dot 待联网核查'}</small></h3><p>${esc(analysis.summary)}</p>
    ${links(analysis.evidence)}
    ${r.news?.items?.length?`<h3>联网补查 · 待核实线索</h3><p>新闻标题涉及 ${esc(r.news.tags.join('、')||'黄金市场')}。</p>${r.news.items.map(e=>`<a class="pfNews" target="_blank" rel="noopener noreferrer" href="${esc(e.url)}">${esc(e.date+' · '+e.title)} ${icon('external',12)}</a>`).join('')}`:r.news?'<p>本轮联网检索未取得可用资料，已保留 Dot 补查任务。</p>':''}
    ${verified?`<h3>Dot 补充归因</h3><p>${esc(verified.summary)}</p>${links(verified.sources)}`:''}`:''}
   ${r.nextWeights?`<h3>结算后的模型权重</h3><p>${r.factors.map((f,i)=>f.name+' '+fmt(f.weight,2)+' → '+fmt(r.nextWeights[i],2)).join('　')}</p>`:''}
   ${r.corrections?.length?`<p>结算行情已修订 ${r.corrections.length} 次。</p>`:''}</div>`
 }
 function ledger(){
  const done=data.records.filter(r=>r.actual&&!r.external)
  const hit=done.filter(r=>r.actual.hit).length
  const rows=data.records.filter(r=>filter==='all'||filter==='wrong'&&r.analysis||filter==='settled'&&r.actual)
  return `<section class="panel pfLedger"><div class="pfBetween"><h2>预测与实际记录</h2>
    <div class="cmpSwitch">${[['all','全部'],['settled','已结算'],['wrong','偏差复盘']].map(([k,v])=>`<button data-records="${k}" aria-pressed="${filter===k}">${v}</button>`).join('')}</div></div>
    <p>模型已结算 ${done.length} 次　·　命中 ${hit} 次　·　命中率 ${done.length?fmt(hit/done.length*100,1)+'%':'—'}　·　实际涨跌幅在 ±0.3% 以内计为平</p>
    <div class="pfLog pfLegend"><span>基准日 / 模型</span><span>预测</span><span>实际表现</span><span>自动验证</span><span>人工标记</span><span>详情</span></div>
    ${rows.slice(0,limit).map(r=>`<div class="pfLog">
     <span><b>${r.date}</b><small>${esc(r.model)}</small></span>${flag(r.direction)}
     <span>${r.actual?`<b class="${cls(r.actual.move)}">${pct(r.actual.move)}</b><small>${r.actual.date}</small>`:'—'}</span>
     <span>${r.actual?r.actual.hit?'命中':'偏差':'待结算'}${r.analysis?'<small>'+(r.review?'已补充归因':'待补查')+'</small>':''}</span>
     ${check(r)}<button class="textlink" data-record="${r.id}">${expanded===r.id?'收起':r.analysis?'复盘':'详情'}</button></div>
     ${expanded===r.id?details(r):''}`).join('')||'<p>该分类暂无记录。</p>'}
    ${rows.length>limit?'<button data-more-pred class="textlink">加载更多记录</button>':''}
   </section>`
 }
 function render(){
  const current=data.records.find(r=>!r.external),r=data.records.find(r=>r.id===selected)||current
  const hist=data.history,correct=hist.filter(r=>r.direction===r.actual).length
  const back='<a href="#predict" class="textlink">'+icon('left',16)+' 返回预测</a>'
  observer.disconnect()
  if(page==='main'){
   root.innerHTML=(current&&!current.actual?focus(current):'<div class="panel pfSample pfBetween"><h2>下一期预测待更新</h2><button class="outline" data-pf-page="records">预测记录</button></div>')+weeklyPanel()
   const el=root.querySelector('.pfVisual')
   if(el){drawChart(current);observer.observe(el)}
   return
  }
  if(page==='factors'&&r){
   root.innerHTML=back+'<div class="pfHeading pfBetween"><h1>'+r.date+' 预测依据</h1>'+flag(r.direction)+'</div>'+breakdown(r)+(selected?'':learning())+scenario(r)+sample(r)+method
   return
  }
  root.innerHTML=back+ledger()+'<details class="pfSim"><summary>历史模拟</summary>'+`   <section class="panel pfSample"><div class="pfBetween"><h2>行情模型历史模拟</h2><small>近 ${hist.length} 次　·　命中 ${correct} 次　·　${hist.length?fmt(correct/hist.length*100,1)+'%':'—'}</small></div>
    <div class="pfBars">${hist.map(t=>`<button data-sim="${t.date}" style="background:${t.direction===t.actual?'#44988c':'var(--line)'}" title="${t.date} 预测${t.direction} · 实际${pct(t.move)}" aria-label="${t.date} 预测${t.direction}"></button>`).join('')}</div>
    <div class="pfBetween"><small>${hist[0]?.date||''}</small><small id="simRead">青色为命中，灰色为偏差，点击可查看单日表现。</small><small>${hist.at(-1)?.target||''}</small></div>
    </section></details>`
 }
 const method='<details class="pfSim"><summary>计算口径</summary><p>黄金动量取 5 日变化，其他基础行情取 1 日变化。美元、美债收益率和美元兑人民币按反向计分。模型按有效权重汇总，达到 12 分计涨，低于或等于 −12 分计跌，其余计平。</p><p>相似事件取历史次日涨跌中位数。实际收盘涨跌在 ±0.3% 以内计平。</p></details>'
 const observer=new ResizeObserver(()=>{const r=data.records.find(r=>!r.external);if(r)drawChart(r)})
 root.pfObserver?.disconnect()
 root.pfObserver=observer
 root.pfRoute=()=>{
  const [,view,id]=location.hash.split('/')
  selected=id||''
  page=['records','factors'].includes(view)?view:'main'
  render()
 }
 root.onclick=async e=>{
  const b=e.target.closest('button')
  if(!b||working)return
  const d=b.dataset
  if(d.horizon){horizon=Number(d.horizon);render();return}
  if('model2jump'in d){root.querySelector('#weeklyModel')?.scrollIntoView({behavior:'smooth',block:'start'});return}
  if(d.pfPage||d.factorJump!=null){
   metric=d.factorJump==null?-1:Number(d.factorJump)
   location.hash='predict/'+(d.pfPage||'factors')
   return
  }
  if(d.sim){const v=data.history.find(x=>x.date===d.sim);root.querySelector('#simRead').textContent=v.date+' 预测'+v.direction+'　'+v.target+' 实际'+pct(v.move);return}
  if(d.vote){
   const r=data.records.find(r=>r.id===d.key)
   working=true
   try{
    data=await request('feedback',{id:r.id,value:r.feedback===d.vote?null:d.vote})
    expanded=r.id;notice('人工反馈已保存')
   }catch(err){notice(err.message)}finally{working=false}
  }else if(d.records){filter=d.records;limit=15}
  else if(d.record)expanded=expanded===d.record?'':d.record
  else if('morePred'in d)limit+=15
  else if('showPred'in d){metric=-1;location.hash='predict/factors/'+d.showPred;return}
  else if('factor'in d)metric=metric===+d.factor?-1:+d.factor
  else return
  render()
 }
 root.pfRoute()
}

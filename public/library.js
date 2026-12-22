export function mountLibrary(db,{esc,dialog,icon,detail}){
 const $=s=>document.getElementById(s)
 const events=[...db.events].sort((a,b)=>b.date.localeCompare(a.date)||b.weight-a.weight)
 const index=new Map(events.map(e=>[e.id,e]))
 const facets=[['topic','全部专题'],['actor','国家与参与方'],['action','全部动作'],['recordType','资料类型'],['year','全部年份'],['thread','专题时间线']]
 const presets=['重点事件','俄乌局势','中东与巴以','伊朗与海湾','红海与也门','所有资料']
 const arcs=['俄乌战线','多国军援','援乌资金','对俄制裁','俄乌谈判','加沙与停火','黎以边境','红海航运','伊朗与海峡','叙利亚过渡']
 const shelf=arcs.map(name=>({name,list:events.filter(e=>e.arc===name)})).filter(a=>a.list.length)
 const tally=f=>events.filter(f).length
 const groups=[['全部',()=>true],['军援与交付',e=>/军援|装备交付|军售|安全协议|军事部署|军事介入|军事训练/.test(e.action)||e.arc==='多国军援'],['军事与安全',e=>/军事|战事|战线|领土|动荡|能源设施|交通设施/.test(e.action)],['制裁与贸易',e=>/制裁|限制|资产|黄金贸易|政策到期/.test(e.action)||e.topic==='贸易政策'],['停火与外交',e=>/停火|谈判|外交|会谈|会晤|和平会议|人员交换|人员交接|撤军|决议表决/.test(e.action)],['能源与航运',e=>/航运|能源|海峡|运粮|油|船舶|天然气|俄气|护航|供电|电网|供暖|港口|过境|燃料/.test(e.title+e.action)],['金融与宏观',e=>['央行政策','资金流向','经济数据'].includes(e.category)],['黄金供需',e=>e.category==='黄金需求'||e.topic==='央行购金']]
 const values=(e,k)=>k==='actor'?e.actors:k==='year'?[e.date.slice(0,4)]:[e[k]]
 const q=new URLSearchParams(location.search)
 const init=facets.some(([k])=>q.has(k))
 const make=(k,label)=>{
  const val=[...new Set(events.flatMap(e=>values(e,k)).filter(Boolean))].sort((a,b)=>k==='year'?b.localeCompare(a):a.localeCompare(b,'zh-CN'))
  return `<select aria-label="${label}" id="lib-${k}"><option value="">${label}</option>${val.map(v=>`<option>${esc(v)}</option>`).join('')}</select>`
 }
 $('database').innerHTML=`<div class="libtitle"><div><div class="kicker">GOLDTRACE　/　GLOBAL ARCHIVE</div><h1>全球事件资料库</h1></div><div class="libstat"><strong>${events.length.toLocaleString()}</strong> 条资料　<span>${new Set(events.map(e=>e.source)).size} 个来源</span></div></div>
 <div class="topics">${presets.map((t,i)=>`<button data-preset="${i}"><span>${t}</span><b>${tally(e=>i===0?e.recordType===t:i===5||e.topic===t).toLocaleString()}</b></button>`).join('')}</div>
<section class="arcShelf panel"><div><strong>战争与政策脉络</strong><small>从起点读到最近进展</small></div><div class="arcPicks">${shelf.map(({name,list})=>`<button data-doc="${esc(list.at(-1).id)}">${name}<small>${list.length}</small>${icon('right',13)}</button>`).join('')}</div></section>
 <div class="libgrid"><aside class="panel libside"><h3>按议题查看</h3>${groups.map(([label,f],i)=>`<button data-group="${i}">${label}<small>${tally(f)}</small></button>`).join('')}
 <h3>主要参与方</h3><div class="countries">${['乌克兰','俄罗斯','美国','欧盟','中国','以色列','伊朗','巴勒斯坦','黎巴嫩','也门'].map(x=>`<button data-actor="${x}">${x}</button>`).join('')}</div></aside>
 <div class="panel libmain">
 <div class="libsearch">${icon('search',18)}<input type="search" id="libq" placeholder="搜索事件、日期、来源或关键词" aria-label="搜索资料"><button id="libreset">清空筛选</button></div>
 <div class="libselect">${facets.map(a=>make(...a)).join('')}</div>
 <div class="split libcount"><small id="matches"></small><button id="liborder">从新到旧 ↓</button></div>
 <div id="liblist"></div><button id="libmore" class="outline">加载更多</button></div></div>`
 const field=k=>$('lib-'+k)
 let count=25,group=0,ascending=false
 const btn=(e)=>`<button class="libitem" data-doc="${esc(e.id)}">
 <time>${e.date}</time><span><span class="libmeta"><b>${esc(e.topic)}</b>${esc(e.action)}　·　${esc(e.recordType)}</span>
 <strong>${esc(e.title)}</strong>${!e.recordType.endsWith('索引')?`<span class="libsummary">${esc(e.summary)}</span>`:''}
 <span class="libsource">${esc(e.source)}${e.actors.length?'　/　'+esc(e.actors.join(' · ')):''}</span></span>${icon('right',16)}</button>`
 function render(more=false){
  if(!more)count=25
  let s=$('libq').value.toLowerCase().trim().replaceAll('俄国','俄罗斯')
  let list=events.filter(e=>groups[group][1](e)&&facets.every(([k])=>!field(k).value||values(e,k).includes(field(k).value))&&(!s||[e.date,e.thread,e.arc,e.phase,e.title,e.topic,e.action,e.summary,...e.actors,e.source,e.category].join(' ').toLowerCase().includes(s)))
  if(ascending)list.reverse()
  $('liblist').innerHTML=list.slice(0,count).map(btn).join('')||'<div class="empty">当前组合下暂无记录，请调整筛选条件</div>'
  $('matches').textContent='匹配 '+list.length.toLocaleString()+' 条　·　已显示 '+Math.min(count,list.length)+' 条'
  $('libmore').hidden=list.length<=count
  for(const b of document.querySelectorAll('#database [data-preset]')){
   const i=+b.dataset.preset
   b.classList.toggle('selected',i===0?field('recordType').value===presets[0]:i===5?!field('topic').value&&!field('recordType').value:field('topic').value===presets[i])
  }
  for(const b of document.querySelectorAll('#database [data-group]'))b.classList.toggle('sel',+b.dataset.group===group)
  for(const b of document.querySelectorAll('#database [data-actor]'))b.classList.toggle('sel',b.dataset.actor===field('actor').value)
 }
 function reset(){for(let [k] of facets)field(k).value='';$('libq').value='';group=0;ascending=false;$('liborder').textContent='从新到旧 ↓'}
 function free(){if(field('recordType').value==='重点事件')field('recordType').value=''}
function story(e,narrow,first){
  const origin=index.get(e.originId)
  const list=events.filter(v=>v.arc===e.arc&&(!narrow||v.thread===e.thread)).reverse()
  const latest=list.at(-1)
  const phases=[]
  for(const v of list){
   if(phases.at(-1)?.name!==v.phase)phases.push({name:v.phase,note:v.phaseNote,items:[]})
   phases.at(-1).items.push(v)
  }
  const connections=(items,before)=>items.map(v=>`<button class="bridge" data-doc="${esc(v.id)}"><small>${before?'前因与背景':'后续进展'}　${v.date}　·　${esc(v.arc||v.topic)}</small><strong>${esc(v.title)} ${icon('right',13)}</strong><span>${esc((before?e.linkNotes?.[v.id]:v.linkNotes?.[e.id])||v.action)}</span></button>`).join('')
  const prior=e.related.map(id=>index.get(id)).filter(Boolean)
  const next=events.filter(v=>v.related.includes(e.id)).reverse()
  const from=origin||list[0]
  const anchor=(label,v)=>`<button data-doc="${esc(v.id)}"><small>${label}　${v.date}</small><strong>${esc(v.title)}</strong></button>`
  dialog('事件脉络　/　'+e.arc,`<article class="arcView"><section class="arcFocus">
  <div class="libmeta"><b>${esc(e.action)}</b>${e.date}</div>
  <h2>${esc(e.title)}</h2><small>${esc(e.actors.join(' · '))}</small><p>${esc(e.summary)}</p>
  <a class="textlink" target="_blank" href="${esc(e.url)}" rel="noopener noreferrer">${esc(e.source)} · 原文 ${icon('external',13)}</a>
  <div class="arcActions"><button class="primary" data-date="${e.date}">定位到金价图 ${icon('arrow',14)}</button><button class="outline" data-quote="${esc(e.id)}">前后 3 个交易日</button><button class="outline" data-analog="${esc(e.id)}">对比相似事件 ${icon("layers",15)}</button></div>
  ${connections(prior,true)}${connections(next,false)}
  <button class="textlink" data-similar="${esc(e.id)}">查看「${esc(e.topic)}」全部资料 →</button>
  </section>
  <section class="arcPath"><div class="arcHead"><h2>${esc(narrow?e.thread:e.arc)} <small>${phases.length} 个阶段 · ${list.length} 个节点</small></h2>
  <p>${esc(e.arcIntro)}</p>
  <div class="arcEnds">${anchor(narrow?'分支起点':'背景起点',narrow?list[0]:from)}${icon('arrow',15)}${anchor('最近收录',latest)}</div>
  <div class="arcTools"><button data-scope>${narrow?'← 查看整条主线':'只看本分支 · '+esc(e.thread)}</button><button data-begin>从头读</button><button data-here>当前</button><button data-last>最新</button></div>
  <div class="phaseNav">${phases.map(({name,items},i)=>`<button title="${esc(name)}" class="${items.includes(e)?'chosen':''}" data-phase="${i}">${i+1}　${esc(name)}</button>`).join('')}</div></div>
  <div class="arcFlow" tabindex="0" aria-label="按时间排列的事件阶段">
  ${phases.map(({name,note,items},i)=>`<section class="arcPhase"><h4>${String(i+1).padStart(2,'0')}　${esc(name)}</h4>${!narrow?`<p>${esc(note)}</p>`:''}
  ${items.map(v=>`<button data-doc="${esc(v.id)}" class="arcNode${v===e?' here':''}" ${v===e?'aria-current="step"':''}><small>${v.date}　·　${esc(v.action)}${v===e?'　·　正在查看':''}</small><strong>${esc(v.title)}</strong><span>${esc(v.summary)}</span></button>`).join('')}</section>`).join('')}</div>
  </section></article>`)
  const flow=document.querySelector('.arcFlow')
  const nav=document.querySelector('.phaseNav')
  if(nav.querySelector('.chosen'))nav.scrollLeft=nav.querySelector('.chosen').offsetLeft-12
  const locate=()=>{const node=flow.querySelector('.here');flow.scrollTop=node.offsetTop-78}
  if(!first)locate()
  $('content').onclick=ev=>{
   const d=ev.target.closest('button')?.dataset
   if(!d)return
   if(d.doc)return open(d.doc,narrow&&index.get(d.doc)?.thread===e.thread)
   if(d.quote)return detail(e,true)
   if('scope'in d)return open(e.id,!narrow)
   if('phase'in d)flow.scrollTop=flow.querySelectorAll('.arcPhase')[Number(d.phase)].offsetTop-12
   if('begin'in d)flow.scrollTop=0
   if('here'in d)locate()
   if('last'in d)flow.scrollTop=flow.scrollHeight
   if(d.similar){reset();field('topic').value=e.topic;render();$('modal').close();location.hash='database';window.scrollTo(0,0)}
  }
 }
 function open(id,narrow=false,first=false){
  const e=index.get(id)
  if(!e)return
  if(e.arc)return story(e,narrow,first)
  const thread=events.filter(t=>t.thread&&t.thread===e.thread).reverse()
  const prior=e.related.map(v=>index.get(v)).filter(Boolean)
  const next=events.filter(t=>t.related.includes(id))
  const links=(items,label)=>items.length?`<h3>${label}</h3>${items.map(v=>`<button class="jumpdoc" data-doc="${esc(v.id)}"><time>${v.date}</time>${esc(v.title)} ${icon('right',14)}</button>`).join('')}`:''
  dialog('资料详情',`<article class="libdetail"><div class="libmeta"><b>${esc(e.topic)}</b>${e.date}　·　${esc(e.action)}</div><h2>${esc(e.title)}</h2>
  <small>${esc(e.actors.join('　·　'))}</small><p>${esc(e.summary)}</p>
  <div class="split"><a href="${esc(e.url)}" target="_blank" rel="noreferrer noopener" class="textlink">${esc(e.source)} · 原文 ${icon('external',14)}</a><button class="outline" data-quote="${esc(e.id)}">对照行情</button></div>
  ${links(prior,'此前节点')}${links(next,'后续节点')}
  ${thread.length?`<h3>${esc(e.thread)} · ${thread.length} 个节点</h3><div class="docline">${thread.map(v=>`<button class="${v===e?'sel':''}" data-doc="${esc(v.id)}"><time>${v.date}</time>${esc(v.title)}</button>`).join('')}</div>`:''}
  <button class="outline compareLink" data-analog="${esc(id)}">对比相似事件</button><button class="textlink" data-similar="${esc(id)}">查看「${esc(e.topic)}」专题全部资料 →</button></article>`)
  $('content').onclick=ev=>{
   const b=ev.target.closest('button')?.dataset
   if(b?.doc)open(b.doc)
   if(b?.quote){location.hash='overview';detail(index.get(b.quote))}
   if(b?.similar){reset();field('topic').value=index.get(b.similar).topic;render();$('modal').close();window.scrollTo(0,0)}
  }
  const focus=document.querySelector('.docline .sel')
  if(focus)focus.parentElement.scrollTop=focus.offsetTop-65
 }
 $('database').onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(d.doc)return open(d.doc,false,!!b.closest('.arcPicks'))
  if(d.preset){reset();if(d.preset==='0')field('recordType').value=presets[0];else if(d.preset!=='5')field('topic').value=presets[+d.preset]}
  if(d.group){free();group=+d.group}
  if(d.actor){free();field('actor').value=field('actor').value===d.actor?'':d.actor}
  if(b.id==='libreset')reset()
  if(b.id==='liborder'){ascending=!ascending;b.textContent=ascending?'从旧到新 ↑':'从新到旧 ↓'}
  if(b.id==='libmore'){count+=25;return render(true)}
  render()
 }
 for(const [k] of facets)field(k).onchange=()=>{if(k==='thread'&&field(k).value){const t=field(k).value;reset();field(k).value=t;ascending=true;$('liborder').textContent='从旧到新 ↑'}else if(k!=='recordType')free();render()}
 $('libq').oninput=()=>{free();render()}
 if(init){for(const [k] of facets)if(q.has(k))field(k).value=q.get(k)}
 else field('recordType').value='重点事件'
 render()
 if(q.get('event'))open(q.get('event'))
 return open
}

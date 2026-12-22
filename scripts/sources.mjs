export const date=d=>new Date(d).toISOString().slice(0,10)
export const tickers={GC:'GC=F',DX:'DX-Y.NYB',TN:'^TNX',SI:'SI=F',FX:'CNY=X'}
export function prices(s,response,until){
 if(s==='SH')return response.wp.map(([t,v])=>[date(t+28800000),Number(v)]).filter(([d,v])=>d>='2022'&&d<=until&&v>0)
 const r=response.chart.result[0],q=r.indicators.quote[0]
 return r.timestamp.map((t,i)=>[date(t*1000),+q.close[i]?.toFixed(5)]).filter(([d,v])=>d>='2022'&&d<=until&&v>0)
}
const metrics={
 US:{
 'Interest Rate':['美联储','利率决议','央行政策',96],
 'Inflation Rate YoY':['美国劳工统计局','美国 CPI 同比','经济数据',90],
 'PPI MoM':['美国劳工统计局','美国 PPI 环比','经济数据',68],
 'Non Farm Payrolls':['美国劳工统计局','美国非农就业变动','经济数据',89],
 'Unemployment Rate':['美国劳工统计局','美国失业率','经济数据',65],
 'Initial Jobless Claims':['美国劳工部','美国初请失业金人数','经济数据',50],
 'Core PCE Price Index YoY':['美国经济分析局','美国核心 PCE 同比','经济数据',85],
 'GDP Growth Rate QoQ Adv':['美国经济分析局','美国 GDP 环比折年率初值','经济数据',83],
 'Retail Sales MoM':['美国人口普查局','美国零售销售环比','经济数据',75],
 'ISM Manufacturing PMI':['ISM','美国制造业 PMI','经济数据',76],
 'Michigan Consumer Sentiment Final':['密歇根大学','美国消费者信心指数终值','经济数据',58],
 'JOLTs Job Openings':['美国劳工统计局','美国 JOLTS 职位空缺','经济数据',69]},
 CN:{
 'Loan Prime Rate 1Y':['全国银行间同业拆借中心','中国 1 年期 LPR','央行政策',87],
 'NBS Manufacturing PMI':['国家统计局','中国制造业 PMI','经济数据',70],
 'Inflation Rate YoY':['国家统计局','中国 CPI 同比','经济数据',78],
 'GDP Growth Rate YoY':['国家统计局','中国 GDP 同比','经济数据',80],
 'Retail Sales YoY':['国家统计局','中国社会消费品零售总额同比','经济数据',72],
 'Industrial Production YoY':['国家统计局','中国规模以上工业增加值同比','经济数据',61],
 'Foreign Exchange Reserves':['国家外汇管理局','中国外汇储备','经济数据',66]}
}
export function calendar(raw,until){
 let out=[]
 for(const r of raw.result){
  let m=metrics[r.country]?.[r.title],day=r.date.slice(0,10)
  if(!m||r.actual==null||day>until)continue
  let [source,label,category,weight]=m
  let fmt=v=>v+(r.scale==='K'?' 千人':r.scale==='M'?' 百万':r.scale==='T'?' 万亿美元':r.scale||r.unit||'')
  let rate=category==='央行政策',prev=r.previous,cn=r.country==='CN'
  let title=label+' '+fmt(r.actual)
  if(rate&&prev!=null)title=(cn?'中国 1 年期 LPR':'美联储利率上限')+(prev===r.actual?'维持在':prev>r.actual?'下调至':'上调至')+' '+fmt(r.actual)
  let summary=[['公布',r.actual],['预期',r.forecast],['前值',prev]].filter(a=>a[1]!=null).map(([k,v])=>k+' '+fmt(v)).join('，')+'。'
  let channel=cn?(rate?'人民币融资成本变化会影响国内资产配置与汇率。':'对照人民币汇率与上海金表现，观察内外盘价格差异。'):rate?'利率上升会提高持有无息黄金的机会成本。':/CPI|PPI|PCE/.test(label)?'通胀变化会影响实际利率和美联储政策预期。':'对照美元与美债收益率，观察市场对利率路径的重新定价。'
  out.push({id:'tv-'+r.id,date:day,region:cn?'国内':'国际',category,title,summary:summary+channel,weight,source,url:r.source_url?.startsWith('http')?r.source_url:'https://www.tradingview.com/economic-calendar/',time:r.date})
 }
 return out
}
export function reports(html){
 let out=[]
 for(let [,path,y,m,d,title] of html.matchAll(/href="\.\/(\d{6}\/t(\d{4})(\d\d)(\d\d)_\d+\.html)" title="([^"]+)"/g)){
 let date=[y,m,d].join('-')
 if(date<'2022')continue
 out.push({id:'boc-'+path.split('/')[1],date,title:title.replace(/^20\d{6}[—\s-]*/,'').replace(/20\d\d年\d+月\d+日/,'').trim()||'黄金市场分析',category:'市场解读',region:'国内',summary:'查看中国银行发布的当期黄金市场分析与交易回顾。',source:'中国银行',weight:12,url:'https://www.boc.cn/fimarkets/fm7/'+path})
 }
 return out
}


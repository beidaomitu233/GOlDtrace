import {tickers,prices,calendar,reports,date} from './sources.mjs'
const until=date(Date.now()-86400000),from=date(Date.now()-86400000*30)
const base='http://127.0.0.1:'+(process.env.PORT||4321)+'/api/v1/'
const key=process.env.GOLD_API_KEY
async function read(url,options={}){
 const r=await fetch(url,{signal:AbortSignal.timeout(30000),...options,headers:{'User-Agent':'Mozilla/5.0',...options.headers}})
 if(!r.ok)throw Error('HTTP '+r.status)
 return r
}
async function push(type,items){
 if(!items.length)throw Error('没有有效记录')
 if(key)await read(base+type,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(items)})
 console.log(key?'已写入':'预览',items.length,'条',items[0].date,'至',items.at(-1).date)
}
async function run(name,work){
 try{console.log(name);await work()}catch(e){console.error(name,e.message);process.exitCode=1}
}
if(!key)console.log('未设置 GOLD_API_KEY，仅检查来源，不写入')
for(let [symbol,ticker] of [...Object.entries(tickers),['SH','']]){
 await run(symbol,async()=>{
 let cn=symbol==='SH'
 let response=cn?await read('https://www.sge.com.cn/graph/DayilyJzj',{method:'POST',body:'',headers:{Referer:'https://www.sge.com.cn/sjzx/jzj'}}):
 await read('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(ticker)+'?range=1mo&interval=1d')
 const a=prices(symbol,await response.json(),until).filter(([d])=>d>=from)
 await push('prices',a.map(([date,close])=>({symbol,date,close,source:cn?'上海黄金交易所':'Yahoo Finance'})))
 })
}
await run('中美经济日历',async()=>{
 let q=new URLSearchParams({from:from+'T00:00:00.000Z',to:until+'T23:59:59.000Z',countries:'US,CN'})
 let r=await read('https://economic-calendar.tradingview.com/events?'+q,{headers:{Origin:'https://www.tradingview.com'}})
 await push('events',calendar(await r.json(),until))
})
await run('中国银行',async()=>{
 const r=await read('https://www.boc.cn/fimarkets/fm7/')
 await push('events',reports(await r.text()).filter(e=>e.date<=until))
})

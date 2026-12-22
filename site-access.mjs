import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {isIP} from 'node:net'
export function siteAccess(db,port){
 const local='http://127.0.0.1:'+port
 const origin=process.env.GOLD_SITE_ORIGIN||local,secure=origin!==local
 if(secure&&(!origin.startsWith('https://')||new URL(origin).origin!==origin))throw Error('GOLD_SITE_ORIGIN 应为完整 HTTPS 域名，不带路径或末尾斜杠')
 const host=new URL(origin).host
 const cfg=()=>JSON.parse(readFileSync('local/site-login.json','utf8'))
 cfg()
 const ttl=12*3600,sessions=new Map(),name=secure?'__Host-gt':'gt_local'
 db.exec('CREATE TABLE IF NOT EXISTS login_failures(addr TEXT,stamp INTEGER);CREATE INDEX IF NOT EXISTS login_time ON login_failures(stamp)')
 const sql=q=>db.prepare(q)
 const expire=sql('DELETE FROM login_failures WHERE stamp<=?')
 const fails=sql('SELECT count(*) n FROM login_failures WHERE addr=?'),globalFails=sql('SELECT count(*) n FROM login_failures')
 const record=sql('INSERT INTO login_failures VALUES(?,?)')
 const loginPage=readFileSync('public/login.html')
 return async function gate(req,res,send,path){
  const now=Date.now()
  if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin)return send({error:'域名不匹配'},403)
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Referrer-Policy','no-referrer')
  const policy='; Path=/; HttpOnly; SameSite=Lax'+(secure?'; Secure':'')
  const id=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(name+'='))?.split('=')[1]
  const session=sessions.get(id)
  if(req.method==='GET'&&['/login.js','/style.css'].includes(path))return send(readFileSync('public'+path),200,path.endsWith('js')?'text/javascript':'text/css')
  if(req.method==='POST'){
   if(req.headers.origin!==origin)return send({error:'需要同源请求'},403)
   if(path==='/logout'){
    sessions.delete(id)
    res.setHeader('Set-Cookie',name+'=; Max-Age=0'+policy)
    return send({ok:true})
   }
   if(path!=='/login')return send({error:'访客服务只读'},403)
   if(!req.headers['content-type']?.startsWith('application/json'))return send({error:'请求格式错误'},415)
   let raw=''
   for await(const b of req){raw+=b;if(raw.length>128)return send({error:'请求过长'},413)}
   let code
   try{code=JSON.parse(raw)?.code}catch{}
   const remote=req.headers['x-real-ip']
   const ip=secure&&typeof remote==='string'&&isIP(remote)?remote:req.socket.remoteAddress
   const stamp=Date.now()
   expire.run(stamp-900000)
   if(fails.get(ip).n>=5||globalFails.get().n>=40){
    res.setHeader('Retry-After','900')
    return send({error:'尝试次数过多，请 15 分钟后重试'},429)
   }
   const {salt,hash}=cfg()
   if(typeof code!=='string'||!/^\d{6}$/.test(code)||!timingSafeEqual(scryptSync(code,salt,32),Buffer.from(hash,'hex'))){
    record.run(ip,stamp)
    return send({error:'授权码有误'},401)
   }
   for(const [k,s] of sessions)if(s.until<=now||s.salt!==salt)sessions.delete(k)
   sessions.delete(id)
   if(sessions.size>=5000)sessions.delete(sessions.keys().next().value)
   const token=randomBytes(32).toString('hex')
   sessions.set(token,{salt,until:now+ttl*1000})
   res.setHeader('Set-Cookie',name+'='+token+'; Max-Age='+ttl+policy)
   return send({ok:true})
  }
  if(req.method!=='GET')return send({error:'只读'},405)
  if(!session||session.until<=now||session.salt!==cfg().salt){
   sessions.delete(id)
   if(path==='/')return send(loginPage,200,'text/html')
   return send({error:'请使用六位授权码登录'},401)
  }
  if(!['/','/app.js','/icons.js','/library.js','/impact.js','/compare.js','/predict.js','/api/v1/predictions','/api/v1/version','/api/v1/history','/api/v1/catalog','/api/v1/chains'].includes(path))return send({error:'访客服务只读'},403)
  return true
 }
}

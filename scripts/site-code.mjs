import {randomInt,randomBytes,scryptSync} from 'node:crypto'
import {mkdirSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
mkdirSync('local',{recursive:true})
const file='local/site-login.json'
if(existsSync(file)&&!process.argv.includes('--rotate'))throw Error('已有授权码。如需换码，运行 node scripts/site-code.mjs --rotate')
const code=String(randomInt(1000000)).padStart(6,'0'),salt=randomBytes(24).toString('hex')
const tmp=file+'.'+randomBytes(8).toString('hex')
writeFileSync(tmp,JSON.stringify({salt,hash:scryptSync(code,salt,32).toString('hex')}),{mode:0o600,flag:'wx'})
renameSync(tmp,file)
console.log(code)

// Local compiled public bundle only. No authenticated session or commerce activity.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync,statSync} from 'node:fs'
import {resolve,extname,sep} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../apps/web/dist/',import.meta.url))
const pw=process.env.STORE_PLAYWRIGHT,bin=process.env.STORE_CHROMIUM
if(!pw||!bin)throw Error('Set STORE_PLAYWRIGHT and STORE_CHROMIUM')
const module=await import(pathToFileURL(pw).href)
const chromium=module.chromium??module.default?.chromium
const mimes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
let requests=0
const server=createServer((req,res)=>{
 requests++
 const path=new URL(req.url,'http://localhost').pathname
 if(req.method!=='GET'){res.writeHead(405).end();return}
 let f=resolve(root,'.'+(path==='/'?'/index.html':path))
 if(!f.startsWith(resolve(root)+sep)){res.writeHead(404).end();return}
 try{if(!statSync(f).isFile())throw Error();res.writeHead(200,{'Content-Type':mimes[extname(f)]||'application/octet-stream'}).end(readFileSync(f))}
 catch{res.writeHead(404).end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const url='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:bin,args:['--no-sandbox','--disable-dev-shm-usage']})
 const context=await browser.newContext({viewport:{width:320,height:800},isMobile:true,hasTouch:true})
 const page=await context.newPage()
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{if(window.rejectCopy)throw Error('fixture permission denied');window.copiedSummary=text}}})})
 await page.goto(url)
 await page.getByRole('heading',{name:/Completed packs/}).waitFor()
 const add=page.getByRole('button',{name:'Add to comparison'})
 await add.first().click();await add.first().click()
 const copy=page.getByRole('button',{name:'Copy comparison summary'})
 const summary=page.getByRole('textbox',{name:'Comparison text (public metadata only)'})
 await copy.click()
 assert.match(await summary.inputValue(),/UNPUBLISHED PREVIEW ONLY/)
 assert.equal(await page.evaluate(()=>window.copiedSummary),await summary.inputValue())
 assert.match(await summary.inputValue(),/DL-BIZ-INV-017/)
 assert.match(await summary.inputValue(),/DL-BIZ-BK-015/)
 assert.doesNotMatch(await summary.inputValue(),/DL-BIZ-BP-016/)
 await page.getByRole('button',{name:'Hide summary'}).click()
 assert.equal(await summary.count(),0)
 await page.evaluate(()=>{window.rejectCopy=true})
 await page.evaluate(()=>navigator.serviceWorker.ready)
 const before=requests
 await context.setOffline(true)
 await copy.click()
 assert.equal(await summary.isVisible(),true)
 assert.match(await page.getByRole('status').filter({hasText:'Select and copy the comparison text below.'}).innerText(),/Select and copy/)
 await page.getByRole('button',{name:'Remove INV'}).click()
 assert.doesNotMatch(await summary.inputValue(),/DL-BIZ-INV-017/)
 assert.equal(requests,before)
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:800})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width)
 }
 await context.setOffline(false)
 await page.reload()
 await page.getByRole('button',{name:'Show summary'}).click()
 assert.match(await summary.inputValue(),/DL-BIZ-BK-015/)
 await page.getByRole('button',{name:'Clear shortlist'}).click()
 assert.equal(await summary.count(),0)
 assert.equal(await copy.count(),0)
 assert.deepEqual(errors,[])
 console.log('PASS: compiled public comparison summary at 320/390/768px, explicit copy and denied clipboard fallback, offline loaded-page local edits without network, reload and clear')
}finally{await browser?.close();await new Promise(r=>server.close(r))}

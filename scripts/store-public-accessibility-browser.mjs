// Local compiled public Webstore accessibility acceptance; no account, provider
// or hosted request. Supply approved local browser/axe files without adding
// dependencies to the production bundle.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync,statSync} from 'node:fs'
import {resolve,sep,extname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../apps/web/dist/',import.meta.url))
const pw=process.env.STORE_PLAYWRIGHT, bin=process.env.STORE_CHROMIUM, axePath=process.env.STORE_AXE_CORE
if(!pw||!bin||!axePath)throw Error('Set STORE_PLAYWRIGHT, STORE_CHROMIUM and STORE_AXE_CORE to locally installed files')
const mod=await import(pathToFileURL(resolve(pw)).href),chromium=mod.chromium??mod.default?.chromium
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
const server=createServer((req,res)=>{
 if(req.method!=='GET')return res.writeHead(405).end()
 const p=new URL(req.url,'http://localhost').pathname
 const target=resolve(root,'.'+(p==='/'?'/index.html':p==='/offline'?'/offline.html':p))
 if(!target.startsWith(resolve(root)+sep))return res.writeHead(404).end()
 try{if(!statSync(target).isFile())throw Error();res.writeHead(200,{'Content-Type':types[extname(target)]??'application/octet-stream'}).end(readFileSync(target))}
 catch{res.writeHead(404).end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:bin,args:['--no-sandbox','--disable-dev-shm-usage']})
 for(const width of [320,390,1280]){
  const context=await browser.newContext({viewport:{width,height:900}})
  const external=[]
  await context.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push(route.request().url());return route.abort()})
  const page=await context.newPage()
  await page.goto(origin)
  const cards=page.locator('#launch .launch-card')
  await cards.first().waitFor();assert.equal(await cards.count(),9)
  await page.addScriptTag({path:resolve(axePath)})
  async function scan(state){
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+'px '+state+' overflows')
   const result=await page.evaluate(async()=>{
    const a=await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})
    return {passes:a.passes.length,incomplete:a.incomplete.map(r=>r.id),violations:a.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))}
   })
   assert.deepEqual(result.violations,[],width+'px '+state+' accessibility violations: '+JSON.stringify(result.violations))
   // Incomplete automated checks are reported, not asserted as manual compliance.
   console.log(JSON.stringify({width,state,...result}))
  }
  await scan('public')
  await cards.first().getByRole('button',{name:'Add to comparison'}).click()
  await cards.nth(1).getByRole('button',{name:'Add to comparison'}).click()
  const compare=page.locator('#compare-packs')
  assert.equal(await compare.locator('.launch-compare-item').count(),2)
  await compare.getByRole('button',{name:'Share this comparison'}).click()
  await scan('comparison-share')
  assert.deepEqual(external,[])
  await context.close()
 }
 console.log('PASS: no detected WCAG A/AA/2.1 AA violations in six local public and comparison/share viewport states; manual checks remain necessary')
}finally{await browser?.close();await new Promise(r=>server.close(r))}

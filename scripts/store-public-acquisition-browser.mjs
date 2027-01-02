// Browser acceptance for the public acquisition path. Uses only localhost, no credentials or messaging.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { launchComparisonLink } from '../apps/web/src/launch-share.js'
const root = fileURLToPath(new URL('../apps/web/dist/', import.meta.url))
const pw = process.env.STORE_PLAYWRIGHT, bin = process.env.STORE_CHROMIUM
if (!pw || !bin) throw Error('Set STORE_PLAYWRIGHT and STORE_CHROMIUM')
const mod = await import(pathToFileURL(pw).href), chromium = mod.chromium ?? mod.default?.chromium
const types = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
const server = createServer((req,res)=>{
 if(req.method!=='GET')return res.writeHead(405).end()
 const path=new URL(req.url,'http://localhost').pathname
 const target=resolve(root,'.'+(path==='/'?'/index.html':path==='/offline'?'/offline.html':path))
 if(!target.startsWith(resolve(root)+sep))return res.writeHead(404).end()
 try{if(!statSync(target).isFile())throw Error();res.writeHead(200,{'Content-Type':types[extname(target)]??'application/octet-stream'}).end(readFileSync(target))}
 catch{res.writeHead(404).end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const url='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:bin,args:['--no-sandbox','--disable-dev-shm-usage']})
 const ctx=await browser.newContext({viewport:{width:320,height:800},isMobile:true,hasTouch:true})
 const external=[];await ctx.route('**/*',route=>{if(route.request().url().startsWith(url+'/'))return route.continue();external.push(route.request().url());return route.abort()})
 await ctx.addInitScript(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.lastShare=data}})})
 const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url)
 const cards=page.locator('#launch .launch-card')
 await cards.first().waitFor();assert.equal(await cards.count(),9)
 const sku='DL-BIZ-INV-017',sku2='DL-BIZ-BK-015',sku3='DL-BIZ-BP-016'
 await cards.filter({hasText:sku}).getByRole('button',{name:'Add to comparison'}).click()
 await cards.filter({hasText:sku2}).getByRole('button',{name:'Add to comparison'}).click()
 const section=page.locator('#compare-packs')
 await section.getByRole('button',{name:'Share this comparison'}).click()
 const tools=section.locator('#comparison-share-tools')
 const expected=launchComparisonLink([sku,sku2])
 assert.equal(await tools.getByRole('textbox',{name:'Shareable comparison link'}).inputValue(),expected)
 assert.ok(await tools.getByRole('img',{name:'QR code for this public comparison'}).isVisible())
 assert.equal(await tools.locator('a[href^="https://wa.me/"]').count(),0)
 await tools.getByRole('checkbox').check()
 const draft=new URL(await tools.locator('a[href^="https://wa.me/"]').getAttribute('href'));assert.equal(draft.pathname,'/');assert.ok(draft.searchParams.get('text').includes(expected))
 await tools.getByRole('button',{name:'Share using this device'}).click()
 assert.equal(await page.evaluate(()=>window.lastShare.url),expected)
 assert.match(await tools.getByRole('status').textContent(),/delivery is not confirmed/)
 await page.getByRole('button',{name:'Lite Mode'}).click();assert.equal(await page.locator('.store-lite').count(),1)
 assert.ok(!(await cards.first().locator('.launch-product-art').isVisible()));assert.match(await cards.first().innerText(),/Not for sale/)
 assert.equal(await cards.count(),9)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 const saved=await page.evaluate(()=>localStorage.getItem('domislink.webstore.launch-shortlist.v1'))
 const shared=new URL(launchComparisonLink([sku3]));await page.goto(url+shared.pathname+shared.search+shared.hash)
 await section.locator('.launch-compare-item').first().waitFor();assert.equal(await section.locator('.launch-compare-item').count(),1)
 assert.match(await section.innerText(),new RegExp(sku3));assert.match(await section.innerText(),/Shared comparison loaded/)
 assert.equal(await page.evaluate(()=>localStorage.getItem('domislink.webstore.launch-shortlist.v1')),saved)
 assert.equal(await page.locator('.store-lite').count(),1)
 await page.goto(url+'/?packs=private#compare-packs');await section.locator('.launch-compare-item').first().waitFor();assert.equal(await section.locator('.launch-compare-item').count(),2)
 assert.match(await section.innerText(),/comparison link is invalid/)
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 await ctx.close()
 console.log('PASS: mobile public share, QR, consent-gated draft, native share handoff, Lite Mode, deep-link validation, storage isolation, no external requests or console errors')
}finally{await browser?.close();await new Promise(r=>server.close(r))}

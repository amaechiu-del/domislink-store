// Actual compiled public Webstore, locale selector and offline service worker. No credentials or production network traffic.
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
const requestPaths=[]
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname
 requestPaths.push(path)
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
 await context.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort())
 const page=await context.newPage();const errors=[],clientRequests=[]
 page.on('pageerror',error=>errors.push(error.message))
 page.on('request',request=>{if(['fetch','xhr'].includes(request.resourceType()))clientRequests.push(request.url())})
 await page.goto(url)
 const launch=page.locator('#launch'),cards=launch.locator('.launch-card')
 await launch.getByRole('heading',{name:/Completed packs/}).waitFor()
 assert.equal(await cards.count(),9)
 const language=page.locator('#launch-language')
 assert.equal(await language.inputValue(),'en')
 await language.selectOption('fr')
 assert.equal(await page.locator('html').getAttribute('lang'),'fr')
 assert.equal(await page.locator('#published').evaluate(el=>el.closest('[lang]').lang),'en')
 assert.match(await page.locator('#launch-language-scope').innerText(),/restent en anglais/)
 await launch.getByRole('searchbox',{name:'Rechercher dans la collection de lancement'}).fill('facture modele')
 assert.equal(await cards.count(),1)
 assert.match(await cards.first().innerText(),/Quatre modèles XLSX modifiables/)
 assert.equal(await cards.first().getByRole('heading').innerText(),'DomisLink Invoice & Receipt Template Pack')
 assert.equal(await cards.first().getByRole('heading').getAttribute('lang'),'en')
 assert.match(await cards.first().innerText(),/DL-BIZ-INV-017|Non disponible à la vente/)
 await cards.first().getByRole('button',{name:'Ajouter à la comparaison'}).click()
 await language.selectOption('es')
 assert.equal(await page.locator('html').getAttribute('lang'),'es')
 await launch.getByRole('searchbox',{name:'Buscar en la colección de lanzamiento'}).fill('conciliacion cuentas')
 assert.equal(await cards.count(),1)
 assert.match(await cards.first().innerText(),/DL-BIZ-BK-015/)
 await cards.first().getByRole('button',{name:'Añadir a la comparación'}).click()
 await page.locator('#compare-packs').getByRole('button',{name:'Mostrar resumen'}).click()
 const summary=page.locator('#compare-packs textarea')
 assert.match(await summary.inputValue(),/SOLO VISTA PREVIA NO PUBLICADA/)
 assert.match(await summary.inputValue(),/no está a la venta/)
 assert.match(await summary.inputValue(),/DL-BIZ-INV-017/)
 assert.match(await summary.inputValue(),/DL-BIZ-BK-015/)
 assert.doesNotMatch(await summary.inputValue(),/DL-BIZ-BP-016/)
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width)}
 await page.reload()
 assert.equal(await language.inputValue(),'es')
 assert.equal(await page.locator('#compare-packs .launch-compare-item').count(),2)
 assert.equal(await page.evaluate(()=>localStorage.getItem('domislink.webstore.public-locale.v1')),'es')
 await page.evaluate(()=>navigator.serviceWorker.ready)
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
 await page.waitForLoadState('networkidle')
 await context.setOffline(true)
 const before=requestPaths.length,clientBefore=clientRequests.length
 await language.selectOption('fr')
 await launch.getByRole('searchbox',{name:'Rechercher dans la collection de lancement'}).fill('facture modele')
 assert.equal(await cards.count(),1)
 await page.locator('#compare-packs').getByRole('button',{name:'Afficher le résumé'}).click()
 assert.match(await summary.inputValue(),/APERÇU NON PUBLIÉ UNIQUEMENT/)
 assert.equal(clientRequests.length,clientBefore,'loaded-page locale/search/comparison issued a data request')
 assert.deepEqual(requestPaths.slice(before).filter(path=>!['/favicon.ico','/service-worker.js'].includes(path)),[],'loaded-page action sent unexpected network request')
 console.log('Loaded-page background requests:',requestPaths.slice(before))
 await page.reload({waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'You’re offline',level:1}).waitFor()
 const fr=page.locator('details.offline-language[lang=fr]')
 await fr.locator('summary').click()
 assert.equal(await fr.locator('.card').count(),9)
 assert.match(await fr.innerText(),/Quatre modèles XLSX modifiables/)
 assert.match(await fr.innerText(),/Non disponible à la vente/)
 const es=page.locator('details.offline-language[lang=es]')
 await es.locator('summary').click()
 assert.equal(await es.locator('.card').count(),9)
 assert.match(await es.innerText(),/Cuatro plantillas XLSX editables/)
 assert.match(await es.innerText(),/No está a la venta/)
 assert.equal(await page.locator('script,form,a[href="/account"]').count(),0)
 assert.equal(clientRequests.length,clientBefore,'offline fallback issued a data request')
 assert.deepEqual(requestPaths.slice(before).filter(path=>!['/favicon.ico','/service-worker.js'].includes(path)),[],'offline fallback sent unexpected network request')
 console.log('Offline fallback background requests:', requestPaths.slice(before))
 await page.setViewportSize({width:320,height:800})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await context.setOffline(false)
 await page.goto(url)
 assert.equal(await page.locator('#launch-language').inputValue(),'fr')
 assert.equal(await page.locator('#compare-packs .launch-compare-item').count(),2)
 assert.deepEqual(errors,[])
 console.log('PASS: actual Webstore EN/FR/ES locale, canonical SKUs, accent-aware search, translated comparison, four viewport widths, local persistence and no-network loaded-page/offline reload with all nine public packs per language.')
}finally{await browser?.close();await new Promise(r=>server.close(r))}

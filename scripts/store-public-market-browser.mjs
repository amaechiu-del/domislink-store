// Local compiled public UI -> actual Pages gateway -> actual Store Worker -> disposable SQLite.
// No external services, production credentials, real user records, or live purchases.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {resolve,extname,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createStoreWorker} from '../apps/api/worker.mjs'
import {handlePublicCatalogGateway} from '../functions/v1/store/public-catalog.js'
const root=fileURLToPath(new URL('../apps/web/dist/',import.meta.url))
const migrations=new URL('../apps/api/migrations/',import.meta.url)
const db=new DatabaseSync(':memory:')
for(const name of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort())db.exec(readFileSync(new URL(name,migrations),'utf8'))
db.exec("INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','owner-a',1),('tenant-b','merchant-b','owner-b',1)")
db.exec("INSERT INTO store_buyer_memberships VALUES('tenant-a','agent',1); INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent','fixture-agent','approved')")
const add=db.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,category,description,decision,public_consent,public_visible,public_id) VALUES(?,?,?,?,?,?,2500,?,'books','Synthetic browser fixture only','approved',?,?,?)")
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
for(let i=1;i<=27;i++)add.run('tenant-a','merchant-a','s'+i,'sku'+i,'GB','Fixture guide '+i,'GBP',1,1,id(i))
add.run('tenant-a','merchant-a','s28','sku28','GB','Fixture USD offer','USD',1,1,id(28))
add.run('tenant-a','merchant-a','s29','sku29','US','Fixture US market','USD',1,1,id(29))
add.run('tenant-b','merchant-b','s30','sku30','GB','Foreign tenant secret','GBP',1,1,id(30))
add.run('tenant-a','merchant-a','s31','sku31','GB','Unpublished secret','GBP',0,0,id(31))
const d1={prepare(query){const statement=db.prepare(query);return {bind(...args){return {async first(){return statement.get(...args)??null},async all(){return {results:statement.all(...args)}}}}}}}
let external=0,enabled=true
const worker=createStoreWorker(async()=>{external++;throw Error('External service not authorized for fixture')})
const workerEnv={STORE_DB:d1,STORE_TENANT_ID:'tenant-a',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true'}
const boundEnv={STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:'true',STORE_PUBLIC_CATALOG_GATEWAY_MODE:'production',STORE_CATALOG_API:{fetch:request=>worker.fetch(request,workerEnv)}}
const requests=[]
const mimes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
const server=createServer(async(req,res)=>{
 const target=new URL(req.url,'http://localhost')
 if(target.pathname==='/v1/store/public-catalog'){
  requests.push(target.search)
  const reply=await handlePublicCatalogGateway(new Request('https://webstore.domislink.com'+target.pathname+target.search,{method:req.method}),enabled?boundEnv:{})
  res.writeHead(reply.status,Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));return
 }
 if(req.method!=='GET'){res.writeHead(405).end();return}
 const file=resolve(root,'.'+(target.pathname==='/'?'/index.html':target.pathname))
 if(!file.startsWith(resolve(root)+sep)){res.writeHead(404).end();return}
 try{if(!statSync(file).isFile())throw Error();res.writeHead(200,{'Content-Type':mimes[extname(file)]||'application/octet-stream'}).end(readFileSync(file))}
 catch{res.writeHead(404).end()}
})
const pw=process.env.STORE_PLAYWRIGHT,bin=process.env.STORE_CHROMIUM
if(!pw||!bin)throw Error('Set STORE_PLAYWRIGHT and STORE_CHROMIUM')
const module=await import(pathToFileURL(pw).href)
const chromium=module.chromium??module.default?.chromium
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:bin,args:['--no-sandbox','--disable-dev-shm-usage']})
 const context=await browser.newContext({viewport:{width:320,height:800},isMobile:true,hasTouch:true})
 const page=await context.newPage();const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.goto(url)
 const scope=page.locator('#published')
 const country=scope.getByLabel('Shopping market (country code)')
 const currency=scope.getByLabel('Product currency')
 const browse=scope.getByRole('button',{name:'Browse published products'})
 const cards=scope.locator('.public-product')
 const status=scope.getByRole('status')
 await scope.getByText('Choose a market and browse published products.').waitFor()
 assert.equal(await country.inputValue(),'')
 assert.equal(await browse.isEnabled(),false)
 assert.equal(requests.length,0,'no default-country request')
 await country.fill('gb')
 await currency.selectOption('GBP')
 await browse.click()
 await scope.getByRole('heading',{name:'Fixture guide 25',exact:true}).waitFor()
 assert.equal(await cards.count(),25)
 assert.equal(requests[0],'?country=GB&currency=GBP')
 assert.match(await cards.first().innerText(),/GBP/)
 assert.doesNotMatch(await scope.innerText(),/secret|Fixture USD offer/)
 await scope.getByRole('button',{name:'More products'}).click()
 await scope.getByRole('heading',{name:'Fixture guide 27',exact:true}).waitFor()
 assert.equal(await cards.count(),27)
 assert.equal(requests[1],'?country=GB&currency=GBP&after='+id(25))
 assert.equal(await scope.getByRole('button',{name:'More products'}).count(),0)
 assert.equal(await cards.first().getByRole('link',{name:'Open product in your account'}).getAttribute('href'),'/account?product='+id(1)+'&country=GB')
 await currency.selectOption('USD')
 assert.equal(await cards.count(),0,'currency edit clears stale results')
 await browse.click()
 await scope.getByRole('heading',{name:'Fixture USD offer'}).waitFor()
 assert.equal(await cards.count(),1)
 await country.fill('US')
 await browse.click()
 await scope.getByRole('heading',{name:'Fixture US market'}).waitFor()
 assert.equal(await cards.count(),1)
 await country.fill('SG')
 await browse.click()
 await scope.getByText('No published products match these filters in the selected market.').waitFor()
 await currency.selectOption('')
 await browse.click()
 await scope.getByText('No approved products published in this market yet.').waitFor()
 assert.equal(await cards.count(),0)
 enabled=false
 await browse.click()
 await status.filter({hasText:/Published catalog is not available yet/}).waitFor()
 assert.equal(await cards.count(),0)
 assert.equal(await scope.getByText('No approved products published in this market yet.').count(),0)
 enabled=true
 await country.fill('GB')
 await currency.selectOption('GBP')
 await browse.click()
 await scope.getByRole('heading',{name:'Fixture guide 25',exact:true}).waitFor()
 await context.setOffline(true)
 await browse.click()
 await status.filter({hasText:/Published catalog is not available yet/}).waitFor()
 assert.equal(await cards.count(),0,'offline must not expose stale listings')
 await context.setOffline(false)
 await page.goto(url+'/?agent=fixture-agent')
 await scope.getByRole('heading',{name:'Choose a market to verify this storefront'}).waitFor()
 assert.equal(await country.inputValue(),'')
 await country.fill('GB')
 await browse.click()
 await scope.getByRole('heading',{name:'Storefront: fixture-agent'}).waitFor()
 assert.match(await requests.at(-1),/agent=fixture-agent/)
 assert.match(await cards.first().getByRole('link',{name:'Open product in your account'}).getAttribute('href'),/agent=fixture-agent/)
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:800})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width)
 }
 assert.deepEqual(errors,[])
 assert.equal(external,0)
 console.log('PASS: actual compiled public UI, gateway, Worker, all 31 migrations; 4 viewports, explicit market, currency, 27-item cursor, tenant isolation, 503/no-stock distinction, offline, storefront attribution.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));db.close()}

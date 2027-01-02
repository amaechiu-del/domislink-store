// Actual compiled Webstore account entrypoint. Synthetic identity, catalog and
// agent responses are isolated from production; no external message is sent.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {resolve,extname,sep} from 'node:path'
const pw=process.env.STORE_PLAYWRIGHT,bin=process.env.STORE_CHROMIUM
if(!pw||!bin)throw Error('Set STORE_PLAYWRIGHT and STORE_CHROMIUM')
const {chromium}=await import(pathToFileURL(pw).href)
const root=fileURLToPath(new URL('../apps/web/dist/',import.meta.url))
const origin='https://store-review.invalid'
const browser=await chromium.launch({executablePath:bin,args:['--no-sandbox','--disable-dev-shm-usage']})
let suspended=false,empty=false,catalogEnabled=true,authenticatedReads=0,publicReads=0
const errors=[],unexpected=[]
async function open(){
 const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true,acceptDownloads:true})
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(({origin})=>{
  if(location.origin===origin){
   sessionStorage.setItem('domislink-store-pkce',JSON.stringify({verifier:'a'.repeat(43),state:'fixture-state',clientId:'fixture-only',redirectUri:origin+'/account',createdAt:Date.now()}))
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('no permission')}},configurable:true})
  }
 },{origin})
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url())
  const json=(body,status=200,headers={})=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(body)})
  if(u.origin==='https://sso.domislink.com'&&u.pathname==='/oauth/token'){assert.equal(req.method(),'POST');return json({access_token:'synthetic-token',token_type:'Bearer'},200,{'access-control-allow-origin':origin})}
  // The original Webstore stylesheet already imports these font families.
  // Block that exact unauthenticated stylesheet; do not contact the provider.
  if(u.origin==='https://fonts.googleapis.com'&&u.pathname==='/css2'&&req.method()==='GET'&&req.resourceType()==='stylesheet'&&
     [...u.searchParams.keys()].join(',')==='family,family,display'&&u.searchParams.getAll('family').join('|')==='DM Sans:wght@400;500;600;700|DM Serif Display:ital@0;1'&&u.searchParams.get('display')==='swap')return route.abort()
  if(u.origin!==origin){unexpected.push(u.origin);return route.abort()}
  if(u.pathname==='/v1/store/public-catalog'){
   publicReads++;assert.equal(req.headers().authorization,undefined)
   assert.equal(req.method(),'GET');assert.deepEqual([...u.searchParams.keys()].sort(),['agent','country'])
   assert.equal(u.searchParams.get('agent'),'fixture-agent')
   return json({country_code:u.searchParams.get('country'),agent_slug:'fixture-agent',checkout_enabled:false,next_cursor:null,items:empty?[]:[{public_id:'00000000-0000-4000-8000-000000000001',title:'Fixture guide',category:'books',description:'',amount_minor:2500,currency:'GBP'}]})
  }
  if(u.pathname.startsWith('/v1/store/')){
   assert.equal(req.method(),'GET');assert.equal(req.headers().authorization,'Bearer synthetic-token')
   if(u.pathname.endsWith('/session'))return json({authenticated:true,sandbox_checkout:true,resellers:true,public_catalog:catalogEnabled})
   if(u.pathname.endsWith('/preferences'))return json({selection:{locale:'en'}})
   if(u.pathname.endsWith('/reseller-enrollment')){authenticatedReads++;return json({slug:'fixture-agent',state:suspended?'suspended':'approved',subject:'private-subject'})}
   return json({},404)
  }
  const file=resolve(root,u.pathname==='/account'?'index.html':'.'+u.pathname)
  if(!file.startsWith(root.endsWith(sep)?root:root+sep))return route.abort()
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'}[extname(file)]
  try{return route.fulfill({contentType:mime??'application/octet-stream',body:readFileSync(file)})}catch{return route.abort()}
 })
 await page.goto(origin+'/account?code=fixture&state=fixture-state')
 await page.getByRole('button',{name:'Check my agent status'}).click()
 return page
}
try{
 const page=await open()
 const region=page.getByRole('region',{name:'Share my approved storefront'})
 await region.getByRole('button',{name:'Verify storefront and prepare card'}).waitFor()
 assert.equal(await region.getByRole('button',{name:'Verify storefront and prepare card'}).isEnabled(),false)
 assert.equal(await region.getByLabel('Public storefront link').count(),0)
 await region.getByLabel('Market code for sharing').fill('GB')
 empty=true
 await region.getByRole('button',{name:'Verify storefront and prepare card'}).click()
 await page.getByText('No approved published products are available in this market.',{exact:true}).waitFor()
 assert.equal(await region.getByLabel('Public storefront link').count(),0)
 empty=false
 await region.getByRole('button',{name:'Verify storefront and prepare card'}).click()
 const canonical='https://webstore.domislink.com/?agent=fixture-agent#published'
 await region.getByLabel('Public storefront link').waitFor()
 assert.equal(await region.getByLabel('Public storefront link').inputValue(),canonical)
 assert.ok(await region.getByRole('img',{name:'QR code for public storefront'}).isVisible())
 assert.equal(await region.getByRole('button',{name:'Prepare WhatsApp draft'}).isEnabled(),false)
 await region.getByLabel('Message style').selectOption('discovery')
 await region.getByText('I will share only with people who asked for or consented to the message.',{exact:true}).click()
 await region.getByRole('button',{name:'Prepare WhatsApp draft'}).click()
 const whatsApp=region.getByRole('link',{name:/Open WhatsApp draft/})
 await whatsApp.waitFor()
 const href=new URL(await whatsApp.getAttribute('href'))
 assert.equal(href.origin,'https://wa.me');assert.deepEqual([...href.searchParams.keys()],['text'])
 assert.match(href.searchParams.get('text'),/Discover currently published products/)
 assert.ok(href.searchParams.get('text').includes(canonical))
 await region.getByRole('button',{name:'Copy public storefront link'}).click()
 await region.getByText('Select and copy the link below.',{exact:true}).waitFor()
 const [download]=await Promise.all([page.waitForEvent('download'),region.getByRole('button',{name:'Download share card (SVG)'}).click()])
 assert.equal(download.suggestedFilename(),'domislink-storefront-fixture-agent.svg')
 const card=readFileSync(await download.path(),'utf8')
 assert.match(card,/fixture-agent/);assert.doesNotMatch(card,/private-subject|synthetic-token|<script/)
 for(const width of [320,360,390,768]){await page.setViewportSize({width,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width)}
 await region.getByLabel('Market code for sharing').fill('US')
 assert.equal(await region.getByLabel('Public storefront link').count(),0)
 await region.getByRole('button',{name:'Verify storefront and prepare card'}).click()
 await region.getByLabel('Public storefront link').waitFor()
 suspended=true
 await region.getByRole('button',{name:'Copy public storefront link'}).click()
 await page.getByText('Your storefront is not currently approved.',{exact:true}).waitFor()
 assert.equal(await region.getByLabel('Public storefront link').count(),0)
 assert.equal(await whatsApp.count(),0)
 await page.getByRole('button',{name:'Check my agent status'}).click()
 await page.getByText('Status: suspended',{exact:true}).waitFor()
 assert.equal(await region.count(),0)
 assert.ok(authenticatedReads>publicReads)
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
 await page.close()
 suspended=false;catalogEnabled=false
 const noCatalog=await open()
 await noCatalog.getByText('Storefront sharing is unavailable until the public catalog service is connected.',{exact:true}).waitFor()
 assert.equal(await noCatalog.getByRole('region',{name:'Share my approved storefront'}).count(),0)
 console.log('PASS: verified-market business card, canonical QR link, consent-only WhatsApp draft, copy fallback, SVG download, stale/empty/suspended and unavailable catalogue gates at 320–768px; no external send.')
}finally{await browser.close()}

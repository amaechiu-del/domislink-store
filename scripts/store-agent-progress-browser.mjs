// Local compiled review bundle only; all identity and account responses are synthetic.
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
let denied=false,suspended=false,reads=0
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,isMobile:true})
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(({origin})=>{if(location.origin===origin)sessionStorage.setItem('domislink-store-pkce',JSON.stringify({verifier:'a'.repeat(43),state:'fixture-state',clientId:'fixture-only',redirectUri:origin+'/account',createdAt:Date.now()}))},{origin})
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url())
  const json=(body,status=200,headers={})=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(body)})
  if(u.origin==='https://sso.domislink.com'&&u.pathname==='/oauth/token'){assert.equal(req.method(),'POST');return json({access_token:'synthetic-token',token_type:'Bearer'},200,{'access-control-allow-origin':origin})}
  if(u.origin!==origin)return route.abort()
  if(u.pathname.startsWith('/v1/store/')){
   assert.equal(req.method(),'GET');assert.equal(req.headers().authorization,'Bearer synthetic-token')
   if(u.pathname.endsWith('/session'))return json({authenticated:true,sandbox_checkout:true,resellers:true,reseller_finance:true})
   if(u.pathname.endsWith('/preferences'))return json({selection:{locale:'en'}})
   if(u.pathname.endsWith('/reseller-enrollment'))return json({slug:'fixture-agent',state:suspended?'suspended':'approved'})
   if(u.pathname.endsWith('/reseller-progress')){
    reads++;assert.equal(u.search,'');if(denied)return route.fulfill({status:404,body:''})
    return json({evidence:'sandbox_only',scope:'approved_agent',payouts_enabled:false,items:[{currency:'NGN',admitted_checkouts:6,awaiting_verification:1,verified_unallocated:1,allocated:1,reversed:1,refunded_unallocated:1,needs_review:1}]})
   }
   return json({},404)
  }
  const file=resolve(root,u.pathname==='/account'? 'index.html':'.'+u.pathname)
  if(!file.startsWith(root.endsWith(sep)?root:root+sep))return route.abort()
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'}[extname(file)]
  try{return route.fulfill({contentType:mime??'application/octet-stream',body:readFileSync(file)})}catch{return route.abort()}
 })
 await page.goto(origin+'/account?code=fixture&state=fixture-state')
 await page.getByRole('button',{name:'Check my agent status'}).click()
 await page.getByRole('button',{name:'Refresh referral status'}).click()
 const region=page.getByRole('region',{name:'My referral status'})
 await region.getByRole('heading',{name:'NGN · 6 admitted checkouts'}).waitFor()
 for(const label of ['Awaiting verification','Verified without allocation','Current test allocations','Reversed test allocations','Refunded without allocation','Needs reconciliation review']){
  assert.equal(await region.locator('dt').filter({hasText:label}).count(),1)
 }
 assert.deepEqual(await region.locator('dd').allTextContents(),['1','1','1','1','1','1'])
 assert.ok((await region.getByRole('button',{name:'Refresh referral status'}).boundingBox()).height>=44)
 for(const width of [320,360,390,768]){await page.setViewportSize({width,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width)}
 console.log('PASS: actual compiled account at 320–768px shows six exclusive sandbox states and a 44px refresh target')
 denied=true
 await region.getByRole('button',{name:'Refresh referral status'}).click()
 await page.getByText('This item is unavailable.',{exact:true}).waitFor()
 assert.equal(await region.locator('dd').count(),0)
 suspended=true;await page.getByRole('button',{name:'Check my agent status'}).click()
 await page.getByText('Status: suspended',{exact:true}).waitFor()
 assert.equal(await region.count(),0)
 assert.equal(reads,2);assert.deepEqual(errors,[])
 console.log('PASS: unavailable/revoked status clears prior counts; suspended agent cannot see report; no browser errors')
}finally{await browser.close()}

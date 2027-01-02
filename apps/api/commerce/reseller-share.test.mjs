import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareStorefrontShare,storefrontLink,storefrontQr,storefrontCardSvg,campaignText,whatsappDraft} from '../../../shared/storefront-share.mjs'
const agent='fixture-agent',country='GB'
const item={public_id:'00000000-0000-4000-8000-000000000001',title:'Public guide',description:'Approved',category:'books',amount_minor:2500,currency:'GBP'}
const page={country_code:country,agent_slug:agent,checkout_enabled:false,next_cursor:null,items:[item]}
const readEnrollment=async()=>({slug:agent,state:'approved'}),readCatalog=async()=>page
const prepare=(overrides={})=>prepareStorefrontShare({slug:agent,country,readEnrollment,readCatalog,...overrides})
test('share card checks the current approved enrollment twice and exact published market; does not copy private fields',async()=>{
 const calls=[]
 const card=await prepare({readEnrollment:async()=>{calls.push('enrollment');return {slug:agent,state:'approved',subject:'private-buyer'}},readCatalog:async scope=>{calls.push(scope);return {...page,items:[{...item,merchant_id:'private-merchant'}]}}})
 assert.deepEqual(calls,['enrollment',{country,agent},'enrollment'])
 assert.equal(card.url,'https://webstore.domislink.com/?agent=fixture-agent#published')
 assert.equal(card.country,country)
 assert.ok(Number.isFinite(card.checkedAt))
 assert.doesNotMatch(JSON.stringify(card),/private|amount_minor|public_id|merchant/)
 assert.deepEqual(Object.keys(card).sort(),['checkedAt','country','slug','url'])
 assert.ok(Object.isFrozen(card))
})
test('share preparation fails closed for unapproved, suspended, mismatched, withdrawn, empty, and unavailable storefronts',async()=>{
 for(const entry of [null,{slug:agent,state:'pending'},{slug:agent,state:'suspended'},{slug:'other-agent',state:'approved'}]){
  await assert.rejects(prepare({readEnrollment:async()=>entry,readCatalog:async()=>assert.fail('do not read catalog before approval')}),/not currently approved/)
 }
 for(const bad of [{...page,agent_slug:'other-agent'},{...page,country_code:'US'},{...page,checkout_enabled:true},{...page,items:[]},{...page,items:[{...item,currency:'bogus'}]}])await assert.rejects(prepare({readCatalog:async()=>bad}))
 await assert.rejects(prepare({readCatalog:async()=>{throw Error('unavailable')}}),/unavailable/)
 let n=0
 await assert.rejects(prepare({readEnrollment:async()=>({slug:agent,state:++n===1?'approved':'suspended'})}),/not currently approved/)
 for(const slug of ['../bad','a','abc?token=1','A-agent','a'.repeat(41)])assert.throws(()=>storefrontLink(slug))
 for(const c of ['','gb','GB?token=1'])await assert.rejects(prepare({country:c}))
})
test('local marketing styles disclose showcase-only status and WhatsApp draft requires explicit consent; no sender or tracking data',async()=>{
 const card=await prepare()
 for(const style of ['introduction','discovery']){
  const message=campaignText(card,style)
  assert.match(message,/Choose market GB/)
  assert.match(message,/no checkout or guaranteed availability/)
  const u=new URL(whatsappDraft(card,style,true))
  assert.equal(u.origin,'https://wa.me');assert.equal(u.pathname,'/')
  assert.deepEqual([...u.searchParams.keys()],['text'])
  assert.equal(u.searchParams.get('text'),message)
  assert.match(message,/https:\/\/webstore\.domislink\.com\/\?agent=fixture-agent#published/)
 }
 assert.notEqual(campaignText(card,'introduction'),campaignText(card,'discovery'))
 for(const consent of [false,undefined,'true'])assert.throws(()=>whatsappDraft(card,'introduction',consent),/consent/)
 assert.throws(()=>campaignText(card,'unknown'))
 for(const url of ['https://evil.invalid/','https://webstore.domislink.com/?agent=other-agent#published',card.url+'&token=secret'])assert.throws(()=>campaignText({...card,url},'introduction'))
})

// Read the generated square's actual format information and masked payload
// rather than comparing an image generated twice by the same encoder. The
// bounded storefront URLs use byte-mode QR versions 3–5, each one L-mode block.
function decodeQuietZoneQr({size,path}){
 const n=size-8,version=(n-17)/4
 assert.ok(Number.isInteger(version)&&version>=3&&version<=5)
 const grid=Array.from({length:n},()=>Array(n).fill(0))
 const marks=[...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)]
 assert.equal(marks.map(m=>m[0]).join(''),path)
 for(const [_,x,y] of marks){
  const c=Number(x)-4,r=Number(y)-4
  assert.ok(c>=0&&r>=0&&c<n&&r<n,'QR quiet zone is four modules')
  assert.equal(grid[r][c],0);grid[r][c]=1
 }
 const reserved=Array.from({length:n},()=>Array(n).fill(false))
 const rect=(r0,c0,h,w)=>{for(let r=r0;r<r0+h;r++)for(let c=c0;c<c0+w;c++)reserved[r][c]=true}
 rect(0,0,8,8);rect(0,n-8,8,8);rect(n-8,0,8,8)
 rect(n-9,n-9,5,5)
 for(let i=8;i<n-8;i++)reserved[6][i]=reserved[i][6]=true
 let format=0
 for(let i=0;i<15;i++){
  const r=i<6?i:i<8?i+1:n-15+i
  const c=i<8?n-i-1:i===8?7:14-i
  format|=grid[r][8]<<i
  assert.equal(grid[r][8],grid[8][c],'both QR format copies agree')
  reserved[r][8]=reserved[8][c]=true
 }
 reserved[n-8][8]=true
 const info=(format^0x5412)>>>10
 assert.equal(info>>>3,1)
 const mask=info&7
 const maskAt=[
  (r,c)=>(r+c)%2===0,r=>r%2===0,(_,c)=>c%3===0,(r,c)=>(r+c)%3===0,
  (r,c)=>(Math.floor(r/2)+Math.floor(c/3))%2===0,(r,c)=>(r*c)%2+(r*c)%3===0,
  (r,c)=>((r*c)%2+(r*c)%3)%2===0,(r,c)=>((r*c)%3+(r+c)%2)%2===0
 ][mask]
 const bits=[]
 let upwards=true
 for(let col=n-1;col>0;col-=2){
  if(col===6)col--
  for(let i=0;i<n;i++){
   const r=upwards?n-1-i:i
   for(const c of [col,col-1])if(!reserved[r][c])bits.push(grid[r][c]^Number(maskAt(r,c)))
  }
  upwards=!upwards
 }
 let index=0
 const read=count=>{let value=0;for(let i=0;i<count;i++)value=(value<<1)|bits[index++];return value}
 assert.equal(read(4),4,'byte-mode')
 const bytes=read(8)
 let text=''
 for(let i=0;i<bytes;i++)text+=String.fromCharCode(read(8))
 return text
}
test('rendered QR data really encodes the exact canonical storefront link; SVG contains no external assets or script',()=>{
 for(const slug of ['abc','fixture-agent','very-long-agent-name-for-a-global-store1']){
  const card={slug,country,url:storefrontLink(slug)}
  const qr=storefrontQr(card)
  assert.equal(decodeQuietZoneQr(qr),card.url)
  const svg=storefrontCardSvg(card)
  assert.match(svg,/width="640" height="360"/)
  assert.ok(svg.includes(qr.path))
  assert.doesNotMatch(svg,/<script|<image|href=|onload=|data:|private/)
  assert.equal(storefrontCardSvg(card),svg)
 }
 assert.throws(()=>storefrontQr({slug:agent,country,url:'https://different.invalid/'}))
})

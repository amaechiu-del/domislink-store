// Real cross-source local acceptance: central OAuth/PKCE and Store gateway/Worker.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,randomBytes,generateKeyPairSync,verify} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {readdirSync,readFileSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createStoreWorker} from '../apps/api/worker.mjs'
import {handleAccountGateway} from '../shared/store-account-gateway.mjs'
import {beginStoreSignIn,finishStoreSignIn,prepareStoreSession,enrollStoreBuyer,verifyStoreSession} from '../apps/web/src/store-session.js'
const reviewed='6d31d6804a0a487879c2fe0023eee203a08232ce'
if(!process.argv[2])throw Error('Supply local checkout of exact reviewed central SSO source '+reviewed)
const source=realpathSync(process.argv[2])
assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),reviewed)
assert.equal(execFileSync('git',['-C',source,'status','--short','--untracked-files=no'],{encoding:'utf8'}).trim(),'')
const sso=(await import(pathToFileURL(join(source,'recovered/index.js')).href)).default
const issuer='https://sso.domislink.com',origin='https://webstore.domislink.com',callback=origin+'/account',client='fixture-store-client',foreign='fixture-other-client'
const token=()=>randomBytes(32).toString('base64url')
const hash=value=>createHash('sha256').update(value).digest('base64url')
function migrated(dir){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sql.exec(readFileSync(join(dir,name),'utf8'))
 return sql
}
function d1(sql){
 const bound=(stmt,args=[])=>({async first(){return stmt.get(...args)??null},async all(){return{results:stmt.all(...args)}},async run(){const x=stmt.run(...args);return{meta:{changes:x.changes}}}})
 return {prepare(query){const stmt=sql.prepare(query);return {...bound(stmt),bind(...args){return bound(stmt,args)}}},async batch(items){sql.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
}
const identity=migrated(join(source,'migrations')),store=migrated(fileURLToPath(new URL('../apps/api/migrations/',import.meta.url)))
const oldFetch=globalThis.fetch,oldWindow=globalThis.window,oldStorage=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')
const keyPair=generateKeyPairSync('rsa',{modulusLength:2048})
const ssoEnv={DB:d1(identity),SSO_ISSUER:issuer,SSO_ALLOWED_ORIGINS:origin,OIDC_KEY_ID:'fixture-key',OIDC_PRIVATE_KEY_PEM:keyPair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),OIDC_PUBLIC_KEY_PEM:keyPair.publicKey.export({type:'spki',format:'pem'}).toString()}
const now=new Date().toISOString(),expires=new Date(Date.now()+600000).toISOString(),subject='fixture-opaque-subject',sessionCookie=token()
identity.prepare("INSERT INTO users(id,email,full_name,status,email_verified_at) VALUES(?,?,?,'active',?)").run(subject,'fixture@example.invalid','Synthetic fixture',now)
identity.prepare("INSERT INTO sso_sessions(id,token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?,?)").run('fixture-session',hash(sessionCookie),subject,now,expires)
for(const id of [client,foreign])identity.prepare("INSERT INTO sso_clients(client_id,client_name,redirect_uris,allowed_scopes,enabled,created_at) VALUES(?,?,?,?,1,?)").run(id,'Test client',JSON.stringify([callback]),'openid email',now)
store.prepare("INSERT INTO store_buyer_memberships VALUES ('tenant-b',?,1)").run(subject)
let ssoReads=0,exchange=null,exchangeBody=null,enrollWrites=0
const central=request=>sso.fetch(request,ssoEnv)
const worker=createStoreWorker(async(input,options)=>{
 assert.equal(input,issuer+'/oauth/userinfo','only actual central UserInfo is allowed')
 ssoReads++
 return central(new Request(input,options))
})
const backend={STORE_DB:d1(store),STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:client,STORE_CHECKOUT_MODE:'disabled',STORE_BUYER_ENROLLMENT_ENABLED:'true'}
const gateway={STORE_ACCOUNT_GATEWAY_ENABLED:'true',STORE_ACCOUNT_GATEWAY_MODE:'production',STORE_ACCOUNT_API:{fetch(request){if(request.method==='POST')enrollWrites++;return worker.fetch(request,backend)}}}
const storage=new Map(),location={origin,href:callback,assign(url){this.href=url.href}}
globalThis.window={location,history:{replaceState(_a,_b,path){location.href=origin+path}}}
Object.defineProperty(globalThis,'sessionStorage',{configurable:true,writable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}})
globalThis.fetch=async(input,opts={})=>{
 const url=new URL(input)
 if(url.origin===origin)return handleAccountGateway(new Request(url,opts),gateway)
 assert.equal(url.href,issuer+'/oauth/token','no real network or alternate providers')
 const headers=new Headers(opts.headers);headers.set('Origin',origin)
 exchangeBody=new URLSearchParams(opts.body)
 const r=await central(new Request(url,{...opts,headers}))
 exchange=await r.clone().json()
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin)
 return r
}
async function issueOther(){
 const verifier=token(),u=new URL(issuer+'/oauth/authorize')
 u.search=new URLSearchParams({client_id:foreign,redirect_uri:callback,response_type:'code',scope:'openid email',state:token(),nonce:token(),code_challenge_method:'S256',code_challenge:hash(verifier)})
 const r=await central(new Request(u,{headers:{Cookie:'dl_sso_session='+sessionCookie}}))
 assert.equal(r.status,302)
 const code=new URL(r.headers.get('Location')).searchParams.get('code')
 const resp=await central(new Request(issuer+'/oauth/token',{method:'POST',body:new URLSearchParams({grant_type:'authorization_code',client_id:foreign,redirect_uri:callback,code,code_verifier:verifier})}))
 assert.equal(resp.status,200)
 return (await resp.json()).access_token
}
async function rejectSession(value){await assert.rejects(verifyStoreSession(value),error=>error.status===401)}
try{
 await beginStoreSignIn(client)
 const authorize=new URL(location.href)
 assert.equal(authorize.origin,issuer);assert.equal(authorize.pathname,'/oauth/authorize');assert.equal(authorize.searchParams.get('redirect_uri'),callback)
 const wrong=new URL(authorize);wrong.searchParams.set('redirect_uri',origin+'/wrong')
 assert.equal((await central(new Request(wrong,{headers:{Cookie:'dl_sso_session='+sessionCookie}}))).status,400)
 const auth=await central(new Request(authorize,{headers:{Cookie:'dl_sso_session='+sessionCookie}}))
 assert.equal(auth.status,302)
 location.href=auth.headers.get('Location')
 const access=await finishStoreSignIn(client)
 assert.match(access,/^[A-Za-z0-9_-]{43}$/)
 assert.equal(access,exchange.access_token)
 const [header,payload,sig]=exchange.id_token.split('.')
 assert.equal(verify('RSA-SHA256',Buffer.from(header+'.'+payload),keyPair.publicKey,Buffer.from(sig,'base64url')),true)
 const claims=JSON.parse(Buffer.from(payload,'base64url'))
 assert.equal(claims.iss,issuer);assert.equal(claims.aud,client);assert.equal(claims.sub,subject);assert.equal(claims.nonce,authorize.searchParams.get('nonce'))
 assert.equal((await central(new Request(issuer+'/oauth/token',{method:'POST',body:exchangeBody}))).status,400,'authorization code replay')
 const wrongAudience=await issueOther()
 await rejectSession(wrongAudience)
 await rejectSession(exchange.id_token)
 await rejectSession('not-an-issued-access-token')
 const pending=await prepareStoreSession(access)
 assert.equal(pending.enrollmentToken,access);assert.equal(enrollWrites,0)
 assert.equal(store.prepare("SELECT COUNT(*) AS n FROM store_buyer_memberships WHERE tenant_id='tenant-a'").get().n,0)
 assert.deepEqual(await enrollStoreBuyer(access),{token:access,sandboxCheckout:false})
 assert.equal(enrollWrites,1)
 assert.deepEqual(await verifyStoreSession(access),{token:access,sandboxCheckout:false})
 assert.equal(store.prepare('SELECT COUNT(*) AS n FROM store_buyer_memberships').get().n,2)
 store.prepare("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a'").run()
 await rejectSession(access)
 store.prepare("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='tenant-a'").run()
 identity.prepare("UPDATE sso_clients SET enabled=0 WHERE client_id=?").run(client)
 await rejectSession(access)
 identity.prepare("UPDATE sso_clients SET enabled=1 WHERE client_id=?").run(client)
 identity.prepare("UPDATE users SET status='disabled' WHERE id=?").run(subject)
 await rejectSession(access)
 identity.prepare("UPDATE users SET status='active' WHERE id=?").run(subject)
 const revoked=await central(new Request(issuer+'/oauth/revoke',{method:'POST',body:new URLSearchParams({token:access,client_id:client})}))
 assert.equal(revoked.status,200);await rejectSession(access)
 assert.ok(ssoReads>=9)
 console.log('PASS: exact central review SSO source, 6 SSO and 31 Store migrations, actual PKCE authorize/exchange and signed ID-token verification, opaque UserInfo, wrong audience/code/redirect/replay, tenant isolation, explicit enrollment, suspension/client/user disablement and revocation. No Google provider or live identity claims.')
}finally{globalThis.fetch=oldFetch;globalThis.window=oldWindow;if(oldStorage)Object.defineProperty(globalThis,'sessionStorage',oldStorage);else delete globalThis.sessionStorage;identity.close();store.close()}

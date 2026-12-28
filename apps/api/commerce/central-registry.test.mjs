import test from 'node:test'
import assert from 'node:assert/strict'
import {createRegistryReader} from './central-registry.mjs'

test('disabled Registry never sends credentials or calls a service',async()=>{
 const deny=()=>assert.fail('Unexpected request')
 assert.deepEqual(await createRegistryReader({REGISTRY:{fetch:deny}},deny)(),{registry:'not_configured'})
})
test('Registry reader uses dedicated service identity, exact reader scope and canonical record',async()=>{
 let calls=0,service={id:'webstore',repository:'amaechiu-del/domislink-store',base_url:'https://webstore.domislink.com'}
 const env={STORE_REGISTRY_ENABLED:'true',REGISTRY_CLIENT_ID:'store-reader',REGISTRY_CLIENT_SECRET:'fixture-secret',REGISTRY_SERVICE_ID:'webstore',
  REGISTRY:{async fetch(request){
    calls++
    assert.equal(request.url,'https://registry.internal/v1/services/webstore')
    assert.equal(request.headers.get('Authorization'),'Bearer registry-fixture')
    return Response.json({service})
  }}}
 const read=createRegistryReader(env,async(url,options)=>{
  assert.equal(url,'https://sso.domislink.com/oauth/token')
  assert.equal(options.body.get('scope'),'services:read')
  assert.equal(options.body.get('audience'),'domislink-central-services-registry')
  assert.equal(options.body.get('client_id'),'store-reader')
  return Response.json({access_token:'registry-fixture',token_type:'Bearer'})
 })
 assert.deepEqual(await read(),{registry:'record_matched'})
 service={...service,base_url:'https://wrong.domislink.com'}
 assert.deepEqual(await read(),{registry:'registration_mismatch'})
 assert.equal(calls,2)
})

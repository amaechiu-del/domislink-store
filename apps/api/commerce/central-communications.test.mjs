import test from 'node:test'
import assert from 'node:assert/strict'
import {createCommunicationsPreflight} from './central-communications.mjs'
test('disabled communications never contacts a provider',async()=>{
 assert.deepEqual(await createCommunicationsPreflight({COMMUNICATIONS:{fetch(){assert.fail('must not call')}}})(),{communications:'not_configured'})
})
test('preflight uses fixed application audience, strips private fields, and rejects bad counts',async()=>{
 let value={app:'webstore',audience:'buyers-staging',total:10,eligible:3,unsubscribed:2,recipients:['private@example.test']}
 const preflight=createCommunicationsPreflight({STORE_COMMUNICATIONS_ENABLED:'true',STORE_COMMUNICATIONS_AUDIENCE:'buyers-staging',
   COMMUNICATIONS:{async fetch(request){
    assert.equal(request.url,'https://communications.internal/v1/email/consent/preflight')
    assert.deepEqual(await request.json(),{app:'webstore',channel:'email',audience:'buyers-staging'})
    return Response.json(value)
   }}})
 assert.deepEqual(await preflight(),{communications:'preflight_verified',total:10,eligible:3,unsubscribed:2})
 value={...value,eligible:11}
 assert.deepEqual(await preflight(),{communications:'unavailable'})
 value={...value,eligible:3,app:'other'}
 assert.deepEqual(await preflight(),{communications:'unavailable'})
})

import test from 'node:test';import assert from 'node:assert/strict';
import {validateResellerProgress} from '../../../shared/store-reseller-progress.mjs';
const row={currency:'NGN',admitted_checkouts:3,awaiting_verification:1,verified_unallocated:0,allocated:1,reversed:1,refunded_unallocated:0,needs_review:0};
const report={evidence:'sandbox_only',scope:'approved_agent',payouts_enabled:false,items:[row]};
test('agent status UI accepts exact mutually exclusive counts; rejects unverified or monetary payloads',()=>{
 assert.equal(validateResellerProgress(report),report)
 for(const patch of [{currency:'ngn'},{allocated:-1},{allocated:2},{awaiting_verification:1.4},{agent_minor:123},{buyer:'synthetic'}])assert.throws(()=>validateResellerProgress({...report,items:[{...row,...patch}]}))
 for(const patch of [{scope:'tenant_owner'},{evidence:'live'},{payouts_enabled:true},{items:[row,row]},{unknown:true}])assert.throws(()=>validateResellerProgress({...report,...patch}))
 assert.deepEqual(validateResellerProgress({...report,items:[]}).items,[])
})

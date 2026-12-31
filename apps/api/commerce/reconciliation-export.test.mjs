import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reconciliationCsv} from '../../../shared/store-reconciliation-export.mjs'
test('reconciliation export preserves currencies, exact decimal strings and rejects formula injection',()=>{
 const row={allocated_orders:1,reversed_orders:0,allocated_agent_minor:'90071992547409910',reversed_agent_minor:'0'}
 const report={evidence:'sandbox_only',payouts_enabled:false,scope:'approved_agent',items:[{currency:'NGN',...row},{currency:'USD',...row,allocated_agent_minor:'10'}]}
 const csv=reconciliationCsv(report)
 assert.match(csv,/sandbox_only,approved_agent,NGN,1,0,90071992547409910,0/)
 assert.match(csv,/sandbox_only,approved_agent,USD,1,0,10,0/)
 assert.throws(()=>reconciliationCsv({...report,payouts_enabled:true}))
 assert.throws(()=>reconciliationCsv({...report,items:[{currency:'NGN',...row,allocated_agent_minor:'=1+1'}]}))
})

import {progressColumns,validateResellerProgress} from '../../../shared/store-reseller-progress.mjs'
import {reconciliationCsv} from '../../../shared/store-reconciliation-export.mjs'
import StoreResellerCuration from './StoreResellerCuration.jsx'
import StoreResellerShare from './StoreResellerShare.jsx'
import {useState} from 'react'
import {validStoreReferral} from './store-session'
export default function StoreReseller({busy,run,read,sandboxCheckout,finance,policyOwner,publicCatalog}){
 const [policy,setPolicy]=useState(null),[policyLoaded,setPolicyLoaded]=useState(false),[agentRate,setAgentRate]=useState(''),[platformRate,setPlatformRate]=useState(''),[ledger,setLedger]=useState(null),[report,setReport]=useState(null)
 const [agent,setAgent]=useState(null),[slug,setSlug]=useState(''),[sales,setSales]=useState(null),[statusChecked,setStatusChecked]=useState(false),[progress,setProgress]=useState(null)
 async function load(){
  setAgent(null);setStatusChecked(false);setSales(null);setProgress(null)
  if(!policyOwner){setLedger(null);setReport(null)}
  try{setAgent(await read('/v1/store/reseller-enrollment'))}catch(e){if(e.status!==404)throw e}
  setStatusChecked(true)
 }
 async function enroll(){if(!validStoreReferral(slug))throw new Error('Enter a valid storefront name.')
  setAgent(await read('/v1/store/reseller-enrollment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug})}))}
 async function loadProgress(){
  setProgress(null)
  setProgress(validateResellerProgress(await read('/v1/store/reseller-progress')))
 }
 async function loadReport(){
  setReport(null)
  const result=await read('/v1/store/reseller-reconciliation')
  reconciliationCsv(result)
  setReport(result)
 }
 function exportReport(){
  const url=URL.createObjectURL(new Blob([reconciliationCsv(report)],{type:'text/csv;charset=utf-8'}))
  const link=document.createElement('a');link.href=url;link.download='domislink-sandbox-reconciliation.csv';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section><h2>Sales agent storefront</h2>
 <p>Apply for independent approval. Financial allocations are sandbox-only; no payout services are enabled.</p>
 {finance&&policyOwner&&<section><h3>Sandbox fee policy</h3><button disabled={busy} onClick={()=>run(async()=>{setPolicy((await read('/v1/store/reseller-policy')).policy);setPolicyLoaded(true)})}>Load current policy</button>
 {policyLoaded&&<form onSubmit={e=>{e.preventDefault();run(async()=>{if(!agentRate.trim()||!platformRate.trim())throw new Error('Enter both rates explicitly.');setPolicy((await read('/v1/store/reseller-policy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expected_version:policy?.version??0,agent_bps:Number(agentRate),platform_bps:Number(platformRate)})})).policy)})}}>
 <p>Current version: {policy?.version??'Not configured'} {policy&&`Agent ${policy.agent_bps} bps, platform ${policy.platform_bps} bps`}. 100 basis points = 1%.</p>
 <label>Agent basis points <input type="number" min="0" max="10000" step="1" required value={agentRate} onChange={e=>setAgentRate(e.target.value)}/></label>
 <label>Platform basis points <input type="number" min="0" max="10000" step="1" required value={platformRate} onChange={e=>setPlatformRate(e.target.value)}/></label>
 <button disabled={busy}>Save new sandbox policy version</button></form>}</section>}
 {finance&&(policyOwner||agent?.state==='approved')&&<section><button disabled={busy} onClick={()=>run(async()=>setLedger(await read('/v1/store/reseller-ledger')))}>Read sandbox allocation ledger</button>
 {ledger?.evidence==='sandbox_only'&&<><ul>{ledger.items.map(row=><li key={row.order_id}>{row.currency} · agent {row.agent_minor} minor units · {row.state}{policyOwner&&` · merchant ${row.merchant_minor} · platform ${row.platform_minor}`}</li>)}</ul>
 {ledger.next_cursor&&<button disabled={busy} onClick={()=>run(async()=>setLedger(await read('/v1/store/reseller-ledger?'+new URLSearchParams({after:ledger.next_cursor}))))}>Next ledger page</button>}</>}</section>}
 {finance&&(policyOwner||agent?.state==='approved')&&<section><h3>Sandbox reconciliation</h3>
 <p>Current verified allocations and refunded reversals, by currency. Not cash, payouts or income.</p>
 <button disabled={busy} onClick={()=>run(loadReport)}>Refresh sandbox reconciliation</button>
 {report&&<><button disabled={busy} onClick={exportReport}>Export sandbox reconciliation CSV</button>
 {report.items.length===0?<p>No sandbox allocations.</p>:<ul>{report.items.map(row=><li key={row.currency}><strong>{row.currency}</strong> · {row.allocated_orders} allocated orders · {row.reversed_orders} reversed orders
 <p>Agent current {row.allocated_agent_minor} · reversed {row.reversed_agent_minor} (minor units)</p>
 {policyOwner&&<><p>Gross current {row.allocated_gross_minor} · reversed {row.reversed_gross_minor}</p><p>Platform current {row.allocated_platform_minor} · reversed {row.reversed_platform_minor}</p><p>Merchant current {row.allocated_merchant_minor} · reversed {row.reversed_merchant_minor}</p></>}
 </li>)}</ul>}</>}
 </section>}
 <button disabled={busy} onClick={()=>run(load)}>Check my agent status</button>
 {!statusChecked&&<p>Check your enrollment status before applying or sharing a storefront.</p>}
 {statusChecked&&!agent&&<form onSubmit={e=>{e.preventDefault();run(enroll)}}><label>Storefront name <input value={slug} maxLength={40} onChange={e=>setSlug(e.target.value)}/></label><button disabled={busy}>Apply</button></form>}
 {agent&&<p>Status: {agent.state}</p>}
 {agent?.state==='approved'&&publicCatalog&&<StoreResellerShare key={agent.slug} slug={agent.slug} busy={busy} run={run} read={read}/>}
 {agent?.state==='approved'&&!publicCatalog&&<p>Storefront sharing is unavailable until the public catalog service is connected.</p>}
 {agent?.state==='approved'&&publicCatalog&&<StoreResellerCuration busy={busy} run={run} read={read}/>}
 {agent?.state==='approved'&&sandboxCheckout&&finance&&<section aria-labelledby="referral-progress-title"><h3 id="referral-progress-title">My referral status</h3>
 <p>Counts of admitted sandbox checkouts only, as last recorded locally. No unstarted quotes, buyer details, actual income, or payout. Review counts do not verify payment; refund status may change after reconciliation.</p>
 <button disabled={busy} type="button" style={{minHeight:44}} onClick={()=>run(loadProgress)}>Refresh referral status</button>
 {progress&&<div role="status" aria-live="polite">{progress.items.length===0?<p>No admitted sandbox checkouts for your storefront.</p>:progress.items.map(row=><article key={row.currency} className="store-receipt-details"><h4>{row.currency} · {row.admitted_checkouts} admitted {row.admitted_checkouts===1?'checkout':'checkouts'}</h4><dl>{progressColumns.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{row[key]}</dd></div>)}</dl></article>)}</div>}
 </section>}
 {agent?.state==='approved'&&sandboxCheckout&&<button disabled={busy} onClick={()=>run(async()=>setSales(await read('/v1/store/reseller-sales')))}>See verified sandbox sales</button>}
 {agent?.state==='approved'&&sales?.evidence==='sandbox_only'&&<ul>{sales.items.map(row=><li key={row.country_code+row.currency}>{row.country_code} · {row.currency} · {row.verified_sales} verified test sales</li>)}</ul>}
 </section>
}

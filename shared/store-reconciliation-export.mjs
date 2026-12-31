export function reconciliationCsv(report){
 if(report?.evidence!=='sandbox_only'||report.payouts_enabled!==false||!['tenant_owner','approved_agent'].includes(report.scope)||!Array.isArray(report.items))throw Error('Invalid sandbox report.')
 const fields=['currency','allocated_orders','reversed_orders','allocated_agent_minor','reversed_agent_minor']
 if(report.scope==='tenant_owner')for(const field of ['gross','platform','merchant'])fields.push('allocated_'+field+'_minor','reversed_'+field+'_minor')
 return ['evidence,scope,'+fields.join(','),...report.items.map(row=>{
  if(!/^[A-Z]{3}$/.test(row.currency)||fields.slice(1).some(key=>!/^\d+$/.test(String(row[key]))))throw Error('Invalid sandbox report row.')
  return ['sandbox_only',report.scope,...fields.map(key=>row[key])].join(',')
 })].join('\r\n')+'\r\n'
}

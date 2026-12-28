import {createPreferenceController} from '../../../shared/domislink-sdk/preferences.mjs'
import {adoption,preferenceOptions} from '../../../shared/store-adoption.mjs'
export function storePreferences(db,identity,acceptLanguage) {
  const scope=[identity.tenantId,identity.buyerSubject]
  return createPreferenceController({
    adoptionEngine:adoption,
    context:{acceptLanguage},
    async readPreferences(){
      const row=await db.prepare(`SELECT preferences.locale,preferences.currency
        FROM store_buyer_memberships AS member LEFT JOIN store_buyer_preferences AS preferences USING(tenant_id,buyer_subject)
        WHERE member.tenant_id=? AND member.buyer_subject=? AND member.active=1`).bind(...scope).first()
      if(!row)throw new Error('download_unavailable')
      return {...(row.locale?{locale:row.locale}:{}),...(row.currency?{currency:row.currency}:{})}
    },
    async writePreferences(value){
      const saved=await db.prepare(`INSERT INTO store_buyer_preferences(tenant_id,buyer_subject,locale,currency)
        SELECT tenant_id,buyer_subject,?,? FROM store_buyer_memberships WHERE tenant_id=? AND buyer_subject=? AND active=1
        ON CONFLICT(tenant_id,buyer_subject) DO UPDATE SET locale=excluded.locale,currency=excluded.currency
        RETURNING locale,currency`).bind(value.locale??null,value.currency??null,...scope).first()
      if(!saved)throw new Error('download_unavailable')
    }
  })
}
export async function preferencesResponse(db,identity,acceptLanguage,input) {
  const controller=storePreferences(db,identity,acceptLanguage)
  try{
    const selection=input===undefined?await controller.get():await controller.set(input)
    return {selection,options:preferenceOptions}
  }catch(error){
    if(error instanceof TypeError||error instanceof RangeError)throw new Error('invalid_order')
    throw error
  }
}

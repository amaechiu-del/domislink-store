import {useEffect,useState} from 'react'
import {applyLocale} from '../../../shared/store-adoption.mjs'

export default function StorePreferences({busy,run,read,onSelection}){
  const [data,setData]=useState(null)
  const [locale,setLocale]=useState('')
  const [currency,setCurrency]=useState('')
  // The account page renders English until a complete Store bundle is reviewed.
  useEffect(()=>{applyLocale(document,'en')},[])
  function adopt(value){
    if(!value?.selection || !Array.isArray(value.options?.locales)||!Array.isArray(value.options?.currencies) ||
      value.selection.locale!=='en')throw new Error('Store preferences could not be verified.')
    setData(value)
    setLocale(value.selection.preferredLocale??'')
    setCurrency(value.selection.currencySource==='user'?value.selection.currency:'')
    applyLocale(document,value.selection.locale)
    onSelection(value.selection)
  }
  async function load(){adopt(await read('/v1/store/preferences'))}
  async function save(){
    adopt(await read('/v1/store/preferences',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({locale:locale||null,currency:currency||null})}))
  }
  return <section>
    <h2>Language and currency</h2>
    <button disabled={busy} onClick={()=>run(load)}>Load account preferences</button>
    {data && <form onSubmit={event=>{event.preventDefault();run(save)}}>
      <label>Preferred language
        <select value={locale} onChange={event=>setLocale(event.target.value)} disabled={busy}>
          <option value="">Automatic (English fallback)</option>
          {data.options.locales.map(code=><option key={code} value={code}>
            {new Intl.DisplayNames(['en'],{type:'language'}).of(code)}{code==='en'?'':' (English fallback)'}
          </option>)}
        </select>
      </label>
      <label>Preferred product currency
        <select value={currency} onChange={event=>setCurrency(event.target.value)} disabled={busy}>
          <option value="">All available currencies</option>
          {data.options.currencies.map(code=><option key={code}>{code}</option>)}
        </select>
      </label>
      <button disabled={busy}>Save preferences</button>
      <p>Available languages use shared DomisLink preference rules. Only English is fully translated in this Store build. Currency filters existing offers; it never converts or modifies checkout prices.</p>
    </form>}
  </section>
}

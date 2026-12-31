import {useState} from 'react'
import {parseDraftImport,draftImportBytes,draftImportLimit} from '../../../shared/store-draft-import.mjs'
const send=rows=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rows})})
export default function StoreDraftImport({path,busy,run,read,reload}){
 const [source,setSource]=useState(''),[preview,setPreview]=useState(null),[message,setMessage]=useState('')
 function change(text){setSource(text);setPreview(null);setMessage('')}
 async function fileSelected(event){
  const file=event.target.files?.[0]
  if(!file)return
  if(file.size>draftImportBytes){change('');setMessage('File exceeds the import size limit.');return}
  change(await file.text())
 }
 async function prepare(){
  setPreview(null);setMessage('')
  let rows
  try{rows=parseDraftImport(source)}catch{throw new Error('Invalid import. Check the headings, unique SKUs, currencies and whole minor-unit amounts.')}
  const result=await read(path+'/draft-import/preview',send(rows))
  if(!Array.isArray(result?.rows)||result.rows.length!==rows.length||result.created!==0)throw new Error('Draft preview could not be verified.')
  setPreview(result.rows)
 }
 async function confirm(){
  if(!preview)return
  const result=await read(path+'/draft-import/commit',send(preview))
  if(result.created!==preview.length)throw new Error('Draft import could not be verified.')
  change('');setMessage(result.created+' drafts imported. Submit each separately for independent review.')
  await reload()
 }
 return <section><h4>Import product drafts</h4>
 <p>Paste a JSON array or CSV, or upload a local file. Maximum {draftImportLimit} new rows. Nothing is published or submitted for review automatically.</p>
 <p>CSV headings: <code>sku,country_code,title,amount_minor,currency,category,description</code>. Use actual product metadata and whole minor currency units.</p>
 <label>CSV or JSON file <input type="file" accept=".csv,.json,text/csv,application/json" disabled={busy} onChange={event=>run(()=>fileSelected(event))}/></label>
 <label>Product data <textarea rows={6} value={source} maxLength={draftImportBytes} disabled={busy} onChange={e=>change(e.target.value)}/></label>
 <button disabled={busy||!source.trim()} type="button" onClick={()=>run(prepare)}>Validate and preview</button>
 {preview&&<><ul>{preview.map(row=><li key={row.sku}>{row.sku} · {row.country_code} · {row.title} · {row.currency} {row.amount_minor} minor units · {row.category} · {row.description}</li>)}</ul>
 <button disabled={busy} onClick={()=>run(confirm)}>Confirm import of {preview.length} new drafts</button><button disabled={busy} onClick={()=>setPreview(null)}>Cancel preview</button></>}
 <p role="status">{message}</p>
 </section>
}

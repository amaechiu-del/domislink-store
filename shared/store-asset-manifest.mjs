import {csvRecords} from './store-draft-import.mjs'
export const maxAssetBytes=5*1024*1024
export const maxAssetManifestBytes=128*1024
const filenamePattern=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
export async function assetSha256(bytes){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
}
// Support the existing master inventory and product asset register. Other columns stay local.
export function selectManifestAsset(text,sku){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>maxAssetManifestBytes)throw Error('Invalid or oversized inventory register.')
 const [headers,...records]=csvRecords(text.replace(/^\uFEFF/,'').trim())
 const needed=['sku','asset_filename','asset_bytes','asset_sha256']
 if(!headers||new Set(headers).size!==headers.length||needed.some(key=>!headers.includes(key))||records.length>200)throw Error('Inventory register needs SKU, filename, bytes and SHA-256.')
 const matches=records.filter(row=>row[headers.indexOf('sku')]===sku)
 if(matches.length!==1||matches[0].length!==headers.length)throw Error('The register must contain exactly one matching product SKU.')
 const entry=Object.fromEntries(headers.map((key,i)=>[key,matches[0][i]]))
 const bytes=Number(entry.asset_bytes)
 if(!filenamePattern.test(entry.asset_filename)||!entry.asset_filename.toLowerCase().endsWith('.zip')||!/^([1-9][0-9]*)(?:\.0+)?$/.test(entry.asset_bytes)||!Number.isSafeInteger(bytes)||bytes<1||bytes>maxAssetBytes||!/^([a-f0-9]{64})$/.test(entry.asset_sha256))throw Error('The matching register entry is not a valid ZIP package record.')
 return {sku,filename:entry.asset_filename,bytes,sha256:entry.asset_sha256}
}
export async function confirmManifestFile(manifest,file){
 if(file.name!==manifest.filename||file.size!==manifest.bytes)throw Error('Selected ZIP filename or byte size does not match the inventory register.')
 if(await assetSha256(await file.arrayBuffer())!==manifest.sha256)throw Error('Selected ZIP checksum does not match the inventory register.')
 return manifest
}

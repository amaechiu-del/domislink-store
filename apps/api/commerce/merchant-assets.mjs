import {serviceSkus} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map(()=>'?').join(',')
import {assetSha256} from '../../../shared/store-asset-manifest.mjs'
const MAX_BYTES=5*1024*1024
const safeFilename=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const owner=`EXISTS(SELECT 1 FROM store_merchant_owners WHERE tenant_id=submission.tenant_id
  AND merchant_id=submission.merchant_id AND buyer_subject=? AND active=1)`
const reviewer=`EXISTS(SELECT 1 FROM store_catalog_reviewers WHERE tenant_id=asset.tenant_id AND buyer_subject=? AND active=1)
 AND NOT EXISTS(SELECT 1 FROM store_merchant_owners WHERE tenant_id=asset.tenant_id AND merchant_id=asset.merchant_id AND buyer_subject=?)`
const fields='submission_id,revision,filename,size_bytes,uploaded_at,decision,reviewed_at'
const uploadable=`UPPER(submission.sku) NOT IN (${serviceMarks}) AND submission.decision='approved' AND submission.withdrawn_at IS NULL AND ${owner}
 AND NOT EXISTS(SELECT 1 FROM store_merchant_asset_revisions WHERE tenant_id=submission.tenant_id
   AND merchant_id=submission.merchant_id AND submission_id=submission.submission_id AND decision='pending')
 AND COALESCE((SELECT MAX(revision) FROM store_merchant_asset_revisions WHERE tenant_id=submission.tenant_id
   AND merchant_id=submission.merchant_id AND submission_id=submission.submission_id),0)=?`

async function readLimited(request) {
  if (!request.body || request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/octet-stream')
    throw new Error('unsupported_content_type')
  const reader=request.body.getReader(), chunks=[]
  let size=0
  try {
    for (;;) {
      const {value,done}=await reader.read()
      if(done) break
      size+=value.byteLength
      if(size>MAX_BYTES){await reader.cancel();throw new Error('request_too_large')}
      chunks.push(value)
    }
  } finally {reader.releaseLock()}
  if(!size) throw new Error('invalid_order')
  const bytes=new Uint8Array(size)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  return bytes
}

export async function uploadMerchantAsset(db,files,identity,merchantId,submissionId,request) {
  const filename=request.headers.get('X-Store-Filename')
  if (!safeFilename.test(filename??'')) throw new Error('invalid_order')
  const raw=request.headers.get('X-Store-Expected-Revision')??'0'
  if(!/^(0|[1-9][0-9]{0,5})$/.test(raw)) throw new Error('invalid_order')
  const manifestSku=request.headers.get('X-Store-Asset-SKU')
  const manifestHash=request.headers.get('X-Store-Asset-SHA256')
  const manifestSize=request.headers.get('X-Store-Asset-Bytes')
  const hasManifest=[manifestSku,manifestHash,manifestSize].some(value=>value!==null)
  if(hasManifest&&(!safeFilename.test(manifestSku??'')||!filename.toLowerCase().endsWith('.zip')||
    !/^[a-f0-9]{64}$/.test(manifestHash??'')||!/^[1-9][0-9]{0,6}$/.test(manifestSize??'')||
    Number(manifestSize)>MAX_BYTES))throw new Error('invalid_order')
  const expected=Number(raw)
  const scope=[identity.tenantId,merchantId,submissionId,...serviceSkus,identity.buyerSubject,expected]
  const allowed=()=>db.prepare(`SELECT 1 FROM store_catalog_submissions AS submission
    WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND ${uploadable} AND (? IS NULL OR sku=?)`).bind(...scope,manifestSku,manifestSku).first()
  if(!await allowed()) return null
  const bytes=await readLimited(request)
  if(hasManifest&&(bytes.byteLength!==Number(manifestSize)||await assetSha256(bytes)!==manifestHash))throw new Error('invalid_order')
  if(!await allowed()) return null
  // Never accept a caller-supplied object key. Unique immutable private object.
  const key='merchant-sandbox/'+crypto.randomUUID()
  const object=await files.put(key,bytes,{httpMetadata:{contentType:'application/octet-stream'},onlyIf:{etagDoesNotMatch:'*'},...(hasManifest?{customMetadata:{sha256:manifestHash}}:{})})
  if(!object?.etag) throw new Error('asset_storage_unavailable')
  const saved=await db.prepare(`INSERT INTO store_merchant_asset_revisions
    (tenant_id,merchant_id,submission_id,revision,object_key,object_etag,filename,size_bytes,uploaded_by)
    SELECT tenant_id,merchant_id,submission_id,?,?,?,?,?,?
    FROM store_catalog_submissions AS submission WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND ${uploadable} AND (? IS NULL OR sku=?)
    ON CONFLICT DO NOTHING RETURNING ${fields}`)
    .bind(expected+1,key,object.etag,filename,bytes.byteLength,identity.buyerSubject,...scope,manifestSku,manifestSku).first()
  // If a concurrent upload won, delete only this request's newly generated key.
  // On an ambiguous DB failure preserve the object, never delete an accepted file.
  if(!saved) await files.delete(key)
  return saved
}

// Single-submission metadata, including an explicit empty state, without storage identifiers.
export async function merchantAssetStatus(db,identity,merchantId,submissionId,country){
 const row=await db.prepare(`SELECT asset.revision,asset.filename,asset.size_bytes,asset.decision
 FROM store_catalog_submissions AS submission
 LEFT JOIN store_merchant_asset_revisions AS asset ON asset.tenant_id=submission.tenant_id
 AND asset.merchant_id=submission.merchant_id AND asset.submission_id=submission.submission_id
 WHERE submission.tenant_id=? AND submission.merchant_id=? AND submission.submission_id=? AND submission.country_code=?
 AND submission.decision='approved' AND submission.withdrawn_at IS NULL AND ${owner}
 ORDER BY asset.revision DESC LIMIT 1`).bind(identity.tenantId,merchantId,submissionId,country,identity.buyerSubject).first()
 return row?{latest:row.revision===null?null:row}:null
}

export async function listMerchantAssets(db,identity,merchantId,country,after) {
  const {results}=await db.prepare(`SELECT asset.submission_id,asset.revision,asset.filename,asset.size_bytes,asset.uploaded_at,asset.decision,asset.reviewed_at
    FROM store_merchant_asset_revisions AS asset JOIN store_catalog_submissions AS submission USING(tenant_id,merchant_id,submission_id)
    WHERE asset.tenant_id=? AND asset.merchant_id=? AND submission.country_code=? AND asset.submission_id>? AND ${owner}
    AND asset.revision=(SELECT MAX(revision) FROM store_merchant_asset_revisions AS latest WHERE latest.tenant_id=asset.tenant_id
      AND latest.merchant_id=asset.merchant_id AND latest.submission_id=asset.submission_id)
    ORDER BY asset.submission_id LIMIT 26`).bind(identity.tenantId,merchantId,country,after,identity.buyerSubject).all()
  const items=results.slice(0,25)
  return {items,next_cursor:results.length>25?items.at(-1).submission_id:null}
}

export async function listAssetReviews(db,identity,after) {
  const {results}=await db.prepare(`SELECT asset.merchant_id,asset.submission_id,asset.revision,asset.filename,asset.size_bytes,submission.title
    FROM store_merchant_asset_revisions AS asset JOIN store_catalog_submissions AS submission USING(tenant_id,merchant_id,submission_id)
    WHERE asset.tenant_id=? AND asset.submission_id>? AND asset.decision='pending'
    AND submission.decision='approved' AND submission.withdrawn_at IS NULL AND ${reviewer}
    ORDER BY asset.submission_id LIMIT 26`).bind(identity.tenantId,after,identity.buyerSubject,identity.buyerSubject).all()
  const items=results.slice(0,25)
  return {items,next_cursor:results.length>25?items.at(-1).submission_id:null}
}

export async function decideMerchantAsset(db,files,identity,submissionId,input) {
  if(typeof input.merchant_id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(input.merchant_id) ||
    !Number.isSafeInteger(input.revision)||input.revision<1||!['approved','rejected'].includes(input.decision)||
    Object.keys(input).some(key=>!['merchant_id','revision','decision'].includes(key))) throw new Error('invalid_order')
  const asset=await db.prepare(`SELECT object_key,object_etag,size_bytes FROM store_merchant_asset_revisions AS asset
    WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND revision=? AND decision='pending' AND uploaded_by<>? AND ${reviewer}`)
    .bind(identity.tenantId,input.merchant_id,submissionId,input.revision,identity.buyerSubject,identity.buyerSubject,identity.buyerSubject).first()
  if(!asset) return null
  if(input.decision==='approved'){
    const object=await files.head(asset.object_key)
    if(!object || object.etag!==asset.object_etag || object.size!==asset.size_bytes) return null
  }
  return db.prepare(`UPDATE store_merchant_asset_revisions AS asset SET decision=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP
    WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND revision=? AND decision='pending' AND uploaded_by<>?
    AND object_key=? AND object_etag=? AND size_bytes=?
    AND ${reviewer} AND EXISTS(SELECT 1 FROM store_catalog_submissions AS submission
      WHERE submission.tenant_id=asset.tenant_id AND submission.merchant_id=asset.merchant_id
        AND submission.submission_id=asset.submission_id AND submission.decision='approved' AND submission.withdrawn_at IS NULL
        AND EXISTS(SELECT 1 FROM store_merchant_owners WHERE tenant_id=asset.tenant_id AND merchant_id=asset.merchant_id AND active=1))
    RETURNING ${fields}`).bind(input.decision,identity.buyerSubject,identity.tenantId,input.merchant_id,submissionId,input.revision,
      identity.buyerSubject,asset.object_key,asset.object_etag,asset.size_bytes,identity.buyerSubject,identity.buyerSubject).first()
}

// Reviewers inspect downloads as attachments, never as executable inline content.
export async function inspectMerchantAsset(db,files,identity,merchantId,submissionId,revision) {
  const scope=[identity.tenantId,merchantId,submissionId,revision,identity.buyerSubject,identity.buyerSubject]
  const read=()=>db.prepare(`SELECT object_key,object_etag,filename FROM store_merchant_asset_revisions AS asset
    WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND revision=? AND ${reviewer}`).bind(...scope).first()
  const asset=await read()
  if(!asset || !safeFilename.test(asset.filename)) return null
  const object=await files.get(asset.object_key)
  if(!object?.body) return null
  if(object.etag!==asset.object_etag || !await read().catch(()=>null)){
    await object.body.cancel()
    return null
  }
  return new Response(object.body,{headers:{
    'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${asset.filename}"`,
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
  }})
}

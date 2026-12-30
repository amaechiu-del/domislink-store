import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assetSha256,selectManifestAsset,confirmManifestFile} from '../../../shared/store-asset-manifest.mjs'
test('master inventory and asset register match exact SKU, size, filename and SHA-256',async()=>{
 const zip=new File(['sample'],'DL-BIZ-SAMPLE.zip')
 const digest=await assetSha256(await zip.arrayBuffer())
 const csv='\uFEFFsku,title,asset_filename,asset_bytes,asset_sha256,private_note\r\nDL-BIZ-SAMPLE,"Sample, pack",DL-BIZ-SAMPLE.zip,6.0,'+digest+',ignore\r\n'
 const entry=selectManifestAsset(csv,'DL-BIZ-SAMPLE')
 assert.deepEqual(entry,{sku:'DL-BIZ-SAMPLE',filename:'DL-BIZ-SAMPLE.zip',bytes:6,sha256:digest})
 assert.deepEqual(await confirmManifestFile(entry,zip),entry)
 await assert.rejects(confirmManifestFile(entry,new File(['sample'],'wrong.zip')),/filename/)
 await assert.rejects(confirmManifestFile(entry,new File(['tamper'],'DL-BIZ-SAMPLE.zip')),/checksum/)
 assert.throws(()=>selectManifestAsset(csv,'OTHER'))
 assert.throws(()=>selectManifestAsset(csv+csv.split('\r\n')[1],'DL-BIZ-SAMPLE'))
 assert.throws(()=>selectManifestAsset(csv.replace('6.0','6.1'),'DL-BIZ-SAMPLE'))
 assert.throws(()=>selectManifestAsset(csv.replace(digest,'bad'),'DL-BIZ-SAMPLE'))
})

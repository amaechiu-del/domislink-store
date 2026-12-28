import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseDraftImport,validateDraftBatch} from '../../../shared/store-draft-import.mjs'
const header='sku,country_code,title,amount_minor,currency,category,description'
test('draft import CSV and JSON share canonical strict validation',()=>{
 const csv=header+'\r\nbook-1,NG,"A, ""quoted"" title",1200,NGN,uncategorized,"A description"'
 const rows=parseDraftImport(csv)
 assert.equal(rows[0].title,'A, "quoted" title')
 assert.deepEqual(parseDraftImport(JSON.stringify(rows)),rows)
 for(const bad of [header+'\nbook-1,NG,"unterminated,1200,NGN,uncategorized,x',header+'\nbook-1,NG,title,1e3,NGN,uncategorized,x',header+'\nbook-1,NG,title,1.2,NGN,uncategorized,x',header+'\nbook-1,NG,title,1,XXXZ,uncategorized,x'])assert.throws(()=>parseDraftImport(bad))
 assert.throws(()=>validateDraftBatch([...rows,{...rows[0],sku:'BOOK-1'}]))
 assert.throws(()=>validateDraftBatch([{...rows[0],published:true}]))
 assert.throws(()=>validateDraftBatch(Array.from({length:21},(_,i)=>({...rows[0],sku:'sku-'+i}))))
})

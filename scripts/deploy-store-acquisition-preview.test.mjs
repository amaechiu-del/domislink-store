import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ACCOUNT,PROJECT} from './deploy-store-preview.mjs'
import {BRANCH,validateAcquisitionRef,validateAcquisitionProject,findExactAcquisitionPreview} from './deploy-store-acquisition-preview.mjs'
const head='a'.repeat(40)
const env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_REF:'refs/heads/'+BRANCH,GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture-only',STORE_PREVIEW_UPLOAD_ENABLED:'true',GITHUB_SHA:head}
const config=()=>({name:PROJECT,production_branch:'main',domains:['webstore.domislink.com'],source:{type:'github',config:{owner:'amaechiu-del',repo_name:'domislink-store',production_branch:'main',production_deployments_enabled:false}},canonical_deployment:{id:'existing'},deployment_configs:{preview:{services:{},env_vars:{}},production:{services:{},env_vars:{}}}})
test('preview upload requires exact owner branch, push, explicit toggle and tested SHA; excludes identity and checkout',()=>{
 assert.doesNotThrow(()=>validateAcquisitionRef(env,head))
 for(const [key,value] of Object.entries({GITHUB_REPOSITORY:'other/repo',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'pull_request',GITHUB_RUN_ATTEMPT:'2',CLOUDFLARE_ACCOUNT_ID:'other',CLOUDFLARE_API_TOKEN:'',STORE_PREVIEW_UPLOAD_ENABLED:'false',GITHUB_SHA:'b'.repeat(40),VITE_STORE_OIDC_CLIENT_ID:'fixture',VITE_STORE_SANDBOX_CHECKOUT:'true'}))assert.throws(()=>validateAcquisitionRef({...env,[key]:value},head))
})
test('preview guard rejects any service binding, commercial gateway or production auto-build',()=>{
 assert.deepEqual(validateAcquisitionProject(config()),{canonical:'existing'})
 for(const mutate of [p=>p.source.config.production_deployments_enabled=true,p=>p.source.config.owner='another',p=>p.deployment_configs.preview.services.STORE_CATALOG_API={service:'private'},p=>p.deployment_configs.production.services.OTHER={service:'private'},p=>p.deployment_configs.preview.env_vars.STORE_ACCOUNT_GATEWAY_ENABLED={type:'plain_text',value:'true'},p=>p.domains=[]]){const p=config();mutate(p);assert.throws(()=>validateAcquisitionProject(p))}
})
test('only exact successful immutable preview can be reused; never mistake production or other branch for preview',()=>{
 const row={environment:'preview',deployment_trigger:{metadata:{branch:BRANCH,commit_hash:head}},latest_stage:{status:'success'},url:'https://abcdef01.domislink-store.pages.dev',uses_functions:true}
 assert.equal(findExactAcquisitionPreview([],head),null);assert.equal(findExactAcquisitionPreview([{...row,environment:'production'}],head),null);assert.equal(findExactAcquisitionPreview([row],head),row)
 assert.throws(()=>findExactAcquisitionPreview([row,row],head));assert.throws(()=>findExactAcquisitionPreview([{...row,url:'https://evil.example/'}],head));assert.throws(()=>findExactAcquisitionPreview([{...row,latest_stage:{status:'failure'}}],head))
})

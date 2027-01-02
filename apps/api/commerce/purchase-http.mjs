import {resolvePublicProduct,validPublicProductId} from './public-product-handoff.mjs'
import {serviceDeliveryStatus,listServiceReview} from './service-fulfillment.mjs'
import {importMerchantDrafts} from './merchant-draft-import.mjs'
import {draftImportBytes} from '../../../shared/store-draft-import.mjs'
import {currentResellerPolicy,configureResellerPolicy,resellerLedger,resellerReconciliation,resellerProgress} from './reseller-finance.mjs'
import {getReseller,enrollReseller,pendingResellers,decideReseller,validResellerSlug,resellerSales,readResellerCuration,saveResellerCuration} from './reseller-storefronts.mjs'
import {setPublicConsent,listPublicReviewQueue,setPublicVisibility} from './public-catalog.mjs'
import { isStoreCategory } from '../../../shared/store-categories.mjs'
import {listSavedProducts,saveProduct,removeProduct} from './saved-products.mjs'
import { preferencesResponse } from './store-preferences.mjs'
import { merchantDashboard, listMerchantFulfillment } from './merchant-dashboard.mjs'
import { uploadMerchantAsset,merchantAssetStatus,listMerchantAssets,listAssetReviews,inspectMerchantAsset,decideMerchantAsset } from './merchant-assets.mjs'
import { listManagedMerchants, changeMerchantAccess } from './merchant-access.mjs'
import { listOwnApplications, submitMerchantApplication, listMerchantReviewQueue, decideMerchantApplication } from './merchant-onboarding.mjs'
import { listApprovedSandboxSubmissions, listReviewQueue, listSandboxCatalogAudit, pauseSandboxCatalogItem, publishSandboxCatalogItem, recordPayCatalogMatch, recordReviewDecision } from './catalog-review.mjs'
import { listSubmissions, submitDraft, withdrawSubmission } from './merchant-submissions.mjs'
import { getMerchantAccess, listCatalogDrafts, merchantIdentifier, saveCatalogDraft } from './merchant-catalog.mjs'
import { recordStockCount } from './merchant-inventory.mjs'
import { reconcileBuyerPurchase } from './purchase-reconciliation.mjs'
import { startSandboxCheckout } from './sandbox-checkout.mjs'
import { cancelUnstartedQuote, createPayOrder, getBuyerOrder, listBuyerOrders, listStoreCatalog, recordVerifiedPurchase } from './pay-orders.mjs'
import { getDeliveryStatus, grantPurchaseEntitlement, listPurchaseDownloads, servePurchaseDownload } from './purchase-downloads.mjs'

function reply(status, headers) {
  return new Response(null, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...headers },
  })
}

function json(data) {
  return Response.json(data, {
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

async function readStoreJson(request,limit=4096) {
  if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new Error('unsupported_content_type')
  }
  if (!request.body) throw new Error('invalid_order')
  const reader = request.body.getReader()
  const bytes = new Uint8Array(limit)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.byteLength > bytes.length) {
        await reader.cancel()
        throw new Error('request_too_large')
      }
      bytes.set(value, length)
      length += value.byteLength
    }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_order')
    return value
  } catch (error) {
    if (error.message === 'request_too_large') throw error
    throw new Error('invalid_order')
  } finally {
    reader.releaseLock()
  }
}

// authenticate must verify the bearer token and resolve active tenant membership.
// Return null for denied access and throw if the identity service is unavailable.
export function createPurchaseHandler({ db, pay, files, authenticate, sandboxCheckout = false, merchantAssets = false, publicCatalog=false, resellers=false, resellerFinance=false,resellerPolicyOwner=null, registry = async()=>({registry:'not_configured'}), communications=async()=>({communications:'not_configured'}) }) {
  return async function handlePurchase(request) {
    const url = new URL(request.url)
    const reseller = /^(?:\/v1\/store\/)(reseller-enrollment|reseller-reviews|reseller-sales|reseller-curation|reseller-policy|reseller-ledger|reseller-reconciliation|reseller-progress)(?:\/([^/]+))?$/.exec(url.pathname)
    if(reseller && (!resellers || (reseller[1]!=='reseller-reviews' && reseller[2])))return reply(404)
    const route = /^\/v1\/store\/orders\/([^/]+)(?:\/(claim|checkout|download|receipt|delivery|fulfill|cancel))?$/.exec(url.pathname)
    const merchant = /^\/v1\/store\/merchants\/([^/]+)\/(draft-import|drafts|submissions|inventory|dashboard|assets|fulfillment|public-consent)(?:\/([^/]+))?$/.exec(url.pathname)
    const publicReview=/^\/v1\/store\/public-reviews(?:\/([a-f0-9-]{36}))?$/.exec(url.pathname)
    const review = /^\/v1\/store\/catalog-reviews(?:\/([a-f0-9-]{36})(?:\/(pay-match|sandbox-publish|sandbox-pause))?)?$/.exec(url.pathname)
    const assetReview = /^\/v1\/store\/merchant-asset-reviews(?:\/([^/]+)\/([a-f0-9-]{36})(?:\/([1-9][0-9]{0,6}))?)?$/.exec(url.pathname)
    const management = /^\/v1\/store\/merchant-management(?:\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}))?$/.exec(url.pathname)
    const applications = url.pathname === '/v1/store/merchant-applications'
    const applicationReview = /^\/v1\/store\/merchant-application-reviews(?:\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}))?$/.exec(url.pathname)
    const savedProducts=/^\/v1\/store\/saved-products(?:\/([^/]+))?$/.exec(url.pathname)
    const comms=url.pathname==='/v1/store/communications-preflight'
    const preferences=url.pathname==='/v1/store/preferences'
    const ecosystem=url.pathname==='/v1/store/ecosystem'
    const productHandoff=url.pathname==='/v1/store/product-handoff'
    const serviceReview=url.pathname==='/v1/store/service-reviews'
    const session = url.pathname === '/v1/store/session'
    const merchantAccess = url.pathname === '/v1/store/merchant-access'
    const audit = url.pathname === '/v1/store/sandbox-catalog-audit'
    const listing = url.pathname === '/v1/store/purchases'
    const history = url.pathname === '/v1/store/orders'
    const catalog = url.pathname === '/v1/store/catalog'
    if (!productHandoff && !serviceReview && !reseller && !publicReview && !savedProducts && !comms && !preferences && !ecosystem && !assetReview && !management && !applications && !applicationReview && !session && !route && !listing && !history && !catalog && !merchant && !review && !audit && !merchantAccess) return reply(404)

    const action = productHandoff?'product-handoff':serviceReview?'service-review':reseller?reseller[1]:publicReview?'public-review':savedProducts?'saved-products':comms?'comms':preferences ? 'preferences' : ecosystem ? 'ecosystem' : assetReview ? 'asset-review' : management ? 'management' : applications ? 'applications' : applicationReview ? 'application-review' : session ? 'session' : merchantAccess ? 'merchant-access' : audit ? 'audit' : listing ? 'list' : history ? 'history' : catalog ? 'catalog' : merchant ? merchant[2] : review ? 'review' : route[2] ?? 'order'
    if ((publicReview||action==='public-consent')&&!publicCatalog)return reply(404)
    if(action==='public-consent'&&(!merchant?.[3]||!/^[a-f0-9-]{36}$/.test(merchant[3])))return reply(400)
    if ((action==='assets'||assetReview) && (!sandboxCheckout || !merchantAssets)) return reply(404)
    if (assetReview?.[1] && !merchantIdentifier.test(assetReview[1])) return reply(400)
    if(productHandoff&&(!sandboxCheckout||!publicCatalog))return reply(404)
    if(serviceReview&&!sandboxCheckout)return reply(404)
    if ((action === 'checkout' || audit || review?.[2]) && !sandboxCheckout) return reply(404)
    if(action==='draft-import'&&!['preview','commit'].includes(merchant?.[3]))return reply(404)
    if (merchant?.[3] && (!['draft-import','submissions','inventory','assets','public-consent'].includes(action) || !merchantIdentifier.test(merchant[3]))) return reply(404)
    if (action === 'assets' && merchant[3] && !/^[a-f0-9-]{36}$/.test(merchant[3])) return reply(400)
    if (action === 'inventory' && !merchant[3]) return reply(404)
    const allowed = {
      'reseller-enrollment':['GET','POST'], 'reseller-sales':['GET'],'reseller-curation':['GET','PUT'], 'reseller-policy':['GET','POST'],'reseller-ledger':['GET'],'reseller-reconciliation':['GET'],'reseller-progress':['GET'], 'reseller-reviews':reseller?.[2]?['PUT']:['GET'],
      'public-review':publicReview?.[1]?['PUT']:['GET'],'public-consent':['PUT'], 'saved-products':savedProducts?.[1]?['PUT','DELETE']:['GET'], preferences: ['GET','PUT'], claim: ['POST'], fulfill: ['POST'], cancel:['POST'], checkout: ['POST'], order: ['GET', 'PUT'], 'draft-import':['POST'], drafts: ['GET', 'PUT'], inventory: ['PUT'],
      submissions: merchant?.[3] ? ['DELETE'] : ['GET', 'POST'],
      assets: merchant?.[3] ? ['GET','PUT'] : ['GET'], 'asset-review': assetReview?.[1] ? ['GET','PUT'] : ['GET'],
      management: management?.[1] ? ['PUT'] : ['GET'], applications: ['GET','POST'], 'application-review': applicationReview?.[1] ? ['PUT'] : ['GET'],
      review: review?.[1] ? ['PUT'] : ['GET'],
    }[action] ?? ['GET']
    if (!allowed.includes(request.method)) return reply(405, { Allow: allowed.join(', ') })

    let orderId
    let after
    let countryCode
    let search = ''
    let currency=''
    let category=''
    if (merchant && !merchantIdentifier.test(merchant[1])) return reply(400)
    if(productHandoff){
      const keys=['public_id','country','agent']
      if([...url.searchParams.keys()].some(key=>!keys.includes(key))||keys.some(key=>url.searchParams.getAll(key).length>1)||
        !validPublicProductId(url.searchParams.get('public_id'))||!/^[A-Z]{2}$/.test(url.searchParams.get('country')??'')||
        (url.searchParams.has('agent')&&(!resellers||!validResellerSlug(url.searchParams.get('agent')))))return reply(400)
    }else if(action==='draft-import'){if(url.search)return reply(400)}
    else if(reseller){
      const values=url.searchParams.getAll('after')
      const states=url.searchParams.getAll('state')
      if(states.length && (action!=='reseller-reviews'||reseller[2]||states.length!==1||!['pending','approved','rejected','suspended'].includes(states[0])))return reply(400)
      if([...url.searchParams.keys()].some(key=>key!=='after'&&key!=='state')||values.length>1||
        (values.length && (!['reseller-reviews','reseller-ledger'].includes(action)||reseller[2]||(action==='reseller-reviews'?!validResellerSlug(values[0]):values[0].length>128))))return reply(400)
      if(reseller[2]&&!validResellerSlug(reseller[2]))return reply(400)
      after=values[0]??''
    } else if (session || ecosystem || preferences || comms) {
      if (url.search) return reply(400)
    } else if (serviceReview || publicReview || savedProducts || assetReview || management || applications || applicationReview || listing || history || catalog || merchant || review || audit || merchantAccess) {
      const cursors = url.searchParams.getAll('after')
      after = cursors[0] ?? ''
      if (cursors.length > 1 || after.length > 128 || after.trim() !== after || (serviceReview&&[...url.searchParams.keys()].some(key=>key!=='after'))) return reply(400)
      if (savedProducts || catalog || (merchant && request.method === 'GET')) {
        const countries = url.searchParams.getAll('country')
        if (countries.length !== 1 || !/^[A-Z]{2}$/.test(countries[0])) return reply(400)
        countryCode = countries[0]
        if (catalog) {
          const queries = url.searchParams.getAll('q')
          search = (queries[0] ?? '').trim()
          const currencyFilters=url.searchParams.getAll('currency')
          currency=currencyFilters[0]??''
          const categories=url.searchParams.getAll('category')
          category=categories[0]??''
          if(categories.length>1 || (category&&!isStoreCategory(category))) return reply(400)
          if(currencyFilters.length>1 || (currency&&!/^[A-Z]{3}$/.test(currency))) return reply(400)
          if (queries.length > 1 || search.length > 100 || /[\u0000-\u001f\u007f]/.test(search)) return reply(400)
        }
      }
    } else {
      try {
        orderId = decodeURIComponent(route[1])
      } catch {
        return reply(400)
      }
      if (orderId.length > 128 || orderId.trim() !== orderId) return reply(400)
    }

    const token = /^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
    if (!token) return reply(401, { 'WWW-Authenticate': 'Bearer' })

    try {
      const identity = await authenticate(token)
      if (!identity?.tenantId || !identity.buyerSubject) {
        return reply(401, { 'WWW-Authenticate': 'Bearer' })
      }
      const { tenantId, buyerSubject } = identity
      const context = { tenantId, buyerSubject, orderId }

      if(productHandoff){
        const selected=await resolvePublicProduct(db,identity,{publicId:url.searchParams.get('public_id'),country:url.searchParams.get('country'),agent:url.searchParams.get('agent')})
        return selected?json(selected):reply(404)
      }
      if(serviceReview){
        if(!(await getMerchantAccess(db,identity,'')).reviewer)return reply(404)
        return json(await listServiceReview(db,identity,after))
      }
      if(action==='fulfillment') return json(await listMerchantFulfillment(db,identity,merchant[1],countryCode,after))
      if (action === 'dashboard') {
        const dashboard=await merchantDashboard(db,identity,merchant[1],countryCode)
        return dashboard ? json(dashboard) : reply(404)
      }
      if (action === 'assets') {
        if (request.method==='GET') {
          if(merchant[3]){
            if(after || [...url.searchParams.keys()].some(key=>key!=='country'))return reply(400)
            const status=await merchantAssetStatus(db,identity,merchant[1],merchant[3],countryCode)
            return status?json(status):reply(404)
          }
          return json(await listMerchantAssets(db,identity,merchant[1],countryCode,after))
        }
        const saved=await uploadMerchantAsset(db,files,identity,merchant[1],merchant[3],request)
        return saved?json(saved):reply(404)
      }
      if (assetReview) {
        if (!assetReview[1]) return json(await listAssetReviews(db,identity,after))
        if(request.method==='GET') return await inspectMerchantAsset(db,files,identity,assetReview[1],assetReview[2],Number(assetReview[3]??1)) ?? reply(404)
        const input=assetReview[3]?await readStoreJson(request):{decision:'approved'}
        if(Object.keys(input).some(key=>key!=='decision')) return reply(400)
        const saved=await decideMerchantAsset(db,files,identity,assetReview[2],{merchant_id:assetReview[1],revision:Number(assetReview[3]??1),decision:input.decision})
        return saved?json(saved):reply(404)
      }
      if (action === 'management') {
        if (request.method === 'GET') return json(await listManagedMerchants(db, identity, after))
        const saved = await changeMerchantAccess(db, identity, management[1], await readStoreJson(request))
        return saved ? json(saved) : reply(404)
      }
      if (action === 'applications') {
        if (request.method === 'GET') return json(await listOwnApplications(db, identity, after))
        const saved = await submitMerchantApplication(db, identity, await readStoreJson(request))
        return saved ? json(saved) : reply(404)
      }
      if (action === 'application-review') {
        if (request.method === 'GET') return json(await listMerchantReviewQueue(db, identity, after))
        const saved = await decideMerchantApplication(db, identity, applicationReview[1], await readStoreJson(request))
        return saved ? json(saved) : reply(404)
      }
      if(action==='saved-products'){
        if(!savedProducts[1])return json(await listSavedProducts(db,identity,countryCode,after,sandboxCheckout))
        const sku=savedProducts[1]
        if(!merchantIdentifier.test(sku))return reply(400)
        if(request.method==='DELETE'){
          await removeProduct(db,identity,countryCode,sku)
          return reply(204)
        }
        return await saveProduct(db,identity,countryCode,sku,sandboxCheckout)?reply(204):reply(404)
      }
      if(action==='comms'){
        const access=await getMerchantAccess(db,identity,'')
        return access.reviewer?json(await communications()):reply(404)
      }
      if(action==='preferences')return json(await preferencesResponse(db,identity,request.headers.get('Accept-Language'),
        request.method==='PUT'?await readStoreJson(request):undefined))
      if(action==='ecosystem'){
        const access=await getMerchantAccess(db,identity,'')
        return access.reviewer?json(await registry()):reply(404)
      }
      if(action==='reseller-progress'){
        if(!sandboxCheckout||!resellerFinance)return reply(404)
        const result=await resellerProgress(db,identity)
        return result?json(result):reply(404)
      }
      if(action==='reseller-policy'||action==='reseller-ledger'||action==='reseller-reconciliation'){
        if(!sandboxCheckout||!resellerFinance)return reply(404)
        const owner=typeof resellerPolicyOwner==='string'&&!!resellerPolicyOwner&&identity.buyerSubject===resellerPolicyOwner
        if(action==='reseller-ledger')return json(await resellerLedger(db,identity,owner,after))
        if(action==='reseller-reconciliation'){
          if(!owner&&(await getReseller(db,identity))?.state!=='approved')return reply(404)
          return json(await resellerReconciliation(db,identity,owner))
        }
        if(!owner)return reply(404)
        if(request.method==='GET')return json({policy:await currentResellerPolicy(db,identity)})
        const policy=await configureResellerPolicy(db,identity,await readStoreJson(request))
        return policy?json({policy}):reply(409)
      }
      if(action==='reseller-curation'){
        if(!publicCatalog)return reply(404)
        if(request.method==='GET'){const selection=await readResellerCuration(db,identity);return selection?json(selection):reply(404)}
        const selection=await saveResellerCuration(db,identity,await readStoreJson(request))
        return selection?json(selection):reply(409)
      }
      if(action==='reseller-sales'){
        if(!sandboxCheckout)return reply(404)
        const result=await resellerSales(db,identity,resellerFinance)
        return result?json(result):reply(404)
      }
      if(action==='reseller-enrollment'){
        if(request.method==='GET'){const entry=await getReseller(db,identity);return entry?json(entry):reply(404)}
        const entry=await enrollReseller(db,identity,await readStoreJson(request))
        return entry?json(entry):reply(409)
      }
      if(action==='reseller-reviews'){
        if(!reseller[2])return json(await pendingResellers(db,identity,after,url.searchParams.get('state')??'pending'))
        const entry=await decideReseller(db,identity,reseller[2],await readStoreJson(request))
        return entry?json(entry):reply(404)
      }
      if(action==='public-review'){
        if(request.method==='GET')return json(await listPublicReviewQueue(db,identity,after))
        const changed=await setPublicVisibility(db,identity,publicReview[1],await readStoreJson(request))
        return changed?json(changed):reply(404)
      }
      if(action==='public-consent'){
        const changed=await setPublicConsent(db,identity,merchant[1],merchant[3],await readStoreJson(request))
        return changed?json(changed):reply(404)
      }
      if (action === 'session') return json({ authenticated: true, sandbox_checkout: sandboxCheckout === true, ...(publicCatalog?{public_catalog:true}:{}), ...(resellers?{resellers:true}:{}), ...(resellers&&sandboxCheckout&&resellerFinance?{reseller_finance:true,...(resellerPolicyOwner&&identity.buyerSubject===resellerPolicyOwner?{reseller_policy_owner:true}:{})}:{}), ...(merchantAssets && sandboxCheckout ? {merchant_assets:true} : {}) })
      if (action === 'merchant-access') return json(await getMerchantAccess(db, identity, after))
      if (action === 'audit') {
        if (after && (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after)))) return reply(400)
        return json(await listSandboxCatalogAudit(db, identity, Number(after)))
      }
      if (action === 'review') {
        if (request.method === 'GET') {
          const statuses = url.searchParams.getAll('status')
          if (statuses.length > 1 || (statuses.length === 1 && statuses[0] !== 'approved')) return reply(400)
          if (!statuses.length) return json(await listReviewQueue(db, identity, after))
          return sandboxCheckout ? json(await listApprovedSandboxSubmissions(db, identity, after)) : reply(404)
        }
        const input = await readStoreJson(request)
        const reviewAction = {
          'pay-match': recordPayCatalogMatch,
          'sandbox-publish': publishSandboxCatalogItem,
          'sandbox-pause': pauseSandboxCatalogItem,
        }[review[2]] ?? recordReviewDecision
        const result = await reviewAction(db, identity, review[1], input)
        return result ? json(result) : reply(404)
      }
      if (action === 'submissions') {
        const merchantId = merchant[1]
        if (request.method === 'GET') {
          return json(await listSubmissions(db, identity, merchantId, countryCode, after))
        }
        const submission = request.method === 'DELETE'
          ? await withdrawSubmission(db, identity, merchantId, merchant[3])
          : await submitDraft(db, identity, merchantId, await readStoreJson(request))
        return submission ? json(submission) : reply(404)
      }
      if (action === 'inventory') {
        const stock = await recordStockCount(db, identity, merchant[1], merchant[3], await readStoreJson(request))
        return stock ? json(stock) : reply(404)
      }
      if(action==='draft-import'){
        const result=await importMerchantDrafts(db,identity,merchant[1],await readStoreJson(request,draftImportBytes),merchant[3]==='commit')
        return result?json(result):reply(404)
      }
      if (action === 'drafts') {
        const merchantId = merchant[1]
        if (request.method === 'GET') {
          return json(await listCatalogDrafts(db, identity, merchantId, countryCode, after))
        }
        const draft = await saveCatalogDraft(db, identity, merchantId, await readStoreJson(request))
        return draft ? json(draft) : reply(404)
      }
      if (action === 'history') return json(await listBuyerOrders(db, context, after))
      if (action === 'list') return json(await listPurchaseDownloads(db, context, after))
      if (action === 'catalog') return json(await listStoreCatalog(db, { tenantId, countryCode, after, sandboxCheckout, search, currency, category }))
      if (action === 'order') {
        if (request.method === 'GET') {
          const order = await getBuyerOrder(db, context)
          return order ? json(order) : reply(404)
        }
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId)) {
          return reply(400)
        }
        const { sku, country_code, reseller_slug,public_id } = await readStoreJson(request)
        if(public_id!==undefined&&(!publicCatalog||!sandboxCheckout||!validPublicProductId(public_id)))return reply(400)
        if (reseller_slug!==undefined && (!resellers || !validResellerSlug(reseller_slug)))return reply(400)
        return json(await createPayOrder(db, { ...context, sku, countryCode: country_code, sandboxCheckout,resellerSlug:reseller_slug??null,resellerFinance,publicId:public_id??null }))
      }
      if(action==='cancel'){
        if(request.body!==null||url.search) return reply(400)
        const cancelled=await cancelUnstartedQuote(db,context)
        return cancelled?json(cancelled):reply(404)
      }
      if (action === 'checkout') {
        return json(await startSandboxCheckout(db, pay, { ...context, verifiedEmail: identity.verifiedEmail }))
      }
      if (action === 'delivery') {
        const delivery = await serviceDeliveryStatus(db,context,sandboxCheckout)??await getDeliveryStatus(db, context)
        return delivery ? json(delivery) : reply(404)
      }
      if (action === 'download' || action === 'receipt') {
        const purchase = await reconcileBuyerPurchase(db, pay, context)
        if (!purchase) return reply(404)
        if (action === 'receipt') return purchase.receipt ? json(purchase.receipt) : reply(404)
        return await servePurchaseDownload(db, files, context)
      }

      const order = await db.prepare(`
        SELECT order_id FROM central_pay_orders
        WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ?
      `).bind(tenantId, orderId, buyerSubject).first()
      if (!order) return reply(404)

      if(action==='fulfill'){
        const service=await serviceDeliveryStatus(db,context,sandboxCheckout)
        if(service){
          if(['revoked','service_unavailable'].includes(service.delivery_status))return json(service)
          if(service.delivery_status==='payment_unverified')await recordVerifiedPurchase(db,pay,context)
          else await reconcileBuyerPurchase(db,pay,context)
          return json(await serviceDeliveryStatus(db,context,sandboxCheckout))
        }
        const prior=await getDeliveryStatus(db,context)
        if(!prior)return reply(404)
        if(prior.delivery_status==='revoked') return json(prior)
        if(prior.delivery_status==='payment_unverified') await recordVerifiedPurchase(db,pay,context)
        else if(!await reconcileBuyerPurchase(db,pay,context)){
          const current=await getDeliveryStatus(db,context)
          if(current?.delivery_status==='revoked') return json(current)
          return reply(404)
        }
        try {await grantPurchaseEntitlement(db,context)} catch(error) {
          if(error.message!=='download_unavailable') throw error
        }
        const delivery=await getDeliveryStatus(db,context)
        return delivery?json(delivery):reply(404)
      }
      if(await serviceDeliveryStatus(db,context,sandboxCheckout))return reply(404)
      await recordVerifiedPurchase(db,pay,context)
      await grantPurchaseEntitlement(db, context)
      return reply(204)
    } catch (error) {
      switch (error?.message) {
        case 'unsupported_content_type':
          return reply(415)
        case 'request_too_large':
          return reply(413)
        case 'invalid_order':
          return reply(400)
        case 'verified_email_required':
        case 'checkout_price_mismatch':
        case 'order_cancelled':
        case 'checkout_already_started':
        case 'checkout_unavailable':
        case 'service_checkout_unavailable':
        case 'application_conflict':
        case 'draft_import_conflict':
        case 'order_conflict':
        case 'order_not_bound':
        case 'payment_not_verified':
          return reply(409)
        case 'product_unavailable':
        case 'download_unavailable':
          return reply(404)
        default:
          return reply(503)
      }
    }
  }
}

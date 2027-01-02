import {carryProductHandoff,productHandoffKey} from './store-session.js'
import {isServiceCandidate} from '../../../shared/store-service-products.mjs'
import StoreReseller from './StoreReseller.jsx'
import { storeCategories } from '../../../shared/store-categories.mjs'
import StoreBrand from './StoreBrand.jsx'
import './App.css'
import StorePreferences from './StorePreferences.jsx'
import {displayMoney} from '../../../shared/store-adoption.mjs'
import StoreMerchant from './StoreMerchant.jsx'
import { useEffect, useRef, useState } from 'react'
import { beginStoreSignIn, finishStoreSignIn, storeRequest, prepareStoreSession, enrollStoreBuyer,carryStoreReferral,storeReferralKey } from './store-session'
import './StoreAccount.css'
import { normalizeCountry, validateCatalogPage, catalogQuoteCountry, validateOrderQuote } from './catalog-region.js'
import {addCartLine,removeCartLine,cartLineKey,cartQuoteSource,getQuoteAttempt,CART_LIMIT} from './shopping-cart.js'

const orderStates = {
  quoted: 'Quoted',
  cancelled:'Cancelled before checkout',
  checkout_started:'Checkout started; payment status pending',
  awaiting_verification: 'Awaiting payment verification',
  verified: 'Payment verified',
  refunded: 'Refunded',
}

export default function StoreAccount({ clientId }) {
  const [finance,setFinance]=useState(false),[policyOwner,setPolicyOwner]=useState(false)
  const [resellers,setResellers]=useState(false)
  const [handoff,setHandoff]=useState(()=>carryProductHandoff(new URL(window.location.href).searchParams,sessionStorage))
 const [sharedProduct,setSharedProduct]=useState(null)
 const [referral,setReferral]=useState(()=>carryStoreReferral(new URL(window.location.href).searchParams,sessionStorage))
  const [token, setToken] = useState(null)
  const [enrollmentToken,setEnrollmentToken]=useState(null)
  const [sandboxCheckout, setSandboxCheckout] = useState(false)
  const [merchantAssets,setMerchantAssets]=useState(false)
  const [publicCatalog,setPublicCatalog]=useState(false)
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const [country, setCountry] = useState('NG')
  const [preferredCurrency,setPreferredCurrency]=useState('')
  const [displayLocale,setDisplayLocale]=useState('en')
  const [catalog, setCatalog] = useState(null)
  const [saved,setSaved]=useState(null)
  const [cart,setCart]=useState([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [purchases, setPurchases] = useState(null)
  const [history, setHistory] = useState(null)
  const [order, setOrder] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [delivery, setDelivery] = useState(null)
  const [orderId, setOrderId] = useState(() => sessionStorage.getItem('domislink-store-order') ?? '')
  const [checkoutUrl, setCheckoutUrl] = useState(null)
  const exchange = useRef(null)
  const quoteAttempts = useRef(new Map())

  useEffect(() => {
    let active = true
    exchange.current ??= finishStoreSignIn(clientId).then(access => access ? prepareStoreSession(access) : null)
    exchange.current.then(session => {
      if (active && session?.enrollmentToken) {
        setEnrollmentToken(session.enrollmentToken)
        setMessage('DomisLink sign-in verified. Join the Store to continue.')
      } else if (active && session) {
        setToken(session.token)
        setSandboxCheckout(session.sandboxCheckout)
        // Read saved profile automatically after verified membership; failure
        // leaves the account usable in English with all existing currencies.
        storeRequest(session.token,'/v1/store/preferences').then(response=>response.json()).then(value=>{
          if(active && value?.selection?.locale==='en'){
            setDisplayLocale(value.selection.locale)
            setPreferredCurrency(value.selection.currencySource==='user'&&/^[A-Z]{3}$/.test(value.selection.currency)?value.selection.currency:'')
            setCatalog(null)
          }
        }).catch(()=>{})
        setMerchantAssets(session.merchantAssets === true)
        setPublicCatalog(session.publicCatalog===true);setResellers(session.resellers===true);setFinance(session.resellerFinance===true);setPolicyOwner(session.policyOwner===true)
      }
    }).catch(error => {
      if (active) setMessage(error.status === 401 ? 'This DomisLink account has no active Store membership.' : 'Sign-in or Store service verification did not complete. Please try again.')
    }).finally(() => {
      if (active) setBusy(false)
    })
    return () => { active = false }
  }, [clientId])

  async function run(action) {
    setBusy(true)
    setMessage('')
    try {
      await action()
    } catch (error) {
      if (error.status === 401) signOut()
      setMessage(error.message || 'The Store could not complete this request.')
    } finally {
      setBusy(false)
    }
  }

  async function joinStore(){
    const session=await enrollStoreBuyer(enrollmentToken)
    setEnrollmentToken(null)
    setToken(session.token)
    setSandboxCheckout(session.sandboxCheckout)
    setMerchantAssets(session.merchantAssets===true)
    setPublicCatalog(session.publicCatalog===true);setResellers(session.resellers===true);setFinance(session.resellerFinance===true);setPolicyOwner(session.policyOwner===true)
    setMessage('Store buyer account connected. No new password needed.')
  }

  async function read(path, options) {
    return (await storeRequest(token, path, options)).json()
  }

  async function loadCatalog(after = '') {
    const code = normalizeCountry(country)
    const data = await read('/v1/store/catalog?' + new URLSearchParams({ country: code, after, q: search.trim(), currency: preferredCurrency, category }))
    setCatalog(validateCatalogPage(data, code, after ? catalog : null))
  }

  async function quote(sku,source=catalog,publicId=null,selectedMarket=country) {
    const selectedCountry = catalogQuoteCountry(source, selectedMarket, sku)
    const listing=source.items.find(item=>item.sku===sku)
    setOrder(null)
    setReceipt(null)
    setDelivery(null)
    setCheckoutUrl(null)
    const {key,id,country:quoteCountry,referral:agent}=getQuoteAttempt(quoteAttempts.current,{
      sku,country:selectedCountry,referral:resellers?referral:null,publicId,
    })
    setOrderId(id)
    sessionStorage.setItem('domislink-store-order', id)
    const data = await read('/v1/store/orders/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku, country_code: quoteCountry,...(agent?{reseller_slug:agent}:{}),...(publicId?{public_id:publicId}:{}) }),
    })
    if((data.reseller_slug??null)!==agent||(data.public_id??null)!==publicId)throw new Error('Referral or shared product quote could not be verified.')
    const result=validateOrderQuote(data,{id,sku,country:quoteCountry,listing})
    setOrder(result.order)
    if(result.priceChanged)setMessage('The price changed since you viewed this product. Review the new quote before continuing.')
    quoteAttempts.current.delete(key)
    setHistory(null)
    return result.order
  }

  function addToCart(sku,source=catalog){
    const next=addCartLine(cart,source,country,sku,resellers?referral:null)
    setCart(next)
    setMessage('Added to cart. Availability and price will be confirmed when you request a quote.')
  }

  async function quoteCartItem(line){
    const source=cartQuoteSource(line,resellers?referral:null)
    if(country!==line.country_code){setCountry(line.country_code);setCatalog(null);setSaved(null)}
    await quote(line.sku,source,null,line.country_code)
    setCart(current=>removeCartLine(current,line))
  }

  function clearHandoff(){sessionStorage.removeItem(productHandoffKey);setHandoff(null);setSharedProduct(null)}
  async function loadSharedProduct(){
    setSharedProduct(null)
    if(!handoff||handoff.agent_slug!==(resellers?referral:null))throw Error('Shared product referral changed. Reopen the original product link.')
    const data=await read('/v1/store/product-handoff?'+new URLSearchParams({public_id:handoff.public_id,country:handoff.country_code,...(handoff.agent_slug?{agent:handoff.agent_slug}:{})}))
    if(data?.public_id!==handoff.public_id||data.country_code!==handoff.country_code||data.agent_slug!==handoff.agent_slug||data.status!=='sandbox_quote_available')throw Error('Shared product could not be verified.')
    const source=validateCatalogPage({country_code:data.country_code,items:[data.item],next_cursor:null},handoff.country_code)
    setCountry(handoff.country_code);setCatalog(null);setSaved(null);setSharedProduct(source)
  }
  async function cancelQuote(){
    const data=await read('/v1/store/orders/'+encodeURIComponent(order.order_id)+'/cancel',{method:'POST'})
    if(data?.order_id!==order.order_id||data.status!=='cancelled')throw new Error('Cancellation could not be verified.')
    setOrder(data);setCheckoutUrl(null);setDelivery(null);setHistory(null);setMessage('Unstarted quote cancelled. No payment or refund was made.')
  }

  async function loadSaved(after=''){
    const code=normalizeCountry(country)
    const page=await read('/v1/store/saved-products?'+new URLSearchParams({country:code,after}))
    if(page?.country_code!==code||!Array.isArray(page.items)||page.items.length>25)throw new Error('Saved products could not be loaded.')
    setSaved(previous=>after?{...page,items:[...previous.items,...page.items]}:page)
  }
  async function changeSaved(sku,method){
    const code=normalizeCountry(country)
    await storeRequest(token,'/v1/store/saved-products/'+encodeURIComponent(sku)+'?'+new URLSearchParams({country:code}),{method})
    await loadSaved()
    setMessage(method==='PUT'?'Product saved.':'Product removed.')
  }

  async function loadHistory(after = '') {
    const data = await read('/v1/store/orders?' + new URLSearchParams({ after }))
    setHistory(after ? { ...data, items: [...history.items, ...data.items] } : data)
  }

  async function lookupOrder(id = orderId.trim()) {
    setReceipt(null)
    setDelivery(null)
    setCheckoutUrl(null)
    setOrder(null)
    setOrderId(id)
    const match = await read('/v1/store/orders/' + encodeURIComponent(id))
    setOrder(match)
    sessionStorage.setItem('domislink-store-order', match.order_id)
  }

  async function loadDelivery(id = order.order_id) {
    const data = await read('/v1/store/orders/' + encodeURIComponent(id) + '/delivery')
    if (data?.order_id !== id || !['revoked','payment_unverified','granted','claim_required','file_pending','service_unavailable','service_provisioning_pending'].includes(data.delivery_status)) {
      throw new Error('Delivery status could not be verified.')
    }
    setDelivery(data.delivery_status)
    return data.delivery_status
  }

  async function loadReceipt() {
    setReceipt(null)
    const data = await read('/v1/store/orders/' + encodeURIComponent(order.order_id) + '/receipt')
    if (data?.order_id !== order.order_id || data.currency !== order.currency ||
        data.amount_minor !== order.amount_minor || !data.receipt_id ||
        !Number.isFinite(Date.parse(data.occurred_at))) {
      throw new Error('This receipt could not be verified.')
    }
    setReceipt(data)
  }

  async function startCheckout() {
    setCheckoutUrl(null)
    const result = await read('/v1/store/orders/' + encodeURIComponent(order.order_id) + '/checkout', { method: 'POST' })
    if (result.status === 'redirect_ready') {
      const url = new URL(result.checkout_url)
      if (url.origin !== 'https://checkout.paystack.com' || url.username || url.password) {
        throw new Error('The checkout link could not be verified.')
      }
      setOrder(previous=>({...previous,status:'awaiting_verification'}))
      setCheckoutUrl(url.href)
    } else {
      setOrder(previous=>({...previous,status:'checkout_started'}))
      setMessage('Checkout is pending. Check the order again before retrying.')
    }
  }

  async function loadPurchases(after = '') {
    const data = await read('/v1/store/purchases?' + new URLSearchParams({ after }))
    setPurchases(after ? { ...data, items: [...purchases.items, ...data.items] } : data)
  }

  async function download(item) {
    const response = await storeRequest(token, '/v1/store/orders/' + encodeURIComponent(item.order_id) + '/download')
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = item.filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function adoptPreferences(selection){
    setDisplayLocale(selection.locale)
    setPreferredCurrency(selection.currencySource==='user'&&/^[A-Z]{3}$/.test(selection.currency)?selection.currency:'')
    setCatalog(null)
  }
  const money=item=>displayMoney(item,displayLocale)

  function signOut() {
    setToken(null)
    setEnrollmentToken(null)
    setPreferredCurrency('')
    setDisplayLocale('en')
    setSandboxCheckout(false)
    setMerchantAssets(false)
    setPublicCatalog(false);setResellers(false);setFinance(false);setPolicyOwner(false);setReferral(null);sessionStorage.removeItem(storeReferralKey)
    setReceipt(null)
    setDelivery(null)
    setCatalog(null)
    setSaved(null)
    setCart([])
    setPurchases(null)
    setHistory(null)
    setOrder(null)
    setOrderId('')
    sessionStorage.removeItem('domislink-store-order')
    clearHandoff()
    setCheckoutUrl(null)
    setMessage('')
    exchange.current = null
    quoteAttempts.current.clear()
  }

  return (
    <main className="store-account">
      <header>
        <StoreBrand/><a href="https://domislink.com/">DomisLink ecosystem</a>
        {token && <button type="button" disabled={busy} onClick={signOut}>Sign out of Store</button>}
      </header>
      <h1>Store account</h1>
      <p role="status">{busy ? 'Working…' : message}</p>
      {token && resellers && <StoreReseller busy={busy} run={run} read={read} sandboxCheckout={sandboxCheckout} finance={finance} policyOwner={policyOwner} publicCatalog={publicCatalog}/>}
      {token && resellers && referral && <p>Referral storefront: {referral} <button type="button" disabled={busy} onClick={()=>{sessionStorage.removeItem(storeReferralKey);setReferral(null);setSharedProduct(null)}}>Remove referral</button></p>}
      {enrollmentToken && <section><h2>Join Webstore</h2><p>Connect your verified DomisLink account as a buyer. This does not create a merchant account or authorize payments.</p><button type="button" disabled={busy} onClick={()=>run(joinStore)}>Join Store</button><button type="button" disabled={busy} onClick={signOut}>Cancel</button></section>}
      {!token && !enrollmentToken && <button type="button" disabled={busy} onClick={() => run(() => beginStoreSignIn(clientId))}>Sign in with DomisLink</button>}
      {handoff&&<section><h2>Shared product</h2><p>Sign in to check current merchant approval, storefront eligibility, price and approved delivery file. No payment is made.</p>
      {token&&<button disabled={busy||!publicCatalog||!sandboxCheckout} onClick={()=>run(loadSharedProduct)}>Check shared product</button>}
      {sharedProduct&&<><p>{sharedProduct.items[0].title??sharedProduct.items[0].sku} · {money(sharedProduct.items[0])}</p>
      <button disabled={busy||country!==sharedProduct.country_code||handoff.agent_slug!==(resellers?referral:null)} onClick={()=>run(()=>quote(sharedProduct.items[0].sku,sharedProduct,handoff.public_id))}>Get sandbox quote for shared product</button></>}
      <button disabled={busy} onClick={clearHandoff}>Dismiss shared product</button></section>}
      {token && (
        <>
          <section>
            <h2>Catalog</h2>
            {preferredCurrency && <p>Showing offers priced in {preferredCurrency}. No currency conversion.</p>}
            <form onSubmit={event => { event.preventDefault(); run(() => loadCatalog()) }}>
              <label>Country code <input value={country} onChange={event => { setCountry(event.target.value); setCatalog(null); setSaved(null) }} disabled={busy} maxLength={2} pattern="[A-Za-z]{2}" required /></label>
              <label>Search products <input value={search} onChange={event => { setSearch(event.target.value); setCatalog(null) }} disabled={busy} maxLength={100} placeholder="Name, description or product code" /></label>
              <label>Category <select value={category} disabled={busy} onChange={event=>{setCategory(event.target.value);setCatalog(null)}}><option value="">All categories</option>{Object.entries(storeCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
              <button disabled={busy}>Search catalog</button>
            </form>
            {catalog && (catalog.items.length ? (
              <ul>{catalog.items.map(item => (
                <li key={item.sku}><span>{item.title ?? item.sku} · {money(item)}</span>
                  <span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>
                  {item.description && <p>{item.description}</p>}
                  {isServiceCandidate(item.sku)?<p>App access pending target-service verification. No checkout.</p>:<><button type="button" disabled={busy} onClick={() => run(() => quote(item.sku))}>Get quote</button><button type="button" disabled={busy} onClick={()=>run(()=>addToCart(item.sku))}>Add to cart</button></>}
                  <button disabled={busy} onClick={()=>run(()=>changeSaved(item.sku,'PUT'))}>Save product</button>
                </li>
              ))}</ul>
            ) : <p>No matching products are available for this country.</p>)}
            {catalog?.next_cursor && <button disabled={busy || country.toUpperCase() !== catalog.country_code} onClick={() => run(() => loadCatalog(catalog.next_cursor))}>More catalog items</button>}
          </section>
          <section>
            <h2>Saved products</h2>
            <button disabled={busy} onClick={()=>run(()=>loadSaved())}>Load saved products</button>
            {saved && <ul>{saved.items.map(item=><li key={item.sku}>
              <span>{item.available===1?(item.title??item.sku)+' · '+money(item):item.sku+' · Currently unavailable'}</span>
              {item.available===1 && <><span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>{item.description && <p>{item.description}</p>}{isServiceCandidate(item.sku)?<p>App access pending target-service verification. No checkout.</p>:<><button type="button" disabled={busy} onClick={()=>run(()=>quote(item.sku,saved))}>Get quote</button><button type="button" disabled={busy} onClick={()=>run(()=>addToCart(item.sku,saved))}>Add to cart</button></>}</>}
              <button disabled={busy} onClick={()=>run(()=>changeSaved(item.sku,'DELETE'))}>Remove</button>
            </li>)}</ul>}
            {saved && !saved.items.length && <p>No products saved in this country.</p>}
            {saved?.next_cursor && <button disabled={busy} onClick={()=>run(()=>loadSaved(saved.next_cursor))}>More saved products</button>}
          </section>
          <section aria-labelledby="store-cart-title">
            <h2 id="store-cart-title">Shopping cart ({cart.length}/{CART_LIMIT})</h2>
            <p>Keep items from different markets in this session. Displayed prices are snapshots only; request a fresh quote for each item. Payments are never started from the cart.</p>
            {cart.length? <ul>{cart.map(line=><li key={cartLineKey(line)}>
              <span>{line.title} · {money(line)} · {line.country_code}{line.referral?' · Referral: '+line.referral:''}</span>
              {line.referral!==(resellers?referral:null)&&<p>Referral changed. Remove this item and add it again.</p>}
              <button type="button" disabled={busy||line.referral!==(resellers?referral:null)} onClick={()=>run(()=>quoteCartItem(line))}>Review &amp; quote</button>
              <button type="button" disabled={busy} onClick={()=>setCart(current=>removeCartLine(current,line))}>Remove from cart</button>
            </li>)}</ul>:<p>Your cart is empty. Add products from the catalogue or saved products.</p>}
            {cart.length>0&&<button type="button" disabled={busy} onClick={()=>setCart([])}>Clear cart</button>}
          </section>
          <section>
            <h2>Orders</h2>
            <button disabled={busy} onClick={() => run(() => loadHistory())}>Load order history</button>
            {history && (history.items.length ? (
              <ul>{history.items.map(item => (
                <li key={item.order_id}>
                  <span>{item.sku} · {money(item)} · {orderStates[item.status]}<br /><code>{item.order_id}</code></span>
                  <button disabled={busy} onClick={() => run(() => lookupOrder(item.order_id))}>Open order</button>
                </li>
              ))}</ul>
            ) : <p>No orders yet.</p>)}
            {history?.next_cursor && <button disabled={busy} onClick={() => run(() => loadHistory(history.next_cursor))}>More orders</button>}
            <form onSubmit={event => { event.preventDefault(); run(lookupOrder) }}>
              <label>Order ID <input value={orderId} onChange={event => setOrderId(event.target.value)} maxLength={128} required /></label>
              <button disabled={busy}>Check order</button>
            </form>
            {order && (
              <>
                <p>{order.sku} · {money(order)} · {orderStates[order.status]}</p>
                <p>Order ID <code>{order.order_id}</code></p>
                {import.meta.env.VITE_STORE_SANDBOX_CHECKOUT === 'true' && sandboxCheckout && !isServiceCandidate(order.sku) && order.status !== 'verified' && order.status !== 'refunded' && order.status !== 'cancelled' &&
                  <div>
                    <p id="sandbox-checkout-fee-note">The order price above excludes any processing fee. Paystack shows the final total before you confirm. Use a test card only.</p>
                    <button disabled={busy} aria-describedby="sandbox-checkout-fee-note" onClick={() => run(startCheckout)}>Start sandbox checkout</button>
                  </div>}
                {order.status==='quoted' && !checkoutUrl && <button type="button" disabled={busy} onClick={()=>run(cancelQuote)}>Cancel unstarted quote</button>}
                {checkoutUrl && <a href={checkoutUrl} rel="noreferrer">Continue to sandbox checkout</a>}
                {order.status === 'verified' && (
                  <div className="store-receipt">
                    <button type="button" disabled={busy} onClick={() => run(loadReceipt)}>View receipt</button>
                    {receipt && <div className="store-receipt-details">
                      <h3>Payment receipt</h3>
                      <dl>
                        <dt>Merchant</dt><dd>{receipt.merchant_name}</dd>
                        <dt>Receipt ID</dt><dd><code>{receipt.receipt_id}</code></dd>
                        <dt>Payment reference</dt><dd><code>{receipt.external_reference}</code></dd>
                        <dt>Verified at</dt><dd><time dateTime={receipt.occurred_at}>{new Date(receipt.occurred_at).toLocaleString()}</time></dd>
                        <dt>Verified order amount</dt><dd>{money(receipt)}</dd>
                      </dl>
                      <p>Your payment provider’s receipt shows the total charged, including any processing fee.</p>
                    </div>}
                  </div>
                )}
                {order.status!=='cancelled' && <button disabled={busy} onClick={() => run(() => loadDelivery())}>Check purchase delivery</button>}
                {delivery && <p role="status">{{
                  revoked: 'Purchase delivery revoked.',
                  payment_unverified: 'Payment has not been verified.',
                  granted: 'Download access granted. Open My downloads; delivery is checked again when you download.',
                  claim_required: 'Payment recorded. Claim the purchase to get download access.',
                  file_pending: 'Payment recorded. The merchant file is not available yet.',
                  service_unavailable:'Service access is not configured for this order. No access is granted.',
                  service_provisioning_pending:'Verified sandbox purchase. App provisioning is pending; no app access has been granted.',
                }[delivery]}</p>}
                {order.status !== 'refunded' && order.status!=='cancelled' && <button disabled={busy} onClick={() => run(async () => {
                  const result=await read('/v1/store/orders/'+encodeURIComponent(order.order_id)+'/fulfill',{method:'POST'})
                  if(result?.order_id!==order.order_id || !['granted','file_pending','revoked','service_unavailable','service_provisioning_pending'].includes(result.delivery_status)){
                    throw new Error('Purchase delivery could not be verified.')
                  }
                  setDelivery(result.delivery_status)
                  if(result.delivery_status!=='service_unavailable')setOrder({...order,status:result.delivery_status==='revoked'?'refunded':'verified'})
                  setCheckoutUrl(null)
                  setHistory(null)
                  await loadPurchases()
                })}>Claim purchase</button>}
              </>
            )}
          </section>
          <StorePreferences busy={busy} run={run} read={read} onSelection={adoptPreferences}/>
          <StoreMerchant busy={busy} run={run} read={read} request={(path,options)=>storeRequest(token,path,options)} sandboxCheckout={sandboxCheckout} merchantAssets={merchantAssets} publicCatalog={publicCatalog} resellers={resellers} />
          <section>
            <h2>My downloads</h2>
            <button disabled={busy} onClick={() => run(() => loadPurchases())}>Load downloads</button>
            {purchases && (purchases.items.length ? (
              <ul>{purchases.items.map(item => (
                <li key={item.order_id}><span>{item.filename}</span>
                  <button disabled={busy} onClick={() => run(() => download(item))}>Download</button>
                </li>
              ))}</ul>
            ) : <p>No active downloads.</p>)}
            {purchases?.next_cursor && <button disabled={busy} onClick={() => run(() => loadPurchases(purchases.next_cursor))}>More downloads</button>}
          </section>
        </>
      )}
    </main>
  )
}

import {isServiceCandidate,serviceHandoffChecks} from '../../../shared/store-service-products.mjs'
import {selectManifestAsset,confirmManifestFile,maxAssetManifestBytes} from '../../../shared/store-asset-manifest.mjs'
import StoreResellerReview from './StoreResellerReview.jsx'
import StoreDraftImport from './StoreDraftImport.jsx'
import { storeCategories } from '../../../shared/store-categories.mjs'
import { useState } from 'react'

function send(method, data) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
}

function CatalogMerchant({ merchant, busy, run, read, request, merchantAssets, publicCatalog }) {
  const [country, setCountry] = useState('NG')
  const [drafts, setDrafts] = useState(null)
  const [editing, setEditing] = useState(null)
  const [formRevision,setFormRevision]=useState(0)
  const [submissions, setSubmissions] = useState(null)
  const [notice, setNotice] = useState('')
  const [dashboard,setDashboard]=useState(null)
  const [assets,setAssets]=useState(null)
  const [assetStatus,setAssetStatus]=useState({})
  const [fulfillment,setFulfillment]=useState(null)
  const path = '/v1/store/merchants/' + encodeURIComponent(merchant)
  const code = country.toUpperCase()

  async function load(kind, after = '') {
    const page = await read(path + '/' + kind + '?' + new URLSearchParams({ country: code, after }))
    const set = kind === 'drafts' ? setDrafts : setSubmissions
    set(previous => after ? { ...page, items: [...previous.items, ...page.items] } : page)
  }

  async function save(event) {
    const fields = new FormData(event.currentTarget)
    const amount = Number(fields.get('amount_minor'))
    if (!Number.isSafeInteger(amount) || amount < 1) throw new Error('Enter a whole amount in minor currency units.')
    await read(path + '/drafts', send('PUT', {
      sku: fields.get('sku'), title: fields.get('title'), country_code: code,
      currency: String(fields.get('currency')).toUpperCase(), amount_minor: amount,
      category: fields.get('category'), description: fields.get('description'),
    }))
    setNotice('Draft saved. Previously submitted versions are unchanged.')
    setEditing(null)
    setFormRevision(value=>value+1)
    await load('drafts')
  }

  async function updateStock(event, item) {
    const operation = event.nativeEvent.submitter?.value ?? 'count'
    const raw = String(new FormData(event.currentTarget).get('stock_units') ?? '')
    const units = operation === 'untrack' ? null : Number(raw)
    if (operation !== 'untrack' && (!/^(?:0|[1-9][0-9]{0,6})$/.test(raw) ||
        !Number.isSafeInteger(units) || units > 1_000_000)) {
      throw new Error('Enter a whole count between 0 and 1,000,000.')
    }
    try {
      const saved = await read(path + '/inventory/' + encodeURIComponent(item.sku), send('PUT', {
        country_code: item.country_code, expected_revision: item.stock_revision, units,
      }))
      setDrafts(previous => previous && ({ ...previous,
        items: previous.items.map(row => row.sku === item.sku ? { ...row, ...saved } : row) }))
      setNotice(units === null ? 'Inventory tracking stopped.' : 'Stock count saved.')
    } catch (error) {
      if (error?.message !== 'This item is unavailable.') throw error
      await load('drafts')
      throw new Error('Stock count was not saved. Drafts were reloaded; check the latest count before trying again.')
    }
  }

  async function loadFulfillment(after='') {
    const page=await read(path+'/fulfillment?'+new URLSearchParams({country:code,after}))
    setFulfillment(previous=>after?{...page,items:[...previous.items,...page.items]}:page)
  }
  async function loadAssets(after='') {
    const page=await read(path+'/assets?'+new URLSearchParams({country:code,after}))
    setAssets(previous=>after?{...page,items:[...previous.items,...page.items]}:page)
  }
  async function loadAssetStatus(item){
    setAssetStatus(previous=>({...previous,[item.submission_id]:null}))
    const status=await read(path+'/assets/'+encodeURIComponent(item.submission_id)+'?'+new URLSearchParams({country:code}))
    setAssetStatus(previous=>({...previous,[item.submission_id]:status}))
  }
  async function upload(event,item) {
    const fields=new FormData(event.currentTarget)
    const file=fields.get('asset')
    const register=fields.get('register')
    if (!(file instanceof File) || file.size<1 || file.size>5*1024*1024 ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file.name)) {
      throw new Error('Choose a 1-byte to 5 MB file with a simple filename (letters, numbers, dots, underscores or hyphens).')
    }
    const status=assetStatus[item.submission_id]
    if(!status || status.latest?.decision==='pending')throw new Error('Check the latest file revision before uploading.')
    let proof={}
    if(register instanceof File&&register.size){
      if(register.size>maxAssetManifestBytes)throw new Error('Inventory register exceeds 128 KB.')
      const manifest=await confirmManifestFile(selectManifestAsset(await register.text(),item.sku),file)
      proof={'X-Store-Asset-SKU':manifest.sku,'X-Store-Asset-SHA256':manifest.sha256,'X-Store-Asset-Bytes':String(manifest.bytes)}
    }
    setAssetStatus(previous=>({...previous,[item.submission_id]:null}))
    await request(path+'/assets/'+encodeURIComponent(item.submission_id),{
      method:'PUT',headers:{'Content-Type':'application/octet-stream','X-Store-Filename':file.name,'X-Store-Expected-Revision':String(status.latest?.revision??0),...proof},body:file,
    })
    setNotice((proof['X-Store-Asset-SHA256']?'Inventory ZIP checksum verified. ':'')+'Private file revision uploaded for independent review. Previous approved versions remain intact.')
    await loadAssetStatus(item)
    await loadAssets()
  }

  return (
    <div>
      <h3>Catalog for {merchant}</h3>
      <label>Merchant catalog country <input maxLength={2} value={country} disabled={busy}
        onChange={event => { setCountry(event.target.value); setEditing(null); setFormRevision(value=>value+1); setDrafts(null); setSubmissions(null); setDashboard(null); setAssets(null); setAssetStatus({}); setFulfillment(null); setNotice('') }} /></label>
      <h3>Merchant dashboard</h3>
      <button disabled={busy} onClick={()=>run(()=>loadFulfillment())}>Load order fulfillment</button>
      {fulfillment && <ul>{fulfillment.items.map(item=><li key={item.order_id}>
        <span>{item.sku} · {item.currency} {item.amount_minor} minor units · {item.delivery_status.replaceAll('_',' ')}</span>
        <code>{item.order_id}</code>
      </li>)}</ul>}
      {fulfillment && !fulfillment.items.length && <p>No recorded sandbox orders.</p>}
      {fulfillment?.next_cursor && <button disabled={busy} onClick={()=>run(()=>loadFulfillment(fulfillment.next_cursor))}>More orders</button>}
      <button disabled={busy} onClick={()=>run(async()=>setDashboard(await read(path+'/dashboard?'+new URLSearchParams({country:code}))))}>Refresh dashboard</button>
      {dashboard && <div>
        <p>Drafts: {dashboard.drafts} · Awaiting review: {dashboard.awaiting_review} · Sandbox listings: {dashboard.sandbox_listings}</p>
        <h4>Recorded sandbox sales</h4>
        <p>New attributed sandbox orders only; not actual income or payouts.</p>
        {dashboard.sales.length ? <ul>{dashboard.sales.map(row=><li key={row.currency}>
          <span>{row.currency}: {row.orders} orders · {row.verified} verified · {row.refunded} refunded</span>
          <span>Verified amount: {row.verified_minor} minor units · Refunded: {row.refunded_minor} minor units</span>
        </li>)}</ul> : <p>No attributed sandbox orders yet.</p>}
      </div>}
      <h4>{editing ? 'Edit draft' : 'New product draft'}</h4>
      <form key={formRevision} onSubmit={event => { event.preventDefault(); run(() => save(event)) }}>
        <label>SKU <input name="sku" required maxLength={128} defaultValue={editing?.sku??''} readOnly={Boolean(editing)} /></label>
        <label>Product title <input name="title" required maxLength={160} defaultValue={editing?.title??''} /></label>
        <label>Category <select name="category" defaultValue={editing?.category??'uncategorized'}>{Object.entries(storeCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Product description <textarea name="description" defaultValue={editing?.description??''} maxLength={400} rows={3} placeholder="Describe the digital product, what is included and any requirements." /></label>
        <label>Amount in minor units <input name="amount_minor" type="number" min="1" step="1" required defaultValue={editing?.amount_minor??''} /></label>
        <label>Currency <input name="currency" defaultValue={editing?.currency??'NGN'} required maxLength={3} /></label>
        <button disabled={busy}>Save draft</button>
        {editing && <button type="button" disabled={busy} onClick={()=>{setEditing(null);setFormRevision(value=>value+1)}}>Cancel edit</button>}
      </form>
      <StoreDraftImport path={path} busy={busy} run={run} read={read} reload={()=>load('drafts')}/>
      {notice && <p role="status">{notice}</p>}
      <button disabled={busy} onClick={() => run(() => load('drafts'))}>Load drafts</button>
      {drafts?.items.length > 0 && <ul>{drafts.items.map(item => (
        <li key={item.sku}>
          <span>{item.title} · {item.sku}</span>
          <button disabled={busy} type="button" onClick={()=>{setEditing(item);setFormRevision(value=>value+1)}}>Edit draft</button>
          <span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>
          {item.description && <p>{item.description}</p>}
          <span>{item.stock_units == null ? 'Inventory not tracked' : item.stock_units === 0
            ? 'Out of stock · 0 units' : `${item.stock_units} units on hand`}</span>
          {Number.isSafeInteger(item.stock_revision) && <form key={item.stock_revision} onSubmit={event => {
            event.preventDefault()
            run(() => updateStock(event, item))
          }}>
            <label>Stock on hand for {item.title}
              <input name="stock_units" type="number" min="0" max="1000000" step="1"
                defaultValue={item.stock_units ?? ''} required disabled={busy} />
            </label>
            <button value="count" disabled={busy}>Save stock count</button>
            {item.stock_units != null && <button value="untrack" formNoValidate disabled={busy}>Stop tracking</button>}
          </form>}
          <button disabled={busy} onClick={() => run(async () => {
            await read(path + '/submissions', send('POST', { sku: item.sku, country_code: item.country_code }))
            setNotice('Submitted for review.')
            await load('submissions')
          })}>Submit for review</button>
        </li>
      ))}</ul>}
      {drafts && !drafts.items.length && <p>No drafts for this country.</p>}
      {drafts?.next_cursor && <button disabled={busy} onClick={() => run(() => load('drafts', drafts.next_cursor))}>More drafts</button>}
      <h3>Submissions</h3>
      <button disabled={busy} onClick={() => run(() => load('submissions'))}>Load submissions</button>
      {submissions?.items.length > 0 && <ul>{submissions.items.map(item => (
        <li key={item.submission_id}>
          <span>{item.title} · {item.withdrawn_at ? 'Withdrawn' : item.decision ?? 'Awaiting review'}</span>
          <span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>
          {item.description && <p>{item.description}</p>}
          {publicCatalog && !item.withdrawn_at && item.decision!=='rejected' && <div>
            <p>{item.public_visible===1?'Published publicly':item.public_consent===1?'Public display consent recorded; awaiting independent publication':'Not consented for public display'}</p>
            <button type="button" disabled={busy} onClick={()=>run(async()=>{
              const consent=item.public_consent===1?0:1
              await read(path+'/public-consent/'+encodeURIComponent(item.submission_id),send('PUT',{consent,expected_revision:item.public_revision}))
              setNotice(consent?'Consent given to publicly display the submitted title, description and price.':'Public display consent withdrawn.')
              await load('submissions')
            })}>{item.public_consent===1?'Withdraw public consent':'Allow public display of product details and price'}</button>
          </div>}
          {isServiceCandidate(item.sku)&&<p>App-service handoff pending. Generic file upload, public listing and Store checkout cannot establish paid app access.</p>}
          {merchantAssets && !isServiceCandidate(item.sku) && item.decision==='approved' && !item.withdrawn_at &&
            <div><button disabled={busy} onClick={()=>run(()=>loadAssetStatus(item))}>Check file revision</button>
            {assetStatus[item.submission_id]&&<p>{assetStatus[item.submission_id].latest?('Revision '+assetStatus[item.submission_id].latest.revision+' · '+assetStatus[item.submission_id].latest.decision):'No file uploaded'}</p>}
            {assetStatus[item.submission_id]&&assetStatus[item.submission_id].latest?.decision!=='pending'&&<form onSubmit={event=>{event.preventDefault();run(()=>upload(event,item))}}>
              <label>Private digital file (max 5 MB; load latest files before revising)<input name="asset" type="file" required disabled={busy}/></label>
              <label>Optional private inventory register CSV (checks SKU, file name, size and SHA-256 before upload)<input name="register" type="file" accept=".csv,text/csv" disabled={busy}/></label>
              <button disabled={busy}>Upload for review</button>
            </form>}</div>}
          {!item.decision && !item.withdrawn_at && <button disabled={busy} onClick={() => run(async () => {
            await read(path + '/submissions/' + encodeURIComponent(item.submission_id), { method: 'DELETE' })
            setNotice('Submission withdrawn.')
            await load('submissions')
          })}>Withdraw submission</button>}
        </li>
      ))}</ul>}
      {submissions && !submissions.items.length && <p>No submissions for this country.</p>}
      {submissions?.next_cursor && <button disabled={busy} onClick={() => run(() => load('submissions', submissions.next_cursor))}>More submissions</button>}
      {merchantAssets && <div>
        <h3>Private digital files</h3>
        <button disabled={busy} onClick={()=>run(()=>loadAssets())}>Check uploaded files</button>
        {assets && <ul>{assets.items.map(item=><li key={item.submission_id}>
          <span>{item.filename} · Revision {item.revision} · {item.size_bytes} bytes · {item.decision}</span>
        </li>)}</ul>}
        {assets?.next_cursor && <button disabled={busy} onClick={()=>run(()=>loadAssets(assets.next_cursor))}>More files</button>}
      </div>}
    </div>
  )
}

function SandboxCatalogReview({ busy, run, read }) {
  const [approved, setApproved] = useState(null)
  const [audit, setAudit] = useState(null)
  const [notice, setNotice] = useState('')

  async function load(kind, after = '') {
    const query = new URLSearchParams({ after })
    if (kind === 'approved') query.set('status', 'approved')
    const path = kind === 'approved' ? 'catalog-reviews' : 'sandbox-catalog-audit'
    const page = await read('/v1/store/' + path + '?' + query)
    const set = kind === 'approved' ? setApproved : setAudit
    set(previous => after ? { ...page, items: [...previous.items, ...page.items] } : page)
  }

  async function update(item, action, fields = {}) {
    setNotice('')
    await read('/v1/store/catalog-reviews/' + encodeURIComponent(item.submission_id) + '/' + action,
      send('PUT', { merchant_id: item.merchant_id, ...fields }))
    await load('approved')
    if (action !== 'pay-match') setAudit(null)
    setNotice({ 'pay-match': 'Pay match saved.', 'sandbox-publish': 'Sandbox listing published.',
      'sandbox-pause': 'Sandbox listing paused.' }[action])
  }

  return (
    <div>
      <h3>Sandbox publication</h3>
      <button disabled={busy} onClick={() => run(() => load('approved'))}>Load approved submissions</button>
      {notice && <p role="status">{notice}</p>}
      {approved?.items.length > 0 && <ul>{approved.items.map(item => (
        <li key={item.submission_id}>
          <span>{item.title} · {item.merchant_id} · {item.visibility}</span>
          <span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>
          {item.description && <p>{item.description}</p>}
          <span>{{
            merchant_suspended: 'Merchant access is suspended or unavailable.',
            service_contract_required:'App-service checkout and publication blocked: target-app lifecycle proof required.',
            match_required: 'Match a verified Pay sandbox product first.',
            pay_product_unavailable: 'Pay product unavailable.',
            price_mismatch: 'Pay price or currency does not match.',
            refresh_match: 'Refresh the Pay match before publication.',
            sku_conflict: 'This SKU is already occupied.',
            ready: 'Ready for sandbox publication.',
          }[item.publication_readiness] ?? 'Readiness unverified.'}</span>
          {item.publication_readiness==='service_contract_required'?<ul>{serviceHandoffChecks.map(check=><li key={check}>{check}</li>)}</ul>:<form onSubmit={event => {
            event.preventDefault()
            const product_id = String(new FormData(event.currentTarget).get('product_id')).trim()
            run(() => update(item, 'pay-match', { product_id }))
          }}>
            <label>Pay product ID <input name="product_id" required maxLength={128}
              defaultValue={item.matched_product_id ?? ''} disabled={busy} /></label>
            <button disabled={busy}>Match Pay product</button>
          </form>}
          {item.publication_readiness === 'ready' && item.visibility !== 'published' &&
            <button disabled={busy} onClick={() => run(() => update(item, 'sandbox-publish'))}>
              {item.visibility === 'paused' ? 'Restore sandbox listing' : 'Publish to sandbox'}
            </button>}
          {item.visibility === 'published' &&
            <button disabled={busy} onClick={() => run(() => update(item, 'sandbox-pause'))}>Pause sandbox listing</button>}
        </li>
      ))}</ul>}
      {approved && !approved.items.length && <p>No approved submissions.</p>}
      {approved?.next_cursor && <button disabled={busy} onClick={() => run(() => load('approved', approved.next_cursor))}>More approved submissions</button>}
      <h3>Sandbox catalog history</h3>
      <button disabled={busy} onClick={() => run(() => load('audit'))}>Load catalog history</button>
      {audit?.items.length > 0 && <ul>{audit.items.map(item => (
        <li key={item.event_id}><span>{item.sku} · {item.action}</span><span>{item.occurred_at} UTC</span></li>
      ))}</ul>}
      {audit && !audit.items.length && <p>No catalog changes recorded.</p>}
      {audit?.next_cursor && <button disabled={busy} onClick={() => run(() => load('audit', audit.next_cursor))}>More catalog changes</button>}
    </div>
  )
}

function CatalogReviewer({ busy, run, read }) {
  const [queue, setQueue] = useState(null)
  const [notice, setNotice] = useState('')
  async function load(after = '') {
    const page = await read('/v1/store/catalog-reviews?' + new URLSearchParams({ after }))
    setQueue(previous => after ? { ...page, items: [...previous.items, ...page.items] } : page)
  }

  async function decide(item, decision) {
    await read('/v1/store/catalog-reviews/' + encodeURIComponent(item.submission_id),
      send('PUT', { merchant_id: item.merchant_id, decision }))
    setNotice(decision === 'approved' ? 'Submission approved.' : 'Submission rejected.')
    await load()
  }

  return (
    <div>
      <h3>Catalog review</h3>
      <button disabled={busy} onClick={() => run(() => load())}>Load review queue</button>
      {notice && <p role="status">{notice}</p>}
      {queue?.items.length > 0 && <ul>{queue.items.map(item => (
        <li key={item.submission_id}>
          <span>{item.title} · {item.merchant_id} · {item.country_code} · {item.amount_minor} minor units ({item.currency})</span>
          <span>{storeCategories[item.category] ?? storeCategories.uncategorized}</span>
          {item.description && <p>{item.description}</p>}
          <button disabled={busy} onClick={() => run(() => decide(item, 'approved'))}>Approve</button>
          <button disabled={busy} onClick={() => run(() => decide(item, 'rejected'))}>Reject</button>
        </li>
      ))}</ul>}
      {queue && !queue.items.length && <p>No submissions awaiting review.</p>}
      {queue?.next_cursor && <button disabled={busy} onClick={() => run(() => load(queue.next_cursor))}>More reviews</button>}
    </div>
  )
}

function MerchantOnboarding({ busy, run, read, access, reloadAccess }) {
  const [applications, setApplications] = useState(null)
  const [queue, setQueue] = useState(null)
  const [notice, setNotice] = useState('')
  const ownPath = '/v1/store/merchant-applications'
  const reviewPath = '/v1/store/merchant-application-reviews'
  async function load(kind, after = '') {
    const page = await read((kind === 'own' ? ownPath : reviewPath) + '?' + new URLSearchParams({ after }))
    const set = kind === 'own' ? setApplications : setQueue
    set(previous => after ? { ...page, items: [...previous.items, ...page.items] } : page)
  }
  async function submit(event) {
    const data = new FormData(event.currentTarget)
    await read(ownPath, send('POST', { display_name: String(data.get('display_name')).trim(),
      country_code: String(data.get('country_code')).trim().toUpperCase() }))
    setNotice('Merchant application submitted for review.')
    await load('own')
  }
  async function decide(item, decision) {
    await read(reviewPath + '/' + encodeURIComponent(item.application_id), send('PUT', { decision }))
    setNotice(decision === 'approved' ? 'Merchant access approved.' : 'Merchant application rejected.')
    await load('review')
  }
  const open = applications?.items.some(item => item.status !== 'rejected')
  return <div>
    <h3>Become a merchant</h3>
    <p>Apply with your existing DomisLink account. A reviewer must approve access before you can publish products. Approval is not a government or identity verification badge.</p>
    {notice && <p role="status">{notice}</p>}
    <button disabled={busy} onClick={() => run(() => load('own'))}>Check my applications</button>
    {applications && !open && <form onSubmit={event => { event.preventDefault(); run(() => submit(event)) }}>
      <label>Shop name <input name="display_name" maxLength={120} required disabled={busy} /></label>
      <label>Country <input name="country_code" maxLength={2} defaultValue="NG" pattern="[A-Za-z]{2}" required disabled={busy} /></label>
      <button disabled={busy}>Apply to sell</button>
    </form>}
    {applications?.items.length > 0 && <ul>{applications.items.map(item => <li key={item.application_id}>
      <span>{item.display_name} · {item.country_code} · {item.status}</span>
      {item.status === 'approved' && <button disabled={busy} onClick={() => run(() => reloadAccess())}>Open merchant tools</button>}
    </li>)}</ul>}
    {applications?.next_cursor && <button disabled={busy} onClick={() => run(() => load('own', applications.next_cursor))}>More applications</button>}
    {access?.reviewer && <div>
      <h3>Merchant application review</h3>
      <button disabled={busy} onClick={() => run(() => load('review'))}>Load applications for review</button>
      {queue?.items.length > 0 && <ul>{queue.items.map(item => <li key={item.application_id}>
        <span>{item.display_name} · {item.country_code}</span>
        <button disabled={busy} onClick={() => run(() => decide(item,'approved'))}>Approve merchant</button>
        <button disabled={busy} onClick={() => run(() => decide(item,'rejected'))}>Reject application</button>
      </li>)}</ul>}
      {queue && !queue.items.length && <p>No pending merchant applications.</p>}
      {queue?.next_cursor && <button disabled={busy} onClick={() => run(() => load('review', queue.next_cursor))}>More applications for review</button>}
    </div>}
  </div>
}

function MerchantManagement({ busy, run, read }) {
  const [page, setPage] = useState(null)
  const [notice, setNotice] = useState('')
  const path = '/v1/store/merchant-management'
  async function load(after = '') {
    const result = await read(path + '?' + new URLSearchParams({ after }))
    setPage(previous => after ? { ...result, items: [...previous.items, ...result.items] } : result)
  }
  async function change(item) {
    try {
      await read(path + '/' + encodeURIComponent(item.merchant_id), send('PUT', {
        active: item.active === 1 ? 0 : 1, expected_revision: item.revision,
      }))
      setNotice(item.active === 1 ? 'Merchant suspended. Sandbox listings paused.' : 'Merchant reactivated. Listings remain paused until reviewed.')
      await load()
    } catch (error) {
      if (error.status === 404) await load()
      throw error
    }
  }
  return <div>
    <h3>Merchant access management</h3>
    <button disabled={busy} onClick={() => run(() => load())}>Load approved merchants</button>
    {notice && <p role="status">{notice}</p>}
    {page?.items.length > 0 && <ul>{page.items.map(item => <li key={item.merchant_id}>
      <span>{item.display_name} · {item.country_code} · {item.active === 1 ? 'Active' : 'Suspended'}</span>
      <button disabled={busy} onClick={() => {
        if (window.confirm(item.active === 1 ? 'Suspend this merchant and pause its sandbox listings?' : 'Reactivate merchant access without republishing listings?')) run(() => change(item))
      }}>{item.active === 1 ? 'Suspend merchant' : 'Reactivate merchant'}</button>
    </li>)}</ul>}
    {page && !page.items.length && <p>No manageable merchants.</p>}
    {page?.next_cursor && <button disabled={busy} onClick={() => run(() => load(page.next_cursor))}>More merchants</button>}
  </div>
}

function AssetReviewer({busy,run,read,request}) {
  const [page,setPage]=useState(null)
  const [inspected,setInspected]=useState(null)
  const path='/v1/store/merchant-asset-reviews'
  const itemPath=item=>path+'/'+encodeURIComponent(item.merchant_id)+'/'+encodeURIComponent(item.submission_id)+'/'+item.revision
  async function load(after='') {
    const result=await read(path+'?'+new URLSearchParams({after}))
    setPage(previous=>after?{...result,items:[...previous.items,...result.items]}:result)
  }
  async function inspect(item) {
    const response=await request(itemPath(item))
    const url=URL.createObjectURL(await response.blob())
    const link=document.createElement('a')
    link.href=url
    link.download=item.filename
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
    setInspected(itemPath(item))
  }
  async function decide(item,decision) {
    await read(itemPath(item),send('PUT',{decision}))
    setInspected(null)
    await load()
  }
  return <div>
    <h3>Digital file reviews</h3>
    <p>Download and inspect the file independently before approving. Files are untrusted; do not execute unknown content.</p>
    <button disabled={busy} onClick={()=>run(()=>load())}>Load file reviews</button>
    {page && <ul>{page.items.map(item=><li key={item.merchant_id+item.submission_id}>
      <span>{item.title} · {item.filename} · Revision {item.revision} · {item.size_bytes} bytes</span>
      <button disabled={busy} onClick={()=>run(()=>inspect(item))}>Download for review</button>
      {inspected===itemPath(item) && <button disabled={busy} onClick={()=>{
        if(window.confirm('I have independently inspected this file and approve it for sandbox delivery.')) run(()=>decide(item,'approved'))
      }}>Approve digital file</button>}
      <button disabled={busy} onClick={()=>{
        if(window.confirm('Reject this file revision? Previous approved files remain available.')) run(()=>decide(item,'rejected'))
      }}>Reject revision</button>
    </li>)}</ul>}
    {page?.next_cursor && <button disabled={busy} onClick={()=>run(()=>load(page.next_cursor))}>More reviews</button>}
  </div>
}

function ServiceReviewer({busy,run,read}){
 const [page,setPage]=useState(null)
 async function load(after=''){
  setPage(await read('/v1/store/service-reviews?'+new URLSearchParams({after})))
 }
 return <section><h3>Sandbox app-service purchase review</h3><p>Verified test purchase evidence only. No application account or access is created.</p>
 <button disabled={busy} onClick={()=>run(()=>load())}>Load service purchase evidence</button>
 {page?.evidence==='sandbox_only'&&<>{page.items.length?<ul>{page.items.map(row=><li key={row.order_id}>{row.service} · {row.sku} · {row.state.replaceAll('_',' ')} · No app access granted</li>)}</ul>:<p>No verified sandbox service purchases.</p>}
 {page.next_cursor&&<button disabled={busy} onClick={()=>run(()=>load(page.next_cursor))}>Next service evidence page</button>}</>}
 </section>
}
function PublicCatalogReviewer({busy,run,read}){
 const [page,setPage]=useState(null)
 async function load(after=''){
  const next=await read('/v1/store/public-reviews?'+new URLSearchParams({after}))
  setPage(previous=>after?{...next,items:[...previous.items,...next.items]}:next)
 }
 async function change(item){
  await read('/v1/store/public-reviews/'+encodeURIComponent(item.submission_id),send('PUT',{
   merchant_id:item.merchant_id,visible:item.public_visible===1?0:1,expected_revision:item.public_revision,
  }))
  await load()
 }
 return <div><h3>Public product showcase</h3><p>Only independently approved submissions with explicit merchant consent can be published. Publication does not enable sales or payments.</p>
  <button disabled={busy} onClick={()=>run(()=>load())}>Load publication queue</button>
  {page&&<ul>{page.items.map(item=><li key={item.submission_id}>
   <span>{item.title} · {item.country_code} · {item.currency} {item.amount_minor} minor units</span>
   <span>{storeCategories[item.category]??item.category}</span>{item.description&&<p>{item.description}</p>}
   {isServiceCandidate(item.sku)&&item.public_visible!==1?<p>App-service publication blocked pending verified lifecycle contract.</p>:<button disabled={busy} onClick={()=>run(()=>change(item))}>{item.public_visible===1?'Remove from public display':'Publish reviewed product'}</button>}
  </li>)}</ul>}
  {page&&!page.items.length&&<p>No consented, approved products.</p>}
  {page?.next_cursor&&<button disabled={busy} onClick={()=>run(()=>load(page.next_cursor))}>More publications</button>}
 </div>
}

export default function StoreMerchant({ busy, run, read, request, sandboxCheckout, merchantAssets, publicCatalog, resellers }) {
  const [access, setAccess] = useState(null)
  const [merchant, setMerchant] = useState('')
  const [ecosystem,setEcosystem]=useState(null)
  const [communications,setCommunications]=useState(null)
  async function load(after = '') {
    const page = await read('/v1/store/merchant-access?' + new URLSearchParams({ after }))
    setAccess(previous => after ? { ...page, merchants: [...previous.merchants, ...page.merchants] } : page)
    if (!after) setMerchant(page.merchants[0] ?? '')
  }

  return (
    <section>
      <h2>Merchant tools</h2>
      <MerchantOnboarding busy={busy} run={run} read={read} access={access} reloadAccess={load} />
      <button disabled={busy} onClick={() => run(() => load())}>Check merchant access</button>
      {access && !access.merchants.length && !access.reviewer && <p>No merchant or reviewer access.</p>}
      {!!access?.merchants.length && (
        <label>Merchant <select value={merchant} disabled={busy} onChange={event => setMerchant(event.target.value)}>
          {access.merchants.map(id => <option key={id}>{id}</option>)}
        </select></label>
      )}
      {access?.next_cursor && <button disabled={busy} onClick={() => run(() => load(access.next_cursor))}>More merchants</button>}
      {merchant && <CatalogMerchant key={merchant} merchant={merchant} busy={busy} run={run} read={read} request={request} merchantAssets={merchantAssets} publicCatalog={publicCatalog} />}
      {access?.reviewer && <div>
        <h3>Central ecosystem registration</h3>
        <button disabled={busy} onClick={()=>run(async()=>setEcosystem(await read('/v1/store/ecosystem')))}>Check Central Registry</button>
        {ecosystem && <p role="status">{{
          record_matched:'Central Registry record matches this Webstore repository and canonical domain.',
          not_configured:'Central Registry binding or credentials are not configured.',
          not_registered:'Webstore record not found.',
          registration_mismatch:'Registry record does not match Webstore.',
          unavailable:'Central Registry cannot be verified now.',
        }[ecosystem.registry]??'Registration unverified.'}</p>}
      </div>}
      {access?.reviewer && <div>
        <h3>Central Communications</h3>
        <button disabled={busy} onClick={()=>run(async()=>setCommunications(await read('/v1/store/communications-preflight')))}>Check email consent</button>
        {communications && <p role="status">{communications.communications==='preflight_verified'
          ? `Audience: ${communications.total} · Eligible: ${communications.eligible} · Unsubscribed: ${communications.unsubscribed}`
          : ({not_configured:'Shared Communications binding is not configured.',audience_not_found:'Store audience has not been registered.',
            unavailable:'Communications consent could not be verified.'}[communications.communications]??'Consent unverified.')}</p>}
        <p>Consent preflight only. No emails are sent.</p>
      </div>}
      {access?.reviewer && resellers && <StoreResellerReview busy={busy} run={run} read={read}/>}
      {access?.reviewer && sandboxCheckout && <ServiceReviewer busy={busy} run={run} read={read}/>}
      {access?.reviewer && <MerchantManagement busy={busy} run={run} read={read} />}
      {access?.reviewer && merchantAssets && <AssetReviewer busy={busy} run={run} read={read} request={request} />}
      {access?.reviewer && <CatalogReviewer busy={busy} run={run} read={read} />}
      {access?.reviewer && publicCatalog && <PublicCatalogReviewer busy={busy} run={run} read={read} />}
      {access?.reviewer && sandboxCheckout && import.meta.env.VITE_STORE_SANDBOX_CHECKOUT === 'true' &&
        <SandboxCatalogReview busy={busy} run={run} read={read} />}
    </section>
  )
}

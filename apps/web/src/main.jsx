import StoreBrand from './StoreBrand.jsx'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import StoreAccount from './StoreAccount.jsx'

const storeClientId = import.meta.env.VITE_STORE_OIDC_CLIENT_ID
const isAccount = window.location.pathname === '/account'

function UnconfiguredAccount() {
  return <main className="store-account">
    <header><StoreBrand/></header>
    <h1>Buyer and merchant accounts</h1>
    <p>Central DomisLink sign-in is not configured for this preview. No account, payment or merchant information can be submitted here.</p>
    <p><a href="/">Browse the preview catalog</a> · <a href="https://domislink.com/">DomisLink ecosystem</a></p>
  </main>
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isAccount ? (storeClientId ? <StoreAccount clientId={storeClientId} /> : <UnconfiguredAccount />) : <App />}
  </StrictMode>,
)

// Register only the production build and leave all account/API traffic online-only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {})
  }, { once: true })
}

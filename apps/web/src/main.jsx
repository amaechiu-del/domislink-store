import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import StoreAccount from './StoreAccount.jsx'

const storeClientId = import.meta.env.VITE_STORE_OIDC_CLIENT_ID

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {storeClientId && window.location.pathname === '/account' ? <StoreAccount clientId={storeClientId} /> : <App />}
  </StrictMode>,
)

// Register only the production build and leave all account/API traffic online-only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {})
  }, { once: true })
}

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

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ReturnSystemApp from './components/returns/ReturnSystemApp.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { LoadingProvider } from './context/LoadingContext.jsx'
import { SaveStatusProvider } from './context/SaveStatusContext.jsx'

const isReturnSystemRoute =
  typeof window !== "undefined" &&
  (window.location.pathname === "/returns" || window.location.pathname.startsWith("/returns/"));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      {isReturnSystemRoute ? (
        <ReturnSystemApp />
      ) : (
        <LoadingProvider>
          <SaveStatusProvider>
            <App />
          </SaveStatusProvider>
        </LoadingProvider>
      )}
    </ErrorBoundary>
  </StrictMode>,
)

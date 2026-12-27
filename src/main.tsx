import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppRoutes } from './app/routes'
import { ErrorBoundary } from './app/ErrorBoundary'
import { watchInstall } from './pwa/install'
import { registerServiceWorker } from './pwa/register'
import './styles/tokens.css'
import './styles/base.css'

watchInstall()
registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)

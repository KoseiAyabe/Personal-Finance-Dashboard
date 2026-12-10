import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { FeedbackProvider } from './components/ui/feedback'
import { FinanceProvider } from './state/FinanceProvider'
import './styles/global.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')

createRoot(root).render(
  <StrictMode>
    <FeedbackProvider>
      <FinanceProvider>
        <App />
      </FinanceProvider>
    </FeedbackProvider>
  </StrictMode>,
)

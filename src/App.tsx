import { AppShell } from './components/AppShell'
import { useHashRoute } from './hooks/useHashRoute'
import { AccountsPage } from './pages/AccountsPage'
import { DashboardPage } from './pages/DashboardPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { PlanningPage } from './pages/PlanningPage'
import { SettingsPage } from './pages/SettingsPage'
import { WelcomePage } from './pages/WelcomePage'
import { useFinance } from './state/financeContext'

export function App() {
  const { data } = useFinance()
  const [route, navigate] = useHashRoute()

  if (!data) return <WelcomePage />

  return (
    <AppShell route={route} navigate={navigate}>
      {route === 'dashboard' ? <DashboardPage navigate={navigate} /> : null}
      {route === 'accounts' ? <AccountsPage /> : null}
      {route === 'payments' ? <PaymentsPage /> : null}
      {route === 'planning' ? <PlanningPage navigate={navigate} /> : null}
      {route === 'settings' ? <SettingsPage /> : null}
    </AppShell>
  )
}

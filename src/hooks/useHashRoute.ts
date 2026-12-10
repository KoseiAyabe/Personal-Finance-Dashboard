import { useCallback, useEffect, useState } from 'react'

export const ROUTES = ['dashboard', 'accounts', 'payments', 'planning', 'settings'] as const
export type Route = (typeof ROUTES)[number]

function readRoute(): Route {
  const value = window.location.hash.replace(/^#\/?/, '').split('?')[0] ?? ''
  return (ROUTES as readonly string[]).includes(value) ? (value as Route) : 'dashboard'
}

/** Minimal hash router: #/dashboard, #/accounts, ... (no server routes needed). */
export function useHashRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(readRoute)
  useEffect(() => {
    const onChange = () => setRoute(readRoute())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const navigate = useCallback((next: Route) => {
    window.location.hash = `#/${next}`
    window.scrollTo({ top: 0 })
  }, [])
  return [route, navigate]
}

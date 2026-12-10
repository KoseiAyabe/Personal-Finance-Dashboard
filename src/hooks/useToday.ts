import { useEffect, useState } from 'react'
import { localISODate, type ISODate } from '../domain/dates'

/**
 * The user's local calendar date. Re-evaluated every minute and when the tab regains focus,
 * so alerts are recalculated when the date changes while the app stays open.
 */
export function useToday(): ISODate {
  const [today, setToday] = useState(() => localISODate(new Date()))
  useEffect(() => {
    const refresh = () => setToday(localISODate(new Date()))
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}

import { Navigate, Outlet } from 'react-router'
import { AuthSheetProvider } from '@/modules/auth/auth-sheet'
import { useAuth } from '@/modules/auth/auth-store'
import { DEFAULT_NEXT, homeFor } from '@/modules/auth/safe-next'

/** Wraps every route: the sign-in sheet can open from any page. */
export function AppShell() {
  return (
    <AuthSheetProvider>
      <Outlet />
    </AuthSheetProvider>
  )
}

/** `/`: admins start on the simulator, everyone else on the live match. */
export function Home() {
  const auth = useAuth()
  if (auth.status === 'loading') return null
  return <Navigate to={auth.status === 'signed-in' ? homeFor(auth.user.role) : DEFAULT_NEXT} replace />
}

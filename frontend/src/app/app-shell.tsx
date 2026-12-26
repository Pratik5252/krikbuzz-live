import { Outlet } from 'react-router'
import { AuthSheetProvider } from '@/modules/auth/auth-sheet'

/** Wraps every route: the sign-in sheet can open from any page (D34). */
export function AppShell() {
  return (
    <AuthSheetProvider>
      <Outlet />
    </AuthSheetProvider>
  )
}

import { createBrowserRouter } from 'react-router'
import { AdminRoute } from '@/modules/admin/admin-page'
import { AuthPage } from '@/modules/auth/auth-page'
import { HomePage } from '@/modules/home/home-page'
import { MatchRoute } from '@/modules/match/match-page'
import { AppShell } from './app-shell'
import { NotFoundPage } from './not-found-page'

/** Routes. The home page's match cards are open to everyone; a match page needs an account. */
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/admin', element: <AdminRoute /> },
      { path: '/matches/:matchId', element: <MatchRoute /> },
      { path: '/login', element: <AuthPage mode="login" /> },
      { path: '/signup', element: <AuthPage mode="signup" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

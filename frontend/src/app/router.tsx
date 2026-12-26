import { createBrowserRouter } from 'react-router'
import { AdminRoute } from '@/modules/admin/admin-page'
import { AuthPage } from '@/modules/auth/auth-page'
import { MatchPage } from '@/modules/match/match-page'
import { AppShell, Home } from './app-shell'
import { NotFoundPage } from './not-found-page'

/** Routes. Watching needs no account; only actions do. */
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/admin', element: <AdminRoute /> },
      { path: '/matches/:matchId', element: <MatchPage /> },
      { path: '/login', element: <AuthPage mode="login" /> },
      { path: '/signup', element: <AuthPage mode="signup" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

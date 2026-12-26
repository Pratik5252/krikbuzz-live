import { Navigate, createBrowserRouter } from 'react-router'
import { AuthPage } from '@/modules/auth/auth-page'
import { MatchPage } from '@/modules/match/match-page'
import { AppShell } from './app-shell'
import { NotFoundPage } from './not-found-page'

/** Routes. Watching needs no account; only actions do (D34). */
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Navigate to="/matches/demo" replace /> },
      { path: '/matches/:matchId', element: <MatchPage /> },
      { path: '/login', element: <AuthPage mode="login" /> },
      { path: '/signup', element: <AuthPage mode="signup" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

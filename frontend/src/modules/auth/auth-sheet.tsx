import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { AuthForm, type AuthMode } from './auth-form'
import { AuthSheetContext, type AuthIntent, type RequireAuth } from './auth-sheet-context'
import { getAuthState } from './auth-store'

/**
 * Hosts the sign-in sheet for the whole app. The match stays visible behind it,
 * so the fan never loses the game while signing in.
 */
export function AuthSheetProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<AuthMode>('login')
  const [intent, setIntent] = useState<AuthIntent>({ action: 'play along' })
  const pendingAction = useRef<(() => void) | null>(null)
  /** The control the fan tapped: focus goes back to it when the sheet closes (keyboard and screen readers). */
  const returnFocusTo = useRef<HTMLElement | null>(null)

  const requireAuth = useCallback<RequireAuth>((nextIntent, action) => {
    if (getAuthState().status === 'signed-in') return action()
    pendingAction.current = action
    returnFocusTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setIntent(nextIntent)
    setMode('login')
    setOpen(true)
  }, [])

  function handleOpenChange(next: boolean): void {
    setOpen(next)
    if (!next) pendingAction.current = null // dismissed: drop the action
  }

  function handleSuccess(): void {
    const action = pendingAction.current
    pendingAction.current = null
    setOpen(false)
    action?.()
  }

  return (
    <AuthSheetContext.Provider value={requireAuth}>
      {children}
      <Drawer open={open} onOpenChange={handleOpenChange}>
        {/* Inset shadow draws the straw crease line along the rounded top edge. */}
        <DrawerContent
          className="theme-sheet mx-auto max-w-md shadow-[inset_0_2px_0_var(--pitch)]"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnFocusTo.current?.focus()
            returnFocusTo.current = null
          }}
        >
          <DrawerHeader className="px-6 pt-4 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
            <DrawerTitle className="font-heading text-4xl leading-[0.9] font-extrabold tracking-tight">
              {mode === 'login' ? `Sign in to ${intent.action}` : `Join to ${intent.action}`}
            </DrawerTitle>
            <DrawerDescription className="text-muted-foreground">
              {intent.detail ?? 'Watching is free. You only need an account to play along.'}
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <AuthForm mode={mode} onModeChange={setMode} onSuccess={handleSuccess} />
          </div>
        </DrawerContent>
      </Drawer>
    </AuthSheetContext.Provider>
  )
}

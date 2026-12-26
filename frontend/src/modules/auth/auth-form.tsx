import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { logIn, signUp, type User } from './auth-store'

export type AuthMode = 'login' | 'signup'

type Field = 'name' | 'email' | 'password'
type FieldErrors = Partial<Record<Field, string>>

const MIN_PASSWORD = 8 // matches SignupDto

const FIELD_MESSAGES: Record<Field, string> = {
  name: 'Enter your name.',
  email: 'Enter an email address like name@example.com.',
  password: `Use at least ${MIN_PASSWORD} characters.`,
}

/** Checks the form before it is sent, with the same rules as the backend DTOs. */
function validate(mode: AuthMode, values: Record<Field, string>): FieldErrors {
  const errors: FieldErrors = {}
  if (mode === 'signup' && !values.name.trim()) errors.name = FIELD_MESSAGES.name
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = FIELD_MESSAGES.email
  if (mode === 'signup' ? values.password.length < MIN_PASSWORD : !values.password) {
    errors.password = mode === 'signup' ? FIELD_MESSAGES.password : 'Enter your password.'
  }
  return errors
}

/** Turns the backend's 400 messages ("email must be an email") into per-field copy. */
function fieldErrorsFrom(error: ApiError): FieldErrors {
  const errors: FieldErrors = {}
  for (const detail of error.details) {
    const field = detail.split(' ')[0] as Field
    if (field in FIELD_MESSAGES) errors[field] = FIELD_MESSAGES[field]
  }
  return errors
}

interface AuthFormProps {
  mode: AuthMode
  /** Switches between sign-in and sign-up; the caller decides how (state or route). Gets the typed email so it survives the switch. */
  onModeChange: (mode: AuthMode, email: string) => void
  onSuccess: (user: User) => void
  /** Prefills the email, e.g. after switching from sign-up to sign-in. */
  defaultEmail?: string
}

/**
 * Sign-in and sign-up form for the sheet and the pages. It renders no heading:
 * the caller owns it (the sheet needs it as the dialog title).
 */
export function AuthForm({ mode, onModeChange, onSuccess, defaultEmail }: AuthFormProps) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<ReactNode>(null)
  const [showPassword, setShowPassword] = useState(false)

  const mutation = useMutation({
    mutationFn: (values: Record<Field, string>) =>
      mode === 'signup'
        ? signUp(values.name.trim(), values.email.trim(), values.password)
        : logIn(values.email.trim(), values.password),
    onSuccess,
    onError: (error) => {
      if (!(error instanceof ApiError)) return setFormError('Something went wrong. Try again.')
      switch (error.status) {
        case 0:
          return setFormError('Can’t reach Krikbuzz. Check your connection and try again.')
        case 400:
          return showFieldErrors(fieldErrorsFrom(error))
        case 401:
          return setFormError('Email or password is wrong.')
        case 409:
          return setFormError(
            <>
              That email already has an account.{' '}
              <button type="button" className="font-medium underline underline-offset-4" onClick={() => switchMode('login')}>
                Sign in instead
              </button>
            </>,
          )
        case 429:
          return setFormError('Too many tries. Wait a minute and try again.')
        default:
          return setFormError('Something went wrong on our side. Try again.')
      }
    },
  })

  function showFieldErrors(errors: FieldErrors): void {
    setFieldErrors(errors)
    const first = (['name', 'email', 'password'] as const).find((f) => errors[f])
    if (first) formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
  }

  function switchMode(next: AuthMode): void {
    setFieldErrors({})
    setFormError(null)
    const email = formRef.current?.querySelector<HTMLInputElement>('[name="email"]')?.value ?? ''
    onModeChange(next, email.trim())
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const values = {
      name: String(data.get('name') ?? ''),
      email: String(data.get('email') ?? ''),
      password: String(data.get('password') ?? ''),
    }
    setFormError(null)
    const errors = validate(mode, values)
    showFieldErrors(errors)
    if (Object.keys(errors).length === 0) mutation.mutate(values)
  }

  const describedBy = (field: Field) => (fieldErrors[field] ? `${id}-${field}-error` : undefined)
  const pending = mutation.isPending

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
      {mode === 'signup' && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-name`}>Name</Label>
          <Input
            id={`${id}-name`}
            name="name"
            autoComplete="name"
            className="h-11"
            aria-invalid={fieldErrors.name ? true : undefined}
            aria-describedby={describedBy('name')}
          />
          {fieldErrors.name && <FieldError id={`${id}-name-error`}>{fieldErrors.name}</FieldError>}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-email`}>Email</Label>
        <Input
          id={`${id}-email`}
          name="email"
          defaultValue={defaultEmail}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          className="h-11"
          aria-invalid={fieldErrors.email ? true : undefined}
          aria-describedby={describedBy('email')}
        />
        {fieldErrors.email && <FieldError id={`${id}-email-error`}>{fieldErrors.email}</FieldError>}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-password`}>Password</Label>
        <div className="relative">
          <Input
            id={`${id}-password`}
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            className="h-11 pr-11"
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={describedBy('password') ?? (mode === 'signup' ? `${id}-password-hint` : undefined)}
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {fieldErrors.password ? (
          <FieldError id={`${id}-password-error`}>{fieldErrors.password}</FieldError>
        ) : (
          mode === 'signup' && (
            <p id={`${id}-password-hint`} className="text-sm text-muted-foreground">
              At least {MIN_PASSWORD} characters.
            </p>
          )
        )}
      </div>

      {formError && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          {formError}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="h-12 text-base">
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {mode === 'signup'
          ? pending ? 'Creating account…' : 'Create account'
          : pending ? 'Signing in…' : 'Sign in'}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {mode === 'signup' ? 'Already have an account? ' : 'New here? '}
        <button
          type="button"
          onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
          className="inline-flex min-h-10 items-center rounded-sm px-1 font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </form>
  )
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-sm text-destructive">
      {children}
    </p>
  )
}

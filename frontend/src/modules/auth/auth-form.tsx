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
/** Longest value the backend accepts for each field (SignupDto, LoginDto). */
const MAX_LENGTH: Record<Field, number> = { name: 100, email: 254, password: 128 }
/** An address with a dot in the domain and at least two letters after it, as the backend's email check needs. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** What to fix when a field is empty or malformed; the password rule differs by mode. */
function invalidMessage(mode: AuthMode, field: Field): string {
  switch (field) {
    case 'name':
      return 'Enter your name.'
    case 'email':
      return 'Enter an email address like name@example.com.'
    case 'password':
      return mode === 'signup' ? `Use at least ${MIN_PASSWORD} characters.` : 'Enter your password.'
  }
}

function tooLongMessage(field: Field): string {
  return field === 'email'
    ? `Use an email address of at most ${MAX_LENGTH.email} characters.`
    : `Use at most ${MAX_LENGTH[field]} characters.`
}

/** Checks the form before it is sent, with the same rules as the backend DTOs. */
function validate(mode: AuthMode, values: Record<Field, string>): FieldErrors {
  const errors: FieldErrors = {}
  const name = values.name.trim()
  const email = values.email.trim()
  if (mode === 'signup') {
    if (!name) errors.name = invalidMessage(mode, 'name')
    else if (name.length > MAX_LENGTH.name) errors.name = tooLongMessage('name')
  }
  if (email.length > MAX_LENGTH.email) errors.email = tooLongMessage('email')
  else if (!EMAIL.test(email)) errors.email = invalidMessage(mode, 'email')
  if (values.password.length > MAX_LENGTH.password) errors.password = tooLongMessage('password')
  else if (mode === 'signup' ? values.password.length < MIN_PASSWORD : !values.password) {
    errors.password = invalidMessage(mode, 'password')
  }
  return errors
}

/**
 * Turns the backend's 400 details ("email must be an email", "password must be
 * shorter than or equal to 128 characters") into per-field copy. Details that
 * name no field of this form are left out; the caller then shows a form error.
 */
function fieldErrorsFrom(mode: AuthMode, error: ApiError): FieldErrors {
  const errors: FieldErrors = {}
  for (const detail of error.details) {
    const field = detail.split(' ')[0]
    if (field !== 'name' && field !== 'email' && field !== 'password') continue
    errors[field] = detail.includes('shorter than') ? tooLongMessage(field) : invalidMessage(mode, field)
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
        case 400: {
          const errors = fieldErrorsFrom(mode, error)
          if (Object.keys(errors).length > 0) return showFieldErrors(errors)
          // Rejected for something the fields can't show, so say it rather than nothing.
          return setFormError('Something in the form wasn’t accepted. Check it and try again.')
        }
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

  /** Clears a field's error, and a sign-in failure, as soon as the fan edits the field. */
  function clearError(field: Field): void {
    if (fieldErrors[field]) setFieldErrors(({ [field]: _gone, ...rest }) => rest)
    if (formError) setFormError(null)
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
    <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      {mode === 'signup' && (
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs text-ink-2" htmlFor={`${id}-name`}>Name</Label>
          <Input
            id={`${id}-name`}
            name="name"
            autoComplete="name"
            onChange={() => clearError('name')}
            aria-invalid={fieldErrors.name ? true : undefined}
            aria-describedby={describedBy('name')}
          />
          {fieldErrors.name && <FieldError id={`${id}-name-error`}>{fieldErrors.name}</FieldError>}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label className="text-xs text-ink-2" htmlFor={`${id}-email`}>Email</Label>
        <Input
          id={`${id}-email`}
          name="email"
          defaultValue={defaultEmail}
          onChange={() => clearError('email')}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={fieldErrors.email ? true : undefined}
          aria-describedby={describedBy('email')}
        />
        {fieldErrors.email && <FieldError id={`${id}-email-error`}>{fieldErrors.email}</FieldError>}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label className="text-xs text-ink-2" htmlFor={`${id}-password`}>Password</Label>
        <div className="relative">
          <Input
            id={`${id}-password`}
            name="password"
            type={showPassword ? 'text' : 'password'}
            onChange={() => clearError('password')}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            className="pr-11"
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={describedBy('password') ?? (mode === 'signup' ? `${id}-password-hint` : undefined)}
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-sm text-ink-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {fieldErrors.password ? (
          <FieldError id={`${id}-password-error`}>{fieldErrors.password}</FieldError>
        ) : (
          mode === 'signup' && (
            <p id={`${id}-password-hint`} className="text-xs text-ink-3">
              At least {MIN_PASSWORD} characters.
            </p>
          )
        )}
      </div>

      {formError && (
        <p role="alert" className="rounded-md border border-destructive px-3 py-2.5 text-sm text-destructive">
          {formError}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="mt-1">
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {mode === 'signup'
          ? pending ? 'Creating account…' : 'Create account'
          : pending ? 'Signing in…' : 'Sign in'}
      </Button>

      <p className="text-center text-sm text-ink-2">
        {mode === 'signup' ? 'Already have an account? ' : 'New here? '}
        <button
          type="button"
          onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
          className="inline-flex min-h-11 items-center rounded-sm px-1 font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </form>
  )
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-xs text-destructive">
      {children}
    </p>
  )
}

import { useEffect, useRef, useState } from 'react'
import { request } from './api'
import type { Session, User } from './api'
import { Field, Notice, fieldText, submitForm, useTask } from './ui'

export function SignIn({ onSignIn, notice }: { onSignIn: (session: Session) => void; notice: string }) {
  const task = useTask()
  return <>
    <h1>Sign in</h1>
    <p className="intro">Enter your credentials to access your HMS account.</p>
    <Notice message={notice} />
    <Notice message={task.error} />
    <form method="post" onSubmit={event => {
      const data = submitForm(event)
      void task.run(async () => {
        const session = await request<Session>('/auth/login', 'POST', {
          email: fieldText(data, 'email').trim(),
          password: fieldText(data, 'password'),
        })
        onSignIn(session)
      })
    }}>
      <fieldset disabled={task.busy}>
        <Field name="email" label="Email address" type="email" autoComplete="username" required maxLength={254} placeholder="you@example.com" />
        <Field name="password" label="Password" type="password" autoComplete="current-password" maxLength={256} required />
        <button className="primary full">{task.busy ? 'Signing in…' : 'Sign in'}</button>
      </fieldset>
    </form>
    <p className="switch">New patient? <a href="#register">Register as a patient</a></p>
  </>
}

export function Register() {
  const task = useTask()
  const [registered, setRegistered] = useState<{ credentials: boolean } | null>(null)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const clearRegistration = () => form.current?.reset()
    window.addEventListener('pagehide', clearRegistration)
    return () => window.removeEventListener('pagehide', clearRegistration)
  }, [])

  if (registered) return <>
    <h1>Registration complete</h1>
    <Notice kind="success" message={registered.credentials
      ? 'Your patient account is ready. You can now sign in.'
      : 'Your patient account was created without sign-in credentials.'} />
    {registered.credentials && <a className="button primary" href="#signin">Go to sign in</a>}
  </>

  return <>
    <h1>Patient registration</h1>
    <p className="intro">Create an account with the Patient role.</p>
    <Notice message={task.error} />
    <form ref={form} method="post" autoComplete="off" onSubmit={event => {
      const data = submitForm(event)
      void task.run(async () => {
        const password = fieldText(data, 'password')
        await request<User>('/auth/register', 'POST', {
          name: fieldText(data, 'name').trim(),
          surname: fieldText(data, 'surname').trim(),
          email: fieldText(data, 'email').trim(),
          governmentIdNumber: fieldText(data, 'governmentIdNumber').trim(),
          ...(password ? { password } : {}),
        })
        setRegistered({ credentials: Boolean(password) })
      })
    }}>
      <fieldset disabled={task.busy}>
        <div className="pair">
          <Field name="name" label="Name" autoComplete="given-name" required maxLength={120} />
          <Field name="surname" label="Surname" autoComplete="family-name" required maxLength={120} />
        </div>
        <Field name="email" label="Email address" type="email" autoComplete="email" required maxLength={254} />
        <Field name="governmentIdNumber" label="Government ID number" type="text" autoComplete="off" spellCheck={false} required maxLength={128} />
        <Field name="password" label="Password (optional)" type="password" autoComplete="new-password" minLength={15} maxLength={256}
          hint="Use 15 to 256 characters to enable sign-in. Leave blank to create an account without sign-in credentials." />
        <button className="primary full">{task.busy ? 'Registering…' : 'Register'}</button>
      </fieldset>
    </form>
    <p className="switch">Already registered? <a href="#signin">Sign in</a></p>
  </>
}

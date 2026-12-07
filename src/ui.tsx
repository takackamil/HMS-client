import { useCallback, useRef, useState } from 'react'
import type { FormEvent, InputHTMLAttributes } from 'react'
import { errorMessage, roleLabels } from './api'
import type { Role } from './api'

export function useTask() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = useCallback(async (work: () => Promise<void>) => {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }, [])

  return { busy, error, run }
}

export function submitForm(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return new FormData(event.currentTarget)
}

export function fieldText(data: FormData, key: string) {
  return String(data.get(key) ?? '')
}

export function Field({ label, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const { name } = input
  return <div className="field">
    <label htmlFor={name}>{label}</label>
    <input id={name} {...input} aria-describedby={hint ? name + '-hint' : undefined} />
    {hint && <p className="hint" id={name + '-hint'}>{hint}</p>}
  </div>
}

export function Notice({ message, kind = 'error' }: { message: string; kind?: 'error' | 'success' }) {
  return message ? <p className={'notice ' + kind} role={kind === 'error' ? 'alert' : 'status'}>{message}</p> : null
}

export function Roles({ roles }: { roles: Role[] }) {
  return <ul className="roles" aria-label="Assigned roles">
    {roles.map(role => <li key={role}>{roleLabels[role]}</li>)}
  </ul>
}

export function RolePicker({ initial = [] }: { initial?: Role[] }) {
  return <fieldset className="role-picker">
    <legend>Roles</legend>
    <p className="hint">Select at least one role.</p>
    <div className="role-options">
      {(Object.keys(roleLabels) as Role[]).map(role => <label key={role}>
        <input type="checkbox" name="roles" value={role} defaultChecked={initial.includes(role)} />
        {roleLabels[role]}
      </label>)}
    </div>
  </fieldset>
}

export function selectedRoles(data: FormData) {
  const roles = data.getAll('roles') as Role[]
  if (!roles.length) throw new Error('Select at least one role.')
  return roles
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage, request } from './api'
import type { ApiRequest, Session, User } from './api'
import { Register, SignIn } from './Auth'
import Admin from './Admin'
import DoctorVisits from './DoctorVisits'
import AppointmentCalendar from './AppointmentCalendar'
import Reception from './Reception'
import { Notice, Roles, useTask } from './ui'

const readRoute = () => window.location.hash.slice(1)

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [route, setRoute] = useState(readRoute)
  const [notice, setNotice] = useState('')
  const [accessError, setAccessError] = useState('')
  const [signedOut, setSignedOut] = useState(false)
  const profile = useTask()
  const main = useRef<HTMLElement>(null)
  const activeToken = useRef<string | null>(null)
  const profileVersion = useRef(0)

  useEffect(() => {
    const navigate = () => {
      setRoute(readRoute())
      setAccessError('')
      main.current?.focus()
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  const endSession = useCallback((token: string, message: string) => {
    // An older request may fail after a new session has already started.
    if (activeToken.current !== token) return
    activeToken.current = null
    setSession(null)
    setNotice(message)
    setAccessError('')
  }, [])

  const token = session?.token
  const expiresAt = session?.expiresAt
  useEffect(() => {
    if (!token || !expiresAt) return
    const delay = Math.max(0, Date.parse(expiresAt) - Date.now())
    const timer = window.setTimeout(() => endSession(token, 'Your session expired. Please sign in again.'), delay)
    return () => window.clearTimeout(timer)
  }, [token, expiresAt, endSession])

  const updateUser = useCallback((user: User) => {
    setSession(current => current && current.token === token && current.user.id === user.id ? { ...current, user } : current)
  }, [token])

  const authenticated: ApiRequest = useCallback(async <T,>(path: string, method?: string, body?: object) => {
    if (!token || activeToken.current !== token || Date.now() >= Date.parse(expiresAt ?? '')) {
      if (token) endSession(token, 'Your session expired. Please sign in again.')
      throw new Error('Please sign in again.')
    }
    try {
      return await request<T>(path, method, body, token)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        endSession(token, 'Your session ended. Please sign in again.')
      }
      if (failure instanceof ApiError && failure.status === 403 &&
          (path.startsWith('/admin/') || path.startsWith('/doctor/') || path.startsWith('/reception/'))) {
        try {
          const user = await request<User>('/auth/me', 'GET', undefined, token)
          updateUser(user)
          if (activeToken.current === token && path.startsWith('/reception/') && !user.roles.includes('RECEPTION')) {
            setAccessError(failure.message)
          }
        } catch (profileFailure) {
          if (profileFailure instanceof ApiError && profileFailure.status === 401) {
            endSession(token, 'Your session ended. Please sign in again.')
          }
        }
      }
      throw failure
    }
  }, [token, expiresAt, endSession, updateUser])

  const loadProfile = useCallback(async () => {
    const version = ++profileVersion.current
    const user = await authenticated<User>('/auth/me')
    if (version === profileVersion.current) updateUser(user)
  }, [authenticated, updateUser])
  const runProfile = profile.run
  useEffect(() => {
    if (token) void runProfile(loadProfile)
  }, [token, route, loadProfile, runProfile])

  function signIn(next: Session) {
    activeToken.current = next.token
    setNotice('')
    setSignedOut(false)
    setSession(next)
    window.location.hash = 'dashboard'
  }

  async function logout() {
    if (!token || activeToken.current !== token) return
    endSession(token, '')
    setSignedOut(false)
    window.location.hash = 'signin'
    try {
      await request<void>('/auth/logout', 'POST', undefined, token)
      if (!activeToken.current) setSignedOut(true)
    } catch (failure) {
      if (activeToken.current) return
      if (failure instanceof ApiError && failure.status === 401) setSignedOut(true)
      else setNotice('Signed out here. Server session revocation could not be confirmed. ' + errorMessage(failure))
    }
  }

  const isAdmin = session?.user.roles.includes('ADMIN')
  const showAdmin = isAdmin && route === 'users'
  const isDoctor = session?.user.roles.includes('DOCTOR')
  const showDoctor = isDoctor && route === 'doctor-visits'
  const isReception = session?.user.roles.includes('RECEPTION')
  const showReception = isReception && route === 'reception'
  const showRegister = !session && route === 'register'

  return <div className="site">
    <a className="skip" href="#main-content" onClick={event => { event.preventDefault(); main.current?.focus() }}>Skip to content</a>
    <header className="top">
      <div className="top-inner">
        <a className="brand" href={session ? '#dashboard' : '#signin'}>
          <span className="mark" aria-hidden="true">+</span>
          <span>HMS <small>Hospital Management System</small></span>
        </a>
        <nav aria-label="Main navigation">
          {session ? <>
            <a href="#dashboard" aria-current={!showAdmin && !showDoctor && !showReception ? 'page' : undefined}>Dashboard</a>
            {isDoctor && <a href="#doctor-visits" aria-current={showDoctor ? 'page' : undefined}>Record visit</a>}
            {isReception && <a href="#reception" aria-current={showReception ? 'page' : undefined}>Reception</a>}
            {isAdmin && <a href="#users" aria-current={showAdmin ? 'page' : undefined}>Users</a>}
            <button type="button" className="outline" onClick={() => void logout()}>Sign out</button>
          </> : <>
            <a href="#signin" aria-current={!showRegister ? 'page' : undefined}>Sign in</a>
            <a href="#register" aria-current={showRegister ? 'page' : undefined}>Register</a>
          </>}
        </nav>
      </div>
    </header>
    <main id="main-content" tabIndex={-1} ref={main} className={session ? 'workspace' : 'public-main'}>
      {session ? <>
        <Notice message={accessError} />
        <Notice message={profile.error} />
        {showAdmin ? <Admin api={authenticated} onUserChange={user => {
          if (user.id === session.user.id) profileVersion.current++
          updateUser(user)
          if (user.id === session.user.id && !user.roles.includes('ADMIN')) {
            setNotice('Your roles were updated.')
            window.location.hash = 'dashboard'
          }
        }} /> : showDoctor ? <DoctorVisits api={authenticated} /> : showReception ? <Reception api={authenticated} /> : <section aria-labelledby="dashboard-title">
          <h1 id="dashboard-title">Dashboard</h1>
          <div className="panel profile">
            <h2>{session.user.displayName}</h2>
            <p>{session.user.email}</p>
            <Roles roles={session.user.roles} />
            {profile.busy && <p role="status">Refreshing your profile…</p>}
            {profile.error && <button className="outline" onClick={() => void profile.run(loadProfile)}>Retry profile</button>}
          </div>
          {session.user.roles.includes('PATIENT') && <AppointmentCalendar api={authenticated} role="patient" />}
          {isDoctor && <AppointmentCalendar api={authenticated} role="doctor" />}
          <Notice message={notice} kind="success" />
        </section>}
      </> : <div className="auth-shell">
        <div className="auth-art" aria-hidden="true">
          <div className="art-graphic"><div className="art-cross"></div></div>
        </div>
        <section className="auth-panel" aria-label={showRegister ? 'Patient registration' : 'Sign in'}>
          {showRegister ? <Register /> : <>
            <Notice message={signedOut ? 'You have signed out.' : ''} kind="success" />
            <SignIn onSignIn={signIn} notice={notice} />
          </>}
        </section>
      </div>}
    </main>
  </div>
}

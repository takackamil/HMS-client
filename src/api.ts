export const roleLabels = {
  ADMIN: 'Administrator',
  PATIENT: 'Patient',
  DOCTOR: 'Doctor',
  NME: 'Non-medical employee',
  RECEPTION: 'Reception',
}

export type Role = keyof typeof roleLabels

export interface User {
  id: number
  displayName: string
  email: string
  roles: Role[]
}

export interface Session {
  token: string
  expiresAt: string
  user: User
}

export interface UsersPage {
  users: User[]
  nextAfter: number | null
}

const base = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export type ApiRequest = <T>(path: string, method?: string, body?: object) => Promise<T>

export async function request<T>(path: string, method = 'GET', body?: object, token?: string): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', 'Bearer ' + token)

  let response: Response
  try {
    response = await fetch(base + '/api' + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Error('Could not reach the HMS server. Check your connection and try again.')
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null)
    const message = (typeof data?.error === 'string' && data.error) || 'The server rejected the request.'
    throw new ApiError(response.status, message + (data?.error ? '' : ' (' + response.status + ')'))
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

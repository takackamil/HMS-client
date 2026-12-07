import { useEffect, useRef, useState } from 'react'
import { errorMessage } from './api'
import type { ApiRequest, User, UsersPage } from './api'
import { Field, Notice, RolePicker, Roles, fieldText, selectedRoles, submitForm, useTask } from './ui'

function UserEditor({ api, user, onSaved, onBusy }: {
  api: ApiRequest; user?: User; onSaved: (user: User) => void; onBusy: (busy: boolean) => void
}) {
  const task = useTask()
  const editing = Boolean(user)
  return <>
    <Notice message={task.error} />
    <form method="post" onSubmit={event => {
      const data = submitForm(event)
      onBusy(true)
      void task.run(async () => {
        const roles = selectedRoles(data)
        const saved = user
          ? await api<User>('/admin/users/' + user.id + '/roles', 'PUT', { roles })
          : await api<User>('/admin/users', 'POST', {
            displayName: fieldText(data, 'displayName').trim(),
            email: fieldText(data, 'email').trim(),
            password: fieldText(data, 'password'),
            roles,
          })
        onSaved(saved)
      }).finally(() => onBusy(false))
    }}>
      <fieldset disabled={task.busy}>
        {!editing && <>
          <Field name="displayName" label="Display name" required maxLength={120} />
          <Field name="email" label="Email address" type="email" required maxLength={254} />
          <Field name="password" label="Password" type="password" autoComplete="new-password" minLength={15} maxLength={256}
            hint="Use 15 to 256 characters." required />
        </>}
        <RolePicker initial={user?.roles} />
        <button className="primary full">{task.busy ? 'Saving…' : editing ? 'Save roles' : 'Create user'}</button>
      </fieldset>
    </form>
  </>
}

export default function Admin({ api, onUserChange }: { api: ApiRequest; onUserChange: (user: User) => void }) {
  const [cursors, setCursors] = useState<(number | null)[]>([null])
  const [page, setPage] = useState<UsersPage | null>(null)
  const [revision, setRevision] = useState(0)
  const [selection, setSelection] = useState<'create' | number | null>(null)
  const [detail, setDetail] = useState<User | null>(null)
  const [detailRevision, setDetailRevision] = useState(0)
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState('')
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const editorTrigger = useRef<HTMLButtonElement>(null)
  const details = useTask()
  const { run: runDetails } = details
  const cursor = cursors[cursors.length - 1]

  useEffect(() => {
    if (selection !== null) editorHeading.current?.focus()
    else editorTrigger.current?.focus()
  }, [selection])

  useEffect(() => {
    let current = true
    setLoadingList(true)
    setListError('')
    const query = '/admin/users?limit=50' + (cursor === null ? '' : '&after=' + cursor)
    void api<UsersPage>(query).then(result => {
      if (current) setPage(result)
    }).catch(error => {
      if (current) setListError(errorMessage(error))
    }).finally(() => {
      if (current) setLoadingList(false)
    })
    return () => { current = false }
  }, [api, cursor, revision])

  useEffect(() => {
    if (typeof selection !== 'number') return
    void runDetails(async () => {
      setDetail(await api<User>('/admin/users/' + selection))
    })
  }, [api, selection, detailRevision, runDetails])

  function select(next: typeof selection, trigger?: HTMLButtonElement) {
    if (trigger) editorTrigger.current = trigger
    setDetail(null)
    setSuccess('')
    setSelection(next)
    setDetailRevision(value => value + 1)
  }

  return <>
    <div className="page-heading">
      <div>
        <h1>User administration</h1>
        <p className="intro">Manage accounts and assigned roles.</p>
      </div>
      <button className="primary" disabled={details.busy || saving} onClick={event => select('create', event.currentTarget)}>+ Create user</button>
    </div>
    <Notice message={success} kind="success" />
    <div className={'admin-layout' + (selection !== null ? ' with-editor' : '')}>
      <section className="panel directory" aria-labelledby="directory-title">
        <h2 id="directory-title">Users</h2>
        <Notice message={listError} />
        {loadingList && <p className="hint" role="status">Loading users…</p>}
        {listError && <button className="outline" onClick={() => setRevision(value => value + 1)}>Retry list</button>}
        {!loadingList && !listError && page?.users.length === 0 && <p>No users found.</p>}
        {!!page?.users.length && <div className="table-scroll">
          <table>
            <thead><tr><th scope="col">Name and email</th><th scope="col">Roles</th><th scope="col">Account</th></tr></thead>
            <tbody>{page.users.map(user => <tr key={user.id}>
              <td><strong>{user.displayName}</strong><span className="email">{user.email}</span></td>
              <td><Roles roles={user.roles} /></td>
              <td><button className="outline" disabled={details.busy || saving} aria-label={'View ' + user.email} onClick={event => select(user.id, event.currentTarget)}>View</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
        <div className="pagination">
          <button className="outline" disabled={cursors.length < 2 || loadingList} onClick={() => {
            setPage(null)
            setCursors(previous => previous.slice(0, -1))
          }}>Previous</button>
          <span>Page {cursors.length}</span>
          <button className="outline" disabled={loadingList || page?.nextAfter == null} onClick={() => {
            const next = page?.nextAfter
            if (next == null) return
            setPage(null)
            setCursors(previous => [...previous, next])
          }}>Next</button>
        </div>
      </section>
      {selection !== null && <section className="panel editor" aria-labelledby="editor-title">
        <div className="editor-heading">
          <h2 id="editor-title" ref={editorHeading} tabIndex={-1}>{selection === 'create' ? 'Create user' : 'User details'}</h2>
          <button className="outline" disabled={details.busy || saving} onClick={() => select(null)}>Close</button>
        </div>
        {selection === 'create' ? <UserEditor key="create" api={api} onBusy={setSaving} onSaved={user => {
          setSelection(current => current === 'create' ? null : current)
          setSuccess('Created account for ' + user.displayName + '.')
          setRevision(value => value + 1)
        }} /> : <>
          <Notice message={details.error} />
          {details.busy && <p role="status">Loading user details…</p>}
          {details.error && !details.busy && <button className="outline" onClick={() => setDetailRevision(value => value + 1)}>Retry details</button>}
          {detail?.id === selection && <div>
            <h3>{detail.displayName}</h3>
            <p className="email">{detail.email}</p>
            <UserEditor key={detail.id + ':' + detail.roles.join(',')} api={api} user={detail} onBusy={setSaving} onSaved={updated => {
              setDetail(current => current?.id === updated.id ? updated : current)
              setSuccess('Updated roles for ' + updated.displayName + '.')
              setRevision(value => value + 1)
              onUserChange(updated)
            }} />
          </div>}
        </>}
      </section>}
    </div>
  </>
}

# HMS client

Browser frontend for the Hospital Management System. It uses React, TypeScript, and Vite.

## Local setup

Install Node.js 22 and npm. Start the Spring Boot service and PostgreSQL using
the backend README. Set the exact browser origin in the shell that launches the
backend. The default frontend development origin is `http://localhost:5173`.

```powershell
$env:HMS_BROWSER_ORIGIN = 'http://localhost:5173'
```

```sh
export HMS_BROWSER_ORIGIN=http://localhost:5173
```

Restart the backend after changing the value. Scheme, hostname, and port must
match the address in the browser. For example, `http://127.0.0.1:5173` is a
different origin from `http://localhost:5173`.

In the frontend repository, run the following commands.

```sh
npm ci
npm run dev
```

Open `http://localhost:5173`. The client defaults to
`http://127.0.0.1:3000` for the API. To override it, copy `.env.example` to
`.env.local` and set `VITE_API_BASE_URL` to the backend base URL, without
the `/api` suffix. Restart the dev server or rebuild after changing it. The
value is public client configuration.

Self-registration creates Patient accounts. Use an administrator account
bootstrapped through the backend to open user administration. Bearer tokens
live in memory, so a page reload requires signing in again.

## Appointment calendars

The dashboard uses `GET /api/patient/appointments?month=YYYY-MM` and
`GET /api/doctor/appointments?month=YYYY-MM` with the signed-in user's bearer
token and the corresponding role. Both use the following response shape.

```json
{
  "schedulingTimezone": "Europe/Bratislava",
  "appointments": [
    {
      "id": 42,
      "date": "2027-01-08",
      "scheduledAt": "2027-01-08T08:00:00Z",
      "counterpartDisplayName": "Alex Morgan"
    }
  ]
}
```

`date` is the appointment day in the hospital's timezone. The displayed time
uses the same timezone. The counterpart is the doctor for a patient and the
patient for a doctor. An empty array indicates a month without planned visits.
Calendars refresh while the dashboard is visible and when the user returns to
the tab. Until the new endpoints are available, the patient calendar uses
`GET /api/patient/visit-days` for green day markers and the doctor calendar
shows an unavailable state.

## Doctor visits API

Doctors can select a patient from search results or record a first visit
without a patient account. The patient does not need to sign in or take any
action. The client does not call `confirm-access`; the backend must enforce
clinical access when it opens records and saves reports. The following
contract requires a bearer token for an account with the `DOCTOR` role.

| Endpoint | Contract |
| --- | --- |
| `POST /api/doctor/patients/lookup` | Accepts at least one of `name`, `surname`, and `governmentIdNumber`. Combines supplied criteria with AND. Returns `{patients: [{id, displayName, kind}]}`, with `kind` set to `registered` or `unregistered`. An omitted `kind` is treated as `registered`. |
| `GET /api/doctor/patients/{id}/visit-context` | Returns `{lastVisit, medications}`. `lastVisit` is a visit object or `null`. `medications` is an array of `{id, name}` catalog entries. |
| `POST /api/doctor/patients/{id}/visits` | Accepts `{note, medicationId, followUpAt, requestId}`. Optional medication and follow-up fields use `null`. The follow-up is an ISO-8601 UTC timestamp and `requestId` is a UUID reused when retrying the same submission. Returns the saved visit object. |
| `GET /api/doctor/unregistered-patients/{id}/visit-context` | Returns the same visit context for a returning patient without an account. |
| `POST /api/doctor/unregistered-patients/{id}/visits` | Saves a report for an existing unregistered patient using the same body and response as the registered-patient endpoint. |
| `GET /api/doctor/medications` | Returns `{medications: [{id, name}]}` for the first visit form. |
| `POST /api/doctor/unregistered-patients/visits` | Accepts the usual visit body plus `patient: {name, surname, governmentIdNumber?}`. Creates the clinical record and first visit together and returns the saved visit object. |

A visit object contains `{issuedDate, doctorDisplayName, note, medication}`.
`issuedDate` is `YYYY-MM-DD`. `note` can be null for historical records,
and `medication` is `null` or `{id, name}`. The backend should save the
report and any follow-up together. Registered patients see their follow-up on
the calendar whenever they sign in. For an unregistered patient, the doctor
provides the appointment details directly.

## Reception

Administrators can add Reception to an existing account in **Users → View →
Roles**. Select every role the account should hold and save the full set.
Patient, Doctor, Reception, and Admin access can coexist on one account.
The Non-medical employee role is assignable.

Reception can look up patients, create clinical records without login
credentials, schedule appointments, and read clinical reports and the medication
catalog. Clinical editing is available through the Doctor workspace.

Set `VITE_HMS_SCHEDULING_TIMEZONE` in `.env.local` to the same IANA timezone as
the backend's `HMS_SCHEDULING_TIMEZONE` (for example, `Europe/Bratislava`). Both
default to `UTC`. Restart Vite or rebuild after changing the value.
Appointment times use a 24-hour clock with 15-minute choices. After a doctor
and date are selected, Reception requests
`GET /api/reception/doctors/{doctorId}/availability?date=YYYY-MM-DD`. The
expected response is
`{"date":"2027-01-08","schedulingTimezone":"Europe/Bratislava","bookedTimes":["09:30"]}`.
Booked times are hospital-local quarter-hour values and are disabled in the
picker. Reception uses the returned timezone for booking and confirmation.
The scheduler rejects nonexistent times and uses the first future occurrence
of a repeated local time when that slot is available.

Reception requires this endpoint before it can book appointments. It reloads
availability after a successful booking or a booking conflict.

## Checks

```sh
npm run check
npm run build
```

The production files are written to `dist/`.

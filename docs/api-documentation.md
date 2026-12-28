# API

The full description, with a form to try each call, is Swagger at http://localhost:3000/api/docs when the API runs in
development (`pnpm dev`). `/api/docs-json` has it as OpenAPI. Production does not publish it.

## Rules for every call

- The base address is `/api/v1`. Health checks are at `/api/health`.
- Success is `{ "data": ... }`, lists add `"meta": { page, pageSize, total }`, and changes without a result answer 204.
- Errors are `{ "error": { code, message, details?, requestId } }`. React to `code`; `message` is for people.
- `Authorization: Bearer <access token>` says who calls. The token lasts 15 minutes; `POST /auth/refresh` gives a new one for
  the HttpOnly cookie.
- `X-Organization-Id` says for which organization. The API checks the membership and the permission on each call.
- Chat visitors have no account. They send `X-Conversation-Token` instead.
- With `SIGN_UP=closed`, `POST /auth/register` and `POST /organizations` answer 403 with the code `SIGN_UP_CLOSED`.
- 300 calls a minute per person, and lower limits where a call costs money or could be abused. Above it: 429.

## Endpoints

| Path | Methods | For |
|---|---|---|
| `/auth/register`, `/forgot-password`, `/set-password`, `/login`, `/refresh`, `/logout`, `/change-password` | POST | Account and session |
| `/me` | GET, PATCH | Own profile and organizations |
| `/organizations`, `/organization` | POST; PATCH | Create one; change name and chat |
| `/organization/sla` | GET, PUT | Deadlines and working hours |
| `/members`, `/members/:id`, `/members/me/availability` | GET; PATCH; PUT | Team members |
| `/invitations`, `/invitations/:id` | GET, POST; DELETE | Invite staff |
| `/invitations/preview`, `/accept`, `/register` | POST | Join with an invitation |
| `/teams`, `/teams/:id`, `/teams/:id/members/:memberId` | GET, POST; PATCH, DELETE; PUT, DELETE | Teams |
| `/customers`, `/customers/:id` | GET, POST; GET, PUT, DELETE | Customers |
| `/tickets`, `/tickets/:id`, `/tickets/assignees` | GET, POST; GET, PATCH, DELETE; GET | Tickets |
| `/tickets/:id/assign`, `/reply`, `/resolve`, `/suggestion` | POST | Work on a ticket |
| `/conversations`, `/conversations/:id`, and `/join`, `/leave`, `/messages` | GET; POST | Live chat, for the team |
| `/chat/:organizationId`, and `/conversations`, `/messages`, `/messages/:id/feedback`, `/ticket` | GET, POST, PUT | Public customer chat |
| `/knowledge/documents`, `/:id`, `/:id/file`, `/:id/reindex`, `/knowledge/search` | GET, POST, PATCH, PUT, DELETE | Knowledge base |
| `/notifications`, `/notifications/read`, `/notifications/settings` | GET; POST; GET, PUT | Notifications |
| `/analytics/overview`, `/tickets`, `/sla`, `/agents` | GET with `from`, `to`, `timeZone` | Analytics |
| `/api/health/live`, `/api/health/ready` | GET | Is it running, and does it work |

## Live updates

Socket.IO at `/api/socket.io`, WebSocket only, with the access token or the conversation token in `auth`. Events (`changed`, `notified`,
`typing`) carry IDs and no content: load the rest through the API.

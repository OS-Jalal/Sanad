# Sanad API

The pages use this API; scripts can too. Answers are JSON. An error has a status and `{ "error": "<code>" }`.

## Signing in

`POST /api/login` with `{ "name", "password" }` sets a session cookie for a week. Send it with every other request. Requests that change something (`POST`, `PATCH`, `DELETE`) also need an `Origin` header equal to `PUBLIC_URL`.

```
curl -c jar -H 'Origin: http://localhost:4210' -H 'Content-Type: application/json' \
  -d '{"name":"sara","password":"<password>"}' http://localhost:4210/api/login
curl -b jar -H 'Origin: http://localhost:4210' -F file=@contract.pdf -F folder=public http://localhost:4210/api/documents
curl -b jar http://localhost:4210/api/documents
```

## Routes

Everything is limited to the folders the signed-in person may see; what is hidden answers `404 gone`, like what does not exist. *Editor* means editors and admins.

| Route | Who | Does |
| --- | --- | --- |
| `POST /api/login`, `POST /api/logout` | anyone | start and end a session |
| `GET /api/me` | signed in | name, role, and the model's name if one is set |
| `POST /api/password` `{ current, password }` | signed in | change your password (10 characters at least) |
| `GET /api/folders` | signed in | folders you may see; admins also get `members` |
| `GET /api/documents` | signed in | documents, without their text |
| `POST /api/documents` (form: `file`, `folder`) | editor | add a PDF, `.docx`, `.txt` or `.md` |
| `GET /api/documents/:id` | signed in | one document with its clauses and facts |
| `GET /api/documents/:id/file` | signed in | the original file |
| `PATCH /api/documents/:id` `{ folder?, name?, tags? }` | editor | move, rename or tag |
| `DELETE /api/documents/:id` | editor | delete |
| `POST /api/ask` `{ question, docs? }` | signed in | matching clauses (`hits`) and, with a model, `statements` |
| `GET /api/history`, `DELETE /api/history` | signed in | your last 50 questions |
| `GET /api/facts` | signed in | dates, deadlines, amounts and percentages |
| `GET /api/calendar.ics` | signed in | the dates as a calendar file |
| `GET /api/feed`, `POST /api/feed`, `DELETE /api/feed` | signed in | whether you have a calendar link; make a new one; remove it |
| `GET /feed/<secret>.ics` | the link | your calendar, without signing in |
| `GET /api/compare?before=<id>&after=<id>` | signed in | two versions, clause by clause |
| `GET /api/users`, `POST /api/users` `{ name, password, role }` | admin | people; roles are `admin`, `editor`, `reader` |
| `PATCH /api/users/:id` `{ role?, active?, password? }` | admin | change a person |
| `POST /api/folders` `{ name, everyone, members }`, `PATCH`, `DELETE /api/folders/:id` | admin | folders; `members` are user ids, and only an empty folder can be deleted |
| `GET /api/events` | admin | the last 200 entries of the activity log |

## Error codes

`signed_out`, `login`, `wait` (too many tries), `origin`, `readers`, `admins`, `bad_request`, `gone`, `exists`, `duplicate`, `self`, `public`, `not_empty`, `too_big`, `too_long`, `type`, `no_text`, `damaged`, `password` (a protected PDF), `busy`, `server`.

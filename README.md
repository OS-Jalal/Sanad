# Sanad

Ask your contracts and company rules a question in Persian and see the exact clause and page behind the answer. (*Sanad*, سند, means both "document" and "evidence".)

**[Try the demo](https://os-jalal.github.io/Sanad/)** (made-up contracts, nothing to install) · [فارسی](README.fa.md)

![A question about leave, the answer, and the clause it comes from](docs/ask.png)

## What it does

- **Ask.** Search reads Persian the way people write it: Arabic and Persian letters, half-spaces and digits compare equal, and common contract words find their synonyms. Every result opens the document at that clause.
- **Dates and amounts.** Dates, deadlines, amounts and percentages are pulled out of all documents. The dates can be added to a calendar as an `.ics` file.
- **Compare.** Two versions of a contract, clause by clause, with changed words marked. Moved and renumbered clauses are matched by their text.

It reads PDF, Word (`.docx`), `.txt` and `.md`, and knows ماده, بند, تبصره, فصل and numbered clauses. Documents can be renamed and tagged, each person sees their own recent questions, and answers and comparisons can be printed or saved as PDF.

## Optional: search by meaning

Set `EMBED_URL` and `EMBED_MODEL` to an OpenAI-compatible embeddings API (for Ollama: `http://localhost:11434/v1` and a multilingual embedding model). Sanad then finds passages that say the same thing in other words, together with the word search. The text of the documents and the questions is sent to that address, so keep it on your own machine if they must not leave it.

## Optional: scanned PDFs

If `tesseract` with the Persian language and `pdftoppm` are installed (`apt install tesseract-ocr tesseract-ocr-fas poppler-utils`), a PDF with no text in it is read from its pictures, up to 100 pages, one file at a time. It takes some seconds a page, and it makes mistakes, especially in digits; such documents are marked. `OCR=0` turns this off.

## Answers you can check

Without a language model Sanad shows the matching clauses and nothing leaves your server. With one, it also writes a short answer. Each statement must quote the document, and the quote is looked up in the real text. A statement whose quote is not there is struck through and marked as unproven.

This proves that the quote exists, not that the statement understood it correctly. Read the clause before you decide, and ask a lawyer when it matters.

## Run it

You need Node.js 22.18 or newer.

```
npm ci
npm run build
npm run user -- add sara --admin
npm start
```

Open http://localhost:4210.

### With Docker

The image includes the OCR tools.

```
docker compose up -d --build
docker compose exec sanad node server/user.ts add sara --admin
```

It listens on this computer only. To open it to others, put a reverse proxy with https in front and set `PUBLIC_URL` and `TRUST_PROXY=1`, in the shell or in a `.env` file beside `compose.yaml`.

## Backup and restore

A backup holds every document and password hash, so keep it private. It can be taken while Sanad runs.

```
npm run backup -- sanad-backup.db
```

To restore, stop the server first. The database that is replaced is kept beside it.

```
npm run restore -- sanad-backup.db
```

With Docker:

```
docker compose exec sanad node server/maintain.ts backup /data/backup.db
docker compose cp sanad:/data/backup.db sanad-backup.db
```

```
docker compose stop sanad
docker compose run --rm -v "$PWD/sanad-backup.db:/backup.db:ro" sanad node server/maintain.ts restore /backup.db
docker compose start sanad
```

## On phones, and in your calendar

Sanad can be added to the home screen from the browser's menu; it keeps no documents on the device. On the settings page each person can make a private calendar link, which a calendar app follows to stay up to date. It shows the dates of the folders that person sees. Anyone with the link can read them, so it can be taken back at any time, and a new password ends it. The calendar app must be able to reach your server.

Scripts can use the [API](docs/api.md).

## People and folders

| Role | Can |
| --- | --- |
| reader | read, ask and compare |
| editor | also add, move and delete documents |
| admin | also manage people and folders, see every folder and the activity log |

`npm run user -- add <name>` adds a reader; `--editor` and `--admin` give the other roles. Running it again for a name sets a new password and role and ends that person's sessions.

Every document is in a folder. The folder «همگانی» is for everyone; other folders can be limited to named members. Search, dates, the calendar, comparison and downloads all follow the same rule.

Admins manage people and folders on the settings page, where everyone can also change their own password.

## Upgrading from 1.0

Take a backup, then start the new version on the same `DATA_DIR`. The database is upgraded once, and a copy of the old one is also kept beside it as `sanad.db.v0.bak`. Editors stay editors, everyone else becomes a reader, and all documents go to «همگانی». Add an admin with the command above. To go back to 1.0, stop the server, delete `sanad.db`, `sanad.db-wal` and `sanad.db-shm`, and rename the copy to `sanad.db`.

| Variable | Meaning | Default |
| --- | --- | --- |
| `PORT`, `HOST` | Where the server listens | `4210`, `127.0.0.1` |
| `PUBLIC_URL` | The address people open. Use `https://` behind a reverse proxy. | `http://localhost:4210` |
| `DATA_DIR` | The folder of the SQLite database, which also holds the files | `data` |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy, so password tries are counted per visitor. Only if the proxy sets `X-Forwarded-For`. | off |
| `EMBED_URL`, `EMBED_MODEL`, `EMBED_KEY` | An embeddings API, for search by meaning | none |
| `OCR` | `0` turns off reading of scanned PDFs | on when the tools are there |
| `LLM_URL`, `LLM_MODEL`, `LLM_KEY` | An OpenAI-compatible API. For Ollama: `http://localhost:11434/v1` | none |

If `LLM_URL` points at an outside service, the question and the matching clauses are sent to it.

## Security

- Passwords are stored with scrypt. Five wrong passwords for a name lock that name out for five minutes, for the address they came from. Changing a password ends the old sessions.
- Session cookies are `HttpOnly` and `SameSite=Strict`, and requests from other sites are refused.
- Files are read in a separate thread with limits on size, length and time.
- A strict content security policy, and no outside scripts, fonts or trackers.

## Limits

- Without the OCR tools, scanned PDFs are refused. A PDF with some typed and some scanned pages is read for its typed pages only.
- Clause numbers that Word generates by itself are not in the file's text, so they are not recognised. Typed numbers are.
- Dates and amounts are found by pattern and some can be missed.

## Development

`npm test` runs the unit and API tests. `npm run build:demo && npm run e2e` walks through the demo in a browser, and `npm run e2e -- server` does the same with the real server. The demo runs the same backend code inside the page.

MIT licensed. The Vazirmatn font has its own licence in `web/src/fonts`.

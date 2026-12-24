# Sanad

Ask your contracts and company rules a question in Persian and see the exact clause and page behind the answer. (*Sanad*, سند, means both "document" and "evidence".)

**[Try the demo](https://os-jalal.github.io/Sanad/)** (made-up contracts, nothing to install) · [فارسی](README.fa.md)

![A question about leave, the answer, and the clause it comes from](docs/ask.png)

## What it does

- **Ask.** Search reads Persian the way people write it: Arabic and Persian letters, half-spaces and digits compare equal, and common contract words find their synonyms. Every result opens the document at that clause.
- **Dates and amounts.** Dates, deadlines, amounts and percentages are pulled out of all documents. The dates can be added to a calendar as an `.ics` file.
- **Compare.** Two versions of a contract, clause by clause, with changed words marked. Moved and renumbered clauses are matched by their text.

It reads PDF, Word (`.docx`), `.txt` and `.md`, and knows ماده, بند, تبصره, فصل and numbered clauses.

## Answers you can check

Without a language model Sanad shows the matching clauses and nothing leaves your server. With one, it also writes a short answer. Each statement must quote the document, and the quote is looked up in the real text. A statement whose quote is not there is struck through and marked as unproven.

This proves that the quote exists, not that the statement understood it correctly. Read the clause before you decide, and ask a lawyer when it matters.

## Run it

You need Node.js 22.18 or newer.

```
npm ci
npm run build
npm run user -- add sara --editor
npm start
```

Open http://localhost:4210. Editors can add and delete documents; users added without `--editor` can only read and ask.

| Variable | Meaning | Default |
| --- | --- | --- |
| `PORT`, `HOST` | Where the server listens | `4210`, `127.0.0.1` |
| `PUBLIC_URL` | The address people open. Use `https://` behind a reverse proxy. | `http://localhost:4210` |
| `DATA_DIR` | The folder of the SQLite database, which also holds the files | `data` |
| `LLM_URL`, `LLM_MODEL`, `LLM_KEY` | An OpenAI-compatible API. For Ollama: `http://localhost:11434/v1` | none |

If `LLM_URL` points at an outside service, the question and the matching clauses are sent to it.

## Security

- Passwords are stored with scrypt. Repeated wrong passwords are locked out. Changing a password ends the old sessions.
- Session cookies are `HttpOnly` and `SameSite=Strict`, and requests from other sites are refused.
- Files are read in a separate thread with limits on size, length and time.
- A strict content security policy, and no outside scripts, fonts or trackers.

All users of one server see all of its documents. For separate groups, run separate servers.

## Limits

- Scanned PDFs need OCR first.
- Clause numbers that Word generates by itself are not in the file's text, so they are not recognised. Typed numbers are.
- Dates and amounts are found by pattern and some can be missed.

## Development

`npm test` runs the unit and API tests. `npm run build:demo && npm run e2e` walks through the demo in a browser, and `npm run e2e -- server` does the same with the real server. The demo runs the same backend code inside the page.

MIT licensed. The Vazirmatn font has its own licence in `web/src/fonts`.

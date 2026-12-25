# Sanad 2, Phase 3 (search and documents) Plan

**Spec:** `docs/superpowers/specs/2026-12-25-sanad-v2-design.md`

**Decisions:**
- Database version 2: `documents` gains `tags`, `hash`, `ocr`; new tables `history`, `vectors`. Upgrading writes `<db>.v<old>.bak`; hashes of existing files are filled in.
- Duplicate: same bytes as a document the uploader can see → 409 `duplicate` (hidden documents are not revealed).
- `PATCH /api/documents/:id { folder?, name?, tags? }`; a rename keeps the file extension; 10 tags of 30 characters at most.
- History: each person's last 50 questions, `GET`/`DELETE /api/history`.
- Meaning search: only with `EMBED_URL` and `EMBED_MODEL` (OpenAI-compatible `/embeddings`). Merged with word search by reciprocal rank (k = 60). A failing embedder leaves word search.
- OCR: only when `tesseract` with `fas` and `pdftoppm` are installed, for PDFs with no text, 100 pages at most, one at a time. `OCR=0` turns it off.
- Print: the browser's print, with a print stylesheet, for answers and comparisons.

**Review focus:** meaning search must never return passages from folders the asker cannot see; a document deleted while its vectors are computed; a scanned PDF when OCR is absent keeps today's message; renaming to an empty or path-like name; history of one person never shown to another.

- [x] 1. Storage and migration (`test/store.test.ts`)
- [x] 2. Duplicate, rename, tags, history (`test/features.test.ts`)
- [x] 3. Meaning search
- [x] 4. OCR
- [x] 5. Pages, print, browser test, docs

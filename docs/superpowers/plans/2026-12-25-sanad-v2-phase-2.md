# Sanad 2, Phase 2 (new interface) Plan

**Spec:** `docs/superpowers/specs/2026-12-25-sanad-v2-design.md`

**Constraints:** React without a UI library; hand-written CSS; no inline style attributes (CSP `style-src 'self'`); Vazirmatn; light and dark with a switch; keyboard use and AA contrast; no sideways scroll at 360, 820 and 1366.

**Look:** cool paper grey with deep petrol ink; brass for dates, seal red for what is urgent. The one memorable element is the clause reference set in the margin beside its text, as in a registry book.

**Layout:** wide: sidebar at the start side; tablet: narrow rail; phone: bottom bar. Views stay mounted and are chosen by the address (`#/ask`).

- [ ] 1. Shell, home, ask, documents; other views carried over. `test/e2e.mjs` updated first.
- [ ] Checkpoint: screenshots of home and ask on phone and laptop, for approval of the look.
- [ ] 2. Documents: folders, search, upload progress. Deadlines and compare redesigned.
- [ ] 3. Reader: full screen on phone, search inside the document, clause list.
- [ ] 4. Settings (own password, theme) and administration (people, folders, activity).

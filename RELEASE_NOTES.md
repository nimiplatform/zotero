# Release Notes — Zotero 0.2.0

- Delivered Zotero Native Scholarly Companion (`native`, AGPL-3.0) connecting to Zotero 7 Desktop Local API (`http://127.0.0.1:23119`) and Zotero Web API v3 (`https://api.zotero.org`) via an origin-allowlisted Electron main-process proxy with OS `safeStorage` encryption (`0600` atomic writes, session-only fallback when OS encryption is unavailable).
- Added collection, item, child note, and PDF/text attachment inspection, optimistic concurrency-guarded note write-back (`If-Unmodified-Since-Version`) for Web API v3, offline BibTeX / CSL-JSON / RIS import/export, and APA 7th / IEEE / Chicago / MLA 9th bibliography formatting.
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with canonical session snapshot lifecycle (`snapshot.revoked` / `snapshot.view`), on-demand AI Research Librarian (`research_librarian`) with API-key scrubbing, and passive `io.github.nimiplatform.zotero.references.v1` cross-app reference integration.

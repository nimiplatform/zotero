> **Independent Nimi adaptation** of [zotero/zotero](https://github.com/zotero/zotero)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Zotero (Nimi Adaptation)

A fast, local-first scholarly reference management workstation adapted from [Zotero](https://www.zotero.org/) for the Nimi v2 non-intrusive product contract (`managed-web` + `web`).

## Upstream & License

- **Upstream repository**: `https://github.com/zotero/zotero`
- **Baseline commit**: `5c170d4` (`Update locales from Transifex`)
- **License**: GNU Affero General Public License v3.0 (`COPYING`), copyright Corporation for Digital Scholarship and Zotero contributors, with Nimi adaptation contributions under AGPL-3.0.
- The Zotero name is a registered trademark of the Corporation for Digital Scholarship.

## Architecture

- `src/core/types.ts` — Domain types for scholarly items, nested collections, colored tags, reading notes, highlight annotations, and citation styles.
- `src/core/citations.ts` — Collection/tag/search/sort library queries plus authentic **APA 7th**, **IEEE**, **Chicago (Author-Date)**, **MLA 9th**, and **BibTeX** citation formatters.
- `src/core/bibtex.ts` — Real **BibTeX (`.bib`)**, **RIS (`.ris`)**, and **CSL-JSON (`.json`)** parser and serializer with brace/LaTeX escape handling.
- `src/core/seed.ts` & `src/core/storage.ts` — 12 realistic iconic computer science, cognitive science, distributed systems, and climate/energy papers persisted in `localStorage`.
- `src/nimi/runtime.ts` — On-demand `requireNimiRuntime` streaming client (`research_librarian` slot, `maxTokens: 2400`) and passive `nimi:scope-change` lifecycle handling that retains local library data across transient disconnects.
- `src/nimi/librarian.ts` — Grounded Literature Review & Research Gaps prompt builder, Raw Citation/Abstract parser prompt builder, and resilient fenced-JSON extractor.
- `src/nimi/references-provider.ts` — Passive cross-app integration provider (`io.github.nimiplatform.zotero.references.v1`) exposing `references.list` and `references.export_bibtex` over `scope.client.integration`.

## Development & Verification

```bash
pnpm install
pnpm exec nimi-app sync
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

Local dev server runs on `http://127.0.0.1:4499` (`pnpm run dev:web` or `pnpm run dev`).

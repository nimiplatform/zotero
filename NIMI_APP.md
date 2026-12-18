# Zotero

Organize scholarly literature, format academic bibliographies, annotate key passages, and synthesize research reviews in a classic 3-pane, local-first Zotero reference workstation—ready immediately in your browser with no account wall or external sync server required.

## What you can do today

- **Browse and Organize a 3-Pane Scholarly Library**: Open immediately into 12 pre-loaded foundational papers across nested collections (`Distributed Systems`, `Cognitive Science`, `Climate & Energy`, and `My Publications`), filter by color-coded tags, search titles/authors/DOIs/abstracts/notes, and sort by Title, Creator, Year, Type, or Venue.
- **Format Citations and Bibliographies in One Click**: Switch instantly between **APA 7th**, **IEEE**, **Chicago (Author-Date)**, **MLA 9th**, and **BibTeX** in the live Bibliography Preview bar, and copy either the selected citation or the active collection's full bibliography to your clipboard.
- **Import and Export Real BibTeX, RIS, and CSL-JSON**: Paste or drag-and-drop `.bib`, `.ris`, or CSL-JSON (`.json`) files directly into the library to parse authors, titles, venues, years, DOIs, arXiv IDs, and abstracts into structured items, and export any selection or collection cleanly back to BibTeX, RIS, or CSL-JSON.
- **Inspect Metadata, Reading Notes, and Color-Highlighted Annotations**: Edit item types (`Journal Article`, `Conference Paper`, `Book`, `Preprint`, `Thesis`, `Web Page`), creators, DOIs, arXiv links, and abstracts in the right inspector; write attached reading notes; capture color-coded passage highlights (yellow, red, green, blue, purple) with page numbers and margin comments; and extract highlights into a reading note.
- **Use Nimi AI on Demand (`AI Research Librarian`)**:
  - **Synthesize Literature Review & Research Gaps**: Generate a structured literature review memo grounded in your selected collection's papers with inline `(Author, Year)` citations and save it directly into your library in one click.
  - **Parse Raw Citation / Abstract**: Turn an unstructured citation string, reference list entry, or paper abstract into a structured Zotero reference item ready to save into your collection.
- **Share References Across Nimi Apps (`io.github.nimiplatform.zotero.references.v1`)**: When enabled in Nimi Home Integrations, authorized local Nimi apps can list library references (`references.list`) and export BibTeX or formatted citations (`references.export_bibtex`).

## Setup and sign-in

- No sign-in or Nimi PC connection is required to browse collections, add or edit references, take reading notes, create highlight annotations, format APA/IEEE/Chicago/MLA/BibTeX citations, or import and export `.bib`, `.ris`, and CSL-JSON files.
- Connecting to Nimi PC is requested only on demand when you invoke the **AI Research Librarian** (`research_librarian` text slot). Model selection is managed in Nimi Center, and cross-app integration permissions are managed under Nimi Home Integrations.

## Data and storage

- All references, nested collections, color-coded tags, reading notes, passage annotations, and citation style preferences are stored locally in your browser's `localStorage` and remain private on your device.
- This app does not connect to zotero.org cloud sync servers or transmit analytics or telemetry to external publishers.
- When you invoke the **AI Research Librarian**, only your prompt and the metadata/abstracts of references in the selected collection (or the raw citation text you paste) are sent to your selected Nimi Runtime model.

## Limits and help

- This local-first web adaptation focuses on metadata management, real BibTeX/RIS/CSL-JSON parsing, built-in APA 7th/IEEE/Chicago/MLA 9th/BibTeX formatting, notes, and highlight annotations directly in-browser; binary PDF full-text storage, Zotero cloud sync, browser connectors, and desktop word-processor plugins are not included.
- AI-generated literature reviews and parsed citations are produced by your configured Nimi model—verify DOIs, page numbers, author spellings, and scholarly claims against primary sources before citing in publications.
- Adapted under the GNU Affero General Public License v3.0 (AGPL-3.0) from [Zotero](https://www.zotero.org/) by the Corporation for Digital Scholarship and Zotero contributors. Report Nimi adaptation issues at [nimiplatform/zotero](https://github.com/nimiplatform/zotero/issues).

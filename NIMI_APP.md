# Zotero — Native Scholarly Companion

Connect directly to your real Zotero 7 Desktop library or Zotero Web API v3 account, inspect real collections, child notes, and PDF/text attachments, sync notes back with optimistic concurrency guards, work offline with real BibTeX / CSL-JSON / RIS libraries, and synthesize grounded literature reviews with the on-demand **AI Research Librarian**.

## What you can do today

- **Connect to Zotero 7 Desktop Local API (`http://127.0.0.1:23119`)**: Enable *Settings → Advanced → “Allow other applications on this computer to communicate with Zotero”* in Zotero 7 Desktop, then connect through the loopback-allowlisted desktop proxy to browse real collections (`/api/users/0/collections`), bibliographic items (`/items`), child notes/attachments (`/items/<key>/children`), and inspect attached PDF/text files (`/items/<key>/file`).
- **Connect to Zotero Web API v3 (`https://api.zotero.org`)**: Authenticate with your Zotero numeric User ID and Personal API Key (`Zotero-API-Version: 3`, `Zotero-API-Key`) protected by OS `safeStorage` in the main-process proxy. Read collections, items, child notes, and attachments (including signed file downloads without leaking your API key to redirect hosts), and push new or updated reading notes back with `If-Unmodified-Since-Version` concurrency protection.
- **Work Offline with Real BibTeX, CSL-JSON, and RIS**: Import `.bib`, `.json` (CSL-JSON), or `.ris` files directly by file picker, paste, or drag-and-drop; format APA 7th, IEEE, Chicago, MLA 9th, and BibTeX bibliographies; and export clean BibTeX, CSL-JSON, or RIS archives anytime without needing an account.
- **Use Nimi AI on Demand (`AI Research Librarian`)**: Synthesize literature reviews grounded in your active collection and inspected attachment excerpts with inline `(Author, Year)` citations, or parse raw citations and abstracts into structured Zotero items. API keys are scrubbed and never sent to AI prompts.
- **Share References Across Nimi Apps (`io.github.nimiplatform.zotero.references.v1`)**: Authorized local Nimi apps can list library references (`references.list`) and export BibTeX or formatted citations (`references.export_bibtex`).

## Setup and sign-in

- No Nimi sign-in is required to connect to Zotero 7 Local API, connect to Zotero Web API v3, or work with offline BibTeX / CSL-JSON / RIS libraries.
- Connecting to Nimi PC is requested only on demand when invoking the **AI Research Librarian** (`research_librarian` text slot).

## Data, credentials, and privacy

- **API Key Protection**: In Desktop, your `Zotero-API-Key` is encrypted via Electron `safeStorage` inside the Nimi Host profile (`zotero-companion/connection.json`, atomic `0600` writes) and injected solely by the origin-allowlisted main-process proxy. If OS encryption is unavailable, the key stays in session-only memory and is never written in plaintext.
- **Revocation & Account Isolation**: Remote Zotero collections/items are never cached into unencrypted browser `localStorage`. On disconnect, Nimi sign-out, access revocation (`snapshot.revoked`), or account switch, in-flight requests and AI streams abort immediately, credentials and loaded remote data are cleared, while your offline local BibTeX library stays intact on your device.

## Limits and help

- Zotero 7 Local API (`127.0.0.1:23119`) is upstream read-only; creating or updating notes remotely requires connecting via Zotero Web API v3 with a write-enabled Personal API Key.
- AI-generated literature reviews and parsed citations are produced by your configured Nimi model—verify DOIs, page numbers, author spellings, and scholarly claims against primary sources before citing.
- Adapted under the GNU Affero General Public License v3.0 (AGPL-3.0) from [Zotero](https://www.zotero.org/) by the Corporation for Digital Scholarship and Zotero contributors. Report Nimi adaptation issues on the [Nimi issue tracker](https://github.com/nimiplatform/nimi/issues).

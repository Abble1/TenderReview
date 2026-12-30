# TenderReview

**Catch the changes buried in the fine print.**

An AI-assisted construction tender reviewer that helps estimating teams identify revised deadlines, changing requirements and document discrepancies before preparing a bid.

[**Live application**](https://tenderreview.vercel.app) · [**Watch the 33-second demo**](https://tenderreview.vercel.app/demo.mp4)

[![TenderReview dashboard and tender review priorities — click to watch the demo](docs/demo-preview.jpg)](https://tenderreview.vercel.app/demo.mp4)

## Why I built it

Construction tenders can span hundreds of pages across specifications, drawings and addenda. A small revision can change the scope of work, pricing requirements or a submission deadline. Finding those changes manually takes time, and missing one can affect a bid.

I built TenderReview after researching HC Matcon's operations and identifying tender document review as a potential opportunity for AI adoption. The prototype combines automated document comparison with a searchable, source-cited AI assistant so reviewers can find changes and verify them in context.

## What it does

- **Dashboard:** Prioritize unresolved findings, upcoming deadlines and recent changes.
- **Projects & Upload:** Organize tender packages and add new specifications or addenda to an existing project.
- **Review queue:** Detect changes, compare original and revised passages, preview source pages, and track follow-up decisions.
- **Ask documents:** Ask natural-language questions across a selected tender. Gemini generates answers from retrieved passages, with document and page citations. A rule-based document search is also available without an API key.
- **Export:** Download findings and review decisions as a CSV file.

When a new addendum changes a previously reviewed finding, TenderReview reopens that finding while retaining decisions on unchanged items.

## Real-world example

The prototype was developed using **9 public construction tender PDFs totaling 672 pages** from the Town of Shelburne's Well 1 Upgrades project (M20051).

| Original requirement | New information |
| --- | --- |
| Electronic bid deadline: January 29, 2026 | Extended to February 12, 2026 |
| Hard-copy pricing deadline: February 2, 2026 | Extended twice, ultimately to February 17, 2026 |
| Substantial completion: July 31, 2026 | Revised to August 31, 2026 |
| Geotechnical information | Tender clarification confirms that a report is unavailable |

The public demo includes staged results from the real tender, so you can explore revisions and review decisions without downloading the original PDFs. Live AI answers work on the hosted sample, subject to API availability.

## Architecture

```mermaid
flowchart LR
    A[PDF documents] --> B[PyMuPDF text extraction]
    B --> C[Document comparison]
    B --> D[Passage retrieval]
    D --> E[Gemini API]
    C --> F[Review workspace]
    E --> G[Source citation validation]
    G --> F
    F --> H[(SQLite)]
```

- **Frontend:** React, JavaScript, Vite, Fluent UI React
- **Backend:** Python, FastAPI, REST APIs, PyMuPDF
- **Storage:** SQLite for local projects, original files and review history
- **AI:** Gemini via an OpenAI-compatible REST endpoint, lexical passage retrieval and validation of cited quotations
- **Deployment:** Vercel frontend and serverless API for public sample Q&A

| Capability | Hosted demo | Local application |
| --- | --- | --- |
| Public sample and review decisions | Yes | Yes |
| Document search and cited AI answers | Yes | Yes, with API key for AI |
| New projects and custom PDF uploads | — | Yes |
| Persistent project and review storage | — | Yes (SQLite) |
| Live comparison of newly uploaded documents | — | Yes |

The public app does not send an API key to the browser. Its serverless API selects passages from the bundled sample on the server; if the model is unavailable or citations cannot be verified, the app falls back to document search.

## Run locally

Requirements: Python 3.10+, Node.js 22+ and Git.

Clone the repository:

```powershell
git clone https://github.com/Abble1/TenderReview.git
cd TenderReview
```

Install the dependencies and build the frontend:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd frontend
npm ci
npm run build
cd ..
```

Start the FastAPI server:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [localhost:8000](http://localhost:8000). The API documentation is at [localhost:8000/docs](http://localhost:8000/docs).

On macOS/Linux, replace `.\.venv\Scripts\python.exe` with `.venv/bin/python`.

### Optional: enable live AI

Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey). Keep billing disabled if you only want to use the free tier.

Copy `.env.example` to `.env` in the project root. Set:

```dotenv
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODEL=gemini-3.1-flash-lite
LLM_API_KEY=your_api_key_here
LLM_MAX_BATCHES=1
```

Restart the server. Choose **AI answer** in Ask documents or **Rules + language model** when uploading PDFs. Without an API key, the rule-based review and document search still work.

Never commit `.env`. The hosted API uses `GEMINI_API_KEY` as a private Vercel production environment variable, not a frontend `VITE_` variable. Use only public or synthetic documents with free-tier model services.

### Try a fresh upload

Two synthetic practice PDFs are included in `data/try-it/`.

1. Create a project and upload `01_Original_Tender.pdf`.
2. Ask **"What is the latest bid deadline?"**
3. Upload `02_Addendum.pdf` into the same project.
4. Check the review queue and ask again. The deadline should change from January 22 to January 29, 2027.

## Testing and reproducibility

```powershell
.\.venv\Scripts\python.exe scripts/download_data.py
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
cd frontend
node --test src/documentSearch.test.js server/sample-answer.test.js
```

The test suite covers PDF validation, project persistence, duplicate detection, deadline changes, review decisions, retrieval and model citation validation. Ten manually labeled findings in the historical tender are used for regression checks, not as a general accuracy benchmark.

The original document URLs, checksums and page counts are in [data/sources.json](data/sources.json). The download script verifies the public documents against those checksums. Original sample PDFs are not committed.

## Project structure

```text
backend/           FastAPI, extraction, comparison, Q&A, SQLite
frontend/
  src/             React interface and document search
  api/             Hosted sample Q&A endpoint
  server/          Gemini request and citation validation
  public/          Sample data, source previews and demo video
data/              Dataset manifest and practice PDFs
scripts/           Dataset download and reproducibility scripts
tests/             Backend tests and labeled findings
docs/              Demo preview
```

## Limitations

TenderReview is an independent proof of concept. It extracts text from PDFs; OCR and visual engineering drawing interpretation are not implemented. Retrieval can miss relevant passages, and AI answers still need human verification. The local backend is not hardened for untrusted public uploads or multi-user production use.

Data source: [Town of Shelburne — RFPs and Tenders](https://www.shelburne.ca/town-hall/rfps-and-tenders/). No affiliation with HC Matcon, Communitech or the Town of Shelburne is implied.

Built by [Afshal Fatima](https://github.com/Abble1).

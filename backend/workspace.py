"""Local SQLite project workspace. A new upload is committed atomically with its findings."""
from __future__ import annotations
import hashlib, json, os, sqlite3, threading, uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .extraction import Document, Page, extract_pdf, MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_PAGES
from .llm import configured
from .page_view import render_page
from .qa import search_answer, llm_answer

BASE = Path(__file__).resolve().parents[1]
LOCK = threading.RLock()
STATUSES = {"pending", "action", "resolved", "dismissed"}
TRANSITIONS = {"pending": {"action", "resolved", "dismissed"}, "action": {"resolved", "pending"}, "resolved": {"pending"}, "dismissed": {"pending"}}

def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def uid():
    return uuid.uuid4().hex

def event(kind, title, at, **kwargs):
    return {"id": uid(), "kind": kind, "title": title, "at": at, **kwargs}

def new_project(name, reference="", project_id=None, at=None):
    at = at or now()
    return {"id": project_id or uid(), "name": name, "reference": reference, "created_at": at, "updated_at": at,
            "sample": False, "mode": "rules", "documents": [], "findings": [], "archived": [],
            "events": [event("created", name, at)], "metrics": {"documents": 0, "pages": 0, "findings": 0, "analysis_seconds": 0}, "llm": None}

def logical_key(finding):
    """A deadline has one logical identity even when a later addendum changes its date."""
    method = finding.get("method", "rules")
    field = finding.get("field")
    if method == "rules" and field and (finding["category"] in {"deadline", "conflict", "coverage"}):
        key = "rules:field:" + field
    else:
        key = method + ":finding:" + finding["id"]
    return hashlib.sha256(key.encode()).hexdigest()[:20]

def fingerprint(finding):
    data = {k:v for k,v in finding.items() if k not in {"id", "status"}}
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

def reconcile(project, analysis, at):
    """Retain decisions only if evidence/content is unchanged; reopen amended findings."""
    previous = {f["id"]: f for f in project["findings"]}
    retired = {f["id"]: f for f in project.get("archived", [])}
    active = []
    changes = []
    for result in analysis["findings"]:
        key = logical_key(result)
        fp = fingerprint(result)
        old = previous.pop(key, None)
        prior_archived = retired.pop(key, None)
        f = {**result, "id": key, "fingerprint": fp}
        if old and old["fingerprint"] == fp:
            f.update({k:old[k] for k in ("status", "note", "first_seen", "last_change_at", "change", "reviewed_at") if k in old})
        else:
            prior = old or prior_archived
            f.update(status="pending", note="", first_seen=prior["first_seen"] if prior else at,
                     last_change_at=at, change="updated" if prior else "new", reviewed_at=None)
            changes.append(event(f["change"], f["title"], at, finding_id=key,
                                 previous_summary=prior["summary"] if prior else None,
                                 previous_status=prior["status"] if prior else None))
        active.append(f)
    for key, old in previous.items():
        # Absent does not mean resolved: preserve old decision and record removal from the current analysis.
        retired[key] = {**old, "archived_at": at}
        changes.append(event("superseded", old["title"], at, finding_id=key, previous_status=old["status"]))
    return {**project, "updated_at": at, "mode": analysis["mode"], "documents": analysis["documents"], "findings": active,
            "archived": list(retired.values()), "events": changes + project["events"],
            "metrics": analysis["metrics"], "llm": analysis.get("llm")}

@contextmanager
def database():
    path = Path(os.getenv("TENDERREVIEW_DB", str(BASE / "data" / "workspace" / "workspace.sqlite3")))
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript("""
        CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            sha256 TEXT NOT NULL, filename TEXT NOT NULL, content BLOB NOT NULL, pages TEXT NOT NULL,
            metadata TEXT NOT NULL, uploaded_at TEXT NOT NULL, UNIQUE(project_id, sha256)
        );
    """)
    try:
        with connection:
            yield connection
    finally:
        connection.close()

def persist(db, project):
    db.execute("UPDATE projects SET payload=? WHERE id=?", (json.dumps(project, ensure_ascii=False), project["id"]))

def load(db, project_id):
    row = db.execute("SELECT payload FROM projects WHERE id=?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Project not found.")
    return json.loads(row["payload"])

def decode_doc(row):
    m = json.loads(row["metadata"])
    return Document(row["id"], row["filename"], [Page(**p) for p in json.loads(row["pages"])],
                    m["addendum"] or 0, m["kind"], m["source_url"])

class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    reference: str = Field(default="", max_length=80)

class Question(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    mode: str = "search"

class Decision(BaseModel):
    status: str
    note: str = Field(default="", max_length=1000)

def update_decision(project, finding_id, status, note, at):
    f = next((f for f in project["findings"] if f["id"] == finding_id), None)
    if not f:
        raise HTTPException(404, "Finding not found in the current review.")
    if status not in STATUSES or (status != f["status"] and status not in TRANSITIONS[f["status"]]):
        raise HTTPException(409, "Invalid review transition.")
    if status=="action" and not note.strip():
        raise HTTPException(400, "A follow-up note is required.")
    prior = f["status"]
    f.update(status=status, note=note.strip(), reviewed_at=None if status == "pending" else at)
    project["updated_at"] = at
    project["events"].insert(0, event("decision", f["title"], at, finding_id=finding_id, status=status, previous_status=prior, note=note.strip()))
    return project

def upload_documents(project_id, uploads, mode, analyze):
    """No mutation until all input is validated and comparison has succeeded."""
    if mode not in ("rules", "hybrid"):
        raise HTTPException(400, "Unknown review method.")
    if mode == "hybrid" and not configured():
        raise HTTPException(409, "Model API is not configured.")
    with LOCK, database() as db:
        project = load(db, project_id)
        rows = db.execute("SELECT id,filename,sha256,length(content) AS bytes,pages,metadata,uploaded_at FROM documents WHERE project_id=? ORDER BY rowid", (project_id,)).fetchall()
        docs = [decode_doc(row) for row in rows]
        seen = {row["sha256"] for row in rows}
        duplicates, additions = [], []
        total_bytes = sum(row["bytes"] for row in rows)
        total_pages = sum(len(d.pages) for d in docs)
        at = now()
        for filename, content in uploads:
            filename = Path(filename.replace("\\", "/")).name[:200] or "document.pdf"
            digest = hashlib.sha256(content).hexdigest()
            if digest in seen:
                duplicates.append(filename)
                continue
            if len(docs) >= MAX_FILES or total_bytes + len(content) > MAX_TOTAL_BYTES:
                raise HTTPException(400, "Project limit: 20 PDFs, 80 MB in total.")
            doc_id = uid()
            file_url = f"/api/projects/{project_id}/documents/{doc_id}/pdf"
            try:
                doc = extract_pdf(content, filename, doc_id, file_url, MAX_PAGES-total_pages)
            except (ValueError, RuntimeError):
                raise HTTPException(400, f"Unable to process {filename}: invalid, encrypted or over the page limit.")
            total_bytes += len(content)
            total_pages += len(doc.pages)
            seen.add(digest)
            docs.append(doc)
            meta = {**doc.metadata(), "uploaded_at": at, "sha256": digest}
            additions.append((doc, content, meta))
        if not additions:
            return {"project": project, "added": 0, "duplicates": duplicates, "new": 0, "updated": 0}
        # Analyze the complete supplied package, including all previously uploaded documents.
        try:
            result = analyze(docs, mode, project["name"])
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        # Preserve metadata from earlier uploads.
        meta_by_id = {r["id"]: json.loads(r["metadata"]) for r in rows}
        meta_by_id.update({d.id:m for d,_,m in additions})
        result["documents"] = [meta_by_id[d.id] for d in docs]
        for doc, content, meta in additions:
            db.execute("INSERT INTO documents VALUES (?,?,?,?,?,?,?,?)",
                       (doc.id, project_id, meta["sha256"], doc.filename, content, json.dumps([vars(p) for p in doc.pages]), json.dumps(meta), at))
        old_event_count = len(project["events"])
        for doc,_,meta in additions:
            project["events"].insert(0,event("uploaded",doc.filename,at,document_id=doc.id))
        project = reconcile(project, result, at)
        new_events = project["events"][:len(project["events"])-old_event_count]
        persist(db,project)
        return {"project":project,"added":len(additions),"duplicates":duplicates,
                "new":sum(e["kind"]=="new" for e in new_events),"updated":sum(e["kind"]=="updated" for e in new_events)}

def build_router(analyze):
    router=APIRouter(prefix="/api/projects",tags=["Projects"])

    @router.get("")
    def list_projects():
        with LOCK, database() as db:
            return [json.loads(r["payload"]) for r in db.execute("SELECT payload FROM projects ORDER BY rowid DESC")]

    @router.post("",status_code=201)
    def create_project(body: ProjectCreate):
        if not body.name.strip():
            raise HTTPException(400,"Project name is required.")
        project=new_project(body.name.strip(),body.reference.strip())
        with LOCK,database() as db:
            db.execute("INSERT INTO projects VALUES (?,?)",(project["id"],json.dumps(project)))
        return project

    @router.get("/{project_id}")
    def get_project(project_id: str):
        with LOCK,database() as db:
            return load(db,project_id)

    @router.post("/{project_id}/documents")
    async def add_documents(project_id: str,files:list[UploadFile]=File(...),mode:str=Form("rules")):
        if not 1 <= len(files) <= MAX_FILES:
            raise HTTPException(400,"Upload 1–20 PDFs.")
        uploads=[]
        total=0
        try:
            for file in files:
                content=await file.read(MAX_FILE_BYTES+1)
                total+=len(content)
                if len(content)>MAX_FILE_BYTES or total>MAX_TOTAL_BYTES:
                    raise HTTPException(400,"File or package size exceeds the upload limit.")
                uploads.append((file.filename or "document.pdf",content))
        finally:
            for file in files:
                await file.close()
        return await run_in_threadpool(upload_documents,project_id,uploads,mode,analyze)

    @router.post("/{project_id}/ask")
    def ask(project_id: str, body: Question):
        question=body.question.strip()
        if not question or body.mode not in ("search","ai"):
            raise HTTPException(400,"Enter a question and a valid answer method.")
        if body.mode=="ai" and not configured():
            raise HTTPException(409,"Model API is not configured.")
        with LOCK,database() as db:
            project=load(db,project_id)
            rows=db.execute("SELECT id,filename,pages,metadata FROM documents WHERE project_id=? ORDER BY rowid",(project_id,)).fetchall()
            pages=[p for row in rows for p in decode_doc(row).pages]
        if body.mode=="ai":
            return llm_answer(question,pages,project["findings"])
        return search_answer(question,pages,project["findings"])

    @router.patch("/{project_id}/findings/{finding_id}")
    def decide(project_id:str,finding_id:str,body:Decision):
        with LOCK,database() as db:
            project=load(db,project_id)
            update_decision(project,finding_id,body.status,body.note,now())
            persist(db,project)
            return project

    @router.get("/{project_id}/documents/{document_id}/pages/{page_number}")
    def page_text(project_id:str,document_id:str,page_number:int):
        with LOCK,database() as db:
            row=db.execute("SELECT filename,pages FROM documents WHERE project_id=? AND id=?",(project_id,document_id)).fetchone()
            if row is None:raise HTTPException(404,"Document not found.")
            pages=json.loads(row["pages"])
        if not 1<=page_number<=len(pages):raise HTTPException(404,"Page not found.")
        return {"filename":row["filename"],"page":page_number,"text":pages[page_number-1]["text"],
                "preview":f"/api/projects/{project_id}/documents/{document_id}/pages/{page_number}/preview"}

    @router.get("/{project_id}/documents/{document_id}/pages/{page_number}/preview")
    def page_preview(project_id:str,document_id:str,page_number:int):
        with LOCK,database() as db:
            row=db.execute("SELECT content FROM documents WHERE project_id=? AND id=?",(project_id,document_id)).fetchone()
            if row is None:raise HTTPException(404,"Document not found.")
            content=row["content"]
        try: data=render_page(content,page_number)
        except (ValueError,RuntimeError):raise HTTPException(404,"Page preview not available.")
        return Response(data,media_type="image/jpeg",headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"})

    @router.get("/{project_id}/documents/{document_id}/pdf")
    def original(project_id:str,document_id:str):
        with LOCK,database() as db:
            row=db.execute("SELECT filename,content FROM documents WHERE project_id=? AND id=?",(project_id,document_id)).fetchone()
            if row is None:
                raise HTTPException(404,"Document not found.")
            return Response(row["content"],media_type="application/pdf",headers={"Content-Disposition":"inline; filename*=UTF-8''"+quote(row["filename"]),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"})

    return router

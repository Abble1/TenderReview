"""FastAPI: stateless review API and local SQLite project workflow."""
from pathlib import Path
import json,time,os
from functools import lru_cache
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from dotenv import load_dotenv
from .extraction import extract_pdf, MAX_FILES,MAX_FILE_BYTES,MAX_TOTAL_BYTES,MAX_PAGES
from .analysis import collect_rules
from .llm import configured,analyze_llm
BASE=Path(__file__).resolve().parents[1]
load_dotenv(BASE/".env")
app=FastAPI(title="TenderReview",version="2.0.0",description="Independent historical tender-review prototype. Human verification required.")

@lru_cache(maxsize=1)
def sample_docs():
    manifest=json.loads((BASE/"data/sources.json").read_text(encoding="utf8"))
    return [extract_pdf((BASE/"data/raw"/d["filename"]).read_bytes(),d["filename"],d["id"],d["url"]) for d in manifest["documents"]]

def run_analysis(docs,mode="rules",project="Uploaded tender"):
    start=time.perf_counter()
    findings=collect_rules(docs);meta=None
    if mode=="hybrid":
        ai,meta=analyze_llm(docs); findings.extend(ai)
    return {"project":project,"mode":mode,"documents":[d.metadata() for d in docs],"findings":findings,
            "metrics":{"documents":len(docs),"pages":sum(len(d.pages) for d in docs),"findings":len(findings),"text_pages":sum(bool(p.text) for d in docs for p in d.pages),"analysis_seconds":round(time.perf_counter()-start,3)},
            "llm":meta,"notice":"Draft findings only. Verify against the complete tender and original drawings. No engineering or bid approval."}

@app.get("/api/health")
def health(): return {"status":"ok","llm_configured":configured()}

@app.get("/api/sample")
def sample(mode:str="rules"):
    if mode not in ("rules","hybrid"):raise HTTPException(400,"Unknown analysis mode.")
    if mode=="hybrid" and not configured():raise HTTPException(409,"LLM is not configured on the server.")
    try: return run_analysis(sample_docs(),mode,"Shelburne • Well 1 Upgrades")
    except FileNotFoundError: raise HTTPException(503,"Run python scripts/download_data.py to obtain the sample.")
    except ValueError as e: raise HTTPException(400,str(e))

@app.post("/api/analyze")
async def analyze(files:list[UploadFile]=File(...),mode:str=Form("rules")):
    if mode not in ("rules","hybrid"):raise HTTPException(400,"Unknown analysis mode.")
    if mode=="hybrid" and not configured():raise HTTPException(409,"LLM is not configured on the server.")
    if not 1<=len(files)<=MAX_FILES:raise HTTPException(400,"Upload 1–20 PDFs.")
    total=0; pages=0; docs=[]
    for index,f in enumerate(files):
        try:
            data=await f.read(MAX_FILE_BYTES+1);total+=len(data)
            if total>MAX_TOTAL_BYTES:raise ValueError("Package exceeds 80 MB.")
            d=await run_in_threadpool(extract_pdf,data,f.filename or "document.pdf",f"upload_{index+1}",None,MAX_PAGES-pages)
            pages+=len(d.pages); docs.append(d)
        except (RuntimeError,ValueError):raise HTTPException(400,f"Unable to process {f.filename or 'PDF'}: invalid, encrypted or above limits.")
        finally:await f.close()
    return await run_in_threadpool(run_analysis,docs,mode)

from .workspace import build_router
app.include_router(build_router(run_analysis))

DIST=BASE/"frontend/dist"
if (DIST/"assets").is_dir(): app.mount("/assets",StaticFiles(directory=DIST/"assets"),name="assets")
if (DIST/"sample-pages").is_dir(): app.mount("/sample-pages",StaticFiles(directory=DIST/"sample-pages"),name="sample-pages")
@app.get("/sample-results.json")
def sample_snapshot():
    path=DIST/"sample-results.json"
    if not path.is_file():path=BASE/"frontend/public/sample-results.json"
    if not path.is_file():raise HTTPException(404,"Sample analysis not built.")
    return FileResponse(path,media_type="application/json")

@app.get("/sample-stages.json")
def sample_stages():
    path=DIST/"sample-stages.json"
    if not path.is_file(): raise HTTPException(404,"Sample workflow not built.")
    return FileResponse(path,media_type="application/json")

@app.get("/sample-corpus.json")
def sample_corpus():
    path=DIST/"sample-corpus.json"
    if not path.is_file(): path=BASE/"frontend/public/sample-corpus.json"
    if not path.is_file(): raise HTTPException(404,"Sample search index not built.")
    return FileResponse(path,media_type="application/json")

@app.get("/api/sample-ask")
def sample_ai_status():
    return {"configured": configured()}

@app.post("/api/sample-ask")
def ask_sample(payload:dict):
    from .extraction import Page
    from .qa import llm_answer, search_answer
    q=payload.get("question")
    stage=payload.get("stage")
    if not isinstance(q,str) or not q.strip() or len(q)>600 or type(stage) is not int or stage not in (0,1,2):
        raise HTTPException(400,"Provide a question and a valid sample stage.")
    try:
        stages=json.loads((DIST/"sample-stages.json").read_text(encoding="utf8"))
        corpus=json.loads((DIST/"sample-corpus.json").read_text(encoding="utf8"))
    except FileNotFoundError:
        raise HTTPException(503,"Build the frontend first.")
    project=stages[stage]
    ids={d["id"] for d in project["documents"]}
    pages=[Page(p["document"],p["page"],p["text"],p["addendum"]) for p in corpus if p["document"] in ids]
    return (llm_answer if configured() else search_answer)(q.strip(),pages,project["findings"])

@app.get("/demo.mp4")
def demo_video():
    path=DIST/"demo.mp4"
    if not path.is_file(): raise HTTPException(404,"Demo video not built.")
    return FileResponse(path,media_type="video/mp4")

@app.get("/demo.webm")
def demo_webm():
    return FileResponse(DIST/"demo.webm",media_type="video/webm")

@app.get("/demo-poster.jpg")
def demo_poster():
    path=DIST/"demo-poster.jpg"
    if not path.is_file(): raise HTTPException(404,"Demo poster not built.")
    return FileResponse(path,media_type="image/jpeg")

@app.get("/")
def home():
    if (DIST/"index.html").is_file():return FileResponse(DIST/"index.html")
    return {"message":"Build the frontend first: cd frontend && npm install && npm run build. API docs: /docs"}

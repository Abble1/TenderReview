"""Extract public sample text once for browser-only document search."""
from pathlib import Path
import sys,json
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from backend.main import sample_docs
out=ROOT/"frontend/public/sample-corpus.json"
previews=ROOT/"frontend/public/sample-pages"
pages=[{"document":p.doc_id,"page":p.page,"addendum":p.addendum,"text":p.text,
        "preview":f"/sample-pages/{p.doc_id}-{p.page}.jpg" if (previews/f"{p.doc_id}-{p.page}.jpg").exists() else None}
       for d in sample_docs() for p in d.pages]
out.write_text(json.dumps(pages,ensure_ascii=False,separators=(",",":")),encoding="utf8")
print(f"{len(pages)} physical pages indexed ({out.stat().st_size:,} bytes).")

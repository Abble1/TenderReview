"""Create text and read-only page previews only for pages cited in the saved sample."""
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from backend.main import sample_docs
from backend.page_view import render_page
stages=json.loads((ROOT/"frontend/public/sample-stages.json").read_text())
pages={(e["document"],e["page"]) for p in stages for f in p["findings"] for e in f["evidence"]}
docs={d.id:d for d in sample_docs()}
out=ROOT/"frontend/public/sample-pages";out.mkdir(exist_ok=True)
for doc_id,number in sorted(pages):
    doc=docs[doc_id];name=f"{doc_id}-{number}"
    text=doc.pages[number-1].text
    image=render_page((ROOT/"data/raw"/doc.filename).read_bytes(),number)
    (out/f"{name}.jpg").write_bytes(image)
    (out/f"{name}.json").write_text(json.dumps({"filename":doc.filename,"page":number,"text":text,"preview":f"/sample-pages/{name}.jpg"},ensure_ascii=False),encoding="utf8")
print(f"Built {len(pages)} cited public pages.")

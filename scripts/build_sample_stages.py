"""Build the static demo from verified public PDFs. Run download_data.py first."""
import copy
import json
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from backend.main import sample_docs,run_analysis
from backend.workspace import new_project,reconcile,event

docs=sample_docs()
initial={"rfp","drawings","addendum_02","addendum_03"}
groups=[initial,initial|{"addendum_04"},{d.id for d in docs}]
project=new_project("Well 1 Upgrades","M20051",project_id="demo",at="Sample")
project["sample"]=True
stages=[]
for n,ids in enumerate(groups):
    selected=[d for d in docs if d.id in ids]
    result=run_analysis(selected,"rules",project["name"])
    oldids={d["id"] for d in project["documents"]}
    for d in result["documents"]:
        if d["id"] not in oldids:
            project["events"].insert(0,event("uploaded",d["filename"],"Sample",document_id=d["id"]))
    project=reconcile(project,result,"Sample")
    project["stage"]=n
    stages.append(copy.deepcopy(project))
    print(f"Stage {n}: {len(project['documents'])} documents, {len(project['findings'])} findings")
(ROOT/"frontend/public/sample-stages.json").write_text(json.dumps(stages,ensure_ascii=False,indent=2),encoding="utf8")

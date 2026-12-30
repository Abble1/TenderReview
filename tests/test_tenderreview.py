import json,os,unittest
from pathlib import Path
from unittest.mock import patch
import pymupdf,httpx
from fastapi.testclient import TestClient
from backend.main import app,sample_docs,run_analysis
from backend.extraction import extract_pdf,normalize
from backend.llm import analyze_llm,validate_output

ROOT=Path(__file__).resolve().parents[1]
TEST_DATA=json.loads((ROOT/"tests/ground_truth.json").read_text())

def pdf(text):
    with pymupdf.open() as d:
        p=d.new_page();p.insert_textbox(pymupdf.Rect(35,35,560,780),text,fontsize=11)
        return d.tobytes()

class ReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.docs=sample_docs()
        cls.result=run_analysis(cls.docs)
        cls.fs=cls.result["findings"]
    def field(self,key):
        return [f for f in self.fs if f.get("field")==key]
    def test_dataset_counts(self):
        self.assertEqual(self.result["metrics"]["pages"],672)
        self.assertEqual(len(self.docs),9)
    def test_ground_truth_10_cases(self):
        tests=[
            ("T01",lambda: self.field("electronic_bid_deadline")[0]["current"]=="2026-02-12" and [h["date"] for h in self.field("electronic_bid_deadline")[0]["history"]]==["2026-01-29","2026-02-12"]),
            ("T02",lambda: [h["date"] for h in self.field("hard_copy_pricing_deadline")[0]["history"]]==["2026-02-02","2026-02-16","2026-02-17"]),
            ("T03",lambda: [h["date"] for h in self.field("question_deadline")[0]["history"]]==["2026-01-22","2026-02-05"]),
            ("T04",lambda: "no geotechnical report" in self.field("geotechnical_report")[0]["summary"].lower()),
            ("T05",lambda: any(set(f.get("drawing_ids",[]))=={"C5.1","W1.2","W2.1","W2.2"} for f in self.field("revised_drawing_ids"))),
            ("T06",lambda: [h["date"] for h in self.field("substantial_completion")[0]["history"]]==["2026-07-31","2026-08-31"]),
            ("T07",lambda: "paid for by the Owner" in self.field("building_permit_payment")[0]["summary"]),
            ("T08",lambda: any("Detail 2" in f["summary"] and "Detail 5" in f["summary"] and "E1.1" in f["summary"] for f in self.field("drawing_reference_override"))),
            ("T09",lambda: any("will not be relocated" in f["summary"] for f in self.field("resolved_drawing_conflict"))),
            ("T10",lambda: any("B2 c)" in f["summary"] for f in self.field("duplicate_bid_item"))),
        ]
        for id,check in tests:
            with self.subTest(case=id):self.assertTrue(check())
    def test_evidence_verbatim(self):
        pages={(p.doc_id,p.page):p.text for d in self.docs for p in d.pages}
        for f in self.fs:
            self.assertTrue(f["evidence"])
            for e in f["evidence"]:self.assertIn(normalize(e["quote"]),pages[(e["document"],e["page"])])
    def test_gap_not_invented(self):
        self.assertIn("unverified",self.field("addendum_gap")[0]["summary"])
    def test_unseen_synthetic_upload(self):
        base=pdf("REQUEST FOR TENDER\nClosing Date: March 8, 2027 at 3:00 p.m.")
        amended=pdf("ADDENDUM No. 1\nGENERAL INSTRUCTIONS\nBidders are advised that the Closing Date has been extended until: March 15, 2027 at 3:00 p.m.")
        with TestClient(app) as client:
            r=client.post("/api/analyze",files=[("files",("Tender.pdf",base,"application/pdf")),("files",("Change.pdf",amended,"application/pdf"))],data={"mode":"rules"})
            self.assertEqual(r.status_code,200,r.text)
            f=next(f for f in r.json()["findings"] if f.get("field")=="electronic_bid_deadline")
            self.assertEqual(f["current"],"2027-03-15")
            self.assertEqual(r.json()["metrics"]["pages"],2)
    def test_invalid_pdf(self):
        with TestClient(app) as client:
            r=client.post("/api/analyze",files=[("files",("bad.pdf",b"not a pdf","application/pdf"))])
            self.assertEqual(r.status_code,400)
    def test_sample_api_and_snapshot(self):
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/sample").json()["metrics"]["pages"],672)
            self.assertEqual(client.get("/sample-results.json").status_code,200)
    def test_llm_contract_mock(self):
        doc=extract_pdf(pdf("ADDENDUM No. 1\nGENERAL INSTRUCTIONS\nClosing Date has been extended until: March 15, 2027 at 3:00 p.m."),"add.pdf","add")
        def handler(req):
            self.assertEqual(req.url.path,"/v1/chat/completions")
            self.assertEqual(req.headers["authorization"],"Bearer fake-test")
            body=json.loads(req.content);self.assertEqual(body["model"],"test-model")
            item={"category":"deadline","title":"Updated deadline","summary":"Date moved to March 15.","evidence":[{"document":"add","page":1,"quote":"March 15, 2027 at 3:00 p.m."}]}
            bad={**item,"title":"Invalid evidence","evidence":[{"document":"add","page":99,"quote":"Invented excerpt from missing page"}]}
            return httpx.Response(200,json={"choices":[{"message":{"content":json.dumps({"findings":[item,bad]})}}]})
        with patch.dict(os.environ,{"LLM_API_KEY":"fake-test","LLM_MODEL":"test-model","LLM_BASE_URL":"https://example.test/v1"},clear=False):
            fs,meta=analyze_llm([doc],transport=httpx.MockTransport(handler))
        self.assertEqual(len(fs),1);self.assertEqual(meta["rejected_findings"],1);self.assertEqual(fs[0]["method"],"llm")
    def test_llm_disabled_without_model(self):
        with patch.dict(os.environ,{"LLM_API_KEY":"","OPENAI_API_KEY":"","LLM_MODEL":""},clear=False):
            with TestClient(app) as client:self.assertEqual(client.get("/api/sample?mode=hybrid").status_code,409)

if __name__=="__main__": unittest.main()

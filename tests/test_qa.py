import json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.extraction import Page
from backend.main import app
from backend.qa import search_answer,llm_answer
from test_tenderreview import pdf

class DocumentQuestionTests(unittest.TestCase):
 def setUp(self):
    self.temp=tempfile.TemporaryDirectory()
    self.env=patch.dict(os.environ,{"TENDERREVIEW_DB":str(Path(self.temp.name)/"qa.sqlite3"),"LLM_API_KEY":"","OPENAI_API_KEY":"","LLM_MODEL":""})
    self.env.start();self.c=TestClient(app)
    self.id=self.c.post('/api/projects',json={'name':'Project A'}).json()['id']
 def tearDown(self):
    self.c.close();self.env.stop();self.temp.cleanup()
 def upload(self,name,text,id=None):
    r=self.c.post(f'/api/projects/{id or self.id}/documents',files=[('files',(name,pdf(text),'application/pdf'))])
    self.assertEqual(r.status_code,200,r.text)
    return r.json()['project']
 def ask(self,q,id=None,mode='search'):
    return self.c.post(f'/api/projects/{id or self.id}/ask',json={'question':q,'mode':mode})
 def test_answers_update_with_new_addendum(self):
    self.upload('Tender.pdf','REQUEST FOR TENDER\nClosing Date: March 8, 2027 at 3:00 p.m.')
    before=self.ask('What is the latest bid deadline?').json()
    self.assertEqual(before['kind'],'fact')
    self.assertIn('2027-03-08',before['answer'])
    self.upload('Addendum.pdf','ADDENDUM No. 1\nGENERAL INSTRUCTIONS\nClosing Date has been extended until: March 15, 2027 at 3:00 p.m.')
    after=self.ask('What is the latest bid deadline?').json()
    self.assertEqual(after['kind'],'fact')
    self.assertIn('2027-03-15',after['answer'])
    self.assertIn('2027-03-15',self.ask('bid due?').json()['answer'])
    self.assertEqual(len(after['sources']),2)
    for e in after['sources']:
        page=self.c.get(f'/api/projects/{self.id}/documents/{e["document"]}/pages/{e["page"]}').json()
        self.assertIn(e['quote'],page['text'])
 def test_searches_text_not_just_findings_and_project_isolation(self):
    self.upload('A.pdf','Site safety requirements. Temporary fencing must be installed around the excavation.')
    other=self.c.post('/api/projects',json={'name':'Other'}).json()['id']
    self.upload('B.pdf','The unique zebra permit is required.',other)
    result=self.ask('temporary fencing').json()
    self.assertEqual(result['kind'],'search')
    self.assertIn('Temporary fencing',result['sources'][0]['quote'])
    self.assertEqual(self.ask('zebra permit').json()['kind'],'not_found')
    self.assertEqual(self.ask('zebra permit',other).json()['kind'],'search')
 def test_empty_project_and_ai_not_configured(self):
    self.assertEqual(self.ask('deadline').json()['kind'],'not_found')
    self.assertEqual(self.ask('deadline',mode='ai').status_code,409)
    self.assertEqual(self.ask('   ').status_code,400)
 def test_mocked_model_citations_are_verified(self):
    pages=[Page('doc',1,'Temporary fencing must be installed around the excavation.',0)]
    question='temporary fencing'
    with patch.dict(os.environ,{'LLM_API_KEY':'test','LLM_MODEL':'test','LLM_BASE_URL':'https://example.invalid/v1'}):
        def response(quote):
            return httpx.MockTransport(lambda req:httpx.Response(200,json={'choices':[{'message':{'content':json.dumps({'answer':'Fencing is required [1].','sources':[{'id':1,'quote':quote}]})}}]}))
        a=llm_answer(question,pages,[],response(pages[0].text))
        self.assertEqual(a['kind'],'ai')
        self.assertEqual(a['sources'][0]['quote'],pages[0].text)
        b=llm_answer(question,pages,[],response('Invented citation not in the document.'))
        self.assertEqual(b['kind'],'search');self.assertIn('warning',b)

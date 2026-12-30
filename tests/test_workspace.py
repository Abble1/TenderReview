import os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.main import app
from test_tenderreview import pdf

BASE=pdf("REQUEST FOR TENDER\nClosing Date: March 8, 2027 at 3:00 p.m.\nQuestions will be accepted until March 2, 2027 at 9:00 a.m.")
ADD=pdf("ADDENDUM No. 1\nGENERAL INSTRUCTIONS\nBidders are advised that the Closing Date has been extended until: March 15, 2027 at 3:00 p.m.")
class WorkspaceTests(unittest.TestCase):
 def setUp(self):
    self.tmp=tempfile.TemporaryDirectory()
    self.env=patch.dict(os.environ,{"TENDERREVIEW_DB":str(Path(self.tmp.name)/"test.sqlite3")})
    self.env.start()
    self.c=TestClient(app)
    r=self.c.post('/api/projects',json={'name':'Test tender','reference':'TEST-1'})
    self.assertEqual(r.status_code,201,r.text)
    self.p=r.json()['id']
 def tearDown(self):
    self.c.close();self.env.stop();self.tmp.cleanup()
 def upload(self,name,content,p=None):
    return self.c.post(f'/api/projects/{p or self.p}/documents',files=[('files',(name,content,'application/pdf'))],data={'mode':'rules'})
 def decision(self,f,status,note=''):
    return self.c.patch(f'/api/projects/{self.p}/findings/{f}',json={'status':status,'note':note})
 def get(self):
    return self.c.get('/api/projects/'+self.p).json()
 def test_incremental_revision_and_unchanged_decisions(self):
    r=self.upload('Original.pdf',BASE);self.assertEqual(r.status_code,200,r.text)
    fs=r.json()['project']['findings']
    bid=next(f for f in fs if f.get('field')=='electronic_bid_deadline')
    question=next(f for f in fs if f.get('field')=='question_deadline')
    self.assertEqual(bid['current'],'2027-03-08')
    self.assertEqual(self.decision(bid['id'],'action','Update estimate schedule').status_code,200)
    self.assertEqual(self.decision(question['id'],'resolved').status_code,200)
    r=self.upload('Addendum.pdf',ADD);self.assertEqual(r.status_code,200,r.text)
    self.assertEqual(r.json()['updated'],1)
    p=self.get();bid2=next(f for f in p['findings'] if f['id']==bid['id'])
    self.assertEqual(bid2['current'],'2027-03-15')
    self.assertEqual(bid2['status'],'pending');self.assertEqual(bid2['change'],'updated')
    self.assertEqual(next(f for f in p['findings'] if f['id']==question['id'])['status'],'resolved')
    self.assertEqual(len(bid2['evidence']),2)
    self.assertTrue(any(e['kind']=='updated' and e['previous_status']=='action' for e in p['events']))
    self.assertTrue(any(e.get('note')=='Update estimate schedule' for e in p['events']))
 def test_storage_pdf_duplicate_and_project_isolation(self):
    r=self.upload('Original.pdf',BASE);p=r.json()['project'];d=p['documents'][0]
    self.assertEqual(self.c.get(d['source_url']).content,BASE)
    another=self.c.post('/api/projects',json={'name':'Other'}).json()['id']
    self.assertEqual(self.c.get(d['source_url'].replace(self.p,another)).status_code,404)
    r=self.upload('Different filename.pdf',BASE)
    self.assertEqual(r.json()['added'],0);self.assertEqual(len(r.json()['duplicates']),1)
    self.assertEqual(len(self.get()['documents']),1)
    with TestClient(app) as new_client:
       self.assertEqual(len(new_client.get('/api/projects').json()),2)
       self.assertEqual(new_client.get('/api/projects/'+self.p).json()['documents'][0]['id'],d['id'])
 def test_page_context_preview_and_project_isolation(self):
    r=self.upload('Original.pdf',BASE);p=r.json()['project'];d=p['documents'][0]
    path=f"/api/projects/{self.p}/documents/{d['id']}/pages/1"
    res=self.c.get(path);self.assertEqual(res.status_code,200)
    text=res.json()['text']
    f=next(f for f in p['findings'] if f.get('field')=='electronic_bid_deadline')
    self.assertIn(f['evidence'][0]['quote'],text)
    self.assertIn('Questions will be accepted',text)
    preview=self.c.get(res.json()['preview'])
    self.assertEqual(preview.status_code,200);self.assertEqual(preview.headers['content-type'],'image/jpeg')
    self.assertEqual(preview.content[:2],b'\xff\xd8')
    for suffix in ('/0','/2','/2/preview'):
       self.assertEqual(self.c.get(path.rsplit('/',1)[0]+suffix).status_code,404)
    another=self.c.post('/api/projects',json={'name':'Other'}).json()['id']
    self.assertEqual(self.c.get(path.replace(self.p,another)).status_code,404)
    self.assertEqual(self.c.get((path+'/preview').replace(self.p,another)).status_code,404)
 def test_static_sample_source_contexts(self):
    stages=self.c.get('/sample-stages.json').json()
    for stage in stages:
       for f in stage['findings']:
          for e in f['evidence']:
             url=f"/sample-pages/{e['document']}-{e['page']}.json"
             r=self.c.get(url);self.assertEqual(r.status_code,200,url)
             page=r.json();self.assertIn(e['quote'],page['text'])
             self.assertEqual(page['page'],e['page'])
             preview=self.c.get(page['preview']);self.assertEqual(preview.status_code,200)
             self.assertEqual(preview.content[:2],b'\xff\xd8')
 def test_invalid_batch_is_atomic(self):
    r=self.c.post(f'/api/projects/{self.p}/documents',files=[('files',('Original.pdf',BASE,'application/pdf')),('files',('invalid.pdf',b'bad','application/pdf'))])
    self.assertEqual(r.status_code,400);self.assertEqual(self.get()['documents'],[])
 def test_action_requires_note_and_transitions(self):
    f=self.upload('Original.pdf',BASE).json()['project']['findings'][0]['id']
    self.assertEqual(self.decision(f,'action').status_code,400)
    self.assertEqual(self.decision(f,'action','Follow up').status_code,200)
    self.assertEqual(self.decision(f,'dismissed').status_code,409)
    self.assertEqual(self.decision(f,'resolved','Done').status_code,200)
    self.assertEqual(self.decision(f,'pending').status_code,200)
    self.assertEqual(next(x for x in self.get()['findings'] if x['id']==f)['status'],'pending')
 def test_static_sample_has_real_stages(self):
    r=self.c.get('/sample-stages.json');self.assertEqual(r.status_code,200)
    stages=r.json();self.assertEqual([p['metrics']['pages'] for p in stages],[607,621,672])
    a,b=stages[:2]
    old=next(f for f in a['findings'] if f.get('field')=='electronic_bid_deadline')
    new=next(f for f in b['findings'] if f.get('field')=='electronic_bid_deadline')
    self.assertEqual(old['id'],new['id']);self.assertEqual(old['current'],'2026-01-29');self.assertEqual(new['current'],'2026-02-12')
    self.assertEqual(new['change'],'updated')

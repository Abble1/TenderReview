import React,{useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {FluentProvider,webLightTheme,Button,Select,Input,Textarea} from '@fluentui/react-components'
import {
  ScanLine, LayoutDashboard, FolderOpen, UploadCloud, ClipboardCheck, PlayCircle, Plus,
  ChevronRight, ChevronLeft, ArrowRight, ArrowUpRight, ExternalLink, FileText, FileStack,
  Search, Download, Check, X, Clock, Layers, AlertCircle, Menu, RefreshCw, ShieldCheck, History, HardHat, MessageSquare, Send, ArrowDown
} from 'lucide-react'
import './styles.css'
import {searchSample} from './documentSearch.js'

const appTheme={...webLightTheme,fontFamilyBase:'Arial, Helvetica, sans-serif',colorBrandBackground:'#315e9e',colorBrandBackgroundHover:'#285286',colorBrandBackgroundPressed:'#234779'}
function ActionButton({className='',appearance='secondary',...props}){
  return <Button className={'control-button '+className} appearance={appearance} {...props}/>
}
const tabs=[
  ['dashboard','Dashboard',LayoutDashboard],['projects','Projects',FolderOpen],
  ['upload','Upload',UploadCloud],['queue','Review queue',ClipboardCheck],['ask','Ask documents',MessageSquare],['demo','Demo',PlayCircle]
]
const categoryNames={deadline:'Deadline',missing:'Missing information',conflict:'Possible conflict',coverage:'Package coverage',pricing:'Pricing revision',drawings:'Drawing revision',revision:'Document update',clarification:'Clarification'}
const statuses={pending:'Needs review',action:'Action required',resolved:'Resolved',dismissed:'Dismissed'}
const importance={deadline:0,missing:1,conflict:2,coverage:3,pricing:4,drawings:5,revision:6,clarification:7}
const statusOrder={action:0,pending:1,resolved:2,dismissed:3}
const eventLabels={created:'Project created',uploaded:'Uploaded',new:'New finding',updated:'Finding changed',superseded:'No longer detected',decision:'Decision'}
const isOpen=f=>f.status==='pending'||f.status==='action'
const clone=value=>JSON.parse(JSON.stringify(value))
const stamp=()=>new Date().toISOString()
const parseDate=value=>value&&value!=='Sample'?new Date(value):null
const timeText=value=>{const date=parseDate(value);return date&&!Number.isNaN(+date)?date.toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Sample'}
const dateText=value=>value?new Date(value+'T12:00:00').toLocaleDateString('en-CA',{month:'short',day:'numeric',year:'numeric'}):'—'
const csvCell=x=>'"'+String(x??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"'
const sortFindings=(a,b)=>(statusOrder[a.status]-statusOrder[b.status])||((b.change==='updated')-(a.change==='updated'))||((importance[a.category]??9)-(importance[b.category]??9))||a.title.localeCompare(b.title)
function saveFile(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200)
}
async function fetchJSON(url,options){
  const res=await fetch(url,options)
  if(!res.ok){let detail;try{detail=(await res.json()).detail}catch{}throw Error(typeof detail==='string'?detail:'Request failed. Check the local server.')}
  return res.json()
}
const jsonRequest=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const CategoryIcon=({category})=>{
  const Icon=category==='deadline'?Clock:category==='drawings'?Layers:['missing','coverage','conflict'].includes(category)?AlertCircle:FileText
  return <span className={'category-icon '+category}><Icon size={18}/></span>
}
const Status=({status})=><span className={'status '+status}>{statuses[status]}</span>
function Empty({children,Icon=ClipboardCheck}){return <div className="empty"><Icon size={27}/><p>{children}</p></div>}
function EventRow({event,onClick}){
  const I=event.kind==='uploaded'?FileText:event.kind==='decision'?ClipboardCheck:event.kind==='created'?FolderOpen:History
  return <button className="event-row" onClick={onClick} disabled={!onClick}><I size={17}/><span><b>{event.title}</b><span>{event.kind==='decision'?(statuses[event.status]||'Reopened'):eventLabels[event.kind]||event.kind}</span>{event.note&&<span className="event-note">{event.note}</span>}</span><time>{timeText(event.at)}</time>{onClick&&<ChevronRight size={15}/>}</button>
}

function PagePreview({source,onClose}){
  const dialog=useRef(null),[zoom,setZoom]=useState(false),[failed,setFailed]=useState(false)
  useEffect(()=>{dialog.current?.showModal()},[])
  return <dialog className="page-dialog" ref={dialog} onCancel={onClose} onClick={e=>{if(e.target===dialog.current)onClose()}} aria-label="Source page preview">
    <div className="preview-toolbar"><div className="preview-title"><FileText size={19}/><span><b>{source.filename}</b><small>Page {source.page}</small></span></div><div className="actions">
      <ActionButton appearance="secondary" onClick={()=>setZoom(v=>!v)}>{zoom?'Fit page':'Zoom in'}</ActionButton>
      {source.sourceUrl&&<a className="btn secondary" href={source.sourceUrl+'#page='+source.page} target="_blank" rel="noreferrer">Open PDF <ExternalLink size={14}/></a>}
      <button className="icon-btn" onClick={onClose} aria-label="Close page preview"><X size={22}/></button>
    </div></div>
    <div className={'preview-canvas '+(zoom?'zoomed':'')}>{failed?<p className="empty-text">Page preview unavailable. Open the original PDF to verify.</p>:<img src={source.preview} alt={source.filename+' page '+source.page} onError={()=>setFailed(true)}/>}</div>
  </dialog>
}
function SourceCard({project,evidence,role,onPreview,samplePage=null}){
  const d=project.documents.find(doc=>doc.id===evidence.document)
  const [page,setPage]=useState(null),[state,setState]=useState('loading'),[expanded,setExpanded]=useState(false)
  const path=project.sample?'/sample-pages/'+evidence.document+'-'+evidence.page+'.json':'/api/projects/'+project.id+'/documents/'+evidence.document+'/pages/'+evidence.page
  useEffect(()=>{
    let live=true
    setState('loading');setPage(null);setExpanded(false)
    if(samplePage){setPage({...samplePage,filename:d?.filename});setState('ready');return}
    fetchJSON(path).then(data=>{if(live){setPage(data);setState('ready')}}).catch(()=>{if(live)setState('error')})
    return ()=>{live=false}
  },[path,samplePage])
  const full=page?.text||'',quote=evidence.quote,at=full.indexOf(quote)
  const found=state==='ready'&&quote.length>0&&at>=0
  let start=found?(expanded?0:Math.max(0,at-135)):0,end=found?(expanded?full.length:Math.min(full.length,at+quote.length+165)):0
  if(found&&!expanded){
    if(start>0&&full[start-1]!==' '){const next=full.indexOf(' ',start);if(next>=0&&next<at)start=next+1}
    if(end<full.length&&full[end]!==' '){const prev=full.lastIndexOf(' ',end);if(prev>=at+quote.length)end=prev}
  }
  const before=found?full.slice(start,at):'',after=found?full.slice(at+quote.length,end):''
  const label=role==='prior'?'Prior source':role==='latest'?'Latest identified source':'Source'
  return <article className={'source-card '+role}>
    <div className="source-header"><span className="source-role">{label}</span><div><FileText size={16}/><b>{d?.filename||evidence.document}</b><span>p. {evidence.page}</span></div></div>
    <div className={'source-excerpt '+(expanded?'expanded':'')}><p>
      {found?<>{start>0?'… ':''}{before}<mark>{quote}</mark>{after}{end<full.length?' …':''}</>:<mark>{quote}</mark>}
    </p>{state==='loading'&&<span className="source-message">Loading page context…</span>}{state==='error'&&<span className="source-message">Page context unavailable. Check the original PDF.</span>}{state==='ready'&&!found&&<span className="source-message">Exact passage could not be located in the extracted page. Check the original PDF.</span>}</div>
    <div className="source-actions">
      {found&&<button className="text-button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Less context':'Full page text'}</button>}
      {page?.preview&&<button className="text-button" onClick={()=>onPreview({...page,sourceUrl:d?.source_url})}>Preview page <ArrowUpRight size={13}/></button>}
      {d?.source_url&&<a href={d.source_url+'#page='+evidence.page} target="_blank" rel="noreferrer" className="text-button">Open PDF <ExternalLink size={13}/></a>}
    </div>
  </article>
}


const suggestions=['What is the latest bid submission deadline?','Is a geotechnical report available?','Which drawings have been replaced?']
function AskDocuments({project,projects,modelReady,sampleReady,connected,thread,appendTurn,finishTurn,onSelect,onUpload,onPreview}){
  const [question,setQuestion]=useState(''),[method,setMethod]=useState((project?.sample?sampleReady:modelReady)?'ai':'search'),[corpus,setCorpus]=useState(null)
  const corpusRef=useRef(null),end=useRef(null)
  const busy=thread.some(t=>!t.result)
  const canAsk=!!project?.documents.length&&(project.sample||connected)
  const aiAvailable=project?.sample?sampleReady:modelReady
  const useAI=method==='ai'&&aiAvailable
  useEffect(()=>{if(thread.length)end.current?.scrollIntoView({block:'end',behavior:'smooth'})},[thread.length,busy])
  async function getCorpus(){
    if(!corpusRef.current)corpusRef.current=fetchJSON('/sample-corpus.json').catch(e=>{corpusRef.current=null;throw e})
    const data=await corpusRef.current;setCorpus(data);return data
  }
  useEffect(()=>{if(project?.sample)getCorpus().catch(()=>{})},[project?.sample])
  async function submit(text){
    const q=text.trim()
    if(!q||q.length>600||busy||!canAsk)return
    const id=crypto.randomUUID()
    setQuestion('');appendTurn({id,question:q,result:null})
    try{
      let result
      if(project.sample){
        const data=await getCorpus()
        if(useAI){
          try{result=await fetchJSON('/api/sample-ask',jsonRequest('POST',{question:q,stage:project.stage}))}
          catch{result={...searchSample(q,project,data),warning:'Live AI is temporarily unavailable. Showing document search results.'}}
        }else result=searchSample(q,project,data)
      }
      else result=await fetchJSON('/api/projects/'+project.id+'/ask',jsonRequest('POST',{question:q,mode:useAI?'ai':'search'}))
      finishTurn(id,result)
    }catch(e){finishTurn(id,{kind:'error',answer:e.message,sources:[]})}
  }
  const label={fact:'Document answer',search:'Matching passages',ai:'AI answer',not_found:'No answer found',error:'Request failed'}
  return <div className="ask-wrap">
    <div className="ask-controls">
      <div className="ask-project"><label htmlFor="ask-project">Project</label><Select id="ask-project" className="control-select" value={project?.id||''} onChange={e=>onSelect(e.target.value)}>{!project&&<option value="">Select a project</option>}{projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.sample?' · Sample':''}</option>)}</Select></div>
      <div className="ask-mode"><label htmlFor="ask-method">Answer method</label><Select id="ask-method" className="control-select" value={useAI?'ai':'search'} onChange={e=>setMethod(e.target.value)}><option value="search">Document search</option><option value="ai" disabled={!aiAvailable}>AI answer{!aiAvailable?' (unavailable)':''}</option></Select></div>
    </div>
    {project?.sample&&<div className="ask-info"><FileStack size={15}/> Searching {project.documents.length} public documents · {project.metrics.pages} pages</div>}
    {!project?.sample&&project&&<div className="ask-info"><FileStack size={15}/> Searching {project.documents.length} documents · {project.metrics.pages} pages</div>}
    {useAI&&<div className="ask-info ai-info"><ShieldCheck size={15}/> Your question and selected passages will be sent to the configured model provider. Verify the sources.</div>}
    {!canAsk?<div className="ask-empty"><MessageSquare size={28}/><h2>{project?'Add documents first':'Choose a project'}</h2><p>Ask questions about the PDFs in your selected tender.</p><ActionButton appearance="primary" onClick={()=>onUpload(project)}>Add documents</ActionButton></div>:<>
      <div className="ask-thread" aria-live="polite">
        {!thread.length&&<div className="ask-empty"><MessageSquare size={29}/><h2>What would you like to find?</h2><p>Ask about deadlines, requirements, or changes in this tender.</p><div className="suggestions">{suggestions.map(q=><button key={q} onClick={()=>submit(q)}>{q}<ArrowRight size={14}/></button>)}</div></div>}
        {thread.map(turn=><div className="ask-turn" key={turn.id}>
          <div className="ask-question"><span>{turn.question}</span></div>
          {!turn.result?<div className="ask-loading"><RefreshCw className="spin" size={16}/> Searching documents…</div>:<div className="ask-answer">
            <div className="answer-label"><ScanLine size={17}/><b>{label[turn.result.kind]||'Document search'}</b></div>
            <p className="answer-text">{turn.result.answer}</p>
            {turn.result.warning&&<p className="answer-warning">{turn.result.warning}</p>}
            {!!turn.result.sources.length&&<div className="ask-sources">
              <span className="ask-sources-title">Sources ({turn.result.sources.length})</span>
              {turn.result.sources.map((e,i)=>{
                const d=project.documents.find(d=>d.id===e.document),samplePage=project.sample?corpus?.find(p=>p.document===e.document&&p.page===e.page):null
                return <details className="ask-source" key={i}>
                  <summary><span className="source-number">{e.citation||i+1}</span><FileText size={16}/><b>{d?.filename||e.document}</b><span>Page {e.page}</span><ChevronRight size={15}/></summary>
                  <SourceCard project={project} evidence={e} role="neutral" onPreview={onPreview} samplePage={samplePage}/>
                </details>
              })}
            </div>}
          </div>}
        </div>)}
        <div ref={end}/>
      </div>
      <form className="ask-compose" onSubmit={e=>{e.preventDefault();submit(question)}}>
        <Textarea className="control-textarea" aria-label="Ask your documents" placeholder="Ask a question about this tender…" value={question} maxLength={600} rows={2} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit(question)}}}/>
        <ActionButton appearance="primary" type="submit" disabled={!question.trim()||busy}><Send size={16}/> Ask</ActionButton>
      </form>
      <p className="ask-footnote">{useAI?'Check the original sources before acting on an AI answer.':'Document search uses extracted text and existing findings, not a live AI model.'}</p>
    </>}
  </div>
}

function App(){
  const [localProjects,setLocalProjects]=useState([]),[stages,setStages]=useState([]),[sample,setSample]=useState(null)
  const [connected,setConnected]=useState(false),[modelReady,setModelReady]=useState(false),[sampleReady,setSampleReady]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [tab,setTab]=useState('dashboard'),[scope,setScope]=useState('sample'),[mobileNav,setMobileNav]=useState(false)
  const [projectId,setProjectId]=useState(null),[projectTab,setProjectTab]=useState('documents'),[projectSearch,setProjectSearch]=useState('')
  const [queueProject,setQueueProject]=useState('all'),[queueStatus,setQueueStatus]=useState('all'),[category,setCategory]=useState('all'),[search,setSearch]=useState(''),[selectedKey,setSelectedKey]=useState(null),[note,setNote]=useState('')
  const [uploadTarget,setUploadTarget]=useState('new'),[projectName,setProjectName]=useState(''),[reference,setReference]=useState(''),[files,setFiles]=useState([]),[mode,setMode]=useState('rules')
  const [askProjectId,setAskProjectId]=useState(null),[threads,setThreads]=useState({})
  const [documentSearch,setDocumentSearch]=useState(''),[documentKind,setDocumentKind]=useState('all')
  const [pagePreview,setPagePreview]=useState(null)
  const input=useRef(null)

  useEffect(()=>{
    let live=true
    ;(async()=>{
      const [local,demo,hostedAI]=await Promise.allSettled([
        (async()=>{const h=await fetchJSON('/api/health');if(h.status!=='ok')throw Error();const ps=await fetchJSON('/api/projects');return {h,ps}})(),
        fetchJSON('/sample-stages.json'),
        fetchJSON('/api/sample-ask')
      ])
      if(!live)return
      if(hostedAI.status==='fulfilled')setSampleReady(!!hostedAI.value.configured)
      if(local.status==='fulfilled'){setConnected(true);setModelReady(!!local.value.h.llm_configured);setLocalProjects(local.value.ps);if(local.value.ps.length)setScope('workspace')}
      if(demo.status==='fulfilled'){setStages(demo.value);setSample(clone(demo.value[0]))}
      else setError('Could not load the public sample.')
      setLoading(false)
    })()
    return ()=>{live=false}
  },[])
  const allProjects=useMemo(()=>[...localProjects,...(sample?[sample]:[])],[localProjects,sample])
  const project=allProjects.find(p=>p.id===projectId)
  const askProject=allProjects.find(p=>p.id===askProjectId)|| (scope==='sample'?sample:localProjects[0])||allProjects[0]
  const askKey=askProject?askProject.id+':'+askProject.documents.map(d=>d.id).join(','):'none'
  const thread=threads[askKey]||[]
  const workspaceProjects=scope==='sample'?(sample?[sample]:[]):localProjects
  const scopedFindings=workspaceProjects.flatMap(p=>p.findings.map(f=>({...f,project:p})))
  const count=(status,fs=scopedFindings)=>fs.filter(f=>f.status===status).length
  const openCount=scopedFindings.filter(isOpen).length
  const queueProjects=queueProject==='all'?workspaceProjects:allProjects.filter(p=>p.id===queueProject)
  const queueAll=queueProjects.flatMap(p=>p.findings.map(f=>({...f,project:p,key:p.id+':'+f.id})))
  const visible=queueAll.filter(f=>(queueStatus==='all'||f.status===queueStatus)&&(category==='all'||f.category===category)&&(!search||[f.title,f.summary,f.project.name,...f.evidence.map(e=>e.quote)].join(' ').toLowerCase().includes(search.toLowerCase()))).sort(sortFindings)
  const chosen=visible.find(f=>f.key===selectedKey)||visible[0]
  useEffect(()=>setNote(chosen?.note||''),[chosen?.key,chosen?.note])
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),3000);return ()=>clearTimeout(timer)},[notice])
  function replaceProject(p){
    if(p.sample)setSample(p)
    else setLocalProjects(old=>old.some(x=>x.id===p.id)?old.map(x=>x.id===p.id?p:x):[p,...old])
  }
  function navigate(next){
    setTab(next);setError('');setNotice('');setMobileNav(false)
    if(next==='projects'){setProjectId(null);setProjectSearch('')}
    if(next==='queue'){setQueueProject('all');setQueueStatus('all');setCategory('all');setSearch('');setSelectedKey(null)}
    if(next==='ask'){setAskProjectId((scope==='sample'?sample:localProjects[0])?.id||null)}
    if(next==='upload'){setUploadTarget(!connected&&sample?'demo':'new');setFiles([])}
    window.scrollTo(0,0)
  }
  function openProject(p){
    setScope(p.sample?'sample':'workspace');setProjectId(p.id);setProjectTab('documents');setDocumentSearch('');setDocumentKind('all');setTab('projects');setError('');setNotice('');window.scrollTo(0,0)
  }
  function openQueue({p=null,id=null,status='all'}={}){
    if(p)setScope(p.sample?'sample':'workspace')
    setQueueProject(p?.id||'all');setQueueStatus(status);setCategory('all');setSearch('');setSelectedKey(p&&id?p.id+':'+id:null);setTab('queue');setError('');setNotice('');window.scrollTo(0,0)
  }
  function openAsk(p){
    setAskProjectId(p?.id||null);setTab('ask');setError('');setNotice('');window.scrollTo(0,0)
  }
  function openUpload(p=null){
    setUploadTarget(p?.sample?'demo':p?.id||(scope==='sample'&&sample?'demo':localProjects.length===1?localProjects[0].id:'new'));setFiles([]);setTab('upload');setError('');setNotice('');window.scrollTo(0,0)
  }
  function openSample(reset=false){
    if(!stages.length)return
    if(reset)setSample(clone(stages[0]))
    setScope('sample');setTab('dashboard');setError('');setNotice('');window.scrollTo(0,0)
  }
  async function decide(status){
    if(!chosen||busy)return
    if(status==='action'&&!note.trim()){setError('Add a follow-up note before marking this finding Action required.');return}
    const p=chosen.project
    setBusy(true);setError('')
    try{
      if(p.sample){
        const next=clone(p);const f=next.findings.find(x=>x.id===chosen.id)
        f.status=status;f.note=note.trim();f.reviewed_at=status==='pending'?null:stamp()
        next.events.unshift({id:crypto.randomUUID(),kind:'decision',title:f.title,at:stamp(),finding_id:f.id,status,note:f.note})
        replaceProject(next)
      }else{
        const next=await fetchJSON('/api/projects/'+p.id+'/findings/'+chosen.id,jsonRequest('PATCH',{status,note:note.trim()}))
        replaceProject(next)
      }
      setNotice(status==='pending'?'Finding reopened.':'Decision saved.')
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  function advanceSample(){
    if(!sample||sample.stage>=stages.length-1)return
    const next=clone(stages[sample.stage+1])
    const old=new Map(sample.findings.map(f=>[f.id,f]))
    const previousEvents=new Set(sample.events.map(e=>e.id))
    const newEvents=next.events.filter(e=>!previousEvents.has(e.id))
    const savedEvents=sample.events.filter(e=>e.kind==='decision')
    for(const f of next.findings){
      const prior=old.get(f.id)
      if(prior&&prior.fingerprint===f.fingerprint){
        f.status=prior.status;f.note=prior.note;f.reviewed_at=prior.reviewed_at;f.last_change_at=prior.last_change_at;f.change=prior.change
      }
    }
    next.events=[...newEvents,...savedEvents,...next.events.filter(e=>previousEvents.has(e.id))]
    setSample(next);setScope('sample');setTab('dashboard');setError('')
    setNotice('Sample updated · '+newEvents.filter(e=>e.kind==='updated').length+' changed findings, '+newEvents.filter(e=>e.kind==='new').length+' new findings.')
    window.scrollTo(0,0)
  }
  function selectFiles(list){
    setError('');const incoming=Array.from(list);const combined=[...files,...incoming].filter((f,i,a)=>a.findIndex(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified)===i)
    if(combined.some(f=>!f.name.toLowerCase().endsWith('.pdf'))){setError('Choose PDF files only.');return}
    if(combined.length>20||combined.some(f=>f.size>32*1024*1024)||combined.reduce((n,f)=>n+f.size,0)>80*1024*1024){setError('Maximum 20 PDFs, 32 MB each, 80 MB total per project.');return}
    setFiles(combined)
  }
  async function submitUpload(){
    setError('');setNotice('')
    if(!connected){setError('Start the local server to upload documents.');return}
    if(uploadTarget==='new'&&!projectName.trim()){setError('Enter a project name.');return}
    if(uploadTarget!=='new'&&!files.length){setError('Choose a PDF to upload.');return}
    setBusy(true)
    try{
      let id=uploadTarget
      if(id==='new'){
        const p=await fetchJSON('/api/projects',jsonRequest('POST',{name:projectName.trim(),reference:reference.trim()}))
        replaceProject(p);id=p.id;setUploadTarget(id);setProjectName('');setReference('')
        if(!files.length){openProject(p);return}
      }
      const body=new FormData()
      files.forEach(f=>body.append('files',f));body.append('mode',mode)
      const result=await fetchJSON('/api/projects/'+id+'/documents',{method:'POST',body})
      replaceProject(result.project);setScope('workspace');setFiles([]);setTab('dashboard')
      setNotice(result.added+' '+(result.added===1?'PDF':'PDFs')+' added · '+result.new+' new, '+result.updated+' changed'+(result.duplicates.length?' · '+result.duplicates.length+' duplicate(s) skipped':''))
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  function exportReview(){
    const rows=[['Project','Finding','Category','Status','Note','Method','Sources'],...queueAll.map(f=>[f.project.name,f.title,categoryNames[f.category],statuses[f.status],f.note,f.method,f.evidence.map(e=>(f.project.documents.find(d=>d.id===e.document)?.filename||e.document)+' p.'+e.page).join('; ')])]
    saveFile('TenderReview-review.csv',rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8')
  }
  const documentFor=(p,e)=>p.documents.find(d=>d.id===e.document)
  function renderDashboard(){
    const priorities=scopedFindings.filter(isOpen).sort(sortFindings).slice(0,7)
    const upcoming=scopedFindings.filter(f=>f.category==='deadline'&&f.current&&f.history?.length)
    const today=new Date();today.setHours(0,0,0,0);const until=new Date(today);until.setDate(until.getDate()+30)
    const deadlines=upcoming.filter(f=>scope==='sample'||(new Date(f.current+'T12:00:00')>=today&&new Date(f.current+'T12:00:00')<=until)).sort((a,b)=>a.current.localeCompare(b.current)).slice(0,3)
    const changes=workspaceProjects.flatMap(p=>p.events.filter(e=>e.kind==='updated'||e.kind==='uploaded').map(e=>({...e,project:p}))).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,3)
    return <>
      <div className="scope-row"><Select className="control-select" aria-label="Dashboard workspace" value={scope} onChange={e=>setScope(e.target.value)}><option value="workspace">My projects</option>{sample&&<option value="sample">Sample tender</option>}</Select>{scope==='sample'&&<span className="sample-label">Historical public sample</span>}{scope==='sample'&&(sample?.stage>0||sample?.events.some(e=>e.kind==='decision'))&&<button className="text-button reset-sample" onClick={()=>openSample(true)}><RefreshCw size={13}/> Reset sample</button>}</div>
      <div className="dashboard-stats">
        <button onClick={()=>openQueue({status:'pending'})}><span><Clock size={17} className="stat-icon pending"/>Needs review</span><b>{count('pending')}</b></button>
        <button onClick={()=>openQueue({status:'action'})}><span><AlertCircle size={17} className="stat-icon action"/>Action required</span><b>{count('action')}</b></button>
        <button onClick={()=>openQueue({status:'resolved'})}><span><Check size={17} className="stat-icon resolved"/>Resolved</span><b>{count('resolved')}</b></button>
        <button onClick={()=>navigate('projects')}><span><FolderOpen size={17} className="stat-icon projects"/>Projects</span><b>{workspaceProjects.length}</b></button>
      </div>
      <div className="dashboard-grid">
        <section className="flat-section priority-section"><div className="section-head"><h2>Priorities</h2><button className="text-button" onClick={()=>openQueue()}>Review queue <ArrowRight size={15}/></button></div>
          {priorities.length?<div className="simple-list priority-list">{priorities.map(f=><button className="priority-row" key={f.project.id+f.id} onClick={()=>openQueue({p:f.project,id:f.id})}><CategoryIcon category={f.category}/><span><b>{f.title}</b>{workspaceProjects.length>1&&<small>{f.project.name}</small>}{f.status==='action'&&f.note&&<small>{f.note}</small>}</span>{f.change==='updated'&&f.status==='pending'?<span className="change-tag">Changed</span>:f.status==='action'?<Status status={f.status}/>:null}<ChevronRight size={15}/></button>)}</div>:<Empty Icon={Check}>{workspaceProjects.length?'No outstanding findings.':'Create a project and upload its documents.'}</Empty>}
        </section>
        <div className="dashboard-side">
          <section className="flat-section"><div className="section-head"><h2>{scope==='sample'?'Sample deadlines':'Upcoming deadlines'}</h2></div>
            {deadlines.length?<div className="simple-list"> {deadlines.map(f=><button className="deadline-row" key={f.project.id+f.id} onClick={()=>openQueue({p:f.project,id:f.id})}><span><b>{f.title}</b>{workspaceProjects.length>1&&<small>{f.project.name}</small>}</span><time>{dateText(f.current)}</time></button>)}</div>:<p className="empty-text">No identified deadlines in the next 30 days.</p>}
          </section>
          <section className="flat-section changes"><div className="section-head"><h2>Recent changes</h2></div>{changes.length?<div className="simple-list">{changes.map(e=><EventRow key={e.id} event={e} onClick={()=>e.finding_id&&e.project.findings.some(f=>f.id===e.finding_id)?openQueue({p:e.project,id:e.finding_id}):openProject(e.project)}/>)}</div>:<p className="empty-text">No uploads or revisions yet.</p>}</section>
        </div>
      </div>
    </>
  }
  function renderProjects(){
    if(project){
      const docs=project.documents.filter(d=>(documentKind==='all'||d.kind===documentKind)&&(!documentSearch||d.filename.toLowerCase().includes(documentSearch.toLowerCase())))
      return <>
        <button className="back" onClick={()=>setProjectId(null)}><ChevronLeft size={17}/> All projects</button>
        <div className="project-header"><div><h2>{project.name}</h2><p>{project.reference||'No reference'}{project.sample?' · Public sample':''}</p></div><div className="actions"><ActionButton appearance="secondary" onClick={()=>openAsk(project)}><MessageSquare size={16}/> Ask documents</ActionButton><ActionButton appearance="secondary" onClick={()=>openQueue({p:project})}>Review findings</ActionButton><ActionButton appearance="primary" onClick={()=>openUpload(project)}><Plus size={16}/> Add documents</ActionButton></div></div>
        <div className="subtabs">{[['documents','Documents'],['history','History']].map(([id,title])=><button key={id} className={projectTab===id?'active':''} onClick={()=>setProjectTab(id)}>{title}</button>)}</div>
        {projectTab==='documents'?<div className="panel documents"><div className="toolbar"><span>{project.documents.length} files · {project.metrics.pages} pages</span><Input className="control-search" contentBefore={<Search size={16}/>} aria-label="Search documents" placeholder="Search documents" value={documentSearch} onChange={e=>setDocumentSearch(e.target.value)}/><Select className="control-select" aria-label="Document type" value={documentKind} onChange={e=>setDocumentKind(e.target.value)}><option value="all">All types</option>{[...new Set(project.documents.map(d=>d.kind))].map(kind=><option key={kind}>{kind}</option>)}</Select></div>
          <div className="doc-table"><div className="doc-head"><span>Name</span><span>Type</span><span>Pages</span><span>Source</span></div>{docs.map(d=><div key={d.id} className="doc-row"><span className="doc-name"><FileText size={18}/><span>{d.filename}{d.unreadable_pages>0&&<small>{d.unreadable_pages} text-empty pages</small>}</span></span><span>{d.kind}{d.addendum?' '+d.addendum:''}</span><span>{d.page_count}</span><a className="btn secondary" href={d.source_url} target="_blank" rel="noreferrer">Open PDF <ExternalLink size={14}/></a></div>)}
          {!docs.length&&<Empty Icon={FileStack}>{project.documents.length?'No matching documents.':'No documents yet.'}</Empty>}</div></div>
        :<div className="panel history-panel"><div className="toolbar"><span>{project.events.length} events</span></div>{project.events.map(e=><EventRow key={e.id} event={e} onClick={e.finding_id&&project.findings.some(f=>f.id===e.finding_id)?()=>openQueue({p:project,id:e.finding_id}):null}/>)}{project.archived.length>0&&<div className="archived"><h3>No longer detected ({project.archived.length})</h3><p>These findings were absent from the latest comparison, not automatically resolved.</p>{project.archived.map(f=><div key={f.id}><span>{f.title}</span><Status status={f.status}/></div>)}</div>}</div>}
      </>
    }
    const visibleProjects=allProjects.filter(p=>[p.name,p.reference].join(' ').toLowerCase().includes(projectSearch.toLowerCase()))
    return <div className="panel projects-panel"><div className="toolbar"><Input className="control-search" contentBefore={<Search size={16}/>} value={projectSearch} onChange={e=>setProjectSearch(e.target.value)} aria-label="Search projects" placeholder="Search projects"/></div>
      <div className="project-table"><div className="project-table-head"><span>Project</span><span>Documents</span><span>Open findings</span><span/></div>{visibleProjects.map(p=><button className="project-row" key={p.id} onClick={()=>openProject(p)}><span><FolderOpen size={19}/><span><b>{p.name}</b><small>{p.sample?'Public sample':p.reference||'Local project'}</small></span></span><span>{p.documents.length}</span><span>{p.findings.filter(isOpen).length}</span><ChevronRight size={17}/></button>)}
      {!visibleProjects.length&&<Empty Icon={FolderOpen}>No projects. Create one in Upload.</Empty>}</div></div>
  }
  function renderQueue(){
    return <>
      <div className="queue-top"><Select className="control-select" aria-label="Review project" value={queueProject} onChange={e=>{const p=allProjects.find(p=>p.id===e.target.value);if(p)setScope(p.sample?'sample':'workspace');setQueueProject(e.target.value);setSelectedKey(null)}}><option value="all">{scope==='sample'?'Sample tender':'All my projects'}</option>{allProjects.map(p=><option value={p.id} key={p.id}>{p.name}{p.sample?' · Sample':''}</option>)}</Select>
      <div className="subtabs">{[['all','All'],...Object.entries(statuses)].map(([id,label])=><button key={id} className={queueStatus===id?'active':''} onClick={()=>{setQueueStatus(id);setSelectedKey(null)}}>{label}<span>{id==='all'?queueAll.length:count(id,queueAll)}</span></button>)}</div></div>
      <div className="review-grid">
        <div className="panel queue-list"><div className="toolbar"><Input className="control-search" contentBefore={<Search size={16}/>} aria-label="Search findings" placeholder="Search findings" value={search} onChange={e=>setSearch(e.target.value)}/><Select className="control-select" aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{Object.keys(categoryNames).map(c=><option key={c} value={c}>{categoryNames[c]}</option>)}</Select></div>
          <div className="finding-list">{visible.map(f=><button className={'finding-row '+(chosen?.key===f.key?'selected':'')} key={f.key} onClick={()=>{setSelectedKey(f.key);setNote(f.note||'');if(window.innerWidth<850)setTimeout(()=>document.querySelector('.detail-panel')?.scrollIntoView({behavior:'smooth',block:'start'}),50)}}><CategoryIcon category={f.category}/><span className="finding-title"><b>{f.title}</b><small>{queueProjects.length>1?f.project.name+' · ':''}{documentFor(f.project,f.evidence.at(-1))?.filename||'Document'} · p. {f.evidence.at(-1)?.page}</small></span>{f.change==='updated'&&f.status==='pending'?<span className="change-tag">Changed</span>:<Status status={f.status}/>}</button>)}</div>
          {!visible.length&&<Empty Icon={Search}>No matching findings.</Empty>}
        </div>
        <div className="panel detail-panel">
          {chosen?<><div className="detail-header"><h2>{chosen.title}</h2><Status status={chosen.status}/></div>{chosen.change==='updated'&&<div className="revision-alert"><RefreshCw size={15}/> Changed in the latest comparison</div>}
          {chosen.method==='llm'&&<p className="small">Language model finding · cited text checked</p>}
          {!(chosen.category==='deadline'&&chosen.history?.length)&&<p className="summary">{chosen.summary}</p>}
          {chosen.history&&<section className="detail-section"><h3>Revision history</h3><div className="revision-history">{chosen.history.map((h,i)=><div className={'timeline-row '+(i===chosen.history.length-1?'latest':'prior')} key={i}><span className={'timeline-dot '+(i===chosen.history.length-1?'latest':'')}/><span><b className={i===chosen.history.length-1?'':'superseded'}>{dateText(h.date)} {h.time}</b><small>{h.version?'Addendum '+h.version:'Original / prior date'}{i===chosen.history.length-1?' · Latest identified':''}</small></span></div>)}</div></section>}
          <section className="detail-section"><div className="comparison-heading"><h3>{chosen.evidence.length>1?'Compare sources':'Source context'}</h3><span>{chosen.evidence.length} {chosen.evidence.length===1?'source':'sources'}</span></div><div className={'source-grid '+(chosen.evidence.length===1?'single':'')}>{chosen.evidence.map((e,i)=><SourceCard key={chosen.key+':'+e.document+':'+e.page+':'+i} project={chosen.project} evidence={e} role={chosen.category==='deadline'&&chosen.evidence.length>1?(i===chosen.evidence.length-1?'latest':'prior'):'neutral'} onPreview={setPagePreview}/>)}</div></section>
          <section className="detail-section notes"><label htmlFor="note">Review note</label><Textarea className="control-textarea" id="note" rows={2} placeholder="Follow-up or decision note" value={note} onChange={e=>setNote(e.target.value)}/></section>
          <p className="review-warning"><ShieldCheck size={16}/> Check the original sources before deciding.</p>
          <div className="actions review-actions">{chosen.status==='pending'?<><ActionButton appearance="secondary" disabled={busy} onClick={()=>decide('dismissed')}>Dismiss</ActionButton><ActionButton appearance="secondary" disabled={busy} onClick={()=>decide('resolved')}>Resolve</ActionButton><ActionButton appearance="primary" disabled={busy} onClick={()=>decide('action')}>Action required</ActionButton></>:chosen.status==='action'?<><ActionButton appearance="secondary" disabled={busy} onClick={()=>decide('pending')}>Reopen</ActionButton><ActionButton appearance="primary" disabled={busy} onClick={()=>decide('resolved')}><Check size={16}/> Mark resolved</ActionButton></>:<ActionButton appearance="secondary" disabled={busy} onClick={()=>decide('pending')}>Reopen</ActionButton>}</div>
          </>:<Empty>Select a finding to review.</Empty>}
        </div>
      </div>
    </>
  }
  function renderUpload(){
    const demoTarget=uploadTarget==='demo'
    const stage=sample?.stage??0
    return <div className="upload-wrap">
      <div className="panel upload-panel">
        <label className="field-label" htmlFor="target">Project</label>
        <Select className="control-select" id="target" value={uploadTarget} onChange={e=>{setUploadTarget(e.target.value);setFiles([])}}><option value="new">Create a new project</option>{localProjects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}{sample&&<option value="demo">Well 1 Upgrades · Sample</option>}</Select>
        {demoTarget?<div className="demo-upload">
          <h2>Sample upload</h2>
          <p>{stage===0?'Add Addendum 04 to the original package.':stage===1?'Add the remaining four public addenda.':'The public sample is complete.'}</p>
          <div className="sample-document"><FileText size={22}/>{stage===0?'Addendum_04.pdf':stage===1?'Addenda 05–08':'9 public PDFs'}</div>
          <ActionButton appearance="primary" className="wide" disabled={stage>=stages.length-1} onClick={advanceSample}>{stage===0?'Add Addendum 04':stage===1?'Add remaining documents':'Sample complete'}<ArrowRight size={16}/></ActionButton>
          <p className="small">Uses saved comparison results from the real public PDFs.</p>
        </div>:<>
          {uploadTarget==='new'&&<div className="field-grid"><label className="field-label">Project name<Input className="control-input" aria-label="Project name" placeholder="e.g. Well 1 Upgrades" value={projectName} maxLength={120} onChange={e=>setProjectName(e.target.value)}/></label><label className="field-label">Reference (optional)<Input className="control-input" aria-label="Reference" placeholder="Tender number" value={reference} maxLength={80} onChange={e=>setReference(e.target.value)}/></label></div>}
          <input ref={input} type="file" multiple accept=".pdf,application/pdf" hidden onChange={e=>{selectFiles(e.target.files);e.target.value=''}}/>
          <button className="dropzone" disabled={busy||!connected} onClick={()=>input.current.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(connected&&!busy)selectFiles(e.dataTransfer.files)}}><UploadCloud size={30}/><b>Choose PDFs or drop them here</b><span>20 files · 32 MB each · 80 MB per project</span></button>
          {files.map((f,i)=><div className="file-row" key={i}><FileText size={19}/><span>{f.name}</span><small>{(f.size/1024/1024).toFixed(1)} MB</small><button className="icon-btn" aria-label={'Remove '+f.name} onClick={()=>setFiles(old=>old.filter((_,n)=>n!==i))}><X size={16}/></button></div>)}
          <details className="review-method"><summary>Review method</summary><label><input type="radio" name="mode" checked={mode==='rules'} onChange={()=>setMode('rules')}/> Document rules</label><label><input type="radio" name="mode" checked={mode==='hybrid'} disabled={!modelReady} onChange={()=>setMode('hybrid')}/> Rules + language model {!modelReady&&'(API key required)'}</label>{mode==='hybrid'&&<p className="small">Selected text is sent to your configured model provider. Charges may apply.</p>}</details>
          <ActionButton appearance="primary" className="wide" disabled={busy||!connected||(uploadTarget==='new'&&!projectName.trim())||(uploadTarget!=='new'&&!files.length)} onClick={submitUpload}>{busy?<><RefreshCw className="spin" size={17}/> Processing…</>:files.length?<>Upload and review <ArrowRight size={16}/></>:<>Create project <ArrowRight size={16}/></>}</ActionButton>
          {!connected&&<p className="small">Start the local server to upload your own PDFs.</p>}
        </>}
      </div>
    </div>
  }
  function renderDemo(){return <div className="demo-page"><video controls playsInline preload="metadata" poster="/demo-poster.jpg" aria-label="TenderReview overview"><source src="/demo.mp4" type='video/mp4; codecs="avc1.64001f, mp4a.40.2"'/><source src="/demo.webm" type="video/webm"/></video></div>}
  const currentTitle=tab==='projects'&&project?project.name:tabs.find(t=>t[0]===tab)?.[1]
  return <div className="app">
    <aside className={'sidebar '+(mobileNav?'mobile-open':'')}>
      <div className="brand"><span className="brandmark"><ScanLine size={20}/></span>TenderReview<button className="mobile-close icon-btn" onClick={()=>setMobileNav(false)} aria-label="Close navigation"><X size={20}/></button></div>
      <nav>{tabs.filter(t=>t[0]!=='demo').map(([id,label,Icon])=><button key={id} className={'nav '+(tab===id?'active':'')} aria-current={tab===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={18}/>{label}{id==='queue'&&openCount>0&&<span className="nav-count">{openCount}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><button className={'nav '+(tab==='demo'?'active':'')} onClick={()=>navigate('demo')} aria-current={tab==='demo'?'page':undefined}><PlayCircle size={18}/> Demo</button><div className="sidebar-note"><ShieldCheck size={15}/> Human review required</div></div>
    </aside>
    <main>
      <header className="topbar"><button className="mobile-menu icon-btn" aria-label="Open navigation" onClick={()=>setMobileNav(true)}><Menu size={22}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/> <b>{currentTitle}</b></div><span className="connection"><span className={'dot '+(connected?'green':'')}/>{connected?'Local workspace':'Sample preview'}</span></header>
      <div className="workspace">
        <div className="page-head"><h1>{tabs.find(t=>t[0]===tab)?.[1]}</h1><div className="actions">{tab==='projects'&&!project&&<ActionButton appearance="primary" onClick={()=>{setUploadTarget('new');setFiles([]);setTab('upload')}}><Plus size={16}/> New project</ActionButton>}{tab==='dashboard'&&<ActionButton appearance="secondary" onClick={()=>openAsk(workspaceProjects[0])}><MessageSquare size={16}/> Ask documents</ActionButton>}{tab==='dashboard'&&<ActionButton appearance="primary" onClick={()=>openUpload()}><Plus size={16}/> Add documents</ActionButton>}{tab==='queue'&&<ActionButton appearance="secondary" disabled={!queueAll.length} onClick={exportReview}><Download size={16}/> Export</ActionButton>}</div></div>
        {error&&<div className="message error" role="alert"><AlertCircle size={17}/>{error}<button className="icon-btn" onClick={()=>setError('')} aria-label="Dismiss error"><X size={16}/></button></div>}
        {notice&&<div className="message success" role="status"><Check size={17}/>{notice}<button className="icon-btn" onClick={()=>setNotice('')} aria-label="Dismiss notice"><X size={16}/></button></div>}
        {loading?<div className="message"><RefreshCw className="spin" size={18}/> Opening workspace…</div>:<>
          {tab==='dashboard'&&renderDashboard()}
          {tab==='projects'&&renderProjects()}
          {tab==='queue'&&renderQueue()}
          {tab==='upload'&&renderUpload()}
          {tab==='ask'&&<AskDocuments key={askKey} project={askProject} projects={allProjects} modelReady={modelReady} sampleReady={sampleReady} connected={connected} thread={thread} appendTurn={turn=>setThreads(old=>({...old,[askKey]:[...(old[askKey]||[]),turn]}))} finishTurn={(id,result)=>setThreads(old=>({...old,[askKey]:(old[askKey]||[]).map(t=>t.id===id?{...t,result}:t)}))} onSelect={setAskProjectId} onUpload={openUpload} onPreview={setPagePreview}/>}
          {tab==='demo'&&renderDemo()}
        </>}

      </div>
    </main>
    {pagePreview&&<PagePreview key={pagePreview.preview} source={pagePreview} onClose={()=>setPagePreview(null)}/>}
  </div>
}
createRoot(document.getElementById('root')).render(<FluentProvider theme={appTheme} className="fluent-root"><App/></FluentProvider>)

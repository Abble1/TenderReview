// Browser-only search of public tender text. Real projects use the Python API.
const STOP=new Set('a an and are as at be by can could did do does for from had has have how i in is it its may me of on or our please should show tell than that the their them there these they this those to us was were what when where which who will with would you your latest current identify find provide explain give about'.split(' '))
const terms=text=>(text.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>w.length>1&&!STOP.has(w)).map(w=>w.length>5&&w.endsWith('ed')?(w.endsWith('ced')?w.slice(0,-1):w.slice(0,-2)):w.length>6&&w.endsWith('ing')?w.slice(0,-3):w.length>4&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w)
function splitPages(pages){
  const blocks=[]
  for(const p of pages){
    let start=0
    while(start<p.text.length){
      let end=Math.min(p.text.length,start+1000)
      if(end<p.text.length){
        const boundary=p.text.lastIndexOf(' ',end-1)
        if(boundary>=start+500)end=boundary
      }
      blocks.push({document:p.document,page:p.page,addendum:p.addendum,quote:p.text.slice(start,end).trim()})
      if(end===p.text.length)break
      start=Math.max(start+1,end-150)
      const next=p.text.indexOf(' ',start)
      if(next>=0&&next<end)start=next+1
    }
  }
  return blocks
}
function directFinding(question,findings){
  const q=question.toLowerCase()
  let field
  if(/deadline|closing date|due date|\bdue\b|when.*(?:due|submit|close)/.test(q)){
    if(/hard.copy|physical|pricing/.test(q))field='hard_copy_pricing_deadline'
    else if(/question|rfi|clarification/.test(q))field='question_deadline'
    else if(/completion|complete|finish/.test(q))field='substantial_completion'
    else if(/bid|submission|closing|tender/.test(q))field='electronic_bid_deadline'
  }
  if(field)return findings.find(f=>f.field===field&&f.history)
  if(/geotechnical report|geotech report/.test(q)&&/available|there|provided|exist|have|missing/.test(q))return findings.find(f=>f.category==='missing'&&f.title.toLowerCase().includes('geotechnical report'))
  if(/building permit/.test(q)&&/pay|cost|responsib|owner/.test(q))return findings.find(f=>f.field==='building_permit_payment')
}
export function searchSample(question,project,corpus){
  const docs=new Set(project.documents.map(d=>d.id)),pages=corpus.filter(p=>docs.has(p.document))
  const direct=directFinding(question,project.findings)
  if(direct){
    const sources=direct.evidence.flatMap(e=>{
      const p=pages.find(p=>p.document===e.document&&p.page===e.page)
      return p?.text.includes(e.quote)?[{...e,addendum:p.addendum}]:[]
    })
    if(sources.length&&sources.length===direct.evidence.length)return {kind:'fact',answer:direct.summary,sources}
  }
  if(/drawing|sketch/i.test(question)&&/replace|revis|chang|add|supersed/i.test(question)){
    const sources=project.findings.filter(f=>f.category==='drawings').flatMap(f=>f.evidence.flatMap(e=>{
      const p=pages.find(p=>p.document===e.document&&p.page===e.page)
      return p?.text.includes(e.quote)?[{...e,addendum:p.addendum}]:[]
    })).slice(0,6)
    if(sources.length)return {kind:'search',answer:'Drawing revision instructions found in the supplied addenda. Open each source to see the affected drawings.',sources}
  }
  const q=[...new Set(terms(question))]
  if(!q.length)return notFound()
  const blocks=splitPages(pages)
  const df=Object.fromEntries(q.map(t=>[t,0]))
  const counts=blocks.map(b=>{
    const c=new Map()
    for(const t of terms(b.quote))c.set(t,(c.get(t)||0)+1)
    for(const t of q)if(c.has(t))df[t]++
    return c
  })
  const weights=Object.fromEntries(q.map(t=>[t,Math.log(1+(blocks.length-df[t]+.5)/(df[t]+.5))]))
  const ranked=blocks.flatMap((b,i)=>{
    const matched=q.filter(t=>counts[i].has(t))
    if(matched.length<Math.min(2,q.length))return []
    const score=matched.reduce((n,t)=>n+weights[t]*counts[i].get(t)/(counts[i].get(t)+.8),0)*matched.length/q.length+Math.min(.12,b.addendum*.015)
    return [{...b,score,i}]
  }).sort((a,b)=>b.score-a.score||a.i-b.i)
  const seen=new Set(),sources=[]
  for(const {score,i,...b} of ranked){
    const key=b.document+':'+b.page
    if(seen.has(key))continue
    seen.add(key);sources.push(b)
    if(sources.length===4)break
  }
  return sources.length?{kind:'search',answer:'Relevant passages from the supplied documents. Read the cited sources for the answer.',sources}:notFound()
}
const notFound=()=>({kind:'not_found',answer:'No sufficiently relevant text was found in the uploaded documents. Try a specific term or check whether the relevant document is included.',sources:[]})

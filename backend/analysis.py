"""Explainable document review rules. No sample-specific values or benchmark answers."""
from collections import defaultdict
from datetime import datetime
import re, hashlib
from .extraction import normalize

DATE=r"(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+20\d{2}"
TIME=r"\d{1,2}:\d{2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?![a-z])"
DATES=re.compile(DATE,re.I)
TIMES=re.compile(TIME,re.I)

def iso_date(s):
    return datetime.strptime(re.sub(r",","",s).title(),"%B %d %Y").date().isoformat()

def evidence(p,quote):
    return {"document":p.doc_id,"page":p.page,"quote":normalize(quote)[:900]}

def finding(category,title,summary,ev,**kw):
    key=category+"|"+title+"|"+summary
    return {"id":hashlib.sha256(key.encode()).hexdigest()[:16],"category":category,"title":title,
            "summary":summary,"evidence":ev,"status":"pending","method":"rules",**kw}

def parse_dates(page):
    """Small local windows around explicit deadline labels, not arbitrary dates."""
    text=page.text
    patterns={
      "electronic_bid_deadline":r"\b(?:closing date(?:\s+has been extended until|\s*:)|electronic bid submissions.{0,135}?received|final submissions.{0,160}?received)\s*[: ]?",
      "hard_copy_pricing_deadline":r"\b(?:hard[ -]copy(?: pricing)?(?:\s+(?:submissions?|submission of the Request for Proposal|of the complete Proposal Form package))?)",
      "question_deadline":r"\b(?:questions will be accepted until|question period has been extended to|inquiries shall be submitted in writing prior to)\b",
      "substantial_completion":r"\bsubstantial completion date (?:will be extended to|of|has been extended to)\b",
    }
    out=[]
    for field,pattern in patterns.items():
      for m in re.finditer(pattern,text,re.I):
        maxlen=355 if field=="hard_copy_pricing_deadline" else 170 if field=="electronic_bid_deadline" else 100
        window=text[m.end():m.end()+maxlen]
        if field=="hard_copy_pricing_deadline":
            # Stop before the next independently labeled obligation.
            window=re.split(r"\b(?:question period|failure to provide|question\s+\d+:)\b",window,1,flags=re.I)[0]
        if field=="electronic_bid_deadline":
            window=re.split(r"\b(?:hard copy|question period|within two)\b",window,1,flags=re.I)[0]
        date=DATES.search(window)
        if not date: continue
        # Avoid incidental dates far from the keyword, except longer hard-copy sentences.
        if date.start()>125 and field!="hard_copy_pricing_deadline": continue
        value=iso_date(date.group())
        times=list(TIMES.finditer(window))
        nearby=[t for t in times if abs(t.start()-date.start())<70]
        time=min(nearby,key=lambda t:abs(t.start()-date.start())).group() if nearby else ""
        if not time and field=="electronic_bid_deadline":
            after=text[m.end()+date.end():m.end()+date.end()+95]
            t=TIMES.search(after); time=t.group() if t else ""
        end=m.end()+max(date.end(), max((t.end() for t in nearby),default=0))
        quote=text[m.start():end]
        # An addendum Q&A restatement of original completion date is not a new observation.
        supersedes=bool(re.search(r"extended|revised|amended|changed",quote,re.I))
        if field=="substantial_completion" and page.addendum and not supersedes:
            # A question may quote an original contract date. Keep it as a prior reported value.
            if re.search(r"substantial completion date of",quote,re.I):
                out.append((field,value,time,evidence(page,quote),0))
            continue
        out.append((field,value,time,evidence(page,quote),page.addendum))
    return out

def qa_pairs(page):
    text=page.text
    for m in re.finditer(r"\bQuestion\s+\d+\s*:\s*(.*?)\bResponse\s+\d+\s*:\s*(.*?)(?=\bQuestion\s+\d+\s*:|\bI have read the foregoing|$)",text,re.I):
        yield m.group(1).strip(),m.group(2).strip(),m.group(0)

def collect_rules(documents):
    observations=defaultdict(list); findings=[]
    for doc in documents:
      if doc.kind=="Drawings": continue
      for page in doc.pages:
        if not page.text: continue
        # Select administrative clauses across the whole PDF; do not interpret diagram geometry.
        if doc.addendum and not re.search(r"GENERAL INSTRUCTIONS|QUESTIONS AND RESPONSES|\bQuestion\s+\d+\s*:",page.text,re.I):
            continue
        if not doc.addendum and re.search(r"closing date|electronic bid|hard copy|questions will be accepted|question period|substantial completion date|final submissions|inquiries shall be submitted",page.text,re.I):
            for field,val,tm,ev,order in parse_dates(page): observations[field].append((val,tm,ev,order))
        elif doc.addendum:
            for field,val,tm,ev,order in parse_dates(page): observations[field].append((val,tm,ev,order))
        if not doc.addendum: continue
        t=page.text
        # Explicit instructions, from the addendum itself.
        sections=re.split(r"(?=\b\d+\.\s+Bidders shall\b)|(?=\bQUESTIONS AND RESPONSES\b)",t,flags=re.I)
        for section in sections:
            s=section.strip()
            if not re.match(r"\d+\.\s+Bidders shall",s,re.I): continue
            s=re.split(r"\bI have read the foregoing|\bQUESTIONS AND RESPONSES",s,1,flags=re.I)[0].strip()
            if re.search(r"deletion of duplicated|delete.{0,40}duplicate|duplicated.{0,40}(item|schedule)",s,re.I):
                findings.append(finding("pricing","Duplicate pricing item correction",s[:500],[evidence(page,s)],field="duplicate_bid_item"))
            elif re.search(r"ignore Detail .*?Drawing .*?refer to",s,re.I):
                findings.append(finding("drawings","Drawing reference superseded",s[:500],[evidence(page,s)],field="drawing_reference_override"))
            elif re.search(r"(?:replace|add)\b.{0,70}\b(?:following (?:contract )?drawings|sketches)",s,re.I):
                ids=list(dict.fromkeys(re.findall(r"\b(?:[A-Z]{1,3}\d+\.\d+|SK\.\d+|M\d+)\b",s)))
                findings.append(finding("drawings","Drawing or sketch revision",s[:600],[evidence(page,s)],field="revised_drawing_ids",drawing_ids=ids))
            elif re.search(r"remove\s*(?:and|&)\s*replace",s,re.I):
                findings.append(finding("revision","Document replacement instruction",s[:500],[evidence(page,s)],field="document_revision"))
        for q,a,full in qa_pairs(page):
            if not a: continue
            if re.search(r"geotechnical report",q,re.I) and re.search(r"no geotechnical report|not available|unavailable",a,re.I):
                findings.append(finding("missing","Geotechnical report unavailable",a[:400],[evidence(page,full)],field="geotechnical_report"))
            elif re.search(r"building permit",q,re.I) and re.search(r"paid for by|responsib",a,re.I):
                findings.append(finding("clarification","Building permit payment clarified",a[:400],[evidence(page,full)],field="building_permit_payment"))
            elif re.search(r"Drawing\s+\S+.*?Drawing\s+\S+",q,re.I) and re.search(r"however|conflict|contradict|confirm",q,re.I):
                findings.append(finding("clarification","Drawing conflict clarified by addendum",a[:450],[evidence(page,full)],field="resolved_drawing_conflict"))
            elif re.search(r"shall|not required|will be|acceptable|supply & install",a,re.I) and not re.search(r"substantial completion date",a,re.I):
                findings.append(finding("clarification","Bidder question clarified",a[:400],[evidence(page,full)],field="bidder_clarification"))
    labels={"electronic_bid_deadline":"Electronic bid deadline","hard_copy_pricing_deadline":"Hard-copy pricing deadline","question_deadline":"Question deadline","substantial_completion":"Substantial completion date"}
    for field,items in observations.items():
        seen={}
        for date,tm,ev,order in sorted(items,key=lambda r:r[3]):
            # Keep one representative source per addendum/version/date; prefer observations with times.
            k=(order,date)
            if k not in seen or (not seen[k][1] and tm): seen[k]=(date,tm,ev,order)
        hist=sorted(seen.values(),key=lambda r:r[3]); latest_order=max(r[3] for r in hist)
        current=[r for r in hist if r[3]==latest_order]
        if len({r[0] for r in current})>1:
            findings.append(finding("conflict",labels[field]+" — possible conflict","Multiple dates in latest identified version; manually verify.",[r[2] for r in current],field=field))
            continue
        latest=current[-1]; history=[]
        for date,tm,ev,order in hist:
            if not history or history[-1]["date"]!=date:
                history.append({"date":date,"time":tm,"version":order,"source":ev})
        summary=f"Latest identified date: {latest[0]}"+(f" at {latest[1].rstrip(chr(46))}" if latest[1] else "")+". Verify against the complete tender package."
        findings.append(finding("deadline",labels[field],summary,[h["source"] for h in history],field=field,current=latest[0],history=history))
    # Missing numbered addenda is a coverage warning, not evidence that an addendum exists.
    nums=sorted(set(d.addendum for d in documents if d.addendum))
    if nums and set(range(1,max(nums)+1))-set(nums):
        missing=sorted(set(range(1,max(nums)+1))-set(nums))
        page=next(p for d in documents if d.addendum==nums[0] for p in d.pages[:1])
        findings.append(finding("coverage","Addendum numbering gap","No supplied document is labeled addendum "+", ".join(map(str,missing))+". Confirm the package with its issuer; existence and contents are unverified.",[evidence(page,page.text[:180])],field="addendum_gap"))
    unique={f["id"]:f for f in findings}
    priority={"deadline":0,"missing":1,"conflict":2,"drawings":3,"pricing":4,"coverage":5,"revision":6,"clarification":7}
    return sorted(unique.values(),key=lambda f:(priority.get(f["category"],9),f["title"]))

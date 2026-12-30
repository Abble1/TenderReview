import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {searchSample} from './documentSearch.js'
const stages=JSON.parse(readFileSync(new URL('../public/sample-stages.json',import.meta.url)))
const corpus=JSON.parse(readFileSync(new URL('../public/sample-corpus.json',import.meta.url)))
const a=searchSample('What is the latest bid submission deadline?',stages[0],corpus)
const b=searchSample('What is the latest bid submission deadline?',stages[1],corpus)
assert.match(a.answer,/2026-01-29/)
assert.match(b.answer,/2026-02-12/)
assert.match(searchSample('bid due?',stages[1],corpus).answer,/2026-02-12/)
assert.equal(searchSample('unicorn pizza policy',stages[1],corpus).kind,'not_found')
const r=searchSample('Is a geotechnical report available?',stages[1],corpus)
assert.equal(r.kind,'fact');assert.match(r.answer,/no Geotechnical Report/)
const d=searchSample('Which drawings have been replaced?',stages[2],corpus)
assert.ok(d.sources.length)
for(const [result,stage] of [[a,0],[b,1],[r,1],[d,2]])for(const e of result.sources){
 assert.ok(stages[stage].documents.some(x=>x.id===e.document))
 assert.ok(corpus.find(p=>p.document===e.document&&p.page===e.page).text.includes(e.quote))
}
console.log('Static public sample search tests passed.')

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {answerSample} from './sample-answer.js'
import {GET,POST} from '../api/sample-ask.js'

function modelResponse({bad=false,code=200,stage=1}={}){
 return async(url,request)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
  const data=JSON.parse(request.body)
  assert.equal(data.model,'gemini-3.1-flash-lite')
  const {passages}=JSON.parse(data.messages[1].content)
  assert.ok(passages.length)
  if(stage===0)assert.ok(passages.every(p=>p.document!=='addendum_04'))
  if(code!==200)return new Response('',{status:code})
  const source=passages.at(-1)
  return Response.json({choices:[{message:{content:JSON.stringify({answer:'See the latest date ['+source.id+'].',sources:[{id:source.id,quote:bad?'invented text not in source':source.text}]})}}]})
 }
}

test('live request uses current sample stage and exact quotes',async()=>{
 const before=await answerSample('bid due?',0,{key:'mock',fetcher:modelResponse({stage:0})})
 assert.equal(before.kind,'ai')
 assert.match(before.sources[0].quote,/January 29/)
 const after=await answerSample('bid due?',1,{key:'mock',fetcher:modelResponse()})
 assert.equal(after.kind,'ai')
 assert.equal(after.sources[0].document,'addendum_04')
 assert.match(after.sources[0].quote,/February 12/)
})
test('rejects invalid model citation and falls back on quota',async()=>{
 for(const mock of [{bad:true},{code:429}]){
  const answer=await answerSample('bid due?',1,{key:'mock',fetcher:modelResponse(mock)})
  assert.equal(answer.kind,'fact')
  assert.match(answer.answer,/2026-02-12/)
  assert.ok(answer.warning)
 }
})
test('unconfigured key and absent evidence never call provider',async()=>{
 const fetcher=()=>{throw Error('Should not call')}
 const answer=await answerSample('bid due?',1,{key:'',fetcher})
 assert.equal(answer.kind,'fact')
 const none=await answerSample('unicorn pizza policy',1,{key:'mock',fetcher})
 assert.equal(none.kind,'not_found')
})
test('HTTP validation',async()=>{
 const req=input=>new Request('https://example.test/api/sample-ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})
 assert.equal((await POST(req({question:'hi',stage:3}))).status,400)
 assert.equal((await POST(req({question:'a'.repeat(601),stage:1}))).status,400)
 assert.equal(typeof (await GET().json()).configured,'boolean')
})

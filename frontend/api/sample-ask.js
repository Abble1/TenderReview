import {answerSample} from '../server/sample-answer.js'

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
export function GET(){
  return reply({configured:Boolean(process.env.GEMINI_API_KEY)})
}
export async function POST(request){
  // The browser sends only a question and sample stage. Source passages are selected on the server.
  if(!request.headers.get('content-type')?.includes('application/json'))return reply({detail:'JSON required.'},415)
  const length=Number(request.headers.get('content-length')||0)
  if(length>4096)return reply({detail:'Question too large.'},413)
  let input
  try{
    const raw=await request.text()
    if(raw.length>4096)return reply({detail:'Question too large.'},413)
    input=JSON.parse(raw)
  }catch{return reply({detail:'Invalid request.'},400)}
  const question=typeof input?.question==='string'?input.question.trim():''
  if(!question||question.length>600||![0,1,2].includes(input?.stage))return reply({detail:'Provide a question and a valid sample stage.'},400)
  const result=await answerSample(question,input.stage)
  return reply(result)
}

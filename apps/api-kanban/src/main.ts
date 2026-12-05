import { NestFactory } from '@nestjs/core'
import { Module, Controller, Get, Post, Body, Param, BadRequestException, ServiceUnavailableException } from '@nestjs/common'
import { Store } from './store'

const properties={id:{type:'string'},title:{type:'string'},description:{type:'string'},columnId:{type:'string'},categoryIds:{type:'array',items:{type:'string'}},personIds:{type:'array',items:{type:'string'}},urgent:{type:'boolean'},name:{type:'string'},color:{type:'string'}}
const definitions: Record<string,[string,string[],string[]]> = {
 ticket_add:['Créer un ticket',['title','description','columnId','categoryIds','personIds','urgent'],['title']],
 ticket_update:['Modifier un ticket',['id','title','description','columnId','categoryIds','personIds','urgent'],['id']],
 ticket_move:['Déplacer un ticket',['id','columnId'],['id','columnId']],
 ticket_tag:['Ajouter des catégories/personnes',['id','categoryIds','personIds'],['id']],
 ticket_untag:['Retirer des catégories/personnes',['id','categoryIds','personIds'],['id']],
 category_add:['Créer une catégorie',['name','color'],['name']],
 category_update:['Modifier une catégorie',['id','name','color'],['id']],
 person_add:['Créer une personne',['name','color'],['name']],
 person_update:['Modifier une personne',['id','name','color'],['id']],
 column_add:['Créer une colonne',['name'],['name']],
 column_update:['Renommer une colonne',['id','name'],['id']]
}
@Controller()
class KanbanController {
 constructor(private readonly store:Store){}
 @Get('health') health(){return {ok:true}}
 @Get('board') board(){return this.store.read()}
 @Post('commands/:action') command(@Param('action') action:string,@Body() body:Record<string,unknown>){return this.store.execute(action,body)}
 @Post('chat') async chat(@Body() body:{message?:string}){
  if(typeof body?.message!=='string'||!body.message.trim()||body.message.length>4000)throw new BadRequestException('Message invalide')
  const url=process.env.KANBAN_OLLAMA_URL
  if(!url)throw new ServiceUnavailableException('Ollama non configuré')
  const tools=Object.entries(definitions).map(([name,[description,keys,required]])=>({type:'function',function:{name,description,parameters:{type:'object',properties:Object.fromEntries(keys.map(k=>[k,properties[k]])),required}}}))
  let result:any
  try {
   const response=await fetch(url.replace(/\/$/,'')+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(90000),body:JSON.stringify({model:process.env.KANBAN_OLLAMA_MODEL||'qwen3:4b',stream:false,think:false,keep_alive:0,options:{num_ctx:4096},messages:[{role:'system',content:'Tu es un assistant Kanban. Utilise uniquement les outils fournis pour modifier le tableau. Les identifiants doivent provenir du tableau. Si une demande est ambiguë, demande des précisions. Ne prétends jamais avoir effectué une action sans outil. Les suppressions se font manuellement dans l interface. Tableau actuel: '+JSON.stringify(this.store.read())},{role:'user',content:body.message}],tools})})
   if(!response.ok)throw Error('Ollama HTTP '+response.status)
   result=await response.json()
  }catch{throw new ServiceUnavailableException('Ollama indisponible')}
  const calls=result.message?.tool_calls||[]
  if(!Array.isArray(calls)||calls.length>8)throw new BadRequestException('Trop de commandes')
  const actions:string[]=[]
  for(const call of calls){
   const f=call.function
   if(!f||!Object.prototype.hasOwnProperty.call(definitions,f.name))continue
   this.store.execute(f.name,typeof f.arguments==='string'?JSON.parse(f.arguments):f.arguments)
   actions.push(f.name)
  }
  return {message:actions.length?'Actions exécutées : '+actions.join(', '):'Aucune action exécutée. '+(result.message?.content||''),actions,board:this.store.read()}
 }
}
@Module({controllers:[KanbanController],providers:[Store]})
class AppModule{}
async function bootstrap(){const app=await NestFactory.create(AppModule);app.setGlobalPrefix('api');app.enableShutdownHooks();await app.listen(Number(process.env.KANBAN_API_PORT||3336),'0.0.0.0')}
bootstrap()

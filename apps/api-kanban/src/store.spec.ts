import { Store } from './store'
describe('Kanban store',()=>{
 let store:Store
 beforeEach(()=>{process.env.KANBAN_DB_PATH=':memory:';store=new Store()})
 afterEach(()=>{store.onModuleDestroy();delete process.env.KANBAN_DB_PATH})
 it('creates, moves and deletes a ticket',()=>{const b=store.execute('ticket_add',{title:'Test'});const id=b.tickets[0].id;expect(store.execute('ticket_move',{id,columnId:b.columns[1].id}).tickets[0].columnId).toBe(b.columns[1].id);expect(store.execute('ticket_delete',{id}).tickets).toHaveLength(0)})
 it('rejects invalid changes without losing data',()=>{store.execute('ticket_add',{title:'Test'});expect(()=>store.execute('ticket_move',{id:'missing',columnId:'missing'})).toThrow();expect(store.read().tickets).toHaveLength(1)})
 it('removes category references on deletion',()=>{const b=store.execute('category_add',{name:'Dev',color:'#123456'});const id=b.categories[0].id;store.execute('ticket_add',{title:'Test',categoryIds:[id]});expect(store.execute('category_delete',{id}).tickets[0].categoryIds).toEqual([])})
})

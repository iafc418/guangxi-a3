import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { io, type Socket } from 'socket.io-client';
import { ack, driveUntilSettled, waitFor, type Client } from './e2e-4clients.js';
import { createHost, type Frame } from '../apps/web/src/hostWire.js';

async function run(){
 const [ip,port='18976']=process.argv.slice(2);
 const proc=spawn('java',['-cp',process.env.HOST_CP!,'HotspotHarness',ip!,port],{stdio:['pipe','pipe','inherit']});
 const host=createHost((id,text)=>{proc.stdin.write(id+' '+Buffer.from(text).toString('base64')+'\n');},id=>{proc.stdin.write(id+'\n');}, code=>{proc.stdin.write('advertise:'+code+'\n');});
 let found:string|undefined;
 async function discover(expected:string){
   if(port!=='8787') return;
   found=undefined;
   proc.stdin.write('discover\n');
   await waitFor(()=>found!==undefined,3000,'room discovery');
   assert.equal(found,expected);
   console.log('Discovery',expected || 'hidden');
 }
 let ready=false;
 createInterface({input:proc.stdout}).on('line',line=>{
   if(line.startsWith('found:')){found=line.slice(6);return;}
   if(line==='ready'){ready=true;return;}
   const [kind,id,ip,raw]=line.split(' ');
   host.frame({kind,id,ip,text:Buffer.from(raw??'','base64').toString()} as Frame);
 });
 const clients:Client[]=[];
 const session=(s:Socket,name:string)=>{
   const c:Client={name,socket:s,view:null,session:null,errors:[]};
   s.on('session:info',info=>c.session=info);
   s.on('room:state',v=>c.view=v);
   return c;
 };
 const guest=async (name:string)=>{
   const c=session(io(`http://${ip}:${port}`,{transports:['websocket'],extraHeaders:{Origin:'https://localhost'},reconnection:false,forceNew:true}),name);
   await new Promise<void>((ok,bad)=>{c.socket.once('connect',ok);c.socket.once('connect_error',bad);});
   return c;
 };
 try {
   await waitFor(()=>ready,8000,'JVM listen');
   const owner=session(host.local as unknown as Socket,'房主'); clients.push(owner);
   const made=await ack(owner.socket,'room:create',{name:owner.name}); assert(made.ok); const code=made.roomCode;
   assert.match(String(code),/^\d{4}$/);
   await discover(String(code));
   for (const name of ['甲','乙','丙']){
     const c=await guest(name);clients.push(c);
     assert.equal((await ack(c.socket,'room:create',{name})).code,'HOST_ONLY');
     assert((await ack(c.socket,'room:join',{name,code})).ok);
   }
   await discover('');
   for(const c of clients) assert((await ack(c.socket,'room:ready',{ready:true})).ok);
   assert((await ack(owner.socket,'room:start')).ok);
   await waitFor(()=>clients.every(c=>c.view?.you.hand.length===13),3000,'deal');
   const all=clients.flatMap(c=>c.view!.you.hand); assert.equal(new Set(all).size,52);
   for(const c of clients) for(const card of all) if(!c.view!.you.hand.includes(card)&&card!=='D4') assert(!JSON.stringify(c.view).includes(`"${card}"`));
   console.log('Owner, 3 real WebSockets, host-only creation, 52 cards and privacy passed');
   const seen=clients.map(c=>{
     const effects:unknown[]=[];
     const messages:string[]=[];
     c.socket.on('room:interact',e=>effects.push(e));
     c.socket.on('room:chat',m=>{if(!m.system) messages.push(m.text)});
     return {effects,messages};
   });
   assert((await ack(owner.socket,'room:interact',{target:2,kind:'flower'})).ok);
   assert((await ack(clients[1]!.socket,'room:interact',{target:0,kind:'tomato'})).ok);
   assert((await ack(clients[2]!.socket,'room:interact',{target:1,kind:'egg'})).ok);
   assert((await ack(clients[3]!.socket,'room:interact',{target:2,kind:'slipper'})).ok);
   const chat=['打得漂亮','能不能快点啊，我等的花都谢了','给阿姨倒一杯卡布奇诺','我是你队友啊'];
   for(const text of chat) assert((await ack(clients[3]!.socket,'room:chat',{text})).ok);
   await waitFor(()=>seen.every(c=>c.messages.length===chat.length),3000,'table chat');
   for(const c of seen){
     assert.deepEqual(c.effects,[{from:0,target:2,kind:'flower'},{from:1,target:0,kind:'tomato'},{from:2,target:1,kind:'egg'},{from:3,target:2,kind:'slipper'}]);
     assert.deepEqual(c.messages,chat);
   }
   console.log('Host and guests received all four interactions and live chat');
   const old=clients[2]!;old.socket.disconnect();const next=await guest(old.name);clients[2]=next;
   assert((await ack(next.socket,'room:resume',{...old.session,code})).ok);
   assert.deepEqual(next.view!.you.hand,old.view!.you.hand);console.log('Resume passed');
   for(const hand of [1,2]){
     if(hand===2) assert((await ack(owner.socket,'room:start')).ok);
     await driveUntilSettled(clients,hand,45000);
     for(const c of clients){assert.deepEqual(c.errors,[]);assert.deepEqual(c.view!.round!.result,owner.view!.round!.result);}
     console.log('Hand',hand,'settled, all clients agree',owner.view!.round!.result);
   }
 } finally {clients.slice(1).forEach(c=>c.socket.disconnect());host.dispose();proc.stdin.end();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});

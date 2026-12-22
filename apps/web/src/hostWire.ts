import { startRuntime, type RuntimeIO, type RuntimeSocket } from './hostRuntime.js';

export type Frame = {kind:'open'|'message'|'close'|'error'; id:string; ip:string; text:string};
type Handler = (data:unknown, ack?:(result:unknown)=>void)=>void;
type Sink = (event:string,data:unknown)=>void;

/** Socket.IO default namespace over Engine.IO v4 WebSocket. No binary, HTTP polling or upgrades. */
export function createHost(send:(id:string,text:string)=>void, close:(id:string)=>void, advertise?:(code:string)=>void) {
  const sockets = new Map<string,RuntimeSocket>();
  let accept!: (s:RuntimeSocket)=>void;
  const io: RuntimeIO = {sockets:{sockets},on:(_event,fn)=>{accept=fn;}};
  const runtime = startRuntime(io, advertise);
  const peers = new Map<string,{receive:(text:string)=>void;drop:()=>void}>();
  function attach(id:string,address:string,emit:Sink,terminate:()=>void) {
    const handlers = new Map<string,Handler>();
    const socket:RuntimeSocket = {id,handshake:{address},emit,join(){},leave(){},disconnect:terminate,
      on(event,fn){handlers.set(event,fn);}};
    sockets.set(id,socket);
    accept(socket);
    return {
      call(event:string,data:unknown,ack?:(result:unknown)=>void){
        if (!sockets.has(id) || !/^(room|game):[a-zA-Z]+$/.test(event)) return;
        handlers.get(event)?.(data,ack);
      },
      drop(){if(sockets.delete(id)) handlers.get('disconnect')?.('transport close'); handlers.clear();}
    };
  }
  // In-process seat: its address cannot be supplied by a network client.
  const listeners = new Map<string, Set<(data:unknown)=>void>>();
  const notify:Sink = (event,data)=>{
    const snapshot = JSON.parse(JSON.stringify(data ?? null));
    queueMicrotask(()=>listeners.get(event)?.forEach(fn=>fn(snapshot)));
  };
  const localPeer = attach('owner','local',notify,()=>local.disconnect());
  const local = {
    id:'owner', connected:true, connect(){},
    disconnect(){localPeer.drop(); this.connected=false; notify('disconnect',null);},
    on(event:string,fn:(d:unknown)=>void){if(!listeners.has(event)) listeners.set(event,new Set());listeners.get(event)!.add(fn);},
    off(event:string,fn:(d:unknown)=>void){listeners.get(event)?.delete(fn);},
    timeout(ms:number){return {emit(event:string,data:unknown,cb:(err:Error|null,res:any)=>void){
      const timer=setTimeout(()=>cb(Error('timeout'),null),ms);
      try {localPeer.call(event,data,result=>{ clearTimeout(timer); queueMicrotask(()=>cb(null,result)); });}
      catch {clearTimeout(timer);cb(Error('request failed'),null);}
    }};}
  };
  function open(id:string,ip:string){
    if(!id || !ip || ip==='local' || peers.has(id) || peers.size>=16) return close(id);
    const sid='guest-'+id;
    let peer:ReturnType<typeof attach>|undefined;
    let deadline=Date.now()+10000, nextPing=Date.now()+15000;
    const drop=()=>{clearInterval(timer);peers.delete(id);peer?.drop();};
    const terminate=()=>{drop();close(id);};
    const timer=setInterval(()=>{
      if(Date.now()>deadline) return terminate();
      if(peer && Date.now()>=nextPing){send(id,'2'); nextPing=Infinity;deadline=Date.now()+20000;}
    },1000);
    function receive(text:string){
      if(text==='1'||text==='41') return terminate();
      if(!peer){
        if(text!=='40') return terminate();
        peer=attach(sid,ip,(e,d)=>send(id,'42'+JSON.stringify([e,d])),terminate);
        deadline=Infinity; send(id,'40'+JSON.stringify({sid})); return;
      }
      if(text==='3' && nextPing===Infinity){nextPing=Date.now()+15000;deadline=Infinity;return;}
      const packet=/^42(\d{1,10})(\[.*\])$/.exec(text);
      if(!packet || text.length>65536) return terminate();
      const args=JSON.parse(packet[2]);
      if(!Array.isArray(args)||args.length!==2||typeof args[0]!=='string'||!args[1]||typeof args[1]!=='object'||Array.isArray(args[1])) return terminate();
      peer.call(args[0],args[1],result=>send(id,'43'+packet[1]+JSON.stringify([result])));
    }
    peers.set(id,{receive,drop});
    send(id,'0'+JSON.stringify({sid,upgrades:[],pingInterval:15000,pingTimeout:20000,maxPayload:65536}));
  }
  return {local,frame({kind,id,ip,text}:Frame){
    try {if(kind==='open') open(id,ip); else if(kind==='message') peers.get(id)?.receive(text); else peers.get(id)?.drop();}
    catch {peers.get(id)?.drop();close(id);}
  },dispose(){for(const peer of peers.values()) peer.drop();local.disconnect();listeners.clear();runtime.dispose();}};
}

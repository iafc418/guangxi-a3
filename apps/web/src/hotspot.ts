import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isLanIPv4, validRoomCode } from './endpoint.js';
import type { Frame, createHost } from './hostWire.js';

type Address = {ip:string; iface:string};
const bridge=registerPlugin<{
  discover():Promise<{rooms:{ip:string;code:string}[]}>;
  advertise(options:{code:string}):Promise<void>;
  addresses():Promise<{addresses:Address[]}>;
  start(options:{ip:string;port:number}):Promise<void>;
  stop():Promise<void>;
  send(options:{id:string;text:string}):Promise<void>;
  close(options:{id:string}):Promise<void>;
  addListener(event:'wire',fn:(e:Frame)=>void):Promise<PluginListenerHandle>;
}>('Hotspot');
export let hostOrigin:string|null=null;
export let activeHost:ReturnType<typeof createHost>|null=null;
let subscription:PluginListenerHandle|undefined;
let busy=false;
export async function findRooms() {
  if (activeHost || !Capacitor.isNativePlatform()) return [];
  const { rooms } = await bridge.discover();
  return rooms.filter(r => isLanIPv4(r.ip) && validRoomCode(r.code))
    .map(r => ({ origin: `http://${r.ip}:8787`, code: r.code }));
}

export async function listAddresses(){
  if(!Capacitor.isNativePlatform()) return [];
  return (await bridge.addresses()).addresses.filter(a=>isLanIPv4(a.ip));
}
async function cleanup(){
  const sub=subscription; subscription=undefined;
  const old=activeHost; activeHost=null; hostOrigin=null;
  await sub?.remove().catch(()=>{});
  old?.dispose();
  await bridge.stop();
}
export async function startHosting(ip:string){
  if(busy || activeHost) throw Error('已在启动或运行中');
  if(!Capacitor.isNativePlatform() || !isLanIPv4(ip)) throw Error('请选择手机热点地址');
  busy=true;
  try {
    const {createHost}=await import('./hostWire.js');
    const close=(id:string)=>{void bridge.close({id}).catch(()=>{});};
    const host=createHost((id,text)=>{void bridge.send({id,text}).catch(()=>close(id));},close,
      code => { void bridge.advertise({code}).catch(()=>{}); });
    activeHost=host;
    subscription=await bridge.addListener('wire',e=>{
      if(activeHost!==host) return;
      if(e.kind==='error' && !e.id && hostOrigin){
        void stopHosting().finally(()=>window.alert('热点监听中断，请确认个人热点仍开启后重新开房间。'));
      } else host.frame(e);
    });
    await bridge.start({ip,port:8787});
    hostOrigin=`http://${ip}:8787`;
  } catch(err){await cleanup().catch(()=>{});throw err;}
  finally {busy=false;}
}
export async function stopHosting(){
  if(busy || !activeHost) return;
  busy=true;
  try {await cleanup();}
  finally {busy=false; window.location.replace('/');}
}

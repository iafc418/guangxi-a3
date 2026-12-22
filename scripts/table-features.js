// Run with scripts/cdp-shot.mjs on a fresh local GX_A3_ALLOW_CLIENT_SEED=1 test server.
// #hand HAND_CHECK=full, #waiting HAND_CHECK=waiting, #valid HAND_CHECK=selected,
// #quick, #chat, #counter, #talkright, #follow and #invalid exercise the live table.
(async()=>{
 const pause=ms=>new Promise(r=>setTimeout(r,ms)), $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
 const mode=location.hash.slice(1), rect=s=>$(s)?.getBoundingClientRect();
 const wait=async(fn,msg)=>{for(let t=0;t<180;t++){if(fn())return; await pause(20)}throw Error(msg+' '+document.body.innerText)};
 const check=(ok,err)=>{if(!ok)throw Error(err+' '+document.body.innerText)};
 const type=(sel,value)=>{const el=$(sel);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}))};
 const script=document.createElement("script");script.src="/socket.io/socket.io.js"; document.head.append(script); await new Promise((ok,bad)=>{script.onload=ok;script.onerror=bad});
 const host=io({forceNew:true,transports:["websocket"]}), left=io({forceNew:true,transports:["websocket"]}), top=io({forceNew:true,transports:["websocket"]});
 const send=async(s,e,data={})=>{const res=await s.emitWithAck(e,data);check(res.ok,e+' '+JSON.stringify(res));return res};
 const seed=mode==='return'||mode==='settled'?924:mode==='follow'?509:1828;
 const code=(await send(host,'room:create',{name:'小王',seed})).roomCode;
 if(mode==='spectator'){
   const next=io({forceNew:true,transports:["websocket"]});
   for(const [s,name] of [[next,'阿明'],[left,'柳州老友'],[top,'桂林小雨']]) await send(s,'room:join',{name,code});
   for(const s of [host,next,left,top]) await send(s,'room:ready',{ready:true});
   await send(host,'room:start');
   await send(next,'game:play',{cards:['D4']});
   for (const s of [left,top,host]) await send(s,'game:pass');
   history.pushState(null,'','/room/'+code);
   window.dispatchEvent(new PopStateEvent('popstate'));
   const watch=()=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='观战');
   await wait(()=>watch()&&!watch().disabled,'watch');
   watch().click();
   await wait(()=>!!$('.counter-switch'),'counter switch');
   check(!$('.card-counter')&&!$('.hand-strip'),'no private cards');
   $('.counter-switch').click();await pause(1050);
   check($('.counter-total strong').textContent==='51','spectator total');
   check($('.card-counter [data-rank="4"]').dataset.count==='3','missing D4 from previous trick');
   await send(next,'game:play',{cards:['C5']});
   await wait(()=>$('.counter-total strong').textContent==='50','spectator update');
   return {mode,total:50};
 }
 type('.topbar-nickname input','阿明');type('.code-input',code);await pause(80); $('.join-btn').click();
 await wait(()=>!!$('.room-footer .btn'),'join');
 await send(left,'room:join',{name:'柳州老友',code});await send(top,'room:join',{name:'桂林小雨',code});
 for(let s of [host,left,top])await send(s,'room:ready',{ready:true});
 $('.room-footer .btn').click();await wait(()=>$('.room-footer .btn').textContent==='取消准备','ready');
 const views=[];
 [host,null,left,top].forEach((s,i)=>s?.on("room:state",v=>{views[i]=v}));
 let state;host.on('room:state',v=>state=v);await send(host,'room:start');await wait(()=>!!$('.hand-strip'),'table');await pause(1040);
 const pick=async(cards)=>{for(const c of cards) {const b=$('[data-card-id="'+c+'"]'); check(!!b,'missing '+c);b.click();await pause(20)}await pause(130)};
 const submit=async(cards)=>{await pick(cards);check(!$('.actions .primary').disabled,'play enabled');$('.actions .primary').click();await pause(160)};
 const show=()=>({mode,leading:state.round.lastPlay?.kind,actor:state.round.current,hint:$('.hint-text').textContent,
  count:$$('.hand-strip button').length,disabled:$('.actions .primary')?.disabled,
  header:rect('.table-top').height,selected:$$('.hand-strip [aria-pressed=true]').length,
  width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,handoverflow:$('.my-hand').scrollWidth-$('.my-hand').clientWidth,
  visible:rect('.mobile-action-bar').bottom<=innerHeight+1,
  gaps:$('.played-cards')?[rect('.last-play .playing-card').left-rect('.ring-left').right,rect('.ring-right').left-rect('.last-play .playing-card:last-child').right]:null,
  scope:!!$('.interaction-menu'),role:$('.bottom .seat-anchor b').textContent, counter:$('.counter-total strong')?.textContent, tools:[rect('.bottom .seat-anchor').right,rect('.hand-tools').left,rect('.hand-tools').right]});
 const toggle=async()=>{$('.counter-switch').click();await pause(55)};
 const count=()=>Object.fromEntries($$('.card-counter [data-rank]').map(c=>[c.dataset.rank,Number(c.dataset.count)]));
 const verifyCounter=(total)=>{
   const values=count(), own=$$('.hand-strip [data-card-id]').map(el=>el.dataset.cardId.slice(1));
   check(Object.keys(values).length===13 && Number($('.counter-total strong').textContent)===total,'counter total '+total);
   for(const [rank,n] of Object.entries(values)){
     check(n===4-state.round.playedByRank[rank]-own.filter(r=>r===rank).length,'count '+rank+' = '+n);
   }
 };
 check(!$('.card-counter') && $('.counter-switch').getAttribute('aria-pressed')==='false','default off');
 if (mode==='off') return show();
 await toggle();verifyCounter(39);
 check(['白','黑','独狼'].includes($('.bottom .seat-anchor b').textContent),'role');
 const early=count();
 await toggle();check(!$('.card-counter')&&localStorage.getItem('gx-a3:show-card-counter')==='0','remove counter');
 await toggle();verifyCounter(39);
 check(localStorage.getItem('gx-a3:show-card-counter')==='1','saved on');
 if(mode==='return'||mode==='settled'){
   check($('.bottom .seat-anchor b').textContent==='独狼','double role');
   const cards=$$('.hand-strip [data-card-id]').map(c=>c.dataset.cardId);
   for(const id of ['D4',...cards.filter(c=>c!=='D4')]){
     await wait(()=>!!$('.actions .primary'),'lead');
     await submit([id]);
     if (state.round.phase==='settled') break;
     for(const s of [left,top,host])await send(s,'game:pass');
   }
   await wait(()=>!!$('.settlement'),'settled');
   check($('.outcome').textContent==='独狼胜'&&$('.ranks-table').textContent.includes('独狼'),'settlement labels');
   if(mode==='settled')return {role:$('.outcome').textContent};
   await send(host,'room:start');
   await wait(()=>state.round.handNo===2,'second hand');
   check(Object.values(state.round.playedByRank).every(n=>n===0),'counter reset');
   for(let j=0;j<3;j++) {
     const seat=state.round.current;
     await wait(()=>views[seat]?.you.task.kind==='tribute','tribute '+seat);
     await send([host,null,left,top][seat],'game:tribute',{cards:views[seat].you.task.cards});
   }
   await wait(()=>!!$('.modal .hand-strip'),'return hand');
   await pause(1040);
   const strip=$('.modal .hand-strip');
   check(strip.children.length===16 && strip.scrollWidth<=strip.clientWidth,'all return cards fit');
   check($('.counter-switch').getAttribute('aria-pressed')==='true' && $('.bottom .seat-anchor b').textContent==='黑','next hand identity and switch');
   return {task:state.round.phase,count:strip.children.length,key:strip.querySelector('[data-protected]')?.dataset.cardId};
 }
 if(mode==='hand') return show();
 if(mode==='quick'||mode==='chat'){
   const phrases=['能不能快点啊，我等的花都谢了','给阿姨倒一杯卡布奇诺','我是你队友啊'];
   const received=[];
   host.on('room:chat',m=>{if(m.seat===1) received.push(m.text)});
   const open=async()=>{$('.quick-toggle').click();await wait(()=>!!$('.quick-phrases'),'quick button')};
   await open();
   check($$('.quick-phrases button').map(el=>el.textContent).join()===phrases.join(),'exact phrases');
   check(rect('.quick-phrases').left>=0 && rect('.quick-phrases').right<=innerWidth && rect('.quick-phrases').bottom<innerHeight,'quick position');
   if(mode==='quick') return show();
   window.dispatchEvent(new Event('gx:back',{cancelable:true}));await pause(80);
   check(!$('.quick-phrases')&&!$('.modal'),'back closes phrases only');
   type('.table-composer input','草稿保留');await pause(60);
   for(const text of phrases) {
     await open();
     $$('.quick-phrases button').find(el=>el.textContent===text).click();
     await wait(()=>$('.bottom .speech')?.textContent===text&&received.at(-1)===text,'message '+text);
     check($('.table-composer input').value==='草稿保留'&&!$('.quick-phrases'),'unsent draft');
   }
   check(received.join()===phrases.join(),'single sends');
   $('.table-chat').click();await pause(80);
   check(phrases.every(t=>$('.chat-list').textContent.includes(t)),'chat history');
   $('.chat-open button').click();await pause(90);
   $('.table-composer .btn').click();await wait(()=>received.at(-1)==='草稿保留'&&!$('.table-composer input').value,'regular chat');
   await open();$('.quick-phrases button').click();await wait(()=>$('.bottom .speech')?.textContent===phrases[0],'long bubble');
   return {...show(),received};
 }
 if(mode==='counter'){
   await toggle();await submit(['D4']);
   for(const s of [left,top,host])await send(s,'game:pass');
   await wait(()=>state.round.trickPlays.length===0&&$('.actions .primary'),'reset trick');
   await toggle();verifyCounter(39);
   check(JSON.stringify(count())===JSON.stringify(early),'own play already excluded');
   await toggle();await submit(['C5']);await send(left,'game:play',{cards:['CQ']});
   await wait(()=>state.round.current===3,'opponent play');
   await toggle();verifyCounter(38);check(count().Q===early.Q-1,'opponent decrement');
   await send(top,'game:pass');await send(host,'game:pass');
   await wait(()=>$('.actions .ghost')?.textContent==='过牌','my pass');
   $('.actions .ghost').click();
   await wait(()=>state.round.current===2&&state.round.trickPlays.length===0,'next trick');
   verifyCounter(38);check(count().Q===early.Q-1,'previous tricks');
   await send(left,'game:play',{cards:['SK']});await pause(180);verifyCounter(37);
   check(count().K===early.K-1,'next play');
   return {...show(),counts:count()};
 }

 if(mode==='follow'){
   await send(host,'game:play',{cards:['D4']});await pause(130);$$('.actions .btn').at(-1).click();await wait(()=>state.round.current===2,'pass');
   for(let s of [left,top])await send(s,'game:pass');
   await send(host,'game:play',{cards:['D10','SJ','SQ','CK','SA']});await pause(220);
   await pick(['HQ','SK','HA','C2','S3']);check($('.actions .primary').disabled&&$('.hint-text').textContent.includes('10JQKA'),'bad follow');return show();
 }
 await submit(['D4']);
 if (mode==='waiting') {
   window.advanceTurn=async()=>{for(const s of [left,top,host])await send(s,'game:pass');await wait(()=>!!$('.actions .primary'),'my turn')};
   return show();
 }
 for(const s of [left,top,host])await send(s,'game:pass');
 await wait(()=>state.round.current===1&&!!$('.actions .primary')&&!!$('.actions .ghost')&&$('.actions .ghost').textContent==='取消选择','lead');await pause(120);
 await pick(['HQ','DK','CA','S2','H3']);check($('.actions .primary').disabled&&$('.hint-text').textContent.includes('10JQKA'),'bad straight');
 if(mode==='invalid')return show();
 $('.actions .ghost').click();await pause(100);
 const high=['H10','DJ','HQ','DK','CA'];await pick(high);check(!$('.actions .primary').disabled,'valid straight');
 if(mode==='valid')return show();
 $('.actions .primary').click();await wait(()=>state.round.lastPlay?.kind==='straight','straight submitted');await pause(180);
 const illegal=await left.emitWithAck('game:play',{cards:['CQ','SK','SA','H2','C3']});
 check(illegal.code==='INVALID_PATTERN'&&state.round.current===2,'server rejection');
 if(mode.startsWith("talk")){
   type('.table-composer input','轮到你啦！');await pause(60);$('.table-composer .btn').click(); await pause(60);
   for(const [s,text] of [[host,'再来一局？'],[left,'好厉害！'],[top,'谢谢你的花！']])await send(s,'room:chat',{text});
   if(mode!=='talk')$('.ring-'+mode.slice(4)+' .seat-interact').click();
 }
 await pause(200);
 return {...show(),rejected:illegal.code}
})()

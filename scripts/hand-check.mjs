import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

// Exercise real touch input, including Android-style cancellation and turn changes.
export async function checkHand(send, sleep, mode) {
  async function js(expression) {
    const res = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
    if (res.exceptionDetails) throw Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res.result.value;
  }
  await send('Page.bringToFront');
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Performance.enable');
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const selector = mode === 'return' ? '.modal .hand-strip' : '.bottom .hand-strip';
  const state = () => js(`(()=>{
    const root=document.querySelector('${selector}'), nodes=[...root.querySelectorAll('[data-card-id]')];
    const ids=arr=>arr.map(b=>b.dataset.cardId);
    return {
      order:ids(nodes), selected:ids(nodes.filter(b=>b.getAttribute('aria-pressed')==='true')).sort(),
      points:nodes.map(b=>{const r=b.getBoundingClientRect();return {x:r.left+7,y:r.top+25}}),
      overflow:root.scrollWidth-root.clientWidth, moving:root.querySelector('.moving')?.dataset.cardId,
      sorting:root.classList.contains('sorting'), counter:document.querySelector('.card-counter')?.innerText
    };
  })()`);
  const fire = (type,x,y) => send('Input.dispatchTouchEvent', {
    type, touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}]
  });
  async function tap(i,dx=0) {
    const {x,y} = (await state()).points[i];
    await fire('touchStart',x,y);
    if (dx) await fire('touchMove',x+dx,y);
    await fire('touchEnd'); await sleep(170);
  }
  let captured = false;
  async function gesture(from,to,{cancel=false,select=false,handoff=false}={}) {
    await send('Page.bringToFront');
    const before = await state();
    const start=before.points[from], finish=before.points[to];
    await js(`window.mutations=0;window.obs?.disconnect();window.obs=new MutationObserver(r=>window.mutations+=r.length);
      obs.observe(document.querySelector('${selector}'),{childList:true})`);
    const stats = await metrics();
    await fire('touchStart',start.x,start.y);
    if (select) await fire('touchMove',start.x,start.y-22);
    for (let i=1;i<=18;i++) {
      await fire('touchMove',start.x+(finish.x-start.x)*i/18,start.y-(select?22:0));
      if (handoff && i===7) await js('window.advanceTurn()');
      if (!select && i===10 && process.env.DRAG_SHOT && !captured) {
        await sleep(60);
        const capture=await send('Page.captureScreenshot',{format:'png'});
        writeFileSync(process.env.DRAG_SHOT,Buffer.from(capture.data,'base64'));
        captured=true;
      }
    }
    await sleep(48);
    const preview=await state();
    const mutations=await js('window.mutations');
    const layouts=(await metrics()).LayoutCount-stats.LayoutCount;
    await fire(cancel?'touchCancel':'touchEnd');
    await sleep(175);
    const after = await state();
    assert.equal(mutations,0,'no DOM reorder before release');
    assert.equal(preview.moving,select?undefined:before.order[from],'visible card follows the finger');
    assert.equal(after.moving,undefined,'preview cleared');
    const expected=before.order.slice();
    if (!select && !cancel) expected.splice(to,0,expected.splice(from,1)[0]);
    assert.deepEqual(after.order,expected,'only one card changes position');
    if (!select) assert.deepEqual(after.selected,before.selected,'drag preserves selected ids');
    assert.equal(after.counter,before.counter,'sorting never affects counts');
    assert.equal(after.overflow,0,'hand fits');
    console.log('PASS',select?'range':handoff?'turn during drag':cancel?'cancel':'drag',from,to,{mutations,layouts});
    return after;
  }

  const initial=await state();
  assert.equal(initial.sorting,false,'no mode required');
  const last=initial.order.length-1;
  assert.ok(last>=4,'expected a full hand');
  if (mode==='waiting') {
    assert.equal(await js("!!document.querySelector('.actions .primary')"),false);
    await tap(0);
    assert.deepEqual((await state()).selected,[],'off-turn tap does nothing');
  }
  if (mode==='selected') assert.equal(initial.selected.length,5);
  await gesture(0,last);
  await gesture(last,0,{cancel:true});
  await gesture(last,0,{handoff:mode==='waiting'});
  assert.deepEqual((await state()).order,initial.order);
  if (mode==='return') {
    const blocked=await js(`Array.from(document.querySelectorAll('${selector} button')).findIndex(b=>b.dataset.protected)`);
    if (blocked>=0) {
      await tap(blocked);
      assert.deepEqual((await state()).selected,[]);
      await gesture(blocked,blocked===0?last:0);
    }
    const legal=await js(`Array.from(document.querySelectorAll('${selector} button')).findIndex(b=>!b.dataset.protected)`);
    await tap(legal);
    assert.equal((await state()).selected.length,1);
    assert.equal(await js("document.querySelector('.modal .primary').disabled"),false);
    await js("document.querySelector('.modal .primary').click()");
    await sleep(230);
    return;
  }
  if (mode==='selected') {
    const from=initial.order.indexOf(initial.selected[0]);
    await gesture(from,from>2?0:last);
    assert.equal(await js("document.querySelector('.actions .primary').disabled"),false,'play stays valid');
  }
  if (mode==='full'||mode==='waiting') {
    assert.equal(await js("!!document.querySelector('.actions .primary')"),true,'own turn');
    assert.equal((await gesture(0,4,{select:true})).selected.length,5);
    assert.equal((await gesture(0,4,{select:true})).selected.length,0);
    await tap(0,3);
    assert.equal((await state()).selected.length,1,'slight tap drift');
    await gesture(0,4);
    await tap(4);
    assert.equal((await state()).selected.length,0,'deselect moved card');
    await gesture(4,0);
    assert.deepEqual((await state()).order,initial.order,'no accidental play');
    const click=async s=>{await js(`document.querySelector('${s}').click()`);await sleep(170)};
    await click('.swap-toggle');await tap(0);await tap(2);await click('.swap-toggle');
    const swapped=initial.order.slice();
    [swapped[0],swapped[2]]=[swapped[2],swapped[0]];
    assert.deepEqual((await state()).order,swapped,'tap exchange still available');
    await click('.sort-hand');
    assert.deepEqual((await state()).order,initial.order,'restore sort');
    await click('[aria-label="更多"]');
    await js(`[...document.querySelectorAll('button')].find(b=>b.textContent==='返回大厅').click()`);await sleep(150);
    assert.ok(await js(`!!document.querySelector('[role="alertdialog"]')`),'confirm exit');
    await click('[role="alertdialog"] button');
    assert.ok(await js(`document.querySelector('.my-hand')?.scrollWidth<=document.querySelector('.my-hand')?.clientWidth &&
      document.documentElement.scrollWidth===innerWidth && document.querySelector('.room-meta').offsetHeight<60 &&
      document.querySelector('.table-top').offsetHeight<=(innerWidth<=575?110:60) &&
      document.querySelector('.table-composer').getBoundingClientRect().right<=innerWidth`),'stable width and header');
  }
  console.log('HAND_CHECK PASS',mode);
}

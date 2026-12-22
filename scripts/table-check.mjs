import assert from 'node:assert/strict';

export async function checkTable(send,sleep,mode,width,height) {
  async function js(expression) {
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  if (mode==='resume') {
    const current=()=>js(`({
      counter:document.querySelector('.counter-switch')?.getAttribute('aria-pressed'),
      cards:[...document.querySelectorAll('.bottom [data-card-id]')].map(b=>b.dataset.cardId).sort(),
      counts:[...document.querySelectorAll('.card-counter [data-count]')].map(c=>c.dataset.count),
      total:document.querySelector('.counter-total strong')?.textContent
    })`);
    for(const enabled of [true,false]){
      const before=await current();
      assert.equal(before.counter,String(enabled));
      if(enabled) assert.equal(before.total,'37');
      await send('Page.reload',{ignoreCache:true});
      await sleep(1200);
      for(let i=0;i<40 && !(await current()).cards.length;i++) await sleep(100);
      assert.deepEqual(await current(),before,'counter and hand restored on reconnect');
      await js("document.querySelector('.counter-switch').click()");
      await sleep(100);
    }
    assert.equal((await current()).total,'37');
    console.log('PASS reconnect after multiple tricks, both counter preferences');
    return;
  }

  assert.equal(mode,'resize');
  const dims=[
    [320,480],[320,520],[320,568],[344,700],[350,640],[360,640],[360,720],[375,667],[390,844],[402,874],
    [412,915],[430,932],[480,800],[540,960],[575,860],[576,880],[600,960],[640,960],[740,1024],[768,1024],
    [980,1120],[981,1120],[1200,760],[1366,768],[1440,900],
    [568,320],[640,360],[667,375],[720,360],[800,360],[844,390],[915,412],[1024,480]
  ];
  const resize=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  const failures=[];
  for(const [w,h] of dims){
    await resize(w,h); await sleep(55);
    const result=await js(`(()=>{
      const $=s=>document.querySelector(s),box=s=>$(s)?.getBoundingClientRect();
      const check=[], overlap=(a,b)=>a&&b&&a.right>b.left+1&&b.right>a.left+1&&a.bottom>b.top+1&&b.bottom>a.top+1;
      for(const selector of ['.table-composer','.top-actions','.room-meta','.bottom .seat-anchor','.hand-tools',
        '.card-counter','.bottom .hand-strip','.mobile-action-bar','.quick-phrases','.ring-left','.ring-right','.ring-top']){
        const el=$(selector),b=box(selector);if(!el)continue;
        if(b.left< -1||b.top< -1||b.right>innerWidth+1||b.bottom>innerHeight+1||
          (!selector.startsWith('.ring-') && el.scrollWidth-el.clientWidth>1))check.push(selector);
      }
      // The gift icon and live speech intentionally extend beyond a seat's border.
      for(const el of document.querySelectorAll('.seat-interact svg,.interaction-menu,.speech')) {
        const b=el.getBoundingClientRect();
        if(b.left< -1 || b.right>innerWidth+1 || b.top< -1 || b.bottom>innerHeight+1)check.push('seat overlay '+el.tagName);
      }
      if(document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight)check.push('page scroll');
      if(box('.table-top').height>(innerWidth<=575?110:60)) check.push('header');
      for(const [a,b] of [['.bottom .seat-anchor','.hand-tools'],['.bottom .hand-strip','.actions'],['.card-counter','.hand-tools'],
        ['.ring-left','.ring-top'],['.ring-left','.last-play .playing-card'],['.ring-right','.last-play .playing-card:last-child'],
        ['.ring-top','.last-play'],['.seats-ring','.hand-tools'],['.table-composer','.room-meta'],['.table-composer','.top-actions']]){
        if(overlap(box(a),box(b)))check.push(a+' vs '+b);
      }
      const c=box('.card-counter [data-rank="10"]');
      if(c && (c.width<15||c.height<22))check.push('counter too small '+c.width);
      if(box('.table-composer input').width<68)check.push('composer too narrow');
      return check;
    })()`);
    if(result.length)failures.push([w,h,result]);
  }
  await resize(width,height);
  console.log('Checked',dims.length,'viewports. Issues',JSON.stringify(failures));
  assert.equal(failures.length,0);
}

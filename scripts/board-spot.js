(async () => {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const setVal = (el, value) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
  await pause(250);
  setVal(document.querySelector('.topbar-nickname input'), '测试' + Math.floor(Math.random()*9999));
  await pause(100);
  const btn = t => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === t);
  btn('创建房间').click(); await pause(500);
  for (let i = 1; i <= 3; i++) { const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('添加人机')); b.click(); await pause(850); }
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '准备').click(); await pause(500);
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '开始对局').click(); await pause(1200);
  const hand = document.querySelector('[data-testid="my-hand"]');
  const cards = [...hand.querySelectorAll('[data-card-id]')];
  const before = cards.map(c => c.dataset.cardId).join(',');
  // 换位模式：点第一张和第三张交换，10s超时前完成真实服务器开局
  btn('换位').click(); await pause(80);
  cards[0].click(); await pause(60); cards[2].click(); await pause(100);
  const swapped = [...hand.querySelectorAll('[data-card-id]')].map(c => c.dataset.cardId).join(',');
  const expected = before.split(',');
  [expected[0],expected[2]] = [expected[2],expected[0]];
  if (expected.join(',') !== swapped) throw Error('tap swap failed');
  btn('完成').click(); await pause(80);
  return { swapped, h: innerHeight, sh: document.documentElement.scrollHeight };
})()

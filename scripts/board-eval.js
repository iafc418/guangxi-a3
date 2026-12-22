(async () => {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const setVal = (el, value) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const click = text => { const el = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text); if (!el) throw Error('missing button: ' + text); el.click(); return el; };
  await pause(350);
  setVal(document.querySelector('.topbar-nickname input'), '测试' + Math.floor(Math.random()*9999));
  await pause(150);
  click('创建房间');
  await pause(600);
  for (let i = 1; i <= 3; i++) {
    const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('添加人机'));
    if (!b) throw Error('no add bot');
    b.click(); await pause(850);
  }
  const ready = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '准备'); if (!ready) throw Error('no ready'); ready.click(); await pause(600);
  const start = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '开始对局'); if (!start || start.disabled) throw Error('no start ' + (start?.disabled)); start.click(); await pause(900);
  return 'started';
})()

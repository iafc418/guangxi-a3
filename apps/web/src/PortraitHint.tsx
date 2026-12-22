import { useEffect, useRef, useState } from 'react';
import { isNative } from './socket.js';
import './orientation.css';

// Android keeps its Activity portrait lock. On Web, never interrupt a card gesture
// with a fullscreen request or ask for permission to read motion sensors.
export function PortraitHint() {
  const retry = useRef<() => void>(() => {});
  const [show, setShow] = useState(false);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (isNative || !(navigator.maxTouchPoints || matchMedia('(pointer: coarse)').matches)) return;
    const orientation = screen.orientation;
    const update = () => {
      const sideways = orientation?.type?.startsWith('landscape') ||
        (innerWidth > innerHeight && !document.activeElement?.matches('input,textarea,[contenteditable]'));
      setShow(sideways);
      if (!sideways) setManual(false);
    };
    update();
    orientation?.addEventListener?.('change', update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('resize', update);
    return () => {
      orientation?.removeEventListener?.('change', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  useEffect(() => {
    if (isNative) return;
    let active = true;
    let locked = false;
    const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: 'portrait') => Promise<void> };
    const restore = async () => {
      try {
        if (!orientation?.lock) throw Error('unsupported');
        await orientation.lock('portrait');
        if (!active) orientation.unlock(); else locked = true;
      } catch { if (active) setManual(true); }
    };
    retry.current = restore;
    return () => {
      active = false;
      retry.current = () => {};
      if (locked) orientation.unlock?.();
    };
  }, []);
  if (!show) return null;
  return <div className="orientation-hint" role="status">
    <span>{manual ? '浏览器无法锁定方向，请将手机竖起' : '请竖屏游玩'}</span>
    {!manual && <button className="btn ghost small orientation-hint-btn" onClick={() => retry.current()}>恢复竖屏</button>}
  </div>;
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { generateQrSvg } from '../src/qr.ts';
import { parseInvite } from '../src/endpoint.ts';

for (const origin of ['http://192.168.43.1:8787','https://game.example.org']) {
  test(`offline QR round trip: ${origin}`, async () => {
    const text = `${origin}/room/0094`;
    const svg = await generateQrSvg(text, 176);
    assert.match(svg, /^<svg/);
    const { modules } = QRCode.create(text, {errorCorrectionLevel:'M'});
    const n = (modules.size + 8) * 5;
    const pixels = new Uint8ClampedArray(n*n*4).fill(255);
    for (let i = 0; i < n*n; i++) {
      const x = Math.floor(i%n/5)-4, y = Math.floor(i/n/5)-4;
      if (x>=0 && x<modules.size && y>=0 && y<modules.size && modules.get(y,x)) pixels.fill(0,i*4,i*4+3);
    }
    const qr = jsQR(pixels,n,n,{ inversionAttempts:'dontInvert' });
    assert.deepEqual(parseInvite(qr!.data,true),{origin,code:'0094'});
  });
}

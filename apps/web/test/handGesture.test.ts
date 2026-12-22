import test from 'node:test';
import assert from 'node:assert/strict';
import { direction, nearestSlot, reorder, sweep } from '../src/handGesture.js';
const cards = Array.from({length:16},(_,i)=>i);
test('tap threshold and vertical cancellation',()=>{
  assert.equal(direction(7,0),'tap'); assert.equal(direction(-8,0),'drag'); assert.equal(direction(3,8),'cancel');
});
test('fixed slots clamp both ends and handle overlap',()=>{
  const xs=[8,27,46]; assert.equal(nearestSlot(xs,-20),0); assert.equal(nearestSlot(xs,39),2); assert.equal(nearestSlot(xs,90),2);
});
test('first to last and back without mutating the original',()=>{
  const moved=reorder(cards,0,15); assert.equal(moved[15],0); assert.deepEqual(reorder(moved,15,0),cards); assert.equal(cards[0],0);
});
test('reverse sweep recomputes from initial selection',()=>{
  const base=new Set([9]); assert.deepEqual(sweep(cards,base,4,1),new Set([1,2,3,4,9]));
  assert.deepEqual(sweep(cards,base,4,3),new Set([3,4,9]));assert.equal(base.size,1);
});
test('starting on raised card clears range only',()=>assert.deepEqual(sweep(cards,new Set([2,3,7]),2,5),new Set([7])));

test('a horizontal drag sorts with or without selection permission', () => {
  for (const canSweep of [false, true]) {
    assert.equal(direction(10, -6, canSweep), 'drag');
    assert.equal(direction(-16, 4, canSweep), 'drag');
    assert.equal(direction(14, -14, canSweep), 'drag');
    assert.equal(direction(2, 3, canSweep), 'tap');
    assert.equal(direction(0, 14, canSweep), 'cancel');
  }
});
test('upward start reserves range selection for playable cards only', () => {
  assert.equal(direction(2, -10), 'pending');
  assert.equal(direction(0, -14), 'sweep');
  assert.equal(direction(-6, -20), 'sweep');
  assert.equal(direction(0, -25, false), 'pending');
  assert.equal(direction(9, -25, false), 'drag');
});

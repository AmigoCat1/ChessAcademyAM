import test from 'node:test';
import assert from 'node:assert/strict';
import {livePosition,displayEvaluation} from '../static/live-position.js';
import {tutorText} from '../static/move-tutor.js';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('latest board wins when search responses arrive out of order',async()=>{
  const pending=[],seen=[];
  const live=livePosition(v=>seen.push(v.text),(fen)=>new Promise(resolve=>pending.push(resolve)));
  live.set({fen:'first',history:[]});await pause(200);
  live.set({fen:'second',history:[]});await pause(200);
  pending[1]({lines:[{cp:-80}]});await pause(0);
  pending[0]({lines:[{cp:300}]});await pause(0);
  assert.match(seen.at(-1),/-0.80/);live.stop();
});
test('terminal and mate use white perspective',()=>{
  assert.equal(displayEvaluation({ended:true,status:'Мат · 0-1'}).white,0);
  assert.equal(displayEvaluation({ended:true,status:'Пат · 1/2-1/2'}).white,50);
  assert.match(displayEvaluation({}, {mate:-3}).text,/чёрные/);
});
test('task goal does not override objective move classification',()=>{
  assert.match(tutorText({category:'Good',comparable:true,color:'b',number:3,san:'a6',explanation:'пример',played:{pv:['a6','d4']}}),/3… a6 — Хороший ход/);
});

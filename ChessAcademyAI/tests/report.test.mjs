import test from 'node:test';
import assert from 'node:assert/strict';
import {totals,clockAt,sqIndex,boardSquares,advantage,score} from '../static/report-model.js';
test('per-colour counts and PGN clocks',()=>{
 const r=[{color:'w',category:'Mistake',clockSeconds:584},{color:'b',category:'Best',clockSeconds:587}];
 assert.equal(totals(r).w.Mistake,1);assert.equal(totals(r).b.Best,1);
 assert.equal(clockAt(r,2,'w','600'),584);assert.equal(clockAt(r,1,'b','600'),600);
 assert.equal(clockAt([{color:'w'}],1,'w','600'),null);
});
test('board orientation and signed advantage',()=>{
 assert.equal(sqIndex('a8',false),0);assert.equal(sqIndex('h1',true),0);
 assert.equal(boardSquares('8/8/8/8/8/8/8/7K w - - 0 1')[63],'K');
 assert.equal(advantage({mate:-2}),-1);assert.equal(score({cp:32}),'+0.32');
});

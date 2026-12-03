import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingRecord, deriveDrills} from '../static/personal.js';
test('streak schedules and resets',()=>{
 let record = trainingRecord(null,true,0);
 assert.equal(record.due,86400000);
 record=trainingRecord(record,true,1000);assert.equal(record.due,1000+3*86400000);
 record=trainingRecord(record,false,2000);assert.deepEqual(record,{attempts:3,correct:2,streak:0,last:2000,due:602000});
});
test('rechecked mistakes only; deduplication',()=>{
 const row={deepChecked:true,unique:true,comparable:true,stable:true,winLoss:12,gap:9,best:{uci:'e2e4'},uci:'f2f3',fen:'sample',legalCount:20};
 const rows=[row,row,{...row,fen:'other',stable:false}];
 assert.equal(deriveDrills([{review:{moves:rows}}]).length,1);
});
import {personalStats} from '../static/stats.js';
test('personal stats count only explicitly selected sides and comparable moves',()=>{
 const row={color:'b',category:'Blunder',comparable:true,accuracy:15,phase:'Дебют',missedMate:true};
 const g={id:'g',review:{moves:[row,{...row,color:'w'},{...row,category:'Forced'},{...row,comparable:false}]}};
 assert.equal(personalStats([g],{}).scored,0);
 const s=personalStats([g],{g:'b'});assert.equal(s.scored,1);assert.equal(s.missedMates,1);assert.equal(s.stages.get('Дебют').sum,15);
});

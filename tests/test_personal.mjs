import test from 'node:test';
import assert from 'node:assert/strict';
import {personalStats} from '../static/stats.js';
test('personal stats count only explicitly selected sides and comparable moves',()=>{
 const row={color:'b',category:'Blunder',comparable:true,accuracy:15,phase:'Дебют',missedMate:true};
 const g={id:'g',review:{moves:[row,{...row,color:'w'},{...row,category:'Forced'},{...row,comparable:false}]}};
 assert.equal(personalStats([g],{}).scored,0);
 const s=personalStats([g],{g:'b'});assert.equal(s.scored,1);assert.equal(s.missedMates,1);assert.equal(s.stages.get('Дебют').sum,15);
});
test('filters isolate the player and attribute loss to the moving piece',()=>{
 const row={fen:'4k3/8/8/8/8/2N5/8/4K3 w - - 0 1',uci:'c3b5',color:'w',accuracy:82,cpLoss:17,comparable:true};
 const game={id:'a',date:50,headers:{Opening:'Scotch'},review:{moves:[row]}};
 const stats=filters=>personalStats([game],{a:'w'},filters);
 assert.equal(stats({opening:'Scotch',since:50}).pieces.get('Конь').sum,82);
 assert.equal(stats({}).meanLoss,17);
 for(const filters of [{color:'b'},{opening:'French'},{since:51}])assert.equal(stats(filters).meanLoss,null);
});

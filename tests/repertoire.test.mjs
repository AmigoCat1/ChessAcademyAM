import assert from 'node:assert/strict';
import test from 'node:test';
import {acceptAlternative,chooseOpponent,opponentMode} from '../static/repertoire-logic.js';
test('grades within model tolerance only at comparable depth and preserves mate',()=>{
  const row={comparable:true,missedMate:false,winLoss:3};
  assert.equal(acceptAlternative(row),true);
  for(const patch of [{missedMate:true},{comparable:false},{winLoss:3.1},{winLoss:NaN}])
    assert.equal(acceptAlternative({...row,...patch}),false);
});
test('main line, branch, legal surprise and end of branch',()=>{
  const b={variations:[{uci:'a2a4'},{uci:'b2b4'}],legal:['a2a4','b2b4','c2c4']};
  assert.equal(chooseOpponent(b,'main',true).uci,'a2a4');
  assert.equal(chooseOpponent(b,'branches',false,()=>.8).uci,'b2b4');
  assert.deepEqual(chooseOpponent(b,'surprise',true),{uci:'c2c4',outside:true});
  assert.equal(chooseOpponent({variations:[],legal:[]},'main',false),null);
});
test('difficulty increases with completed lessons',()=>{
  assert.deepEqual([0,1,2,3].map(n=>opponentMode('adaptive',n)),['main','branches','branches','surprise']);
  assert.equal(opponentMode('main',9),'main');
});

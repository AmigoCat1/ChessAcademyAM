import {livePosition,paintEvaluation} from './live-position.js';
const automatic=livePosition(value=>paintEvaluation(value));
window.addEventListener('pagehide',()=>automatic.stop());
import {piece} from './pieces.js';
const $ = id => document.getElementById(id);
const el = (tag, value) => {const node=document.createElement(tag); node.textContent=value; return node;};
let game, rootFen = new URLSearchParams(location.search).get('fen') || '', epoch = 0;
async function post(path, payload){
  const response = await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data = await response.json(); if (!response.ok) throw Error(data.error); return data;
}
async function openBoard(payload){
  const version=++epoch;
  try {
    const next=await post('board',payload);
    if(version!==epoch)return;
    game=next;automatic.set(game);
    $('position').replaceChildren();
    for(let rank=8;rank;rank--) for(let file=0;file<8;file++){
      const square='abcdefgh'[file]+rank, symbol=game.squares[square], cell=el('span','');
      if((rank+file)%2===1)cell.className='dark';
      cell.title=square;
      if(symbol)cell.innerHTML=piece(symbol);
      $('position').append(cell);
    }
    $('name').textContent=game.opening?.name || 'Дебютная позиция';
    $('route').textContent=game.history.map(m=>(m.color==='w'?m.number+'. ':'')+m.san).join(' ');
    $('fen').value=game.fen;
    $('back').disabled=!game.path.length;
    await populate();
  } catch(e){if(version===epoch)$('status').textContent=e.message;}
}
async function populate(){
  const version=++epoch, source=$('source').value;
  $('results').replaceChildren(); $('examples').replaceChildren();
  $('ratings').disabled=$('speeds').disabled=source==='local';
  $('status').textContent='Загружаем статистику…';
  try {
    const games=source==='local'?(JSON.parse(localStorage.getItem('chess-academy-v1')||'{}').games||[]).map(g=>g.pgn):[];
    const result=await post('explorer',{fen:game.fen,source,games,ratings:$('ratings').value,speeds:$('speeds').value});
    if(version!==epoch)return;
    $('status').textContent=result.total?'Партий с продолжением из этой позиции: '+result.total:'В выбранной базе нет завершённых партий с продолжением из этой позиции.';
    if(result.moves.length){
      const table=el('table',''), head=table.createTHead().insertRow();
      for(const h of ['Ход','Частота','1–0','½–½','0–1'])head.append(el('th',h));
      const body=table.createTBody();
      for(const m of result.moves){
        const row=body.insertRow(), btn=el('button',m.san), count=m.white+m.draws+m.black;
        btn.onclick=()=>openBoard({pgn:game.pgn,path:game.path,move:m.uci}); row.insertCell().append(btn);
        for(const n of [Math.round(100*count/result.total)+'%',m.white,m.draws,m.black])row.insertCell().textContent=n;
      }
      $('results').append(table);
    }
    for(const g of result.examples){
      const label=g.title+' · '+g.result, n=el('p','');
      if(/^[A-Za-z0-9]{8}$/.test(g.id||'')){const a=el('a',label);a.href='https://lichess.org/'+g.id;n.append(a);}else n.textContent=label;
      $('examples').append(n);
    }
    if(!result.examples.length)$('examples').textContent='Нет примеров в выборке.';
  } catch(e){if(version===epoch)$('status').textContent=e.message;}
}
for(const r of [400,1000,1200,1400,1600,1800,2000,2200,2500])$('ratings').add(new Option(r,r));
for(const id of ['source','ratings','speeds'])$(id).onchange=()=>game&&populate();
$('back').onclick=()=>openBoard({pgn:game.pgn,path:game.path.slice(0,-1)});
$('reset').onclick=()=>openBoard({fen:rootFen});
$('fen-form').onsubmit=e=>{e.preventDefault();rootFen=$('fen').value;openBoard({fen:rootFen});};
openBoard({fen:rootFen});

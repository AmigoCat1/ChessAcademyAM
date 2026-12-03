import {analyzeInWorker} from './worker-engine.js';

export function displayEvaluation(board,line,error) {
  if (board?.ended) {
    const white=board.status.endsWith('1-0'), black=board.status.endsWith('0-1');
    return {white: white?100:black?0:50, text:board.status};
  }
  if (!line) return {white:null,text:error||'Stockfish считает…'};
  const cp=line.cp, mate=line.mate;
  const text=mate!=null?'Мат за '+Math.abs(mate)+' · '+(mate>0?'белые':'чёрные'):
    (cp>0?'+':'')+(cp/100).toFixed(2)+' · '+(cp===0?'равенство':cp>0?'в пользу белых':'в пользу чёрных');
  return {white:mate!=null?(mate>0?100:0):50+49*Math.tanh(cp/450),text};
}

// One outstanding search per board surface. Navigation invalidates cached callbacks too.
export function livePosition(onChange, search=analyzeInWorker) {
  let sequence=0, controller,timer;
  function stop(){sequence++;clearTimeout(timer);controller?.abort();}
  function set(board,settings={}) {
    stop();const id=sequence;
    onChange(displayEvaluation(board));
    if(!board||board.ended)return;
    controller=new AbortController();
    const signal=controller.signal;
    timer=setTimeout(async()=>{
      try{
        const result=await search(board.startFen||board.fen,{...settings,multiPV:1},{signal,moves:board.history.map(m=>m.uci)});
        if(id===sequence)onChange(displayEvaluation(board,result.lines[0], 'Нет оценки'));
      }catch(e){if(id===sequence)onChange(displayEvaluation(board,null,e.message));}
    },150);
  }
  return {stop,set};
}

export function paintEvaluation(value,flipped=false) {
  const label=document.querySelector('[data-live-label]');
  if(label)label.textContent=value.text;
  const bar=document.querySelector('[data-live-bar]');
  if(!bar)return;
  bar.classList.toggle('unknown',value.white==null);
  bar.style.backgroundColor=flipped?'#e3ead6':'#303932';
  bar.title=value.text;
  const fill=bar.firstElementChild;
  fill.style.backgroundColor=flipped?'#303932':'#e3ead6';
  fill.style.height=(value.white==null?0:flipped?100-value.white:value.white)+'%';
}

export const liveBar='<div class="eval unknown" data-live-bar><i></i></div>';
export const liveLabel='<div class="live-caption"><strong>Оценка позиции</strong><span data-live-label aria-live="polite">Stockfish считает…</span></div>';

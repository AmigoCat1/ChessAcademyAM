const labels={Brilliant:'Блестящий ход',Great:'Отличный ход',Best:'Лучший ход',Excellent:'Очень хороший ход',Good:'Хороший ход',Book:'Теоретический ход',Forced:'Вынужденный ход',Inaccuracy:'Неточность',Mistake:'Ошибка',Blunder:'Грубая ошибка',Miss:'Упущенная возможность'};
export function tutorText(row){
  const label=row.comparable?labels[row.category]||row.category:'Предварительная оценка';
  const reply=row.played.pv.slice(1,5).join(' ');
  return row.number+(row.color==='w'?'. ':'… ')+row.san+' — '+label+'.\n'+row.explanation+
    (reply?'\nВозможный ответ и продолжение: '+reply+'.':'');
}

export function tutor(onText){
  let version=0, active=null, timer;
  const remove=id=>fetch('/api/jobs/'+id,{method:'DELETE'}).catch(()=>{});
  function stop(){version++;clearTimeout(timer);if(active)remove(active);active=null;}
  async function json(url,options){const response=await fetch(url,options),data=await response.json();if(!response.ok)throw Error(data.error);return data;}
  function grade(board,path,uci,settings={}){
    stop();const token=version;
    onText('Stockfish сравнивает ход с альтернативами…');
    timer=setTimeout(async()=>{
      let id;
      try{
        let job=await json('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'coach',pgn:board.pgn,path,move:uci,settings:{depth:Math.min(settings.depth||12,16),multiPV:2}})});
        id=job.id;if(token!==version){remove(id);return}active=id;
        while(job.status==='running'||job.status==='queued'){
          await new Promise(r=>setTimeout(r,120));if(token!==version)return;
          job=await json('/api/jobs/'+id);
        }
        if(token!==version)return;
        if(job.status!=='done')throw Error(job.error||'Поиск остановлен.');
        onText(tutorText(job.result),job.result);
      }catch(e){if(token===version)onText('Оценка хода недоступна. '+e.message)}
      finally{if(active===id)active=null}
    },180);
  }
  return {grade,stop};
}

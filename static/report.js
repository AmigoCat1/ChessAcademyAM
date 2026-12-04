import {categories,kind,notation,score,advantage,totals,} from './report-model.js';
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const badge=r=>{const [title,symbol,color]=kind(r);return '<span class="rbadge" style="--tone:'+color+'" title="'+title+'">'+symbol+'</span>'};
const acc=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
const player=(headers,c)=>{const name=headers[c==='w'?'White':'Black'];return name&&name!=='?'?name:c==='w'?'Белые':'Чёрные'};
export function graph(rows,ply){
 const x=i=>6+388*(rows.length===1?.5:i/(rows.length-1));
 const dots=rows.map((r,i)=>({x:x(i),y:40-36*(Number.isFinite(r.whitePercent)?r.whitePercent/50-1:(advantage(r.played)??0)),r}));
 const points=dots.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
 return '<svg data-graph viewBox="0 0 400 80" preserveAspectRatio="none" aria-label="График оценки с точки зрения белых"><rect width="400" height="80" fill="#454941"/><polygon points="0,80 0,'+dots[0].y+' '+points+' 400,'+dots.at(-1).y+' 400,80" fill="#e8e9da"/><path d="M0 40H400" stroke="#939687"/><polyline points="'+points+'" fill="none" stroke="#aaba9c"/>'+ (ply?'<path d="M'+x(ply-1)+' 0v80" stroke="#faca6f" stroke-width="2"/>':'')+dots.map(({x,y,r},i)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(i===ply-1?4:2.8)+'" fill="'+kind(r)[2]+'"><title>'+esc(notation(r))+' · '+kind(r)[0]+' · '+score(r.played)+'</title></circle>').join('')+'</svg>';
}
export function reportTable(review,headers){
  const rows=review.moves, counts=totals(rows);
  const head='<thead><tr><th></th>'+['w','b'].map(c=>'<th>'+esc(player(headers,c))+'</th>').join('')+'</tr></thead>';
  const tr=(name,a,b)=>'<tr><th>'+name+'</th><td>'+a+'</td><td>'+b+'</td></tr>';
  function skill(label,motifs){
   return tr(label,...['w','b'].map(c=>{
    const sample=rows.filter(r=>r.color===c&&r.category!=='Forced'&&r.comparable!==false&&Number.isFinite(r.accuracy)&&r.motifs?.some(m=>motifs.includes(m)));
    return sample.length?acc(sample.reduce((sum,r)=>sum+r.accuracy,0)/sample.length)+' · '+sample.length:'—';
   }));
  }
  const profile=review.model==='academy' ? '<details><summary>Учебные темы</summary><table>'+head+'<tbody>'+
    [...new Set(['w','b'].flatMap(c=>Object.keys(review.summary[c].profile||{})))].map(name=>
      tr(esc(name),...['w','b'].map(c=>{const p=review.summary[c].profile?.[name];return p?acc(p.accuracy)+' · '+p.count+' ход. · ошибок '+p.errors:'—'}))).join('')+'</tbody></table></details>':'';
  return profile+'<table>'+head+'<tbody>'+tr('Точность',acc(review.summary?.w?.accuracy),acc(review.summary?.b?.accuracy))+Object.keys(categories).filter(k=>review.model==="lichess"?["Neutral","Mistake","Blunder","Inaccuracy"].includes(k):k!=="Neutral").map(k=>tr(badge({category:k})+' '+categories[k][0],counts.w[k]||0,counts.b[k]||0)).join('')+'</tbody></table>'+
  '<details><summary>Расширенная статистика</summary><table>'+head+'<tbody>'+tr('Рейтинг из PGN',esc(headers.WhiteElo||'—'),esc(headers.BlackElo||'—'))+tr('Средняя потеря, сп',...['w','b'].map(c=>review.summary?.[c]?.acpl?.toFixed(1)??'—'))+['Дебют','Миттельшпиль','Эндшпиль'].map(stage=>tr(stage,...['w','b'].map(c=>{const a=rows.filter(r=>r.color===c&&r.phase===stage&&r.category!=='Forced'&&r.comparable!==false&&Number.isFinite(r.accuracy));return a.length?acc(a.reduce((s,r)=>s+r.accuracy,0)/a.length):'—'}))).join('')+skill('Комбинации',['fork','pin','skewer','mate','double_check','discovered_check','discovered_attack'])+skill('Стратегия',['development','center','file','passed','bishop_pair','central_pawn','castle'])+'</tbody></table><small>Для комбинаций и стратегии указаны средняя точность и число ходов с распознанным мотивом. Для старого разбора запусти «Вся партия» повторно.</small></details>';
 }

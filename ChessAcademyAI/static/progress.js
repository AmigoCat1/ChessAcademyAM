import {personalStats} from './stats.js';
const el=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node};
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))||fallback}catch{return fallback}}
const games=(read('chess-academy-v1',{}).games||[]).filter(g=>g.review);
const colors=read('academy-player-sides',{});
const $=id=>document.getElementById(id);
const pct=n=>Number.isFinite(n)?n.toLocaleString('ru',{maximumFractionDigits:1})+'%':'—';
for(const game of games){
 const row=el('div'), label=el('label',game.title);row.className='report-game';const sel=el('select');
 for(const [v,t] of [['','Не учитывать'],['w','Я играл белыми'],['b','Я играл чёрными']])sel.add(new Option(t,v));
 sel.value=colors[game.id]||'';sel.setAttribute('aria-label','Мой цвет · '+game.title);
 sel.onchange=()=>{colors[game.id]=sel.value;try{localStorage.setItem('academy-player-sides',JSON.stringify(colors))}catch{$('notice').textContent='Браузер не сохранил выбор цвета.'}render()};
 row.append(label,sel);$('games').append(row);
}
if(!games.length)$('games').append(el('p','Разберите и сохраните хотя бы одну партию.'));
function render(){
 const s=personalStats(games,colors);$('summary').replaceChildren();
 const card=(name,lines)=>{const a=el('article'),u=el('ul');a.append(el('h2',name));for(const l of lines)u.append(el('li',l));a.append(u);$('summary').append(a)};
 const averages=m=>[...m].sort((a,b)=>b[1].n-a[1].n).map(([k,v])=>k+' · '+pct(v.sum/v.n)+' · ходов '+v.n);
 card('Результаты', ['Сопоставимых ходов: '+s.scored,'Ошибок: '+s.mistakes,'Грубых ошибок: '+s.blunders+(s.scored?' ('+pct(s.blunders/s.scored*100)+')':''),'Упущенных матов: '+s.missedMates]);
 card('Средняя точность по стадиям',s.stages.size?averages(s.stages):['Нет выбранных ходов.']);
 card('Средняя точность по дебютам',s.openings.size?averages(s.openings):['Нет выбранных партий.']);
 const meaningful=[...s.stages].filter(([,v])=>v.n>=10).sort((a,b)=>a[1].sum/a[1].n-b[1].sum/b[1].n);
 card('На что обратить внимание',s.trend.length>=3&&meaningful.length>=2?[
 'Ниже всего средняя точность на стадии «'+meaningful[0][0]+'». Пересмотрите критические позиции этой стадии.',
 'Наибольшая средняя точность на стадии «'+meaningful.at(-1)[0]+'».'
 ]:['Для сравнения нужны три выбранные партии и по десять оценённых ходов в двух стадиях.']);
 const dest=$('trend');dest.replaceChildren();if(!s.trend.length){dest.append(el('p','Выберите свой цвет в разобранной партии.'));return;}
 const table=el('table'),h=table.createTHead().insertRow();for(const t of ['Партия','Мой цвет','Точность','Ходов'])h.append(el('th',t));
 const body=table.createTBody();for(const g of s.trend){const row=body.insertRow();for(const t of [g.title,g.side==='w'?'Белые':'Чёрные',pct(g.accuracy),g.scored])row.insertCell().textContent=t;}dest.append(table);
}
render();

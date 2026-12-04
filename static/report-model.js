export const categories={
 Neutral:['Без замечаний','·','#889c8d'],Brilliant:['Блестящий','!!','#2db8ac'],Great:['Замечательный','!','#73b2db'],
 Book:['Теоретический','📖','#bb946e'],Best:['Лучший','★','#8bb655'],
 Excellent:['Отличный','👍','#84ab66'],Good:['Хороший','✓','#98ae88'],
 Inaccuracy:['Неточность','?!','#dfad35'],Mistake:['Ошибка','?','#e38f48'],
 Miss:['Упущенный шанс','×','#d8796d'],Blunder:['Зевок','??','#e35c50'],Forced:['Вынужденный','▪','#83928b']
};
export const kind=r=>categories[r?.category]||['Без оценки','·','#8b938d'];
export const notation=r=>r.number+(r.color==='w'?'. ':'… ')+r.san;
export function score(line){
 if(line?.mate!=null)return (line.mate<0?'−':'')+'M'+Math.abs(line.mate);
 if(!Number.isFinite(line?.cp))return '—';
 return (line.cp>0?'+':'')+(line.cp/100).toFixed(2);
}
export function advantage(line){
 if(line?.mate!=null)return Math.sign(line.mate);
 return Number.isFinite(line?.cp)?Math.tanh(line.cp/400):null;
}
export function totals(rows){
 const counts={w:{},b:{}};
 for(const r of rows)counts[r.color][r.category]=(counts[r.color][r.category]||0)+1;
 return counts;
}
export function boardSquares(fen){
 return fen.split(' ')[0].split('/').flatMap(row=>[...row].flatMap(c=>/[1-8]/.test(c)?Array(+c).fill(null):[c]));
}
export function sqIndex(sq,flip){
 const idx=(8-Number(sq[1]))*8+'abcdefgh'.indexOf(sq[0]);
 return flip?63-idx:idx;
}
export function clockAt(rows,ply,side,control){
 for(let i=ply-1;i>=0;i--)if(rows[i].color===side)return Number.isFinite(rows[i].clockSeconds)?rows[i].clockSeconds:null;
 return rows.some(r=>Number.isFinite(r.clockSeconds))&&/^\d+(\+\d+)?$/.test(control||'')?Number(control.split('+')[0]):null;
}

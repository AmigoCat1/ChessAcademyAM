import {installBoardDrag} from './board-drag.js';
import {kind,notation,clockAt} from './report-model.js';
import {reportTable,graph,badge} from './report.js';
import {livePosition, paintEvaluation, liveBar, liveLabel} from './live-position.js';
import {tutor,tutorText} from './move-tutor.js';
let matePreview=null;
let alternative=null, explanationOpen=false, summaryOpen=false, replay=false, replayTimer, previewRequest=0;
function stopReplay(){ replay=false; clearTimeout(replayTimer); }
function resetReviewView(){
  previewRequest++;
  matePreview=null;
  alternative=null;
  explanationOpen=false;
  summaryOpen=false;
}
function currentGrade(){
  const row=activeReview() || tutorRow;
  return row?.afterFen===state.board?.fen ? row : null;
}
const modelNames={chesscom:"Chess.com Style",lichess:"Lichess Style",academy:"Academy Advanced"};
function modelChoice(){
  const active=state.settings.model || "chesscom";
  if(state.review && !state.review.summaries)return '<p>Сохранён разбор старой версии. Нажми «Вся партия» для сравнения моделей.</p>';
  return '<label class="coach-model">Модель <select id="review-model">'+Object.entries(modelNames).map(([key,name])=>'<option value="'+key+'" '+(key===active?'selected':'')+'>'+name+'</option>').join("")+'</select></label>';
}
function projectReview(review){
  if(!review?.summaries)return review;
  const model=state.settings.model || "chesscom";
  return {...review,model,summary:review.summaries[model],moves:review.moves.map(r=>({...r,...r.scores[model]}))};
}
function comparison(review){
  if(!review.summaries)return "";
  const rows=Object.entries(modelNames).map(([key,name])=>{
    const scores=review.summaries[key];
    return '<tr><th>'+name+'</th>'+["w","b"].map(c=>'<td>'+fmt(scores[c].accuracy,"%")+'</td>').join("")+'</tr>';
  });
  const current=activeReview();
  const reasons=current?.scores?'<p>'+esc(notation(current))+'</p><table><tr><th>Модель</th><th>Ход</th><th>Потеря, п. п.</th></tr>'+
    Object.entries(modelNames).map(([key,name])=>{const v=current.scores[key];return '<tr><th>'+name+'</th><td>'+kind(v)[0]+'</td><td>'+fmt(v.winLoss)+'</td></tr>'}).join("")+'</table>':"";
  const extra=Object.entries(modelNames).map(([key,name])=>{
    const sum=review.summaries[key], counts={};
    for(const r of review.moves){
      const cat=r.scores[key].category;
      counts[cat]??={w:0,b:0};counts[cat][r.color]++;
    }
    const stats=Object.entries(counts).map(([cat,v])=>kind({category:cat})[0]+': '+v.w+' / '+v.b).join(' · ');
    return '<details><summary>'+name+'</summary><p>Белые / чёрные · ACPL '+fmt(sum.w.acpl)+' / '+fmt(sum.b.acpl)+'</p><p>'+esc(stats)+'</p>'+
      (key==='chesscom'?'<p>Уровень игры за партию: '+(sum.w.gameRating??'мало ходов')+' / '+(sum.b.gameRating??'мало ходов')+'. Примерная оценка, ошибка в проверочной выборке около 380 пунктов.</p>':'')+'</details>';
  }).join("");
  return '<details><summary>Сравнить модели</summary><p>Chess.com Style считает потерянные шансы с учётом рейтингов. Lichess учитывает перепады оценки. Academy выделяет трудные решения.</p>'+
    (review.neutralRating?'<p>В PGN нет двух рейтингов. Использована нейтральная оценка.</p>':'')+
    '<table><tr><th>Точность</th><th>Белые</th><th>Чёрные</th></tr>'+rows.join("")+'</table>'+reasons+extra+'<small>Версия '+esc(review.modelVersion)+' · '+esc(review.engine)+' · глубина '+Math.min(...review.moves.map(r=>r.best.depth))+'–'+Math.max(...review.moves.map(r=>r.best.depth))+'</small></details>';
}
function shortText(row){
  return row.brief || (row.explanation || "").split("\n").find(line=>line && !/Stockfish|модельных|расчёту|Движок/.test(line)) || "Посмотри продолжение на доске.";
}
function mateNote(line, side){
  if(!line?.mate)return "";
  const winner=line.mate>0?"w":"b";
  const plies=matePreview?.plies || 1;
  const used=winner===side ? Math.ceil(plies/2) : Math.floor(plies/2);
  const n=Math.max(0,Math.abs(line.mate)-used);
  const word=n%10===1 && n%100!==11?"ход":n%10>=2 && n%10<=4 && !(n%100>=12 && n%100<=14)?"хода":"ходов";
  const note=n===0?"Мат на доске":"Возможен мат за "+n+" "+word+" · атакуют "+(winner==="w"?"белые":"чёрные");
  const back=matePreview?button("mate-back","К сыгранному ходу","","choice"):"";
  if(line.pv.length<2)return '<span class="mate-note">'+note+'</span>'+back;
  const chip=(step,label,current=false,disabled=false,extra="")=>
    '<button type="button" class="choice" '+extra+' data-mate-step="'+step+'"'+
    (current?' aria-current="step"':'')+(disabled?' disabled':'')+'>'+esc(label)+'</button>';
  const first=Number(currentGrade().fen.split(" ")[5]);
  const moves=line.pv.map((san,i)=>{
    const offset=i+(side==="b"?1:0);
    return chip(i+1,(first+Math.floor(offset/2))+(offset%2?"… ":". ")+san,plies===i+1);
  }).join("");
  return '<span class="mate-note">'+note+'</span><div class="mate-line" role="group" aria-label="Ходы к мату"><strong>Ходы к мату</strong>'+
    '<div class="mate-steps">'+moves+'</div><div class="mate-controls">'+chip(plies-1,"← Назад",false,plies===1,'data-mate-nav="prev"')+
    chip(plies+1,"Вперёд →",false,plies===line.pv.length,'data-mate-nav="next"')+back+'</div></div>';
}
async function inspectMate(plies){
  const row=currentGrade(), line=alternative?row?.best:row?.played;
  if(!line?.mate || !Number.isInteger(plies) || plies<1 || plies>line.pv.length)return;
  const token=++previewRequest;
  if(plies===1){
    matePreview=null;
    automatic.set(alternative || state.board,state.settings);
    return render();
  }
  const pgn='[SetUp "1"]\n[FEN "'+row.fen+'"]\n\n'+line.pv.slice(0,plies).join(" ")+" *";
  const board=await api("board",{pgn,path:Array(plies).fill(0)});
  if(token!==previewRequest || currentGrade()!==row)return;
  matePreview={board,plies};
  automatic.set(board,state.settings);
  render();
}
function coachPanel(){
  const row=currentGrade(), moves=state.review?.moves, ply=state.board?.path.length || 0;
  if(!row && !moves?.length)return modelChoice()+(state.board?.lastMove?gradeBox():"");
  const line=alternative?row?.best:row?.played;
  const title=matePreview ? "Вариант мата · "+line.pv[matePreview.plies-1] : row ? (alternative?"Лучший ход · "+row.best.san:notation(row)+" · "+kind(row)[0]) : "Выбери ход для разбора";
  const last=mainPath() && ply===moves?.length;
  return '<section class="panel rpanel"><div class="panel-body">'+modelChoice()+'<div class="between"><strong>'+
    (row?badge(alternative?{category:"Best"}:row)+" ":"")+esc(title)+'</strong><b>'+esc(line?score(line):"")+'</b></div>'+mateNote(line,row?.color)+(row&&!matePreview?'<p class="coach-simple">'+esc(alternative?row.bestExplanation:shortText(row))+'</p>':'')+'<div class="actions coach-actions">'+
    (row?button("explain",explanationOpen?"Скрыть пояснение":"Объяснить","","choice"):"")+
    (row && row.best.uci!==row.uci?button("alternative",alternative?"К ходу партии":"Лучший","","choice"):"")+
    (!alternative && (last || state.board?.variations?.length)?button(last?"report":"next",last?"Итоги":"Далее","","primary"):"")+
    '</div>'+(explanationOpen&&row?'<div class="rwhy">'+esc("Возможное продолжение: "+((alternative?row.best:row.played).pv.slice(1,6).join(" ") || "партия окончена"))+'</div>':"")+

    (moves?.length?graph(moves,mainPath()?ply:0)+button("replay",replay?"Пауза":"Автопоказ","","choice"):"")+
    (moves?.length?comparison(state.review):"")+
    (summaryOpen&&moves?.length?reportTable(state.review,state.board.headers)+criticalMoves(moves)+button("focus","К ключевому ходу","","choice"):"")+
    '</div></section>';
}
function criticalMoves(moves){
  const buttons=moves.filter(critical).map(row=>'<button class="choice" data-ply="'+Number(row.ply)+'">'+esc(notation(row))+' · '+kind(row)[0]+'</button>');
  return buttons.length?'<h3>Критические позиции</h3><div class="chips">'+buttons.join("")+'</div>':"";
}
async function toggleAlternative(){
  const row=currentGrade(), token=++previewRequest;
  if(!row)return;
  if(alternative)alternative=null;
  else {
    const view=await api("board",{fen:row.fen,move:row.best.uci});
    if(token!==previewRequest || currentGrade()!==row)return;
    alternative=view;
  }
  explanationOpen=false;
  automatic.set(alternative || state.board,state.settings);
  render();
}
function scheduleReplay(){
  replayTimer=setTimeout(async()=>{
    if(!replay)return;
    try{
      const ply=mainPath()?state.board.path.length:0, n=state.review.moves.length;
      await position(Array(ply>=n?1:ply+1).fill(0));
      if(!replay || state.board.path.length===n)stopReplay();
      if(replay)scheduleReplay(); else render();
    }catch(error){stopReplay();showError(error)}
  },1100);
}
let liveValue={white:null,text:'Stockfish считает…'}, tutorMessage='';
const automatic=livePosition(value=>{liveValue=value;paintEvaluation(value,state.flipped)});
let tutorRow=null;
const moveTutor=tutor((text,row)=>{
  tutorRow=row ? {...row,...row.scores?.[state.settings.model || "chesscom"]} : null;
  if(tutorRow)text=tutorText(tutorRow);
  tutorMessage=text;
  if(row && row.afterFen===state.board?.fen)render();
  const target=document.querySelector('[data-move-grade]');
  if(target)target.textContent=text;
});
function refreshPosition(){
  moveTutor.stop();
  tutorRow=null;
  tutorMessage='';
  automatic.set(state.board,state.settings);
  const b=state.board;
  if((state.lesson || (state.page==='review' && !activeReview() && !(state.job && state.jobKind==='review'))) && b?.lastMove)moveTutor.grade(b,b.path.slice(0,-1),b.lastMove,state.settings);
}
const gradeBox=()=>'<div class="tutor-grade" data-move-grade aria-live="polite">'+esc(tutorMessage)+'</div>';
window.addEventListener('pagehide',()=>{automatic.stop();moveTutor.stop()});
import { piece } from "./pieces.js";
import { locales } from "./i18n.js";
const names = locales.ru;
const ICON = {
  home: "m3 11 9-8 9 8 M5 10v10h5v-6h4v6h5V10",
  review: "M3 19h18 M4 15l5-6 4 3 7-8 M16 4h4v4",
  free: "M3 3h18v18H3z M9 3v18 M15 3v18 M3 9h18 M3 15h18",
  academy: "m2 9 10-5 10 5-10 5z M6 12v5q6 5 12 0v-5 M21 10v6",
  explorer: "M4 4q5-1 8 2 3-3 8-2v15q-5-1-8 2-3-3-8-2z M12 6v15",
  repertoire: "M5 5v13h13 M5 10h9 M15 6l4 4-4 4",
  tactics: "m14 2-10 12h7l-1 8 10-13h-7z",
  mate: "M4 19h16 M6 16l-2-9 5 4 3-7 3 7 5-4-2 9z",
  endgame: "M5 21h14 M8 17h8 M10 16v-4l-2-3q0-4 4-4t4 4l-2 3v4",
  computer: "M6 6h12q2 0 2 2v10H4V8q0-2 2-2z M12 3v3 M8 10h1 M15 10h1 M9 14h6",
  games: "M3 6h7l2 2h9v12H3z",
  stats: "M4 20h16 M7 16v-4 M12 16V5 M17 16V8",
  coach: "M3 12a9 9 0 1 1 9 9 M12 12l6-7 M12 15a3 3 0 1 1 0-6",
  settings: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M13 4v6 M8 14v6",
  import: "M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5",
  export: "M12 16V4m-5 5 5-5 5 5 M4 16v5h16v-5",
  save: "M4 3h13l3 3v15H4z M8 3v6h8V3 M8 20v-7h8v7",
  first: "M5 5v14 M18 5l-8 7 8 7",
  prev: "m15 5-8 7 8 7",
  next: "m9 5 8 7-8 7",
  last: "M19 5v14 M6 5l8 7-8 7",
  flip: "M4 7h15l-4-4 M20 17H5l4 4",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  close: "m5 5 14 14 M19 5 5 19",
  engine:
    "M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4",
  play: "m7 4 13 8-13 8z",
  arrow: "m4 20 16-16 M10 4h10v10",
  pin: "m3 21 6-6 M7 11l7-7 6 6-7 7z",
  chev: "m7 10 5 5 5-5",
  clock: "M12 3a9 9 0 1 0 .01 0 M12 7v6l4 2",
  note: "M5 4h14v16H5z M8 9h8 M8 13h6",
  star: "m12 3 2.7 5.5 6 .9-4.4 4.3 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.3 6-.9z",
  trash: "M3 6h18 M7 6l1 15h8l1-15 M9 6V3h6v3",
  plus: "M12 4v16 M4 12h16",
};
const icon = (k) =>
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  (ICON[k] || ICON.note) +
  '"/></svg>';
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const OPERA =
  '[Event "Парижская опера"]\n[Site "Париж"]\n[Date "1858.??.??"]\n[White "Пол Морфи"]\n[Black "Герцог Брауншвейгский и граф Изуар"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
const groups = [
  ["Студия", ["home", "review", "free", "computer"]],
  [
    "Обучение",
    ["academy", "explorer", "repertoire", "tactics", "mate", "endgame"],
  ],
  ["Личное", ["games", "stats", "coach", "settings"]],
];
const labels = {
  brilliant: "Блестящий ход",
  great: "Отличный ход",
  best: "Лучший ход",
  excellent: "Очень хороший ход",
  good: "Хороший ход",
  book: "Теория",
  inaccuracy: "Неточность",
  mistake: "Ошибка",
  blunder: "Грубая ошибка",
  miss: "Упущенная возможность",
  forced: "Вынужденный ход",
};
const category = (r) =>
  labels[String(r?.category).toLowerCase()] || r?.category || "";
const critical = (r) =>
  [
    "blunder",
    "mistake",
    "miss",
    "грубая ошибка",
    "ошибка",
    "упущенная возможность",
  ].includes(String(r?.category).toLowerCase());
const keyName = "chess-academy-v1";
function stored() {
  try {
    return JSON.parse(localStorage.getItem(keyName)) || {};
  } catch {
    return {};
  }
}
const saved = stored();
const state = {
  page: "review",
  board: null,
  tab: "moves",
  pgn: OPERA,
  review: null,
  study: null,
  analysis: null,
  analysisFen: null,
  engine: null,
  job: null,
  progress: null,
  jobKind: null,
  selected: null,
  flipped: false,
  menu: false,
  education: null,
  lesson: null,
  exercise: null,
  feedback: null,
  puzzleDone: false,
  computerSide: "w",
  playing: false,
  marks: {},
  arrows: {},
  stroke: "green",
  annotations: false,
  movePending: false,
  settings: {
    mode: "standard",
    depth: 12,
    multiPV: 3,
    nodes: 0,
    timeMs: 0,
    hashMB: 32,
    ...saved.settings,
  },
  games: saved.games || [],
  progressMap: saved.progressMap || {},
  results: saved.results || [],
  error: null,
  filter: "",
  chapter: null,
};
let epoch = 0,
  boardRequest = 0,
  toastTimer;
function persist() {
  try {
    localStorage.setItem(
      keyName,
      JSON.stringify({
        settings: state.settings,
        games: state.games,
        progressMap: state.progressMap,
        results: state.results,
      }),
    );
  } catch {
    toast("Хранилище заполнено. Экспортируйте партию в PGN.");
  }
}
function toast(message) {
  const t = document.querySelector("#toast");
  t.textContent = message;
  t.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ""), 3600);
}
async function api(path, body, method) {
  const response = await fetch("/api/" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let x;
  try {
    x = await response.json();
  } catch {
    throw Error("Сервер вернул нечитаемый ответ.");
  }
  if (!response.ok || (x.error && x.status !== "error"))
    throw Error(
      typeof x.error === "string"
        ? x.error
        : x.message || "Не удалось выполнить запрос",
    );
  return x;
}
function button(id, text, ico, style = "btn", attrs = "") {
  return (
    '<button type="button" class="' +
    style +
    '" data-action="' +
    id +
    '" ' +
    attrs +
    ">" +
    (ico ? icon(ico) : "") +
    esc(text) +
    "</button>"
  );
}
function control(id, title, ico, attrs = "") {
  return (
    '<button type="button" class="icon-btn" data-action="' +
    id +
    '" aria-label="' +
    esc(title) +
    '" title="' +
    esc(title) +
    '" ' +
    attrs +
    ">" +
    icon(ico) +
    "</button>"
  );
}
function dialog(title, html) {
  document.querySelector("#dialog-title").textContent = title;
  document.querySelector("#dialog-body").innerHTML = html;
  const d = document.querySelector("#dialog");
  if (!d.open) d.showModal();
}
function closeDialog() {
  document.querySelector("#dialog").close();
}
function isBoardPage() {
  return (
    ["review", "free", "computer"].includes(state.page) ||
    !!state.exercise ||
    !!state.lesson
  );
}
function render() {
  const x = state;
  document.title = names[x.page] + " · Chess Academy AI";
  document.querySelector("#app").innerHTML =
    '<div class="shell ' +
    (x.menu ? "menu" : "") +
    '"><aside class="rail"><div class="brand"><span class="brandmark">' +
    piece("n") +
    '</span><span>Chess Academy<small>AI</small></span></div><nav aria-label="Основная навигация">' +
    groups
      .map(
        ([group, list]) =>
          '<div class="group"><div class="group-label">' +
          group +
          "</div>" +
          list
            .map(
              (id) =>
                '<button data-page="' +
                id +
                '" class="nav ' +
                (id === x.page ? "active" : "") +
                '" ' +
                (id === x.page ? 'aria-current="page"' : "") +
                ">" +
                icon(id) +
                names[id] +
                "</button>",
            )
            .join("") +
          "</div>",
      )
      .join("") +
    '</nav><div class="rail-foot"><i></i>Локальная студия</div></aside><main class="main" id="content"><header class="top"><div class="flex"><button class="icon-btn mobile" data-action="menu" aria-label="Меню">' +
    icon("menu") +
    "</button><span>Chess Academy</span><span> / </span><b>" +
    names[x.page] +
    '</b></div><div class="hint">' +
    (x.engine?.available
      ? icon("engine") + " Локальный Stockfish"
      : "Шахматная студия") +
    '</div></header><div class="content">' +
    pageHTML() +
    "</div></main></div>";
  paintEvaluation(liveValue,state.flipped);
  const m = document.querySelector(".move.active");
  if (m && m.offsetParent) {
    const list = m.closest(".moves");
    if (list)
      list.scrollTop = Math.max(
        0,
        m.closest(".move-row").offsetTop - list.clientHeight / 2,
      );
  }
}
function heading(title, subtitle = "", actions = "") {
  return (
    '<div class="page-head"><div><h1>' +
    esc(title) +
    "</h1>" +
    (subtitle ? "<p>" + esc(subtitle) + "</p>" : "") +
    '</div><div class="actions">' +
    actions +
    "</div></div>"
  );
}
function pageHTML() {
  if (isBoardPage()) return workspace();
  if (state.page === "settings") return settingsPage();
  if (state.page === "games") return gamesPage();
  if (state.page === "stats" || state.page === "coach") return statsPage();
  if (state.page === "home") return homePage();
  return learningPage();
}
function eqPath(a, b) {
  return a?.length === b?.length && a.every((v, i) => v === b[i]);
}
function mainPath() {
  return state.board?.path?.every((x) => x === 0);
}
let pendingMoves = [];
function reviewedMove(index) {
  const row = pendingMoves[index];
  if (row) return row.views[state.settings.model || "chesscom"];
  return state.review?.moves?.[index];
}
function activeReview() {
  return mainPath() ? reviewedMove(state.board.path.length - 1) : null;
}
function score(line) {
  if (!line) return "—";
  if (line.mate != null)
    return (line.mate < 0 ? "−" : "") + "M" + Math.abs(line.mate);
  return line.cp == null
    ? "—"
    : (line.cp > 0 ? "+" : "") + (line.cp / 100).toFixed(2);
}
function bestForBoard() {
  if (state.analysisFen === state.board?.fen) return state.analysis?.lines?.[0];
  if (mainPath() && state.review)
    return state.review.moves?.[state.board.path.length]?.best;
  return null;
}
function coords(s) {
  const fi = "abcdefgh".indexOf(s[0]),
    r = +s[1] - 1;
  return state.flipped ? [7 - fi, r] : [fi, 7 - r];
}
function arrowLayer() {
  const key = state.board?.fen;
  if(alternative || matePreview)return "";
  let annotations = [...(state.arrows[key] || [])];
  const row=currentGrade();
  const arrow=row?.pinArrow || ((explanationOpen || ["Mistake","Miss","Inaccuracy","Blunder"].includes(row?.category)) && row?.played.uciPv?.[1]);
  if(arrow)annotations.push([arrow.slice(0,2),arrow.slice(2,4),row.pinArrow?"gold":"blue"]);
  const best = state.tab === "engine" && bestForBoard();
  if (best?.uci && !state.exercise)
    annotations.push([best.uci.slice(0, 2), best.uci.slice(2, 4), "green"]);
  if (!annotations.length) return "";
  const colors = {
    green: "#198252",
    gold: "#c6942f",
    red: "#c65d50",
    blue: "#548cbd",
  };
  return (
    '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">' +
    annotations
      .map(([a, b, c]) => {
        const [x, y] = coords(a),
          [u, v] = coords(b),
          dx = u - x,
          dy = v - y,
          len = Math.hypot(dx, dy);
        if (!len) return "";
        const co = dx / len,
          si = dy / len;
        return (
          '<g transform="translate(' +
          (x + 0.5) +
          " " +
          (y + 0.5) +
          ") rotate(" +
          (Math.atan2(si, co) * 180) / Math.PI +
          ')" opacity=".82"><path fill="' +
          colors[c] +
          '" d="M0 -.075H' +
          (len - 0.34) +
          "v-.16L" +
          len +
          " 0 " +
          (len - 0.34) +
          ' .235v-.16H0z"/></g>'
        );
      })
      .join("") +
    "</svg>"
  );
}
function boardHTML() {
  const b = matePreview?.board || alternative || state.board;
  if (!b)
    return (
      '<div class="board-loading">' +
      (state.error ? esc(state.error) : "Открываем позицию…") +
      "</div>"
    );
  const legal = legalTargets(b, state.selected);
  const grade = matePreview ? null : alternative ? {afterFen:b.fen,uci:currentGrade().best.uci,category:"Best"} : currentGrade();
  const marked = grade?.afterFen === b.fen ? grade : null;
  let html = "";
  for (let i = 0; i < 64; i++) {
    const col = i % 8,
      row = Math.floor(i / 8),
      file = "abcdefgh"[state.flipped ? 7 - col : col],
      rank = state.flipped ? row + 1 : 8 - row,
      s = file + rank,
      p = b.squares[s];
    html +=
      '<button data-square="' +
      s +
      '" aria-label="' +
      s +
      (p ? " " + pieceName(p) : "") +
      '" ' +
      (alternative || matePreview ? "disabled" : 'draggable="false"') +
      (marked && [marked.uci.slice(0,2),marked.uci.slice(2,4)].includes(s)
        ? ' style="--tone:'+kind(marked)[2]+'" data-grade="true"' : "") +
      ' class="sq ' +
      ((row + col) % 2 ? "dark" : "light") +
      (b.lastMove &&
      [b.lastMove.slice(0, 2), b.lastMove.slice(2, 4)].includes(s)
        ? " last"
        : "") +
      (b.checkSquare === s ? " check" : "") +
      (state.selected === s ? " selected" : "") +
      (legal.has(s) ? " legal" : "") +
      (p ? " occupied" : "") +
      ((state.marks[b.fen] || []).includes(s) ? " marked" : "") +
      '">' +
      (p ? piece(p) : "") +
      (marked?.uci.slice(2,4)===s ? badge(marked) : "") +
      (col === 0 ? '<span class="coord rank">' + rank + "</span>" : "") +
      (row === 7 ? '<span class="coord file">' + file + "</span>" : "") +
      "</button>";
  }
  return (
    '<div class="boardwrap">'+liveBar+'<div class="board" aria-label="Шахматная доска">' +
    html +
    arrowLayer() +
    "</div></div>"
  );
}
function pieceName(s) {
  return (
    (s === s.toUpperCase() ? "Белые, " : "Чёрные, ") +
    { p: "пешка", n: "конь", b: "слон", r: "ладья", q: "ферзь", k: "король" }[
      s.toLowerCase()
    ]
  );
}
function player(color) {
  const h = state.board?.headers || {},
    raw = h[color === "w" ? "White" : "Black"];
  return (
    '<div class="player"><span class="chip-piece">' +
    piece(color === "w" ? "K" : "k") +
    "</span><strong>" +
    esc(raw && raw !== "?" ? raw : color === "w" ? "Белые" : "Чёрные") +
    (state.review && /^\d+$/.test(h[color==="w"?"WhiteElo":"BlackElo"])?" ("+esc(h[color==="w"?"WhiteElo":"BlackElo"])+")":"") +
    "</strong><small>" +
    (color === "w" ? "Белые" : "Чёрные") +
    "</small>"+playerClock(color)+"</div>"
  );
}
function playerClock(color){
  if(!state.review || !mainPath())return "";
  const sec=clockAt(state.review.moves,state.board.path.length,color,state.board.headers.TimeControl);
  return Number.isFinite(sec)?"<b>"+Math.floor(sec/60)+":"+String(Math.floor(sec%60)).padStart(2,"0")+"</b>":"";
}
function toolbar() {
  const b = state.board,
    atStart = !b?.path?.length,
    end = !b?.variations?.length;
  return (
    '<div class="toolbar"><div class="flex">' +
    control("first", "В начало", "first", atStart ? "disabled" : "") +
    control("prev", "Предыдущий ход", "prev", atStart ? "disabled" : "") +
    control("next", "Следующий ход", "next", end ? "disabled" : "") +
    control("last", "В конец варианта", "last", end ? "disabled" : "") +
    '</div><small class="muted">' +
    esc(b?.status || "") +
    '</small><div class="flex">' +
    (state.exercise
      ? ""
      : control("editor", "Редактор позиции", "pin") +
        control("fen", "Импорт и экспорт FEN", "note")) +
    control(
      "annotations",
      "Стрелки и выделения",
      "arrow",
      'aria-pressed="' + state.annotations + '"',
    ) +
    control("flip", "Развернуть доску", "flip") +
    "</div></div>" +
    (state.annotations
      ? '<div class="chips board-note">Две клетки — стрелка, одна дважды — выделение. <select id="stroke" aria-label="Цвет стрелки">' +
        Object.entries({
          green: "Зелёный",
          gold: "Золотой",
          red: "Красный",
          blue: "Синий",
        })
          .map(
            ([v, l]) =>
              '<option value="' +
              v +
              '" ' +
              (state.stroke === v ? "selected" : "") +
              ">" +
              l +
              "</option>",
          )
          .join("") +
        "</select>" +
        button("clear-marks", "Очистить", "", "choice") +
        "</div>"
      : "")
  );
}
function workspace() {
  const study = state.lesson,
    x = state.exercise,
    h = state.board?.headers || {},
    t = x ? x.title : study ? study.title : names[state.page];
  const subtitle = x
    ? x.prompt
    : study
      ? study.summary
      : state.page === "computer"
        ? "Выберите сторону и сыграйте с локальным движком."
        : state.page === "free"
          ? "Исследуйте позицию и создавайте свои варианты."
          : (h.Event && h.Event !== "?" ? h.Event : "Рабочая партия") +
            (h.Date && h.Date !== "????.??.??"
              ? " · " + h.Date.split(".")[0]
              : "");
  const act =
    x || study
      ? button("back-learning", "К разделу", "explorer")
      : button("import", "Импорт", "import") +
        button("save", "Сохранить", "save") + (state.review ? button("report",summaryOpen?"Скрыть сводку":"Сводка партии","review","primary") : (state.page==="review" ? button("review-all","Отчёт о партии","review","primary",(!state.board?.mainline?.length || state.job || !state.engine?.available)?"disabled":"") : ""));
  return (
    heading(t, subtitle, act) +
    '<div class="workspace"><section class="stage">' +
    player(state.flipped ? "w" : "b") +
    boardHTML() + liveLabel +
    player(state.flipped ? "b" : "w") +
    toolbar() +
    '</section><aside class="side">' +
    (!x && !study && (state.page==="review" || state.review) ? coachPanel() : "") +
    (x ? exercisePanel() : study ? lessonPanel() : "") +
    (state.page === "computer" ? computerPanel() : "") +
    (x
      ? ""
      : notationPanel() +
        enginePanel()) +
    "</aside></div>"
  );
}
function notationPanel() {
  const b = state.board,
    o = b?.opening;
  const title =
    b?.lastOpening?.name ||
    (o?.exact ? o.name : null) ||
    b?.headers?.Opening ||
    "Партия";
  return (
    '<section class="panel"><div class="panel-top"><div class="between"><span class="eyebrow">Позиция на доске</span>' +
    (b?.lastOpening?.eco || o?.eco
      ? '<span class="tag">' + esc(b?.lastOpening?.eco || o.eco) + "</span>"
      : "") +
    '</div><h2 class="opening" style="margin-top:7px;font:500 1.45rem var(--serif)">' +
    esc(title) +
    '</h2></div><div class="tabbar">' +
    [
      ["moves", "Ходы"],
      ["engine", "Варианты"],
      ["notes", "Заметки"],
    ]
      .map(
        ([k, l]) =>
          '<button class="tab ' +
          (k === state.tab ? "active" : "") +
          '" data-tab="' +
          k +
          '">' +
          l +
          "</button>",
      )
      .join("") +
    "</div>" +
    (state.tab === "moves"
      ? movesHTML()
      : state.tab === "notes"
        ? notesHTML()
        : linesHTML()) +
    "</section>"
  );
}
function movesHTML() {
  const b = state.board;
  if (!b) return "";
  const history = b.history || [],
    display = mainPath()
      ? b.mainline
      : [...history, ...(b.variations || []).slice(0, 1)];
  let rows = "",
    current = null;
  const parts = (b.startFen || "").split(" "),
    startsBlack = parts[1] === "b" ? 1 : 0,
    startNum = Number(parts[5]) || 1;
  for (let i = 0; i < display.length; i++) {
    const entry = display[i],
      ply = i + startsBlack,
      n = startNum + Math.floor(ply / 2);
    if (!current || n !== current.n) {
      if (current) rows += row(current);
      current = { n, white: "", black: "" };
    }
    const active = eqPath(b.path, entry.path),
      r = entry.path?.every((x) => x === 0)
        ? reviewedMove(entry.path.length - 1)
        : null;
    current[ply % 2 ? "black" : "white"] =
      '<button data-path="' +
      (entry.path || []).join(",") +
      '" class="move ' +
      (active ? "active" : "") +
      '">' +
      esc(entry.san) +
      (r ? badge(r) : "") +
      "</button>";
  }
  if (current) rows += row(current);
  function row(z) {
    return (
      '<div class="move-row"><span class="move-no">' +
      z.n +
      ".</span><div>" +
      z.white +
      "</div><div>" +
      z.black +
      "</div></div>"
    );
  }
  const vars = b.variations || [];
  return (
    '<div class="moves" style="position:relative">' +
    (rows ||
      '<div class="panel-body empty">Сделайте первый ход на доске.</div>') +
    "</div>" +
    (vars.length > 1
      ? '<div class="panel-bottom chips">Ветви ' +
        vars
          .map(
            (v) =>
              '<button class="choice" data-path="' +
              v.path.join(",") +
              '">' +
              esc(v.san) +
              "</button>",
          )
          .join("") +
        "</div>"
      : "") +
    '<div class="panel-bottom between"><span>' +
    esc(b.turn === "w" ? "Ход белых" : "Ход чёрных") +
    "</span>" +
    button("export", "Экспорт PGN", "export", "choice") +
    "</div>"
  );
}
function notesHTML() {
  return (
    '<div class="panel-body"><label class="field">Комментарий к позиции<textarea id="comment" placeholder="Ваш план или наблюдение">' +
    esc(state.board?.comment || "") +
    "</textarea></label>" +
    button("comment", "Записать комментарий", "note") +
    "</div>"
  );
}
function linesHTML() {
  const a = state.analysisFen === state.board?.fen ? state.analysis : null;
  if (!a) {
    const r = activeReview();
    if (r)
      return (
        '<div class="panel-body"><div class="engine-line"><strong>' +
        esc(score(r.best)) +
        "</strong> " +
        esc((r.best?.pv || []).join(" ")) +
        '</div><div class="small muted">Рекомендация до хода ' +
        esc(r.san) +
        "</div></div>"
      );
    return '<div class="panel-body empty">Запустите анализ позиции, чтобы увидеть продолжения Stockfish.</div>';
  }
  return (
    '<div class="panel-body">' +
    (a.lines?.length
      ? a.lines
          .map(
            (l, i) =>
              '<div class="engine-line"><strong>' +
              esc(score(l)) +
              "</strong>" +
              esc((l.pv || []).slice(0, 12).join(" ")) +
              '<div class="small muted">Вариант ' +
              (i + 1) +
              " · глубина " +
              esc(l.depth) +
              " · " +
              esc((l.nodes || 0).toLocaleString("ru")) +
              " узлов · " +
              esc((l.nps || 0).toLocaleString("ru")) +
              " узл/с</div>" +
              (l.wdl
                ? '<div class="small muted">W/D/L белых на 1000 · ' +
                  esc(l.wdl.join(" / ")) +
                  "</div>"
                : "") +
              "</div>",
          )
          .join("")
      : "Партия завершена.") +
    "</div>"
  );
}
function enginePanel() {
  const running = !!state.job,
    p = state.progress || {},
    title = running
      ? state.jobKind === "review"
        ? "Разбираем партию"
        : "Поиск продолжений"
      : "Stockfish";
  return (
    '<section class="panel"><div class="panel-body"><div class="between"><div class="engine-head">' +
    icon("engine") +
    "<div><strong>" +
    title +
    "</strong><p>" +
    esc(
      state.engine?.available || state.settings.adapter === "browser"
        ? (state.settings.mode === "quick"
            ? "Быстрый"
            : state.settings.mode === "deep"
              ? "Глубокий"
              : state.settings.mode === "custom"
                ? "Пользовательский"
                : "Стандартный") +
            " · глубина " +
            state.settings.depth
        : state.engine?.message || "Подключение движка",
    ) +
    "</p></div></div>" +
    control("engine-settings", "Параметры анализа", "settings") +
    "</div>" +
    (running
      ? '<progress class="progress" ' +
        (p.total ? 'value="' + p.done + '" max="' + p.total + '"' : "") +
        '></progress><div class="between small"><span>' +
        esc(p.total ? p.done + " / " + p.total : "Вычисление…") +
        "</span>" +
        button("stop", "Остановить", "", "choice") +
        "</div>"
      : '<div class="engine-actions">' +
        button(
          "analyse",
          "Анализ позиции",
          "play",
          "primary",
          !state.engine?.available && state.settings.adapter !== "browser"
            ? "disabled"
            : "",
        ) +
        button(
          "review-all",
          "Вся партия",
          "review",
          "btn",
          !state.engine?.available || !state.board?.mainline?.length
            ? "disabled"
            : "",
        ) +
        "</div>") +
    (state.error ? '<p class="msg err">' + esc(state.error) + "</p>" : "") +
    "</div></section>"
  );
}

function fmt(n, s = "") {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(1) + s : "—";
}
function computerPanel() {
  return (
    '<section class="panel"><div class="panel-body"><label class="field">Ваша сторона<select id="computer-color"><option value="w">Белые</option><option value="b" ' +
    (state.computerSide === "b" ? "selected" : "") +
    ">Чёрные</option></select></label>" +
    button(
      state.playing ? "end-game" : "new-game",
      state.playing ? "Завершить игру" : "Начать новую игру",
      "computer",
      "primary",
      !state.engine?.available && state.settings.adapter !== "browser"
        ? "disabled"
        : "",
    ) +
    "</div></section>"
  );
}
function card(id, title, detail, ico = "note", attr = "") {
  return (
    '<button class="card card-button" ' +
    attr +
    " " +
    (id ? 'data-action="' + id + '"' : "") +
    ">" +
    icon(ico) +
    "<h2>" +
    esc(title) +
    "</h2><p>" +
    esc(detail) +
    "</p></button>"
  );
}
function homePage() {
  return (
    heading("Шахматная студия", "Выберите партию или начните тренировку.") +
    '<div class="grid">' +
    card(
      "import",
      "Импорт партии",
      "Вставьте PGN или загрузите файл.",
      "import",
    ) +
    card(
      "opera",
      "Партия в Опере",
      "Пол Морфи · Париж, 1858 · 17 ходов",
      "review",
    ) +
    card(
      null,
      "Вернуться к доске",
      state.board?.status || "Анализ текущей позиции",
      "free",
      'data-page="review"',
    ) +
    '</div><h2 class="subhead">Продолжить обучение</h2><div class="grid">' +
    card(
      null,
      "Академия дебютов",
      "Варианты с комментариями и проверкой знаний.",
      "academy",
      'data-page="academy"',
    ) +
    card(
      null,
      "Исправить ошибку",
      "Тренировка по сохранённым разборам.",
      "coach",
      'data-page="coach"',
    ) +
    "</div>"
  );
}
function gamesPage() {
  return (
    heading(
      names.games,
      "Партии и завершённые разборы в этом браузере.",
      button("import", "Импорт", "import"),
    ) +
    '<label class="field">Фильтр по названию или игроку<input id="games-filter" value="' +
    esc(state.filter) +
    '"></label><div class="stack" id="game-list">' +
    gamesList() +
    "</div>"
  );
}
function gamesList() {
  const games = state.games.filter((g) =>
    (g.title + " " + g.headers?.White + " " + g.headers?.Black)
      .toLowerCase()
      .includes(state.filter.toLowerCase()),
  );
  return (
    games
      .map(
        (g) =>
          '<div class="card between"><div><h2>' +
          esc(g.title) +
          "</h2><p>" +
          esc(new Date(g.date).toLocaleDateString("ru")) +
          " · " +
          (g.review ? "Есть разбор" : "Сохранённая партия") +
          '</p></div><div class="actions"><button class="choice" data-game="' +
          esc(g.id) +
          '">Открыть</button><button class="icon-btn" title="Удалить партию" aria-label="Удалить партию" data-remove="' +
          esc(g.id) +
          '">' +
          icon("trash") +
          "</button></div></div>",
      )
      .join("") ||
    '<div class="card muted">Партии появятся здесь после сохранения или импорта.</div>'
  );
}
function settingsFields() {
  const s = state.settings;
  return (
    '<label class="field">Режим анализа<select id="mode">' +
    Object.entries({
      quick: "Быстрый",
      standard: "Стандартный",
      deep: "Глубокий",expert:"Экспертный",
      custom: "Пользовательский",
    })
      .map(
        ([id, l]) =>
          '<option value="' +
          id +
          '" ' +
          (s.mode === id ? "selected" : "") +
          ">" +
          l +
          "</option>",
      )
      .join("") +
    '</select></label><div class="field-grid">' +
    [
      ["depth", "Глубина", 1, 26],
      ["multiPV", "Варианты MultiPV", 1, 5],
      ["hashMB", "Память хеша, МБ", 1, 128],
      ["nodes", "Лимит узлов (0 — без лимита)", 0, 100000000],
      ["timeMs", "Лимит времени, мс (0 — без лимита)", 0, 120000],
    ]
      .map(
        ([key, label, min, max]) =>
          '<label class="field">' +
          label +
          '<input type="number" id="' +
          key +
          '" min="' +
          min +
          '" max="' +
          max +
          '" value="' +
          s[key] +
          '"></label>',
      )
      .join("") +
    '</div><label class="field">Движок для отдельной позиции<select id="adapter"><option value="local">Локальный сервер</option><option value="browser" ' +
    (s.adapter === "browser" ? "selected" : "") +
    ">Web Worker в браузере</option></select></label>" +
    button("save-settings", "Сохранить настройки", "save", "primary")
  );
}
function settingsPage() {
  return (
    heading(names.settings, "Параметры действуют для следующих вычислений.") +
    '<div class="grid"><section class="card"><h2>Вычисления</h2>' +
    settingsFields() +
    '</section><section class="card"><h2>Движок</h2><p>' +
    esc(state.engine?.name || "Stockfish") +
    "</p><p>" +
    esc(state.engine?.message || "Состояние пока неизвестно") +
    "</p><h3>Данные</h3><p>Партии, результаты и параметры сохраняются в этом браузере. PGN можно экспортировать из окна партии.</p></section></div>"
  );
}
function statsPage() {
  const personalLink =
    '<a class="btn" href="/progress.html">Статистика по моим цветам</a>';
  const games = state.games.filter((g) => g.review),
    moves = games.flatMap((g) => g.review.moves || []),
    drills = getDrills(),
    records = Object.values(state.progressMap);
  const hist = games
    .slice(0, 12)
    .reverse()
    .map(
      (g) =>
        '<div class="engine-line">' +
        esc(g.title) +
        '<div class="muted small">Белые ' +
        fmt(g.review.summary?.w?.accuracy, "%") +
        " · чёрные " +
        fmt(g.review.summary?.b?.accuracy, "%") +
        "</div></div>",
    )
    .join("");
  if (state.page === "coach")
    return (
      heading(
        names.coach,
        "Позиции из сохранённых разборов и повторение учебных заданий.",
        personalLink,
      ) +
      '<div class="grid">' +
      (drills
        .map((ex) =>
          card(
            null,
            ex.title,
            ex.prompt,
            "coach",
            'data-drill="' + esc(ex.id) + '"',
          ),
        )
        .join("") ||
        '<div class="card"><h2>Исправь свою ошибку</h2><p>Разберите и сохраните партию. Подходящие позиции появятся здесь после проверки вариантов.</p></div>') +
      '</div><h2 class="subhead">К повторению</h2><div class="grid">' +
      ((state.education?.exercises || [])
        .filter((ex) => state.progressMap[ex.id]?.due <= Date.now())
        .map((ex) => exerciseCard(ex))
        .join("") ||
        '<div class="card muted">Назначенных повторений пока нет.</div>') +
      "</div>"
    );
  const phase = {};
  for (const m of moves) {
    if (m.comparable !== false && m.phase && typeof m.accuracy === "number") {
      const p = (phase[m.phase] ||= []);
      p.push(m.accuracy);
    }
  }
  return (
    heading(
      names.stats,
      "Сводка по обоим цветам в сохранённых разборах.",
      personalLink,
    ) +
    '<div class="grid">' +
    [
      [games.length, "Разобрано партий"],
      [moves.filter(critical).length, "Критических ходов"],
      [
        records.reduce((sum, r) => sum + (r.attempts || 0), 0),
        "Ответов в тренировках",
      ],
    ]
      .map(
        ([n, l]) =>
          '<div class="card"><div class="number">' +
          n +
          "</div><p>" +
          l +
          "</p></div>",
      )
      .join("") +
    '</div><div class="grid"><section class="card" style="margin-top:16px"><h2>Точность по партиям</h2>' +
    (hist || "<p>Сохраните завершённый разбор для расчёта.</p>") +
    '</section><section class="card" style="margin-top:16px"><h2>Точность по стадиям</h2>' +
    (Object.entries(phase)
      .map(
        ([k, v]) =>
          '<div class="engine-line">' +
          esc(
            {
              opening: "Дебют",
              middlegame: "Миттельшпиль",
              endgame: "Эндшпиль",
            }[k] || k,
          ) +
          " · " +
          fmt(v.reduce((a, b) => a + b, 0) / v.length, "%") +
          " · " +
          v.length +
          " полуходов</div>",
      )
      .join("") || "<p>Недостаточно данных.</p>") +
    "</section></div>"
  );
}
function exerciseCard(ex) {
  return card(
    null,
    ex.title,
    state.progressMap[ex.id]
      ? "Ответов: " + state.progressMap[ex.id].attempts
      : ex.prompt,
    "tactics",
    'data-exercise="' + esc(ex.id) + '"',
  );
}
function learningPage() {
  const e = state.education;
  if (!e)
    return (
      heading(names[state.page]) +
      '<div class="card">' +
      esc(state.error || "Загрузка учебных материалов…") +
      "</div>"
    );
  if (state.page === "explorer")
    return (
      heading(names.explorer, "Поиск по ECO, названию или семейству дебютов.") +
      '<section class="card"><div class="between"><h2>Дебютная база</h2><a class="choice" href="/explorer.html' +
      (state.board?.fen ? "?fen=" + encodeURIComponent(state.board.fen) : "") +
      '">Открыть дерево позиций</a></div><label class="field">Найти дебют<input id="eco-query" placeholder="Например, B01 или Скандинавская"></label><div id="eco-results" class="scroll-list"></div></section>'
    );
  if (state.page === "academy") {
    return (
      heading(
        names.academy,
        "Изучайте варианты на доске и проверяйте свой план.",
      ) +
      studyCatalog(e.studies || []) +
      '<h2 class="subhead">Уроки с заданиями</h2>' +
      '<div class="grid">' +
      e.lessons
        .map((l) =>
          card(
            null,
            l.title,
            l.summary +
              (l.questions?.length
                ? " · Освоено " +
                  l.questions.filter((id) => state.progressMap[id]?.correct > 0)
                    .length +
                  " из " +
                  l.questions.length
                : ""),
            "academy",
            'data-lesson="' + esc(l.id) + '"',
          ),
        )
        .join("") +
      '</div><h2 class="subhead">Программа курса</h2><div class="card">' +
      e.sections
        .map(
          (s, i) =>
            '<details><summary class="section-toggle">' +
            esc(s.title) +
            "</summary>" +
            s.chapters
              .map(
                (c) =>
                  '<div class="engine-line">' +
                  esc(c.title) +
                  '<div class="chips">' +
                  ((c.lessonIds || [])
                    .map(
                      (id) =>
                        '<button class="choice" data-lesson="' +
                        esc(id) +
                        '">' +
                        esc(e.lessons.find((l) => l.id === id)?.title || id) +
                        "</button>",
                    )
                    .join("") ||
                    '<small class="muted">Глава в плане курса</small>') +
                  "</div></div>",
              )
              .join("") +
            "</details>",
        )
        .join("") +
      "</div>"
    );
  }
  const kind = {
    mate: "mate",
    endgame: "endgame",
    repertoire: "opening",
    tactics: "tactic",
  }[state.page];
  return (
    heading(
      names[state.page],
      "Найдите продолжение на доске. Ответ проверяется после хода.",
      state.page === "repertoire"
        ? '<a class="primary" href="/repertoire.html">Играть вариант за свою сторону</a>'
        : "",
    ) +
    (state.page==="repertoire" ? studyCatalog(e.studies || []) : "") +
    '<div class="grid">' +
    (e.exercises
      .filter((x) => x.kind === kind)
      .map(exerciseCard)
      .join("") ||
      '<div class="card muted">В этой категории пока нет опубликованных заданий.</div>') +
    "</div>"
  );
}
let studyGroup = "1.e4 e5", selectedStudy = "";
function studyCatalog(chapters) {
  if (!chapters.length) return "";
  const groups = [...new Set(chapters.map(c => c.group))];
  const subset = chapters.filter(c => c.group === studyGroup);
  let completed = {};
  try { completed = JSON.parse(localStorage.getItem("chess-academy:repertoire:1"))?.completed || {}; } catch {}
  const buttons = groups.map(group => '<button class="choice" data-study-group="'+esc(group)+'" aria-pressed="'+(group===studyGroup)+'">'+esc(group)+' <small>'+chapters.filter(c=>c.group===group).length+'</small></button>').join("");
  const studies = [...new Set(subset.map(c => c.study))];
  const sections = studies.map((study, index) => {
    const items=subset.filter(c=>c.study===study);
    return '<details '+((studies.includes(selectedStudy)?study===selectedStudy:index===0)?'open':'')+'><summary>'+ (items[0].side==="black"?"⚫ За чёрных":"⚪ За белых")+' · '+esc(study)+' <small>'+items.length+'</small></summary><ol>'+
      items.map(c=>'<li><button data-lesson="'+esc(c.id)+'">'+esc(c.title)+(completed[c.id]?' ✓':'')+'</button><a class="choice" href="/repertoire.html?chapter='+encodeURIComponent(c.id)+'">Тренировать</a></li>').join("")+'</ol></details>';
  }).join("");
  return '<section class="card study-catalog"><h2>Дебютные студии</h2><div class="chips">'+buttons+'</div><div class="study-list">'+sections+'</div></section>';
}
function studyForks(lesson) {
  if (!lesson.forks?.length) return "";
  const choices=lesson.forks.map((fork,index)=>{
    const current=eqPath(state.board?.path || [], fork.path);
    const training="/repertoire.html?chapter="+encodeURIComponent(lesson.id)+"&fork="+index;
    return '<article><button class="choice" data-path="'+fork.path.join(",")+'" aria-pressed="'+current+'">'+esc(fork.move)+'</button> '+esc(fork.why)+
      '<p><button class="choice" data-path="'+[...fork.path,0].join(",")+'">'+esc(fork.reply)+'</button> '+esc(fork.plan)+'</p>'+
      '<a class="choice" href="'+training+'">Сыграть ответ самому</a></article>';
  }).join("");
  return '<section class="panel fork-panel"><div class="panel-top"><h2>Что меняет ответ соперника?</h2></div><div class="panel-body">'+choices+'</div></section>';
}
function lessonPanel() {
  const l = state.lesson;
  return (
    studyForks(l) + (state.board?.lastMove ? '<section class="panel tutor-panel"><div class="panel-top"><h2>Зачем сыграно '+esc(state.board.history.at(-1).san)+'?</h2></div><div class="panel-body"><p>'+esc(state.board.comment || state.board.purpose)+'</p>'+gradeBox()+'</div></section>' : '') +
    '<div class="panel"><div class="panel-top"><span class="tag">' +
    esc(l.eco || "Урок") +
    '</span><h2 style="margin-top:7px">План игры</h2></div><div class="panel-body"><p class="explain">' +
    esc(l.plan) +
    '</p><ul class="explain">' +
    (l.goals || []).map((s) => "<li>" + esc(s) + "</li>").join("") +
    "</ul>" +

    '<div class="chips">' +
    (l.group ? '<a class="choice" href="/repertoire.html?chapter='+encodeURIComponent(l.id)+'">Тренировать главу</a><button class="choice" data-page="academy">К главам</button>' : "") +
    (l.questions || [])
      .map(
        (id, i) =>
          '<button class="choice" data-exercise="' +
          esc(id) +
          '">Задание ' +
          (i + 1) +
          "</button>",
      )
      .join("") +
    "</div></div></div>"
  );
}
function exercisePanel() {
  return (
    '<div class="panel"><div class="panel-top"><div class="eyebrow">Практическое задание</div><h2 style="margin-top:7px">' +
    esc(state.board?.turn === "b" ? "Ход чёрных" : "Ход белых") +
    '</h2></div><div class="panel-body"><p>' +
    esc(state.exercise.prompt) +
    "</p>" +
    (state.feedback
      ? '<div class="engine-line ' +
        (state.puzzleDone ? "accent" : "gold") +
        '">' +
        esc(state.feedback) +
        "</div>"
      : "") +
    gradeBox() +
    '<div class="actions">' +
    button("retry", "Начать заново", "flip") +
    button("back-learning", "К заданиям", "academy") +
    "</div></div></div>"
  );
}
let personal = null;
async function loadPersonal() {
  try {
    personal = await import("./personal.js");
  } catch {}
}
function getDrills() {
  return personal?.deriveDrills?.(state.games) || [];
}
function recordAnswer(id, correct) {
  const old = state.progressMap[id];
  state.progressMap[id] = personal?.trainingRecord
    ? personal.trainingRecord(old, correct)
    : {
        attempts: (old?.attempts || 0) + 1,
        correct: (old?.correct || 0) + Number(correct),
        due: Date.now() + (correct ? 3 : 1) * 86400000,
      };
  persist();
}
function resetTools() {
  state.selected = null;
  state.analysis = null;
  state.analysisFen = null;
  state.error = null;
  state.annotations = false;
}
async function stopJob(redraw = true) {
  epoch++;
  pendingMoves = [];
  const id = state.job;
  state.job = null;
  state.progress = null;
  state.workerAbort?.abort();
  state.workerAbort = null;
  if (id && id !== "starting" && id !== "browser") {
    try {
      await api("jobs/" + encodeURIComponent(id), null, "DELETE");
    } catch {}
  }
  if (redraw) render();
}
async function boardLoad(body, { reset = false, keepJob = false } = {}) {
  resetReviewView();
  const version = ++boardRequest;
  if (!keepJob && state.job) await stopJob(false);
  const b = await api("board", body);
  if (version !== boardRequest) return null;
  state.board = b;
  state.pgn = b.pgn;
  resetTools();
  if (reset) {
    state.review = null;
    state.gameId = null;
    state.arrows = {};
    state.marks = {};
    state.flipped = false;
    state.tab = "moves";
  }
  refreshPosition();
  render();
  return b;
}
const sessions = new Map();
const boardFields = [
  "board",
  "pgn",
  "review",
  "analysis",
  "analysisFen",
  "gameId",
  "flipped",
  "arrows",
  "marks",
  "tab",
];
function saveWorkspace() {
  if (
    ["review", "free", "computer"].includes(state.page) &&
    state.board &&
    !state.lesson &&
    !state.exercise
  )
    sessions.set(
      state.page,
      Object.fromEntries(boardFields.map((k) => [k, state[k]])),
    );
}
async function navigate(page) {
  if (!names[page]) return;
  stopReplay();resetReviewView();automatic.stop();moveTutor.stop();
  saveWorkspace();
  ++boardRequest;
  await stopJob(false);
  state.menu = false;
  state.playing = false;
  state.exercise = null;
  state.lesson = null;
  state.feedback = null;
  state.page = page;
  state.filter = "";
  state.error = null;
  render();
  if (["review", "free", "computer"].includes(page)) {
    if (sessions.has(page)) {
      Object.assign(state, sessions.get(page));
      refreshPosition();
      state.selected = null;
      state.annotations = false;
      render();
    } else
      await boardLoad(
        {},
        { reset: true },
      );
  }
  if (page === "explorer") await searchEco("");
}
async function getEducation() {
  try {
    state.education = await api("education");
    render();
  } catch (e) {
    state.error = e.message;
    render();
  }
}
async function openLesson(id) {
  await stopJob(false);
  const l = await api("lesson?id=" + encodeURIComponent(id));
  state.exercise = null;
  state.lesson = l;
  if(l.group){studyGroup=l.group;selectedStudy=l.study;}
  await boardLoad({ pgn: l.pgn, path: Array(l.startPly || 0).fill(0) }, { reset: true });
  state.flipped=l.side==="black";
  paintEvaluation(liveValue,state.flipped);
  render();
}
async function openExercise(id, custom = false) {
  await stopJob(false);
  const e = custom
    ? getDrills().find((z) => String(z.id) === String(id))
    : await api("exercise?id=" + encodeURIComponent(id));
  if (!e) throw Error("Позиция недоступна.");
  state.lesson = null;
  state.exercise = e;
  state.puzzleDone = false;
  state.feedback = null;
  await boardLoad({ fen: e.fen }, { reset: true });
  state.flipped = state.board.turn === "b";
  render();
}
async function playMove(uci) {
  if (state.movePending) return;
  state.movePending = true;
  try {
    if (state.exercise) {
      if (state.puzzleDone) return;
      const attemptedBoard=state.board;
      const e = state.exercise,
        result =
          e.kind === "repair"
            ? { correct: e.accepted?.includes(uci), explanation: e.accepted?.includes(uci) ? e.explanation : "Сыгранный ход отличается от устойчивого лучшего продолжения в этом разборе." }
            : await api("check", { id: e.id, uci });
      if(state.board!==attemptedBoard || state.exercise!==e)return;
      recordAnswer(e.id, result.correct);
      state.feedback =
        (result.correct ? "Цель задания выполнена. " : "Цель задания пока не выполнена. ") +
        (result.explanation || "");
      state.puzzleDone = result.correct;
      if (!result.correct) {
        state.selected = null;
        moveTutor.grade(attemptedBoard,attemptedBoard.path,uci,state.settings);
        render();
        return;
      }
    }
    const original = state.board,
      existing = original.variations?.find((v) => v.uci === uci);
    const b = await boardLoad({
      pgn: state.pgn,
      path: original.path,
      move: uci,
    });
    if (!b) return;
    if(state.exercise)moveTutor.grade(original,original.path,uci,state.settings);
    if (
      !existing &&
      original.path.every((x) => !x) &&
      !original.variations?.length
    ) {
      state.review = null;
      render();
    }
    if (state.playing) await computerReply();
  } finally {
    state.movePending = false;
  }
}
async function clickSquare(s, from = null) {
  const b = state.board;
  if (!b || state.movePending) return;
  if (state.annotations) {
    if (!state.selected) {
      state.selected = s;
    } else {
      const a = state.selected;
      if (a === s) {
        const m = state.marks[b.fen] || [];
        state.marks[b.fen] = m.includes(a)
          ? m.filter((v) => v !== a)
          : [...m, a];
      } else {
        const old = state.arrows[b.fen] || [];
        state.arrows[b.fen] = old.some(([f, t]) => f === a && t === s)
          ? old.filter(([f, t]) => f !== a || t !== s)
          : [...old, [a, s, state.stroke]];
      }
      state.selected = null;
    }
    render();
    return;
  }
  if (
    (state.playing && b.turn !== state.computerSide) ||
    (state.puzzleDone && state.exercise)
  )
    return;
  const start = from || state.selected,
    opts = start ? (b.legal || []).filter((u) => u.startsWith(start + s)) : [];
  if (opts.length > 1) {
    dialog(
      "Превращение пешки",
      '<div class="chips">' +
        opts
          .map(
            (u) =>
              '<button class="choice" data-promotion="' +
              u +
              '">' +
              esc({ q: "Ферзь", r: "Ладья", b: "Слон", n: "Конь" }[u[4]]) +
              "</button>",
          )
          .join("") +
        "</div>",
    );
    return;
  }
  if (opts.length) {
    await playMove(opts[0]);
    return;
  }
  state.selected =
    start === s
      ? null
      : (b.legal || []).some((u) => u.startsWith(s))
        ? s
        : null;
  render();
}
async function position(path) {
  state.playing = false;
  await boardLoad({ pgn: state.pgn, path }, {keepJob: state.jobKind === "review" && !!state.job});
}
async function runJob(kind, forComputer = false) {
  if (!state.board) return;
  if (kind === "analysis" && state.board.ended) {
    toast(state.board.status);
    return;
  }
  await stopJob(false);
  const token = ++epoch,
    b = state.board,
    s = { ...state.settings };
  state.error = null;
  state.job = "starting";
  state.jobKind = kind;
  state.progress = null;
  render();
  try {
    let result;
    const initialBoardRequest = boardRequest;
    if (s.adapter === "browser" && kind === "analysis") {
      state.workerAbort = new AbortController();
      state.job = "browser";
      const { analyzeInWorker } = await import("./worker-engine.js");
      if (token !== epoch) return;
      result = await analyzeInWorker(b.startFen || b.fen, s, {
        signal: state.workerAbort.signal,
        moves: (b.history || []).map((m) => m.uci),
      });
      for (const l of result.lines || []) if (!l.pv) l.pv = l.pvUci || [];
    } else {
      const j = await api("jobs", {
        kind,
        pgn: state.pgn,
        path: b.path,
        settings: s,
      });
      if (token !== epoch) {
        await api("jobs/" + encodeURIComponent(j.id), null, "DELETE");
        return;
      }
      state.job = j.id;
      let job = j;
      while (job.status === "queued" || job.status === "running") {
        if (token !== epoch) return;
        for (const row of job.moves || []) {
          const views = Object.fromEntries(Object.entries(row.scores).map(([model, score]) => [model, {...row, ...score}]));
          pendingMoves[row.ply-1] = {views};
        }
        state.progress = job.progress;
        render();
        await new Promise((r) => setTimeout(r, 320));
        if (token !== epoch) return;
        job = await api("jobs/" + encodeURIComponent(j.id) + (kind === "review" ? "?after="+pendingMoves.length : ""));
      }
      if (job.status !== "done")
        throw Error(job.error || "Вычисление остановлено.");
      result = job.result;
    }
    if (token !== epoch) return;
    state.job = null;
    state.progress = null;
    if (kind === "review") {
      pendingMoves = [];
      state.review = projectReview(result);
      state.tab = "moves";
      toast("Разбор партии готов");
      if(boardRequest===initialBoardRequest && (!mainPath() || !b.path.length))await position([0]);
      if (state.gameId) saveGame(false);
    } else {
      state.analysis = result;
      state.analysisFen = b.fen;
      state.tab = "engine";
      if (forComputer && state.playing && result.lines?.[0]?.uci) {
        await boardLoad(
          { pgn: state.pgn, path: b.path, move: result.lines[0].uci },
          { keepJob: true },
        );
      }
    }
    render();
  } catch (e) {
    if (token !== epoch) return;
    pendingMoves = [];
    state.error = e.message;
    state.job = null;
    state.playing = false;
    render();
  }
}
async function computerReply() {
  if (
    state.playing &&
    state.board?.legal.length &&
    state.board.turn !== state.computerSide
  )
    await runJob("analysis", true);
}
function gameTitle(h) {
  return h?.White && h.White !== "?" && h.Black && h.Black !== "?"
    ? h.White + " — " + h.Black
    : h?.Event && h.Event !== "?"
      ? h.Event
      : "Моя партия";
}
function saveGame(notify = true) {
  if (!state.board) return;
  const id = state.gameId || crypto.randomUUID(),
    h = state.board.headers;
  state.gameId = id;
  const item = {
    ...state.games.find((g) => g.id === id),
    id,
    title: gameTitle(h),
    pgn: state.pgn,
    headers: h,
    date: Date.now(),
    review: state.review,
  };
  state.games = [item, ...state.games.filter((g) => g.id !== id)];
  persist();
  if (notify) toast("Партия сохранена");
  render();
}
function exportFile(pgn = state.pgn) {
  const blob = new Blob([pgn], {
      type: "application/x-chess-pgn;charset=utf-8",
    }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "chess-academy.pgn";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function importDialog() {
  dialog(
    "Импорт партии",
    '<div class="stack"><label class="field">PGN партии или позиция FEN<textarea id="import-text" placeholder="1. e4 e5 2. Nf3 Nc6…"></textarea></label><label class="field">Загрузить PGN-файл<input id="pgn-file" type="file" accept=".pgn,.txt"></label><div class="actions">' +
      button("import-submit", "Открыть на доске", "import", "primary") +
      button("public-dialog", "Публичные партии", "", "ghost") +
      button("editor", "Редактор позиции", "pin", "ghost") +
      '</div><p class="err" id="import-error"></p></div>',
  );
}
async function acceptGames(items) {
  if (!items?.length) throw Error("Нет партий для импорта.");
  const g = items[0];
  state.page = "review";
  state.exercise = null;
  state.lesson = null;
  await boardLoad({ pgn: g.pgn, path: [] }, { reset: true });
  const additions = items.map((i) => ({
    id: crypto.randomUUID(),
    pgn: i.pgn,
    headers: i.headers,
    title: gameTitle(i.headers),
    date: Date.now(),
    review: null,
  }));
  state.games = [...additions, ...state.games];
  state.gameId = additions[0].id;
  persist();
  closeDialog();
  render();
  toast("Импортировано партий: " + items.length);
}
async function submitImport() {
  try {
    const value = document.querySelector("#import-text").value.trim();
    if (!value) throw Error("Вставьте PGN или FEN.");
    if (/^[prnbqkPRNBQK1-8]+\//.test(value)) {
      const b = await boardLoad({ fen: value }, { reset: true });
      if (!b) return;
      state.page = "free";
      state.exercise = null;
      state.lesson = null;
      closeDialog();
      render();
      return;
    }
    const r = await api("import", { pgn: value });
    await acceptGames(r.games);
  } catch (e) {
    document.querySelector("#import-error").textContent = e.message;
  }
}
async function searchEco(q) {
  const dest = document.querySelector("#eco-results");
  if (!dest) return;
  try {
    const list = await api("openings?q=" + encodeURIComponent(q));
    if (document.querySelector("#eco-query")?.value !== q) return;
    dest.innerHTML =
      list
        .map(
          (o, i) =>
            '<button class="section-toggle" data-eco="' +
            i +
            '"><span>' +
            esc(o.name) +
            '</span><span class="tag">' +
            esc(o.eco) +
            "</span></button>",
        )
        .join("") || '<p class="muted">Совпадений нет.</p>';
    dest._items = list;
  } catch (e) {
    dest.textContent = e.message;
  }
}
function publicDialog() {
  dialog(
    "Импорт публичных партий",
    '<label class="field">Источник<select id="public-source"><option value="lichess">Lichess</option><option value="chesscom">Chess.com</option></select></label><label class="field"><span id="public-label">Ссылка или ID партии Lichess</span><input id="public-id"></label><label class="field" id="month-field" hidden>Месяц архива<input id="public-month" type="month"></label>' +
      button("public-submit", "Загрузить партии", "import", "primary") +
      '<p id="import-error" class="err"></p>',
  );
}
async function publicImport() {
  const src = document.querySelector("#public-source").value,
    id = document.querySelector("#public-id").value.trim(),
    box = document.querySelector("#import-error");
  try {
    box.textContent = "Загружаем…";
    const r = await api(
      "public",
      src === "lichess"
        ? { source: src, id }
        : {
            source: src,
            username: id,
            month: document.querySelector("#public-month").value,
          },
    );
    await acceptGames(r.games);
  } catch (e) {
    box.textContent = e.message;
  }
}
function applySettings() {
  const s = state.settings,
    fields = ["depth", "multiPV", "nodes", "timeMs", "hashMB"];
  for (const k of fields) {
    const el = document.getElementById(k);
    if (!el.reportValidity() || el.value === "") return;
  }
  const settings = {
    ...s,
    mode: document.querySelector("#mode").value,
    adapter: document.querySelector("#adapter").value,
  };
  for (const k of fields)
    settings[k] = Number(document.getElementById(k).value);
  state.settings = settings;
  if(state.board && isBoardPage())refreshPosition();
  persist();
  closeDialog();
  render();
  toast("Параметры сохранены");
}
function fenDialog() {
  const b = state.board;
  if (!b) return;
  dialog(
    "Позиция FEN",
    '<label class="field">Положение фигур, очередь хода, рокировки и счётчики<textarea id="fen-text">' +
      esc(b.fen) +
      '</textarea></label><div class="actions">' +
      button("fen-open", "Открыть позицию", "free", "primary") +
      button("fen-copy", "Скопировать FEN", "", "btn") +
      button("fen-start", "Начальная позиция", "plus") +
      '</div><p id="fen-error" class="err"></p>',
  );
}
let sketch = null;
function editorDialog() {
  if (!state.board) return;
  sketch = {
    pieces: { ...state.board.squares },
    tool: "P",
    turn: state.board.turn,
    rights: state.board.fen.split(" ")[2],
    ep: state.board.fen.split(" ")[3],
  };
  drawEditor();
}
function drawEditor() {
  const ranks = Array.from(
    { length: 64 },
    (_, i) => "abcdefgh"[i % 8] + (8 - Math.floor(i / 8)),
  );
  dialog(
    "Редактор позиции",
    '<div class="editor-grid"><div class="board mini-board">' +
      ranks
        .map(
          (sq, i) =>
            '<button type="button" class="sq ' +
            ((i + Math.floor(i / 8)) % 2 ? "dark" : "light") +
            '" data-edit-square="' +
            sq +
            '" title="' +
            sq +
            '">' +
            (sketch.pieces[sq] ? piece(sketch.pieces[sq]) : "") +
            "</button>",
        )
        .join("") +
      '</div><div><div class="palette">' +
      Array.from("KQRBNPkqrbnp.")
        .map(
          (p) =>
            '<button class="chip-piece ' +
            (p === sketch.tool ? "picked" : "") +
            '" data-brush="' +
            p +
            '" title="' +
            (p === "." ? "Убрать фигуру" : pieceName(p)) +
            '">' +
            (p === "." ? "×" : piece(p)) +
            "</button>",
        )
        .join("") +
      '</div><label class="field">Очередь хода<select id="edit-turn"><option value="w">Белые</option><option value="b" ' +
      (sketch.turn === "b" ? "selected" : "") +
      '>Чёрные</option></select></label><label class="field">Права рокировки<input id="edit-rights" value="' +
      esc(sketch.rights) +
      '"></label><label class="field">Взятие на проходе<input id="edit-ep" value="' +
      esc(sketch.ep) +
      '"></label></div></div><div class="actions">' +
      button("editor-apply", "Применить позицию", "free", "primary") +
      button("editor-clear", "Убрать фигуры", "", "btn") +
      '</div><p id="fen-error" class="err"></p>',
  );
}
async function applyEditor() {
  const ranks = [];
  for (let r = 8; r; r--) {
    let line = "",
      n = 0;
    for (const f of "abcdefgh") {
      const p = sketch.pieces[f + r];
      if (!p) {
        n++;
        continue;
      }
      if (n) {
        line += n;
        n = 0;
      }
      line += p;
    }
    if (n) line += n;
    ranks.push(line);
  }
  const fen =
    ranks.join("/") +
    " " +
    sketch.turn +
    " " +
    (sketch.rights || "-") +
    " " +
    (sketch.ep || "-") +
    " 0 1";
  await openFen(fen);
}
async function openFen(fen) {
  try {
    await boardLoad({ fen }, { reset: true });
    state.exercise = null;
    state.lesson = null;
    state.page = "free";
    closeDialog();
    render();
  } catch (e) {
    document.querySelector("#fen-error").textContent = e.message;
  }
}
async function doAction(k) {
  if(k!=="replay")stopReplay();
  if(matePreview && k!=="flip"){
    previewRequest++;
    matePreview=null;
    if(k==="mate-back")alternative=null;
    automatic.set(alternative || state.board,state.settings);
    if(k==="mate-back")return render();
  }
  if(alternative && !["alternative","explain","flip","report","replay"].includes(k)){
    resetReviewView();
    automatic.set(state.board,state.settings);
    render();
  }
  const b = state.board;
  switch (k) {
    case "menu":
      state.menu = !state.menu;
      render();
      break;
    case "alternative":
      return toggleAlternative();
    case "explain":
      explanationOpen=!explanationOpen;
      return render();
    case "report":
      summaryOpen=!summaryOpen;
      return render();
    case "focus":{
      const moves=state.review.moves;
      const focus=moves.reduce((a,r)=>(r.winLoss||0)>(a.winLoss||0)?r:a);
      return position(Array(moves.indexOf(focus)+1).fill(0));
    }
    case "replay":
      if(replay)stopReplay();
      else {replay=true;scheduleReplay()}
      return render();
    case "import":
      return importDialog();
    case "import-submit":
      return submitImport();
    case "public-dialog":
      return publicDialog();
    case "public-submit":
      return publicImport();
    case "export": {
      let pgn = state.pgn;
      if (state.review)
        pgn = (await api("annotate", { pgn, review: state.review })).pgn;
      return exportFile(pgn);
    }
    case "save":
      return saveGame();
    case "engine-settings":
      return dialog("Параметры анализа", settingsFields());
    case "save-settings":
      return applySettings();
    case "fen":
      return fenDialog();
    case "fen-copy":
      await navigator.clipboard.writeText(
        document.getElementById("fen-text").value,
      );
      toast("FEN скопирован");
      break;
    case "fen-open":
      return openFen(document.getElementById("fen-text").value.trim());
    case "fen-start":
      return openFen(
        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      );
    case "editor":
      return editorDialog();
    case "editor-apply":
      return applyEditor();
    case "editor-clear":
      sketch.pieces = {};
      sketch.rights = "-";
      sketch.ep = "-";
      return drawEditor();
    case "flip":
      state.flipped = !state.flipped;
      render();
      break;
    case "annotations":
      state.annotations = !state.annotations;
      state.selected = null;
      render();
      break;
    case "clear-marks":
      state.marks[b.fen] = [];
      state.arrows[b.fen] = [];
      state.selected = null;
      render();
      break;
    case "first":
      return position([]);
    case "prev":
      return position(b.path.slice(0, -1));
    case "next":
      if (b.variations.length) return position(b.variations[0].path);
      break;
    case "last": {
      if (mainPath()) return position(b.mainline.at(-1)?.path || []);
      let view = b;
      while (view.variations.length)
        view = await api("board", {
          pgn: state.pgn,
          path: view.variations[0].path,
        });
      return position(view.path);
    }
    case "analyse":
      return runJob("analysis");
    case "review-all":
      return runJob("review");
    case "stop":
      state.playing = false;
      return stopJob();
    case "new-game": {
      await boardLoad({}, { reset: true });
      state.playing = true;
      state.flipped = state.computerSide === "b";
      render();
      return computerReply();
    }
    case "end-game":
      state.playing = false;
      return stopJob();
    case "comment":
      await boardLoad({
        pgn: state.pgn,
        path: b.path,
        comment: document.querySelector("#comment").value,
      });
      toast("Комментарий добавлен в PGN");
      break;
    case "opera":
      state.page = "review";
      state.exercise = null;
      state.lesson = null;
      return boardLoad(
        { pgn: OPERA, path: Array(13).fill(0) },
        { reset: true },
      );
    case "retry":
      return openExercise(state.exercise.id, state.exercise.kind === "repair");
    case "back-learning":
      return navigate(state.page);
  }
}
async function clicks(event) {
  const chart=event.target.closest("[data-graph]");
  if(chart && state.review){
    stopReplay();
    const rect=chart.getBoundingClientRect();
    const fraction=Math.max(0,Math.min(1,((event.clientX-rect.left)/rect.width*400-6)/388));
    return position(Array(1+Math.round(fraction*(state.review.moves.length-1))).fill(0));
  }
  const el = event.target.closest("button,[data-page]");
  if (!el) {
    if (state.menu && !event.target.closest(".rail")) {
      state.menu = false;
      render();
    }
    return;
  }
  if (el.disabled) return;
  const d = el.dataset;
  if(d.action!=="replay")stopReplay();
  if(d.mateStep)return inspectMate(Number(d.mateStep));
  if (d.page) return navigate(d.page);
  if (d.action) return doAction(d.action);
  if (d.tab) {
    state.tab = d.tab;
    return render();
  }
  if (d.square) return clickSquare(d.square);
  if (d.path !== undefined)
    return position(d.path ? d.path.split(",").map(Number) : []);
  if (d.ply) return position(Array(Number(d.ply)).fill(0));
  if (d.promotion) {
    closeDialog();
    return playMove(d.promotion);
  }
  if (d.game) {
    const g = state.games.find((x) => x.id === d.game);
    if (!g) return;
    state.page = "review";
    state.exercise = null;
    state.lesson = null;
    await boardLoad({ pgn: g.pgn }, { reset: true });
    state.review = projectReview(g.review);
    state.gameId = g.id;
    render();
    return;
  }
  if (d.remove) {
    dialog(
      "Удаление партии",
      "<p>Удалить «" +
        esc(state.games.find((g) => g.id === d.remove)?.title) +
        '» и её сохранённый разбор?</p><button class="btn" data-confirm-remove="' +
        esc(d.remove) +
        '">Удалить</button>',
    );
    return;
  }
  if (d.confirmRemove) {
    state.games = state.games.filter((g) => g.id !== d.confirmRemove);
    if (state.gameId === d.confirmRemove) state.gameId = null;
    persist();
    closeDialog();
    render();
    return;
  }
  if (d.studyGroup) { studyGroup=d.studyGroup; selectedStudy=""; return render(); }
  if (d.lesson) return openLesson(d.lesson);
  if (d.exercise) return openExercise(d.exercise);
  if (d.drill) return openExercise(d.drill, true);
  if (d.eco !== undefined) {
    const o = document.querySelector("#eco-results")._items[Number(d.eco)];
    if (o) {
      state.page = "free";
      const temp = await boardLoad({ pgn: o.pgn }, { reset: true });
      if (temp) await position(temp.mainline.at(-1)?.path || []);
    }
    return;
  }
  if (d.brush) {
    sketch.tool = d.brush;
    return drawEditor();
  }
  if (d.editSquare) {
    if (sketch.tool === ".") delete sketch.pieces[d.editSquare];
    else sketch.pieces[d.editSquare] = sketch.tool;
    return drawEditor();
  }
}
function showError(error) {
  state.error = error.message || String(error);
  toast(state.error);
  render();
}
document.addEventListener("click", (event) => {
  clicks(event).catch(showError);
});
function legalTargets(board, square) {
  return new Set((board?.legal || []).filter(move => square && move.startsWith(square)).map(move => move.slice(2, 4)));
}
installBoardDrag(
  sq => {
    if (matePreview || alternative || state.annotations || state.movePending ||
        (state.playing && state.board?.turn !== state.computerSide) || (state.puzzleDone && state.exercise)) return;
    return legalTargets(state.board, sq);
  },
  (to,from)=>clickSquare(to,from).catch(showError)
);
document.addEventListener("keydown", (e) => {
  if (
    document.querySelector("#dialog").open ||
    !isBoardPage() ||
    state.exercise ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)
  )
    return;
  const action = {
    ArrowLeft: "prev",
    ArrowRight: "next",
    Home: "first",
    End: "last",
  }[e.key];
  if (action && state.board) {
    e.preventDefault();
    doAction(action).catch(showError);
  }
});
let searchTimer;
document.addEventListener("input", (e) => {
  const a = e.target;
  if (a.id === "games-filter") {
    state.filter = a.value;
    document.querySelector("#game-list").innerHTML = gamesList();
  }
  if (a.id === "eco-query") {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchEco(a.value), 200);
  }
  if (a.id === "edit-rights") sketch.rights = a.value;
  if (a.id === "edit-ep") sketch.ep = a.value;
  if (["timeMs", "nodes", "depth", "multiPV", "hashMB"].includes(a.id))
    document.querySelector("#mode").value = "custom";
});
document.addEventListener("change", async (e) => {
  const a = e.target;
  try {
    if(a.id==="review-model"){
      resetReviewView();automatic.set(state.board,state.settings);
      state.settings.model=a.value;
      state.review=projectReview(state.review);
      if(tutorRow?.scores){Object.assign(tutorRow,tutorRow.scores[a.value]);tutorMessage=tutorText(tutorRow)}
      persist();render();
    }
    if (a.id === "pgn-file" && a.files[0]) {
      if (a.files[0].size > 8 * 1024 * 1024)
        throw Error("Файл превышает 8 МБ.");
      document.querySelector("#import-text").value = await a.files[0].text();
    }
    if (a.id === "computer-color") {
      state.computerSide = a.value;
      state.playing = false;
      await stopJob();
    }
    if (a.id === "mode" && a.value !== "custom") {
      document.querySelector("#depth").value = {
        quick: 8,
        standard: 12,
        deep: 18,expert:24,
      }[a.value];
      document.querySelector("#nodes").value = 0;
      document.querySelector("#multiPV").value = a.value === "quick" ? 2 : 3;
      document.querySelector("#timeMs").value = a.value === "quick" ? 300 : 0;
    }
    if (a.id === "stroke") state.stroke = a.value;
    if (a.id === "edit-turn") sketch.turn = a.value;
    if (a.id === "public-source") {
      document.querySelector("#month-field").hidden = a.value === "lichess";
      document.querySelector("#public-label").textContent =
        a.value === "lichess"
          ? "Ссылка или ID партии Lichess"
          : "Имя игрока Chess.com";
    }
  } catch (err) {
    showError(err);
  }
});
async function boot() {
  render();
  const tasks = [
    boardLoad({}, { reset: true }),
    getEducation(),
    loadPersonal(),
    api("engine").then((x) => {
      state.engine = x;
      render();
    }),
  ];
  const results = await Promise.allSettled(tasks);
  for (const x of results) if (x.status === "rejected") showError(x.reason);
  const qp = new URLSearchParams(location.search);
  if (qp.has("study")) {
    const chapter=state.education?.studies?.find(c=>c.id===qp.get("study"));
    if(chapter){studyGroup=chapter.group;selectedStudy=chapter.study;}
    await navigate("academy");
  } else if (qp.has("fen")) {
    await openInitialFen(qp.get("fen"));
  }
}
async function openInitialFen(fen) {
  state.page = "free";
  await boardLoad({ fen }, { reset: true });
}
boot().catch(showError);

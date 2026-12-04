import {installBoardDrag} from './board-drag.js';
import {livePosition,paintEvaluation} from './live-position.js';
import {tutor,tutorText} from './move-tutor.js';
const automatic=livePosition(value=>paintEvaluation(value,run?.side==='b'));
const grader=tutor(text=>el('move-grade').textContent=text);
window.addEventListener('pagehide',()=>{automatic.stop();grader.stop()});
import {piece} from "./pieces.js";
import {trainingRecord} from "./personal.js";
import {acceptAlternative, chooseOpponent, opponentMode} from "./repertoire-logic.js";

const el = id => document.getElementById(id);
const key = "chess-academy:repertoire:1";
const read = () => {try {return JSON.parse(localStorage.getItem(key)) || {}} catch {return {}}};
const store = read();
store.problems ||= {};
store.completed ||= {};
const save = () => {try {localStorage.setItem(key, JSON.stringify(store))} catch {el("prompt").textContent = "Хранилище браузера недоступно. Прогресс сохранится до закрытия страницы."}};
const pieces = {k:"король", q:"ферзь", r:"ладья", b:"слон", n:"конь", p:"пешка"};
const startPly = {italian:5, knights:7, scandinavian:5, french:5, caro:7};
let run, board, selected = "", busy = false, lessons = [], activeJob;
async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)
  });
  const answer = await response.json();
  if (!response.ok) throw Error(answer.error || "Ошибка запроса.");
  return answer;
}
async function engineJob(kind, payload) {
  let job = await api("/api/jobs", {kind,...payload,settings:{depth:12,multiPV:3}});
  activeJob = job.id;
  try {
    while (job.status === "queued" || job.status === "running") {
      await new Promise(resolve=>setTimeout(resolve,180));
      job = await api("/api/jobs/"+job.id);
    }
    if (job.status !== "done") throw Error(job.error || "Расчёт остановлен.");
    return job.result;
  } finally {activeJob = null}
}
window.addEventListener("pagehide",()=>{if(activeJob)fetch("/api/jobs/"+activeJob,{method:"DELETE",keepalive:true}).catch(()=>{})});
function boardPayload() {return {pgn:run.pgn,path:run.path}}
function update(next) {
  board = next;
  automatic.set(board);

  run.pgn = board.pgn;
  run.path = board.path;
  store.session = run;
  selected = "";
  save();
  render();
}
function render() {
  const boardBox = el("board");
  boardBox.replaceChildren();
  const files = run.side === "w" ? "abcdefgh" : "hgfedcba";
  const ranks = run.side === "w" ? "87654321" : "12345678";
  for (const rank of ranks) for (const file of files) {
    const square = file + rank, button = document.createElement("button"), symbol = board.squares[square];
    button.dataset.square = square;
    button.setAttribute("aria-label",square+(symbol ? " "+pieces[symbol.toLowerCase()] : ""));
    button.className = "cell sq";
    button.classList.toggle("occupied",Boolean(symbol));
    button.classList.toggle("dark", ("abcdefgh".indexOf(file)+Number(rank))%2===1);
    button.classList.toggle("last", [board.lastMove?.slice(0,2),board.lastMove?.slice(2,4)].includes(square));
    button.classList.toggle("selected",square === selected);
    button.classList.toggle("legal",Boolean(selected && board.legal.some(m=>m.startsWith(selected+square))));
    button.classList.toggle("check",square === board.checkSquare);
    if (symbol) button.innerHTML = piece(symbol);
    if (file===files[0] || rank===ranks.at(-1)) {
      const coord=document.createElement("small");coord.textContent=square;button.append(coord);
    }
    boardBox.append(button);
  }
  el("chapters").href="/?study="+encodeURIComponent(run.id);
  el("title").textContent = run.title;
  el("turn").textContent = run.done ? "Тренировка завершена" : "Вы играете "+(run.side === "w"?"белыми":"чёрными");
  el("count").textContent = "Своих ходов выполнено: "+run.steps+" из "+run.target;
  el("progress").max=run.target;el("progress").value=run.steps;
  el("history").textContent = board.history.map(m=>(m.color==="w"?m.number+". ":"")+m.san).join(" ");
  el("prompt").textContent=run.done ? run.plan : run.offbook ? "Вы вышли из учебной линии. Проверьте шахи, взятия и угрозы соперника." : "Продолжите вариант за свою сторону. Можно сыграть и собственный ход.";
  el("feedback").textContent = run.note || "";
  controls();
}
function controls() {
  for(const id of ["new","lesson","mode"])el(id).disabled=busy;
  el("hint").disabled=busy||!board||run.done;
  el("retry").disabled=busy||!Object.values(store.problems).some(p=>!p.solved||p.record.due<=Date.now());
}
async function lock(operation) {
  if(busy)return;
  busy=true;controls();
  try {await operation()} catch(error) {el("feedback").textContent=error.message}
  finally {busy=false;controls()}
}
function complete() {
  if(!run.done) {
    run.done=true;
    if(!run.retryKey && run.forkIndex==null)store.completed[run.id]=(store.completed[run.id]||0)+1;
    save();render();
  }
}
async function opponent() {
  if (run.done || board.ended || run.steps >= run.target) return complete();
  if (board.turn === run.side) return;
  const mode=opponentMode(run.mode,store.completed[run.id]||0);
  let move=run.offbook ? null : chooseOpponent(board,mode,run.steps>=2 && !run.surprise);
  if(!move && !run.offbook)return complete();
  if(!move) {
    el("feedback").textContent="Stockfish подбирает ответ…";
    const result=await engineJob("analysis",boardPayload());
    move={uci:result.lines[0]?.uci,outside:true};
    if(!move.uci)return complete();
  }
  const next=await api("/api/board",{...boardPayload(),move:move.uci});
  if(move.outside && !run.offbook) {
    run.offbook = true;
    run.surprise = true;
    run.note += "\nСоперник выбрал легальное продолжение вне урока. Оцените новую позицию самостоятельно.";
  }
  run.note += "\nОтвет соперника: "+next.history.at(-1).san+". "+(next.comment || next.purpose);
  update(next);
  if(board.ended || (!run.offbook && !board.variations.length))complete();
}
function recordProblem() {
  const id=run.id+":"+board.fen;
  const prev=store.problems[id];
  store.problems[id]={snapshot:{...run,retryKey:id,steps:0,target:1,done:false,note:"Повторите решение в этой позиции."},
    record:trainingRecord(prev?.record,false),solved:false};
  save();
}
async function play(uci) {
  const known=!run.offbook && board.variations.some(move=>move.uci===uci);
  let feedback="";
  grader.stop();el("move-grade").textContent="";
  if(!known) {
    el("feedback").textContent="Stockfish сравнивает ваш ход с лучшим…";
    const candidate=await api("/api/board",{fen:board.fen,move:uci});
    const result=await engineJob("review",{pgn:candidate.pgn});
    const row=result.moves[0];
    if(!acceptAlternative(row)) {
      if (!row.comparable) {
        run.note="Линии достигли разной глубины: оценить ответ не удалось. Попробуйте учебное продолжение.";
      } else {
        recordProblem();
        grader.stop();el("move-grade").textContent=tutorText(row);run.note="Попробуйте ещё раз. "+(row.brief || row.explanation.split("\n")[0]);
      }
      save();render();return;
    }
    feedback="Альтернативный ход принят. "+(row.brief || row.explanation.split("\n")[0]);
    el("move-grade").textContent=tutorText(row);
  }
  const next=await api("/api/board",{...boardPayload(),move:uci});
  if(known)grader.grade(board,board.path,uci);
  if(!known)run.offbook=true;
  run.steps++;
  run.note=feedback || "Продолжение урока: "+next.history.at(-1).san+". "+(next.comment || next.purpose);
  if(run.retryKey) {
    const problem=store.problems[run.retryKey];
    if(problem){problem.solved=true;problem.record=trainingRecord(problem.record,true)}
  }
  update(next);
  await opponent();
}
el("board").addEventListener("click",event=>{
  const square=event.target.closest("[data-square]")?.dataset.square;
  if(!square||busy||!board||run.done||run.side!==board.turn)return;
  chooseSquare(square,selected);
});
function chooseSquare(square,from) {
  const matches=from ? board.legal.filter(m=>m.startsWith(from+square)) : [];
  if(matches.length) {
    let move=matches[0];
    if(matches.length>1) {
      const promote=window.prompt("Превращение: q — ферзь, r — ладья, b — слон, n — конь","q");
      move=matches.find(m=>m.endsWith(promote?.toLowerCase()));
      if(!move)return;
    }
    selected="";lock(()=>play(move));
  } else {selected=selected!==square && board.legal.some(m=>m.startsWith(square))?square:"";render()}
}
installBoardDrag(square=>{
  if(busy || !board || run.done || run.side!==board.turn)return;
  return new Set(board.legal.filter(m=>m.startsWith(square)).map(m=>m.slice(2,4)));
},chooseSquare);
async function start(forkIndex=null) {
  grader.stop();el("move-grade").textContent="";
  const lesson=await api("/api/lesson?id="+encodeURIComponent(el("lesson").value));
  const fork=lesson.forks?.[forkIndex];
  const suffix=fork ? "&fork="+forkIndex : "";
  if(lesson.group)history.replaceState(null,"","?chapter="+encodeURIComponent(lesson.id)+suffix);
  else history.replaceState(null,"",location.pathname);
  const path=fork?.path || Array(lesson.startPly ?? startPly[lesson.id] ?? 0).fill(0);
  const position=await api("/api/board",{pgn:lesson.pgn,path});
  run={id:lesson.id,title:lesson.title,plan:lesson.plan,side:lesson.side==="white"?"w":"b",
    mode:el("mode").value,forkIndex:fork ? forkIndex : null,offbook:false,target:fork ? 1 : lesson.group ? Math.ceil((position.mainline.length-path.length)/2) : 6,steps:0,note:fork ? fork.move+" · "+fork.why : lesson.summary};
  update(position);await opponent();
}
el("new").onclick=()=>lock(()=>start(run?.forkIndex));
el("lesson").onchange=()=>lock(start);
el("mode").onchange=()=>lock(()=>start(run?.forkIndex));
el("retry").onclick=()=>lock(async()=>{
  const problem=Object.values(store.problems).filter(p=>!p.solved||p.record.due<=Date.now()).sort((a,b)=>a.record.due-b.record.due)[0];
  if(!problem)return;
  grader.stop();el("move-grade").textContent="";
  const snapshot={...problem.snapshot};
  const next=await api("/api/board",{pgn:snapshot.pgn,path:snapshot.path});
  run=snapshot;el("lesson").value=run.id;el("mode").value=run.mode;update(next);
});
el("hint").onclick=()=>lock(async()=>{
  if(!run.offbook && board.variations.length) {
    const next=await api("/api/board",{...boardPayload(),path:board.variations[0].path});
    el("feedback").textContent="В уроке сыграно "+next.history.at(-1).san+". "+(next.comment || next.purpose);
  } else {
    el("feedback").textContent="Stockfish ищет продолжение…";
    const result=await engineJob("analysis",boardPayload());
    el("feedback").textContent="Линия Stockfish: "+result.lines[0].pv.slice(0,5).join(" ")+".";
  }
});
lock(async()=>{
  const catalog=await api("/api/education");
  lessons=[...catalog.lessons,...(catalog.studies || [])];
  for(const lesson of lessons)el("lesson").add(new Option(lesson.title,lesson.id));
  const chapter=new URLSearchParams(location.search).get("chapter");
  const forkText=new URLSearchParams(location.search).get("fork");
  const requestedFork=/^\d+$/.test(forkText || "") ? Number(forkText) : null;
  if(chapter && lessons.some(l=>l.id===chapter) && (store.session?.id!==chapter || store.session.done || (store.session.forkIndex ?? null)!==requestedFork)) {
    el("lesson").value=chapter;
    return start(requestedFork);
  }
  if(store.session && lessons.some(l=>l.id===store.session.id)) {
    run=store.session;
    el("lesson").value=run.id;el("mode").value=run.mode;
    update(await api("/api/board",boardPayload()));
    if(!run.done)await opponent();
  } else await start();
});

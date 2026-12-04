// Move the actual piece with the pointer. Taps and keyboard clicks retain native button behaviour.
export function installBoardDrag(canMove, drop){
  let drag=null, suppressUntil=0;
  function finish(){
    if(!drag)return;
    drag.cell.classList.remove('moving-piece');
    drag.piece.style.removeProperty('transform');
    if(drag.cell.hasPointerCapture(drag.id))drag.cell.releasePointerCapture(drag.id);
    drag=null;
  }
  document.addEventListener('pointerdown',e=>{
    const cell=e.target.closest('.board [data-square]'), piece=cell?.querySelector('.piece');
    if(!e.isPrimary || e.button!==0 || !piece || !canMove(cell.dataset.square))return;
    finish();
    drag={cell,piece,id:e.pointerId,x:e.clientX,y:e.clientY,active:false};
  });
  document.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id)return;
    if(!drag.cell.isConnected){finish();return}
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(!drag.active && Math.hypot(x,y)<5)return;
    if(!drag.active){drag.active=true;drag.cell.setPointerCapture(e.pointerId);drag.cell.classList.add('moving-piece')}
    drag.piece.style.transform='translate('+x+'px,'+y+'px)';
    e.preventDefault();
  });
  document.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    const {active,cell}=drag;
    finish();
    if(!active)return;
    suppressUntil=performance.now()+350;
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.board [data-square]');
    if(target && cell.isConnected && cell!==target)drop(target.dataset.square,cell.dataset.square);
  });
  document.addEventListener('pointercancel',finish);
  window.addEventListener('blur',finish);
  document.addEventListener('click',e=>{
    if(e.detail && performance.now()<suppressUntil && e.target.closest('.board')){
      e.preventDefault();e.stopImmediatePropagation();suppressUntil=0;
    }
  },true);
}

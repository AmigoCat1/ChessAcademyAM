// Move the actual piece with the pointer. Taps and keyboard clicks retain native button behaviour.
export function installBoardDrag(getTargets, drop){
  let drag=null, suppressUntil=0;
  function finish(){
    if(!drag)return;
    for(const cell of drag.changedHints)cell.classList.toggle('legal');
    drag.cell.classList.remove('moving-piece');
    drag.piece.style.removeProperty('transform');
    if(drag.cell.hasPointerCapture(drag.id))drag.cell.releasePointerCapture(drag.id);
    drag=null;
  }
  function centerAt(x,y){
    drag.piece.style.transform='translate('+(x-drag.centerX)+'px,'+(y-drag.centerY)+'px)';
  }
  document.addEventListener('pointerdown',e=>{
    const cell=e.target.closest('.board [data-square]'), piece=cell?.querySelector('.piece');
    if(!e.isPrimary || e.button!==0 || !piece)return;
    const targets=getTargets(cell.dataset.square);
    if(!targets?.size)return;
    finish();
    const changedHints=[];
    for(const square of cell.closest('.board').querySelectorAll('[data-square]')){
      if(square.classList.contains('legal')===targets.has(square.dataset.square))continue;
      square.classList.toggle('legal');
      changedHints.push(square);
    }
    const rect=piece.getBoundingClientRect();
    drag={cell,piece,changedHints,id:e.pointerId,x:e.clientX,y:e.clientY,active:false,
      centerX:rect.left+rect.width/2,centerY:rect.top+rect.height/2};
    cell.setPointerCapture(e.pointerId);
    cell.classList.add('moving-piece');
    centerAt(e.clientX,e.clientY);
  });
  document.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id)return;
    if(!drag.cell.isConnected){finish();return}
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(Math.hypot(x,y)>=5)drag.active=true;
    centerAt(e.clientX,e.clientY);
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
  document.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)finish()});
  document.addEventListener('lostpointercapture',e=>{if(drag?.cell===e.target && drag.id===e.pointerId)finish()});
  window.addEventListener('blur',finish);
  document.addEventListener('click',e=>{
    if(e.detail && performance.now()<suppressUntil && e.target.closest('.board')){
      e.preventDefault();e.stopImmediatePropagation();suppressUntil=0;
    }
  },true);
}

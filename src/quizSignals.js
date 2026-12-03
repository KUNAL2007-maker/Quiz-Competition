export function screenshotShortcut(event,platform=navigator.userAgent) {
  if(event.repeat)return false;
  if(event.key==='PrintScreen'||event.code==='PrintScreen'||event.keyCode===44)return true;
  return event.type==='keydown' && event.metaKey && event.shiftKey &&
    ((/Mac|iPad/i.test(platform) && ['Digit3','Digit4','Digit5'].includes(event.code)) ||
      (event.code==='KeyS' && /Windows/i.test(platform)));
}

export function fullscreenElement(doc=document){
  return doc.fullscreenElement || doc.webkitFullscreenElement;
}
export function fullQuizWindow(doc=document,win=window){
  if(fullscreenElement(doc)!==doc.documentElement)return false;
  // Use the outer window so an on-screen keyboard or page zoom alone does not hide answers.
  const {availWidth,availHeight}=win.screen;
  return !(win.outerWidth>0 && win.outerWidth<availWidth*.88 ||
           win.outerHeight>0 && win.outerHeight<availHeight*.88);
}
export function watchQuizWindow(update){
  const events=[[document,'fullscreenchange'],[document,'webkitfullscreenchange'],[window,'resize'],[window,'pageshow']];
  for(const [target,name] of events)target.addEventListener(name,update);
  return ()=>{for(const [target,name] of events)target.removeEventListener(name,update)};
}

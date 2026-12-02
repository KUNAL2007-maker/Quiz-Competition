export function screenshotShortcut(event) {
  if(event.repeat)return false;
  if(event.key==='PrintScreen')return event.type==='keyup';
  return event.type==='keydown' && event.metaKey && event.shiftKey &&
    ((/Mac/i.test(navigator.userAgent) && ['Digit3','Digit4','Digit5'].includes(event.code)) ||
      (event.code==='KeyS' && /Windows/i.test(navigator.userAgent)));
}

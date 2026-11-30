export function eventPhase(event, now) {
  if (event.archived || event.stoppedAt || now >= event.closes) return 'closed';
  return now < event.opens ? 'upcoming' : 'open';
}

export function liveCompetitions(events, now) {
  return events.filter(event => event.mode !== 'practice' && eventPhase(event, now) === 'open');
}

export function directoryEvents(events, view, now) {
  return events.filter(event => {
    const phase = eventPhase(event, now);
    return view === 'history' ? phase === 'closed' : view === 'current' ? phase !== 'closed' : phase === view;
  });
}

export function nextBoundary(events, now) {
  let next = Infinity;
  for (const event of events) {
    if (eventPhase(event, now) === 'closed') continue;
    const boundary = now < event.opens ? event.opens : event.closes;
    if (boundary > now) next = Math.min(next, boundary);
  }
  return next;
}

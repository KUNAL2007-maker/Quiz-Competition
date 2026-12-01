import {rankingPhase,resultsReleaseAt} from '../shared/results.js';

export function visibleRankings(events, now) {
  const provisional = events.filter(event => rankingPhase(event, now) === 'provisional');
  provisional.sort((a,b) => resultsReleaseAt(b) - resultsReleaseAt(a));
  return [...liveCompetitions(events, now), ...provisional];
}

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
    if (view === 'all') return true;
    if (phase === 'closed') return view === (event.archived || now >= historyAt(event) ? 'history' : 'finished');
    return view === 'current' || phase === view;
  });
}

const historyAt = event => Math.min(event.stoppedAt ?? event.closes,event.closes) + 24*60*60*1000;

export function nextBoundary(events, now) {
  let next = Infinity;
  for (const event of events) {
    const phase = eventPhase(event, now);
    if (event.archived) continue;
    const boundary = phase === 'closed' ? (rankingPhase(event,now)==='provisional'?resultsReleaseAt(event):historyAt(event)) : phase === 'upcoming' ? event.opens : event.closes;
    if (boundary > now) next = Math.min(next, boundary);
  }
  return next;
}

const publicationDelay = 12 * 60 * 60 * 1000;

export const resultsReleaseAt = event => Math.min(event.stoppedAt ?? event.closes,event.closes) + publicationDelay;

export function rankingPhase(event, now) {
  if (event.mode === 'practice') return 'unavailable';
  if (event.archived || now >= resultsReleaseAt(event)) return 'final';
  if (event.stoppedAt || now >= event.closes) return 'provisional';
  return now >= event.opens ? 'live' : 'upcoming';
}

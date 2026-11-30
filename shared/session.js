// Firebase auth_time is the sign-in time in seconds, even on refreshed tokens.
export function sessionDeadline(claims) {
  if (claims.firebase?.sign_in_provider !== 'google.com') return Infinity;
  return Number.isSafeInteger(claims.auth_time) && claims.auth_time > 0
    ? (claims.auth_time + 3600) * 1000 : 0;
}

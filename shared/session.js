// Firebase auth_time is the sign-in time in seconds, even on refreshed tokens.
export function sessionDeadline(claims) {
  if (!['google.com','password'].includes(claims.firebase?.sign_in_provider)) return 0;
  return Number.isSafeInteger(claims.auth_time) && claims.auth_time > 0
    ? (claims.auth_time + 72 * 3600) * 1000 : 0;
}

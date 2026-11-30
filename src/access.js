const publicPath = /^\/(?:login|auth\/action|about|privacy|terms|refund|(?:leaderboard|standings)(?:\/[\w-]+)?|verify\/[\w-]+)\/?$/;
const returnPath = /^\/(?:competitions|arena|quiz(?:\/[\w-]+)?|profile|certification|admin|settings|results)\/?$/;

export function isPublicPage(pathname) {
  return publicPath.test(pathname);
}

export function afterLogin(value) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value)) return '/';
  const path = value.split(/[?#]/, 1)[0];
  return returnPath.test(path) ? value : '/';
}

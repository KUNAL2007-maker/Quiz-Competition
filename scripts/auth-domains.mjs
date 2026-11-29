import {project, token} from '../server/cloud.js';

// Explicit operator command for the two production site domains.
const expected = process.argv[2];
if (!expected || project() !== expected) throw Error('Supply the configured Firebase project ID.');
const endpoint = new URL('https://identitytoolkit.googleapis.com/admin/v2/projects/' + encodeURIComponent(expected) + '/config');
const headers = {Authorization: 'Bearer ' + await token(), 'Content-Type':'application/json'};
const hosts = ['www.nullorigin.live', 'nullorigin.live'];
async function readDomains() {
  const url = new URL(endpoint);
  url.searchParams.set('fields','authorizedDomains');
  const response = await fetch(url,{headers,signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw Error('Firebase domain lookup returned ' + response.status);
  const {authorizedDomains} = await response.json();
  if (!Array.isArray(authorizedDomains)) throw Error('Domain list unavailable');
  return authorizedDomains;
}
const existing = await readDomains();
if (!hosts.every(host => existing.includes(host))) {
  if (!process.argv.includes('--apply')) throw Error('Production host missing from Firebase');
  const updateUrl = new URL(endpoint);
  updateUrl.searchParams.set('updateMask','authorizedDomains');
  updateUrl.searchParams.set('fields','authorizedDomains');
  const response = await fetch(updateUrl,{
    method:'PATCH',headers,signal:AbortSignal.timeout(12000),
    body:JSON.stringify({authorizedDomains:[...new Set([...existing,...hosts])]})
  });
  if (!response.ok) throw Error('Firebase domain update returned ' + response.status);
  const current = await readDomains();
  if (!hosts.every(host => current.includes(host))) throw Error('Production authorization is pending');
}
console.log('Firebase production sign-in domains verified');

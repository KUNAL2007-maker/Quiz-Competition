import {gunzipSync} from 'node:zlib';

let cached;
export function archiveIndex(){
  if(cached)return cached;
  const first=process.env.HISTORICAL_AWARD_INDEX_1;
  const second=process.env.HISTORICAL_AWARD_INDEX_2;
  if(!first || !second)return null;
  const index=JSON.parse(gunzipSync(Buffer.from(first+second,'base64')).toString('utf8'));
  if(!index.owners || !Array.isArray(index.awards))throw new Error('Invalid historical award index');
  cached=index;
  return cached;
}

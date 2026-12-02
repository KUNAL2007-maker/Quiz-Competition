import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import test from 'node:test';
import {confirmHost,isQuizHost,readSigningKey} from '../server/cloud.js';
import {profileData} from '../server/domain.js';

test('host access requires an active verified account and a current session',async()=>{
  const host={uid:'host',email:'host@example.invalid',authTime:100};
  const record={localId:host.uid,email:host.email,emailVerified:true,validSince:'100'};
  await confirmHost(host,async()=>record);
  for(const update of [{disabled:true},{emailVerified:false},{validSince:'101'},{localId:'other'},{email:'other@example.invalid'}]){
    await assert.rejects(confirmHost(host,async()=>({...record,...update})),{status:401});
  }
  await assert.rejects(confirmHost(host,async()=>null),{status:401});
});

test('only the configured verified identity can host', () => {
  const email = 'host@example.invalid';
  const expected = createHash('sha256').update(email).digest('hex');
  const claims = {email: email.toUpperCase(), email_verified: true, firebase: {sign_in_provider: 'google.com'}};
  assert.equal(isQuizHost(claims, expected), true);
  assert.equal(isQuizHost({...claims, firebase: {sign_in_provider: 'password'}}, expected), true);
  assert.equal(isQuizHost({...claims, email_verified: false}, expected), false);
  assert.equal(isQuizHost({...claims, email: 'contact@nullorigin.live'}, expected), false);
  assert.equal(isQuizHost(claims, ''), false);
  assert.throws(() => profileData({fullName: email, username: 'Host', phone: '9123456780'}, 'u'), /public contact/);
});

test('Firebase accepts dashboard and JSON representations of the same signing key', () => {
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  const pem = privateKey.export({format: 'pem', type: 'pkcs8'});
  const representations = [
    pem,
    JSON.stringify(pem),
    JSON.stringify({private_key: pem}),
    '"private_key": ' + JSON.stringify(pem) + ',',
    pem.replaceAll('\n', '\\\\r\\\\n'),
    pem.replaceAll('\n', ' '),
  ];
  for (const input of representations) assert.equal(readSigningKey(input), pem);
  assert.throws(() => readSigningKey('missing key'), {status: 503});
});

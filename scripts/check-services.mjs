import {randomUUID} from 'node:crypto';
import {db} from '../server/cloud.js';
import {smtpTransport} from '../server/mail.js';

// Read-only checks, run explicitly in the environment being validated.
async function verifyMail() {
  const transport = smtpTransport();
  try {
    await transport.verify();
  } finally {
    transport.close();
  }
}

async function verifyStandingsQuery() {
  const filters = [
    ['eventId', 'EQUAL', 'service-check-' + randomUUID()],
    ['status', 'EQUAL', 'completed'],
    ['publishedAt', 'GREATER_THAN_OR_EQUAL', {timestamp: new Date().toISOString()}],
  ];
  await db.query('attempts', filters, [['publishedAt', 'ASCENDING']], 1, ['username', 'score', 'elapsed', 'publishedAt']);
}

const checks = [['SMTP authentication', verifyMail], ['Standings query', verifyStandingsQuery]];
await Promise.all(checks.map(async ([label, run]) => {
  try {
    await run();
    console.log(label + ' passed');
  } catch (error) {
    // Provider responses can contain account details. Report only a status or error code.
    const code = String(error.code || error.status || 'unavailable');
    console.error(label + ' failed (' + (/^[A-Z0-9_]{1,40}$/.test(code) ? code : 'unavailable') + ')');
    if (error.indexUrl) console.error('Index setup: ' + error.indexUrl);
    process.exitCode = 1;
  }
}));

// Headless end-to-end test: two players in one room (worker threads, each its own copy of the
// game), an in-process room server, and the full loop from lobby to save and reload.
//   npx vite build --ssr tests/e2e/client.ts --outDir node_modules/.cache/e2e --emptyOutDir && node tests/e2e/run.mjs
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { handleFetch, openSocket, socketSend, socketClose } from './room.mjs';

const bundle = fileURLToPath(new URL('../../node_modules/.cache/e2e/client.js', import.meta.url));
const threads = {};
const results = [];
const done = new Set();
const send = (t, m) => t.postMessage(m);

function start(role) {
  const t = new Worker(bundle, { workerData: { role } });
  threads[role] = t;
  t.on('message', (m) => {
    switch (m.op) {
      case 'fetch': { const r = handleFetch(m); send(t, { op: 'fetch-res', id: m.id, ...r }); break; }
      case 'ws-open': openSocket(t, m.sid, m.url, send); break;
      case 'ws-send': socketSend(t, m.sid, m.data, send); break;
      case 'ws-close': socketClose(t, m.sid, send); break;
      case 'code': send(threads.joiner, { op: 'code', code: m.code }); break;
      case 'flag': for (const o of Object.values(threads)) send(o, { op: 'flag', name: m.name }); break;
      case 'check': {
        results.push(m);
        console.log(`${m.ok ? 'PASS' : 'FAIL'} [${m.who}·${m.step}] ${m.name}${m.detail ? ` — ${m.detail}` : ''}`);
        break;
      }
      case 'done': done.add(m.who); if (done.size === 2) end(); break;
    }
  });
  t.on('error', (err) => { console.log(`FAIL [${role}] thread crashed — ${err.stack ?? err}`); results.push({ ok: false }); done.add(role === 'host' ? 'H' : 'J'); if (done.size === 2) end(); });
}

function end() {
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  for (const t of Object.values(threads)) void t.terminate();
  process.exit(failed ? 1 : 0);
}

setTimeout(() => { console.log('FAIL whole test timed out after 5 min'); end(); }, 300_000).unref();
start('host');
start('joiner');

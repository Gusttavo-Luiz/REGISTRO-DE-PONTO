// Promoção de funcionário a gestor, mantendo o histórico (banco em memória).
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const db = require('../src/db/database');
require('../src/db/seed').seed(db);
const { createApp } = require('../src/app');
const { workDateOf, addDays } = require('../src/lib/time');
const { buildTimesheet } = require('../src/lib/timesheet');

const EMP = '/api/manager/employees';
const today = workDateOf(new Date());
const from = addDays(today, -15);
let server, base, marina;
async function raw(method, path, token, body) {
  return fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function call(...args) { const res = await raw(...args); return { status: res.status, data: await res.json() }; }
const login = async (email, password = 'senha123') => (await call('POST', '/api/auth/login', null, { email, password })).data;
const idOf = (email) => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;
const sheet = (id, token = marina) => call('GET', `/api/manager/timesheet?user_id=${id}&from=${from}&to=${today}`, token);

test.before(async () => {
  server = createApp().listen(0);
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  marina = (await login('gestor@empresa.test', 'gestor123')).token;
});
test.after(() => server.close());

test('promovido mantém login e histórico, e a sessão antiga cai', async () => {
  const id = idOf('ana@empresa.test');
  const ana = (await login('ana@empresa.test')).token;
  assert.equal((await call('POST', `${EMP}/${id}/promote`, ana)).status, 403);
  const before = (await sheet(id)).data;
  assert.ok(before.days.length > 0);

  assert.equal((await call('POST', `${EMP}/${id}/promote`, marina)).status, 200);
  assert.equal((await call('GET', '/api/auth/me', ana)).status, 401);
  const session = await login('ana@empresa.test');
  assert.equal(session.user.role, 'gestor');
  assert.equal((await call('GET', '/api/punches/today', session.token)).status, 403);

  const after = (await sheet(id, session.token)).data;
  assert.deepEqual(after.days, before.days);
  assert.equal(after.summary.balance_minutes, before.summary.balance_minutes);

  const csv = await (await raw('GET', `/api/manager/timesheet.csv?from=${from}&to=${today}`, marina)).text();
  assert.ok(csv.includes('Ana Souza'));
  assert.equal((await raw('GET', `/api/manager/timesheet.pdf?from=${from}&to=${today}&user_id=${id}`, marina)).status, 200);
});

test('sai do cadastro e da tela Hoje, entra em gestores e em "promoted"', async () => {
  const id = idOf('ana@empresa.test');
  const { employees, promoted } = (await call('GET', EMP, marina)).data;
  assert.ok(!employees.some((e) => e.id === id));
  assert.deepEqual(promoted.map((p) => p.id), [id]); // a gestora que nunca foi funcionária não aparece
  assert.ok((await call('GET', '/api/manager/managers', marina)).data.managers.some((m) => m.id === id));
  assert.ok(!(await call('GET', '/api/manager/today', marina)).data.people.some((p) => p.user_id === id));
  assert.equal((await sheet(idOf('gestor@empresa.test'))).status, 404);
  assert.equal((await call('POST', `${EMP}/${id}/promote`, marina)).status, 404); // já é gestora
});

test('não acumula falta, nem no dia da promoção', () => {
  const id = idOf('ana@empresa.test');
  const last = db.prepare('SELECT * FROM schedules WHERE user_id = ? ORDER BY valid_from DESC LIMIT 1').get(id);
  assert.equal(last.weekdays, '');
  assert.equal(last.valid_from, today);
  assert.ok(!buildTimesheet(db, id, today, addDays(today, 10)).length);
});

test('recusa quem está desativado ou com o dia em aberto', async () => {
  const id = idOf('carla@empresa.test');
  await call('PATCH', `${EMP}/${id}`, marina, { active: false });
  assert.equal((await call('POST', `${EMP}/${id}/promote`, marina)).status, 409);
  await call('PATCH', `${EMP}/${id}`, marina, { active: true });

  const carla = (await login('carla@empresa.test')).token;
  assert.equal((await call('POST', '/api/punches', carla, { type: 'entrada' })).status, 201);
  const open = await call('POST', `${EMP}/${id}/promote`, marina);
  assert.equal(open.status, 409);
  assert.match(open.data.error, /saída de hoje/);

  const { data } = await call('GET', '/api/punches/today', carla);
  const out = data.options.find((o) => o.type === 'saida');
  await call('POST', '/api/punches', carla, { type: 'saida', skip: out.skips });
  assert.equal((await call('POST', `${EMP}/${id}/promote`, marina)).status, 200);
  const last = db.prepare('SELECT * FROM schedules WHERE user_id = ? ORDER BY valid_from DESC LIMIT 1').get(id);
  assert.equal(last.valid_from, addDays(today, 1)); // o dia trabalhado ainda conta
});

test('promovido não decide a própria solicitação', async () => {
  const id = idOf('bruno@empresa.test');
  const adj = db.prepare("SELECT id FROM adjustment_requests WHERE user_id = ? AND status = 'pendente'").get(id);
  assert.equal((await call('POST', `${EMP}/${id}/promote`, marina)).status, 200);
  const bruno = (await login('bruno@empresa.test')).token;
  assert.equal((await call('POST', `/api/adjustments/${adj.id}/approve`, bruno)).status, 403);
  assert.equal((await call('POST', `/api/adjustments/${adj.id}/reject`, bruno, { note: 'teste' })).status, 403);
  assert.equal((await call('POST', `/api/adjustments/${adj.id}/approve`, marina)).status, 200);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'FUNCIONARIO_PROMOVIDO' AND entity_id = ?").get(id));
});

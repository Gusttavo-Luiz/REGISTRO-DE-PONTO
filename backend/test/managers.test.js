// Cadastro de gestores pela tela (banco em memória).
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const db = require('../src/db/database');
require('../src/db/seed').seed(db);
const { createApp } = require('../src/app');

let server, base, marina, rita, ritaId;
async function call(method, path, token, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}
const login = (email, password) => call('POST', '/api/auth/login', null, { email, password });
const idOf = (email) => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;
const MAN = '/api/manager/managers';

test.before(async () => {
  server = createApp().listen(0);
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  marina = (await login('gestor@empresa.test', 'gestor123')).data.token;
});
test.after(() => server.close());

test('funcionário não acessa o cadastro de gestores', async () => {
  const ana = (await login('ana@empresa.test', 'senha123')).data.token;
  assert.equal((await call('GET', MAN, ana)).status, 403);
  assert.equal((await call('POST', MAN, ana, { name: 'Intruso', email: 'x@empresa.test' })).status, 403);
  assert.equal((await call('PATCH', `${MAN}/${idOf('gestor@empresa.test')}`, ana, { active: false })).status, 403);
});

test('novo gestor troca a senha provisória e acessa o painel', async () => {
  assert.equal((await call('POST', MAN, marina, { name: 'Outra', email: 'ANA@empresa.test' })).status, 409);
  const r = await call('POST', MAN, marina, { name: 'Rita Alves', email: 'rita@empresa.test' });
  assert.equal(r.status, 201);
  assert.equal(r.data.manager.password_hash, undefined);
  ritaId = r.data.manager.id;

  const first = (await login('rita@empresa.test', r.data.temporary_password)).data;
  assert.equal(first.user.role, 'gestor');
  assert.equal((await call('GET', MAN, first.token)).status, 403); // bloqueada até trocar
  rita = (await call('POST', '/api/auth/password', first.token, { current_password: r.data.temporary_password, new_password: 'senha-da-rita' })).data.token;
  assert.equal((await call('GET', MAN, rita)).data.managers.length, 2);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM audit_log').all()).includes(r.data.temporary_password));
});

test('ninguém desativa nem redefine a senha do próprio acesso', async () => {
  const self = `${MAN}/${idOf('gestor@empresa.test')}`;
  assert.equal((await call('PATCH', self, marina, { active: false })).status, 409);
  assert.equal((await call('POST', `${self}/reset-password`, marina)).status, 409);
  assert.equal((await call('PATCH', self, marina, { name: 'Marina Lopes' })).data.manager.name, 'Marina Lopes');
});

test('desativar derruba a sessão na hora; reativar devolve o acesso', async () => {
  const url = `${MAN}/${ritaId}`;
  assert.equal((await call('PATCH', url, marina, { active: false })).data.manager.active, false);
  assert.equal((await call('GET', MAN, rita)).status, 401);
  assert.equal((await login('rita@empresa.test', 'senha-da-rita')).status, 401);
  assert.equal((await call('POST', `${url}/reset-password`, marina)).status, 409);
  await call('PATCH', url, marina, { active: true });
  assert.equal((await call('GET', MAN, rita)).status, 401); // a sessão antiga não volta
  assert.equal((await login('rita@empresa.test', 'senha-da-rita')).status, 200);
});

test('nova senha encerra a sessão do outro gestor', async () => {
  const { token } = (await login('rita@empresa.test', 'senha-da-rita')).data;
  const r = await call('POST', `${MAN}/${ritaId}/reset-password`, marina);
  assert.equal((await call('GET', '/api/auth/me', token)).status, 401);
  assert.equal((await login('rita@empresa.test', r.data.temporary_password)).data.user.must_change_password, true);
});

test('os dois cadastros não se misturam', async () => {
  assert.equal((await call('PATCH', `${MAN}/${idOf('ana@empresa.test')}`, marina, { active: false })).status, 404);
  assert.equal((await call('PATCH', `/api/manager/employees/${ritaId}`, marina, { active: false })).status, 404);
});

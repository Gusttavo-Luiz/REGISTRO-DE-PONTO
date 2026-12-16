// Gestor: cadastro de outros gestores. Como no de funcionários, ninguém é apagado, só desativado.
// Ninguém desativa o próprio acesso, então sempre sobra ao menos um gestor ativo.
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../lib/errors');
const { temporaryPassword } = require('../lib/password');
const { readName, readEmail, checkEmailFree } = require('../lib/userFields');
const { unblockUser } = require('../lib/rateLimit');
const { audit } = require('../lib/audit');

const router = express.Router();
router.use(requireAuth, requireRole('gestor'));

const COLUMNS = 'id, name, email, active, must_change_password, created_at';
const format = (m) => ({ ...m, active: Boolean(m.active), must_change_password: Boolean(m.must_change_password) });

function find(id) {
  const m = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ? AND role = 'gestor'`).get(Number(id));
  if (!m) throw new HttpError(404, 'Gestor não encontrado');
  return format(m);
}

router.get('/', (req, res) => {
  res.json({
    managers: db.prepare(`SELECT ${COLUMNS} FROM users WHERE role = 'gestor' ORDER BY active DESC, name COLLATE NOCASE`).all().map(format),
  });
});

// A senha provisória só aparece nesta resposta, como no cadastro de funcionários.
router.post('/', (req, res) => {
  const body = req.body || {};
  const name = readName(body.name);
  const email = readEmail(body.email);
  const password = temporaryPassword();
  const hash = bcrypt.hashSync(password, 10);

  const id = db.transaction(() => {
    checkEmailFree(db, email);
    const at = new Date().toISOString();
    const { lastInsertRowid } = db.prepare(
      "INSERT INTO users (name, email, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, 'gestor', 1, ?)"
    ).run(name, email, hash, at);
    audit(db, { user: req.user, action: 'GESTOR_CRIADO', entity: 'user', entityId: lastInsertRowid, details: { name, email }, ip: req.ip, at });
    return lastInsertRowid;
  })();
  res.status(201).json({ manager: find(id), temporary_password: password });
});

// Altera nome, e-mail e/ou situação. Só muda o que vier no corpo.
router.patch('/:id', (req, res) => {
  const body = req.body || {};
  if (body.active !== undefined && typeof body.active !== 'boolean') throw new HttpError(400, 'Situação inválida');

  const manager = db.transaction(() => {
    const before = find(req.params.id);
    const after = {
      name: body.name === undefined ? before.name : readName(body.name),
      email: body.email === undefined ? before.email : readEmail(body.email),
      active: body.active === undefined ? before.active : body.active,
    };
    if (before.id === req.user.id && !after.active) throw new HttpError(409, 'Você não pode desativar o seu próprio acesso.');
    checkEmailFree(db, after.email, before.id);

    const log = (action, details) => audit(db, { user: req.user, action, entity: 'user', entityId: before.id, details, ip: req.ip });
    if (after.name !== before.name || after.email !== before.email) {
      log('GESTOR_ALTERADO', { manager_id: before.id, before: { name: before.name, email: before.email }, after: { name: after.name, email: after.email } });
    }
    if (after.active !== before.active) {
      log(after.active ? 'GESTOR_REATIVADO' : 'GESTOR_DESATIVADO', { manager_id: before.id, name: after.name });
    }
    // Ao desativar, as sessões abertas deixam de valer mesmo que o acesso seja reativado depois.
    db.prepare('UPDATE users SET name = ?, email = ?, active = ?, session_version = session_version + ? WHERE id = ?')
      .run(after.name, after.email, after.active ? 1 : 0, before.active && !after.active ? 1 : 0, before.id);
    return find(before.id);
  })();
  res.json({ manager });
});

router.post('/:id/reset-password', (req, res) => {
  const manager = find(req.params.id);
  if (manager.id === req.user.id) throw new HttpError(409, 'Para mudar a sua senha, use "Trocar senha".');
  if (!manager.active) throw new HttpError(409, 'Reative o gestor antes de redefinir a senha.');
  const password = temporaryPassword();
  const hash = bcrypt.hashSync(password, 10);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, session_version = session_version + 1 WHERE id = ?')
      .run(hash, manager.id);
    audit(db, { user: req.user, action: 'SENHA_REDEFINIDA', entity: 'user', entityId: manager.id,
                details: { manager_id: manager.id, name: manager.name }, ip: req.ip });
  })();
  unblockUser(manager);
  res.json({ manager: find(manager.id), temporary_password: password });
});

module.exports = router;

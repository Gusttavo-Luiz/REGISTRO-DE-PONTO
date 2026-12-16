// Controle de Ponto: telas do funcionário e do gestor.
import {
  session, config, get, post, patch, put, del, download, setExpiredHandler, syncClock, serverNow,
  clockTime, longDate, dateTime, today, dateBR, weekday, addDays, monthRange, hhmm, signed,
  h, table, logoMark, toast, busy, openDialog,
} from './lib.js';

const app = document.getElementById('app');
const TYPES = [
  ['entrada', 'Entrada'],
  ['saida_intervalo', 'Saída para intervalo'],
  ['volta_intervalo', 'Volta do intervalo'],
  ['saida', 'Saída'],
];
const LABEL = Object.fromEntries(TYPES);
const STATUS = { pendente: 'Pendente', aprovado: 'Aprovado', rejeitado: 'Rejeitado' };

// ---------- Rotas ----------
const ROUTES = {
  funcionario: [['ponto', 'Ponto', punchView], ['espelho', 'Espelho', myTimesheetView], ['ajustes', 'Ajustes', myAdjustmentsView]],
  gestor: [['hoje', 'Hoje', todayView], ['pendencias', 'Solicitações', reviewView], ['espelho', 'Espelho', teamTimesheetView], ['equipe', 'Equipe', employeesView], ['auditoria', 'Auditoria', auditView]],
};

let renderId = 0;
let navigated = false; // a tela mudou por ação do usuário (e não por atualização automática)
async function render() {
  const id = ++renderId;
  if (!session.user) return renderLogin();
  if (session.user.must_change_password) return renderFirstAccess();

  const routes = ROUTES[session.user.role];
  const [name, query] = location.hash.slice(1).split('?');
  const route = routes.find(([key]) => key === name) || routes[0];
  if (!app.querySelector('main')) renderShell(routes);

  for (const a of app.querySelectorAll('nav a')) {
    if (a.hash === `#${route[0]}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${route[1]} · Controle de Ponto`;

  let content;
  try {
    content = await route[2](new URLSearchParams(query));
  } catch (e) {
    content = h('section', { class: 'empty' }, h('p', {}, e.message), h('button', { class: 'btn', onclick: render }, 'Tentar de novo'));
  }
  // Se o usuário já trocou de tela (ou saiu), descarta este resultado.
  if (id !== renderId || !session.user) return;
  const main = app.querySelector('main');
  main.replaceChildren(content);
  // Trocou de aba: começa do topo e leva o foco ao conteúdo, para o leitor de tela anunciar a nova tela.
  if (navigated) { navigated = false; scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

function renderShell(routes) {
  app.replaceChildren(
    h('header', { class: 'top' },
      h('a', {
        href: '#', class: 'skip',
        onclick: (ev) => { ev.preventDefault(); app.querySelector('main').focus(); }, // o "#" da URL é usado pelas rotas
      }, 'Pular para o conteúdo'),
      h('div', { class: 'brand' }, logoMark(), h('div', {}, h('strong', {}, config.company), h('span', {}, 'Controle de Ponto'))),
      h('nav', { 'aria-label': 'Principal' }, routes.map(([key, label]) =>
        h('a', { href: `#${key}` }, label, key === 'pendencias' && h('span', { class: 'badge', id: 'pending', hidden: true })))),
      h('div', { class: 'who' }, h('span', {}, session.user.name),
        h('button', { class: 'link', onclick: changePassword }, 'Trocar senha'), h('button', { class: 'link', onclick: logout }, 'Sair'))),
    h('main', { tabindex: '-1' }, h('p', { class: 'loading', role: 'status' }, 'Carregando…')),
  );
}

function logout() {
  session.clear();
  document.querySelectorAll('dialog').forEach((d) => d.close());
  history.replaceState(null, '', '/');
  render();
}
setExpiredHandler(() => { logout(); toast('Sua sessão expirou. Entre novamente.', true); });

// ---------- Login ----------
// Painel da marca com o relógio da empresa + a área do formulário. Usado no login e no primeiro acesso.
function renderEntry(...content) {
  const now = serverNow();
  app.replaceChildren(h('main', { class: 'login' },
    h('section', { class: 'login-brand', 'aria-label': config.company },
      logoMark('mark-art'),
      h('div', { class: 'brand' }, logoMark(), h('div', {}, h('strong', {}, config.company), h('span', {}, 'Controle de Ponto'))),
      h('div', { class: 'login-clock' },
        h('p', { class: 'date' }, longDate(now)),
        h('time', { class: 'clock', 'data-clock': today() }, clockTime(now)))),
    h('div', { class: 'login-form' }, ...content)));
}

function renderLogin() {
  document.title = 'Entrar · Controle de Ponto';
  const email = h('input', { type: 'email', id: 'email', name: 'email', inputmode: 'email', autocapitalize: 'none', spellcheck: 'false', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', id: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, 'Entrar');
  const reveal = h('button', {
    type: 'button', class: 'link', 'aria-pressed': 'false', 'aria-controls': 'password',
    onclick: () => {
      const show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(show));
      reveal.textContent = show ? 'Ocultar senha' : 'Mostrar senha';
    },
  }, 'Mostrar senha');

  renderEntry(
    h('form', {
      onsubmit: (ev) => {
        ev.preventDefault();
        error.textContent = '';
        busy(submit, async () => {
          const { token, user } = await post('/auth/login', { email: email.value, password: password.value });
          session.set(token, user);
          app.replaceChildren();
          render();
        }, (e) => { error.textContent = e.message; });
      },
    },
      h('h1', {}, 'Acesse sua conta'),
      h('p', { class: 'muted' }, 'Use o e-mail cadastrado pelo gestor.'),
      h('label', { for: 'email' }, 'E-mail'), email,
      h('div', { class: 'label-row' }, h('label', { for: 'password' }, 'Senha'), reveal), password,
      error, submit,
      h('p', { class: 'muted small login-help' }, 'Esqueceu a senha? Peça uma nova ao gestor.')));
  email.focus();
}

// ---------- Troca de senha ----------
function passwordForm(onDone, cancel) {
  const field = (id, label, autocomplete, extra = {}) =>
    [h('label', { for: id }, label), h('input', { type: 'password', id, autocomplete, required: true, ...extra })];
  const current = field('current', session.user.must_change_password ? 'Senha provisória' : 'Senha atual', 'current-password');
  const next = field('next', 'Nova senha', 'new-password', { minlength: 8, 'aria-describedby': 'next-hint' });
  const again = field('again', 'Repita a nova senha', 'new-password');
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn primary' }, 'Salvar nova senha');
  return h('form', {
    onsubmit: (ev) => {
      ev.preventDefault();
      error.textContent = '';
      if (next[1].value !== again[1].value) { error.textContent = 'As duas senhas novas não são iguais.'; return; }
      busy(submit, async () => {
        const { token, user } = await post('/auth/password', { current_password: current[1].value, new_password: next[1].value });
        session.set(token, user);
        onDone();
        toast('Senha alterada.');
      }, (e) => { error.textContent = e.message; });
    },
  },
    current, next, h('p', { class: 'muted small', id: 'next-hint' }, 'Pelo menos 8 caracteres.'), again, error,
    h('div', { class: 'actions' }, cancel, submit));
}

function changePassword() {
  const d = openDialog('confirm', h('h2', {}, 'Trocar senha'),
    passwordForm(() => d.close(), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancelar')));
}

// Entrou com senha provisória: só sai daqui depois de criar a própria.
function renderFirstAccess() {
  document.title = 'Criar senha · Controle de Ponto';
  renderEntry(h('div', {},
    h('h1', {}, 'Crie sua senha'),
    h('p', { class: 'muted' }, `Olá, ${session.user.name}. Troque a senha provisória para começar a usar.`),
    passwordForm(() => { app.replaceChildren(); render(); }, h('button', { type: 'button', class: 'btn', onclick: logout }, 'Sair'))));
  document.getElementById('current').focus();
}

// ---------- Funcionário: marcar ponto ----------
async function punchView() {
  const data = await get('/punches/today');
  syncClock(data.server_time);
  const now = serverNow();

  const action = data.next_type
    ? [
      h('button', { class: 'btn primary punch', onclick: () => confirmPunch(data.options[0]) }, `Registrar ${LABEL[data.next_type].toLowerCase()}`),
      data.options.length > 1 && h('p', {}, h('button', { class: 'link', onclick: () => choosePunch(data.options.slice(1)) }, 'Esqueci uma marcação')),
    ]
    : h('p', { class: 'done' }, 'Jornada de hoje encerrada.');

  return h('div', { class: 'punch-view' },
    h('section', { class: 'now', 'aria-labelledby': 'now-title' },
      h('h1', { class: 'sr', id: 'now-title' }, 'Registrar ponto'),
      h('p', { class: 'date' }, h('time', { datetime: data.work_date }, longDate(now))),
      h('time', { class: 'clock', 'data-clock': data.work_date }, clockTime(now)),
      action,
      h('p', { class: 'muted small' }, 'Vale o horário do servidor, não o do seu aparelho.')),
    h('section', { class: 'card', 'aria-labelledby': 'card-title' },
      h('h2', { id: 'card-title' }, 'Cartão de hoje'),
      data.schedule_note && h('p', { class: 'muted small' }, data.schedule_note),
      missingNotice(data),
      h('ol', {}, TYPES.filter(([type]) => data.types.includes(type)).map(([type, label]) => {
        const r = data.records.find((x) => x.type === type);
        const isNext = type === data.next_type;
        const now = data.effective[type]; // horário que vale: o original ou o do ajuste aprovado
        const isMissing = data.missing.some((m) => m.type === type);
        return h('li', { class: now ? 'stamped' : isNext ? 'next' : null },
          h('span', { class: 'slot' }, label),
          now ? h('time', { class: 'stamp', datetime: now.time }, now.time) : h('span', { class: 'blank' }, isMissing ? 'faltou' : isNext ? 'próxima' : [h('span', { 'aria-hidden': 'true' }, '--:--'), h('span', { class: 'sr' }, 'ainda não registrada')]),
          r && h('button', {
            class: 'link', 'aria-label': `Comprovante: ${label}`,
            onclick: (ev) => busy(ev.currentTarget, async () => showReceipt((await get(`/punches/${r.id}/receipt`)).receipt)),
          }, 'Comprovante'),
          !r && now && h('span', { class: 'note' }, 'por ajuste'));
      })),
      h('p', { class: 'small' }, 'Esqueceu ou errou uma marcação? ', h('a', { href: '#ajustes' }, 'Solicite um ajuste'), '.')));
}

// Aviso do que ficou para trás hoje, com o pedido de ajuste já preenchido.
function missingNotice({ missing, work_date: date }) {
  if (!missing.length) return null;
  const onlyBreak = missing.length === 2 && missing.every((m) => m.type.endsWith('_intervalo'));
  return h('div', { class: 'notice' },
    h('p', {}, h('strong', {}, 'Ficou faltando hoje')),
    h('ul', {}, missing.map((m) => h('li', {}, `${m.label}: `,
      m.requested ? 'ajuste pedido, aguardando o gestor'
        : h('a', { href: `#ajustes?data=${date}&tipo=${m.type}`, 'aria-label': `Pedir ajuste: ${m.label}` }, 'pedir ajuste')))),
    onlyBreak && h('p', { class: 'small' }, 'Se você não fez intervalo, não precisa pedir nada.'));
}

// Esqueceu uma marcação: escolhe a que está fazendo agora.
function choosePunch(options) {
  const d = openDialog('confirm',
    h('h2', {}, 'O que você está registrando agora?'),
    h('p', { class: 'muted' }, 'A marcação esquecida fica em aberto, e você pede o ajuste em seguida.'),
    h('div', { class: 'choices' }, options.map((o) =>
      h('button', { class: 'btn wide', onclick: () => { d.close(); confirmPunch(o); } }, LABEL[o.type]))),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancelar')));
}

// A marcação não pode ser desfeita, por isso pede confirmação.
function confirmPunch({ type, skips }) {
  const ok = h('button', { class: 'btn primary' }, 'Confirmar');
  const d = openDialog('confirm',
    h('h2', {}, `Registrar ${LABEL[type].toLowerCase()}?`),
    h('time', { class: 'clock', 'data-clock': '' }, clockTime(serverNow())),
    skips.length > 0 && h('div', { class: 'notice' }, h('p', {}, 'Vai ficar faltando: ', h('strong', {}, skips.map((t) => LABEL[t].toLowerCase()).join(' e ')), '.')),
    h('p', { class: 'muted' }, 'Depois de registrada, a marcação não pode ser apagada.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancelar'), ok));
  ok.addEventListener('click', () => busy(ok, async () => {
    const { receipt } = await post('/punches', { type, skip: skips });
    d.close();
    showReceipt(receipt);
    render();
  }, (e) => {
    d.close();
    // Sem resposta, não dá para saber se o servidor gravou: recarrega para o cartão mostrar a verdade.
    toast(e.status === 0 ? 'Sem conexão. Confira no cartão se a marcação foi registrada.' : e.message, true);
    render();
  }));
}

function showReceipt(r) {
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  const d = openDialog('receipt',
    h('h2', {}, 'Comprovante de marcação'),
    h('time', { class: 'stamp big', datetime: r.recorded_at_utc }, r.time),
    h('dl', {}, row('Marcação', r.type_label), row('Data', r.date), row('Funcionário', r.employee), row('Empresa', r.company), row('Código', r.code)),
    h('p', { class: 'muted small' }, r.note),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => window.print() }, 'Imprimir'),
      h('button', { class: 'btn primary', onclick: () => d.close() }, 'Fechar')));
}

// ---------- Filtro de período (espelhos e auditoria) ----------
// `fetchContent({from, to})` devolve o elemento a exibir. Só a consulta mais recente aparece,
// então trocar o filtro rápido nunca mostra o resultado de outra pessoa ou período.
function periodFilter(initial, fetchContent, select) {
  const from = h('input', { type: 'date', id: 'from', value: initial.from, required: true });
  const to = h('input', { type: 'date', id: 'to', value: initial.to, required: true });
  const out = h('div', { 'aria-live': 'polite' });
  const values = () => ({ from: from.value, to: to.value });

  let last = 0;
  const load = async () => {
    const id = ++last;
    const content = await fetchContent(values()).catch((e) => h('p', { class: 'form-error', role: 'alert' }, e.message));
    if (id === last) out.replaceChildren(content);
  };
  const preset = (label, offset) => h('button', {
    type: 'button', class: 'link',
    onclick: () => { const r = monthRange(offset); from.value = r.from; to.value = r.to; load(); },
  }, label);

  const form = h('form', { class: 'filter', onsubmit: (ev) => { ev.preventDefault(); load(); } },
    select && h('div', { class: 'field' }, h('label', { for: select.el.id }, select.label), select.el),
    h('div', { class: 'field' }, h('label', { for: 'from' }, 'De'), from),
    h('div', { class: 'field' }, h('label', { for: 'to' }, 'Até'), to),
    h('button', { class: 'btn primary' }, 'Consultar'),
    h('div', { class: 'presets' }, preset('Este mês', 0), preset('Mês passado', -1)));
  if (select) select.el.addEventListener('change', load);
  return { form, out, values, load };
}

// ---------- Espelho (compartilhado) ----------
const balanceClass = (min) => (min > 0 ? 'plus' : min < 0 ? 'minus' : null);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function timesheetSummary(s, to) {
  const item = (label, value, cls) => h('div', {}, h('dt', {}, label), h('dd', { class: cls }, value));
  const until = to < today() ? `até ${dateBR(to)}` : 'até hoje';
  return h('div', {},
    h('dl', { class: 'stats' },
      item('Trabalhadas', hhmm(s.worked_minutes)),
      item('Previstas', hhmm(s.expected_minutes)),
      item('Saldo do período', signed(s.balance_minutes), balanceClass(s.balance_minutes)),
      item(`Banco de horas ${until}`, signed(s.bank_minutes), balanceClass(s.bank_minutes))),
    (s.absences > 0 || s.bank_pending_days > 0) && h('p', { class: 'warn-text' }, [
      s.absences > 0 && `${plural(s.absences, 'falta', 'faltas')} no período`,
      s.bank_pending_days > 0 && `${plural(s.bank_pending_days, 'dia incompleto', 'dias incompletos')} fora do banco de horas até o ajuste`,
    ].filter(Boolean).join(' · ')));
}

function timesheetTable({ days, summary, to }, { canRequest = false } = {}) {
  if (!days.length) return h('div', {}, timesheetSummary(summary, to), h('p', { class: 'empty' }, 'Nenhum dia de trabalho neste período.'));

  const cell = (day, [type, label]) => {
    const adj = day.entries.find((e) => e.type === type && e.source === 'ajuste');
    const original = day.entries.find((e) => e.type === type && e.superseded);
    return h('td', { 'data-label': label },
      h('span', { class: 'cell' },
        h('span', { class: adj ? 'time adjusted' : 'time' }, day.effective[type] || '—'),
        original && h('s', { title: 'Horário original' }, h('span', { class: 'sr' }, 'original: '), original.time.slice(0, 5)),
        adj && h('span', { class: 'note' }, original ? 'corrigido' : 'incluído')));
  };
  const TAG = { completo: 'ok', falta: 'bad', incompleto: 'warn', sem_intervalo: 'warn' };
  const status = (d) => h('span', { class: 'cell' },
    h('span', { class: `tag ${TAG[d.status] || ''}` }, d.status_label),
    d.late_minutes > 0 && h('span', { class: 'tag warn' }, `Atraso ${hhmm(d.late_minutes)}`));

  return h('div', {},
    timesheetSummary(summary, to),
    table('Espelho de ponto do período',
      ['Data', 'Entrada', 'Saída int.', 'Volta int.', 'Saída', 'Total', 'Saldo', 'Situação', ...(canRequest ? [h('span', { class: 'sr' }, 'Ações')] : [])],
      days.map((d) => h('tr', {},
        h('th', { scope: 'row' }, h('time', { datetime: d.work_date }, dateBR(d.work_date)), ' ', h('span', { class: 'muted' }, weekday(d.work_date))),
        TYPES.map((t) => cell(d, t)),
        h('td', { 'data-label': 'Total', class: 'time' }, d.total || '—'),
        h('td', { 'data-label': 'Saldo', class: `time ${balanceClass(d.balance_minutes) || ''}` }, d.balance_minutes === null ? '—' : signed(d.balance_minutes)),
        h('td', { 'data-label': 'Situação' }, status(d)),
        canRequest && h('td', { class: 'row-action' }, h('a', { href: `#ajustes?data=${d.work_date}`, 'aria-label': `Pedir ajuste de ${dateBR(d.work_date)}` }, 'Pedir ajuste'))))));
}

async function myTimesheetView() {
  const filter = periodFilter(monthRange(), async (range) => {
    return timesheetTable(await get(`/punches/timesheet?${new URLSearchParams(range)}`), { canRequest: true });
  });
  await filter.load();
  return h('section', {}, h('h1', {}, 'Meu espelho de ponto'), filter.form, filter.out,
    h('div', { class: 'actions start' }, h('button', {
      class: 'btn',
      onclick: (ev) => busy(ev.currentTarget, () => download(`/punches/timesheet.pdf?${new URLSearchParams(filter.values())}`)),
    }, 'Baixar PDF')));
}

// ---------- Solicitações de ajuste ----------
function adjustmentItem(a, { manager = false, onDecide } = {}) {
  return h('li', { class: 'request' },
    h('div', { class: 'request-head' },
      h('h3', {}, manager ? a.user_name : a.punch_label),
      h('span', { class: `tag ${{ aprovado: 'ok', rejeitado: 'bad', pendente: 'warn' }[a.status]}` }, STATUS[a.status])),
    h('p', {},
      manager && `${a.punch_label} · `, `${dateBR(a.work_date)} · `,
      a.kind === 'correcao' ? [h('s', {}, a.original_time), ' → ', h('b', {}, a.requested_time)] : ['incluir às ', h('b', {}, a.requested_time)]),
    h('p', { class: 'why' }, a.justification),
    h('p', { class: 'muted small' }, `Solicitado em ${dateTime(a.created_at)}`,
      a.reviewed_at && ` · ${a.status} por ${a.reviewed_by_name} em ${dateTime(a.reviewed_at)}`),
    a.review_note && h('p', { class: 'small why' }, `Observação do gestor: ${a.review_note}`),
    manager && a.status === 'pendente' && a.user_id === session.user.id && h('p', { class: 'small' }, 'Esta solicitação é sua: outro gestor precisa decidir.'),
    manager && a.status === 'pendente' && a.user_id !== session.user.id && h('div', { class: 'actions' },
      h('button', { class: 'btn', 'aria-label': `Rejeitar solicitação de ${a.user_name}`, onclick: () => decide(a, 'reject', onDecide) }, 'Rejeitar'),
      h('button', { class: 'btn primary', 'aria-label': `Aprovar solicitação de ${a.user_name}`, onclick: () => decide(a, 'approve', onDecide) }, 'Aprovar')));
}

async function myAdjustmentsView(params) {
  const list = requestList(null, () => 'Você ainda não fez nenhuma solicitação.');
  const stale = h('p', { class: 'form-error collapse', role: 'alert' });
  const load = async () => {
    list.show((await get('/adjustments')).adjustments);
    stale.textContent = '';
  };

  const date = h('input', { type: 'date', id: 'adj-date', max: today(), value: params.get('data') || today(), required: true });
  const type = h('select', { id: 'adj-type', required: true }, h('option', { value: '' }, 'Selecione'), TYPES.map(([v, l]) => h('option', { value: v }, l)));
  if (LABEL[params.get('tipo')]) type.value = params.get('tipo');
  const time = h('input', { type: 'time', id: 'adj-time', required: true });
  const why = h('textarea', { id: 'adj-why', rows: 3, minlength: 10, maxlength: 500, required: true, 'aria-describedby': 'adj-hint' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, 'Enviar solicitação');

  const form = h('form', {
    class: 'panel',
    onsubmit: (ev) => {
      ev.preventDefault();
      error.textContent = '';
      busy(submit, async () => {
        await post('/adjustments', { work_date: date.value, punch_type: type.value, new_time: time.value, justification: why.value });
        type.value = ''; time.value = ''; why.value = '';
        toast('Solicitação enviada ao gestor.');
        await load();
      }, (e) => { error.textContent = e.message; });
    },
  },
    h('h2', {}, 'Nova solicitação'),
    h('label', { for: 'adj-date' }, 'Data'), date,
    h('label', { for: 'adj-type' }, 'Marcação'), type,
    h('label', { for: 'adj-time' }, 'Horário correto'), time,
    h('label', { for: 'adj-why' }, 'Justificativa'), why,
    h('p', { class: 'muted small', id: 'adj-hint' }, 'De 10 a 500 caracteres. A marcação original continua guardada.'),
    error, submit);

  await load();
  // A decisão do gestor aparece sozinha; o formulário não é tocado.
  autoRefresh(list.box, load, (e) => { stale.textContent = `${e.message} A lista abaixo pode estar desatualizada.`; });
  return h('section', {}, h('h1', {}, 'Ajustes'),
    h('div', { class: 'split' }, form, h('div', {}, h('h2', {}, 'Minhas solicitações'), stale, list.box)));
}

// ---------- Atualização automática ----------
const REFRESH_MS = 15_000;

// Recarrega sozinha enquanto a tela estiver aberta e visível; para quando ela sai da página.
function autoRefresh(el, load, failed) {
  const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  const tick = () => {
    if (!el.isConnected) stop();
    else if (!document.hidden) load().catch(failed);
  };
  const timer = setInterval(tick, REFRESH_MS);
  document.addEventListener('visibilitychange', tick);
}

// Lista de solicitações; com `onDecide`, mostra os botões do gestor. Só é refeita quando muda, para não tirar o foco nem repetir no leitor de tela.
function requestList(onDecide, emptyText) {
  const box = h('div', { 'aria-live': 'polite' });
  let shown;
  const show = (adjustments) => {
    const key = JSON.stringify([adjustments, emptyText()]);
    if (key === shown) return;
    shown = key;
    box.replaceChildren(adjustments.length
      ? h('ul', { class: 'requests' }, adjustments.map((a) => adjustmentItem(a, { manager: Boolean(onDecide), onDecide })))
      : h('p', { class: 'empty' }, emptyText()));
  };
  return { box, show };
}

// ---------- Gestor: hoje ----------
const SITUATION_TAG = { atrasado: 'bad', sem_marcacao: 'bad', trabalhando: 'ok', intervalo: 'warn' };

function todayBoard({ date, time, counts, people }) {
  if (!people.length) return h('p', { class: 'empty' }, 'Nenhum funcionário ativo. Cadastre em Equipe.');
  const stat = (label, n, cls) => h('div', {}, h('dt', {}, label), h('dd', { class: n > 0 && cls }, n));
  const tags = (p) => h('span', { class: 'cell' },
    h('span', { class: `tag ${SITUATION_TAG[p.situation] || ''}` }, p.situation_label),
    p.late_minutes > 0 && h('span', { class: 'tag warn' }, p.situation === 'atrasado' ? `há ${hhmm(p.late_minutes)}` : `Entrou ${hhmm(p.late_minutes)} depois`),
    p.past_end && h('span', { class: 'tag warn' }, 'Passou do horário'),
    p.day_off && p.situation !== 'ausente' && h('span', { class: 'tag' }, p.day_off),
    p.missing.length > 0 && h('span', { class: 'tag warn' }, `Sem registrar: ${p.missing.map((t) => LABEL[t].toLowerCase()).join(', ')}`));
  return h('div', {},
    h('p', { class: 'muted' }, `${longDate(new Date(`${date}T12:00:00Z`))} · atualizado às ${time}`),
    h('dl', { class: 'stats today' },
      stat('Trabalhando', counts.trabalhando),
      stat('Em intervalo', counts.intervalo),
      stat('Sem entrada', counts.atrasado + counts.sem_marcacao, 'minus'),
      stat('Ainda não começaram', counts.aguardando),
      stat('Encerraram', counts.encerrado),
      stat('Folga ou ausência', counts.folga + counts.ausente)),
    table('Situação dos funcionários hoje',
      ['Funcionário', 'Situação', 'Jornada', 'Entrada', 'Saída int.', 'Volta int.', 'Saída'],
      people.map((p) => h('tr', {},
        h('th', { scope: 'row' }, h('a', { href: `#espelho?funcionario=${p.user_id}`, 'aria-label': `${p.name}, ver espelho` }, p.name)),
        h('td', { 'data-label': 'Situação' }, tags(p)),
        h('td', { 'data-label': 'Jornada', class: p.expected ? null : 'blank' }, p.expected ? `${p.expected.start} às ${p.expected.end}` : '—'),
        TYPES.map(([type, label]) => h('td', { 'data-label': label, class: p.times[type] ? 'time' : 'time blank' }, p.times[type] || '—'))))));
}

// Alerta de falha no backup. Só é refeito quando muda, para o leitor de tela não repetir a cada minuto.
function backupAlert() {
  const box = h('div', { role: 'alert' });
  let shown = 'null';
  const show = (b) => {
    if (JSON.stringify(b) === shown) return;
    shown = JSON.stringify(b);
    box.replaceChildren(...(b ? [h('div', { class: 'notice bad' },
      h('div', {},
        h('p', {}, h('strong', {}, 'O backup automático falhou')),
        h('p', {}, b.message),
        h('p', { class: 'small' }, b.last_at ? `Última cópia: ${dateTime(b.last_at)}.` : 'Ainda não existe nenhuma cópia.', ' O sistema tenta de novo a cada hora.')),
      h('button', { class: 'btn', onclick: (ev) => busy(ev.currentTarget, retry) }, 'Tentar agora'))] : []));
  };
  const retry = async () => {
    const { backup } = await post('/manager/backup');
    show(backup);
    toast(backup ? 'O backup falhou de novo.' : 'Backup feito.', Boolean(backup));
  };
  return { box, show };
}

async function todayView() {
  const out = h('div');
  const backup = backupAlert();
  const stale = h('p', { class: 'form-error collapse', role: 'alert' });
  const requests = requestList(() => load(), () => 'Nenhuma solicitação pendente.');
  const load = async () => {
    const [data, pending] = await Promise.all([get('/manager/today'), refreshBadge()]);
    // A lista é refeita: devolve o foco de quem navega pelo teclado.
    const href = out.contains(document.activeElement) && document.activeElement.getAttribute('href');
    backup.show(data.backup);
    requests.show(pending);
    out.replaceChildren(todayBoard(data));
    if (href) out.querySelector(`a[href="${href}"]`)?.focus({ preventScroll: true });
    stale.textContent = '';
  };
  const failed = (e) => { stale.textContent = `${e.message} As informações abaixo podem estar desatualizadas.`; };
  await load();

  autoRefresh(out, load, failed);

  return h('section', {},
    h('div', { class: 'title-row' }, h('h1', {}, 'Hoje'),
      h('button', { class: 'btn', onclick: (ev) => busy(ev.currentTarget, load, failed) }, 'Atualizar')),
    backup.box, stale,
    h('h2', {}, 'Solicitações pendentes'), requests.box,
    h('h2', { class: 'section-gap' }, 'Equipe agora'), out);
}

// ---------- Gestor: solicitações ----------
// Atualiza o número no menu e devolve as solicitações pendentes.
async function refreshBadge() {
  if (session.user?.role !== 'gestor') return [];
  const { adjustments } = await get('/adjustments?status=pendente');
  const badge = document.getElementById('pending');
  if (!badge) return adjustments;
  badge.replaceChildren(String(adjustments.length), h('span', { class: 'sr' }, adjustments.length === 1 ? ' pendente' : ' pendentes'));
  badge.hidden = adjustments.length === 0;
  return adjustments;
}

async function reviewView() {
  const list = requestList(() => load(), () => (status.value === 'pendente' ? 'Nenhuma solicitação pendente.' : 'Nenhuma solicitação encontrada.'));
  const stale = h('p', { class: 'form-error collapse', role: 'alert' });
  const status = h('select', { id: 'status', onchange: () => load().catch((e) => toast(e.message, true)) },
    h('option', { value: 'pendente' }, 'Pendentes'), h('option', { value: 'aprovado' }, 'Aprovadas'),
    h('option', { value: 'rejeitado' }, 'Rejeitadas'), h('option', { value: '' }, 'Todas'));
  const load = async () => {
    const wanted = status.value;
    const [{ adjustments }] = await Promise.all([get(`/adjustments${wanted ? `?status=${wanted}` : ''}`), refreshBadge()]);
    if (wanted !== status.value) return; // o filtro mudou enquanto carregava
    list.show(adjustments);
    stale.textContent = '';
  };
  await load();
  autoRefresh(list.box, load, (e) => { stale.textContent = `${e.message} A lista abaixo pode estar desatualizada.`; });
  return h('section', {}, h('h1', {}, 'Solicitações de ajuste'),
    h('h2', { class: 'sr' }, 'Lista de solicitações'),
    h('div', { class: 'filter' }, h('div', { class: 'field' }, h('label', { for: 'status' }, 'Mostrar'), status)), stale, list.box);
}

function decide(a, action, onDone) {
  const reject = action === 'reject';
  const note = h('textarea', { id: 'note', rows: 3, minlength: reject ? 3 : null, maxlength: 500, required: reject });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const ok = h('button', { class: reject ? 'btn danger' : 'btn primary' }, reject ? 'Rejeitar' : 'Aprovar');
  const d = openDialog('confirm', h('form', {
    onsubmit: (ev) => {
      ev.preventDefault();
      error.textContent = '';
      busy(ok, async () => {
        await post(`/adjustments/${a.id}/${action}`, { note: note.value });
        d.close();
        toast(reject ? 'Solicitação rejeitada.' : 'Solicitação aprovada.');
        await onDone();
      }, (e) => { if (d.open) error.textContent = e.message; else toast(e.message, true); });
    },
  },
    h('h2', {}, reject ? 'Rejeitar solicitação' : 'Aprovar solicitação'),
    h('p', {}, `${a.user_name} · ${a.punch_label} · ${dateBR(a.work_date)} às ${a.requested_time}`),
    h('label', { for: 'note' }, reject ? 'Motivo da rejeição' : 'Observação (opcional)'), note, error,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancelar'), ok)));
}

// ---------- Gestor: cadastro de funcionários e gestores ----------
const EMPLOYEE = { path: '/manager/employees', key: 'employee', noun: 'funcionário', Noun: 'Funcionário' };
const MANAGER = { path: '/manager/managers', key: 'manager', noun: 'gestor', Noun: 'Gestor' };
const optionName = (e) => (e.active ? e.name : `${e.name} (desativado)`);

// Um cartão do cadastro. O próprio gestor não se desativa, e troca a senha em "Trocar senha".
function personItem(kind, p, load, onPromoted) {
  const self = p.id === session.user.id;
  return h('li', { class: 'request person' },
    h('div', {},
      h('strong', {}, p.name), ' ',
      self && h('span', { class: 'tag' }, 'Você'),
      !p.active ? h('span', { class: 'tag bad' }, 'Desativado') : p.must_change_password && h('span', { class: 'tag warn' }, 'Senha provisória'),
      h('p', { class: 'muted small why' }, p.email),
      kind === EMPLOYEE && h('p', { class: 'small' }, p.schedule ? p.schedule.text : 'Sem jornada')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', 'aria-label': `Editar ${p.name}`, onclick: () => editPerson(kind, p, load) }, 'Editar'),
      kind === EMPLOYEE && p.active && h('button', { class: 'btn', 'aria-label': `Jornada de ${p.name}`, onclick: () => editSchedule(p, load) }, 'Jornada'),
      onPromoted && p.active && h('button', { class: 'btn', 'aria-label': `Promover ${p.name} a gestor`, onclick: () => promotePerson(p, onPromoted) }, 'Promover'),
      !self && p.active && h('button', { class: 'btn', 'aria-label': `Nova senha para ${p.name}`, onclick: () => resetPassword(kind, p, load) }, 'Nova senha'),
      !self && h('button', { class: 'btn', 'aria-label': `${p.active ? 'Desativar' : 'Reativar'} ${p.name}`, onclick: () => togglePerson(kind, p, load) }, p.active ? 'Desativar' : 'Reativar')));
}

async function employeesView() {
  const list = h('div', { 'aria-live': 'polite' });
  const load = async () => {
    const { employees } = await get('/manager/employees');
    list.replaceChildren(employees.length ? h('ul', { class: 'requests' }, employees.map((e) => personItem(EMPLOYEE, e, load, () => Promise.all([load(), loadManagers()]))))
      : h('p', { class: 'empty' }, 'Nenhum funcionário cadastrado.'));
  };
  const managers = h('div', { 'aria-live': 'polite' });
  const loadManagers = async () => {
    const { managers: all } = await get('/manager/managers');
    managers.replaceChildren(h('ul', { class: 'requests' }, all.map((m) => personItem(MANAGER, m, loadManagers))));
  };
  const off = h('div', { 'aria-live': 'polite' });
  await Promise.all([load(), loadManagers(), loadDaysOff(off), refreshBadge()]);
  return h('section', {},
    h('div', { class: 'title-row' }, h('h1', {}, 'Equipe'),
      h('button', { class: 'btn primary', onclick: () => createPerson((kind) => (kind === MANAGER ? loadManagers() : load())) }, 'Cadastrar pessoa')),
    h('h2', {}, 'Funcionários'),
    list,
    h('h2', { class: 'section-gap' }, 'Gestores'),
    h('p', { class: 'muted small' }, 'Gestores têm acesso a todo o painel, inclusive a este cadastro. Eles não marcam ponto.'),
    managers,
    h('div', { class: 'title-row section-gap' }, h('h2', {}, 'Feriados e ausências'),
      h('button', { class: 'btn', onclick: () => addDayOff(off) }, 'Adicionar')),
    h('p', { class: 'muted small' }, 'Os feriados nacionais já são automáticos. Lance aqui os estaduais, os municipais, o Carnaval e as ausências. Esses dias não contam como falta. Só a "Folga do banco de horas" desconta do saldo.'),
    off);
}

// ---------- Gestor: jornada ----------
const WEEKDAYS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];
const STANDARD = { start: '08:00', break_start: '12:00', break_end: '13:00', end: '17:00', weekdays: [1, 2, 3, 4, 5] };

function scheduleFields(initial, dateLabel) {
  const s = initial && initial.weekdays.length ? initial : STANDARD;
  const time = (id, value) => h('input', { type: 'time', id, value, required: true });
  const start = time('sch-start', s.start);
  const breakStart = time('sch-break-start', s.break_start || STANDARD.break_start);
  const breakEnd = time('sch-break-end', s.break_end || STANDARD.break_end);
  const end = time('sch-end', s.end);
  const from = h('input', { type: 'date', id: 'sch-from', value: today(), required: true });
  const field = (label, el) => h('div', {}, h('label', { for: el.id }, label), el);
  const breakRow = h('div', { class: 'pair' }, field('Saída para intervalo', breakStart), field('Volta', breakEnd));
  const hasBreak = h('input', { type: 'checkbox', id: 'sch-break', checked: Boolean(s.break_start), onchange: () => toggle() });
  const toggle = () => {
    breakRow.hidden = !hasBreak.checked;
    for (const el of [breakStart, breakEnd]) el.disabled = !hasBreak.checked; // desabilitado não bloqueia o envio
  };
  toggle();
  const days = WEEKDAYS.map(([n, label]) => [n, h('input', { type: 'checkbox', id: `sch-day-${n}`, checked: s.weekdays.includes(n) }), label]);
  return {
    el: h('fieldset', {},
      h('legend', {}, 'Jornada'),
      h('div', { class: 'checks', role: 'group', 'aria-label': 'Dias de trabalho' }, days.map(([, el, label]) => h('label', { class: 'check' }, el, label))),
      h('div', { class: 'pair' }, field('Entrada', start), field('Saída', end)),
      h('label', { class: 'check' }, hasBreak, 'Faz intervalo'),
      breakRow,
      field(dateLabel, from)),
    value: () => ({
      start: start.value, end: end.value,
      ...(hasBreak.checked ? { break_start: breakStart.value, break_end: breakEnd.value } : {}),
      weekdays: days.filter(([, el]) => el.checked).map(([n]) => n),
    }),
    from: () => from.value,
  };
}

function editSchedule(e, onDone) {
  const fields = scheduleFields(e.schedule, 'Vale a partir de');
  formDialog({
    title: `Jornada de ${e.name}`, button: 'Salvar jornada',
    body: [fields.el,
      h('p', { class: 'muted small' }, 'Vale dessa data em diante e substitui jornadas que começariam depois. Os dias anteriores não mudam; uma data no passado recalcula o saldo desde ela.'),
      h('details', {}, h('summary', {}, 'Histórico de jornadas'),
        h('ul', { class: 'small' }, e.schedules.map((s) => h('li', {}, `Desde ${dateBR(s.valid_from)}: ${s.text}`))))],
    action: async (close) => {
      await put(`/manager/employees/${e.id}/schedule`, { ...fields.value(), valid_from: fields.from() });
      close();
      toast('Jornada salva.');
      await onDone();
    },
  });
}

// ---------- Gestor: feriados e ausências ----------
const REASONS = [['feriado', 'Feriado'], ['ferias', 'Férias'], ['atestado', 'Atestado'], ['abono', 'Folga abonada'], ['compensacao', 'Folga do banco de horas']];
const period = (d) => (d.from === d.to ? dateBR(d.from) : `${dateBR(d.from)} a ${dateBR(d.to)}`);

function holidayList(holidays) {
  const item = (f) => h('li', {}, h('time', { datetime: f.date }, dateBR(f.date)), ' ', h('span', { class: 'muted' }, weekday(f.date)), ` · ${f.name}`);
  const [next, ...rest] = holidays;
  return h('div', { class: 'panel holidays' },
    h('h3', {}, 'Próximo feriado nacional'),
    h('p', {}, h('strong', {}, next.name), ` · ${longDate(new Date(`${next.date}T12:00:00Z`))}`),
    h('details', {}, h('summary', {}, 'Ver os próximos 12 meses'), h('ul', {}, [next, ...rest].map(item))));
}

async function loadDaysOff(target) {
  const { days_off: list, holidays } = await get('/manager/days-off');
  target.replaceChildren(holidayList(holidays), list.length
    ? h('ul', { class: 'requests' }, list.map((d) => h('li', { class: 'request person' },
      h('div', {}, h('strong', {}, `${d.reason_label} · ${period(d)}`),
        h('p', { class: 'muted small why' }, [d.user_name || 'Todos os funcionários', d.note].filter(Boolean).join(' · '))),
      h('button', { class: 'btn', 'aria-label': `Remover ${d.reason_label}, ${period(d)}`, onclick: () => removeDayOff(d, target) }, 'Remover'))))
    : h('p', { class: 'empty' }, 'Nenhum feriado ou ausência lançado.'));
}

async function addDayOff(target) {
  const { employees } = await get('/manager/employees');
  const who = h('select', { id: 'off-who' }, h('option', { value: '' }, 'Todos os funcionários'), employees.filter((e) => e.active).map((e) => h('option', { value: e.id }, e.name)));
  const reason = h('select', { id: 'off-reason' }, REASONS.map(([v, l]) => h('option', { value: v }, l)));
  const to = h('input', { type: 'date', id: 'off-to', value: today(), required: true });
  const from = h('input', { type: 'date', id: 'off-from', value: today(), required: true, onchange: () => { if (to.value < from.value) to.value = from.value; } });
  const note = h('input', { id: 'off-note', maxlength: 200, autocomplete: 'off' });
  const field = (label, el) => h('div', {}, h('label', { for: el.id }, label), el);
  formDialog({
    title: 'Adicionar feriado ou ausência', button: 'Adicionar',
    body: [field('Quem', who), field('Motivo', reason), h('div', { class: 'pair dates' }, field('De', from), field('Até', to)), field('Observação (opcional)', note)],
    action: async (close) => {
      await post('/manager/days-off', { user_id: who.value ? Number(who.value) : null, reason: reason.value, from: from.value, to: to.value, note: note.value });
      close();
      toast('Lançamento adicionado.');
      await loadDaysOff(target);
    },
  });
}

function removeDayOff(d, target) {
  formDialog({
    title: 'Remover lançamento?', button: 'Remover', danger: true,
    body: h('p', {}, `${d.reason_label} · ${period(d)} · ${d.user_name || 'todos os funcionários'}. Os dias sem marcação voltam a contar como falta, a menos que sejam feriado nacional.`),
    action: async (close) => {
      await del(`/manager/days-off/${d.id}`);
      close();
      toast('Lançamento removido.');
      await loadDaysOff(target);
    },
  });
}

// Janela com formulário: `action` faz a chamada; em caso de erro a janela continua aberta com a mensagem.
function formDialog({ title, body, button, danger = false, action }) {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const ok = h('button', { class: danger ? 'btn danger' : 'btn primary' }, button);
  const d = openDialog('confirm', h('form', {
    onsubmit: (ev) => {
      ev.preventDefault();
      error.textContent = '';
      busy(ok, () => action(() => d.close()), (e) => { if (d.open) error.textContent = e.message; else toast(e.message, true); });
    },
  },
    h('h2', {}, title), body, error,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancelar'), ok)));
}

function personFields(person) {
  const name = h('input', { id: 'emp-name', required: true, minlength: 2, maxlength: 100, autocomplete: 'off', value: person?.name });
  const email = h('input', { type: 'email', id: 'emp-email', required: true, maxlength: 254, autocomplete: 'off', value: person?.email });
  return {
    els: [h('label', { for: 'emp-name' }, 'Nome completo'), name, h('label', { for: 'emp-email' }, 'E-mail (usado para entrar)'), email],
    value: () => ({ name: name.value, email: email.value }),
  };
}

// Cadastro único: o perfil define o acesso, e só funcionário tem jornada.
function createPerson(onDone) {
  const fields = personFields();
  const schedule = scheduleFields(null, 'Começa em');
  const hint = h('p', { class: 'muted small', id: 'emp-role-hint', 'aria-live': 'polite' });
  const role = h('select', { id: 'emp-role', 'aria-describedby': 'emp-role-hint', onchange: () => toggle() },
    h('option', { value: 'funcionario' }, 'Funcionário'), h('option', { value: 'gestor' }, 'Gestor'));
  const kind = () => (role.value === 'gestor' ? MANAGER : EMPLOYEE);
  const toggle = () => {
    const manager = kind() === MANAGER;
    hint.textContent = manager
      ? 'Acesso a todo o painel: aprova solicitações, vê o ponto de todos e cadastra pessoas. Não marca ponto.'
      : 'Acesso simples: marca o próprio ponto, vê o próprio espelho e pede ajustes.';
    schedule.el.hidden = manager;
    schedule.el.disabled = manager; // desabilitado não bloqueia o envio
  };
  toggle();
  formDialog({
    title: 'Cadastrar pessoa', button: 'Cadastrar',
    body: [...fields.els, h('label', { for: 'emp-role' }, 'Perfil de acesso'), role, hint, schedule.el],
    action: async (close) => {
      const k = kind();
      const result = await post(k.path, { ...fields.value(), ...(k === EMPLOYEE ? { schedule: schedule.value(), valid_from: schedule.from() } : {}) });
      close();
      showTemporaryPassword(result[k.key], result.temporary_password);
      await onDone(k);
    },
  });
}

function editPerson(kind, person, onDone) {
  const fields = personFields(person);
  formDialog({
    title: `Editar ${kind.noun}`, button: 'Salvar', body: fields.els,
    action: async (close) => {
      const saved = (await patch(`${kind.path}/${person.id}`, fields.value()))[kind.key];
      close();
      if (saved.id === session.user.id) { // mudou o próprio cadastro: acerta o topo da tela
        Object.assign(session.user, { name: saved.name, email: saved.email });
        app.querySelector('.who span').textContent = saved.name;
      }
      toast('Cadastro atualizado.');
      await onDone();
    },
  });
}

function resetPassword(kind, e, onDone) {
  formDialog({
    title: 'Gerar nova senha?', button: 'Gerar senha',
    body: h('p', {}, `A senha atual de ${e.name} deixa de valer e os acessos abertos são encerrados.`),
    action: async (close) => {
      const result = await post(`${kind.path}/${e.id}/reset-password`);
      close();
      showTemporaryPassword(result[kind.key], result.temporary_password);
      await onDone();
    },
  });
}

function togglePerson(kind, e, onDone) {
  formDialog({
    title: `${e.active ? 'Desativar' : 'Reativar'} ${kind.noun}?`, button: e.active ? 'Desativar' : 'Reativar', danger: e.active,
    body: h('p', {}, e.active
      ? `${e.name} perde o acesso na hora. ${kind === EMPLOYEE ? 'As marcações continuam no espelho e na auditoria.' : 'O que já fez continua na auditoria.'}`
      : `${e.name} volta a entrar com a senha que já tinha.`),
    action: async (close) => {
      await patch(`${kind.path}/${e.id}`, { active: !e.active });
      close();
      toast(`${kind.Noun} ${e.active ? 'desativado' : 'reativado'}.`);
      await onDone();
    },
  });
}

function promotePerson(e, onDone) {
  formDialog({
    title: 'Promover a gestor?', button: 'Promover',
    body: [
      h('p', {}, `${e.name} passa a ter acesso a todo o painel e deixa de marcar ponto. O histórico continua no Espelho, e o e-mail e a senha não mudam.`),
      h('p', {}, 'Se faltar algum ajuste em dias anteriores, a pessoa deve pedir antes da promoção. Não há como voltar a funcionário.'),
    ],
    action: async (close) => {
      await post(`/manager/employees/${e.id}/promote`);
      close();
      toast(`${e.name} agora é gestor(a).`);
      await onDone();
    },
  });
}

function showTemporaryPassword(person, password) {
  const d = openDialog('confirm',
    h('h2', {}, 'Senha provisória'),
    h('p', {}, `Entregue a ${person.name}. Ela só aparece agora e será trocada no primeiro acesso.`),
    h('dl', {}, h('dt', {}, 'E-mail'), h('dd', {}, person.email), h('dt', {}, 'Senha'), h('dd', { class: 'secret' }, password)),
    h('div', { class: 'actions' },
      // A área de transferência só existe em https ou localhost.
      navigator.clipboard && h('button', {
        class: 'btn',
        onclick: (ev) => { const b = ev.currentTarget; navigator.clipboard.writeText(password).then(() => { b.textContent = 'Copiada'; }, () => { b.textContent = 'Copie manualmente'; }); },
      }, 'Copiar senha'),
      h('button', { class: 'btn primary', onclick: () => d.close() }, 'Já anotei')));
}

// ---------- Gestor: espelho e exportação ----------
async function teamTimesheetView(params) {
  const { employees, promoted } = await get('/manager/employees');
  const people = [...employees, ...promoted];
  if (!people.length) return h('p', { class: 'empty' }, 'Nenhum funcionário cadastrado.');
  const who = h('select', { id: 'employee' }, employees.map((e) => h('option', { value: e.id }, optionName(e))),
    promoted.length > 0 && h('optgroup', { label: 'Promovidos a gestor' }, promoted.map((p) => h('option', { value: p.id }, optionName(p)))));
  if (people.some((e) => String(e.id) === params.get('funcionario'))) who.value = params.get('funcionario');
  const filter = periodFilter(monthRange(), async (range) => {
    return timesheetTable(await get(`/manager/timesheet?${new URLSearchParams({ user_id: who.value, ...range })}`));
  }, { label: 'Funcionário', el: who });

  const file = (type, label, all) => h('button', {
    class: 'btn',
    onclick: (ev) => busy(ev.currentTarget, async () => {
      const q = new URLSearchParams({ ...filter.values(), ...(all ? {} : { user_id: who.value }) });
      await download(`/manager/timesheet.${type}?${q}`);
    }),
  }, label);

  await Promise.all([filter.load(), refreshBadge()]);
  return h('section', {}, h('h1', {}, 'Espelho de ponto'), filter.form, filter.out,
    h('div', { class: 'actions start' }, 
      file('pdf', 'Baixar PDF deste funcionário', false), file('pdf', 'Baixar PDF de todos', true),
      file('csv', 'Baixar CSV deste funcionário', false), file('csv', 'Baixar CSV de todos', true)));
}

// ---------- Gestor: auditoria ----------
const ACTIONS = {
  LOGIN: 'Entrou no sistema', LOGIN_FALHA: 'Falha de login', LOGIN_BLOQUEADO: 'Login bloqueado', PONTO_REGISTRADO: 'Registrou ponto',
  AJUSTE_SOLICITADO: 'Solicitou ajuste', AJUSTE_APROVADO: 'Aprovou ajuste', AJUSTE_REJEITADO: 'Rejeitou ajuste',
  CSV_EXPORTADO: 'Exportou CSV', PDF_EXPORTADO: 'Exportou PDF', FUNCIONARIO_CRIADO: 'Cadastrou funcionário', FUNCIONARIO_ALTERADO: 'Editou funcionário',
  FUNCIONARIO_DESATIVADO: 'Desativou funcionário', FUNCIONARIO_REATIVADO: 'Reativou funcionário', FUNCIONARIO_PROMOVIDO: 'Promoveu a gestor',
  JORNADA_DEFINIDA: 'Definiu jornada', AUSENCIA_CRIADA: 'Lançou ausência', AUSENCIA_REMOVIDA: 'Removeu ausência',
  BACKUP_CRIADO: 'Backup criado', BACKUP_FALHOU: 'Falha no backup',
  GESTOR_CRIADO: 'Cadastrou gestor', GESTOR_ALTERADO: 'Editou gestor', GESTOR_DESATIVADO: 'Desativou gestor', GESTOR_REATIVADO: 'Reativou gestor', SENHA_REDEFINIDA: 'Gerou nova senha', SENHA_ALTERADA: 'Trocou a própria senha',
  TROCA_SENHA_BLOQUEADA: 'Troca de senha bloqueada',
};
const AUDIT_LIMIT = 500;

async function auditView() {
  const [{ employees }, { managers }] = await Promise.all([get('/manager/employees'), get('/manager/managers')]);
  const names = new Map([...employees, ...managers].map((e) => [String(e.id), e.name]));
  const describe = ({ action, details: d }) => {
    if (!d) return '';
    if (d.text) return d.text;
    if (action === 'LOGIN_FALHA') return d.email;
    if (action === 'BACKUP_CRIADO') return d.file;
    if (action === 'BACKUP_FALHOU') return d.error;
    if (action === 'LOGIN_BLOQUEADO') return `${d.email} · ${d.scope === 'ip' ? 'muitas falhas neste IP' : 'muitas falhas neste e-mail'}`;
    if (action === 'CSV_EXPORTADO' || action === 'PDF_EXPORTADO') return `${names.get(String(d.user_id)) || 'Todos'} · ${dateBR(d.from)} a ${dateBR(d.to)}`;
    if (action === 'PONTO_REGISTRADO') return `${LABEL[d.type]} · ${d.receipt_code}${d.skipped ? ` · sem registrar: ${d.skipped.map((t) => LABEL[t].toLowerCase()).join(', ')}` : ''}`;
    if (action === 'FUNCIONARIO_ALTERADO' || action === 'GESTOR_ALTERADO') return `${d.before.name} (${d.before.email}) → ${d.after.name} (${d.after.email})`;
    if (action === 'FUNCIONARIO_CRIADO' || action === 'GESTOR_CRIADO') return `${d.name} · ${d.email}`;
    if (d.name) return d.name;
    return [names.get(String(d.employee_id)), LABEL[d.punch_type], d.new_recorded_at && dateTime(d.new_recorded_at), d.note || d.justification]
      .filter(Boolean).join(' · ');
  };

  const who = h('select', { id: 'employee' }, h('option', { value: '' }, 'Todos'),
    h('optgroup', { label: 'Gestores' }, managers.map((m) => h('option', { value: m.id }, optionName(m)))),
    h('optgroup', { label: 'Funcionários' }, employees.map((e) => h('option', { value: e.id }, optionName(e)))));
  const filter = periodFilter({ from: addDays(today(), -7), to: today() }, async (range) => {
    const q = new URLSearchParams({ ...range, limit: AUDIT_LIMIT, ...(who.value ? { user_id: who.value } : {}) });
    const { entries } = await get(`/manager/audit?${q}`);
    if (!entries.length) return h('p', { class: 'empty' }, 'Nenhum evento neste período.');
    return h('div', {},
      entries.length === AUDIT_LIMIT && h('p', { class: 'small' }, `Mostrando os ${AUDIT_LIMIT} eventos mais recentes. Reduza o período para ver os demais.`),
      table('Trilha de auditoria do período', ['Data e hora', 'Usuário', 'Ação', 'Detalhes', 'IP'],
        entries.map((e) => h('tr', {},
          h('th', { scope: 'row' }, h('time', { datetime: e.at }, e.at_local)),
          h('td', { 'data-label': 'Usuário' }, e.user_name || 'Desconhecido'),
          h('td', { 'data-label': 'Ação' }, ACTIONS[e.action] || e.action),
          h('td', { 'data-label': 'Detalhes', class: 'details' }, describe(e) || '—'),
          h('td', { 'data-label': 'IP' }, e.ip || '—')))));
  }, { label: 'Usuário', el: who });

  await Promise.all([filter.load(), refreshBadge()]);
  return h('section', {}, h('h1', {}, 'Trilha de auditoria'), filter.form, filter.out);
}

// ---------- Início ----------
setInterval(() => {
  const clocks = document.querySelectorAll('[data-clock]');
  if (!clocks.length) return;
  const text = clockTime(serverNow());
  for (const el of clocks) if (el.textContent !== text) el.textContent = text;
  // Virou o dia com a tela aberta: recarrega o cartão.
  const main = app.querySelector('[data-clock]');
  if (main && session.user && main.dataset.clock !== today()) { main.dataset.clock = today(); render(); }
}, 250);

// Ao voltar para o app, acerta o relógio e o cartão (o aparelho pode ter dormido).
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && session.user && app.querySelector('.punch-view')) render();
});
window.addEventListener('hashchange', () => { navigated = true; render(); });

async function start() {
  try {
    const c = await get('/config');
    config.company = c.company;
    config.timezone = c.timezone;
    syncClock(c.server_time);
    if (session.token) session.user = (await get('/auth/me')).user;
  } catch (e) {
    if (e.status !== 401) {
      app.replaceChildren(h('div', { class: 'empty' }, h('p', {}, e.message), h('button', { class: 'btn', onclick: start }, 'Tentar de novo')));
      return;
    }
  }
  app.replaceChildren();
  render();
}
start();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

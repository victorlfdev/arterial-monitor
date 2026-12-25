// Servidores em memória: FakeServer é o banco de uma pessoa; FamilyServer acrescenta contas e sessões.
const nodeCrypto = require('node:crypto');

const FIELDS = ['systolic', 'diastolic', 'heart_rate', 'medication_used', 'medication_name', 'symptoms', 'notes', 'arm', 'created_at'];

function normalize(reading) {
  const row = Object.fromEntries(FIELDS.map(field => [field, reading[field] ?? null]));
  row.created_at = new Date(row.created_at ?? Date.now()).toISOString();
  return row;
}

class FakeServer {
  constructor({ databaseId = nodeCrypto.randomUUID(), token = null } = {}) {
    this.databaseId = databaseId;
    this.token = token;
    this.rows = [];
    this.revision = 0;
    this.nextId = 1;
    this.medications = ['Losartana', 'Outro'];
    this.requests = [];
    /** Hook por requisição: pode lançar (rede), devolver { status, body, headers } ou nada. */
    this.before = null;
    this.after = null;
    this.hasSync = true;
    this.hasItems = true;
    /** Um servidor anterior a planos, pulos e dados da pessoa. */
    this.knowsPlans = true;
    /** Um servidor anterior a ciclos e remédios sem horário (2.4.0). */
    this.knowsCycles = true;
    this.items = new Map();
  }

  live() { return this.rows.filter(row => !row.deleted_at); }
  find(clientId) { return this.rows.find(row => row.client_id === clientId); }
  touch(row) {
    row.revision = ++this.revision;
    row.updated_at = new Date().toISOString();
    return row;
  }

  insert(reading, extra = {}) {
    const row = {
      id: this.nextId++, client_id: nodeCrypto.randomUUID(), ...normalize(reading), updated_at: new Date().toISOString(),
      deleted_at: null, revision: ++this.revision, ...extra,
    };
    this.rows.push(row);
    return row;
  }
  edit(clientId, changes) { return this.touch(Object.assign(this.find(clientId), changes)); }
  remove(clientId) { const row = this.touch(this.find(clientId)); row.deleted_at = row.updated_at; return row; }

  /** Grava um item como se viesse de outro aparelho; `data` nulo exclui. */
  setItem(kind, key, data) {
    const item = { kind, key, data, deleted: data === null, updated_at: new Date().toISOString(), revision: ++this.revision };
    this.items.set(`${kind}:${key}`, item);
    return item;
  }
  liveItems(kind) { return [...this.items.values()].filter(item => item.kind === kind && !item.deleted); }

  snapshot() { return structuredClone({ items: this.items, rows: this.rows, revision: this.revision, nextId: this.nextId, databaseId: this.databaseId }); }
  restore(snapshot) { Object.assign(this, structuredClone(snapshot)); }

  validate(reading) {
    if (!Number.isInteger(reading.systolic) || !Number.isInteger(reading.diastolic)) return 'Pressão inválida';
    if (reading.systolic <= reading.diastolic) return 'A sistólica deve ser maior que a diastólica';
    return reading.notes === 'RECUSAR' ? 'Observação recusada' : null;
  }

  apply(change) {
    const { client_id } = change;
    const row = this.find(client_id);
    if (change.op === 'delete') {
      if (row && !row.deleted_at) this.remove(client_id);
      return { client_id, status: 'ok', ...(row ? { reading: { ...row } } : {}) };
    }
    const error = this.validate(change.reading);
    if (error) return { client_id, status: 'invalid', error };
    const fields = normalize(change.reading);
    if (!row) return { client_id, status: 'ok', reading: { ...this.insert(fields, { client_id }) } };
    if (row.deleted_at) {
      if (!change.restore) return { client_id, status: 'deleted', reading: { ...row } };
      return { client_id, status: 'ok', reading: { ...this.touch(Object.assign(row, fields, { deleted_at: null })) } };
    }
    if (FIELDS.every(field => row[field] === fields[field])) return { client_id, status: 'ok', reading: { ...row } };
    if (change.base_revision !== row.revision) return { client_id, status: 'conflict', reading: { ...row } };
    return { client_id, status: 'ok', reading: { ...this.touch(Object.assign(row, fields)) } };
  }

  applyItem({ op, kind, key, data }) {
    const existing = this.items.get(`${kind}:${key}`);
    if ((!this.knowsPlans && ['about', 'plan', 'skip', 'sex'].includes(kind)) || (!this.knowsCycles && ['cycle', 'as_needed', 'intake'].includes(kind))) return { kind, key, status: 'invalid', error: 'Tipo de item desconhecido.' };
    if (data?.name === 'RECUSAR') return { kind, key, status: 'invalid', error: 'Nome recusado' };
    if (op === 'delete' && !existing) return { kind, key, status: 'ok' };
    const content = op === 'delete' ? null : data;
    const item = existing && JSON.stringify(existing.data) === JSON.stringify(content) ? existing : this.setItem(kind, key, content);
    return { kind, key, status: 'ok', item: { ...item } };
  }

  route(method, url, body, headers) {
    if (this.token && headers.Authorization !== `Bearer ${this.token}`) return { status: 401, body: { success: false, code: 'unauthorized' } };
    if (url.pathname === '/api/medications') {
      if (method === 'POST') {
        if (this.medications.includes(body.name)) return { status: 409, body: { success: false, error: 'Já existe' } };
        this.medications.push(body.name);
        return { status: 201, body: { success: true, data: { name: body.name } } };
      }
      return { status: 200, body: { success: true, data: this.medications.map((name, id) => ({ id, name })) } };
    }
    const isItems = url.pathname === '/api/items';
    if (isItems ? !this.hasItems : url.pathname !== '/api/sync' || !this.hasSync) return { status: 404, body: { success: false, error: 'Not found' } };
    if (method === 'GET') {
      const after = Number(url.searchParams.get('after'));
      const limit = Number(url.searchParams.get('limit'));
      const pending = (isItems ? [...this.items.values()] : this.rows).filter(row => row.revision > after).sort((a, b) => a.revision - b.revision);
      const data = pending.slice(0, limit).map(row => ({ ...row }));
      return {
        status: 200,
        body: {
          success: true, database_id: this.databaseId, latest_revision: this.revision, data,
          next: data.length ? data[data.length - 1].revision : after, has_more: pending.length > data.length,
        },
      };
    }
    if (body.changes.length > 100) return { status: 400, body: { success: false, error: 'Lote grande demais' } };
    if (body.database_id && body.database_id !== this.databaseId) {
      return { status: 409, body: { success: false, code: 'database_changed', database_id: this.databaseId } };
    }
    return { status: 200, body: { success: true, database_id: this.databaseId, results: body.changes.map(change => (isItems ? this.applyItem(change) : this.apply(change))) } };
  }

  async handle(href, options) {
    const url = new URL(href);
    const request = { method: options.method ?? 'GET', path: url.pathname + url.search, body: options.body ? JSON.parse(options.body) : undefined };
    this.requests.push(request);
    const early = await this.before?.(request, options);
    const response = early ?? this.route(request.method, url, request.body, options.headers ?? {});
    await this.after?.(request, response);
    const text = typeof response.body === 'string' ? response.body : JSON.stringify(response.body);
    return {
      ok: response.status >= 200 && response.status < 300, status: response.status, text: async () => text,
      headers: { get: name => response.headers?.[name] ?? null },
    };
  }

  count(method, path = '/api/sync') { return this.requests.filter(item => item.method === method && item.path.startsWith(path)).length; }
}

/** O servidor da família: um FakeServer por conta, escolhido pelo token da sessão. */
class FamilyServer {
  constructor() {
    this.people = new Map(); // ID token do Google -> { account, data }
    this.sessions = new Map(); // token -> pessoa
    this.requests = [];
    this.before = null;
  }

  /** O ID token do Google desta pessoa é o próprio e-mail. */
  add(account) {
    const person = { account, data: new FakeServer() };
    this.people.set(account.email, person);
    return person.data;
  }

  async handle(href, options) {
    const { pathname } = new URL(href);
    const token = options.headers?.Authorization?.replace('Bearer ', '') ?? null;
    const body = options.body ? JSON.parse(options.body) : undefined;
    const request = { path: pathname, token, body };
    this.requests.push(request);
    const reply = (status, value) => ({ ok: status < 300, status, text: async () => JSON.stringify(value), headers: { get: () => null } });
    const early = await this.before?.(request, options);
    if (early) return reply(early.status, early.body);
    if (pathname === '/health') return reply(200, { status: 'ok', timestamp: new Date().toISOString() });
    if (pathname === '/api/auth/google') {
      const person = this.people.get(body.id_token);
      if (!person) return reply(403, { success: false, code: 'not_allowed', error: 'Este e-mail não está autorizado neste servidor.' });
      const created = `sessao-${nodeCrypto.randomUUID()}`;
      this.sessions.set(created, person);
      return reply(200, { success: true, token: created, account: person.account });
    }
    const person = this.sessions.get(token);
    if (!person) return reply(401, { success: false, code: 'unauthorized', error: 'Sua sessão terminou.' });
    if (pathname === '/api/auth/logout') {
      this.sessions.delete(token);
      return reply(200, { success: true });
    }
    if (pathname === '/api/account' && options.method === 'DELETE') {
      if (body.email !== person.account.email) return reply(400, { success: false, code: 'email_mismatch', error: 'O e-mail não é o desta conta.' });
      this.people.delete(person.account.email);
      for (const [key, value] of this.sessions) if (value === person) this.sessions.delete(key);
      return reply(200, { success: true });
    }
    return person.data.handle(href, options);
  }
}

/** Liga endereços a servidores; o que não estiver na lista está sem rede. */
function serve(servers) {
  global.fetch = async (href, options = {}) => {
    const server = servers[new URL(href).origin];
    if (!server) throw new TypeError('Network request failed');
    return server.handle(href, options);
  };
}

module.exports = { FakeServer, FamilyServer, serve };

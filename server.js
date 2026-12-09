const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PIN = process.env.APP_PIN || '';                 // vazio = sem senha
const WEBHOOK = process.env.WEBHOOK_PEDIDOS_URL || ''; // opcional: avisa (n8n) quando um relatório salvo traz pedidos novos
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); // ex.: https://serralharia.seudominio.com.br (vai no aviso)
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'serralheria.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, turno TEXT, folha TEXT,
  encarregado TEXT, equipe TEXT, pendencias TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS services(
  id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  prefixo TEXT, tipo TEXT, descricao TEXT, serralheiro TEXT, situacao TEXT DEFAULT 'Concluído', fotos TEXT DEFAULT '[]');
CREATE TABLE IF NOT EXISTS materials(
  id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  material TEXT, qtd TEXT, unidade TEXT, nm INTEGER DEFAULT 0, destino TEXT, repor INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS pedidos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
  item TEXT NOT NULL, qtd TEXT, para TEXT, prioridade TEXT DEFAULT 'Normal', status TEXT DEFAULT 'Pendente',
  foto TEXT, solicitante TEXT, data TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, atendido_at TEXT);
CREATE TABLE IF NOT EXISTS funcionarios(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, funcao TEXT, ativo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS materiais(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, categoria TEXT, unidade TEXT DEFAULT 'un', ativo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS equipamentos(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, tipo TEXT, patrimonio TEXT, situacao TEXT DEFAULT 'Em uso', ativo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS veiculos(id INTEGER PRIMARY KEY AUTOINCREMENT, prefixo TEXT NOT NULL UNIQUE, tipo TEXT, modelo TEXT, ativo INTEGER DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_rep_data ON reports(data);
`);

const app = express();
app.use(express.json({ limit: '8mb' }));
app.get('/health', (_, r) => r.json({ ok: true }));
const authed = req => !PIN || req.headers['x-pin'] === PIN || req.query.pin === PIN;
app.use(['/api', '/photos'], (req, res, next) => authed(req) ? next() : res.status(401).json({ error: 'PIN inválido' }));
app.use(express.static(path.join(__dirname, 'public')));

const s = v => (v == null ? '' : String(v).trim());
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const wrap = fn => async (req, res) => { try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message.includes('UNIQUE') ? 'Já existe um cadastro com esse nome' : e.message }); } };
const parseFotos = t => { try { const a = JSON.parse(t || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

// ---------- fotos ----------
app.post('/api/photos', wrap(req => {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(req.body.data || '');
  if (!m) throw new Error('Imagem inválida');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6e6) throw new Error('Imagem muito grande');
  const id = crypto.randomUUID();
  fs.writeFileSync(path.join(PHOTO_DIR, id + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1])), buf);
  return { id };
}));
app.get('/photos/:id', (req, res) => {
  const id = req.params.id.replace(/[^a-f0-9-]/gi, '');
  const f = ['jpg', 'png', 'webp'].map(e => path.join(PHOTO_DIR, id + '.' + e)).find(fs.existsSync);
  if (!f) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400').sendFile(f);
});
const cleanFiles = ids => ids.forEach(id => ['jpg', 'png', 'webp'].forEach(e => fs.rmSync(path.join(PHOTO_DIR, id.replace(/[^a-f0-9-]/gi, '') + '.' + e), { force: true })));

// ---------- cadastros ----------
const CAD = {
  funcionarios: { order: 'nome', f: ['nome', 'funcao'], act: 'ativo' },
  materiais: { order: 'nome', f: ['nome', 'categoria', 'unidade'], act: 'ativo' },
  equipamentos: { order: 'nome', f: ['nome', 'tipo', 'patrimonio', 'situacao'], act: 'ativo' },
  veiculos: { order: 'prefixo', f: ['prefixo', 'tipo', 'modelo'], act: 'ativo' },
};
const cadOf = req => { const c = CAD[req.params.t]; if (!c) throw new Error('Cadastro inexistente'); return c; };
app.get('/api/cad/:t', wrap(req => { const c = cadOf(req); return db.prepare(`SELECT * FROM ${req.params.t} ORDER BY ${c.act} DESC, ${c.order} COLLATE NOCASE`).all(); }));
app.post('/api/cad/:t', wrap(req => {
  const c = cadOf(req); const b = req.body;
  if (!s(b[c.f[0]])) throw new Error('Informe o nome');
  const id = Number(db.prepare(`INSERT INTO ${req.params.t}(${c.f.join(',')}) VALUES(${c.f.map(() => '?').join(',')})`).run(...c.f.map(k => s(b[k]) || (k === 'unidade' ? 'un' : k === 'situacao' ? 'Em uso' : ''))).lastInsertRowid);
  return db.prepare(`SELECT * FROM ${req.params.t} WHERE id=?`).get(id);
}));
app.put('/api/cad/:t/:id', wrap(req => {
  const c = cadOf(req); const b = req.body;
  if (!s(b[c.f[0]])) throw new Error('Informe o nome');
  db.prepare(`UPDATE ${req.params.t} SET ${c.f.map(k => k + '=?').join(',')}, ativo=? WHERE id=?`).run(...c.f.map(k => s(b[k])), b.ativo ? 1 : 0, Number(req.params.id));
  return { ok: true };
}));

// ---------- relatórios ----------
function savePedidos(reportId, b) {
  const sol = s(b.encarregado);
  const keep = [], novos = [];
  for (const p of (b.pedidos || []).filter(x => s(x.item))) {
    if (p.id) {
      db.prepare('UPDATE pedidos SET item=?,qtd=?,para=?,prioridade=?,foto=? WHERE id=? AND report_id=?').run(s(p.item), s(p.qtd), s(p.para), p.prioridade === 'Urgente' ? 'Urgente' : 'Normal', s(p.foto), Number(p.id), reportId);
      keep.push(Number(p.id));
    } else {
      const id = Number(db.prepare('INSERT INTO pedidos(report_id,item,qtd,para,prioridade,foto,solicitante,data) VALUES(?,?,?,?,?,?,?,?)').run(reportId, s(p.item), s(p.qtd), s(p.para), p.prioridade === 'Urgente' ? 'Urgente' : 'Normal', s(p.foto), sol, b.data).lastInsertRowid);
      keep.push(id);
      novos.push({ id, item: s(p.item), qtd: s(p.qtd), para: s(p.para), prioridade: p.prioridade === 'Urgente' ? 'Urgente' : 'Normal' });
    }
  }
  // pedidos retirados do relatório (só os ainda pendentes)
  const old = db.prepare("SELECT id FROM pedidos WHERE report_id=? AND status='Pendente'").all(reportId).map(x => x.id);
  for (const id of old) if (!keep.includes(id)) db.prepare('DELETE FROM pedidos WHERE id=?').run(id);
  return novos;
}
// Um único aviso por relatório salvo, com todos os pedidos novos (só depois de gravar com sucesso)
function avisarPedidos(reportId, b, novos) {
  if (!WEBHOOK || !novos.length) return;
  fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ evento: 'pedidos_novos', relatorio_id: reportId, solicitante: s(b.encarregado), data: b.data, pedidos: novos, link: PUBLIC_URL ? PUBLIC_URL + '/#/pedidos' : '' }) })
    .catch(e => console.error('Webhook de pedidos falhou:', e.message));
}
function saveReport(id, b) {
  if (!isDate(b.data)) throw new Error('Data inválida');
  const services = (b.services || []).filter(x => s(x.prefixo) || s(x.descricao) || s(x.tipo));
  const materials = (b.materials || []).filter(x => s(x.material));
  let novos = [];
  db.exec('BEGIN');
  try {
    if (id) {
      db.prepare('UPDATE reports SET data=?,turno=?,folha=?,encarregado=?,equipe=?,pendencias=? WHERE id=?').run(b.data, s(b.turno), s(b.folha), s(b.encarregado), s(b.equipe), s(b.pendencias), id);
      db.prepare('DELETE FROM services WHERE report_id=?').run(id);
      db.prepare('DELETE FROM materials WHERE report_id=?').run(id);
    } else {
      id = Number(db.prepare('INSERT INTO reports(data,turno,folha,encarregado,equipe,pendencias) VALUES(?,?,?,?,?,?)').run(b.data, s(b.turno), s(b.folha), s(b.encarregado), s(b.equipe), s(b.pendencias)).lastInsertRowid);
    }
    const si = db.prepare('INSERT INTO services(report_id,prefixo,tipo,descricao,serralheiro,situacao,fotos) VALUES(?,?,?,?,?,?,?)');
    for (const x of services) si.run(id, s(x.prefixo).toUpperCase(), s(x.tipo), s(x.descricao), s(x.serralheiro), x.situacao === 'Andamento' ? 'Andamento' : 'Concluído', JSON.stringify((x.fotos || []).filter(f => /^[a-f0-9-]{36}$/i.test(f.id)).map(f => ({ id: f.id, tag: f.tag === 'Depois' ? 'Depois' : 'Antes' }))));
    const mi = db.prepare('INSERT INTO materials(report_id,material,qtd,unidade,nm,destino,repor) VALUES(?,?,?,?,?,?,?)');
    for (const x of materials) mi.run(id, s(x.material), x.nm ? '' : s(x.qtd), s(x.unidade), x.nm ? 1 : 0, s(x.destino).toUpperCase(), x.repor ? 1 : 0);
    novos = savePedidos(id, b);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  avisarPedidos(id, b, novos);
  return id;
}
app.post('/api/reports', wrap(req => ({ id: saveReport(null, req.body) })));
app.put('/api/reports/:id', wrap(req => ({ id: saveReport(Number(req.params.id), req.body) })));
app.delete('/api/reports/:id', wrap(req => {
  const id = Number(req.params.id);
  const ids = db.prepare('SELECT fotos FROM services WHERE report_id=?').all(id).flatMap(r => parseFotos(r.fotos).map(f => f.id));
  db.prepare('DELETE FROM reports WHERE id=?').run(id); cleanFiles(ids); return { ok: true };
}));
app.get('/api/reports/:id', wrap(req => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(Number(req.params.id));
  if (!r) throw new Error('Não encontrado');
  r.services = db.prepare('SELECT * FROM services WHERE report_id=? ORDER BY id').all(r.id).map(x => ({ ...x, fotos: parseFotos(x.fotos) }));
  r.materials = db.prepare('SELECT * FROM materials WHERE report_id=? ORDER BY id').all(r.id);
  r.pedidos = db.prepare('SELECT * FROM pedidos WHERE report_id=? ORDER BY id').all(r.id);
  return r;
}));
app.get('/api/reports', wrap(req => {
  const { from = '0000-01-01', to = '9999-12-31' } = req.query;
  return db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM services WHERE report_id=r.id) servicos,
    (SELECT COUNT(*) FROM services WHERE report_id=r.id AND situacao='Concluído') concluidos,
    (SELECT COALESCE(SUM(json_array_length(fotos)),0) FROM services WHERE report_id=r.id) fotos
    FROM reports r WHERE data BETWEEN ? AND ? ORDER BY data DESC, id DESC LIMIT 500`).all(from, to);
}));

// ---------- pedidos ----------
app.get('/api/pedidos', wrap(req => {
  const st = req.query.status;
  return db.prepare(`SELECT * FROM pedidos ${st ? 'WHERE status=?' : ''} ORDER BY (status='Pendente') DESC, prioridade='Urgente' DESC, id DESC LIMIT 300`).all(...(st ? [st] : []));
}));
app.post('/api/pedidos/:id/status', wrap(req => {
  const st = req.body.status === 'Atendido' ? 'Atendido' : 'Pendente';
  db.prepare('UPDATE pedidos SET status=?, atendido_at=? WHERE id=?').run(st, st === 'Atendido' ? new Date().toISOString() : null, Number(req.params.id));
  return { ok: true };
}));

// ---------- painel ----------
// group: day | week (segunda-feira) | month
app.get('/api/stats', wrap(req => {
  const { from, to, group = 'day' } = req.query;
  if (!isDate(from) || !isDate(to)) throw new Error('Período inválido');
  const bucket = group === 'month' ? "strftime('%Y-%m', r.data)"
    : group === 'week' ? "date(r.data, '-' || ((CAST(strftime('%w', r.data) AS INT)+6)%7) || ' days')" : 'r.data';
  const W = 'FROM services s JOIN reports r ON r.id=s.report_id WHERE r.data BETWEEN ? AND ?';
  const q = sql => db.prepare(sql).all(from, to);
  const totals = db.prepare(`SELECT COUNT(*) servicos, COALESCE(SUM(s.situacao='Concluído'),0) concluidos,
    COALESCE(SUM(s.situacao='Andamento'),0) andamento, COUNT(DISTINCT r.data) dias,
    COUNT(DISTINCT NULLIF(s.serralheiro,'')) pessoas, COUNT(DISTINCT NULLIF(s.prefixo,'')) veiculos ${W}`).get(from, to);
  const fotos = [];
  for (const r of q(`SELECT s.prefixo, r.data, s.fotos ${W} AND s.fotos<>'[]' ORDER BY r.data DESC, s.id DESC LIMIT 12`))
    for (const f of parseFotos(r.fotos)) if (fotos.length < 8) fotos.push({ id: f.id, tag: f.tag, prefixo: r.prefixo, data: r.data });
  return {
    totals, fotos,
    relatorios: db.prepare('SELECT COUNT(*) n FROM reports WHERE data BETWEEN ? AND ?').get(from, to).n,
    series: q(`SELECT ${bucket} periodo, COUNT(*) servicos, SUM(s.situacao='Concluído') concluidos, SUM(s.situacao='Andamento') andamento ${W} GROUP BY 1 ORDER BY 1`),
    serralheiros: q(`SELECT COALESCE(NULLIF(s.serralheiro,''),'(não informado)') nome, COUNT(*) servicos, SUM(s.situacao='Concluído') concluidos ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 15`),
    veiculos: q(`SELECT COALESCE(NULLIF(s.prefixo,''),'(sem prefixo)') nome, COUNT(*) servicos ${W} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`),
    tipos: q(`SELECT COALESCE(NULLIF(s.tipo,''),'(sem tipo)') nome, COUNT(*) servicos ${W} GROUP BY 1 ORDER BY 2 DESC`),
    materiais: db.prepare(`SELECT m.material nome, COUNT(*) usos, SUM(m.repor) reposicao, MAX(m.unidade) unidade, SUM(m.nm) nao_medido
      FROM materials m JOIN reports r ON r.id=m.report_id WHERE r.data BETWEEN ? AND ? GROUP BY m.material ORDER BY 2 DESC LIMIT 15`).all(from, to),
    pendentes: q(`SELECT r.data, s.prefixo, s.tipo, s.descricao, s.serralheiro ${W} AND s.situacao='Andamento' ORDER BY r.data DESC LIMIT 20`),
    pedidos: db.prepare("SELECT * FROM pedidos WHERE status='Pendente' ORDER BY prioridade='Urgente' DESC, id DESC LIMIT 10").all(),
    manutencao: db.prepare("SELECT nome, patrimonio FROM equipamentos WHERE situacao='Manutenção' AND ativo=1").all(),
  };
}));

app.listen(PORT, () => console.log('Serralharia ouvindo na porta ' + PORT));

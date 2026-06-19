const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const bcrypt = require('bcrypt');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: '',
  database: 'sistema_agendamento',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true
});

// Sessões simples em memória. Ao reiniciar o Node, o usuário precisa fazer login novamente.
const sessoes = new Map();

const STATUS_CONSULTA = ['Agendada', 'Realizada', 'Cancelada', 'Faltou'];

function limparCPF(cpf = '') {
  return String(cpf).replace(/\D/g, '');
}

function limparCampo(valor = '') {
  return String(valor).trim();
}

function limitarTexto(valor = '', limite = 1000) {
  return limparCampo(valor).slice(0, limite);
}

function validarId(id) {
  return Number.isInteger(Number(id)) && Number(id) > 0;
}

function validarDataHora(dataHora) {
  if (!dataHora) return false;
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dataHora);
}

function validarData(data) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(data || ''));
}

function normalizarPerfil(perfil) {
  return perfil === 'admin' ? 'admin' : 'funcionario';
}

function normalizarStatus(status) {
  return STATUS_CONSULTA.includes(status) ? status : 'Agendada';
}

function criarToken() {
  return crypto.randomBytes(32).toString('hex');
}

function obterToken(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  return auth.replace('Bearer ', '').trim();
}

function requireAuth(req, res, next) {
  const token = obterToken(req);
  if (!token || !sessoes.has(token)) {
    return res.status(401).json({ message: 'Acesso negado. Faça login novamente.' });
  }

  req.usuarioLogado = sessoes.get(token);
  req.token = token;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.usuarioLogado || req.usuarioLogado.perfil !== 'admin') {
    return res.status(403).json({ message: 'Apenas administradores podem executar esta ação.' });
  }
  next();
}

async function colunaExiste(tabela, coluna) {
  const [rows] = await db.execute(
    `SELECT 1
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [tabela, coluna]
  );
  return rows.length > 0;
}

async function indiceExiste(tabela, indice) {
  const [rows] = await db.execute(
    `SELECT 1
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND INDEX_NAME = ?
     LIMIT 1`,
    [tabela, indice]
  );
  return rows.length > 0;
}

async function removerIndiceSeExiste(tabela, indice) {
  if (await indiceExiste(tabela, indice)) {
    await db.execute(`ALTER TABLE ${tabela} DROP INDEX ${indice}`);
  }
}

async function prepararBanco() {
  // Mantém compatibilidade com bancos antigos que ainda não possuem a coluna perfil.
  if (!(await colunaExiste('usuarios', 'perfil'))) {
    await db.execute("ALTER TABLE usuarios ADD COLUMN perfil ENUM('admin', 'funcionario') NOT NULL DEFAULT 'funcionario' AFTER senha");
  }

  if (!(await colunaExiste('usuarios', 'criado_em'))) {
    await db.execute("ALTER TABLE usuarios ADD COLUMN criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER perfil");
  }

  // Campos clínicos e operacionais das consultas.
  if (!(await colunaExiste('consultas', 'motivo'))) {
    await db.execute("ALTER TABLE consultas ADD COLUMN motivo VARCHAR(150) NULL AFTER data_hora");
  }

  if (!(await colunaExiste('consultas', 'sintomas'))) {
    await db.execute("ALTER TABLE consultas ADD COLUMN sintomas TEXT NULL AFTER motivo");
  }

  if (!(await colunaExiste('consultas', 'observacoes'))) {
    await db.execute("ALTER TABLE consultas ADD COLUMN observacoes TEXT NULL AFTER sintomas");
  }

  if (!(await colunaExiste('consultas', 'status'))) {
    await db.execute("ALTER TABLE consultas ADD COLUMN status ENUM('Agendada', 'Realizada', 'Cancelada', 'Faltou') NOT NULL DEFAULT 'Agendada' AFTER observacoes");
  }

  if (!(await colunaExiste('consultas', 'criado_em'))) {
    await db.execute("ALTER TABLE consultas ADD COLUMN criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status");
  }

  // As regras de conflito agora são controladas pelo sistema considerando o status.
  // Assim uma consulta cancelada pode permanecer no histórico sem travar o mesmo horário para sempre.
  await removerIndiceSeExiste('consultas', 'uk_medico_data_hora');
  await removerIndiceSeExiste('consultas', 'uk_paciente_data_hora');

  const [admins] = await db.execute("SELECT COUNT(*) AS total FROM usuarios WHERE perfil = 'admin'");
  const [usuarios] = await db.execute('SELECT id FROM usuarios ORDER BY id LIMIT 1');

  // Se já existiam usuários antes da atualização, transforma o primeiro usuário em admin.
  if (admins[0].total === 0 && usuarios.length > 0) {
    await db.execute("UPDATE usuarios SET perfil = 'admin' WHERE id = ?", [usuarios[0].id]);
  }
}

function montarWhereConsultas(query) {
  const filtros = [];
  const params = [];

  if (query.data && validarData(query.data)) {
    filtros.push('DATE(c.data_hora) = ?');
    params.push(query.data);
  }

  if (query.status && STATUS_CONSULTA.includes(query.status)) {
    filtros.push('c.status = ?');
    params.push(query.status);
  }

  if (query.medicoId && validarId(query.medicoId)) {
    filtros.push('c.medico_id = ?');
    params.push(query.medicoId);
  }

  if (query.pacienteId && validarId(query.pacienteId)) {
    filtros.push('c.paciente_id = ?');
    params.push(query.pacienteId);
  }

  const busca = limparCampo(query.busca || '');
  if (busca) {
    filtros.push(`(
      p.nome LIKE ? OR
      m.nome LIKE ? OR
      m.especialidade LIKE ? OR
      c.motivo LIKE ? OR
      c.sintomas LIKE ? OR
      c.observacoes LIKE ?
    )`);
    const like = `%${busca}%`;
    params.push(like, like, like, like, like, like);
  }

  return {
    where: filtros.length ? `WHERE ${filtros.join(' AND ')}` : '',
    params
  };
}

function consultaSelectBase() {
  return `
    SELECT c.id,
           c.paciente_id,
           c.medico_id,
           p.nome AS paciente_nome,
           p.cpf AS paciente_cpf,
           p.telefone AS paciente_telefone,
           m.nome AS medico_nome,
           m.especialidade AS medico_especialidade,
           DATE_FORMAT(c.data_hora, '%Y-%m-%d %H:%i:%s') AS data_hora,
           c.motivo,
           c.sintomas,
           c.observacoes,
           c.status,
           DATE_FORMAT(c.criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em
    FROM consultas c
    INNER JOIN pacientes p ON c.paciente_id = p.id
    INNER JOIN medicos m ON c.medico_id = m.id
  `;
}

async function buscarConsultas(query = {}) {
  const { where, params } = montarWhereConsultas(query);
  const ordem = query.data ? 'ORDER BY c.data_hora ASC' : 'ORDER BY c.data_hora DESC';
  const [rows] = await db.execute(`${consultaSelectBase()} ${where} ${ordem}`, params);
  return rows;
}

app.get('/status', async (req, res) => {
  try {
    await db.execute('SELECT 1');
    res.json({ message: 'Servidor e banco funcionando.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Servidor ativo, mas houve erro na conexão com o banco.' });
  }
});

app.get('/auth/primeiro-usuario', async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT COUNT(*) AS total FROM usuarios');
    res.json({ primeiroUsuario: rows[0].total === 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao verificar usuários cadastrados.' });
  }
});

app.get('/auth/me', requireAuth, async (req, res) => {
  res.json({ usuario: req.usuarioLogado });
});

app.post('/logout', requireAuth, async (req, res) => {
  sessoes.delete(req.token);
  res.json({ message: 'Logout realizado com sucesso.' });
});

// =========================
// DASHBOARD / RELATÓRIOS
// =========================
app.get('/dashboard/resumo', requireAuth, async (req, res) => {
  try {
    const [[pacientes]] = await db.execute('SELECT COUNT(*) AS total FROM pacientes');
    const [[medicos]] = await db.execute('SELECT COUNT(*) AS total FROM medicos');
    const [[usuarios]] = await db.execute('SELECT COUNT(*) AS total FROM usuarios');
    const [[consultasHoje]] = await db.execute(
      "SELECT COUNT(*) AS total FROM consultas WHERE DATE(data_hora) = CURDATE() AND status <> 'Cancelada'"
    );
    const [porStatus] = await db.execute(
      `SELECT status, COUNT(*) AS total
       FROM consultas
       GROUP BY status`
    );

    const status = {
      Agendada: 0,
      Realizada: 0,
      Cancelada: 0,
      Faltou: 0
    };

    porStatus.forEach(item => {
      status[item.status] = item.total;
    });

    res.json({
      pacientes: pacientes.total,
      medicos: medicos.total,
      usuarios: usuarios.total,
      consultasHoje: consultasHoje.total,
      status
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar resumo do dashboard.' });
  }
});

app.get('/agenda', requireAuth, async (req, res) => {
  const data = req.query.data;

  if (!validarData(data)) {
    return res.status(400).json({ message: 'Informe uma data válida no formato AAAA-MM-DD.' });
  }

  try {
    const consultas = await buscarConsultas({ ...req.query, data });
    res.json(consultas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar agenda do dia.' });
  }
});

// =========================
// PACIENTES
// =========================
app.get('/pacientes', requireAuth, async (req, res) => {
  const nome = limparCampo(req.query.nome || '');

  try {
    const [rows] = await db.execute(
      `SELECT id, nome, cpf, DATE_FORMAT(data_nascimento, '%Y-%m-%d') AS data_nascimento, email, telefone
       FROM pacientes
       WHERE nome LIKE ? OR cpf LIKE ?
       ORDER BY nome`,
      [`%${nome}%`, `%${limparCPF(nome)}%`]
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar pacientes.' });
  }
});

app.get('/pacientes/:id/historico', requireAuth, async (req, res) => {
  const pacienteId = req.params.id;

  if (!validarId(pacienteId)) {
    return res.status(400).json({ message: 'ID de paciente inválido.' });
  }

  try {
    const [paciente] = await db.execute(
      `SELECT id, nome, cpf, DATE_FORMAT(data_nascimento, '%Y-%m-%d') AS data_nascimento, email, telefone
       FROM pacientes
       WHERE id = ?`,
      [pacienteId]
    );

    if (paciente.length === 0) {
      return res.status(404).json({ message: 'Paciente não encontrado.' });
    }

    const consultas = await buscarConsultas({ pacienteId });
    res.json({ paciente: paciente[0], consultas });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar histórico do paciente.' });
  }
});

app.post('/pacientes', requireAuth, async (req, res) => {
  let { nome, cpf, dataNascimento, email, telefone } = req.body;

  nome = limparCampo(nome);
  cpf = limparCPF(cpf);
  dataNascimento = limparCampo(dataNascimento);
  email = limparCampo(email);
  telefone = limparCampo(telefone);

  if (!nome || !cpf || !dataNascimento) {
    return res.status(400).json({ message: 'Nome, CPF e data de nascimento são obrigatórios.' });
  }

  if (cpf.length !== 11) {
    return res.status(400).json({ message: 'CPF inválido. Informe 11 dígitos.' });
  }

  try {
    const [cpfExistente] = await db.execute('SELECT id FROM pacientes WHERE cpf = ?', [cpf]);
    if (cpfExistente.length > 0) {
      return res.status(409).json({ message: 'CPF já cadastrado.' });
    }

    await db.execute(
      `INSERT INTO pacientes (nome, cpf, data_nascimento, email, telefone)
       VALUES (?, ?, ?, ?, ?)`,
      [nome, cpf, dataNascimento, email || null, telefone || null]
    );

    res.status(201).json({ message: 'Paciente cadastrado com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao cadastrar paciente.' });
  }
});

app.delete('/pacientes/:id', requireAuth, async (req, res) => {
  const pacienteId = req.params.id;

  if (!validarId(pacienteId)) {
    return res.status(400).json({ message: 'ID de paciente inválido.' });
  }

  try {
    const [consultas] = await db.execute(
      "SELECT id FROM consultas WHERE paciente_id = ? AND status <> 'Cancelada' LIMIT 1",
      [pacienteId]
    );

    if (consultas.length > 0) {
      return res.status(400).json({ message: 'Não é possível excluir paciente com consultas ativas no histórico.' });
    }

    const [result] = await db.execute('DELETE FROM pacientes WHERE id = ?', [pacienteId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Paciente não encontrado.' });
    }

    res.json({ message: 'Paciente excluído com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir paciente.' });
  }
});

// =========================
// MÉDICOS
// =========================
app.get('/medicos', requireAuth, async (req, res) => {
  const nome = limparCampo(req.query.nome || '');

  try {
    const [rows] = await db.execute(
      `SELECT id, nome, crm, especialidade
       FROM medicos
       WHERE nome LIKE ? OR crm LIKE ? OR especialidade LIKE ?
       ORDER BY nome`,
      [`%${nome}%`, `%${nome}%`, `%${nome}%`]
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar médicos.' });
  }
});

app.post('/medicos', requireAuth, async (req, res) => {
  let { nome, crm, especialidade } = req.body;

  nome = limparCampo(nome);
  crm = limparCampo(crm);
  especialidade = limparCampo(especialidade);

  if (!nome || !crm || !especialidade) {
    return res.status(400).json({ message: 'Nome, CRM e especialidade são obrigatórios.' });
  }

  try {
    const [crmExistente] = await db.execute('SELECT id FROM medicos WHERE crm = ?', [crm]);
    if (crmExistente.length > 0) {
      return res.status(409).json({ message: 'CRM já cadastrado.' });
    }

    await db.execute(
      'INSERT INTO medicos (nome, crm, especialidade) VALUES (?, ?, ?)',
      [nome, crm, especialidade]
    );

    res.status(201).json({ message: 'Médico cadastrado com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao cadastrar médico.' });
  }
});

app.delete('/medicos/:id', requireAuth, async (req, res) => {
  const medicoId = req.params.id;

  if (!validarId(medicoId)) {
    return res.status(400).json({ message: 'ID de médico inválido.' });
  }

  try {
    const [consultas] = await db.execute(
      "SELECT id FROM consultas WHERE medico_id = ? AND status <> 'Cancelada' LIMIT 1",
      [medicoId]
    );

    if (consultas.length > 0) {
      return res.status(400).json({ message: 'Não é possível excluir médico com consultas ativas no histórico.' });
    }

    const [result] = await db.execute('DELETE FROM medicos WHERE id = ?', [medicoId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Médico não encontrado.' });
    }

    res.json({ message: 'Médico excluído com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir médico.' });
  }
});

// =========================
// CONSULTAS
// =========================
app.get('/consultas', requireAuth, async (req, res) => {
  try {
    const rows = await buscarConsultas(req.query);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar consultas.' });
  }
});

app.post('/consultas', requireAuth, async (req, res) => {
  let { pacienteId, medicoId, dataHora, motivo, sintomas, observacoes } = req.body;

  motivo = limitarTexto(motivo, 150);
  sintomas = limitarTexto(sintomas, 1500);
  observacoes = limitarTexto(observacoes, 2000);

  if (!validarId(pacienteId) || !validarId(medicoId) || !validarDataHora(dataHora)) {
    return res.status(400).json({ message: 'Paciente, médico e data/hora são obrigatórios.' });
  }

  try {
    const [paciente] = await db.execute('SELECT id FROM pacientes WHERE id = ?', [pacienteId]);
    if (paciente.length === 0) {
      return res.status(404).json({ message: 'Paciente não encontrado.' });
    }

    const [medico] = await db.execute('SELECT id FROM medicos WHERE id = ?', [medicoId]);
    if (medico.length === 0) {
      return res.status(404).json({ message: 'Médico não encontrado.' });
    }

    const [conflitoMedico] = await db.execute(
      "SELECT id FROM consultas WHERE medico_id = ? AND data_hora = ? AND status <> 'Cancelada' LIMIT 1",
      [medicoId, dataHora]
    );

    if (conflitoMedico.length > 0) {
      return res.status(409).json({ message: 'Este médico já possui consulta ativa neste horário.' });
    }

    const [conflitoPaciente] = await db.execute(
      "SELECT id FROM consultas WHERE paciente_id = ? AND data_hora = ? AND status <> 'Cancelada' LIMIT 1",
      [pacienteId, dataHora]
    );

    if (conflitoPaciente.length > 0) {
      return res.status(409).json({ message: 'Este paciente já possui consulta ativa neste horário.' });
    }

    await db.execute(
      `INSERT INTO consultas (paciente_id, medico_id, data_hora, motivo, sintomas, observacoes, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Agendada')`,
      [pacienteId, medicoId, dataHora, motivo || null, sintomas || null, observacoes || null]
    );

    res.status(201).json({ message: 'Consulta agendada com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao agendar consulta.' });
  }
});

app.put('/consultas/:id/status', requireAuth, async (req, res) => {
  const consultaId = req.params.id;
  const status = normalizarStatus(req.body.status);

  if (!validarId(consultaId)) {
    return res.status(400).json({ message: 'ID de consulta inválido.' });
  }

  try {
    const [result] = await db.execute('UPDATE consultas SET status = ? WHERE id = ?', [status, consultaId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Consulta não encontrada.' });
    }

    res.json({ message: `Status alterado para ${status}.`, status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao alterar status da consulta.' });
  }
});

app.delete('/consultas/:id', requireAuth, async (req, res) => {
  const consultaId = req.params.id;

  if (!validarId(consultaId)) {
    return res.status(400).json({ message: 'ID de consulta inválido.' });
  }

  try {
    const [result] = await db.execute('DELETE FROM consultas WHERE id = ?', [consultaId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Consulta não encontrada.' });
    }

    res.json({ message: 'Consulta excluída do banco com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir consulta.' });
  }
});

// =========================
// USUÁRIOS / FUNCIONÁRIOS
// =========================
app.get('/usuarios', requireAuth, requireAdmin, async (req, res) => {
  const nome = limparCampo(req.query.nome || '');

  try {
    const [rows] = await db.execute(
      `SELECT id, usuario, perfil, DATE_FORMAT(criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em
       FROM usuarios
       WHERE usuario LIKE ? OR perfil LIKE ?
       ORDER BY usuario`,
      [`%${nome}%`, `%${nome}%`]
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar usuários.' });
  }
});

app.post('/usuarios', async (req, res) => {
  let { usuario, senha, perfil } = req.body;

  usuario = limparCampo(usuario);
  senha = String(senha || '');
  perfil = normalizarPerfil(perfil);

  if (!usuario || !senha) {
    return res.status(400).json({ message: 'Usuário e senha são obrigatórios.' });
  }

  if (senha.length < 4) {
    return res.status(400).json({ message: 'A senha deve possuir pelo menos 4 caracteres.' });
  }

  try {
    const [totalUsuarios] = await db.execute('SELECT COUNT(*) AS total FROM usuarios');
    const primeiroUsuario = totalUsuarios[0].total === 0;

    if (!primeiroUsuario) {
      // Depois que já existe um usuário, somente admin cria novos acessos.
      const token = obterToken(req);
      if (!token || !sessoes.has(token)) {
        return res.status(401).json({ message: 'Faça login como administrador para cadastrar novos funcionários.' });
      }

      const usuarioLogado = sessoes.get(token);
      if (usuarioLogado.perfil !== 'admin') {
        return res.status(403).json({ message: 'Apenas administradores podem cadastrar novos funcionários.' });
      }
    } else {
      // O primeiro usuário do sistema vira administrador automaticamente.
      perfil = 'admin';
    }

    const [usuarioExistente] = await db.execute('SELECT id FROM usuarios WHERE usuario = ?', [usuario]);
    if (usuarioExistente.length > 0) {
      return res.status(409).json({ message: 'Usuário já existe.' });
    }

    const hashSenha = await bcrypt.hash(senha, 10);
    await db.execute(
      'INSERT INTO usuarios (usuario, senha, perfil) VALUES (?, ?, ?)',
      [usuario, hashSenha, perfil]
    );

    res.status(201).json({
      message: primeiroUsuario ? 'Administrador inicial cadastrado com sucesso!' : 'Usuário cadastrado com sucesso!',
      perfil
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao cadastrar usuário.' });
  }
});

app.delete('/usuarios/:id', requireAuth, requireAdmin, async (req, res) => {
  const usuarioId = req.params.id;

  if (!validarId(usuarioId)) {
    return res.status(400).json({ message: 'ID de usuário inválido.' });
  }

  if (Number(req.usuarioLogado.id) === Number(usuarioId)) {
    return res.status(400).json({ message: 'Não é possível excluir o próprio usuário logado.' });
  }

  try {
    const [usuarioAlvo] = await db.execute('SELECT id, perfil FROM usuarios WHERE id = ?', [usuarioId]);
    if (usuarioAlvo.length === 0) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    if (usuarioAlvo[0].perfil === 'admin') {
      const [admins] = await db.execute("SELECT COUNT(*) AS total FROM usuarios WHERE perfil = 'admin'");
      if (admins[0].total <= 1) {
        return res.status(400).json({ message: 'Não é possível excluir o último administrador do sistema.' });
      }
    }

    const [result] = await db.execute('DELETE FROM usuarios WHERE id = ?', [usuarioId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    res.json({ message: 'Usuário excluído com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir usuário.' });
  }
});

app.post('/login', async (req, res) => {
  let { usuario, senha } = req.body;

  usuario = limparCampo(usuario);
  senha = String(senha || '');

  if (!usuario || !senha) {
    return res.status(400).json({ message: 'Usuário e senha são obrigatórios.' });
  }

  try {
    const [rows] = await db.execute('SELECT id, usuario, senha, perfil FROM usuarios WHERE usuario = ?', [usuario]);
    if (rows.length === 0) {
      return res.status(401).json({ message: 'Usuário não encontrado.' });
    }

    const user = rows[0];
    const senhaCorreta = await bcrypt.compare(senha, user.senha);

    if (!senhaCorreta) {
      return res.status(401).json({ message: 'Senha incorreta.' });
    }

    const token = criarToken();
    const usuarioSessao = {
      id: user.id,
      usuario: user.usuario,
      perfil: user.perfil || 'funcionario'
    };

    sessoes.set(token, usuarioSessao);

    res.json({
      message: 'Login realizado com sucesso!',
      token,
      usuario: usuarioSessao
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao realizar login.' });
  }
});

async function iniciarServidor() {
  try {
    await db.execute('SELECT 1');
    await prepararBanco();
    app.listen(PORT, () => {
      console.log(`Servidor rodando em http://localhost:${PORT}`);
      console.log('Conectado ao banco MySQL');
    });
  } catch (err) {
    console.error('Erro ao conectar/preparar o banco:', err);
    process.exit(1);
  }
}

iniciarServidor();

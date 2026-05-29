const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const bcrypt = require('bcrypt');
const bodyParser = require('body-parser');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(bodyParser.json());

const dbConfig = {
  host: 'localhost',
  user: 'root',  // Usuário do MySQL
  password: '',  // Senha padrão para XAMPP
  database: 'sistema_agendamento',  // Nome do banco de dados
};

let db;
mysql.createConnection(dbConfig).then(connection => {
  db = connection;
  console.log('Conectado ao banco MySQL');
}).catch(err => {
  console.error('Erro no banco:', err);
});

// Função para limpar o CPF, mantendo só os dígitos
function limparCPF(cpf) {
  return cpf.replace(/\D/g, '');
}

// Rota para obter pacientes (com busca por nome)
app.get('/pacientes', async (req, res) => {
  const nome = req.query.nome || '';
  try {
    const [rows] = await db.execute('SELECT * FROM pacientes WHERE nome LIKE ? ORDER BY nome', [`%${nome}%`]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar pacientes' });
  }
});

// Rota para obter médicos
app.get('/medicos', async (req, res) => {
  try {
    const [rows] = await db.execute('SELECT * FROM medicos');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar médicos' });
  }
});

// Cadastro de Médico (sem validação de campos obrigatórios)
app.post('/medicos', async (req, res) => {
  const { nome, crm, especialidade } = req.body;

  try {
    // Verificar se o CRM já está cadastrado
    const [rows] = await db.execute('SELECT * FROM medicos WHERE crm = ?', [crm]);
    if (rows.length > 0) {
      return res.status(409).json({ message: 'CRM já cadastrado.' });
    }

    // Inserir novo médico no banco
    await db.execute('INSERT INTO medicos (nome, crm, especialidade) VALUES (?, ?, ?)', [nome, crm, especialidade]);

    res.status(201).json({ message: 'Médico cadastrado com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao cadastrar médico.' });
  }
});

// Cadastro de Paciente (com limpeza do CPF)
app.post('/pacientes', async (req, res) => {
  let { nome, cpf, dataNascimento, email, telefone } = req.body;

  // Limpa o CPF para evitar formatos diferentes
  cpf = limparCPF(cpf);

  try {
    // Verificar se o CPF já está cadastrado (limpo)
    const [rows] = await db.execute('SELECT * FROM pacientes WHERE cpf = ?', [cpf]);
    if (rows.length > 0) {
      return res.status(409).json({ message: 'CPF já cadastrado.' });
    }

    // Inserir novo paciente no banco com CPF limpo
    await db.execute(
      'INSERT INTO pacientes (nome, cpf, data_nascimento, email, telefone) VALUES (?, ?, ?, ?, ?)',
      [nome, cpf, dataNascimento, email, telefone]
    );

    res.status(201).json({ message: 'Paciente cadastrado com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao cadastrar paciente.' });
  }
});

// Exclusão de Paciente
app.delete('/pacientes/:id', async (req, res) => {
  const pacienteId = req.params.id;

  try {
    // Verifica se o paciente possui consultas agendadas
    const [consultas] = await db.execute('SELECT * FROM consultas WHERE paciente_id = ?', [pacienteId]);

    if (consultas.length > 0) {
      return res.status(400).json({ message: 'Não é possível excluir paciente com consultas agendadas.' });
    }

    // Exclui o paciente se não houver consultas
    const [result] = await db.execute('DELETE FROM pacientes WHERE id = ?', [pacienteId]);

    if (result.affectedRows > 0) {
      res.status(200).json({ message: 'Paciente excluído com sucesso!' });
    } else {
      res.status(404).json({ message: 'Paciente não encontrado.' });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir paciente.' });
  }
});

// Cadastro de Consulta
app.post('/consultas', async (req, res) => {
  const { pacienteId, medicoId, dataHora } = req.body;

  try {
    // Inserir nova consulta no banco
    await db.execute('INSERT INTO consultas (paciente_id, medico_id, data_hora) VALUES (?, ?, ?)', 
    [pacienteId, medicoId, dataHora]);

    res.status(201).json({ message: 'Consulta agendada com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao agendar consulta.' });
  }
});

// Rota para obter todas as consultas
app.get('/consultas', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT consultas.id, 
             pacientes.nome AS paciente_nome, 
             medicos.nome AS medico_nome, 
             consultas.data_hora 
      FROM consultas
      JOIN pacientes ON consultas.paciente_id = pacientes.id
      JOIN medicos ON consultas.medico_id = medicos.id
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro ao carregar consultas' });
  }
});

// Exclusão de Consulta
app.delete('/consultas/:id', async (req, res) => {
  const consultaId = req.params.id;

  try {
    const [result] = await db.execute('DELETE FROM consultas WHERE id = ?', [consultaId]);

    if (result.affectedRows > 0) {
      res.status(200).json({ message: 'Consulta excluída com sucesso!' });
    } else {
      res.status(404).json({ message: 'Consulta não encontrada.' });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Erro interno ao excluir consulta.' });
  }
});

// Login de usuário
app.post('/login', async (req, res) => {
  const { usuario, senha } = req.body;
  try {
    const [rows] = await db.execute('SELECT * FROM usuarios WHERE usuario = ?', [usuario]);
    if (rows.length === 0) return res.status(401).json({ message: 'Usuário não encontrado' });

    const user = rows[0];
    const senhaCorreta = await bcrypt.compare(senha, user.senha);
    if (!senhaCorreta) return res.status(401).json({ message: 'Senha incorreta' });

    res.json({ message: 'Login realizado com sucesso' });
  } catch {
    res.status(500).json({ message: 'Erro interno' });
  }
});

// Cadastro de novo usuário
app.post('/usuarios', async (req, res) => {
  const { usuario, senha } = req.body;

  if (!usuario || !senha) {
    return res.status(400).json({ message: 'Usuário e senha são obrigatórios.' });
  }

  try {
    const [rows] = await db.execute('SELECT * FROM usuarios WHERE usuario = ?', [usuario]);
    if (rows.length > 0) {
      return res.status(409).json({ message: 'Usuário já existe.' });
    }

    const hashSenha = await bcrypt.hash(senha, 10);

    await db.execute('INSERT INTO usuarios (usuario, senha) VALUES (?, ?)', [usuario, hashSenha]);

    res.status(201).json({ message: 'Usuário cadastrado com sucesso!' });
  } catch (err) {
    res.status(500).json({ message: 'Erro interno ao cadastrar usuário.', error: err });
  }
});

// Iniciar o servidor
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});

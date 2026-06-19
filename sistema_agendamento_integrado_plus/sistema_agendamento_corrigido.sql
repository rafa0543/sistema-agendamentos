CREATE DATABASE IF NOT EXISTS sistema_agendamento
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_general_ci;

USE sistema_agendamento;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS consultas;
DROP TABLE IF EXISTS consultas_nova;
DROP TABLE IF EXISTS pacientes;
DROP TABLE IF EXISTS medicos;
DROP TABLE IF EXISTS usuarios;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE usuarios (
  id INT NOT NULL AUTO_INCREMENT,
  usuario VARCHAR(50) NOT NULL,
  senha VARCHAR(255) NOT NULL,
  perfil ENUM('admin', 'funcionario') NOT NULL DEFAULT 'funcionario',
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_usuarios_usuario (usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE pacientes (
  id INT NOT NULL AUTO_INCREMENT,
  nome VARCHAR(100) NOT NULL,
  cpf VARCHAR(11) NOT NULL,
  data_nascimento DATE NOT NULL,
  email VARCHAR(100) DEFAULT NULL,
  telefone VARCHAR(20) DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pacientes_cpf (cpf)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE medicos (
  id INT NOT NULL AUTO_INCREMENT,
  nome VARCHAR(100) NOT NULL,
  crm VARCHAR(30) NOT NULL,
  especialidade VARCHAR(100) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_medicos_crm (crm)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE consultas (
  id INT NOT NULL AUTO_INCREMENT,
  paciente_id INT NOT NULL,
  medico_id INT NOT NULL,
  data_hora DATETIME NOT NULL,
  motivo VARCHAR(150) DEFAULT NULL,
  sintomas TEXT DEFAULT NULL,
  observacoes TEXT DEFAULT NULL,
  status ENUM('Agendada', 'Realizada', 'Cancelada', 'Faltou') NOT NULL DEFAULT 'Agendada',
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_consultas_paciente (paciente_id),
  KEY idx_consultas_medico (medico_id),
  KEY idx_consultas_data_hora (data_hora),
  KEY idx_consultas_status (status),
  CONSTRAINT fk_consultas_paciente
    FOREIGN KEY (paciente_id) REFERENCES pacientes (id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,
  CONSTRAINT fk_consultas_medico
    FOREIGN KEY (medico_id) REFERENCES medicos (id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- O primeiro usuário deve ser criado pela tela "Criar primeiro administrador".
-- Depois disso, somente usuários com perfil admin podem cadastrar novos funcionários.
-- As consultas agora guardam motivo, sintomas, observações e status.

USE sistema_agendamento;

ALTER TABLE usuarios
  ADD COLUMN perfil ENUM('admin', 'funcionario') NOT NULL DEFAULT 'funcionario' AFTER senha;

ALTER TABLE usuarios
  ADD COLUMN criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER perfil;

UPDATE usuarios
SET perfil = 'admin'
WHERE id = (SELECT id FROM (SELECT id FROM usuarios ORDER BY id LIMIT 1) AS primeiro_usuario);

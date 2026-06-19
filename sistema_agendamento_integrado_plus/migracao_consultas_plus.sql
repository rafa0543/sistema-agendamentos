USE sistema_agendamento;

ALTER TABLE consultas
  ADD COLUMN IF NOT EXISTS motivo VARCHAR(150) NULL AFTER data_hora,
  ADD COLUMN IF NOT EXISTS sintomas TEXT NULL AFTER motivo,
  ADD COLUMN IF NOT EXISTS observacoes TEXT NULL AFTER sintomas,
  ADD COLUMN IF NOT EXISTS status ENUM('Agendada', 'Realizada', 'Cancelada', 'Faltou') NOT NULL DEFAULT 'Agendada' AFTER observacoes,
  ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status;

-- Caso seu MySQL não aceite ADD COLUMN IF NOT EXISTS, não use este arquivo.
-- O index.js também tenta fazer essa atualização automaticamente ao iniciar o servidor.

# Sistema de Agendamento de Consultas Médicas — versão Plus

Projeto integrado com Node.js, Express, MySQL/XAMPP, HTML, CSS e JavaScript.

## Principais melhorias desta versão

1. Consultas com motivo, sintomas relatados e observações.
2. Status da consulta: Agendada, Realizada, Cancelada ou Faltou.
3. Dashboard com cards de resumo e filtros por data, status e busca textual.
4. Histórico do paciente com todas as consultas vinculadas.
5. Mensagens visuais no lugar de alert/confirm nativos do navegador.
6. Tela Agenda do Dia, organizada por data e horário.
7. Controle de acesso por perfil: admin e funcionário.

## Regras de acesso

- O primeiro usuário criado no sistema vira administrador automaticamente.
- Somente administradores podem cadastrar, listar e excluir usuários/funcionários.
- Funcionários comuns podem operar pacientes, médicos, agendamentos e consultas, mas não criam novos acessos.

## Banco de dados

O sistema usa o banco:

```txt
sistema_agendamento
```

O arquivo principal para banco novo é:

```txt
sistema_agendamento_corrigido.sql
```

Se você já tem o banco antigo, pode apenas iniciar o servidor. O `index.js` tenta atualizar automaticamente a tabela `consultas`, adicionando:

```txt
motivo
sintomas
observacoes
status
criado_em
```

Também atualiza a tabela `usuarios` com `perfil` e `criado_em`, se ainda não existirem.

## Como rodar

1. Abra o XAMPP.
2. Inicie Apache e MySQL.
3. Entre na pasta do projeto pelo terminal.
4. Execute:

```bash
npm install
npm start
```

5. Abra no navegador:

```txt
http://localhost:3000/index.html
```

## Ordem recomendada de teste

1. Criar o primeiro administrador.
2. Fazer login.
3. Cadastrar médicos.
4. Cadastrar pacientes.
5. Agendar uma consulta com motivo, sintomas e observações.
6. Ver o dashboard com filtros e cards.
7. Abrir Pacientes e clicar em Histórico.
8. Abrir Agenda do Dia.
9. Alterar status de consultas.

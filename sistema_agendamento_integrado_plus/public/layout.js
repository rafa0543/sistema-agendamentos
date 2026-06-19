const usuarioMenu = usuarioLogado();
const linkUsuarios = isAdmin()
  ? '<a href="usuarios.html">Usuários/Funcionários</a>'
  : '';

const badgePerfil = usuarioMenu
  ? `<span class="user-pill">${escaparHTML(usuarioMenu.usuario)} • ${perfilTexto(usuarioMenu.perfil)}</span>`
  : '';

document.write(`
  <header class="top-header">
    <div>
      <h1>Sistema de Agendamento Médico</h1>
      <p>Controle de pacientes, médicos, funcionários e consultas</p>
    </div>
    ${badgePerfil}
  </header>
  <nav class="top-nav">
    <a href="dashboard.html">Dashboard</a>
    <a href="cadastroPaciente.html">Pacientes</a>
    <a href="cadastroMedico.html">Médicos</a>
    <a href="agendamento.html">Agendamento</a>
    <a href="agenda.html">Agenda do Dia</a>
    ${linkUsuarios}
    <button onclick="sairSistema()">Sair</button>
  </nav>
`);

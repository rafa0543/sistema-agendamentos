const API_URL = 'http://localhost:3000';

function sessaoAtual() {
  const dados = localStorage.getItem('sessaoUsuario');
  if (!dados) return null;

  try {
    return JSON.parse(dados);
  } catch {
    localStorage.removeItem('sessaoUsuario');
    return null;
  }
}

function usuarioLogado() {
  return sessaoAtual()?.usuario || null;
}

function tokenUsuario() {
  return sessaoAtual()?.token || null;
}

function isAdmin() {
  return usuarioLogado()?.perfil === 'admin';
}

function perfilTexto(perfil) {
  return perfil === 'admin' ? 'Administrador' : 'Funcionário';
}

function salvarSessao(token, usuario) {
  localStorage.setItem('sessaoUsuario', JSON.stringify({ token, usuario }));
}

function protegerPagina() {
  if (!usuarioLogado() || !tokenUsuario()) {
    window.location.href = 'index.html';
  }
}

function protegerAdmin() {
  protegerPagina();
  if (!isAdmin()) {
    mostrarMensagem('Acesso restrito ao administrador.', 'erro');
    setTimeout(() => window.location.href = 'dashboard.html', 800);
  }
}

async function sairSistema() {
  try {
    if (tokenUsuario()) {
      await apiFetch('/logout', { method: 'POST' });
    }
  } catch {
    // Mesmo se o logout falhar no servidor, limpa a sessão local.
  }

  localStorage.removeItem('sessaoUsuario');
  localStorage.removeItem('usuarioLogado');
  window.location.href = 'index.html';
}

async function apiFetch(endpoint, options = {}) {
  const headers = {
    ...(options.headers || {})
  };

  if (tokenUsuario()) {
    headers.Authorization = `Bearer ${tokenUsuario()}`;
  }

  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers
  });

  if (res.status === 401) {
    localStorage.removeItem('sessaoUsuario');
    localStorage.removeItem('usuarioLogado');
    if (!window.location.pathname.endsWith('/index.html')) {
      mostrarMensagem('Sua sessão expirou ou o servidor foi reiniciado. Faça login novamente.', 'erro');
      setTimeout(() => window.location.href = 'index.html', 1000);
    }
  }

  return res;
}

function formatarDataHora(dataHora) {
  if (!dataHora) return '-';
  return new Date(String(dataHora).replace(' ', 'T')).toLocaleString('pt-BR');
}

function formatarHorario(dataHora) {
  if (!dataHora) return '-';
  return new Date(String(dataHora).replace(' ', 'T')).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatarData(data) {
  if (!data) return '-';
  return new Date(String(data) + 'T00:00:00').toLocaleDateString('pt-BR');
}

function formatarCPF(cpf) {
  const limpo = String(cpf || '').replace(/\D/g, '');
  if (limpo.length !== 11) return cpf || '-';
  return limpo.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function hojeISO() {
  return new Date().toISOString().slice(0, 10);
}

async function lerResposta(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Erro na operação.');
  }
  return data;
}

function escaparHTML(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function textoOuTraco(valor) {
  const texto = String(valor ?? '').trim();
  return texto ? escaparHTML(texto) : '-';
}

function statusClasse(status) {
  const mapa = {
    Agendada: 'agendada',
    Realizada: 'realizada',
    Cancelada: 'cancelada',
    Faltou: 'faltou'
  };
  return mapa[status] || 'agendada';
}

function statusBadge(status) {
  const s = status || 'Agendada';
  return `<span class="status-badge ${statusClasse(s)}">${escaparHTML(s)}</span>`;
}

function criarToastContainer() {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  return container;
}

function mostrarMensagem(texto, tipo = 'info', tempo = 3200) {
  const container = criarToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast ${tipo}`;
  toast.innerHTML = `
    <strong>${tipo === 'erro' ? 'Atenção' : tipo === 'sucesso' ? 'Sucesso' : 'Aviso'}</strong>
    <span>${escaparHTML(texto)}</span>
  `;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('saindo');
    setTimeout(() => toast.remove(), 260);
  }, tempo);
}

function criarConfirmacao() {
  let modal = document.getElementById('confirmModal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'confirmModal';
  modal.className = 'confirm-backdrop hidden';
  modal.innerHTML = `
    <div class="confirm-card">
      <h3 id="confirmTitulo">Confirmar ação</h3>
      <p id="confirmTexto"></p>
      <div class="confirm-actions">
        <button type="button" class="btn-secondary" id="confirmCancelar">Cancelar</button>
        <button type="button" class="btn-danger" id="confirmOk">Confirmar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  return modal;
}

function confirmarAcao(texto, titulo = 'Confirmar ação') {
  const modal = criarConfirmacao();
  document.getElementById('confirmTitulo').textContent = titulo;
  document.getElementById('confirmTexto').textContent = texto;
  modal.classList.remove('hidden');

  return new Promise(resolve => {
    const ok = document.getElementById('confirmOk');
    const cancelar = document.getElementById('confirmCancelar');

    function finalizar(valor) {
      modal.classList.add('hidden');
      ok.onclick = null;
      cancelar.onclick = null;
      resolve(valor);
    }

    ok.onclick = () => finalizar(true);
    cancelar.onclick = () => finalizar(false);
    modal.onclick = e => {
      if (e.target === modal) finalizar(false);
    };
  });
}

function consultaCardHTML(consulta, opcoes = {}) {
  const mostrarAcoes = opcoes.acoes !== false;
  const mostrarHorarioGrande = opcoes.horarioGrande === true;
  const status = consulta.status || 'Agendada';
  const sintomas = consulta.sintomas ? escaparHTML(consulta.sintomas) : 'Não informado';
  const observacoes = consulta.observacoes ? escaparHTML(consulta.observacoes) : 'Sem observações';
  const motivo = consulta.motivo ? escaparHTML(consulta.motivo) : 'Não informado';

  return `
    <article class="consulta-card ${statusClasse(status)}">
      ${mostrarHorarioGrande ? `<div class="agenda-hora">${formatarHorario(consulta.data_hora)}</div>` : ''}
      <div class="consulta-main">
        <div class="consulta-topline">
          <div>
            <h4>${escaparHTML(consulta.paciente_nome)}</h4>
            <p>${escaparHTML(consulta.medico_nome)} • ${textoOuTraco(consulta.medico_especialidade)}</p>
          </div>
          ${statusBadge(status)}
        </div>

        <div class="consulta-meta">
          <span><strong>Data:</strong> ${formatarDataHora(consulta.data_hora)}</span>
          <span><strong>Motivo:</strong> ${motivo}</span>
          <span><strong>Sintomas:</strong> ${sintomas}</span>
          <span><strong>Observações:</strong> ${observacoes}</span>
        </div>
      </div>

      ${mostrarAcoes ? `
        <div class="consulta-actions">
          <button class="btn-small" onclick="alterarStatusConsulta(${consulta.id}, 'Realizada')">Realizada</button>
          <button class="btn-small btn-warning" onclick="alterarStatusConsulta(${consulta.id}, 'Faltou')">Faltou</button>
          <button class="btn-small btn-danger" onclick="alterarStatusConsulta(${consulta.id}, 'Cancelada')">Cancelar</button>
        </div>
      ` : ''}
    </article>
  `;
}

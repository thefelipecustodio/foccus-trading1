/* ==========================================================================
   CONFIGURAÇÃO DO SUPABASE (Substitua pelos dados do seu projeto)
   Painel Supabase > Project Settings > API
   ========================================================================== */
const SUPABASE_URL = 'https://sxfuqpzpvnwpjwletibj.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_IqSe9K_UO2EweARfaUOJxA_2PXeOlL3';

const supabaseConfigured = (
  typeof window.supabase !== 'undefined' &&
  SUPABASE_URL &&
  SUPABASE_URL.indexOf('SEU-PROJETO') === -1 &&
  SUPABASE_ANON_KEY &&
  SUPABASE_ANON_KEY.indexOf('SUA-CHAVE') === -1
);

const sbClient = supabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

/* ---------- state ---------- */
let currentUser = null;
let realtimeChannel = null;
let mode = 'local';
let days = {};
const state = {
  tab:'hoje',
  selectedDate: todayStr(),
  tradeFormOpen:false,
  editTrade:null,
  calMonth: todayStr().slice(0,7),
  calSel: todayStr(),
  estudoFormOpen:false,
  chartPeriod:'30',
  chartMode:'acumulado',
  notice:'',
  loading:true,
  planEditing:false,
  calcOpen:false,
  evoView:'resumo',
  coachPeriod:'semana',
  coachText:'',
  collapsed:{}
};

/* ---------- utils ---------- */
function todayStr(d){
  d = d || new Date();
  const tz = d.getTimezoneOffset()*60000;
  return new Date(d - tz).toISOString().slice(0,10);
}
function fmtDateBR(dateStr){
  const [y,m,dd] = dateStr.split('-');
  return dd+'/'+m+'/'+y;
}
function fmtHeaderDate(){
  try{
    const s = new Intl.DateTimeFormat('pt-BR',{weekday:'long', day:'numeric', month:'long', year:'numeric'}).format(new Date());
    return s.charAt(0).toUpperCase() + s.slice(1);
  }catch(e){ return ''; }
}
function fmtBRL(n){
  n = Number(n)||0;
  return n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
}
function fmtHoras(n){
  n = Number(n)||0;
  return n.toLocaleString('pt-BR',{maximumFractionDigits:1}) + 'h';
}
function fmtPts(n){
  n = Number(n)||0;
  return (n>0?'+':'') + n.toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' pts';
}
function hasVal(v){ return v!=null && v!==''; }
function normAtivo(a){
  a = String(a||'').trim().toUpperCase();
  if(a.indexOf('WIN')===0) return 'WIN';
  if(a.indexOf('WDO')===0) return 'WDO';
  return a || '—';
}
function val(id){
  const el = document.getElementById(id);
  return el ? el.value : '';
}
function num(id){
  const v = val(id);
  return v === '' ? null : parseFloat(v);
}
function esc(s){
  return (s==null?'':String(s)).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
let toastTimer = null;
function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 2400);
}

/* ==========================================================================
   STORAGE ADAPTER & SUPABASE SYNC (dias_operacionais + configuracoes_usuario)
   ========================================================================== */
function loadLocal(){
  try{
    const raw = localStorage.getItem('foccus_days');
    days = raw ? JSON.parse(raw) : {};
  }catch(e){ days = {}; }
}
function saveLocal(){
  try{ localStorage.setItem('foccus_days', JSON.stringify(days)); }catch(e){}
}

function dayToRow(date, d){
  const trades = Array.isArray(d.trades) ? d.trades : [];
  const net = trades.reduce(function(a, t){ return a + tNet(t); }, 0);
  const stop = stopDiario();
  return {
    user_id: currentUser.id,
    data_referencia: date,
    operacoes: trades,
    rotina_concluida: {
      checklist: d.checklist || {},
      rotina: d.rotina || {},
      estudos: Array.isArray(d.estudos) ? d.estudos : [],
      eventos: Array.isArray(d.eventos) ? d.eventos : []
    },
    diario_emocional: d.diario || '',
    humor_pre_mercado: (d.rotina && d.rotina.humor != null) ? String(d.rotina.humor) : '',
    resultado_dia: Math.round(net * 100) / 100,
    disciplina_respeitada: !(trades.length > 0 && net < 0 && -net >= stop)
  };
}

function rowToDay(row){
  const rc = (row && row.rotina_concluida && typeof row.rotina_concluida === 'object') ? row.rotina_concluida : {};
  const rotina = Object.assign({}, rc.rotina || {});
  if(row.humor_pre_mercado && rotina.humor == null){
    const h = parseInt(row.humor_pre_mercado, 10);
    if(!isNaN(h)) rotina.humor = h;
  }
  return {
    date: row.data_referencia,
    rotina: rotina,
    diario: row.diario_emocional || '',
    trades: Array.isArray(row.operacoes) ? row.operacoes : [],
    estudos: Array.isArray(rc.estudos) ? rc.estudos : [],
    eventos: Array.isArray(rc.eventos) ? rc.eventos : [],
    checklist: rc.checklist || {},
    updatedAt: row.updated_at || new Date().toISOString()
  };
}

const StorageAdapter = {
  async getConfiguracoes(){
    if(!sbClient || !currentUser) return getCfg();
    const { data, error } = await sbClient
      .from('configuracoes_usuario')
      .select('*')
      .eq('user_id', currentUser.id)
      .maybeSingle();

    if(error){
      console.warn('Erro ao carregar configuracoes_usuario:', error.message);
      return getCfg();
    }
    if(data){
      const prefs = (data.preferencias && typeof data.preferencias === 'object') ? data.preferencias : {};
      const merged = Object.assign({}, getCfg(), prefs);
      if(Number(data.capital_inicial) > 0 && merged.capital == null) merged.capital = Number(data.capital_inicial);
      if(Number(data.limite_perda_diaria) > 0 && merged.stopDiario == null) merged.stopDiario = Number(data.limite_perda_diaria);
      try{ localStorage.setItem(CFG_KEY, JSON.stringify(merged)); }catch(e){}
      return merged;
    }
    return getCfg();
  },

  async salvarConfiguracoes(cfgObj){
    try{ localStorage.setItem(CFG_KEY, JSON.stringify(cfgObj)); }catch(e){}
    if(!sbClient || !currentUser || mode !== 'db') return;

    const payload = {
      user_id: currentUser.id,
      capital_inicial: (typeof cfgObj.capital === 'number' && cfgObj.capital > 0) ? cfgObj.capital : 0,
      limite_perda_diaria: (typeof cfgObj.stopDiario === 'number' && cfgObj.stopDiario > 0) ? cfgObj.stopDiario : STOP_PADRAO,
      preferencias: cfgObj
    };
    const { error } = await sbClient
      .from('configuracoes_usuario')
      .upsert(payload, { onConflict: 'user_id' });

    if(error) console.error('Erro ao salvar configuracoes_usuario:', error.message);
  },

  async listarTodosDias(){
    if(!sbClient || !currentUser) return {};
    const { data, error } = await sbClient
      .from('dias_operacionais')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('data_referencia', { ascending: true });

    if(error) throw error;
    const map = {};
    (data || []).forEach(function(row){
      if(row && row.data_referencia){
        map[row.data_referencia] = rowToDay(row);
      }
    });
    return map;
  },

  async salvarDiaOperacional(date, data){
    if(!sbClient || !currentUser || mode !== 'db') return;
    const row = dayToRow(date, data);
    const { error } = await sbClient
      .from('dias_operacionais')
      .upsert(row, { onConflict: 'user_id,data_referencia' });

    if(error) throw error;
  },

  async salvarLoteDias(daysMap){
    if(!sbClient || !currentUser || mode !== 'db') return;
    const keys = Object.keys(daysMap);
    if(!keys.length) return;
    const rows = keys.map(function(k){ return dayToRow(k, daysMap[k]); });
    const { error } = await sbClient
      .from('dias_operacionais')
      .upsert(rows, { onConflict: 'user_id,data_referencia' });

    if(error) throw error;
  }
};
window.StorageAdapter = StorageAdapter;


const SYNC_QUEUE_KEY = 'foccus_sync_queue';
const LAST_SYNC_KEY = 'foccus_last_sync';
function getSyncQueue(){
  try{ return JSON.parse(localStorage.getItem(SYNC_QUEUE_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function setSyncQueue(queue){
  try{ localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue)); }catch(e){}
}
function syncStatusText(){
  const pending = Object.keys(getSyncQueue()).length;
  if(mode !== 'db') return 'Armazenamento local ativo';
  if(!navigator.onLine) return pending ? 'Sem conexão · ' + pending + ' pendente(s)' : 'Sem conexão';
  if(pending) return 'Sincronizando · ' + pending + ' pendente(s)';
  const last = localStorage.getItem(LAST_SYNC_KEY);
  if(last){
    const time = new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'}).format(new Date(last));
    return 'Nuvem sincronizada às ' + time;
  }
  return 'Nuvem sincronizada';
}
async function flushSyncQueue(){
  if(mode !== 'db' || !sbClient || !currentUser || !navigator.onLine) return;
  const queue = getSyncQueue();
  const dates = Object.keys(queue);
  if(!dates.length) return;
  for(const date of dates){
    try{
      const item = queue[date];
      const { data: cloud } = await sbClient.from('dias_operacionais')
        .select('updated_at').eq('user_id', currentUser.id).eq('data_referencia', date).maybeSingle();
      if(cloud && cloud.updated_at && item.queuedAt && new Date(cloud.updated_at) > new Date(item.queuedAt)){
        try{ localStorage.setItem('foccus_sync_conflict_' + date, JSON.stringify(item.data)); }catch(e){}
        delete queue[date];
        showToast('Conflito de sincronização em ' + fmtDateBR(date) + ': mantida a versão mais recente da nuvem e guardada cópia local.');
        continue;
      }
      await StorageAdapter.salvarDiaOperacional(date, item.data);
      delete queue[date];
    }catch(e){
      console.error('Erro ao enviar fila de sincronização:', e);
      break;
    }
  }
  setSyncQueue(queue);
  if(!Object.keys(queue).length){
    try{ localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString()); }catch(e){}
  }
  render();
}
window.addEventListener('online', function(){ flushSyncQueue(); render(); });
window.addEventListener('offline', function(){ render(); });
setInterval(function(){ flushSyncQueue(); }, 60000);
async function persistDay(date, data, options){
  const shouldRender = !options || options.render !== false;
  days[date] = data;
  saveLocal();
  if(shouldRender) render();

  if(mode === 'db' && sbClient && currentUser){
    if(!navigator.onLine){
      const queue = getSyncQueue();
      queue[date] = {data: data, queuedAt: new Date().toISOString()};
      setSyncQueue(queue);
      showToast('Salvo neste aparelho. Sincroniza quando a conexão voltar.');
      if(shouldRender) render();
      return;
    }
    try{
      await StorageAdapter.salvarDiaOperacional(date, data);
      try{ localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString()); }catch(e){}
      if(shouldRender) render();
    }catch(e){
      console.error('Erro ao sincronizar dia:', e);
      const queue = getSyncQueue();
      queue[date] = {data: data, queuedAt: new Date().toISOString()};
      setSyncQueue(queue);
      showToast('Salvo localmente e colocado na fila de sincronização.');
      if(shouldRender) render();
    }
  }
}

function iniciarRealtimeSync(){
  pararRealtimeSync();
  if(!sbClient || !currentUser) return;

  realtimeChannel = sbClient
    .channel('foccus-sync-' + currentUser.id)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'dias_operacionais',
        filter: 'user_id=eq.' + currentUser.id
      },
      function(payload){
        if(payload.eventType === 'DELETE' && payload.old && payload.old.data_referencia){
          delete days[payload.old.data_referencia];
          saveLocal();
          render();
        } else if(payload.new && payload.new.data_referencia){
          const incoming = rowToDay(payload.new);
          const current = days[payload.new.data_referencia] || {};
          const comparable = function(day){
            return JSON.stringify({
              rotina: day.rotina || {}, diario: day.diario || '', trades: day.trades || [],
              estudos: day.estudos || [], eventos: day.eventos || [], checklist: day.checklist || {}
            });
          };
          if(comparable(current) === comparable(incoming)) return;
          days[payload.new.data_referencia] = incoming;
          saveLocal();
          render();
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'configuracoes_usuario',
        filter: 'user_id=eq.' + currentUser.id
      },
      function(payload){
        if(payload.new && payload.new.preferencias){
          if(JSON.stringify(getCfg()) === JSON.stringify(payload.new.preferencias)) return;
          const merged = Object.assign({}, getCfg(), payload.new.preferencias);
          try{ localStorage.setItem(CFG_KEY, JSON.stringify(merged)); }catch(e){}
          applyTheme();
          render();
        }
      }
    )
    .subscribe();
}

function pararRealtimeSync(){
  if(realtimeChannel && sbClient){
    sbClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

/* ==========================================================================
   CONTROLE DA TELA DE AUTENTICAÇÃO (Login / Cadastro / Recuperar Senha)
   ========================================================================== */
function setAuthFeedback(msg, type){
  const el = document.getElementById('auth-feedback');
  if(!el) return;
  if(!msg){
    el.className = 'auth-feedback';
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.className = 'auth-feedback show ' + (type || 'error');
}

function switchAuthView(view){
  setAuthFeedback('');
  ['login', 'register', 'recover', 'new-password'].forEach(function(v){
    const f = document.getElementById('form-' + v);
    if(f) f.classList.toggle('hidden', v !== view);
  });
  const title = document.getElementById('auth-title');
  const sub = document.getElementById('auth-subtitle');
  if(view === 'login'){
    title.textContent = 'Acessar Terminal';
    sub.textContent = 'Sincronize suas operações, rotina e gestão de risco entre computador e celular.';
  } else if(view === 'register'){
    title.textContent = 'Criar Conta';
    sub.textContent = 'Configure seu ambiente operacional na nuvem gratuitamente.';
  } else if(view === 'recover'){
    title.textContent = 'Recuperar Senha';
    sub.textContent = 'Enviaremos um link de redefinição para o seu e-mail.';
  } else if(view === 'new-password'){
    title.textContent = 'Definir Nova Senha';
    sub.textContent = 'Digite sua nova senha de acesso ao terminal.';
  }
}

function showAuthOverlay(view){
  const screen = document.getElementById('auth-screen');
  if(screen) screen.classList.add('open');
  if(view) switchAuthView(view);
}

function hideAuthOverlay(){
  const screen = document.getElementById('auth-screen');
  if(screen) screen.classList.remove('open');
}

async function logoutAccount(){
  pararRealtimeSync();
  if(sbClient){
    await sbClient.auth.signOut();
  }
  currentUser = null;
  mode = 'local';
  days = {};
  showAuthOverlay('login');
  showToast('Sessão encerrada.');
}

function enterOfflineMode(){
  pararRealtimeSync();
  currentUser = null;
  mode = 'local';
  loadLocal();
  state.notice = 'Modo local ativo: seus dados ficam salvos apenas neste dispositivo. Entre na sua conta para sincronizar entre computador e celular.';
  state.loading = false;
  hideAuthOverlay();
  applyTheme();
  render();
}

async function onUserAuthenticated(user){
  currentUser = user;
  mode = 'db';
  state.notice = '';
  state.loading = true;
  hideAuthOverlay();
  render();

  try{
    await StorageAdapter.getConfiguracoes();
    applyTheme();

    const cloudDays = await StorageAdapter.listarTodosDias();
    if(Object.keys(cloudDays).length > 0){
      days = cloudDays;
      saveLocal();
    } else {
      // Se a conta na nuvem está vazia, mas há registros locais neste navegador, sobe automaticamente
      loadLocal();
      if(Object.keys(days).length > 0){
        await StorageAdapter.salvarLoteDias(days);
        showToast('Dados locais sincronizados com sua conta na nuvem.');
      }
    }
    iniciarRealtimeSync();
    await flushSyncQueue();
  }catch(err){
    console.error('Erro ao carregar dados do Supabase:', err);
    loadLocal();
    showToast('Falha ao carregar dados da nuvem. Exibindo cache local.');
  }

  state.loading = false;
  render();
}

function handleAuthLinkError(){
  if(!window.location.hash || window.location.hash.indexOf('error=') === -1) return false;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const error = params.get('error');
  const code = params.get('error_code');
  if(!error && !code) return false;
  showAuthOverlay('recover');
  if(code === 'otp_expired'){
    setAuthFeedback('Este link de acesso expirou ou já foi usado. Informe seu e-mail abaixo para receber um novo link.', 'error');
  } else {
    setAuthFeedback('Não foi possível validar este link de acesso. Informe seu e-mail abaixo para receber um novo link.', 'error');
  }
  try{ history.replaceState(null, '', window.location.pathname + window.location.search); }catch(e){}
  const email = document.getElementById('rec-email');
  if(email) setTimeout(function(){ email.focus(); }, 50);
  return true;
}

function setupPasswordToggles(){
  document.querySelectorAll('[data-password-toggle]').forEach(function(btn){
    btn.addEventListener('click', function(){
      const input = document.getElementById(btn.getAttribute('data-password-toggle'));
      if(!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Mostrar' : 'Ocultar';
      btn.setAttribute('aria-label', showing ? 'Mostrar senha' : 'Ocultar senha');
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      input.focus();
    });
  });
}

function isStrongPassword(password){
  return password.length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password);
}

function setupAuthListeners(){
  setupPasswordToggles();
  document.querySelectorAll('[data-auth-view]').forEach(function(btn){
    btn.addEventListener('click', function(){
      switchAuthView(btn.getAttribute('data-auth-view'));
    });
  });

  const btnOffline = document.getElementById('btn-enter-offline');
  if(btnOffline) btnOffline.addEventListener('click', enterOfflineMode);

  // Login
  document.getElementById('form-login').addEventListener('submit', async function(e){
    e.preventDefault();
    if(!sbClient){
      setAuthFeedback('O acesso na nuvem está indisponível no momento. Você pode usar o modo local abaixo.', 'warn');
      return;
    }
    setAuthFeedback('');
    const btn = document.getElementById('btn-login');
    btn.disabled = true;
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const { error } = await sbClient.auth.signInWithPassword({ email: email, password: password });
    btn.disabled = false;
    if(error){
      setAuthFeedback('E-mail ou senha inválidos. Verifique seus dados e tente novamente.', 'error');
    }
  });

  // Criar conta
  document.getElementById('form-register').addEventListener('submit', async function(e){
    e.preventDefault();
    if(!sbClient){
      setAuthFeedback('A criação de conta está indisponível no momento. Você pode usar o modo local abaixo.', 'warn');
      return;
    }
    setAuthFeedback('');
    const btn = document.getElementById('btn-register');
    btn.disabled = true;
    const nome = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const passwordConfirm = document.getElementById('reg-password-confirm').value;
    if(password !== passwordConfirm){
      btn.disabled = false;
      setAuthFeedback('As senhas não conferem. Verifique e tente novamente.', 'error');
      return;
    }
    if(!isStrongPassword(password)){
      btn.disabled = false;
      setAuthFeedback('Use uma senha com pelo menos 8 caracteres, incluindo letras e números.', 'error');
      return;
    }

    const { data, error } = await sbClient.auth.signUp({
      email: email,
      password: password,
      options: { data: { nome: nome } }
    });
    btn.disabled = false;

    if(error){
      setAuthFeedback('Erro ao criar conta: ' + error.message, 'error');
    } else if(data && data.user && !data.session){
      setAuthFeedback('Conta criada! Verifique seu e-mail para confirmar o cadastro antes de entrar.', 'success');
    }
  });

  // Recuperar senha
  document.getElementById('form-recover').addEventListener('submit', async function(e){
    e.preventDefault();
    if(!sbClient){
      setAuthFeedback('A recuperação de senha está indisponível no momento.', 'warn');
      return;
    }
    setAuthFeedback('');
    const btn = document.getElementById('btn-recover');
    btn.disabled = true;
    const email = document.getElementById('rec-email').value.trim();
    const { error } = await sbClient.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    btn.disabled = false;

    if(error){
      setAuthFeedback('Não foi possível enviar o link: ' + error.message, 'error');
    } else {
      setAuthFeedback('Link enviado! Verifique sua caixa de entrada e spam para redefinir sua senha.', 'success');
    }
  });

  // Nova senha (após clicar no link de recuperação)
  document.getElementById('form-new-password').addEventListener('submit', async function(e){
    e.preventDefault();
    if(!sbClient) return;
    setAuthFeedback('');
    const btn = document.getElementById('btn-new-password');
    btn.disabled = true;
    const password = document.getElementById('new-password').value;
    if(!isStrongPassword(password)){
      btn.disabled = false;
      setAuthFeedback('Use uma senha com pelo menos 8 caracteres, incluindo letras e números.', 'error');
      return;
    }
    const { error } = await sbClient.auth.updateUser({ password: password });
    btn.disabled = false;

    if(error){
      setAuthFeedback('Erro ao atualizar senha: ' + error.message, 'error');
    } else {
      showToast('Senha atualizada com sucesso!');
      hideAuthOverlay();
    }
  });
}

async function initData(){
  setupAuthListeners();
  const hadAuthLinkError = handleAuthLinkError();

  if(!sbClient){
    state.loading = false;
    showAuthOverlay('login');
    setAuthFeedback('O acesso na nuvem está indisponível no momento. Você pode entrar no modo local abaixo.', 'warn');
    render();
    return;
  }

  sbClient.auth.onAuthStateChange(function(event, session){
    if(event === 'PASSWORD_RECOVERY'){
      showAuthOverlay('new-password');
      return;
    }
    if(session && session.user){
      if(!currentUser || currentUser.id !== session.user.id){
        onUserAuthenticated(session.user);
      }
    } else {
      pararRealtimeSync();
      currentUser = null;
      mode = 'local';
      state.loading = false;
      showAuthOverlay('login');
      render();
    }
  });

  const { data } = await sbClient.auth.getSession();
  if(data && data.session && data.session.user){
    await onUserAuthenticated(data.session.user);
  } else {
    state.loading = false;
    if(!hadAuthLinkError) showAuthOverlay('login');
    render();
  }
}

/* ---------- stats ---------- */
function computeStats(){
  const allDays = Object.values(days).sort((a,b)=> a.date.localeCompare(b.date));
  const allTrades = [];
  allDays.forEach(function(d){
    (d.trades||[]).forEach(function(t){ allTrades.push(Object.assign({}, t, {date:d.date})); });
  });
  let cum = 0;
  const series = allTrades.map(function(t){
    cum += tNet(t);
    return {date:t.date, cum:cum};
  });
  const wins = allTrades.filter(function(t){ return tNet(t) > 0; }).length;
  const losses = allTrades.filter(function(t){ return tNet(t) < 0; }).length;
  const total = allTrades.length;
  const winRate = total ? Math.round((wins/total)*100) : 0;
  let streak = null;
  if(total){
    const last = allTrades[allTrades.length-1];
    const sign = tNet(last) > 0 ? 1 : (tNet(last) < 0 ? -1 : 0);
    if(sign !== 0){
      let count = 0;
      for(let i=allTrades.length-1;i>=0;i--){
        const s = tNet(allTrades[i]) > 0 ? 1 : (tNet(allTrades[i]) < 0 ? -1 : 0);
        if(s === sign){ count++; } else { break; }
      }
      streak = {sign:sign, count:count};
    }
  }
  const nets = allTrades.map(tNet);
  const grossWin = nets.filter(function(v){ return v > 0; }).reduce(function(a,v){ return a + v; }, 0);
  const grossLoss = -nets.filter(function(v){ return v < 0; }).reduce(function(a,v){ return a + v; }, 0);
  const avgWin = wins ? grossWin / wins : 0;
  const avgLoss = losses ? grossLoss / losses : 0;
  const expectancy = total ? cum / total : 0;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : null;
  let peak = 0, maxDrawdown = 0;
  series.forEach(function(pt){
    if(pt.cum > peak) peak = pt.cum;
    if(peak - pt.cum > maxDrawdown) maxDrawdown = peak - pt.cum;
  });
  const allEstudos = [];
  allDays.forEach(function(d){
    (d.estudos||[]).forEach(function(e){ allEstudos.push(Object.assign({}, e, {date:d.date})); });
  });
  const horasEstudadas = allEstudos.reduce(function(s,e){ return s + (Number(e.duracao)||0); }, 0);
  const replayCount = allEstudos.filter(function(e){ return e.tipo==='replay'; }).length;

  return { allDays:allDays, allTrades:allTrades, series:series, wins:wins, losses:losses,
    total:total, winRate:winRate, resultadoTotal:cum, streak:streak,
    avgWin:avgWin, avgLoss:avgLoss, expectancy:expectancy, profitFactor:profitFactor, maxDrawdown:maxDrawdown,
    allEstudos:allEstudos, totalEstudos:allEstudos.length, horasEstudadas:horasEstudadas, replayCount:replayCount };
}

function renderWinLossBar(wins, losses){
  const total = wins+losses;
  const winPct = total ? (wins/total)*100 : 0;
  const lossPct = total ? (losses/total)*100 : 0;
  return '<div class="bar-track"><div class="bar-fill-win" style="width:'+winPct+'%"></div>'
    + '<div class="bar-fill-loss" style="width:'+lossPct+'%"></div></div>'
    + '<div class="bar-legend"><span><b class="pos">'+wins+'</b> ganhas ('+Math.round(winPct)+'%)</span><span><b class="neg">'+losses+'</b> perdidas ('+Math.round(lossPct)+'%)</span></div>';
}

/* ---------- Navigation & Shell ---------- */
const NAV_ITEMS = [
  ['hoje', 'Home', 'Painel operacional, pregão e risco', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>'],
  ['trades', 'Operações', 'Histórico completo de execuções', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>'],
  ['calendario', 'Calendário', 'Mapa de consistência e resultados mensais', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'],
  ['estudos', 'Estudos', 'Sessões de estudo, revisão e cronômetro', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>'],
  ['diario', 'Diário', 'Anotações emocionais e planos de pregão', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'],
  ['evolucao', 'Evolução', 'Estatísticas avançadas e gráfico', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>'],
  ['configuracoes', 'Configurações', 'Capital, risco, backup e importações', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>']
];

function brandWordmarkHtml(){
  return '<div class="brand-wm" role="img" aria-label="FOCCUS TRADING">'
    + '<span class="lens">F</span>'
    + '<span class="word"><span class="wf">FOCCUS</span><span class="wt">TRADING</span></span>'
    + '</div>';
}

function clockText(){
  try{
    return new Intl.DateTimeFormat('pt-BR',{
      timeZone:'America/Sao_Paulo',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false
    }).format(new Date());
  }catch(e){ return ''; }
}

const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#e8892b" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2" fill="#e8892b"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="#d9a441"/></svg>';

function renderSidebar(){
  const dark = currentTheme() === 'dark';
  const infoOn = getCfg().mostrarInfo !== false;
  const userFooter = (mode === 'db' && currentUser)
    ? '<div class="sb-user-row"><span class="sb-user-email" title="'+esc(currentUser.email)+'">'+esc(currentUser.email)+'</span>'
      + '<button type="button" class="btn-logout-sm" onclick="logoutAccount()">Sair</button></div>'
    : '<div class="sb-user-row"><span class="sb-user-email">Sem conta conectada</span>'
      + '<button type="button" class="btn-logout-sm" onclick="showAuthOverlay(\'login\')">Entrar</button></div>';

  return '<aside class="sidebar" aria-label="Navegação principal">'
    + '<div class="sb-brand">' + brandWordmarkHtml() + '<div class="sb-sub">Workstation · B3 &amp; FX</div></div>'
    + '<nav class="sb-nav">'
    + NAV_ITEMS.map(function(tb){
        return '<button class="'+(state.tab===tb[0]?'active':'')+'" onclick="setTab(\''+tb[0]+'\')">'
          + tb[3] + '<span>' + tb[1] + '</span></button>';
      }).join('')
    + '</nav>'
    + '<div class="sb-footer">'
    + '<div class="sb-ctrl"><span>Tema '+(dark?'escuro':'claro')+'</span>'
    + '<button class="theme-switch'+(dark?' is-dark':'')+'" role="switch" aria-checked="'+(dark?'true':'false')+'" aria-label="Alternar tema" onclick="toggleTheme()"><span class="knob">'+(dark?MOON_ICON:SUN_ICON)+'</span></button></div>'
    + '<div class="sb-ctrl"><span>Data e relógio</span>'
    + '<button class="theme-switch info-switch'+(infoOn?' is-on':'')+'" role="switch" aria-checked="'+(infoOn?'true':'false')+'" aria-label="Mostrar ou ocultar data e relógio" onclick="toggleInfo()"><span class="knob"></span></button></div>'
    + '<div id="appUpdateField" class="app-update-field hidden"></div>'
    + '<div class="sb-status"><span class="sb-dot" style="'+(mode==='db'?'':'background:var(--gold);box-shadow:none;')+'"></span><span>'+esc(syncStatusText())+'</span></div>'
    + userFooter
    + '</div></aside>';
}

function renderTopbar(){
  const curTab = NAV_ITEMS.find(function(x){ return x[0] === state.tab; }) || NAV_ITEMS[0];
  const mostrar = getCfg().mostrarInfo !== false;
  const todayTrades = (days[todayStr()] && days[todayStr()].trades) || [];
  const todayResult = todayTrades.reduce(function(s,tr){ return s + (tNet(tr)); }, 0);
  const cls = todayTrades.length ? (todayResult>0?'pos':(todayResult<0?'neg':'neu')) : 'neu';

  const metaHtml = mostrar
    ? '<div class="tb-meta"><span class="head-date">'+esc(fmtHeaderDate())+'</span>'
      + '<span class="clock-badge"><span id="hdrClock">'+esc(clockText())+'</span><small>BRT</small></span></div>'
    : '';

  const pnlHtml = '<div class="pnl-pill"><span class="lbl">Hoje</span>'
    + '<span class="val '+cls+'">'+(todayTrades.length ? signedBRL(todayResult) : 'R$ 0,00')+'</span></div>';

  return '<header class="topbar">'
    + '<div class="tb-left">'
    + '<div class="tb-mobile-brand">' + brandWordmarkHtml() + '</div>'
    + '<div class="tb-title-group"><div class="tb-title">'+esc(curTab[1])+'</div><div class="tb-subtitle">'+esc(curTab[2])+'</div></div>'
    + '</div>'
    + '<div class="tb-right">'
    + metaHtml
    + pnlHtml
    + '<button class="menu-btn" aria-label="Abrir menu" aria-expanded="'+(state.menuOpen?'true':'false')+'" onclick="toggleMenu()">☰</button>'
    + '</div></header>';
}

function toggleInfo(){
  setCfg({mostrarInfo: getCfg().mostrarInfo === false});
  render();
}
function infoRowHtml(){
  const on = getCfg().mostrarInfo !== false;
  return '<div class="theme-row info-row"><span class="theme-lbl">Data e relógio</span>'
    + '<button class="theme-switch info-switch'+(on?' is-on':'')+'" role="switch" aria-checked="'+(on?'true':'false')+'" aria-label="Mostrar ou ocultar data e relógio" onclick="toggleInfo()"><span class="knob"></span></button></div>';
}
function themeRowHtml(){
  const dark = currentTheme() === 'dark';
  return '<div class="theme-row"><span class="theme-lbl">Tema</span>'
    + '<button class="theme-switch'+(dark?' is-dark':'')+'" role="switch" aria-checked="'+(dark?'true':'false')+'" aria-label="Alternar entre tema claro e escuro" onclick="toggleTheme()"><span class="knob">'+(dark?MOON_ICON:SUN_ICON)+'</span></button></div>';
}
function renderMobileNav(){
  if(!state.menuOpen) return '';
  const authBtn = (mode === 'db' && currentUser)
    ? '<div style="padding:12px 14px;border-top:1px solid var(--border);margin-top:6px;">'
      + '<div style="font-size:11.5px;color:var(--text-dim);margin-bottom:8px;word-break:break-all;">'+esc(currentUser.email)+'</div>'
      + '<button type="button" class="btn btn-ghost btn-block btn-sm" onclick="toggleMenu(false);logoutAccount()">Sair da conta</button></div>'
    : '<div style="padding:12px 14px;border-top:1px solid var(--border);margin-top:6px;">'
      + '<button type="button" class="btn btn-primary btn-block btn-sm" onclick="toggleMenu(false);showAuthOverlay(\'login\')">Entrar / Sincronizar Nuvem</button></div>';

  return '<div class="menu-scrim" onclick="toggleMenu(false)"></div>'
    + '<nav class="menu-panel" aria-label="Menu">'
    + '<button class="menu-close" onclick="toggleMenu(false)">✕ Fechar</button>'
    + NAV_ITEMS.map(function(tb){
      return '<button class="'+(state.tab===tb[0]?'active':'')+'" onclick="setTab(\''+tb[0]+'\')">'+tb[1]+'</button>';
    }).join('')
    + themeRowHtml()
    + infoRowHtml()
    + authBtn
    + '</nav>';
}
function toggleMenu(force){
  state.menuOpen = (force === undefined) ? !state.menuOpen : !!force;
  render();
}

function isCollapsed(key){ return !!(state.collapsed && state.collapsed[key]); }
function toggleCollapse(key){
  state.collapsed = Object.assign({}, state.collapsed || {});
  state.collapsed[key] = !state.collapsed[key];
  render();
}
function secTitle(key, title){
  const c = isCollapsed(key);
  return '<button class="sec-toggle" aria-expanded="'+(c?'false':'true')+'" onclick="toggleCollapse(\''+key+'\')"><span>'+title+'</span><span class="chev">'+(c?'▸':'▾')+'</span></button>';
}

/* ---------- Status do pregão B3 ---------- */
const B3_GROUPS = [
  { label: 'Ações', members: [
    { tkr: 'PETR4', tkrBg: '#0a6b3a', short: 'PETR4', start: 10*60, end: 17*60 + 55 },
    { tkr: 'ITUB4', tkrBg: '#ec7000', short: 'ITUB4', start: 10*60, end: 17*60 + 55 },
    { tkr: 'VALE3', tkrBg: '#007a4d', short: 'VALE3', start: 10*60, end: 17*60 + 55 }
  ]},
  { label: 'WIN e WDO', members: [
    { flag: '🇧🇷', short: 'WIN', start: 9*60, end: 18*60 + 25 },
    { flag: '🇺🇸', short: 'WDO', start: 9*60, end: 18*60 + 30 }
  ]}
];
const B3_HOLIDAYS = ['2026-01-01','2026-02-16','2026-02-17','2026-04-03','2026-04-21','2026-05-01','2026-06-04','2026-09-07','2026-10-12','2026-11-02','2026-11-15','2026-11-20','2026-12-25','2027-01-01','2027-02-08','2027-02-09','2027-03-26','2027-04-21','2027-05-01','2027-05-27','2027-09-07','2027-10-12','2027-11-02','2027-11-15','2027-11-20','2027-12-25'];
const PT_WD = ['dom','seg','ter','qua','qui','sex','sáb'];
function saoPauloNow(){
  const parts = new Intl.DateTimeFormat('en-US', {timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date());
  const g = function(t){ return parts.find(function(p){ return p.type===t; }).value; };
  return { date: g('year')+'-'+g('month')+'-'+g('day'), wd: g('weekday'), min: parseInt(g('hour'),10)*60 + parseInt(g('minute'),10) };
}
function isB3Day(dateStr, wdShort){
  const wd = wdShort || PT_WD[new Date(dateStr+'T12:00:00Z').getUTCDay()];
  return ['Sat','Sun','sáb','dom'].indexOf(wd) === -1 && B3_HOLIDAYS.indexOf(dateStr) === -1;
}
function hhmm(min){ return String(Math.floor(min/60)).padStart(2,'0') + ':' + String(min%60).padStart(2,'0'); }
function nextSessionOpenDate(dateStr){
  const base = new Date(dateStr+'T12:00:00Z');
  for(let i=1;i<=10;i++){
    const d = new Date(base.getTime() + i*86400000);
    const ds = d.toISOString().slice(0,10);
    if(isB3Day(ds)) return ds;
  }
  return null;
}
function tsBRT(ds, min){ return Date.parse(ds+'T'+hhmm(min)+':00-03:00'); }
function fmtCountdown(ms){
  let sec = Math.max(0, Math.floor(ms/1000));
  const d = Math.floor(sec/86400); sec -= d*86400;
  const h = Math.floor(sec/3600); sec -= h*3600;
  const m = Math.floor(sec/60); sec -= m*60;
  const hms = String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(sec).padStart(2,'0');
  return d > 0 ? (d+'d '+hms) : hms;
}
function sessionStatus(sess, n){
  const biz = isB3Day(n.date, n.wd);
  const open = biz && n.min >= sess.start && n.min < sess.end;
  const nowMs = Date.now();
  let next = '', cdMs = 0;
  if(open){
    cdMs = tsBRT(n.date, sess.end) - nowMs;
  } else if(biz && n.min < sess.start){
    next = 'hoje às ' + hhmm(sess.start);
    cdMs = tsBRT(n.date, sess.start) - nowMs;
  } else {
    const nd = nextSessionOpenDate(n.date);
    if(nd){
      next = PT_WD[new Date(nd+'T12:00:00Z').getUTCDay()] + ', ' + nd.slice(8,10) + '/' + nd.slice(5,7) + ' às ' + hhmm(sess.start);
      cdMs = tsBRT(nd, sess.start) - nowMs;
    } else {
      next = 'em breve';
    }
  }
  return { open: open, next: next, holiday: B3_HOLIDAYS.indexOf(n.date) !== -1, cdMs: Math.max(0, cdMs) };
}
function marketCardHtml(){
  const n = saoPauloNow();
  const rows = B3_GROUPS.map(function(g){
    const st = g.members.map(function(m){ return sessionStatus(m, n); });
    const anyOpen = st.some(function(x){ return x.open; });
    const holiday = st[0].holiday;
    const badges = g.members.map(function(m){
      return m.flag
        ? '<span class="mkt-flag" aria-hidden="true">'+m.flag+'</span>'
        : '<span class="mkt-tkr" style="background:'+m.tkrBg+'">'+m.tkr+'</span>';
    }).join('');
    const title = '<span>' + g.label + ': ' + (anyOpen ? 'aberto' : ('fechado' + (holiday ? ' (feriado)' : ''))) + '</span>';
    const pool = anyOpen ? st.filter(function(x){ return x.open; }) : st;
    let best = pool[0];
    pool.forEach(function(x){ if(x.cdMs < best.cdMs) best = x; });
    const warn = anyOpen && best.cdMs <= 15*60*1000;
    const cdLine = '<div class="mkt-cd'+(warn?' mkt-warn':'')+'">'
      + (best.open ? 'Fecha em ' : 'Abre em ') + fmtCountdown(best.cdMs)
      + (warn ? ' · pregão perto do fechamento' : '') + '</div>';
    const sameHours = g.members.every(function(m){ return m.start === g.members[0].start && m.end === g.members[0].end; });
    let sub;
    if(sameHours){
      const m0 = g.members[0];
      const nextTxt = st[0].open ? '' : (st[0].next || st.map(function(x){ return x.next; }).filter(Boolean)[0]);
      sub = (anyOpen ? ('fecha às ' + hhmm(m0.end)) : ('abre ' + nextTxt)) + ' · pregão ' + hhmm(m0.start) + '–' + hhmm(m0.end);
    } else {
      sub = g.members.map(function(m){ return m.short + ' ' + hhmm(m.start) + '–' + hhmm(m.end); }).join(' · ');
    }
    return '<div class="mkt-row mkt-item"><span class="mkt-light '+(anyOpen?'on':'off')+'" aria-hidden="true"></span>'
      + '<div><div class="mkt-title">'+title+'</div><div class="mkt-tags">'+badges+'</div>'+cdLine+'<div class="mkt-sub">'+sub+'</div></div></div>';
  }).join('');
  return '<section class="block mkt">' + rows
    + '<div class="mkt-hours">Horários de Brasília, conforme a grade da B3 desde 3/11/2026.</div></section>';
}
function refreshMarketCard(){
  const el = document.getElementById('mktCard');
  if(el) el.innerHTML = marketCardHtml();
}
function delBtn(kind, date, id, label){
  const armed = state.pendingDel === (kind+'|'+date+'|'+id);
  return '<button class="del-btn'+(armed?' del-armed':'')+'" title="'+(armed?'Toque de novo para excluir':'Excluir')+'" aria-label="'+(armed?'Confirmar exclusão':label)+'" onclick="delTap(\''+kind+'\',\''+date+'\',\''+id+'\')">'+(armed?'Confirmar':'×')+'</button>';
}
function delTap(kind, date, id){
  const key = kind+'|'+date+'|'+id;
  clearTimeout(state.pendingTimer);
  if(state.pendingDel !== key){
    state.pendingDel = key;
    render();
    state.pendingTimer = setTimeout(function(){
      if(state.pendingDel === key){ state.pendingDel = null; render(); }
    }, 3000);
    return;
  }
  state.pendingDel = null;
  if(kind === 'evento') deleteEventoAction(date, id);
  else if(kind === 'estudo') deleteEstudoAction(date, id);
  else if(kind === 'trade') deleteTradeAction(date, id);
}

const WIN_CONTRATO = 'winz26';
const WDO_CONTRATO = 'wdoz26';
function infoMoneyLinkUrl(slug, contrato){
  const p = todayStr().split('-');
  return 'https://www.infomoney.com.br/mercados/'+slug+'-'+contrato+'-'+p[2]+p[1]+p[0]+'/';
}
function economicCalendarCardHtml(){
  const collapsed = isCollapsed('calendarioEconomico');
  return '<section class="block economic-calendar">'
    + '<div class="economic-calendar-head"><div><h2>' + secTitle('calendarioEconomico','Calendário Econômico') + '</h2>'
    + '<p class="economic-calendar-sub">Brasil e Estados Unidos · relevância média e alta (2 e 3 estrelas), para acompanhar o que pode mexer com WIN e WDO.</p></div>'
    + '<span class="economic-calendar-badge">★★ / ★★★</span></div>'
    + (collapsed ? '' : '<div id="economicCalendarWidget" class="economic-calendar-widget" aria-label="Calendário econômico do Brasil e dos Estados Unidos">'
    + '</div>'
    + '<div class="economic-alerts"><div class="economic-alerts-copy"><b>Alertas de notícias</b>'
    + '<span id="economicAlertsStatus">Avisar 30 e 5 minutos antes dos eventos de 2 e 3 estrelas.</span></div>'
    + '<div class="economic-alerts-actions"><button type="button" class="btn btn-primary" id="btnEconomicAlerts" onclick="toggleEconomicAlerts()">Ativar alertas</button>'
    + '<button type="button" class="btn btn-ghost hidden" id="btnEconomicAlertsTest" onclick="testEconomicAlerts()">Testar</button></div></div>'
    + '<div class="row2" style="margin-top:12px">'
    + '<div class="field"><label>Relevância</label><select id="alertMinImportance"><option value="0">2 e 3 estrelas</option><option value="1">Somente 3 estrelas</option></select></div>'
    + '<div class="field"><label>Países</label><select id="alertCountries"><option value="BR,US">Brasil e EUA</option><option value="BR">Somente Brasil</option><option value="US">Somente EUA</option></select></div>'
    + '<div class="field"><label>Antecedência</label><select id="alertLeads"><option value="30,5">30 e 5 minutos</option><option value="30">Somente 30 minutos</option><option value="5">Somente 5 minutos</option></select></div>'
    + '<div class="field"><label>Resumo às 8h</label><select id="alertDailySummary"><option value="0">Não enviar</option><option value="1">Enviar resumo do dia</option></select></div>'
    + '</div><button type="button" class="btn btn-ghost btn-sm" onclick="saveEconomicAlertPreferences()">Salvar preferências</button>'
    + '<div class="economic-calendar-source">Calendário fornecido pelo <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">TradingView</a>. Confira o horário e a divulgação antes de operar.</div>')
    + '</section>';
}
let economicCalendarNode = null;
let economicCalendarTheme = null;
function initEconomicCalendar(){
  const host = document.getElementById('economicCalendarWidget');
  if(!host) return;
  if(economicCalendarNode && economicCalendarTheme === currentTheme()){
    host.replaceWith(economicCalendarNode);
    return;
  }
  economicCalendarNode = host;
  economicCalendarTheme = currentTheme();
  host.dataset.loaded = '1';
  host.innerHTML = '<div class="tradingview-widget-container"><div class="tradingview-widget-container__widget"></div></div>';
  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-events.js';
  script.async = true;
  script.textContent = JSON.stringify({
    colorTheme: currentTheme(),
    isTransparent: true,
    width: '100%',
    height: '100%',
    locale: 'br',
    importanceFilter: '0,1',
    countryFilter: 'br,us'
  });
  script.onerror = function(){
    host.innerHTML = '<div class="economic-calendar-loading">Não foi possível carregar o calendário agora. Verifique sua conexão e atualize a página.</div>';
  };
  host.querySelector('.tradingview-widget-container').appendChild(script);
}

let nextEconomicEventCache = null;
async function loadNextEconomicEvent(){
  const el = document.getElementById('nextEvent');
  if(!el) return;
  if(nextEconomicEventCache && Date.now() - nextEconomicEventCache.at < 5*60*1000){
    el.innerHTML = nextEconomicEventCache.html;
    return;
  }
  try{
    const response = await fetch(economicAlertsEndpoint('health'), {headers:{apikey:SUPABASE_ANON_KEY}});
    const data = await response.json();
    const event = (data.upcoming || [])[0];
    if(!event){ el.innerHTML = '<div><b>Próxima notícia relevante</b><span>Nenhum evento próximo encontrado.</span></div><strong>★★ / ★★★</strong>'; return; }
    const date = new Date(event.date);
    const minutes = Math.max(0, Math.round((date - new Date()) / 60000));
    const when = minutes < 60 ? 'em ' + minutes + ' min' : 'em ' + Math.floor(minutes/60) + 'h' + String(minutes%60).padStart(2,'0');
    const time = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
    const country = event.country === 'BR' ? 'Brasil' : (event.country === 'US' ? 'EUA' : event.country);
    el.innerHTML = '<div><b>' + esc(event.title || 'Evento econômico') + '</b><span>' + esc(country) + ' · ' + esc(time) + '</span></div><strong>' + esc(when) + '</strong>';
    nextEconomicEventCache = {at: Date.now(), html: el.innerHTML};
  }catch(e){
    el.innerHTML = '<div><b>Próxima notícia relevante</b><span>Não foi possível carregar agora.</span></div><strong>★★ / ★★★</strong>';
  }
}
function economicAlertsEndpoint(action){
  return SUPABASE_URL + '/functions/v1/economic-alerts?action=' + encodeURIComponent(action);
}
function urlBase64ToUint8Array(base64String){
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for(let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}
async function refreshEconomicAlertsStatus(){
  const status = document.getElementById('economicAlertsStatus');
  const button = document.getElementById('btnEconomicAlerts');
  const testButton = document.getElementById('btnEconomicAlertsTest');
  if(!status || !button) return;
  if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)){
    status.textContent = 'Este navegador não suporta notificações push. Use o aplicativo instalado no Chrome.';
    button.disabled = true;
    return;
  }
  if(!currentUser){
    status.textContent = 'Entre na sua conta para ativar os alertas neste aparelho.';
    button.disabled = true;
    return;
  }
  button.disabled = false;
  if(Notification.permission === 'denied'){
    status.textContent = 'Notificações bloqueadas no navegador. Libere nas configurações do site/aplicativo.';
    button.textContent = 'Alertas bloqueados';
    button.disabled = true;
    return;
  }
  try{
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if(subscription && Notification.permission === 'granted'){
      status.textContent = 'Alertas ativados neste aparelho.';
      if(sbClient){
        const { data: prefs } = await sbClient.from('push_subscriptions')
          .select('min_importance,countries,lead_minutes,daily_summary,quiet_start,quiet_end')
          .eq('endpoint', subscription.endpoint).maybeSingle();
        if(prefs){
          const set = function(id, value){ const el = document.getElementById(id); if(el && value != null) el.value = String(value).slice(0,5) && id.indexOf('Quiet') >= 0 ? String(value).slice(0,5) : value; };
          set('alertMinImportance', prefs.min_importance);
          set('alertCountries', prefs.countries);
          set('alertLeads', prefs.lead_minutes);
          set('alertDailySummary', prefs.daily_summary ? '1' : '0');
          set('alertQuietStart', prefs.quiet_start || '');
          set('alertQuietEnd', prefs.quiet_end || '');
        }
      }
      button.textContent = 'Desativar';
      if(testButton) testButton.classList.remove('hidden');
    } else {
      status.textContent = 'Avisar 30 e 5 minutos antes dos eventos de 2 e 3 estrelas.';
      button.textContent = 'Ativar alertas';
      if(testButton) testButton.classList.add('hidden');
    }
  }catch(e){}
}
async function subscribeEconomicAlertsFresh(registration){
  const keyResponse = await fetch(economicAlertsEndpoint('public-key'), {
    headers: { apikey: SUPABASE_ANON_KEY }
  });
  if(!keyResponse.ok) throw new Error('Não foi possível preparar os alertas.');
  const keyData = await keyResponse.json();
  const existing = await registration.pushManager.getSubscription();
  if(existing) await existing.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
  });
  const json = subscription.toJSON();
  const { error } = await sbClient.from('push_subscriptions').upsert({
    user_id: currentUser.id,
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
    ...economicAlertPreferences(),
    user_agent: navigator.userAgent,
    updated_at: new Date().toISOString()
  }, { onConflict: 'endpoint' });
  if(error) throw error;
  return subscription;
}

function economicAlertPreferences(){
  return {
    min_importance: Number(val('alertMinImportance') || 0),
    countries: val('alertCountries') || 'BR,US',
    lead_minutes: val('alertLeads') || '30,5',
    daily_summary: val('alertDailySummary') === '1',
    quiet_start: val('alertQuietStart') || null,
    quiet_end: val('alertQuietEnd') || null
  };
}
async function saveEconomicAlertPreferences(){
  if(!sbClient || !currentUser){ showToast('Entre na sua conta para salvar as preferências.'); return; }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if(!subscription){ showToast('Ative os alertas primeiro.'); return; }
  const { error } = await sbClient.from('push_subscriptions')
    .update(economicAlertPreferences()).eq('endpoint', subscription.endpoint);
  if(error){ console.error(error); showToast('Não foi possível salvar as preferências.'); return; }
  showToast('Preferências de alertas salvas.');
}
async function toggleEconomicAlerts(){
  const button = document.getElementById('btnEconomicAlerts');
  if(!currentUser || !sbClient){ showToast('Entre na sua conta para ativar os alertas.'); return; }
  if(button && button.disabled) return;
  if(button) button.disabled = true;
  try{
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if(existing && Notification.permission === 'granted'){
      const { data: saved } = await sbClient.from('push_subscriptions')
        .select('id').eq('endpoint', existing.endpoint).maybeSingle();
      if(saved){
        await sbClient.from('push_subscriptions').delete().eq('endpoint', existing.endpoint);
        await existing.unsubscribe();
        showToast('Alertas econômicos desativados neste aparelho.');
        return;
      }
      // Inscrição local órfã/expirada: recria do zero em vez de desativar.
      await subscribeEconomicAlertsFresh(registration);
      showToast('Alertas econômicos reativados neste aparelho.');
      await testEconomicAlerts(true);
      return;
    }
    const permission = await Notification.requestPermission();
    if(permission !== 'granted'){
      showToast('Permissão de notificação não concedida.');
      return;
    }
    await subscribeEconomicAlertsFresh(registration);
    showToast('Alertas econômicos ativados neste aparelho.');
    await testEconomicAlerts(true);
  }catch(error){
    console.error(error);
    showToast('Não foi possível ativar os alertas agora.');
  }finally{
    if(button) button.disabled = false;
    refreshEconomicAlertsStatus();
  }
}
async function testEconomicAlerts(silent, repaired){
  try{
    const { data } = await sbClient.auth.getSession();
    const token = data && data.session ? data.session.access_token : '';
    const response = await fetch(economicAlertsEndpoint('test'), {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }
    });
    const result = await response.json().catch(function(){ return {}; });
    if(!response.ok || !result.sent){
      if(!repaired){
        const registration = await navigator.serviceWorker.ready;
        await subscribeEconomicAlertsFresh(registration);
        return testEconomicAlerts(silent, true);
      }
      throw new Error('test failed');
    }
    if(!silent) showToast('Notificação de teste enviada.');
  }catch(e){
    console.error(e);
    if(!silent) showToast('Não foi possível enviar o teste agora.');
  }finally{
    refreshEconomicAlertsStatus();
  }
}
const STOP_PADRAO = 500;
function stopDiario(){
  const v = Number(getCfg().stopDiario);
  return v > 0 ? v : STOP_PADRAO;
}
function custoContrato(){
  const v = Number(getCfg().custoContrato);
  return v > 0 ? v : 0;
}
function tNet(t){
  return (Number(t.resultado)||0) - custoContrato() * (Number(t.contratos)||0) - (Number(t.taxas)||0);
}
function saveCusto(){
  const v = num('cfgCusto');
  if(!(v >= 0)){ showToast('Informe um custo válido (0 ou mais).'); return; }
  setCfg({custoContrato: v});
  showToast('Custo por contrato atualizado.');
  render();
}
function contratoWin(){ const v = getCfg().winContrato; return v ? v : WIN_CONTRATO; }
function contratoWdo(){ const v = getCfg().wdoContrato; return v ? v : WDO_CONTRATO; }
function wdoLinkHoje(){
  const l = getCfg().wdoLinkDia;
  if(l && l.data === todayStr() && /^https:\/\/www\.infomoney\.com\.br\//.test(l.url)) return l.url;
  return 'https://www.infomoney.com.br/mercados/';
}
function saveWdoLink(){
  const u = val('cfgWdoLink').trim();
  if(u && !/^https:\/\/www\.infomoney\.com\.br\//.test(u)){ showToast('Cole o link completo do InfoMoney.'); return; }
  setCfg({wdoLinkDia: u ? {data: todayStr(), url: u} : null});
  showToast(u ? 'Link do WDO de hoje salvo.' : 'Link do WDO removido.');
  render();
}
function saveContratos(){
  const w = val('cfgWin').trim().toLowerCase();
  const d = val('cfgWdo').trim().toLowerCase();
  if((w && !/^win[fghjkmnquvxz]\d{2}$/.test(w)) || (d && !/^wdo[fghjkmnquvxz]\d{2}$/.test(d))){ showToast('Use o formato winz26 e wdoz26.'); return; }
  setCfg({winContrato: w, wdoContrato: d});
  showToast('Contratos salvos.');
  render();
}
function saveStop(){
  const v = num('cfgStop');
  if(!(v > 0)){ showToast('Informe um STOP maior que zero.'); return; }
  setCfg({stopDiario: v});
  showToast('STOP diário atualizado.');
  render();
}
function stopSquareHtml(date){
  const stop = stopDoDia(date);
  const info = calDayInfo(date);
  const loss = Math.max(0, -info.total);
  const pct = Math.min(100, loss / stop * 100);
  const over = loss >= stop;
  const warn = !over && pct >= 60;
  const col = over ? '#ef4444' : (warn ? '#e8892b' : '#22c55e');
  const C = 2 * Math.PI * 48;
  const off = C * (1 - pct / 100);
  const msg = over ? 'STOP atingido' : ('Faltam ' + fmtBRL(stop - loss));
  return '<section class="block sq">'
    + '<div class="sq-title">STOP do dia</div>'
    + '<div class="ring-wrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.round(pct)+'">'
    + '<svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="48" class="ring-bg"/>'
    + '<circle cx="60" cy="60" r="48" class="ring-fg" style="stroke:'+col+';stroke-dasharray:'+C.toFixed(2)+';stroke-dashoffset:'+off.toFixed(2)+'"/></svg>'
    + '<div class="ring-txt"><b>'+Math.round(pct)+'%</b><span>de '+fmtK(stop,true)+'</span></div></div>'
    + '<div class="sq-foot '+(over ? 'neg' : '')+'" title="Limite do dia: '+fmtBRL(stop)+'">'+msg+'</div>'
    + '</section>';
}
function registroSquareHtml(){
  const d = state.selectedDate;
  const isToday = d === todayStr();
  return '<section class="block sq">'
    + '<div class="sq-title">Registro do dia</div>'
    + '<div class="sq-date">'+esc(weekdayLong(d))+'</div>'
    + '<input type="date" id="selDate" class="sq-input" value="'+d+'" onchange="setDate(this.value)" max="'+todayStr()+'">'
    + (isToday
      ? '<div class="sq-foot">Pregão de hoje</div>'
      : '<button type="button" class="btn btn-ghost btn-sm" onclick="setDate(todayStr())">Voltar para hoje</button>')
    + '</section>';
}
function updatePreview(){
  const el = document.getElementById('tPreview');
  if(!el) return;
  const resEl = document.getElementById('tResultado');
  const manual = !!resEl && resEl.dataset.manual === '1';
  const c = num('tContratos'), p = num('tPontos'), v = num('tValorPonto');
  const computed = [c,p,v].every(function(x){ return x != null && !isNaN(x); }) ? p*c*v : null;
  const r = manual ? num('tResultado') : computed;
  if(r == null || isNaN(r)){
    el.innerHTML = '<div class="tp-hint">Preencha contratos, pontos e valor do ponto para ver a prévia.</div>';
    return;
  }
  const dateEl = document.getElementById('tData');
  const date = (dateEl && dateEl.value) ? dateEl.value : state.selectedDate;
  const info = calDayInfo(date);
  let before = info.total;
  if(state.editTrade && state.editTrade.date === date){
    const orig = info.trades.find(function(t){ return t.id === state.editTrade.id; });
    if(orig) before -= tNet(orig);
  }
  const after = before + r;
  const stop = stopDoDia(date);
  const remaining = stop + Math.min(0, after);
  let status;
  if(remaining <= 0) status = '<span class="neg">⛔ STOP atingido com esta operação</span>';
  else if(remaining <= stop * 0.4) status = '<span class="tp-warn">⚠ Perto do STOP: faltam '+fmtBRL(remaining)+'</span>';
  else status = 'Faltam '+fmtBRL(remaining)+' até o STOP';
  const candidate = {contratos: c, setup: val('tSetup'), seguiuPlano: val('tSeguiuPlano')};
  const risco = num('tRiscoPlanejado');
  const rTxt = risco > 0 ? ' · ' + (r/risco).toLocaleString('pt-BR',{maximumFractionDigits:2}) + 'R' : '';
  const warnings = disciplineWarnings(date, candidate).filter(function(w){ return w.text.indexOf('Checklist') !== 0; });
  el.innerHTML = '<div class="tp-main">Resultado desta operação: <b class="'+sgnCls(r)+'">'+signedBRL(r)+rTxt+'</b></div>'
    + '<div class="tp-sub">Dia após esta operação: <b class="'+sgnCls(after)+'">'+signedBRL(after)+'</b> · '+status+'</div>'
    + warnings.map(function(w){ return '<div class="tp-sub tp-warn">⚠ ' + esc(w.text) + '</div>'; }).join('');
}
const CHECK_ITENS = ['Devocional','Leitura','Oração','Café','Plano do dia escrito'];
const DIARIO_PROMPTS = ['O que fiz bem','O que errei','Emoção do dia','Plano para amanhã'];
function formPatch(){
  const out = {};
  if(document.getElementById('diarioText')) out.diario = val('diarioText');
  if(document.getElementById('horasTrading')){
    out.rotina = {horasTrading: num('horasTrading'), sono: num('sono'), tarefas: val('tarefas')};
  }
  return out;
}
async function quickSave(patch, options){
  const date = state.selectedDate;
  const existing = days[date] || {date:date, rotina:{}, diario:'', trades:[], estudos:[], eventos:[]};
  const form = formPatch();
  const rotina = Object.assign({}, existing.rotina || {}, form.rotina || {}, patch.rotina || {});
  const rest = Object.assign({}, patch);
  delete rest.rotina;
  const base = Object.assign({}, existing, form, rest, {date:date, rotina:rotina, updatedAt:new Date().toISOString()});
  await persistDay(date, base, options);
}
function addPrompt(p){
  const ta = document.getElementById('diarioText');
  if(!ta) return;
  const sep = (ta.value && ta.value.slice(-1) !== '\n') ? '\n' : '';
  ta.value += sep + p + ': ';
  ta.focus();
  ta.selectionStart = ta.selectionEnd = ta.value.length;
}
function cleanChecklist(c){
  const out = {};
  if(!c || typeof c !== 'object') return out;
  Object.keys(c).slice(0, 20).forEach(function(k){ if(/^[0-9]{1,2}$/.test(k) || CHECK_ITENS.indexOf(k) >= 0) out[k] = !!c[k]; });
  return out;
}
function checkDone(c, i){ const k = CHECK_ITENS[i]; return (k in c) ? !!c[k] : !!c[i]; }

function planoDia(date){
  const cfg = getCfg();
  const saved = (((days[date] || {}).rotina || {}).plano) || {};
  const pick = function(key, fallback){ return saved[key] != null && saved[key] !== '' ? saved[key] : fallback; };
  return {
    meta: Number(pick('meta', cfg.metaDiaria)) > 0 ? Number(pick('meta', cfg.metaDiaria)) : null,
    stop: Number(pick('stop', cfg.stopDiario)) > 0 ? Number(pick('stop', cfg.stopDiario)) : STOP_PADRAO,
    maxOps: Number(pick('maxOps', cfg.maxOpsDia)) > 0 ? Number(pick('maxOps', cfg.maxOpsDia)) : null,
    maxContratos: Number(pick('maxContratos', cfg.maxContratos)) > 0 ? Number(pick('maxContratos', cfg.maxContratos)) : null,
    horaParar: String(pick('horaParar', cfg.horaParar) || ''),
    setups: String(pick('setups', cfg.setupsPermitidos) || ''),
    salvoEm: saved.salvoEm || ''
  };
}
function stopDoDia(date){ return planoDia(date).stop; }
function disciplineWarnings(date, candidate){
  const plan = planoDia(date);
  const day = days[date] || {};
  const trades = day.trades || [];
  const info = calDayInfo(date);
  const warnings = [];
  const checklist = day.checklist || {};
  const done = CHECK_ITENS.filter(function(_, i){ return checkDone(checklist, i); }).length;
  if(date === todayStr() && !trades.length && done < CHECK_ITENS.length){
    warnings.push({level:'warn', text:'Checklist pré-trading incompleto: ' + done + '/' + CHECK_ITENS.length + '.'});
  }
  const loss = Math.max(0, -info.total);
  const stopPct = plan.stop ? loss / plan.stop * 100 : 0;
  if(stopPct >= 100) warnings.push({level:'danger', text:'STOP do dia atingido. Encerre o pregão.'});
  else if(stopPct >= 90) warnings.push({level:'danger', text:'Você já usou ' + Math.round(stopPct) + '% do STOP. Faltam ' + fmtBRL(plan.stop - loss) + '.'});
  else if(stopPct >= 70) warnings.push({level:'warn', text:'Você já usou ' + Math.round(stopPct) + '% do STOP. Reduza o risco.'});
  if(plan.meta && info.total >= plan.meta) warnings.push({level:'warn', text:'Meta do dia atingida (' + signedBRL(info.total) + '). Proteja o resultado.'});
  if(plan.maxOps && trades.length >= plan.maxOps) warnings.push({level:'danger', text:'Limite de ' + plan.maxOps + ' operações atingido.'});
  const lastTwo = trades.slice(-2);
  if(lastTwo.length === 2 && lastTwo.every(function(t){ return tNet(t) < 0; })){
    warnings.push({level:'warn', text:'Duas perdas seguidas. Faça uma pausa antes da próxima operação.'});
  }
  if(date === todayStr() && plan.horaParar){
    const now = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
    if(now >= plan.horaParar) warnings.push({level:'danger', text:'Horário de parar atingido (' + plan.horaParar + ').'});
  }
  if(candidate){
    if(plan.maxContratos && Number(candidate.contratos) > plan.maxContratos){
      warnings.push({level:'danger', text:'Contratos acima do plano: máximo ' + plan.maxContratos + '.'});
    }
    const allowed = plan.setups.split(',').map(function(x){ return x.trim().toLowerCase(); }).filter(Boolean);
    if(allowed.length && candidate.setup && allowed.indexOf(String(candidate.setup).trim().toLowerCase()) < 0){
      warnings.push({level:'warn', text:'Setup fora do plano do dia: ' + candidate.setup + '.'});
    }
    if(candidate.seguiuPlano === 'nao'){
      warnings.push({level:'warn', text:'Você marcou que esta operação não seguiu o plano.'});
    }
  }
  return warnings;
}
function disciplineAlertHtml(date){
  const warnings = disciplineWarnings(date);
  if(!warnings.length) return '';
  const danger = warnings.some(function(w){ return w.level === 'danger'; });
  return '<div class="discipline-alert' + (danger ? ' danger' : '') + '" role="alert"><b>'
    + (danger ? '⛔ Disciplina e risco' : '⚠ Disciplina e risco') + '</b>'
    + warnings.map(function(w){ return '<span>' + esc(w.text) + '</span>'; }).join('') + '</div>';
}
function planoDiaHtml(date){
  const plan = planoDia(date);
  const info = calDayInfo(date);
  const chips = [
    plan.meta ? 'Meta <b>' + fmtBRL(plan.meta) + '</b>' : '',
    'STOP <b>' + fmtBRL(plan.stop) + '</b>',
    plan.maxOps ? 'Ops <b>' + info.n + '/' + plan.maxOps + '</b>' : '',
    plan.maxContratos ? 'Máx. <b>' + plan.maxContratos + ' contratos</b>' : '',
    plan.horaParar ? 'Parar <b>' + esc(plan.horaParar) + '</b>' : '',
    plan.setups ? 'Setups <b>' + esc(plan.setups) + '</b>' : ''
  ].filter(Boolean);
  let html = '<section class="block plan-card"><h2 class="sec-h">' + secTitle('planoDia','Plano do dia · disciplina e risco') + '</h2>';
  if(!isCollapsed('planoDia')){
    html += '<div class="plan-summary">' + chips.map(function(c){ return '<span class="plan-chip">' + c + '</span>'; }).join('') + '</div>';
    const editing = state.planEditing || !plan.salvoEm;
    if(!editing){
      html += '<button type="button" class="btn btn-ghost btn-block" onclick="togglePlanEditing(true)">Editar plano</button>';
    } else {
      html += '<div class="row2 clean-grid">'
        + '<div class="field"><label>Meta (R$)</label><input type="number" step="any" min="0" id="planMeta" value="' + (plan.meta || '') + '" placeholder="ex: 300"></div>'
        + '<div class="field"><label>STOP (R$)</label><input type="number" step="any" min="0" id="planStop" value="' + plan.stop + '"></div>'
        + '</div><div class="row3 plan-grid clean-grid">'
        + '<div class="field"><label>Máx. ops</label><input type="number" step="1" min="0" id="planMaxOps" value="' + (plan.maxOps || '') + '" placeholder="ex: 3"></div>'
        + '<div class="field"><label>Máx. contratos</label><input type="number" step="any" min="0" id="planMaxContratos" value="' + (plan.maxContratos || '') + '" placeholder="ex: 2"></div>'
        + '<div class="field"><label>Parar às</label><input type="time" id="planHoraParar" value="' + esc(plan.horaParar) + '"></div>'
        + '</div>'
        + '<div class="field clean-field"><label>Setups permitidos</label><input type="text" id="planSetups" value="' + esc(plan.setups) + '" placeholder="ex: rompimento, pullback"></div>'
        + '<button type="button" class="btn btn-primary btn-block" onclick="savePlanoDia()">Salvar plano do dia</button>'
        + '<div class="hint">Vale para este dia e vira padrão para os próximos. Alertas em 70%, 90% e 100% do STOP.</div>';
    }
    html += '<button type="button" class="risk-calc-toggle" onclick="toggleRiskCalculator()">'
      + '<span>Calculadora de risco e mão</span><span>' + (state.calcOpen ? '▴' : '▾') + '</span></button>';
    if(state.calcOpen){
      html += '<div class="row3 risk-calc-grid clean-grid">'
        + '<div class="field"><label>Ativo</label><select id="calcAtivo" onchange="updateRiskCalculator()"><option value="WIN">WIN</option><option value="WDO">WDO</option></select></div>'
        + '<div class="field"><label>Risco/op. (R$)</label><input type="number" step="any" min="0" id="calcRisco" placeholder="ex: 100" oninput="updateRiskCalculator()"></div>'
        + '<div class="field"><label>STOP (pontos)</label><input type="number" step="any" min="0" id="calcStopPontos" placeholder="ex: 150" oninput="updateRiskCalculator()"></div>'
        + '</div><div class="hint" id="calcResultado">Informe risco e STOP em pontos para sugerir a mão.</div>';
    }
  }
  return html + '</section>';
}
function togglePlanEditing(open){
  state.planEditing = !!open;
  render();
}
function toggleRiskCalculator(){
  state.calcOpen = !state.calcOpen;
  render();
}

function updateRiskCalculator(){
  const el = document.getElementById('calcResultado');
  if(!el) return;
  const ativo = val('calcAtivo') || 'WIN';
  const risco = num('calcRisco');
  const pontos = num('calcStopPontos');
  if(!(risco > 0) || !(pontos > 0)){
    el.textContent = 'Informe risco e STOP em pontos para sugerir a mão.';
    return;
  }
  const valorPonto = ativo === 'WDO' ? 10 : 0.2;
  const riscoContrato = pontos * valorPonto + custoContrato();
  let contratos = Math.floor(risco / riscoContrato);
  const plan = planoDia(state.selectedDate);
  const info = calDayInfo(state.selectedDate);
  const restanteStop = Math.max(0, plan.stop + Math.min(0, info.net));
  const limiteStop = Math.floor(restanteStop / riscoContrato);
  if(plan.maxContratos) contratos = Math.min(contratos, Math.floor(plan.maxContratos));
  contratos = Math.min(contratos, limiteStop);
  el.textContent = contratos > 0
    ? 'Mão sugerida: ' + contratos + ' contrato(s) de ' + ativo + ' · risco estimado ' + fmtBRL(contratos * riscoContrato) + ' · STOP restante ' + fmtBRL(restanteStop) + '.'
    : 'Mão sugerida: 0 contratos. O risco informado não comporta 1 contrato dentro do plano/STOP restante.';
}
async function savePlanoDia(){
  const plan = {
    meta: num('planMeta'), stop: num('planStop'), maxOps: num('planMaxOps'),
    maxContratos: num('planMaxContratos'), horaParar: val('planHoraParar'),
    setups: val('planSetups').trim(), salvoEm: new Date().toISOString()
  };
  if(!(plan.stop > 0)){ showToast('Informe um STOP maior que zero.'); return; }
  setCfg({metaDiaria: plan.meta, stopDiario: plan.stop, maxOpsDia: plan.maxOps,
    maxContratos: plan.maxContratos, horaParar: plan.horaParar, setupsPermitidos: plan.setups});
  const existing = days[state.selectedDate] || {};
  const checklist = Object.assign({}, existing.checklist || {}, {'Plano do dia escrito': true});
  await quickSave({rotina: {plano: plan}, checklist: checklist});
  state.planEditing = false;
  showToast('Plano do dia salvo.');
}

function focusCardHtml(date){
  const d = days[date] || {};
  const c = d.checklist || {};
  const done = CHECK_ITENS.filter(function(_, i){ return checkDone(c, i); }).length;
  const plan = planoDia(date);
  const info = calDayInfo(date);
  const now = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date());
  const messages = [
    'Disciplina primeiro: o plano manda, a emoção obedece.',
    'Proteja o capital. Amanhã também tem pregão.',
    'Só opere o que estiver no plano.',
    'Resultado é consequência de processo bem executado.',
    'Se bateu o limite, encerre. Preservar também é operar bem.'
  ];
  const message = messages[(new Date().getDate() + done) % messages.length];
  return '<section class="block focus-card"><h2>Foco do pregão</h2>'
    + '<div class="focus-clock" id="focusClock">' + now + ' <span>BRT</span></div>'
    + '<div class="focus-message">“' + message + '”</div>'
    + '<div class="plan-summary">'
    + '<span class="plan-chip">Rotina <b>' + done + '/' + CHECK_ITENS.length + '</b></span>'
    + '<span class="plan-chip">Operações <b>' + info.n + (plan.maxOps ? '/' + plan.maxOps : '') + '</b></span>'
    + '<span class="plan-chip">STOP <b>' + fmtBRL(plan.stop) + '</b></span>'
    + (plan.horaParar ? '<span class="plan-chip">Parar <b>' + esc(plan.horaParar) + '</b></span>' : '')
    + '</div></section>';
}

function checklistHtml(date){
  const d = days[date] || {};
  const c = d.checklist || {};
  const n = CHECK_ITENS.length;
  const done = CHECK_ITENS.filter(function(_, i){ return checkDone(c, i); }).length;
  const pct = done / n * 100;
  const title = 'Rotina / Pré-Trading · '+done+'/'+n;
  let html = '<section class="block" id="checklistSection"><h2 class="sec-h" id="checklistTitle">'+secTitle('checklist', title)+'</h2>';
  if(!isCollapsed('checklist')){
    html += '<div class="stop-bar"><div class="stop-fill" id="checklistProgress" style="width:'+pct.toFixed(1)+'%;background:'+(done===n?'var(--green)':'var(--accent)')+'"></div></div>';
    html += CHECK_ITENS.map(function(txt, i){
      return '<button type="button" id="checkItem'+i+'" class="check-item'+(checkDone(c,i)?' on':'')+'" onclick="toggleCheck('+i+')"><span class="check-box">'+(checkDone(c,i)?'✓':'')+'</span><span>'+txt+'</span></button>';
    }).join('');
  }
  return html + '</section>';
}
async function toggleCheck(i){
  const existing = days[state.selectedDate] || {};
  const c = Object.assign({}, existing.checklist || {});
  const novo = !checkDone(c, i);
  delete c[i];
  c[CHECK_ITENS[i]] = novo;
  const button = document.getElementById('checkItem' + i);
  if(button){
    button.classList.toggle('on', novo);
    const box = button.querySelector('.check-box');
    if(box) box.textContent = novo ? '✓' : '';
  }
  const done = CHECK_ITENS.filter(function(_, idx){ return checkDone(c, idx); }).length;
  const progress = document.getElementById('checklistProgress');
  if(progress){
    progress.style.width = (done / CHECK_ITENS.length * 100).toFixed(1) + '%';
    progress.style.background = done === CHECK_ITENS.length ? 'var(--green)' : 'var(--accent)';
  }
  const title = document.getElementById('checklistTitle');
  if(title){
    const label = title.querySelector('span');
    if(label) label.textContent = 'Rotina / Pré-Trading · ' + done + '/' + CHECK_ITENS.length;
  }
  await quickSave({checklist: c}, {render:false});
}
function timerMs(){
  const t = state.estudoTimer;
  return t.acc + (t.running ? Date.now() - t.startedAt : 0);
}
function fmtTimerMs(ms){
  const sec = Math.floor(ms/1000);
  return [Math.floor(sec/3600), Math.floor(sec/60) % 60, sec % 60].map(function(x){ return String(x).padStart(2,'0'); }).join(':');
}
function durValue(){
  const h = state.estudoTimer && state.estudoTimer.hours;
  return h != null ? h.toFixed(2) : '';
}
function timerRowHtml(){
  const t = state.estudoTimer;
  return '<div class="timer-row"><span id="eTimer" class="timer-display">'+fmtTimerMs(timerMs())+'</span>'
    + '<button type="button" class="btn btn-ghost" onclick="toggleTimer()">'+(t.running ? 'Parar' : 'Iniciar cronômetro')+'</button></div>';
}
function toggleTimer(){
  const t = state.estudoTimer;
  if(t.running){
    t.acc += Date.now() - t.startedAt;
    t.running = false;
    t.hours = Math.round(t.acc / 3600000 * 100) / 100;
  } else {
    t.running = true;
    t.startedAt = Date.now();
  }
  render();
}
setInterval(function(){
  const t = state.estudoTimer;
  if(t && t.running){
    const el = document.getElementById('eTimer');
    if(el) el.textContent = fmtTimerMs(timerMs());
  }
}, 1000);
function sequenciaSemStop(s){
  const stop = stopDiario();
  const list = s.allDays.filter(function(d){ return d.trades && d.trades.length; }).slice().reverse();
  let n = 0;
  for(const d of list){
    const tot = d.trades.reduce(function(a, t){ return a + (tNet(t)); }, 0);
    if(tot <= -stop) break;
    n++;
  }
  return n;
}
async function salvarArquivo(filename, data){
  try{
    const blob = (data instanceof Blob) ? data : new Blob([data]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 3000);
    showToast('Cartão gerado.');
  }catch(e){
    console.error(e);
    showToast('Não foi possível salvar o cartão.');
  }
}
function fitText(g, text, maxW, startPx, weight){
  let px = startPx;
  g.font = weight+' '+px+'px system-ui, sans-serif';
  while(g.measureText(text).width > maxW && px > 40){ px -= 6; g.font = weight+' '+px+'px system-ui, sans-serif'; }
  return px;
}
async function exportarCartaoDia(date){
  const info = calDayInfo(date);
  const r = (days[date] && days[date].rotina) || {};
  const stop = stopDiario();
  const loss = Math.max(0, -info.total);
  const stopPct = Math.round(Math.min(100, loss / stop * 100));
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1080;
  const g = canvas.getContext('2d');
  g.fillStyle = '#17130e'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#a67c2e'; g.fillRect(0, 0, 1080, 14);
  g.fillStyle = '#f5efe4'; g.font = '700 56px system-ui, sans-serif'; g.fillText('FOCCUS TRADING', 80, 130);
  g.fillStyle = '#a79c8a'; g.font = '400 36px system-ui, sans-serif'; g.fillText(weekdayLong(date)+', '+fmtDateBR(date), 80, 190);
  const resTxt = info.n ? signedBRL(info.total) : 'Sem operações';
  const col = info.total > 0 ? '#22c55e' : (info.total < 0 ? '#ef4444' : '#a79c8a');
  g.fillStyle = col;
  fitText(g, resTxt, 920, 170, '800');
  g.fillText(resTxt, 80, 460);
  g.fillStyle = '#f5efe4';
  const linhas = [
    info.n + (info.n === 1 ? ' operação' : ' operações'),
    info.wins + (info.wins === 1 ? ' ganha' : ' ganhas') + ' · ' + info.losses + (info.losses === 1 ? ' perdida' : ' perdidas') + ' · ' + (info.n ? Math.round(info.wins / info.n * 100) : 0) + '% de acerto',
    ...(r.humor != null ? ['Humor '+r.humor+'/5'] : []),
    'STOP do dia: '+stopPct+'% usado (limite '+fmtBRL(stop)+')'
  ];
  linhas.forEach(function(t, i){
    g.font = '400 40px system-ui, sans-serif';
    g.fillText(t, 80, 560 + i*80);
  });
  g.fillStyle = '#a79c8a'; g.font = '400 30px system-ui, sans-serif';
  g.fillText('Diário de um trader', 80, 1000);
  const blob = await new Promise(function(res){ canvas.toBlob(res, 'image/png'); });
  if(blob) await salvarArquivo('foccus-dia-'+date+'.png', blob);
}
async function exportarCartaoMes(off){
  const cur = mesResumo(off);
  const prev = mesResumo(off - 1);
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1080;
  const g = canvas.getContext('2d');
  g.fillStyle = '#17130e'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#a67c2e'; g.fillRect(0, 0, 1080, 14);
  g.fillStyle = '#f5efe4'; g.font = '700 56px system-ui, sans-serif'; g.fillText('FOCCUS TRADING', 80, 130);
  g.fillStyle = '#a79c8a'; g.font = '400 36px system-ui, sans-serif'; g.fillText(cur.nome, 80, 190);
  const resTxt = cur.nOps ? signedBRL(cur.net) : 'Sem operações';
  const col = cur.net > 0 ? '#22c55e' : (cur.net < 0 ? '#ef4444' : '#a79c8a');
  g.fillStyle = col;
  fitText(g, resTxt, 920, 170, '800');
  g.fillText(resTxt, 80, 460);
  g.fillStyle = '#f5efe4';
  const linhas = [
    cur.nOps + (cur.nOps === 1 ? ' operação' : ' operações') + ' · ' + cur.diasOp + (cur.diasOp === 1 ? ' dia operado' : ' dias operados'),
    'Taxa de acerto: ' + (cur.rate == null ? '—' : cur.rate + '%'),
    'Dias no STOP: ' + cur.stops,
    prev.nOps ? ('vs. mês anterior: ' + (cur.net - prev.net >= 0 ? '+' : '') + fmtBRL(cur.net - prev.net)) : 'Sem dados do mês anterior'
  ];
  linhas.forEach(function(t, i){
    g.font = '400 40px system-ui, sans-serif';
    g.fillText(t, 80, 560 + i*72);
  });
  const semanas = cur.semanas.filter(function(w){ return w.n > 0; }).slice(0, 5);
  if(semanas.length){
    g.fillStyle = '#a79c8a'; g.font = '400 30px system-ui, sans-serif';
    g.fillText('Semanas', 80, 880);
    const x0 = 80, step = 190;
    semanas.forEach(function(w, i){
      const x = x0 + i * step;
      g.fillStyle = '#a79c8a'; g.font = '400 26px system-ui, sans-serif';
      g.fillText(fmtDateBR(w.ini).slice(0,5) + ' a ' + fmtDateBR(w.fim).slice(0,5), x, 930);
      g.fillStyle = w.net > 0 ? '#22c55e' : (w.net < 0 ? '#ef4444' : '#a79c8a');
      g.font = '700 34px system-ui, sans-serif';
      g.fillText((w.net > 0 ? '+' : '') + fmtBRL(w.net), x, 980);
    });
  }
  g.fillStyle = '#a79c8a'; g.font = '400 30px system-ui, sans-serif';
  g.fillText('Diário de um trader', 80, 1050);
  const blob = await new Promise(function(res){ canvas.toBlob(res, 'image/png'); });
  if(blob) await salvarArquivo('foccus-mes-'+cur.ym+'.png', blob);
}
async function exportarCartaoSemana(off){
  const cur = semanaResumo(off);
  const prev = semanaResumo(off - 1);
  const ini = cur.segunda, fim = addDaysStr(ini, 6);
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1080;
  const g = canvas.getContext('2d');
  g.fillStyle = '#17130e'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#a67c2e'; g.fillRect(0, 0, 1080, 14);
  g.fillStyle = '#f5efe4'; g.font = '700 56px system-ui, sans-serif'; g.fillText('FOCCUS TRADING', 80, 130);
  g.fillStyle = '#a79c8a'; g.font = '400 36px system-ui, sans-serif';
  g.fillText('Semana de ' + fmtDateBR(ini) + ' a ' + fmtDateBR(fim), 80, 190);
  const resTxt = cur.nOps ? signedBRL(cur.net) : 'Sem operações';
  const col = cur.net > 0 ? '#22c55e' : (cur.net < 0 ? '#ef4444' : '#a79c8a');
  g.fillStyle = col;
  fitText(g, resTxt, 920, 170, '800');
  g.fillText(resTxt, 80, 440);
  g.fillStyle = '#f5efe4'; g.font = '400 40px system-ui, sans-serif';
  const dNet = cur.net - prev.net;
  const linhas = [
    cur.nOps + (cur.nOps === 1 ? ' operação' : ' operações') + ' · Taxa de acerto: ' + (cur.rate == null ? '—' : cur.rate + '%'),
    'Dias no STOP: ' + cur.stops,
    prev.nOps ? ('vs. semana anterior: ' + (dNet >= 0 ? '+' : '') + fmtBRL(dNet)) : 'Sem dados da semana anterior'
  ];
  linhas.forEach(function(t, i){ g.fillText(t, 80, 520 + i*64); });
  cur.dias.forEach(function(d, i){
    const y = 730 + i * 42;
    g.fillStyle = '#a79c8a'; g.font = '400 30px system-ui, sans-serif';
    g.fillText(DIAS_SEMANA[i] + ' ' + fmtDateBR(d.date).slice(0,5), 80, y);
    g.fillStyle = '#f5efe4';
    g.fillText(d.n ? (d.n + (d.n === 1 ? ' operação' : ' operações')) + (d.stop ? ' · STOP' : '') : 'sem operações', 280, y);
    if(d.n){
      g.fillStyle = d.net > 0 ? '#22c55e' : (d.net < 0 ? '#ef4444' : '#a79c8a');
      g.font = '700 30px system-ui, sans-serif';
      g.textAlign = 'right';
      g.fillText((d.net > 0 ? '+' : '') + fmtBRL(d.net), 1000, y);
      g.textAlign = 'left';
    }
  });
  g.fillStyle = '#a79c8a'; g.font = '400 30px system-ui, sans-serif';
  g.fillText('Diário de um trader', 80, 1050);
  const blob = await new Promise(function(res){ canvas.toBlob(res, 'image/png'); });
  if(blob) await salvarArquivo('foccus-semana-' + ini + '.png', blob);
}
function backupAvisoHtml(){
  if(mode === 'db') return '';
  if(!Object.keys(days).length) return '';
  let last = null;
  try{ last = localStorage.getItem(BACKUP_KEY); }catch(e){}
  let msg;
  if(!last){
    msg = 'Você ainda não exportou um backup dos seus dados.';
  } else {
    const a = new Date(last + 'T12:00:00Z'), b = new Date(todayStr() + 'T12:00:00Z');
    const dias = Math.round((b - a) / 86400000);
    if(dias < 7) return '';
    msg = 'Seu último backup foi há ' + dias + ' dias.';
  }
  return '<div class="notice">' + msg + ' Os dados ficam salvos neste navegador — exporte uma cópia de segurança periodicamente.'
    + '<div style="margin-top:8px"><button class="btn btn-ghost btn-sm" onclick="exportData()">Exportar backup agora</button></div></div>';
}

function renderHoje(){
  const d = days[state.selectedDate] || {rotina:{}, diario:'', trades:[]};
  const trades = d.trades || [];

  let html = backupAvisoHtml() + disciplineAlertHtml(state.selectedDate);

  /* Top 3-column overview deck */
  html += '<div class="home-top-grid">'
    + '<div id="mktCard">' + marketCardHtml() + '</div>'
    + stopSquareHtml(state.selectedDate)
    + registroSquareHtml()
    + '</div>';

  /* Main 2-column desktop workspace */
  html += '<div class="home-main-grid">';

  /* Left column: Operações + Diário */
  html += '<div>';
  html += '<section class="block"><h2 class="sec-h">'+secTitle('operacoes','Operações de '+fmtDateBR(state.selectedDate)+' ('+trades.length+')')+'</h2>';
  if(!isCollapsed('operacoes')){
    if(trades.length === 0){
      html += '<p class="empty">Nenhuma operação registrada nesse dia.</p>';
    } else {
      trades.forEach(function(t){ html += tradeRow(t, state.selectedDate); });
    }
    if(state.tradeFormOpen){
      html += tradeForm();
    } else {
      html += '<button class="btn btn-primary btn-block" style="margin-top:10px" onclick="toggleTradeForm(true)">+ Nova operação</button>';
    }
  }
  html += '</section>';

  html += '<section class="block"><h2 class="sec-h">'+secTitle('diario','Diário do Pregão')+'</h2>';
  if(!isCollapsed('diario')){
    html += '<div class="chips">'+DIARIO_PROMPTS.map(function(p){ return '<button type="button" class="chip" onclick="addPrompt(\''+p+'\')">+ '+p+'</button>'; }).join('')+'</div>';
    html += '<div class="field"><textarea id="diarioText" placeholder="Como foi o dia? O que você aprendeu, o que sentiu, o que quer lembrar depois.">'+esc(d.diario||'')+'</textarea></div>';
    html += '<button class="btn btn-primary btn-block" onclick="saveDia()">Salvar dia</button>';
  }
  html += '</section>';
  html += focusCardHtml(state.selectedDate);
  html += '</div>';

  /* Right column: Checklist + Mercado Hoje links */
  html += '<div>';
  html += planoDiaHtml(state.selectedDate);
  html += checklistHtml(state.selectedDate);
  html += '</div>';

  html += '</div>';
  html += economicCalendarCardHtml();
  return html;
}

function tradeRow(t, date){
  if(state.editTrade && state.editTrade.id===t.id && state.editTrade.date===date){
    return tradeForm(t, date);
  }
  const r = tNet(t);
  const cls = r>0?'pos':(r<0?'neg':'neu');
  const isVenda = t.direcao === 'venda';
  const dir = isVenda ? 'Venda' : 'Compra';
  const dirCls = isVenda ? 'dir-venda' : 'dir-compra';
  const bits = [];
  if(hasVal(t.contratos)) bits.push(t.contratos + (Number(t.contratos)===1 ? ' contrato' : ' contratos'));
  if(hasVal(t.pontos)) bits.push(fmtPts(t.pontos));
  if(t.setup) bits.push(esc(t.setup));
  if(t.seguiuPlano) bits.push(t.seguiuPlano === 'sim' ? 'seguiu o plano' : 'fora do plano');
  if(t.erro) bits.push(esc(t.erro));
  if(t.emocao) bits.push(esc(t.emocao));
  if(t.hora) bits.push(esc(t.hora));
  if(Number(t.riscoPlanejado) > 0) bits.push((tNet(t)/Number(t.riscoPlanejado)).toLocaleString('pt-BR',{maximumFractionDigits:2}) + 'R');
  if(t.screenshotPath) bits.push('<button type="button" class="link-btn" onclick="openTradeScreenshot(\'' + esc(t.screenshotPath) + '\')">print</button>');
  return '<div class="trade-row">'
    + '<div class="trade-main">'
    + '<div class="trade-head-line"><span class="trade-ativo">'+esc(t.ativo)+'</span><span class="dir-badge '+dirCls+'">'+dir+'</span></div>'
    + '<span class="trade-meta">'+(bits.length ? bits.join(' · ') : 'Sem detalhes adicionais')+'</span></div>'
    + '<div class="trade-right">'
    + '<span class="trade-result '+cls+'">'+ (r>0?'+':'') + fmtBRL(r) + '</span>'
    + '<button class="del-btn" title="Editar" aria-label="Editar operação" onclick="startEditTrade(\''+date+'\',\''+t.id+'\')">✎</button>'
    + delBtn('trade', date, t.id, 'Excluir operação')
    + '</div></div>';
}
function tradeForm(t, date){
  const edit = !!t;
  t = t || {};
  const classe = edit ? tradeClasse(t) : 'WIN';
  const vp = edit ? (hasVal(t.valorPonto) ? t.valorPonto : (classe==='WIN' ? 0.2 : (classe==='WDO' ? 10 : ''))) : 0.2;
  const showAtivo = (classe==='Forex' || classe==='Outro');
  const o = function(v, cur){ return '<option value="'+v+'"'+(String(cur)===String(v)?' selected':'')+'>'+v+'</option>'; };
  const oo = function(v, label, cur){ return '<option value="'+v+'"'+(String(cur)===String(v)?' selected':'')+'>'+label+'</option>'; };
  const iv = function(v){ return hasVal(v) ? esc(v) : ''; };
  const emocoes = ['Confiante','Disciplinado','Neutro','Ansioso','Impulsivo','Frustrado'];
  const wrapStyle = edit
    ? 'margin:12px 0;padding:14px;background:var(--bg-subtle);border:1px solid var(--accent);border-radius:8px'
    : 'margin-top:14px;padding-top:14px;border-top:1px solid var(--border)';
  return '<div style="'+wrapStyle+'">'
    + (edit ? '<div class="field"><label>Data da operação</label><input type="date" id="tData" value="'+esc(date)+'" max="'+todayStr()+'"></div>' : '')
    + '<div class="row2">'
    + '<div class="field"><label>Ativo</label><select id="tClasse" onchange="onClasseChange();updatePreview()">'
    + o('WIN',classe) + o('WDO',classe) + o('Forex',classe) + o('Outro',classe) + '</select></div>'
    + '<div class="field"><label>Direção</label><select id="tDirecao">'
    + oo('compra','Compra',t.direcao||'compra') + oo('venda','Venda',t.direcao||'compra') + '</select></div>'
    + '</div>'
    + '<div class="field" id="tAtivoWrap" style="display:'+(showAtivo?'block':'none')+'"><label>Par / ativo</label><input type="text" id="tAtivo" value="'+(showAtivo?iv(t.ativo):'')+'" placeholder="ex: EURUSD"></div>'
    + '<div class="row3">'
    + '<div class="field"><label>Contratos / lotes</label><input type="number" step="any" id="tContratos" value="'+iv(t.contratos)+'" placeholder="ex: 2" oninput="recalcResultado();updatePreview()"></div>'
    + '<div class="field"><label>Pontos / pips</label><input type="number" step="any" id="tPontos" value="'+iv(t.pontos)+'" placeholder="ex: 120 ou -80" oninput="recalcResultado();updatePreview()"></div>'
    + '<div class="field"><label>Valor ponto (R$)</label><input type="number" step="any" id="tValorPonto" value="'+iv(vp)+'" placeholder="WIN 0,20 · WDO 10" oninput="recalcResultado();updatePreview()"></div>'
    + '</div>'
    + '<div class="row2">'
    + '<div class="field"><label>Entrada (opcional)</label><input type="number" step="any" id="tEntrada" value="'+iv(t.entrada)+'" placeholder="preço"></div>'
    + '<div class="field"><label>Saída (opcional)</label><input type="number" step="any" id="tSaida" value="'+iv(t.saida)+'" placeholder="preço"></div>'
    + '</div>'
    + '<div id="tPreview" class="trade-preview"></div>'
    + '<div class="field"><label>Resultado (R$)</label><input type="number" step="any" id="tResultado" value="'+iv(t.resultado)+'"'+(edit?' data-manual="1"':'')+' placeholder="ex: 150 ou -80" oninput="onResultadoInput();updatePreview()"><div class="hint" id="tHint"></div></div>'
    + '<div class="row3">'
    + '<div class="field"><label>Setup (opcional)</label><input type="text" id="tSetup" value="'+esc(t.setup||'')+'" placeholder="ex: rompimento" list="setupsSugeridos"><datalist id="setupsSugeridos">'+setupsSugeridos()+'</datalist></div>'
    + '<div class="field"><label>Emoção (opcional)</label><select id="tEmocao"><option value="">—</option>'
    + emocoes.map(function(e){ return '<option'+(t.emocao===e?' selected':'')+'>'+e+'</option>'; }).join('') + '</select></div>'
    + '<div class="field"><label>Horário (opcional)</label><input type="time" id="tHora" value="'+esc(t.hora||'')+'"></div>'
    + '</div>'
    + '<div class="row2">'
    + '<div class="field"><label>Seguiu o plano?</label><select id="tSeguiuPlano" onchange="updatePreview()"><option value="">—</option>'
    + oo('sim','Sim',t.seguiuPlano||'') + oo('nao','Não',t.seguiuPlano||'') + '</select></div>'
    + '<div class="field"><label>Erro principal (opcional)</label><select id="tErro"><option value="">—</option>'
    + ['Antecipou entrada','Overtrade','Aumentou a mão','Saiu cedo','Operou notícia','Fora do setup','Vingança / emocional','Outro'].map(function(e){ return '<option'+(t.erro===e?' selected':'')+'>'+e+'</option>'; }).join('')
    + '</select></div></div>'
    + '<div class="row2">'
    + '<div class="field"><label>Taxas/corretagem da operação (R$)</label><input type="number" step="any" min="0" id="tTaxas" value="'+iv(t.taxas)+'" placeholder="ex: 2,50" oninput="updatePreview()"></div>'
    + '<div class="field"><label>Saídas parciais</label><input type="text" id="tParciais" value="'+esc(t.parciais||'')+'" placeholder="ex: 1c em +100, 1c em +200"></div>'
    + '</div><div class="row2">'
    + '<div class="field"><label>Risco planejado (R$)</label><input type="number" step="any" min="0" id="tRiscoPlanejado" value="'+iv(t.riscoPlanejado)+'" placeholder="ex: 100" oninput="updatePreview()"></div>'
    + '<div class="field"><label>Print do gráfico (opcional)</label><input type="file" id="tScreenshot" accept="image/*">'
    + (t.screenshotPath ? '<div class="hint">Print já anexado. Envie outro para substituir.</div><button type="button" class="btn btn-ghost btn-sm" onclick="removeTradeScreenshot()">Remover print</button><input type="hidden" id="tRemoveScreenshot" value="">' : '<div class="hint">A imagem é comprimida e guardada na sua conta.</div>') + '</div>'
    + '</div>'
    + '<div class="field"><label>Notas (opcional)</label><textarea id="tNotas" placeholder="o que motivou a entrada e a saída">'+esc(t.notas||'')+'</textarea></div>'
    + '<div class="btn-row">'
    + (edit
      ? '<button class="btn btn-ghost" style="flex:1" onclick="cancelEditTrade()">Cancelar</button>'
        + '<button class="btn btn-primary" style="flex:1" onclick="saveTradeEdit()">Salvar alterações</button>'
      : '<button class="btn btn-ghost" style="flex:1" onclick="toggleTradeForm(false)">Cancelar</button>'
        + '<button class="btn btn-primary" style="flex:1" onclick="addTrade()">Salvar operação</button>')
    + '</div>'
    + '</div>';
}

function setupsSugeridos(){
  const seen = {};
  const out = [];
  function add(v){
    const t = String(v || '').trim();
    if(!t || seen[t.toLowerCase()]) return;
    seen[t.toLowerCase()] = true;
    out.push('<option value="'+esc(t)+'">');
  }
  const s = computeStats();
  s.allTrades.forEach(function(t){ add(t.setup); });
  return out.join('');
}

function estudoRow(e, date){
  const tipoLabels = {replay:'Replay de mercado', teorico:'Estudo teórico', revisao:'Revisão de operações', mentoria:'Mentoria/curso'};
  const tipoLabel = tipoLabels[e.tipo] || 'Estudo';
  const metaBits = [tipoLabel];
  if(e.ativo) metaBits.push(esc(e.ativo));
  return '<div class="trade-row">'
    + '<div class="trade-main"><span class="trade-ativo">'+esc(e.tema || tipoLabel)+'</span>'
    + '<span class="trade-meta">'+metaBits.join(' · ')+'</span></div>'
    + '<div class="trade-right"><span class="trade-result neu">'+fmtHoras(e.duracao)+'</span>'
    + delBtn('estudo', date, e.id, 'Excluir sessão')
    + '</div></div>';
}
state.estudoTimer = {running:false, acc:0, startedAt:0, hours:null};
function estudoForm(){
  return '<div>' + timerRowHtml()
    + '<div class="row2">'
    + '<div class="field"><label>Tipo</label><select id="eTipo">'
    + '<option value="teorico">Estudo teórico</option>'
    + '<option value="revisao">Revisão de operações</option>'
    + '<option value="mentoria">Mentoria/curso</option>'
    + '<option value="replay">Replay de mercado</option>'
    + '</select></div>'
    + '<div class="field"><label>Duração (horas)</label><input type="number" step="any" id="eDuracao" value="'+durValue()+'" placeholder="ex: 1.5"></div>'
    + '</div>'
    + '<div class="row2">'
    + '<div class="field"><label>Tema/foco</label><input type="text" id="eTema" placeholder="ex: rompimento de máxima"></div>'
    + '<div class="field"><label>Ativo (opcional)</label><input type="text" id="eAtivo" placeholder="ex: WINFUT"></div>'
    + '</div>'
    + '<div class="field"><label>O que funcionou (opcional)</label><textarea id="eAcertos" placeholder="o que você identificou de bom"></textarea></div>'
    + '<div class="field"><label>Erros / pontos de atenção (opcional)</label><textarea id="eErros" placeholder="o que evitar da próxima vez"></textarea></div>'
    + '<div class="field"><label>Próximo passo (opcional)</label><input type="text" id="eProximo" placeholder="o que praticar amanhã"></div>'
    + '<div class="btn-row"><button class="btn btn-ghost" style="flex:1" onclick="toggleEstudoForm(false)">Cancelar</button>'
    + '<button class="btn btn-primary" style="flex:1" onclick="addEstudo()">Salvar sessão</button></div>'
    + '</div>';
}
function renderEstudos(){
  const s = computeStats();
  let html = '<div class="stat-grid">'
    + statCard('Sessões de estudo', s.totalEstudos)
    + statCard('Horas estudadas', fmtHoras(s.horasEstudadas))
    + statCard('Sessões de replay', s.replayCount)
    + '</div>';
  html += '<div class="estudos-grid">';
  html += '<section class="block"><h2>Registrar estudo · '+fmtDateBR(state.selectedDate)+'</h2>';
  if(state.estudoFormOpen){
    html += estudoForm();
  } else {
    html += '<button class="btn btn-primary btn-block" onclick="toggleEstudoForm(true)">+ Nova sessão de estudo</button>';
  }
  html += '</section>';
  html += '<section class="block"><h2>Histórico de estudos</h2>';
  if(s.allEstudos.length === 0){
    html += '<p class="empty">Nenhuma sessão registrada ainda. Adicione a primeira ao lado.</p>';
  } else {
    const rev = s.allEstudos.slice().reverse();
    let lastDate = null;
    rev.forEach(function(e){
      if(e.date !== lastDate){
        html += '<div class="diary-date" style="margin-top:12px">'+fmtDateBR(e.date)+'</div>';
        lastDate = e.date;
      }
      html += estudoRow(e, e.date);
    });
  }
  html += '</section></div>';
  return html;
}

function renderTrades(){
  const s = computeStats();
  let html = '<div class="stat-grid">'
    + statCard('Operações', s.total)
    + statCard('Taxa de acerto', s.winRate+'% · '+s.total+' ops')
    + statCard('Resultado líquido', fmtBRL(s.resultadoTotal), s.resultadoTotal)
    + statCard('Expectativa / op.', fmtBRL(s.expectancy), s.expectancy)
    + '</div>';
  html += '<section class="block"><h2>Histórico completo de operações</h2>';
  if(s.allTrades.length === 0){
    html += '<p class="empty">Nenhuma operação registrada ainda. Adicione a primeira na aba Home.</p>';
  } else {
    const rev = s.allTrades.slice().reverse();
    let lastDate = null;
    rev.forEach(function(t){
      if(t.date !== lastDate){
        html += '<div class="diary-date" style="margin-top:14px">'+weekdayLong(t.date)+', '+fmtDateBR(t.date)+'</div>';
        lastDate = t.date;
      }
      html += tradeRow(t, t.date);
    });
  }
  html += '</section>';
  return html;
}
function statCard(label, value, colorByValue){
  const cls = (typeof colorByValue === 'number') ? ' '+sgnCls(colorByValue) : '';
  return '<div class="stat-card"><div class="label">'+label+'</div><div class="value'+cls+'">'+value+'</div></div>';
}

function diarioListHtml(q){
  const s = computeStats();
  const term = (q||'').trim().toLowerCase();
  const entries = s.allDays.filter(function(d){
    return d.diario && d.diario.trim() && (!term || d.diario.toLowerCase().indexOf(term) >= 0);
  }).slice().reverse();
  if(entries.length === 0){
    return '<p class="empty">' + (term ? ('Nenhuma anotação com "'+esc((q||'').trim())+'".') : 'Nenhuma anotação ainda. Escreva a primeira na aba Home.') + '</p>';
  }
  return '<div class="diario-grid">' + entries.map(function(d){
    const key = 'dia:' + d.date;
    const c = isCollapsed(key);
    let h = '<div class="diary-entry"><button class="sec-toggle diary-toggle" aria-expanded="'+(c?'false':'true')+'" onclick="toggleCollapse(\''+key+'\')">'
      + '<span class="diary-date" style="margin:0">'+weekdayLong(d.date)+', '+fmtDateBR(d.date)+'</span><span class="chev">'+(c?'▸':'▾')+'</span></button>';
    if(!c){
      const r = d.rotina || {};
      const bits = [];
      if(r.horasTrading!=null && r.horasTrading!=='') bits.push(r.horasTrading+'h operando');
      if(r.sono!=null && r.sono!=='') bits.push(r.sono+'h de sono');
      if(r.humor!=null) bits.push('humor '+r.humor+'/5');
      h += (bits.length ? '<div class="diary-sub" style="margin-top:6px">'+bits.join(' · ')+'</div>' : '')
        + '<div class="diary-text" style="margin-top:6px">'+esc(d.diario)+'</div>';
    }
    return h + '</div>';
  }).join('') + '</div>';
}
function diarioSearch(v){
  state.diarioQuery = v;
  const el = document.getElementById('diarioList');
  if(el) el.innerHTML = diarioListHtml(v);
}
function renderDiario(){
  return '<section class="block"><h2>Diário do trader</h2>'
    + '<div class="field"><input type="search" id="diarioBusca" placeholder="Buscar palavra-chave nas anotações..." value="'+esc(state.diarioQuery||'')+'" oninput="diarioSearch(this.value)"></div>'
    + '<div id="diarioList">'+diarioListHtml(state.diarioQuery)+'</div></section>';
}

/* ---------- calendar ---------- */
function monthLabel(ym){
  const p = ym.split('-').map(Number);
  let s = '';
  try{ s = new Intl.DateTimeFormat('pt-BR',{month:'long', year:'numeric'}).format(new Date(p[0], p[1]-1, 1)); }catch(e){ s = ym; }
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function weekdayLong(dateStr){
  const p = dateStr.split('-').map(Number);
  let s = '';
  try{ s = new Intl.DateTimeFormat('pt-BR',{weekday:'long'}).format(new Date(p[0], p[1]-1, p[2])); }catch(e){}
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function shiftMonth(ym, delta){
  const p = ym.split('-').map(Number);
  const d = new Date(p[0], p[1]-1+delta, 1);
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0');
}
function fmtK(v, cur){
  const a = Math.abs(v);
  let s;
  if(a >= 1000) s = (a/1000).toLocaleString('pt-BR',{maximumFractionDigits:2}) + 'k';
  else if(a >= 1 || a === 0) s = Math.round(a).toLocaleString('pt-BR');
  else s = a.toLocaleString('pt-BR',{maximumFractionDigits:2});
  return (v<0 ? '-' : '') + (cur ? 'R$ ' : '') + s;
}
function calDayInfo(date){
  const d = days[date];
  const tr = (d && d.trades) || [];
  let total = 0, wins = 0, losses = 0;
  tr.forEach(function(t){
    const r = tNet(t);
    total += r;
    if(r>0) wins++; else if(r<0) losses++;
  });
  return {date:date, n:tr.length, total:total, wins:wins, losses:losses, trades:tr};
}
function calMonthStats(list){
  const st = {net:0, wins:0, losses:0, be:0, sumW:0, sumL:0, tradeCount:0, daysTraded:0, dpos:0, dneg:0, best:null, worst:null};
  list.forEach(function(info){
    info.trades.forEach(function(t){
      const r = tNet(t);
      st.tradeCount++; st.net += r;
      if(r>0){ st.wins++; st.sumW += r; }
      else if(r<0){ st.losses++; st.sumL += Math.abs(r); }
      else st.be++;
    });
    if(info.n){
      st.daysTraded++;
      if(info.total>0) st.dpos++; else if(info.total<0) st.dneg++;
      if(!st.best || info.total > st.best.total) st.best = info;
      if(!st.worst || info.total < st.worst.total) st.worst = info;
    }
  });
  return st;
}
function gaugeSvg(w, b, l){
  const tot = w + b + l;
  const arc = 'M10,50 A40,40 0 0 1 90,50';
  const pw = tot ? w/tot*100 : 0, pb = tot ? b/tot*100 : 0, pl = tot ? l/tot*100 : 0;
  const seg = function(len, off, color){
    return len > 0 ? '<path d="'+arc+'" pathLength="100" fill="none" style="stroke:'+color+'" stroke-width="10" stroke-dasharray="'+len+' 100" stroke-dashoffset="'+(-off)+'"/>' : '';
  };
  return '<svg viewBox="0 0 100 54" class="gauge" role="img" aria-label="'+w+' ganhas, '+b+' no zero, '+l+' perdidas">'
    + '<path d="'+arc+'" pathLength="100" fill="none" style="stroke:var(--bg-input)" stroke-width="10"/>'
    + seg(pw, 0, 'var(--green)') + seg(pb, pw, 'var(--text-dim)') + seg(pl, pw+pb, 'var(--red)')
    + '</svg>';
}
function calShift(delta){
  const next = shiftMonth(state.calMonth, delta);
  if(next > todayStr().slice(0,7)) return;
  state.calMonth = next; state.calSel = null; state.editTrade = null; render();
}
function calToday(){
  state.calMonth = todayStr().slice(0,7); state.calSel = todayStr(); state.editTrade = null; render();
}
function calSelect(date){ state.calSel = date; state.editTrade = null; render(); }
function openDayInToday(date){
  state.selectedDate = date;
  setTab('hoje');
  window.scrollTo(0,0);
}

function renderCalendario(){
  const ym = state.calMonth;
  const p = ym.split('-').map(Number);
  const y = p[0], m = p[1];
  const today = todayStr();
  const isCurrent = ym === today.slice(0,7);
  const last = new Date(y, m, 0).getDate();
  const first = new Date(y, m-1, 1).getDay();
  const list = [];
  for(let d=1; d<=last; d++){ list.push(calDayInfo(ym + '-' + String(d).padStart(2,'0'))); }
  const st = calMonthStats(list);

  let html = '<div class="cal-nav">'
    + '<button class="cal-arrow" aria-label="Mês anterior" onclick="calShift(-1)">‹</button>'
    + '<div class="cal-title">'+esc(monthLabel(ym))+'</div>'
    + '<button class="cal-arrow" aria-label="Próximo mês" onclick="calShift(1)"'+(isCurrent?' disabled':'')+'>›</button>'
    + '<button class="cal-today" onclick="calToday()">Este mês</button>'
    + '</div>';

  /* resumo do mês */
  const decided = st.wins + st.losses;
  const winPct = decided ? (st.wins/decided*100) : 0;
  const avgW = st.wins ? st.sumW/st.wins : 0;
  const avgL = st.losses ? st.sumL/st.losses : 0;
  const payoff = (avgW && avgL) ? avgW/avgL : null;
  const barTot = avgW + avgL;
  html += '<div class="cal-stats">'
    + '<div class="stat-card cal-net"><div class="label">Resultado do mês</div>'
    + '<div class="value '+(st.tradeCount ? sgnCls(st.net) : 'neu')+'">'+(st.tradeCount ? signedBRL(st.net) : '—')+'</div>'
    + '<div class="hint">'+(st.tradeCount ? (st.tradeCount+(st.tradeCount===1?' operação':' operações')+' em '+st.daysTraded+(st.daysTraded===1?' dia':' dias')) : 'Nenhuma operação neste mês')+'</div></div>'
    + '<div class="stat-card cal-win"><div><div class="label">Taxa de acerto</div>'
    + '<div class="value">'+(decided ? winPct.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%' : '—')+'</div></div>'
    + '<div class="cal-gauge">'+gaugeSvg(st.wins, st.be, st.losses)
    + '<div class="gauge-counts"><span class="pos">'+st.wins+'</span><span class="neu">'+st.be+'</span><span class="neg">'+st.losses+'</span></div></div></div>'
    + '<div class="stat-card"><div class="label">Ganho médio ÷ perda média</div>'
    + '<div class="value">'+(payoff!=null ? payoff.toLocaleString('pt-BR',{minimumFractionDigits:2, maximumFractionDigits:2}) : '—')+'</div>'
    + '<div class="bar-track" style="margin-top:8px">'
    + (barTot ? '<div class="bar-fill-win" style="width:'+(avgW/barTot*100)+'%"></div><div class="bar-fill-loss" style="width:'+(avgL/barTot*100)+'%"></div>' : '')
    + '</div>'
    + '<div class="pay-labels"><span class="pos">'+(avgW ? fmtK(avgW,true) : '—')+'</span><span class="neg">'+(avgL ? fmtK(-avgL,true) : '—')+'</span></div></div>'
    + '</div>';

  if(st.daysTraded){
    html += '<div class="mini-grid">'
      + '<div class="mini-card"><div class="label">Melhor dia</div><div class="value '+sgnCls(st.best.total)+'">'+(st.best.total>0?'+':'')+fmtK(st.best.total,true)+'</div></div>'
      + '<div class="mini-card"><div class="label">Pior dia</div><div class="value '+sgnCls(st.worst.total)+'">'+(st.worst.total>0?'+':'')+fmtK(st.worst.total,true)+'</div></div>'
      + '<div class="mini-card"><div class="label">Dias verdes / vermelhos</div><div class="value"><span class="pos">'+st.dpos+'</span> / <span class="neg">'+st.dneg+'</span></div></div>'
      + '</div>';
  }

  /* Desktop 2-column split: Calendar + Weekly on left, Sticky Day Inspector on right */
  html += '<div class="cal-workspace">';
  html += '<div>';

  const maxAbs = Math.max.apply(null, [1].concat(list.map(function(i){ return Math.abs(i.total); })));
  const wds = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  let cells = wds.map(function(w){ return '<div class="cal-wd">'+w+'</div>'; }).join('');
  for(let i=0; i<first; i++) cells += '<div class="cal-cell blank"></div>';
  const weeks = [];
  list.forEach(function(info, idx){
    const day = idx + 1;
    const dow = (first + idx) % 7;
    const wi = Math.floor((first + idx) / 7);
    if(!weeks[wi]) weeks[wi] = {start:day, end:day, total:0, traded:0};
    weeks[wi].end = day;
    if(info.n){ weeks[wi].total += info.total; weeks[wi].traded++; }
    const future = info.date > today;
    const cls = ['cal-cell'];
    let style = '';
    if(dow===0 || dow===6) cls.push('wk');
    if(future) cls.push('future');
    if(info.n){
      if(info.total>0) cls.push('pos'); else if(info.total<0) cls.push('neg'); else cls.push('be');
      if(info.total<0 && -info.total>=stopDiario()) cls.push('stop');
      if(info.total !== 0){
        const ratio = Math.abs(info.total)/maxAbs;
        const pct = info.total<0 ? Math.round(45 + 50 * ratio) : Math.round(18 + 42 * ratio);
        style = ' style="background:color-mix(in srgb, var('+(info.total>0?'--green':'--red')+') '+pct+'%, var(--bg-elevated))"';
      }
    }
    if(info.date === today) cls.push('today');
    if(state.calSel === info.date) cls.push('sel');
    const inner = '<span class="cal-d">'+day+'</span>'
      + (info.n ? '<span class="cal-v">'+fmtK(info.total)+'</span><span class="cal-n">'+info.n+(info.n===1?' op.':' ops.')+'</span>' : '');
    if(future){
      cells += '<div class="'+cls.join(' ')+'">'+inner+'</div>';
    } else {
      const label = fmtDateBR(info.date) + (info.n ? ', resultado ' + signedBRL(info.total) + ', ' + info.n + (info.n===1?' operação':' operações') : ', sem operações');
      cells += '<button class="'+cls.join(' ')+'"'+style+' aria-label="'+esc(label)+'" onclick="calSelect(\''+info.date+'\')">'+inner+'</button>';
    }
  });
  const trail = (7 - ((first + last) % 7)) % 7;
  for(let i=0; i<trail; i++) cells += '<div class="cal-cell blank"></div>';

  html += '<section class="block cal-block"><div class="cal-grid">'+cells+'</div>'
    + '<div class="cal-legend"><span><i style="background:var(--green-dim);border-color:var(--green)"></i>Dia positivo</span>'
    + '<span><i style="background:var(--red-dim);border-color:var(--red)"></i>Dia negativo</span>'
    + '<span><i style="border-color:var(--text-dim)"></i>Zero a zero</span>'
    + '<span>Cor mais forte = resultado maior</span></div></section>';

  if(st.daysTraded){
    html += '<section class="block"><h2>Por semana</h2>';
    weeks.forEach(function(w, i){
      const rng = (w.start===w.end) ? ('dia '+w.start) : ('dias '+w.start+' a '+w.end);
      html += '<div class="trade-row"><div class="trade-main"><span class="trade-ativo">Semana '+(i+1)+'</span>'
        + '<span class="trade-meta">'+rng+' · '+(w.traded ? (w.traded+(w.traded===1?' dia operado':' dias operados')) : 'sem operações')+'</span></div>'
        + '<span class="trade-result '+(w.traded ? sgnCls(w.total) : 'neu')+'">'+(w.traded ? signedBRL(w.total) : '—')+'</span></div>';
    });
    html += '</section>';
  }
  html += '</div>';

  /* Right column: Sticky Day Inspector */
  html += '<div class="cal-inspector">';
  const sel = state.calSel;
  if(sel && sel.slice(0,7) === ym){
    const info = calDayInfo(sel);
    const dd = days[sel] || {};
    const r = dd.rotina || {};
    const estH = (dd.estudos||[]).reduce(function(a,e){ return a + (Number(e.duracao)||0); }, 0);
    html += '<section class="block"><h2>'+esc(weekdayLong(sel))+', '+fmtDateBR(sel)+'</h2>';
    if(info.n){
      html += '<div class="cal-daytotal"><span class="big '+sgnCls(info.total)+'">'+signedBRL(info.total)+'</span>'
        + '<span class="hint" style="margin:0">'+info.n+(info.n===1?' operação':' operações')+' · '+info.wins+' ganha'+(info.wins===1?'':'s')+' · '+info.losses+' perdida'+(info.losses===1?'':'s')+'</span></div>';
      info.trades.forEach(function(t){ html += tradeRow(t, sel); });
    } else {
      html += '<p class="empty">Nenhuma operação registrada neste dia.</p>';
    }
    const bits = [];
    if(hasVal(r.horasTrading)) bits.push(r.horasTrading+'h operando');
    if(estH) bits.push(fmtHoras(estH)+' de estudo');
    if(hasVal(r.sono)) bits.push(r.sono+'h de sono');
    if(hasVal(r.humor)) bits.push('humor '+r.humor+'/5');
    if(bits.length) html += '<div class="diary-sub" style="margin-top:10px">'+bits.join(' · ')+'</div>';
    if(dd.diario && dd.diario.trim()){
      const txt = dd.diario.trim();
      html += '<div class="diary-text" style="margin-top:8px">'+esc(txt.length>260 ? txt.slice(0,260)+'…' : txt)+'</div>';
    }
    html += '<button class="btn btn-ghost btn-block" style="margin-top:12px" onclick="exportarCartaoDia(\''+sel+'\')">Baixar cartão do dia (PNG)</button>';
    html += '<button class="btn btn-primary btn-block" style="margin-top:8px" onclick="openDayInToday(\''+sel+'\')">'+(info.n ? 'Abrir este dia em Home' : 'Registrar este dia')+'</button>';
    html += '</section>';
  } else {
    html += '<section class="block"><h2>Detalhes do dia</h2><p class="empty">Selecione qualquer dia no calendário para inspecionar operações, notas e exportar cartão.</p></section>';
  }
  html += '</div></div>';
  return html;
}

/* ---------- dynamic chart ---------- */
const CH = {w:640, h:210, px:8, py:16};
function dateMinus(n){
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayStr(d);
}
function signedBRL(v){ return (v>0?'+':'') + fmtBRL(v); }
function sgnCls(v){ return v>0 ? 'pos' : (v<0 ? 'neg' : 'neu'); }

function chartRows(){
  const s = computeStats();
  const p = state.chartPeriod;
  const cutoff = p==='all' ? null : dateMinus(parseInt(p,10)-1);
  const rows = [];
  s.allDays.forEach(function(d){
    const tr = d.trades || [];
    if(!tr.length) return;
    if(cutoff && d.date < cutoff) return;
    const v = tr.reduce(function(a,t){ return a + (tNet(t)); }, 0);
    rows.push({date:d.date, day:v, n:tr.length});
  });
  let cum = 0;
  rows.forEach(function(r){ cum += r.day; r.cum = cum; });
  return rows;
}
function chartGeom(rows, mode){
  const vals = rows.map(function(r){ return mode==='diario' ? r.day : r.cum; });
  const max = Math.max(0, Math.max.apply(null, vals));
  const min = Math.min(0, Math.min.apply(null, vals));
  const range = (max-min) || 1;
  const n = rows.length;
  const slot = (CH.w - CH.px*2) / n;
  const step = n>1 ? (CH.w - CH.px*2)/(n-1) : 0;
  const y = function(v){ return CH.py + ((max - v)/range)*(CH.h - CH.py*2); };
  const x = function(i){
    if(mode==='diario') return CH.px + slot*(i+0.5);
    return n>1 ? CH.px + i*step : CH.w/2;
  };
  return {vals:vals, max:max, min:min, n:n, slot:slot, y:y, x:x, zeroY:y(0)};
}
function chartSvg(rows, mode, g){
  const id = 'cp' + Math.floor(Math.random()*1000000);
  const zy = g.zeroY.toFixed(2);
  let svg = '<svg viewBox="0 0 '+CH.w+' '+CH.h+'" preserveAspectRatio="none" class="chart-svg2">';
  svg += '<defs>'
    + '<clipPath id="'+id+'u"><rect x="0" y="0" width="'+CH.w+'" height="'+zy+'"/></clipPath>'
    + '<clipPath id="'+id+'d"><rect x="0" y="'+zy+'" width="'+CH.w+'" height="'+Math.max(CH.h-g.zeroY,0).toFixed(2)+'"/></clipPath>'
    + '</defs>';
  svg += '<line x1="0" x2="'+CH.w+'" y1="'+zy+'" y2="'+zy+'" style="stroke:var(--border-strong)" stroke-width="1" stroke-dasharray="4,4" vector-effect="non-scaling-stroke"/>';
  if(mode==='diario'){
    const bw = Math.min(g.slot*0.65, 36);
    rows.forEach(function(r,i){
      const top = Math.min(g.y(r.day), g.zeroY);
      const hh = Math.max(Math.abs(g.y(r.day) - g.zeroY), 2);
      const col = r.day>=0 ? 'var(--green)' : 'var(--red)';
      svg += '<rect x="'+(g.x(i)-bw/2).toFixed(2)+'" y="'+top.toFixed(2)+'" width="'+bw.toFixed(2)+'" height="'+hh.toFixed(2)+'" rx="3" style="fill:'+col+'"/>';
    });
  } else if(g.n > 1){
    const pts = rows.map(function(r,i){ return g.x(i).toFixed(2)+','+g.y(r.cum).toFixed(2); }).join(' ');
    const area = g.x(0).toFixed(2)+','+zy+' '+pts+' '+g.x(g.n-1).toFixed(2)+','+zy;
    ['u','d'].forEach(function(k){
      const col = k==='u' ? 'var(--green)' : 'var(--red)';
      svg += '<g clip-path="url(#'+id+k+')">'
        + '<polygon points="'+area+'" style="fill:'+col+';opacity:.16"/>'
        + '<polyline points="'+pts+'" fill="none" style="stroke:'+col+'" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'
        + '</g>';
    });
  }
  svg += '</svg>';
  return svg;
}
function segButtons(items, current, fn){
  return '<div class="seg">' + items.map(function(it){
    return '<button class="'+(current===it[0]?'active':'')+'" onclick="'+fn+'(\''+it[0]+'\')">'+it[1]+'</button>';
  }).join('') + '</div>';
}
function renderChartSection(){
  const rows = chartRows();
  const mode = state.chartMode;
  let html = '<section class="block"><h2>Curva de Desempenho</h2>';
  html += '<div class="row2" style="border-bottom:none;padding-bottom:0;margin-bottom:4px">'
    + segButtons([['7','7 dias'],['30','30 dias'],['90','90 dias'],['all','Tudo']], state.chartPeriod, 'setChartPeriod')
    + segButtons([['acumulado','Acumulado'],['diario','Por dia']], mode, 'setChartMode')
    + '</div>';
  if(!rows.length){
    window.__chart = null;
    html += '<p class="empty">Sem operações nesse período. Registre uma operação ou escolha outro período.</p></section>';
    return html;
  }
  const g = chartGeom(rows, mode);
  const total = rows[rows.length-1].cum;
  let best = rows[0], worst = rows[0], posDays = 0, negDays = 0;
  rows.forEach(function(r){
    if(r.day > best.day) best = r;
    if(r.day < worst.day) worst = r;
    if(r.day>0) posDays++; else if(r.day<0) negDays++;
  });
  html += '<div class="mini-grid">'
    + '<div class="mini-card"><div class="label">No período</div><div class="value '+sgnCls(total)+'">'+signedBRL(total)+'</div></div>'
    + '<div class="mini-card"><div class="label">Melhor dia</div><div class="value '+sgnCls(best.day)+'">'+signedBRL(best.day)+'</div></div>'
    + '<div class="mini-card"><div class="label">Pior dia</div><div class="value '+sgnCls(worst.day)+'">'+signedBRL(worst.day)+'</div></div>'
    + '</div>';
  html += '<div class="chart-box" id="chartBox">' + chartSvg(rows, mode, g)
    + '<div class="ch-cross" id="chCross"></div><div class="ch-dot" id="chDot"></div>'
    + (g.max>0 ? '<span class="ch-ylab" style="top:0">'+fmtBRL(g.max)+'</span>' : '')
    + (g.min<0 ? '<span class="ch-ylab" style="bottom:0">'+fmtBRL(g.min)+'</span>' : '')
    + '</div>';
  html += '<div class="ch-readout" id="chReadout"></div>';
  html += '<div class="ch-foot">'+rows.length+(rows.length===1?' dia operado':' dias operados')+' · '+posDays+' positivo'+(posDays===1?'':'s')+' · '+negDays+' negativo'+(negDays===1?'':'s')+'. Passe o cursor ou clique no gráfico para inspecionar e abrir o dia.</div>';
  html += '</section>';
  window.__chart = {rows:rows, mode:mode, g:g};
  return html;
}
function initChartInteraction(){
  const cd = window.__chart;
  const box = document.getElementById('chartBox');
  if(!cd || !box || !cd.rows.length) return;
  const cross = document.getElementById('chCross');
  const dot = document.getElementById('chDot');
  const out = document.getElementById('chReadout');
  function select(i){
    const r = cd.rows[i];
    cd.sel = i;
    const v = cd.mode==='diario' ? r.day : r.cum;
    const fx = (cd.g.x(i) / CH.w) * 100;
    cross.style.left = fx + '%';
    dot.style.left = fx + '%';
    dot.style.top = (cd.g.y(v) / CH.h * 100) + '%';
    dot.style.background = v>=0 ? 'var(--green)' : 'var(--red)';
    out.innerHTML = '<span class="ch-date">'+fmtDateBR(r.date)+'</span> · Dia <b class="'+sgnCls(r.day)+'">'+signedBRL(r.day)+'</b>'
      + ' · Acumulado <b class="'+sgnCls(r.cum)+'">'+signedBRL(r.cum)+'</b>'
      + ' · '+r.n+(r.n===1?' operação':' operações')
      + ' <span class="ch-hint">· clique para abrir o dia</span>';
  }
  function pick(ev){
    const rect = box.getBoundingClientRect();
    if(!rect.width) return;
    const f = (ev.clientX - rect.left) / rect.width;
    let best = 0, bd = Infinity;
    for(let i=0;i<cd.rows.length;i++){
      const d = Math.abs(cd.g.x(i)/CH.w - f);
      if(d < bd){ bd = d; best = i; }
    }
    select(best);
  }
  box.addEventListener('pointerdown', pick);
  box.addEventListener('pointermove', pick);
  box.addEventListener('click', function(){ if(cd.sel!=null && cd.rows[cd.sel]) openDayInToday(cd.rows[cd.sel].date); });
  select(cd.rows.length - 1);
}

const ORDEM_FAIXAS = ['Abertura (até 10h30)', 'Meio do dia (10h30–14h)', 'Tarde (14h–17h)', 'Fechamento (17h em diante)'];
function tHoraMin(t){
  let hm = String(t.hora || '');
  if(!/^\d{1,2}:\d{2}/.test(hm) && t.criadoEm){
    try{ hm = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo', hour:'2-digit', minute:'2-digit', hour12:false}).format(new Date(t.criadoEm)); }
    catch(e){ hm = ''; }
  }
  const m = /^(\d{1,2}):(\d{2})/.exec(hm);
  return m ? Number(m[1])*60 + Number(m[2]) : null;
}
function faixaHora(t){
  const m = tHoraMin(t);
  if(m == null) return null;
  if(m < 10*60+30) return ORDEM_FAIXAS[0];
  if(m < 14*60) return ORDEM_FAIXAS[1];
  if(m < 17*60) return ORDEM_FAIXAS[2];
  return ORDEM_FAIXAS[3];
}
function setupKey(t){
  const k = String(t.setup || '').trim().toLowerCase();
  return k ? k.charAt(0).toUpperCase() + k.slice(1) : 'Sem setup';
}
function renderAgrupado(trades, keyFn, emptyMsg, order){
  const g = {};
  trades.forEach(function(t){
    const k = keyFn(t);
    if(!k) return;
    if(!g[k]) g[k] = {n:0, wins:0, brl:0};
    const r = tNet(t);
    g[k].n++;
    if(r > 0) g[k].wins++;
    g[k].brl += r;
  });
  const keys = Object.keys(g);
  if(!keys.length) return '<p class="empty">'+esc(emptyMsg)+'</p>';
  keys.sort(order ? function(a,b){ return order.indexOf(a) - order.indexOf(b); }
                  : function(a,b){ return g[b].brl - g[a].brl; });
  let html = '';
  keys.forEach(function(k){
    const x = g[k];
    const cls = x.brl > 0 ? 'pos' : (x.brl < 0 ? 'neg' : 'neu');
    const rate = Math.round((x.wins/x.n)*100);
    const bits = [x.n + (x.n===1 ? ' operação' : ' operações'), rate + '% de acerto'];
    html += '<div class="trade-row">'
      + '<div class="trade-main"><span class="trade-ativo">'+esc(k)+'</span>'
      + '<span class="trade-meta">'+bits.join(' · ')+'</span></div>'
      + '<span class="trade-result '+cls+'">'+(x.brl>0?'+':'')+fmtBRL(x.brl)+'</span>'
      + '</div>';
  });
  return html;
}
function renderPorAtivo(trades){
  if(!trades.length){
    return '<p class="empty">Registre operações para ver o resultado por ativo.</p>';
  }
  const g = {};
  trades.forEach(function(t){
    const k = normAtivo(t.ativo);
    if(!g[k]) g[k] = {n:0, wins:0, brl:0, pts:0, ptsN:0};
    const r = tNet(t);
    g[k].n++;
    if(r>0) g[k].wins++;
    g[k].brl += r;
    if(hasVal(t.pontos)){ g[k].pts += Number(t.pontos)||0; g[k].ptsN++; }
  });
  const keys = Object.keys(g).sort(function(a,b){ return g[b].n - g[a].n; });
  let html = '';
  keys.forEach(function(k){
    const x = g[k];
    const cls = x.brl>0 ? 'pos' : (x.brl<0 ? 'neg' : 'neu');
    const rate = Math.round((x.wins/x.n)*100);
    const bits = [x.n + (x.n===1 ? ' operação' : ' operações'), rate + '% de acerto'];
    if(x.ptsN) bits.push(fmtPts(x.pts));
    html += '<div class="trade-row">'
      + '<div class="trade-main"><span class="trade-ativo">'+esc(k)+'</span>'
      + '<span class="trade-meta">'+bits.join(' · ')+'</span></div>'
      + '<span class="trade-result '+cls+'">'+(x.brl>0?'+':'')+fmtBRL(x.brl)+'</span>'
      + '</div>';
  });
  return html;
}

function capitalCard(s){
  const cap = getCfg().capital;
  if(!(typeof cap === 'number' && cap > 0)) return '';
  const atual = cap + s.resultadoTotal;
  const pct = s.resultadoTotal / cap * 100;
  return '<section class="block"><h2>Capital &amp; Rentabilidade</h2>'
    + '<div class="value" style="font-family:var(--font-mono);font-size:24px;font-weight:700">'+fmtBRL(atual)+'</div>'
    + '<div class="hint" style="margin-top:6px">Capital inicial: <b>'+fmtBRL(cap)+'</b> · Variação acumulada: '
    + '<b class="'+sgnCls(s.resultadoTotal)+'">'+signedBRL(s.resultadoTotal)+' ('+(pct>0?'+':'')+pct.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%)</b></div></section>';
}
const DIAS_SEMANA = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
function addDaysStr(ds, n){
  const d = new Date(ds + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0,10);
}
function changeSemana(delta){
  state.semanaOffset = (state.semanaOffset || 0) + delta;
  render();
}
function semanaResumo(off){
  const hoje = todayStr();
  const dow = new Date(hoje + 'T12:00:00Z').getUTCDay();
  const segunda = addDaysStr(hoje, -((dow + 6) % 7) + off * 7);
  const dias = [];
  for(let i = 0; i < 7; i++){
    const ds = addDaysStr(segunda, i);
    const trades = (days[ds] && days[ds].trades) || [];
    const net = trades.reduce(function(a,t){ return a + tNet(t); }, 0);
    dias.push({date: ds, n: trades.length, net: net, stop: trades.length > 0 && -net >= stopDiario(), wins: trades.filter(function(t){ return tNet(t) > 0; }).length});
  }
  const net = dias.reduce(function(a,d){ return a + d.net; }, 0);
  const nOps = dias.reduce(function(a,d){ return a + d.n; }, 0);
  const wins = dias.reduce(function(a,d){ return a + d.wins; }, 0);
  const stops = dias.filter(function(d){ return d.stop; }).length;
  const rate = nOps ? Math.round(wins / nOps * 100) : null;
  return {segunda: segunda, dias: dias, net: net, nOps: nOps, rate: rate, stops: stops};
}
function renderSemana(){
  const off = state.semanaOffset || 0;
  const cur = semanaResumo(off);
  const prev = semanaResumo(off - 1);
  const segunda = cur.segunda;
  const titulo = off === 0 ? 'Semana atual' : (off === -1 ? 'Semana passada' : 'Semana de ' + fmtDateBR(segunda));
  const rateTxt = cur.rate == null ? '—' : cur.rate + '%';

  let html = '<div class="btn-row" style="justify-content:space-between;align-items:center;margin-bottom:12px">'
    + '<button class="btn btn-ghost btn-sm" onclick="changeSemana(-1)">‹ Anterior</button>'
    + '<span class="label" style="font-size:12px;font-weight:700;color:var(--text-dim)">' + titulo + ' · ' + fmtDateBR(segunda) + ' a ' + fmtDateBR(addDaysStr(segunda, 6)) + '</span>'
    + '<button class="btn btn-ghost btn-sm" onclick="changeSemana(1)"' + (off >= 0 ? ' disabled' : '') + '>Próxima ›</button></div>';

  html += '<div class="stat-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:12px">'
    + statCard('Resultado líquido', fmtBRL(cur.net), cur.net)
    + statCard('Operações', cur.nOps)
    + statCard('Taxa de acerto', rateTxt)
    + statCard('Dias no STOP', cur.stops, cur.stops ? -1 : 0)
    + '</div>';

  const dNet = cur.net - prev.net;
  const netTxt = (dNet > 0 ? '+' : '') + fmtBRL(dNet);
  let rateCmp = '—';
  if(cur.rate != null && prev.rate != null){
    const dr = cur.rate - prev.rate;
    rateCmp = (dr > 0 ? '+' : '') + dr + ' p.p.';
  }
  const dRateCls = (cur.rate != null && prev.rate != null) ? sgnCls(cur.rate - prev.rate) : 'neu';
  html += '<div class="hint" style="margin:6px 2px 10px">vs. semana anterior: '
    + 'resultado <b class="'+sgnCls(dNet)+'">'+netTxt+'</b> · '
    + 'acerto <b class="'+dRateCls+'">'+rateCmp+'</b></div>';

  html += '<button class="btn btn-ghost btn-block" style="margin-bottom:12px" onclick="exportarCartaoSemana(' + off + ')">Baixar cartão da semana (PNG)</button>';
  html += cur.dias.map(function(d, i){
    const meta = [];
    meta.push(d.n ? (d.n + (d.n===1 ? ' operação' : ' operações')) : 'sem operações');
    if(d.stop) meta.push('<b class="neg">STOP atingido</b>');
    const cls = d.n ? (d.net > 0 ? 'pos' : (d.net < 0 ? 'neg' : 'neu')) : 'neu';
    return '<div class="trade-row">'
      + '<div class="trade-main"><span class="trade-ativo">' + DIAS_SEMANA[i] + ' · ' + fmtDateBR(d.date) + '</span>'
      + '<span class="trade-meta">' + meta.join(' · ') + '</span></div>'
      + '<span class="trade-result ' + cls + '">' + (d.n ? (d.net > 0 ? '+' : '') + fmtBRL(d.net) : '—') + '</span>'
      + '</div>';
  }).join('');
  return html;
}

function mesResumo(off){
  const hoje = todayStr();
  const base = new Date(Number(hoje.slice(0,4)), Number(hoje.slice(5,7)) - 1 + off, 1);
  const y = base.getFullYear(), m = base.getMonth() + 1;
  const ym = y + '-' + String(m).padStart(2,'0');
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dias = [];
  for(let d = 1; d <= dim; d++){
    const ds = ym + '-' + String(d).padStart(2,'0');
    const trades = (days[ds] && days[ds].trades) || [];
    const net = trades.reduce(function(a,t){ return a + tNet(t); }, 0);
    dias.push({date: ds, n: trades.length, net: net, stop: trades.length > 0 && -net >= stopDiario(), wins: trades.filter(function(t){ return tNet(t) > 0; }).length});
  }
  const net = dias.reduce(function(a,d){ return a + d.net; }, 0);
  const nOps = dias.reduce(function(a,d){ return a + d.n; }, 0);
  const wins = dias.reduce(function(a,d){ return a + d.wins; }, 0);
  const stops = dias.filter(function(d){ return d.stop; }).length;
  const diasOp = dias.filter(function(d){ return d.n > 0; }).length;
  const rate = nOps ? Math.round(wins / nOps * 100) : null;
  const semanas = {};
  dias.forEach(function(d){
    const dow = new Date(d.date + 'T12:00:00Z').getUTCDay();
    const seg = addDaysStr(d.date, -((dow + 6) % 7));
    if(!semanas[seg]) semanas[seg] = {ini: d.date, fim: d.date, n: 0, net: 0};
    semanas[seg].fim = d.date;
    semanas[seg].n += d.n;
    semanas[seg].net += d.net;
  });
  const nomeMes = base.toLocaleDateString('pt-BR', {month:'long', year:'numeric'});
  return {ym: ym, nome: nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1), net: net, nOps: nOps, rate: rate, stops: stops, diasOp: diasOp,
    semanas: Object.keys(semanas).sort().map(function(k){ return semanas[k]; })};
}
function changeMes(delta){
  state.mesOffset = (state.mesOffset || 0) + delta;
  render();
}
function renderMes(){
  const off = state.mesOffset || 0;
  const cur = mesResumo(off);
  const prev = mesResumo(off - 1);
  const rateTxt = cur.rate == null ? '—' : cur.rate + '%';
  let html = '<div class="btn-row" style="justify-content:space-between;align-items:center;margin-bottom:12px">'
    + '<button class="btn btn-ghost btn-sm" onclick="changeMes(-1)">‹ Anterior</button>'
    + '<span class="label" style="font-size:12px;font-weight:700;color:var(--text-dim)">' + cur.nome + '</span>'
    + '<button class="btn btn-ghost btn-sm" onclick="changeMes(1)"' + (off >= 0 ? ' disabled' : '') + '>Próximo ›</button></div>';
  html += '<div class="stat-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:12px">'
    + statCard('Resultado líquido', fmtBRL(cur.net), cur.net)
    + statCard('Operações', cur.nOps)
    + statCard('Taxa de acerto', rateTxt)
    + statCard('Dias no STOP', cur.stops, cur.stops ? -1 : 0)
    + '</div>';
  const dNet = cur.net - prev.net;
  let rateCmp = '—';
  if(cur.rate != null && prev.rate != null){
    const dr = cur.rate - prev.rate;
    rateCmp = (dr > 0 ? '+' : '') + dr + ' p.p.';
  }
  const dRateCls = (cur.rate != null && prev.rate != null) ? sgnCls(cur.rate - prev.rate) : 'neu';
  html += '<div class="hint" style="margin:6px 2px 10px">vs. ' + prev.nome.toLowerCase() + ': '
    + 'resultado <b class="'+sgnCls(dNet)+'">'+(dNet > 0 ? '+' : '')+fmtBRL(dNet)+'</b> · '
    + 'acerto <b class="'+dRateCls+'">'+rateCmp+'</b></div>';
  html += '<button class="btn btn-ghost btn-block" style="margin-bottom:12px" onclick="exportarCartaoMes(' + off + ')">Baixar cartão do mês (PNG)</button>';
  if(!cur.semanas.length || cur.nOps === 0){
    html += '<p class="empty">Nenhuma operação registrada neste mês.</p>';
  } else {
    html += cur.semanas.filter(function(w){ return w.n > 0; }).map(function(w){
      const cls = w.n ? (w.net > 0 ? 'pos' : (w.net < 0 ? 'neg' : 'neu')) : 'neu';
      return '<div class="trade-row">'
        + '<div class="trade-main"><span class="trade-ativo">Semana de ' + fmtDateBR(w.ini) + ' a ' + fmtDateBR(w.fim) + '</span>'
        + '<span class="trade-meta">' + (w.n ? w.n + (w.n===1 ? ' operação' : ' operações') : 'sem operações') + '</span></div>'
        + '<span class="trade-result ' + cls + '">' + (w.n ? (w.net > 0 ? '+' : '') + fmtBRL(w.net) : '—') + '</span>'
        + '</div>';
    }).join('');
  }
  return html;
}


function weeklyReviewHtml(s){
  const cutoff = new Date(todayStr() + 'T12:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const start = cutoff.toISOString().slice(0,10);
  const trades = s.allTrades.filter(function(t){ return t.date >= start; });
  if(!trades.length){
    return '<section class="block"><h2>Revisão dos últimos 7 dias</h2><p class="empty">Registre operações para gerar a revisão semanal.</p></section>';
  }
  const net = trades.reduce(function(a,t){ return a + tNet(t); }, 0);
  const group = function(keyFn){
    const map = {};
    trades.forEach(function(t){
      const key = keyFn(t);
      if(!key) return;
      if(!map[key]) map[key] = {n:0, net:0};
      map[key].n++; map[key].net += tNet(t);
    });
    return Object.keys(map).map(function(k){ return Object.assign({key:k}, map[k]); })
      .sort(function(a,b){ return b.net - a.net; });
  };
  const setups = group(function(t){ return t.setup || ''; });
  const errors = group(function(t){ return t.erro || ''; }).sort(function(a,b){ return a.net - b.net; });
  const hours = group(function(t){ return faixaHora(t); });
  const followed = trades.filter(function(t){ return t.seguiuPlano === 'sim'; }).length;
  const informed = trades.filter(function(t){ return t.seguiuPlano; }).length;
  const rTrades = trades.filter(function(t){ return Number(t.riscoPlanejado) > 0; });
  const avgR = rTrades.length
    ? rTrades.reduce(function(a,t){ return a + tNet(t)/Number(t.riscoPlanejado); }, 0) / rTrades.length
    : null;
  const goal = errors.length
    ? 'Meta da próxima semana: reduzir “' + errors[0].key + '” e registrar seguiu o plano em todas as operações.'
    : (informed < trades.length
      ? 'Meta da próxima semana: marcar seguiu o plano e risco planejado em todas as operações.'
      : 'Meta da próxima semana: manter a adesão ao plano e operar somente os setups permitidos.');
  const item = function(label, value){
    return '<div class="plan-chip">' + label + ' <b>' + value + '</b></div>';
  };
  return '<section class="block"><h2>Revisão dos últimos 7 dias</h2>'
    + '<div class="plan-summary">'
    + item('Resultado', signedBRL(net))
    + item('Operações', trades.length)
    + item('Melhor setup', setups.length ? esc(setups[0].key) + ' · ' + signedBRL(setups[0].net) : '—')
    + item('Pior erro', errors.length ? esc(errors[0].key) + ' · ' + signedBRL(errors[0].net) : '—')
    + item('Melhor horário', hours.length ? esc(hours[0].key) + ' · ' + signedBRL(hours[0].net) : '—')
    + item('Adesão ao plano', informed ? Math.round(followed/informed*100) + '%' : 'não informada')
    + item('R médio', avgR == null ? '—' : avgR.toLocaleString('pt-BR',{maximumFractionDigits:2}) + 'R')
    + '</div><div class="hint">' + esc(goal) + '</div></section>';
}
function setEvoView(view){
  state.evoView = view;
  render();
}
function evoTabsHtml(){
  const tabs = [['resumo','Resumo'],['desempenho','Desempenho'],['analises','Análises']];
  return '<div class="evo-tabs" role="tablist">' + tabs.map(function(tab){
    return '<button type="button" role="tab" aria-selected="' + (state.evoView === tab[0]) + '" class="'
      + (state.evoView === tab[0] ? 'active' : '') + '" onclick="setEvoView(\'' + tab[0] + '\')">'
      + tab[1] + '</button>';
  }).join('') + '</div>';
}

function setCoachPeriod(period){
  state.coachPeriod = period;
  state.coachText = '';
  render();
}
function coachReviewText(){
  const s = computeStats();
  const today = todayStr();
  const cutoff = new Date(today + 'T12:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const start = state.coachPeriod === 'hoje' ? today : cutoff.toISOString().slice(0,10);
  const trades = s.allTrades.filter(function(t){ return t.date >= start && t.date <= today; });
  if(!trades.length){
    return 'Ainda não há operações neste período. Registre resultado, setup, emoção, seguiu o plano e risco planejado para eu gerar uma revisão útil.';
  }
  const net = trades.reduce(function(a,t){ return a + tNet(t); }, 0);
  const wins = trades.filter(function(t){ return tNet(t) > 0; }).length;
  const informed = trades.filter(function(t){ return t.seguiuPlano; });
  const followed = informed.filter(function(t){ return t.seguiuPlano === 'sim'; }).length;
  const group = function(keyFn){
    const map = {};
    trades.forEach(function(t){
      const key = keyFn(t);
      if(!key) return;
      if(!map[key]) map[key] = {n:0, net:0};
      map[key].n++; map[key].net += tNet(t);
    });
    return Object.keys(map).map(function(k){ return Object.assign({key:k}, map[k]); });
  };
  const setups = group(function(t){ return t.setup || ''; }).sort(function(a,b){ return b.net-a.net; });
  const errors = group(function(t){ return t.erro || ''; }).sort(function(a,b){ return a.net-b.net; });
  const hours = group(function(t){ return faixaHora(t); }).sort(function(a,b){ return b.net-a.net; });
  const rTrades = trades.filter(function(t){ return Number(t.riscoPlanejado) > 0; });
  const avgR = rTrades.length ? rTrades.reduce(function(a,t){ return a + tNet(t)/Number(t.riscoPlanejado); },0)/rTrades.length : null;
  const lines = [
    'Resultado: ' + signedBRL(net) + ' em ' + trades.length + ' operação(ões), com ' + Math.round(wins/trades.length*100) + '% de acerto.',
    'Adesão ao plano: ' + (informed.length ? Math.round(followed/informed.length*100) + '% (' + followed + '/' + informed.length + ')' : 'não informada') + '.',
    setups.length ? 'Melhor setup: ' + setups[0].key + ' (' + signedBRL(setups[0].net) + ').' : 'Melhor setup: ainda sem setup registrado.',
    errors.length ? 'Ponto de atenção: ' + errors[0].key + ' (' + signedBRL(errors[0].net) + ').' : 'Ponto de atenção: nenhum erro principal registrado.',
    hours.length ? 'Melhor horário: ' + hours[0].key + ' (' + signedBRL(hours[0].net) + ').' : '',
    avgR == null ? 'R médio: informe o risco planejado para calcular.' : 'R médio: ' + avgR.toLocaleString('pt-BR',{maximumFractionDigits:2}) + 'R.'
  ].filter(Boolean);
  lines.push(errors.length
    ? 'Meta prática: reduzir “' + errors[0].key + '” e só operar setup permitido dentro do plano.'
    : (informed.length < trades.length
      ? 'Meta prática: marcar seguiu o plano e risco planejado em todas as operações.'
      : 'Meta prática: manter a disciplina, respeitar STOP e parar no horário definido.'));
  return lines.join('\n');
}
function generateCoachReview(){
  state.coachText = coachReviewText();
  render();
}
function coachHtml(){
  return '<section class="block"><h2>Agente Foccus · coach de disciplina</h2>'
    + '<div class="evo-tabs" style="margin-bottom:12px">'
    + '<button type="button" class="' + (state.coachPeriod === 'hoje' ? 'active' : '') + '" onclick="setCoachPeriod(\'hoje\')">Hoje</button>'
    + '<button type="button" class="' + (state.coachPeriod === 'semana' ? 'active' : '') + '" onclick="setCoachPeriod(\'semana\')">Últimos 7 dias</button>'
    + '</div>'
    + '<button type="button" class="btn btn-primary btn-block" onclick="generateCoachReview()">Gerar revisão</button>'
    + (state.coachText
      ? '<div class="hint" style="white-space:pre-line;margin-top:12px">' + esc(state.coachText) + '</div>'
      : '<div class="hint">Revisão local, sem custo e sem enviar seus dados para fora. Não recomenda compra ou venda.</div>')
    + '</section>';
}

function renderEvolucao(){
  const s = computeStats();
  const streakText = s.streak ? (s.streak.count + (s.streak.sign>0? ' ganhas seguidas' : ' perdidas seguidas')) : '—';
  let html = evoTabsHtml();

  if(state.evoView === 'resumo'){
    html += capitalCard(s) + '<div class="stat-grid">'
      + statCard('Resultado acumulado', fmtBRL(s.resultadoTotal), s.resultadoTotal)
      + statCard('Taxa de acerto', s.winRate+'% · '+s.total+' ops')
      + statCard('Expectativa/op.', fmtBRL(s.expectancy), s.expectancy)
      + statCard('Fator de lucro', s.profitFactor==null ? '—' : s.profitFactor.toLocaleString('pt-BR',{maximumFractionDigits:2}), s.profitFactor==null ? 0 : s.profitFactor-1)
      + '</div>';
    html += coachHtml();
    html += weeklyReviewHtml(s);
    html += renderChartSection();
    return html;
  }

  if(state.evoView === 'desempenho'){
    html += '<div class="stat-grid">'
      + statCard('Ganho médio', fmtBRL(s.avgWin), s.avgWin)
      + statCard('Perda média', s.avgLoss>0 ? fmtBRL(-s.avgLoss) : fmtBRL(0), -s.avgLoss)
      + statCard('Drawdown máximo', s.maxDrawdown>0 ? fmtBRL(-s.maxDrawdown) : fmtBRL(0), -s.maxDrawdown)
      + statCard('Sequência atual', streakText)
      + statCard('Dias registrados', s.allDays.length)
      + statCard('Horas estudadas', fmtHoras(s.horasEstudadas))
      + statCard('Dias sem STOP', sequenciaSemStop(s))
      + '</div>';
    html += '<section class="block"><h2>Ganhas vs. Perdidas</h2>' + renderWinLossBar(s.wins, s.losses) + '</section>';
    html += '<div class="evo-2col">'
      + '<section class="block"><h2>Semanal</h2>' + renderSemana() + '</section>'
      + '<section class="block"><h2>Mensal</h2>' + renderMes() + '</section>'
      + '</div>';
    return html;
  }

  html += '<div class="evo-3col">'
    + '<section class="block"><h2>Por ativo</h2>' + renderPorAtivo(s.allTrades) + '</section>'
    + '<section class="block"><h2>Por setup</h2>' + renderAgrupado(s.allTrades, setupKey, 'Registre operações com setup para ver o resultado por setup.') + '</section>'
    + '<section class="block"><h2>Por horário</h2>' + renderAgrupado(s.allTrades, function(t){ return faixaHora(t) || 'Sem horário'; }, 'Registre operações para ver o resultado por horário.', ORDEM_FAIXAS.concat(['Sem horário'])) + '</section>'
    + '</div>'
    + '<div class="evo-2col">'
    + '<section class="block"><h2>Adesão ao plano</h2>' + renderAgrupado(s.allTrades, function(t){ return t.seguiuPlano === 'sim' ? 'Seguiu o plano' : (t.seguiuPlano === 'nao' ? 'Fora do plano' : 'Não informado'); }, 'Marque se seguiu o plano ao registrar operações.', ['Seguiu o plano','Fora do plano','Não informado']) + '</section>'
    + '<section class="block"><h2>Por erro principal</h2>' + renderAgrupado(s.allTrades.filter(function(t){ return t.erro; }), function(t){ return t.erro; }, 'Marque o erro principal quando houver.') + '</section>'
    + '</div>'
    + '<div class="evo-3col">'
    + '<section class="block"><h2>Por emoção</h2>' + renderAgrupado(s.allTrades, function(t){ return t.emocao || 'Não informado'; }, 'Marque a emoção ao registrar operações.') + '</section>'
    + '<section class="block"><h2>Por direção</h2>' + renderAgrupado(s.allTrades, function(t){ return t.direcao === 'venda' ? 'Venda' : 'Compra'; }, 'Registre operações para ver compra e venda.', ['Compra','Venda']) + '</section>'
    + '<section class="block"><h2>Por dia da semana</h2>' + renderAgrupado(s.allTrades, function(t){
        return ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'][new Date(t.date + 'T12:00:00Z').getUTCDay()];
      }, 'Registre operações para ver os dias da semana.', ['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo']) + '</section>'
    + '<section class="block"><h2>Por contratos</h2>' + renderAgrupado(s.allTrades, function(t){ return hasVal(t.contratos) ? String(t.contratos) + ' contrato(s)' : 'Não informado'; }, 'Informe contratos ao registrar operações.') + '</section>'
    + '</div>';
  return html;
}

function renderConfiguracoes(){
  return '<div class="evo-2col">' + renderSettings() + renderBackup() + '</div>';
}

/* ---------- configurações ---------- */
const CFG_KEY = 'foccus_cfg';
function getCfg(){ try{ return JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; }catch(e){ return {}; } }
function setCfg(patch){
  const merged = Object.assign(getCfg(), patch);
  try{ localStorage.setItem(CFG_KEY, JSON.stringify(merged)); }catch(e){}
  if(mode === 'db' && sbClient && currentUser){
    StorageAdapter.salvarConfiguracoes(merged);
  }
}
function currentTheme(){
  const t = getCfg().theme;
  if(t === 'light' || t === 'dark') return t;
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}
function applyTheme(){
  document.documentElement.setAttribute('data-theme', currentTheme());
}
function toggleTheme(){
  setCfg({theme: currentTheme() === 'dark' ? 'light' : 'dark'});
  applyTheme();
  render();
}
function saveCapital(){
  const v = val('cfgCapital');
  const n = v === '' ? null : parseFloat(v);
  if(n != null && (!isFinite(n) || n <= 0)){ showToast('Informe um valor maior que zero.'); return; }
  setCfg({capital: n});
  showToast(n ? 'Capital salvo.' : 'Capital removido.');
  render();
}
function renderSettings(){
  const cfg = getCfg();
  const cap = (typeof cfg.capital === 'number' && cfg.capital > 0) ? cfg.capital : null;
  const s = computeStats();
  let html = '<section class="block"><h2>Configurações Operacionais</h2>';
  html += '<div class="field"><label>Capital (R$)</label><div class="btn-row">'
    + '<input type="number" step="any" id="cfgCapital" value="'+(cap!=null ? cap : '')+'" placeholder="ex: 5000" style="flex:1;min-width:0">'
    + '<button class="btn btn-primary" onclick="saveCapital()">Salvar</button></div>';
  if(cap != null){
    const pct = s.resultadoTotal / cap * 100;
    html += '<div class="hint">Resultado acumulado: <b class="'+sgnCls(s.resultadoTotal)+'">'+signedBRL(s.resultadoTotal)+'</b> · Retorno: <b class="'+sgnCls(pct)+'">'+(pct>0?'+':'')+pct.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%</b></div>';
  } else {
    html += '<div class="hint">Informe seu capital para acompanhar o retorno percentual.</div>';
  }
  html += '</div>';
  html += '<div class="field"><label>STOP diário (R$)</label><div class="btn-row">'
    + '<input type="number" step="any" id="cfgStop" value="'+stopDiario()+'" style="flex:1;min-width:0">'
    + '<button class="btn btn-primary" onclick="saveStop()">Salvar</button></div>'
    + '<div class="hint">Perda máxima aceita no dia. Ao atingir, o painel alerta e destaca no calendário.</div></div>';
    + '<input type="number" step="any" id="cfgCusto" value="'+(getCfg().custoContrato!=null ? getCfg().custoContrato : 0)+'" style="flex:1;min-width:0">'
    + '<button class="btn btn-primary" onclick="saveCusto()">Salvar</button></div>'
    + '<div class="hint">Corretagem + emolumentos por contrato (ida e volta). Deixe 0 para não descontar.</div></div>';
  html += '</section>';
  return html;
}

/* ---------- backup (exportar / importar) ---------- */
const BACKUP_KEY = 'foccus_last_export';
function lastExportLabel(){
  try{ const v = localStorage.getItem(BACKUP_KEY); return v ? fmtDateBR(v) : null; }catch(e){ return null; }
}
function renderBackup(){
  const last = lastExportLabel();
  const where = (mode === 'db')
    ? 'Seus dados estão sincronizados na nuvem (' + esc(currentUser ? currentUser.email : '') + '). Você também pode guardar uma cópia em arquivo JSON.'
    : 'Seus dados ficam salvos neste navegador. Exporte um backup em JSON regularmente para manter uma cópia externa segura.';
  return '<section class="block"><h2>Backup &amp; Restauração</h2>'
    + '<p class="hint" style="margin:0 0 8px;font-size:13px">'+where+'</p>'
    + '<p class="hint" style="margin:0 0 14px;font-size:12.5px"><b>Status:</b> '+(last ? 'Último backup em '+last : 'Nenhum backup exportado ainda.')+'</p>'
    + '<div class="btn-row"><button class="btn btn-primary" style="flex:1" onclick="exportData()">Exportar JSON</button>'
    + '<button class="btn btn-ghost" style="flex:1" onclick="exportTradesCsv()">Exportar CSV</button>'
    + '<button class="btn btn-ghost" style="flex:1" onclick="exportMonthlyReport()">Relatório mensal</button></div>'
    + '<div class="btn-row" style="margin-top:8px">'
    + '<button class="btn btn-ghost" style="flex:1" onclick="pickBackupFile()">Importar JSON</button></div>'
    + '<input type="file" id="importFile" accept=".json,application/json" style="display:none" onchange="importFileChosen(this)">'
    + '<div class="field" style="margin-top:14px"><label>Backup versionado na nuvem</label>'
    + '<div class="btn-row"><button class="btn btn-primary" style="flex:1" onclick="createCloudBackup()">Criar backup agora</button>'
    + '<button class="btn btn-ghost" style="flex:1" onclick="listCloudBackups()">Ver backups</button></div>'
    + '<div class="hint">Cada backup guarda dias, operações e configurações. Restaurar mescla com os dados atuais.</div>'
    + '<div id="cloudBackupsList"></div></div>'
    + '<div class="field" style="margin-top:14px"><label>Importar operações (Profit/corretora)</label>'
    + '<div class="btn-row"><button class="btn btn-primary" style="flex:1" onclick="pickTradesFile()">Importar CSV / Excel</button></div>'
    + '<div class="hint">Reconhece data, ativo, direção, contratos, pontos, resultado e horário. Duplicidades são ignoradas.</div>'
    + '<input type="file" id="importTradesFile" accept=".csv,.tsv,.txt,.xlsx,.xls" style="display:none" onchange="importTradesChosen(this)"></div>'
    + '</section>';
}
async function exportData(){
  if(!Object.keys(days).length){ showToast('Ainda não há dados para exportar.'); return; }
  const payload = {app:'foccus-trading', version:1, exportedAt:new Date().toISOString(), days:days};
  const text = JSON.stringify(payload, null, 2);
  const filename = 'foccus-trading-backup-' + todayStr() + '.json';
  try{
    const blob = new Blob([text], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 3000);
  }catch(e){
    console.error(e);
    showToast('Não foi possível exportar.');
    return;
  }
  try{ localStorage.setItem(BACKUP_KEY, todayStr()); }catch(e){}
  showToast('Backup exportado.');
  render();
}

function downloadText(filename, text, type){
  const blob = new Blob([text], {type: type || 'text/plain;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 3000);
}
function exportTradesCsv(){
  const rows = [['data','hora','ativo','direcao','contratos','pontos','resultado','setup','seguiu_plano','erro','emocao','risco_planejado','notas']];
  Object.keys(days).sort().forEach(function(date){
    (days[date].trades || []).forEach(function(t){
      rows.push([date,t.hora||'',t.ativo||'',t.direcao||'',t.contratos||'',t.pontos||'',tNet(t).toFixed(2),t.setup||'',t.seguiuPlano||'',t.erro||'',t.emocao||'',t.riscoPlanejado||'',String(t.notas||'').replace(/\n/g,' ')]);
    });
  });
  if(rows.length < 2){ showToast('Ainda não há operações para exportar.'); return; }
  const csv = rows.map(function(r){
    return r.map(function(v){ return '"' + String(v).replace(/"/g,'""') + '"'; }).join(';');
  }).join('\n');
  downloadText('foccus-operacoes-' + todayStr() + '.csv', '\ufeff' + csv, 'text/csv;charset=utf-8');
  showToast('CSV exportado.');
}
function exportMonthlyReport(){
  const s = computeStats();
  const cur = mesResumo(0);
  const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório Foccus Trading</title>'
    + '<style>body{font-family:Arial,sans-serif;margin:40px;color:#17130e}h1{margin-bottom:4px}.muted{color:#666}table{border-collapse:collapse;width:100%;margin-top:24px}td,th{border-bottom:1px solid #ddd;padding:10px;text-align:left}.pos{color:#16803c}.neg{color:#c62828}</style></head><body>'
    + '<h1>FOCCUS TRADING</h1><p class="muted">Relatório mensal · ' + esc(cur.nome) + '</p>'
    + '<table><tr><th>Indicador</th><th>Valor</th></tr>'
    + '<tr><td>Resultado do mês</td><td class="' + sgnCls(cur.net) + '">' + signedBRL(cur.net) + '</td></tr>'
    + '<tr><td>Operações</td><td>' + cur.nOps + ' em ' + cur.diasOp + ' dia(s)</td></tr>'
    + '<tr><td>Taxa de acerto do mês</td><td>' + (cur.rate == null ? '—' : cur.rate + '%') + '</td></tr>'
    + '<tr><td>Dias no STOP</td><td>' + cur.stops + '</td></tr>'
    + '<tr><td>Resultado acumulado</td><td class="' + sgnCls(s.resultadoTotal) + '">' + signedBRL(s.resultadoTotal) + '</td></tr>'
    + '<tr><td>Expectativa por operação</td><td>' + fmtBRL(s.expectancy) + '</td></tr>'
    + '<tr><td>Fator de lucro</td><td>' + (s.profitFactor == null ? '—' : s.profitFactor.toLocaleString('pt-BR',{maximumFractionDigits:2})) + '</td></tr>'
    + '<tr><td>Drawdown máximo</td><td>' + fmtBRL(-s.maxDrawdown) + '</td></tr></table>'
    + '<p class="muted">Gerado em ' + new Date().toLocaleString('pt-BR') + '. Use Imprimir → Salvar como PDF.</p>'
    + '<script>window.onload=function(){window.print()}<\/script></body></html>';
  const blob = new Blob([html], {type:'text/html;charset=utf-8'});
  window.open(URL.createObjectURL(blob), '_blank', 'noopener');
}
function pickBackupFile(){
  const el = document.getElementById('importFile');
  if(el) el.click();
}
function sanitizeId(id, prefix){
  return (typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)) ? id : prefix + Date.now() + '_' + Math.floor(Math.random()*100000);
}
function impNum(v){ return (v==null || v==='' || !isFinite(Number(v))) ? null : Number(v); }
function impStr(v, max){ return typeof v === 'string' ? v.slice(0, max) : ''; }
function cleanTrade(t){
  if(!t || typeof t !== 'object') return null;
  const r = Number(t.resultado);
  if(t.resultado == null || t.resultado === '' || !isFinite(r)) return null;
  const out = {
    id: sanitizeId(t.id, 'tr_'),
    ativo: impStr(t.ativo, 30).toUpperCase() || 'ATIVO',
    direcao: t.direcao === 'venda' ? 'venda' : 'compra',
    contratos: impNum(t.contratos), pontos: impNum(t.pontos), valorPonto: impNum(t.valorPonto),
    entrada: impNum(t.entrada), saida: impNum(t.saida),
    resultado: r,
    setup: impStr(t.setup, 100), emocao: impStr(t.emocao, 30), notas: impStr(t.notas, 2000),
    seguiuPlano: ['sim','nao'].indexOf(t.seguiuPlano) >= 0 ? t.seguiuPlano : '', erro: impStr(t.erro, 60),
    riscoPlanejado: impNum(t.riscoPlanejado), taxas: impNum(t.taxas), parciais: impStr(t.parciais, 200), screenshotPath: impStr(t.screenshotPath, 300),
    criadoEm: impStr(t.criadoEm, 40)
  };
  if(['WIN','WDO','Forex','Outro'].indexOf(t.classe) >= 0) out.classe = t.classe;
  if(t.editadoEm) out.editadoEm = impStr(t.editadoEm, 40);
  if(t.hora) out.hora = impStr(t.hora, 5);
  return out;
}
function cleanEstudo(e){
  if(!e || typeof e !== 'object') return null;
  return {
    id: sanitizeId(e.id, 'es_'),
    tipo: ['replay','teorico','revisao','mentoria'].indexOf(e.tipo) >= 0 ? e.tipo : 'teorico',
    duracao: impNum(e.duracao),
    tema: impStr(e.tema, 200), ativo: impStr(e.ativo, 30),
    acertos: impStr(e.acertos, 2000), erros: impStr(e.erros, 2000), proximoPasso: impStr(e.proximoPasso, 300),
    criadoEm: impStr(e.criadoEm, 40)
  };
}
function cleanEvento(e){
  if(!e || typeof e !== 'object') return null;
  return {
    id: sanitizeId(e.id, 'ev_'),
    hora: impStr(e.hora, 5),
    nome: impStr(e.nome, 200),
    impacto: ['alto','medio','baixo'].indexOf(e.impacto) >= 0 ? e.impacto : 'baixo',
    criadoEm: impStr(e.criadoEm, 40)
  };
}
function cleanDay(date, d){
  if(!d || typeof d !== 'object') return null;
  const r = (d.rotina && typeof d.rotina === 'object') ? d.rotina : {};
  const humor = impNum(r.humor);
  return {
    date: date,
    rotina: {
      horasTrading: impNum(r.horasTrading), sono: impNum(r.sono),
      humor: (humor!=null && humor>=1 && humor<=5) ? Math.round(humor) : null,
      tarefas: impStr(r.tarefas, 300), horas99: impNum(r.horas99), ganho99: impNum(r.ganho99),
      plano: (r.plano && typeof r.plano === 'object') ? {
        meta: impNum(r.plano.meta), stop: impNum(r.plano.stop), maxOps: impNum(r.plano.maxOps),
        maxContratos: impNum(r.plano.maxContratos), horaParar: impStr(r.plano.horaParar, 5),
        setups: impStr(r.plano.setups, 300), salvoEm: impStr(r.plano.salvoEm, 40)
      } : null
    },
    diario: impStr(d.diario, 20000),
    trades: (Array.isArray(d.trades) ? d.trades : []).slice(0, 500).map(cleanTrade).filter(Boolean),
    estudos: (Array.isArray(d.estudos) ? d.estudos : []).slice(0, 200).map(cleanEstudo).filter(Boolean),
    eventos: (Array.isArray(d.eventos) ? d.eventos : []).slice(0, 200).map(cleanEvento).filter(Boolean),
    checklist: cleanChecklist(d.checklist)
  };
}
function mergeDay(existing, inc){
  if(!existing) return Object.assign({}, inc, {updatedAt:new Date().toISOString()});
  const checklistMerged = Object.assign({}, inc.checklist||{}, existing.checklist||{});
  const ids = {};
  (existing.trades||[]).forEach(function(t){ ids[t.id] = true; });
  const eids = {};
  (existing.estudos||[]).forEach(function(e){ eids[e.id] = true; });
  const er = existing.rotina || {};
  const rotina = Object.assign({}, inc.rotina);
  Object.keys(er).forEach(function(k){ if(er[k] != null && er[k] !== '') rotina[k] = er[k]; });
  return Object.assign({}, existing, {
    date: inc.date, rotina: rotina,
    diario: (existing.diario && existing.diario.trim()) ? existing.diario : inc.diario,
    trades: (existing.trades||[]).concat(inc.trades.filter(function(t){ return !ids[t.id]; })),
    estudos: (existing.estudos||[]).concat(inc.estudos.filter(function(e){ return !eids[e.id]; })),
    eventos: (existing.eventos||[]).concat((inc.eventos||[]).filter(function(e){ return !(existing.eventos||[]).some(function(x){ return x.id===e.id; }); })),
    checklist: checklistMerged,
    updatedAt: new Date().toISOString()
  });
}


async function createCloudBackup(){
  if(!sbClient || !currentUser){ showToast('Entre na sua conta para criar backup na nuvem.'); return; }
  const payload = {version:1, exportedAt:new Date().toISOString(), days:days, cfg:getCfg()};
  const { error } = await sbClient.from('cloud_backups').insert({
    user_id: currentUser.id,
    label: 'Backup ' + new Date().toLocaleString('pt-BR'),
    payload: payload
  });
  if(error){ console.error(error); showToast('Não foi possível criar o backup na nuvem.'); return; }
  try{ localStorage.setItem(BACKUP_KEY, todayStr()); }catch(e){}
  showToast('Backup na nuvem criado.');
  listCloudBackups();
}
async function listCloudBackups(){
  const el = document.getElementById('cloudBackupsList');
  if(!el) return;
  if(!sbClient || !currentUser){ el.innerHTML = '<div class="hint">Entre na sua conta para ver backups.</div>'; return; }
  el.innerHTML = '<div class="hint">Carregando backups…</div>';
  const { data, error } = await sbClient.from('cloud_backups')
    .select('id,label,created_at').order('created_at',{ascending:false}).limit(10);
  if(error){ el.innerHTML = '<div class="hint">Não foi possível carregar os backups.</div>'; return; }
  if(!data.length){ el.innerHTML = '<div class="hint">Nenhum backup na nuvem ainda.</div>'; return; }
  el.innerHTML = data.map(function(b){
    return '<div class="plan-chip" style="display:flex;justify-content:space-between;gap:8px;margin-top:6px"><span>'
      + esc(b.label) + '</span><button type="button" class="link-btn" onclick="restoreCloudBackup(\'' + b.id + '\')">Restaurar</button></div>';
  }).join('');
}
async function restoreCloudBackup(id){
  if(!confirm('Restaurar este backup? Os dados serão mesclados com os atuais.')) return;
  const { data, error } = await sbClient.from('cloud_backups')
    .select('payload').eq('id', id).maybeSingle();
  if(error || !data){ showToast('Backup não encontrado.'); return; }
  await importFromText(JSON.stringify(data.payload));
}
function pickTradesFile(){
  const el = document.getElementById('importTradesFile');
  if(el) el.click();
}
function normHeader(v){
  return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
}
function parseBrNumber(v){
  if(typeof v === 'number') return v;
  let t = String(v == null ? '' : v).trim().replace(/R\$/g,'').replace(/\s/g,'');
  if(!t) return null;
  if(t.indexOf(',') >= 0) t = t.replace(/\./g,'').replace(',','.');
  const n = Number(t);
  return isFinite(n) ? n : null;
}
function parseImportDate(v){
  if(v instanceof Date && !isNaN(v)) return v.toISOString().slice(0,10);
  const t = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if(m) return m[1] + '-' + m[2] + '-' + m[3];
  m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(t);
  if(m){
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return y + '-' + m[2].padStart(2,'0') + '-' + m[1].padStart(2,'0');
  }
  return null;
}
function rowsToImportedTrades(rows){
  if(!rows.length) return [];
  const headers = rows[0].map(normHeader);
  const find = function(names){
    for(const name of names){
      const i = headers.indexOf(name);
      if(i >= 0) return i;
    }
    return -1;
  };
  const idx = {
    date: find(['data','date','datapregao','dataoperacao','abertura']),
    ativo: find(['ativo','symbol','papel','instrumento','contratoativo']),
    direcao: find(['direcao','lado','tipo','compravenda','operacao']),
    contratos: find(['contratos','quantidade','qtd','lotes','volume']),
    pontos: find(['pontos','pips','pontuacao']),
    resultado: find(['resultado','lucro','prejuizo','resultadoliquido','valor','financeiro','pl']),
    hora: find(['hora','horario','time']),
    entrada: find(['entrada','precoentrada','precomedioentrada']),
    saida: find(['saida','precosaida','precomediosaida']),
    setup: find(['setup','estrategia'])
  };
  if(idx.resultado < 0) throw new Error('Coluna de resultado não encontrada.');
  const out = [];
  rows.slice(1).forEach(function(row, n){
    const resultado = parseBrNumber(row[idx.resultado]);
    if(resultado == null) return;
    const date = (idx.date >= 0 && parseImportDate(row[idx.date])) || todayStr();
    const ativoRaw = idx.ativo >= 0 ? String(row[idx.ativo] || '').trim().toUpperCase() : 'WIN';
    const ativo = ativoRaw.indexOf('WDO') === 0 ? 'WDO' : (ativoRaw.indexOf('WIN') === 0 ? 'WIN' : (ativoRaw || 'WIN'));
    const dirRaw = idx.direcao >= 0 ? String(row[idx.direcao] || '').toLowerCase() : '';
    const horaRaw = idx.hora >= 0 ? String(row[idx.hora] || '') : String(row[idx.date] || '');
    const hm = /(\d{1,2}):(\d{2})/.exec(horaRaw);
    out.push({
      date: date,
      trade: {
        id: 'imp_' + date.replace(/-/g,'') + '_' + n + '_' + Math.abs(Math.round(resultado*100)),
        ativo: ativo, classe: ativo === 'WIN' || ativo === 'WDO' ? ativo : 'Outro',
        direcao: /venda|sell|short/.test(dirRaw) ? 'venda' : 'compra',
        contratos: idx.contratos >= 0 ? parseBrNumber(row[idx.contratos]) : null,
        pontos: idx.pontos >= 0 ? parseBrNumber(row[idx.pontos]) : null,
        valorPonto: ativo === 'WIN' ? 0.2 : (ativo === 'WDO' ? 10 : null),
        entrada: idx.entrada >= 0 ? parseBrNumber(row[idx.entrada]) : null,
        saida: idx.saida >= 0 ? parseBrNumber(row[idx.saida]) : null,
        resultado: resultado,
        setup: idx.setup >= 0 ? String(row[idx.setup] || '').trim() : '',
        emocao: '', notas: 'Importado de arquivo', hora: hm ? hm[1].padStart(2,'0') + ':' + hm[2] : '',
        seguiuPlano: '', erro: '', riscoPlanejado: null, screenshotPath: '',
        criadoEm: new Date().toISOString()
      }
    });
  });
  return out;
}
function parseDelimited(text){
  const lines = text.split(/\r?\n/).filter(function(l){ return l.trim(); });
  if(!lines.length) return [];
  const counts = [';','\t',','].map(function(d){ return lines[0].split(d).length; });
  const delim = [';','\t',','][counts.indexOf(Math.max.apply(null, counts))];
  return lines.map(function(line){
    const cells = []; let cur = ''; let quoted = false;
    for(let i=0;i<line.length;i++){
      const ch = line[i];
      if(ch === '"'){ quoted = !quoted; continue; }
      if(ch === delim && !quoted){ cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  });
}
async function importTradesChosen(input){
  const file = input.files && input.files[0];
  input.value = '';
  if(!file) return;
  try{
    let rows;
    if(/\.xlsx?$/i.test(file.name)){
      if(!window.XLSX){
        await new Promise(function(resolve, reject){
          const script = document.createElement('script');
          script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
          script.onload = resolve; script.onerror = reject;
          document.head.appendChild(script);
        });
      }
      const wb = window.XLSX.read(await file.arrayBuffer(), {type:'array', cellDates:true});
      rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, raw:true, defval:''});
    } else {
      rows = parseDelimited(await file.text());
    }
    const imported = rowsToImportedTrades(rows);
    if(!imported.length){ showToast('Nenhuma operação reconhecida no arquivo.'); return; }
    const total = imported.reduce(function(a,x){ return a + x.trade.resultado; }, 0);
    if(!confirm('Importar ' + imported.length + ' operação(ões), resultado total ' + signedBRL(total) + '? Duplicidades serão ignoradas.')) return;
    const signature = function(date, t){
      return [date,t.ativo,t.hora || '',t.contratos || '',Number(t.resultado).toFixed(2)].join('|');
    };
    const seen = {};
    Object.keys(days).forEach(function(date){
      (days[date].trades || []).forEach(function(t){ seen[signature(date,t)] = true; });
    });
    const byDate = {};
    let added = 0, skipped = 0;
    imported.forEach(function(item){
      const sig = signature(item.date, item.trade);
      if(seen[sig]){ skipped++; return; }
      seen[sig] = true;
      if(!byDate[item.date]) byDate[item.date] = [];
      byDate[item.date].push(item.trade);
      added++;
    });
    for(const date of Object.keys(byDate)){
      const existing = days[date] || {date:date, rotina:{}, diario:'', trades:[]};
      await persistDay(date, Object.assign({}, existing, {
        date: date, trades: (existing.trades || []).concat(byDate[date]),
        updatedAt: new Date().toISOString()
      }));
    }
    showToast(added + ' operação(ões) importada(s)' + (skipped ? ' · ' + skipped + ' duplicada(s) ignorada(s)' : '') + '.');
    render();
  }catch(e){
    console.error(e);
    showToast('Não foi possível importar. Confira se o arquivo tem coluna de resultado.');
  }
}
function importFileChosen(input){
  const file = input.files && input.files[0];
  input.value = '';
  if(!file) return;
  if(file.size > 5*1024*1024){ showToast('Arquivo grande demais para importar.'); return; }
  const reader = new FileReader();
  reader.onerror = function(){ showToast('Não foi possível ler o arquivo.'); };
  reader.onload = function(){ importFromText(String(reader.result||'')); };
  reader.readAsText(file);
}
async function importFromText(text){
  let parsed;
  try{ parsed = JSON.parse(text); }catch(e){ showToast('Arquivo inválido. Use um backup exportado pelo painel.'); return; }
  const src = (parsed && typeof parsed === 'object' && parsed.days && typeof parsed.days === 'object') ? parsed.days : null;
  if(!src){ showToast('Arquivo inválido. Use um backup exportado pelo painel.'); return; }
  const incoming = {};
  const dates = Object.keys(src).filter(function(k){ return /^\d{4}-\d{2}-\d{2}$/.test(k); }).slice(0, 3700);
  dates.forEach(function(k){ const c = cleanDay(k, src[k]); if(c) incoming[k] = c; });
  const keys = Object.keys(incoming);
  if(!keys.length){ showToast('Nenhum dia válido encontrado no arquivo.'); return; }
  const merged = {};
  keys.forEach(function(k){ merged[k] = mergeDay(days[k], incoming[k]); });

  Object.keys(merged).forEach(function(k){ days[k] = merged[k]; });
  saveLocal();
  render();

  if(mode === 'db' && sbClient && currentUser){
    try{
      await StorageAdapter.salvarLoteDias(merged);
    }catch(e){
      console.error(e);
      showToast('Erro ao enviar backup para a nuvem. Tente novamente.');
      return;
    }
  }
  showToast('Backup importado: '+keys.length+(keys.length===1?' dia.':' dias.'));
}

const PRESERVE_FIELD_IDS = ['diarioText','planMeta','planStop','planMaxOps','planMaxContratos','planHoraParar','planSetups','calcAtivo','calcRisco','calcStopPontos','alertMinImportance','alertCountries','alertLeads','alertDailySummary','alertQuietStart','alertQuietEnd'];
function captureDrafts(){
  const drafts = {};
  PRESERVE_FIELD_IDS.forEach(function(id){
    const el = document.getElementById(id);
    if(el) drafts[id] = el.value;
  });
  document.querySelectorAll('input[id^="t"], select[id^="t"], textarea[id^="t"]').forEach(function(el){
    if(el.id && el.type !== 'file') drafts[el.id] = el.value;
  });
  const active = document.activeElement;
  return {
    drafts: drafts,
    activeId: active && active.id ? active.id : null,
    selectionStart: active && typeof active.selectionStart === 'number' ? active.selectionStart : null,
    selectionEnd: active && typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
    scrollY: window.scrollY
  };
}
function restoreDrafts(snapshot){
  if(!snapshot) return;
  Object.keys(snapshot.drafts).forEach(function(id){
    const el = document.getElementById(id);
    if(el && el.type !== 'file') el.value = snapshot.drafts[id];
  });
  if(snapshot.activeId){
    const active = document.getElementById(snapshot.activeId);
    if(active && document.contains(active)){
      active.focus({preventScroll:true});
      if(snapshot.selectionStart != null && active.setSelectionRange){
        try{ active.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd); }catch(e){}
      }
    }
  }
  window.scrollTo(0, snapshot.scrollY);
}
let preserveNextRender = true;
function render(){
  const app = document.getElementById('app');
  const snapshot = preserveNextRender ? captureDrafts() : null;
  preserveNextRender = true;
  if(state.loading){
    app.innerHTML = '<div class="app-shell">' + renderSidebar() + '<div class="workspace">' + renderTopbar() + '<main class="content"><div class="loading-screen">Sincronizando seu terminal…</div></main></div></div>' + renderMobileNav();
    return;
  }
  let body = '';
  if(state.tab==='hoje') body = renderHoje();
  else if(state.tab==='trades') body = renderTrades();
  else if(state.tab==='calendario') body = renderCalendario();
  else if(state.tab==='estudos') body = renderEstudos();
  else if(state.tab==='diario') body = renderDiario();
  else if(state.tab==='configuracoes') body = renderConfiguracoes();
  else body = renderEvolucao();
  const notice = state.notice ? '<div class="notice" role="status">'+esc(state.notice)+'</div>' : '';
  app.innerHTML = '<div class="app-shell">'
    + renderSidebar()
    + '<div class="workspace">'
    + renderTopbar()
    + '<main class="content">'+notice+body+'</main>'
    + '</div></div>'
    + renderMobileNav();
  if(state.tab==='evolucao') initChartInteraction();
  if(state.tab==='hoje'){ initEconomicCalendar(); refreshEconomicAlertsStatus(); loadNextEconomicEvent(); }
  restoreDrafts(snapshot);
  updateRiskCalculator();
  updatePreview();
}

/* ---------- actions ---------- */
function setTab(tab){
  preserveNextRender = false;
  state.tab = tab;
  state.menuOpen = false;
  state.tradeFormOpen = false;
  state.editTrade = null;
  state.estudoFormOpen = (tab === 'estudos');
  render();
  window.scrollTo(0,0);
}
function setDate(d){ state.selectedDate = d || todayStr(); render(); }
function toggleTradeForm(open){ state.tradeFormOpen = open; if(open) state.editTrade = null; render(); }
function toggleEstudoForm(open){ state.estudoFormOpen = open; render(); }
function onClasseChange(){
  const c = val('tClasse');
  const w = document.getElementById('tAtivoWrap');
  if(w) w.style.display = (c==='Forex' || c==='Outro') ? 'block' : 'none';
  const vp = document.getElementById('tValorPonto');
  if(vp) vp.value = c==='WIN' ? '0.2' : (c==='WDO' ? '10' : '');
  recalcResultado();
}
function recalcResultado(){
  const resEl = document.getElementById('tResultado');
  const hint = document.getElementById('tHint');
  if(!resEl || resEl.dataset.manual === '1') return;
  const c = num('tContratos'), p = num('tPontos'), v = num('tValorPonto');
  const ok = [c,p,v].every(function(x){ return x!=null && !isNaN(x); });
  if(ok){
    resEl.value = String(Math.round(p*c*v*100)/100);
    if(hint) hint.textContent = 'Estimativa bruta (pontos × contratos × valor do ponto), sem corretagem e taxas. Edite o valor se quiser o líquido.';
  } else {
    resEl.value = '';
    if(hint) hint.textContent = '';
  }
}
function onResultadoInput(){
  const el = document.getElementById('tResultado');
  const hint = document.getElementById('tHint');
  if(el.value === ''){
    el.dataset.manual = '';
    recalcResultado();
  } else {
    el.dataset.manual = '1';
    if(hint) hint.textContent = '';
  }
}
function setChartPeriod(p){ state.chartPeriod = p; render(); }
function setChartMode(m){ state.chartMode = m; render(); }

async function saveDia(){
  const date = state.selectedDate;
  const existing = days[date] || {date:date, rotina:{}, diario:'', trades:[]};
  const rotina = Object.assign({}, existing.rotina || {});
  if(document.getElementById('horasTrading')){
    Object.assign(rotina, {horasTrading: num('horasTrading'), sono: num('sono'), humor: parseInt(val('humor')||'3',10), tarefas: val('tarefas')});
  }
  const diario = val('diarioText');
  const updated = Object.assign({}, existing, {date:date, rotina:rotina, diario:diario, trades:existing.trades||[], updatedAt:new Date().toISOString()});
  await persistDay(date, updated);
  showToast('Dia salvo.');
}
function tradeClasse(t){
  if(t.classe) return t.classe;
  const n = normAtivo(t.ativo);
  return (n==='WIN' || n==='WDO') ? n : 'Outro';
}
function readTradeFields(origAtivo){
  const classe = val('tClasse') || 'WIN';
  const ativoTxt = val('tAtivo').trim();
  const resultadoRaw = val('tResultado');
  if(classe==='Outro' && !ativoTxt){ showToast('Informe o ativo.'); return null; }
  if(resultadoRaw===''){ showToast('Preencha o resultado em R$.'); return null; }
  let ativo;
  if(classe==='Forex' || classe==='Outro') ativo = ativoTxt || 'FOREX';
  else ativo = (origAtivo && normAtivo(origAtivo)===classe) ? origAtivo : classe;
  return {
    ativo: ativo.toUpperCase(), classe: classe, direcao: val('tDirecao'),
    contratos: num('tContratos'), pontos: num('tPontos'), valorPonto: num('tValorPonto'),
    entrada: num('tEntrada'), saida: num('tSaida'),
    resultado: parseFloat(resultadoRaw),
    setup: val('tSetup'), emocao: val('tEmocao'), notas: val('tNotas'), hora: val('tHora'),
    seguiuPlano: val('tSeguiuPlano'), erro: val('tErro'), riscoPlanejado: num('tRiscoPlanejado'), taxas: num('tTaxas'), parciais: val('tParciais').trim()
  };
}

async function uploadTradeScreenshot(tradeId){
  const input = document.getElementById('tScreenshot');
  const file = input && input.files && input.files[0];
  if(!file) return null;
  if(!sbClient || !currentUser){
    showToast('Entre na sua conta para anexar o print. A operação será salva sem imagem.');
    return null;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(function(res){ canvas.toBlob(res, 'image/jpeg', 0.82); });
  if(!blob) throw new Error('Não foi possível comprimir a imagem.');
  const path = currentUser.id + '/' + tradeId + '.jpg';
  const { error } = await sbClient.storage.from('trade-screenshots')
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if(error) throw error;
  return path;
}

function removeTradeScreenshot(){
  const el = document.getElementById('tRemoveScreenshot');
  if(el) el.value = '1';
  showToast('O print será removido ao salvar a operação.');
}
async function openTradeScreenshot(path){
  if(!sbClient || !currentUser){ showToast('Entre na sua conta para ver o print.'); return; }
  const { data, error } = await sbClient.storage.from('trade-screenshots')
    .createSignedUrl(path, 3600);
  if(error || !data){ showToast('Não foi possível abrir o print.'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}
async function addTrade(){
  const f = readTradeFields(null);
  if(!f) return;
  const date = state.selectedDate;
  const dayTrades = (days[date] && days[date].trades) || [];
  const warnings = disciplineWarnings(date, f).filter(function(w){ return w.text.indexOf('Checklist') !== 0; });
  const ackKey = date + '|' + warnings.map(function(w){ return w.text; }).join('|');
  if(warnings.length && state.disciplineAck !== ackKey){
    state.disciplineAck = ackKey;
    clearTimeout(state.disciplineTimer);
    state.disciplineTimer = setTimeout(function(){ state.disciplineAck = null; }, 8000);
    showToast(warnings[0].text + ' Toque em Salvar de novo para confirmar.');
    return;
  }
  state.disciplineAck = null;
  const trade = Object.assign({ id: 'tr_'+Date.now()+'_'+Math.floor(Math.random()*1000) }, f, { criadoEm: new Date().toISOString() });
  try{
    const screenshotPath = await uploadTradeScreenshot(trade.id);
    if(screenshotPath) trade.screenshotPath = screenshotPath;
  }catch(e){ console.error(e); showToast('Operação salva, mas o print não foi enviado.'); }
  const existing = days[date] || {date:date, rotina:{}, diario:'', trades:[]};
  const trades = (existing.trades||[]).concat([trade]);
  const updated = Object.assign({}, existing, {date:date, trades:trades, updatedAt:new Date().toISOString()});
  state.tradeFormOpen = false;
  await persistDay(date, updated);
  showToast('Operação registrada.');
}
function startEditTrade(date, id){
  state.editTrade = {date:date, id:id};
  state.tradeFormOpen = false;
  render();
}
function cancelEditTrade(){ state.editTrade = null; render(); }
async function saveTradeEdit(){
  const et = state.editTrade;
  if(!et) return;
  const oldDay = days[et.date];
  if(!oldDay){ state.editTrade = null; render(); return; }
  const orig = (oldDay.trades||[]).filter(function(t){ return t.id===et.id; })[0];
  if(!orig){ state.editTrade = null; render(); return; }
  const f = readTradeFields(orig.ativo);
  if(!f) return;
  const newDate = val('tData') || et.date;
  const now = new Date().toISOString();
  const edited = Object.assign({}, orig, f, { editadoEm: now });
  try{
    const screenshotPath = await uploadTradeScreenshot(orig.id);
    if(screenshotPath) edited.screenshotPath = screenshotPath;
    if(val('tRemoveScreenshot') === '1' && orig.screenshotPath && sbClient){
      await sbClient.storage.from('trade-screenshots').remove([orig.screenshotPath]);
      edited.screenshotPath = '';
    }
  }catch(e){ console.error(e); showToast('Operação salva, mas o print não foi atualizado.'); }
  state.editTrade = null;
  if(newDate === et.date){
    const trades = (oldDay.trades||[]).map(function(t){ return t.id===et.id ? edited : t; });
    await persistDay(et.date, Object.assign({}, oldDay, {trades:trades, updatedAt:now}));
  } else {
    const nd = days[newDate] || {date:newDate, rotina:{}, diario:'', trades:[]};
    await persistDay(newDate, Object.assign({}, nd, {date:newDate, trades:(nd.trades||[]).concat([edited]), updatedAt:now}));
    const od = days[et.date] || oldDay;
    await persistDay(et.date, Object.assign({}, od, {trades:(od.trades||[]).filter(function(t){ return t.id!==et.id; }), updatedAt:now}));
  }
  showToast('Operação atualizada.');
}
async function deleteTradeAction(date, id){
  const existing = days[date];
  if(!existing) return;
  const trades = (existing.trades||[]).filter(function(t){ return t.id!==id; });
  const updated = Object.assign({}, existing, {trades:trades, updatedAt:new Date().toISOString()});
  await persistDay(date, updated);
  showToast('Operação excluída.');
}
async function addEstudo(){
  const tema = val('eTema').trim();
  if(!tema){ showToast('Descreva o tema/foco da sessão.'); return; }
  const date = state.selectedDate;
  const duracaoRaw = val('eDuracao');
  const estudo = {
    id: 'es_'+Date.now()+'_'+Math.floor(Math.random()*1000),
    tipo: val('eTipo'), duracao: duracaoRaw===''?null:parseFloat(duracaoRaw),
    tema: tema, ativo: val('eAtivo').trim(),
    acertos: val('eAcertos'), erros: val('eErros'), proximoPasso: val('eProximo'),
    criadoEm: new Date().toISOString()
  };
  const existing = days[date] || {date:date, rotina:{}, diario:'', trades:[], estudos:[]};
  const estudos = (existing.estudos||[]).concat([estudo]);
  const updated = Object.assign({}, existing, {date:date, estudos:estudos, updatedAt:new Date().toISOString()});
  state.estudoFormOpen = false;
  state.estudoTimer = {running:false, acc:0, startedAt:0, hours:null};
  await persistDay(date, updated);
  showToast('Sessão de estudo registrada.');
}
async function deleteEstudoAction(date, id){
  const existing = days[date];
  if(!existing) return;
  const estudos = (existing.estudos||[]).filter(function(e){ return e.id!==id; });
  const updated = Object.assign({}, existing, {estudos:estudos, updatedAt:new Date().toISOString()});
  await persistDay(date, updated);
  showToast('Sessão excluída.');
}
async function deleteEventoAction(date, id){
  const existing = days[date];
  if(!existing) return;
  const eventos = (existing.eventos||[]).filter(function(e){ return e.id!==id; });
  const updated = Object.assign({}, existing, {eventos:eventos, updatedAt:new Date().toISOString()});
  await persistDay(date, updated);
  showToast('Evento excluído.');
}

/* ---------- init ---------- */
let deferredInstallPrompt = null;
const installAppButton = document.getElementById('btn-install-app');
window.addEventListener('beforeinstallprompt', function(event){
  event.preventDefault();
  deferredInstallPrompt = event;
  if (installAppButton) installAppButton.classList.remove('hidden');
});
const isIosDevice = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandaloneApp = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
if (isIosDevice && !isStandaloneApp && installAppButton) installAppButton.classList.remove('hidden');
function showIosInstallHelp(){
  const old = document.getElementById('ios-install-help');
  if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'ios-install-help';
  box.setAttribute('role','dialog');
  box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:20px;';
  box.innerHTML = '<div style="max-width:420px;width:100%;background:#14181f;color:#f2ead8;border:1px solid #c8962e;border-radius:16px;padding:22px;font-family:inherit;">'
    + '<h3 style="margin:0 0 12px;font-size:18px;">Instalar no iPhone/iPad</h3>'
    + '<ol style="margin:0 0 16px;padding-left:20px;line-height:1.7;font-size:15px;">'
    + '<li>Toque no botão <b>Compartilhar</b> do Safari (quadrado com seta para cima).</li>'
    + '<li>Role e toque em <b>Adicionar à Tela de Início</b>.</li>'
    + '<li>Toque em <b>Adicionar</b> no canto superior.</li></ol>'
    + '<p style="margin:0 0 16px;font-size:14px;opacity:.85;">O Foccus vai aparecer como aplicativo na sua tela inicial.</p>'
    + '<button type="button" id="ios-install-close" style="width:100%;padding:12px;border:0;border-radius:10px;background:#c8962e;color:#14181f;font-weight:700;font-size:15px;">Entendi</button></div>';
  document.body.appendChild(box);
  box.addEventListener('click', function(e){ if (e.target === box || e.target.id === 'ios-install-close') box.remove(); });
}
if (installAppButton) {
  installAppButton.addEventListener('click', async function(){
    if (!deferredInstallPrompt) { if (isIosDevice) showIosInstallHelp(); return; }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installAppButton.classList.add('hidden');
  });
}
window.addEventListener('appinstalled', function(){
  deferredInstallPrompt = null;
  if (installAppButton) installAppButton.classList.add('hidden');
});
if ('serviceWorker' in navigator && window.isSecureContext) {
  let refreshingForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if (refreshingForUpdate) return;
    refreshingForUpdate = true;
    window.location.reload();
  });
  window.addEventListener('load', async function(){
    try {
      const registration = await navigator.serviceWorker.register('service-worker.js', { scope: './', updateViaCache: 'none' });
      const showUpdate = function(worker){
        if (!worker || document.getElementById('appUpdateBanner')) return;
        const banner = document.createElement('div');
        banner.id = 'appUpdateBanner';
        banner.className = 'app-update-banner';
        banner.innerHTML = '<div><b>Nova versão disponível</b><span>Toque para atualizar o Foccus.</span></div><button type="button">Atualizar</button>';
        const field = document.getElementById('appUpdateField');
        if (field) { field.classList.remove('hidden'); field.innerHTML = '<b>Atualização disponível</b><button type="button">Atualizar agora</button>'; }
        const startUpdate = function(){
          banner.innerHTML = '<div class="app-update-progress"><b>Atualizando…</b><span>Aguarde alguns segundos.</span><div class="app-update-bar"><i></i></div></div>';
          worker.postMessage({ type: 'SKIP_WAITING' });
          setTimeout(function(){ window.location.reload(); }, 4000);
        };
        banner.querySelector('button').addEventListener('click', startUpdate);
        if (field) field.querySelector('button').addEventListener('click', startUpdate);
        document.body.appendChild(banner);
      };
      if (registration.waiting) showUpdate(registration.waiting);
      registration.addEventListener('updatefound', function(){
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', function(){
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
        });
      });
      const check = function(){ registration.update().catch(function(){}); };
      check();
      setInterval(check, 5 * 60 * 1000);
      document.addEventListener('visibilitychange', function(){ if (!document.hidden) check(); });
    } catch (e) {}
  });
}
setInterval(refreshMarketCard, 1000);
setInterval(function(){ const el = document.getElementById('hdrClock'); if(el) el.textContent = clockText(); const focus = document.getElementById('focusClock'); if(focus) focus.innerHTML = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date()) + ' <span>BRT</span>'; }, 1000);
applyTheme();
render();
initData();

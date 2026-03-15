// ═══════════════════════════════════════
// DATA — Now synced with backend API
// ═══════════════════════════════════════
const TOURNAMENT = {
  id: null,
  name: '',
  division: '',
  ageGroup: '',
  format: 'Group Stage + Knockout',
  totalTeams: 0,
  numGroups: 0,
  teamsPerGroup: 0,
  teamsQualify: 0,
  venue: '',
  startDate: '',
  endDate: '',
  phase: 'pre-draw',
};

const TEAMS = []; // Populated from backend API

let groups = { A:[], B:[], C:[], D:[] };
let pendingDraw = {};
let matches = [];
let knockout = { qf:[], sf:[], third:null, final:null, champion:null };

let eventCounter = 0;
let currentResultMatchId = null;
let currentResultStatus  = 'live';
let penaltyActive        = false;
let currentScheduleFilter = 'all';
let activeGroup = 'A';

// API integration flags
let isInitialized = false;
let _refreshIntervalId = null;
let isSyncing = false;

// NOTE: saveTournamentData() and loadTournamentData() removed
// All data is now persisted via backend API calls in saveResult() and other functions

function buildGroupMatches() {
  matches = [];
  let id = 1;
  ['A','B','C','D'].forEach(g => {
    const tids = groups[g];
    for (let i = 0; i < tids.length; i++) {
      for (let j = i+1; j < tids.length; j++) {
        matches.push({
          id: id++, type:'group', group:g,
          homeId: tids[i], awayId: tids[j],
          homeScore:null, awayScore:null, homePen:null, awayPen:null,
          date:null, time:null, venue:null, status:'upcoming', events:[]
        });
      }
    }
  });
}



function getMatch(id) { return getAllMatches().find(m => m.id === id) || null; }
function getTeam(id)  { return TEAMS.find(t => t.id === id) || null; }
function getAllMatches() {
  return [
    ...matches,
    ...(knockout.qf   || []),
    ...(knockout.sf   || []),
    ...(knockout.third ? [knockout.third] : []),
    ...(knockout.final ? [knockout.final] : [])
  ].filter(Boolean);
}

function getGroupStandings(g) {
  const tids = groups[g];
  return tids.map(tid => {
    const team = getTeam(tid);
    const gms = matches.filter(m =>
      m.type==='group' && m.group===g && m.status==='finished' &&
      (m.homeId===tid || m.awayId===tid)
    );
    let P=0, W=0, D=0, L=0, GF=0, GA=0, Pts=0;
    gms.forEach(m => {
      P++;
      const isHome = m.homeId === tid;
      const gf = isHome ? m.homeScore : m.awayScore;
      const ga = isHome ? m.awayScore : m.homeScore;
      GF += gf; GA += ga;
      if (gf > ga) { W++; Pts += 3; } else if (gf === ga) { D++; Pts++; } else L++;
    });
    return { team, P, W, D, L, GF, GA, GD: GF-GA, Pts };
  }).sort((a,b) => b.Pts - a.Pts || b.GD - a.GD || b.GF - a.GF);
}

const PAGE_META = {
  dashboard: ['Dashboard',          'Tournament overview and controls'],
  groups:    ['Groups & Standings', 'Draw groups, enter results, view standings'],
  schedule:  ['Match Schedule',     'All matches — enter results, mark live or finished'],
  bracket:   ['Bracket View',       'Full tournament bracket — Groups → QF → SF → Final'],
};

function navigate(page) {
  const pageEl = document.getElementById('page-'+page);
  if (!pageEl) return;
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item,.bottom-nav-item').forEach(n => n.classList.remove('active'));
  pageEl.classList.add('active');
  document.querySelectorAll(`[data-page="${page}"]`).forEach(e => e.classList.add('active'));
  const [t, s] = PAGE_META[page] || ['Dashboard',''];
  const pageTitleEl = document.getElementById('pageTitle');
  const pageSubEl   = document.getElementById('pageSub');
  if (pageTitleEl) pageTitleEl.textContent = t;
  if (pageSubEl)   pageSubEl.textContent   = s;
  closeSidebar();
  window.scrollTo(0, 0);
  sessionStorage.setItem('currentPage', page);
  if (page === 'dashboard') renderDashboard();
  if (page === 'groups')    renderGroupsPage();
  if (page === 'schedule')  renderSchedulePage();
  if (page === 'bracket')   renderBracket();
}

document.querySelectorAll('.nav-item[data-page]').forEach(item => {
  item.addEventListener('click', e => { e.preventDefault(); navigate(item.dataset.page); });
});

function openMatchDetailsPage(matchId, backPage) {
  const bp = backPage || 'dashboard';
  sessionStorage.setItem('currentMatchId', String(matchId));
  sessionStorage.setItem('lastPage', bp);
  window.location.href = `match-details.html?id=${matchId}&back=${encodeURIComponent(bp)}`;
}

function toggleSidebar() {
  const sb  = document.getElementById('sidebar');
  const sbo = document.getElementById('sidebarOverlay');
  if (!sb || !sbo) return;
  sb.classList.toggle('open');
  sbo.classList.toggle('open');
}
function closeSidebar() {
  const sb  = document.getElementById('sidebar');
  const sbo = document.getElementById('sidebarOverlay');
  if (!sb || !sbo) return;
  sb.classList.remove('open');
  sbo.classList.remove('open');
}

let tX=0, tY=0;
document.addEventListener('touchstart', e => { tX=e.touches[0].clientX; tY=e.touches[0].clientY; }, {passive:true});
document.addEventListener('touchend', e => {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  const dx=e.changedTouches[0].clientX-tX, dy=Math.abs(e.changedTouches[0].clientY-tY);
  if (dx<-60&&dy<80&&sb.classList.contains('open')) closeSidebar();
  if (dx>60&&dy<80&&tX<24&&!sb.classList.contains('open')) toggleSidebar();
}, {passive:true});

function openModal(id)  { const el = document.getElementById(id); if (el) el.classList.add('open'); }
function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.remove('open'); }
document.querySelectorAll('.modal-overlay').forEach(o => {
  o.addEventListener('click', e => { if (e.target === o) o.classList.remove('open'); });
});

// ── Rich toast (matches organizer/admin style) ──────────────────
(function injectTMToastStyles() {
  if (document.getElementById('tmToastStyles')) return;
  const s = document.createElement('style');
  s.id = 'tmToastStyles';
  s.textContent = [
    '@keyframes tmToastIn{from{transform:translateX(110%);opacity:0}to{transform:translateX(0);opacity:1}}',
    '@keyframes tmToastOut{from{transform:translateX(0);opacity:1}to{transform:translateX(110%);opacity:0}}',
    '@keyframes tmToastProg{from{width:100%}to{width:0%}}',
    '.tm-toast{position:relative;display:flex;align-items:flex-start;gap:10px;color:#fff;padding:10px 12px 14px;border-radius:10px;font-size:.78rem;box-shadow:0 4px 20px rgba(0,0,0,.25);pointer-events:all;width:100%;box-sizing:border-box;overflow:hidden;animation:tmToastIn .4s cubic-bezier(.34,1.56,.64,1) forwards}',
    '.tm-toast.hide{animation:tmToastOut .3s ease-in forwards}',
    '.tm-toast-dismiss{flex-shrink:0;background:none;border:none;color:#fff;font-size:1rem;cursor:pointer;opacity:.65;padding:0;line-height:1}',
    '.tm-toast-body{flex:1;min-width:0}',
    '.tm-toast-label{font-weight:700;font-size:.82rem;margin-bottom:1px}',
    '.tm-toast-msg{font-size:.76rem;opacity:.92;line-height:1.4}',
    '.tm-toast-icon{flex-shrink:0;width:26px;height:26px;border-radius:50%;background:rgba(0,0,0,.15);display:flex;align-items:center;justify-content:center;font-size:.85rem;font-weight:700}',
    '.tm-toast-prog{position:absolute;bottom:0;left:0;height:3px;border-radius:0 0 0 8px;background:rgba(255,255,255,.4);animation:tmToastProg linear forwards}',
    '#toastContainer{position:fixed!important;top:12px!important;bottom:auto!important;right:12px!important;width:260px!important;max-width:calc(100vw - 24px)!important;display:flex!important;flex-direction:column!important;gap:8px!important;z-index:9999!important;pointer-events:none!important}',
  ].join('');
  document.head.appendChild(s);
})();

function _getTMToastContainer() {
  let c = document.getElementById('toastContainer');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toastContainer';
    c.style.cssText = 'position:fixed;top:12px;right:12px;width:260px;max-width:calc(100vw - 24px);display:flex;flex-direction:column;gap:8px;z-index:9999;pointer-events:none;';
    document.body.appendChild(c);
  }
  return c;
}

function _escTM(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function _dismissTMToast(el) {
  if (!el || el._dismissed) return;
  el._dismissed = true;
  clearTimeout(el._timer);
  el.classList.add('hide');
  setTimeout(() => el.remove(), 320);
}

// Argument order (msg, type, dur) preserved from original
function showToast(msg, type='info', dur=4000) {
  const T = {
    success: { bg:'#388e3c', label:'Success', icon:'✓' },
    error:   { bg:'#d32f2f', label:'Error',   icon:'!' },
    info:    { bg:'#1565c0', label:'Info',     icon:'i' },
    warning: { bg:'#b45309', label:'Warning',  icon:'⚠' },
  };
  const t = T[type] || T.info;
  const c = _getTMToastContainer();
  const el = document.createElement('div');
  el.className = 'tm-toast';
  el.style.background = t.bg;
  el.innerHTML = `
    <button class="tm-toast-dismiss" onclick="_dismissTMToast(this.parentElement)">✕</button>
    <div class="tm-toast-body">
      <div class="tm-toast-label">${t.label}</div>
      <div class="tm-toast-msg">${_escTM(msg)}</div>
    </div>
    <div class="tm-toast-icon">${t.icon}</div>
    <div class="tm-toast-prog" style="animation-duration:${dur}ms;"></div>
  `;
  c.appendChild(el);
  el._timer = setTimeout(() => _dismissTMToast(el), dur);
}

function uploadTMProfileImage(file, avatarEl) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { showToast('Please select an image file.', 'error'); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('File too large (max 5MB).', 'error'); return; }
  const formData = new FormData();
  formData.append('profile_image', file);
  avatarEl.style.opacity = '0.5';
  fetch('../php/api/upload_profile_image.php', { method: 'POST', credentials: 'include', body: formData })
    .then(r => r.json())
    .then(data => {
      avatarEl.style.opacity = '1';
      if (data.error) { showToast('Error: ' + data.message, 'error'); return; }
      avatarEl.style.backgroundImage = `url('${data.image_url}?t=${Date.now()}')`;
      avatarEl.style.backgroundSize = 'cover';
      avatarEl.style.backgroundPosition = 'center';
      avatarEl.textContent = '';
      showToast('Profile image updated!', 'success');
    })
    .catch(() => { avatarEl.style.opacity = '1'; showToast('Upload failed.', 'error'); });
}

// ── Alert / Confirm modals (organizer centered-icon style) ──────
const _TM_MODAL_ICONS = {
  success: { bg:'#dcfce7', color:'#16a34a', svg:'<polyline points="20 6 9 17 4 12"/>' },
  error:   { bg:'#fee2e2', color:'#dc2626', svg:'<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>' },
  warning: { bg:'#fef3c7', color:'#d97706', svg:'<path d="M12 2L2 20h20L12 2z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' },
  info:    { bg:'#dbeafe', color:'#2563eb', svg:'<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>' },
};

function showAlert(title, message, type='info', onClose=null) {
  const id = 'tmal-' + Date.now();
  const ic = _TM_MODAL_ICONS[type] || _TM_MODAL_ICONS.info;
  const remove = () => { const el = document.getElementById(id); if (el) el.remove(); };
  const overlay = document.createElement('div');
  overlay.id = id;
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2500;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `
    <div style="background:#1a1a2e;border:1px solid #2a2a4a;border-radius:16px;max-width:380px;width:100%;padding:40px 30px;display:flex;flex-direction:column;align-items:center;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);">
      <div style="width:52px;height:52px;border-radius:50%;background:${ic.bg};color:${ic.color};display:flex;align-items:center;justify-content:center;margin-bottom:20px;flex-shrink:0;">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic.svg}</svg>
      </div>
      <h5 style="font-weight:700;margin:0 0 12px;font-size:18px;color:#e8e8f0;">${_escTM(title)}</h5>
      <p style="font-size:14px;color:#9a9ab0;line-height:1.6;margin:0 0 28px;">${_escTM(message)}</p>
      <button id="${id}-ok" style="padding:10px 32px;border-radius:8px;border:none;background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;font-weight:700;cursor:pointer;font-size:.9rem;">OK</button>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) { remove(); if (onClose) onClose(); } });
  document.body.appendChild(overlay);
  overlay.querySelector(`#${id}-ok`).addEventListener('click', () => { remove(); if (onClose) onClose(); });
}

function showConfirm(title, message, type='info', onConfirm=null, onCancel=null) {
  const id = 'tmcf-' + Date.now();
  const ic = _TM_MODAL_ICONS[type] || _TM_MODAL_ICONS.info;
  const isDanger = type === 'error';
  const remove = () => { const el = document.getElementById(id); if (el) el.remove(); };
  const overlay = document.createElement('div');
  overlay.id = id;
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2500;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `
    <div style="background:#1a1a2e;border:1px solid #2a2a4a;border-radius:16px;max-width:380px;width:100%;padding:40px 30px;display:flex;flex-direction:column;align-items:center;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);">
      <div style="width:52px;height:52px;border-radius:50%;background:${ic.bg};color:${ic.color};display:flex;align-items:center;justify-content:center;margin-bottom:20px;flex-shrink:0;">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic.svg}</svg>
      </div>
      <h5 style="font-weight:700;margin:0 0 12px;font-size:18px;color:#e8e8f0;">${_escTM(title)}</h5>
      <p style="font-size:14px;color:#9a9ab0;line-height:1.6;margin:0 0 28px;">${_escTM(message)}</p>
      <div style="display:flex;gap:10px;justify-content:center;width:100%;">
        <button id="${id}-cancel" style="flex:1;padding:10px;border-radius:8px;border:1px solid #3a3a5a;background:transparent;color:#9a9ab0;font-weight:600;cursor:pointer;font-size:.9rem;">Cancel</button>
        <button id="${id}-ok" style="flex:1;padding:10px;border-radius:8px;border:none;background:${isDanger ? 'linear-gradient(135deg,#ef4444,#f97316)' : 'linear-gradient(135deg,#4f46e5,#7c3aed)'};color:#fff;font-weight:700;cursor:pointer;font-size:.9rem;">Confirm</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) { remove(); if (onCancel) onCancel(); } });
  document.body.appendChild(overlay);
  overlay.querySelector(`#${id}-cancel`).addEventListener('click', () => { remove(); if (onCancel) onCancel(); });
  overlay.querySelector(`#${id}-ok`).addEventListener('click', () => { remove(); if (onConfirm) onConfirm(); });
}

function teamLogo(team, size=26, radius=6) {
  if (!team) return '';
  return `<div style="width:${size}px;height:${size}px;border-radius:${radius}px;background:${team.color};display:flex;align-items:center;justify-content:center;font-size:${Math.floor(size*0.35)}px;font-weight:800;color:white;flex-shrink:0;">${team.abbr}</div>`;
}

function roundLabel(m) {
  if (!m) return '';
  if (m.type === 'group') return `Grp ${m.group}`;
  const map = { qf:'QF', sf:'SF', final:'Final', third:'3rd' };
  return map[m.type] || m.type.toUpperCase();
}

function renderDashboard() {
  renderPhaseTrack();
  renderStats();
  renderQuickActions();
  renderLiveBanner();
  renderRecentResults();
  renderUpcoming();
  renderTmInfo();
  updateLiveBadge();
}

function renderPhaseTrack() {
  const el = document.getElementById('phaseTrack');
  if (!el) return;
  const phases = [
    {key:'pre-draw', label:'Draw',           icon:'<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>'},
    {key:'group',    label:'Group Stage',    icon:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'},
    {key:'qf',       label:'Quarter-Finals', icon:'<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/>'},
    {key:'sf',       label:'Semi-Finals',    icon:'<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/>'},
    {key:'final',    label:'Final',          icon:'<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>'},
    {key:'completed',label:'Champion',       icon:'<path d="M6 9H4.5a2.5 2.5 0 010-5H6"/><path d="M18 9h1.5a2.5 2.5 0 000-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0012 0V2z"/>'},
  ];
  const order = ['pre-draw','group','qf','sf','final','completed'];
  const cur = order.indexOf(TOURNAMENT.phase);
  el.innerHTML = phases.map((p) => {
    const idx = order.indexOf(p.key);
    let cls = idx < cur ? 'done' : idx === cur ? 'active' : 'future';
    const icon = idx < cur ? '✓' : idx === cur ? '●' : '—';
    return `<div class="phase-step ${cls}">
      <span class="phase-label">${p.label}</span>
      <span class="phase-icon">${icon}</span>
    </div>`;
  }).join('');
}

function renderStats() {
  const all      = getAllMatches();
  const finished = all.filter(m => m.status==='finished').length;
  const live     = all.filter(m => m.status==='live').length;
  const total    = all.length;
  const goals    = all.reduce((s,m) => s + (m.status!=='upcoming' ? (m.homeScore||0)+(m.awayScore||0) : 0), 0);
  const html = `
    <div class="stat-card">
      <div class="stat-label">Total Matches</div>
      <div class="stat-number">${total}</div>
      <div class="stat-sub">${finished} completed · ${live} live</div>
      <div class="bg-icon"><i class="bi bi-calendar"></i></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Completed</div>
      <div class="stat-number">${finished}</div>
      <div class="stat-sub">${total-finished-live} remaining</div>
      <div class="bg-icon"><i class="bi bi-check-circle"></i></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Live Now</div>
      <div class="stat-number" style="color:var(--red)">${live}</div>
      <div class="stat-sub" style="color:var(--red)">${live > 0 ? 'In progress' : 'None active'}</div>
      <div class="bg-icon"><i class="bi bi-circle-fill" style="color:var(--red)"></i></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Goals Scored</div>
      <div class="stat-number">${goals}</div>
      <div class="stat-sub">All matches</div>
      <div class="bg-icon"><i class="bi bi-soccer"></i></div>
    </div>`;
  const dEl = document.getElementById('desktopStats');
  if (dEl) dEl.innerHTML = html;
}

function renderQuickActions() {
  const el = document.getElementById('quickActions');
  if (!el) return;
  const allGroupDone = matches.filter(m=>m.type==='group').every(m=>m.status==='finished');
  const actions = [
    {title:'Draw Groups',  icon:'<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',                                                 disabled:TOURNAMENT.phase!=='pre-draw',            action:"openModal('drawGroupsModal')"},
    {title:'Enter Result', icon:'<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>',  disabled:TOURNAMENT.phase==='pre-draw',             action:'openEnterResultFromDash()'},
    {title:'Generate QF',  icon:'<polyline points="5 12 12 5 19 12"/><polyline points="5 19 12 12 19 19"/>',                                                                                                           disabled:!allGroupDone||TOURNAMENT.phase!=='group', action:'openGenerateRoundModal()'},
    {title:'View Bracket', icon:'<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/>',                             disabled:false,                                     action:"navigate('bracket')"},
  ];
  el.innerHTML = actions.map(a =>
    `<button class="btn-secondary ${a.disabled?'':''}${a.disabled?' disabled':''}" style="opacity:${a.disabled?.5:1}" onclick="${a.disabled?'':a.action}" ${a.disabled?'disabled':''}>
      <svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;">${a.icon}</svg>
      ${a.title}
    </button>`
  ).join('');
}

function renderLiveBanner() {
  const lm = getAllMatches().find(m => m.status==='live');
  const wrap = document.getElementById('liveBannerWrap');
  if (!wrap) return;
  if (!lm) { wrap.innerHTML=''; return; }
  const ht=getTeam(lm.homeId), at=getTeam(lm.awayId);
  if (!ht || !at) { wrap.innerHTML=''; return; }
  wrap.innerHTML = `
    <div class="live-banner" style="margin-bottom:14px;">
      <div class="live-banner-dot"></div>
      <div>
        <div class="live-banner-text">🔴 LIVE NOW — ${ht.name} vs ${at.name}</div>
        <div class="live-banner-sub">${lm.homeScore??0} – ${lm.awayScore??0} · ${roundLabel(lm)}</div>
      </div>
      <button class="btn-primary" style="margin-left:auto;padding:6px 14px;font-size:.72rem;" onclick="openMatchDetailsPage(${lm.id},'dashboard')">Update</button>
    </div>`;
}

function renderRecentResults() {
  const done = getAllMatches().filter(m=>m.status==='finished').slice(-5).reverse();
  const el = document.getElementById('recentResults');
  if (!el) return;
  if (!done.length) { el.innerHTML='<div style="padding:20px;text-align:center;color:var(--dim);font-family:Oswald,sans-serif;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;">No results yet.</div>'; return; }
  el.innerHTML = done.map(m => {
    const ht=getTeam(m.homeId), at=getTeam(m.awayId);
    if (!ht||!at) return '';
    return `<div class="result-row" onclick="openMatchDetailsPage(${m.id},'dashboard')">
      <div><div class="r-team w">${ht.name}</div><div class="r-meta">${roundLabel(m)}</div></div>
      <div class="r-score"><span class="g">${m.homeScore}</span> – ${m.awayScore}${m.homePen!==null?`<span class="pen"> (${m.homePen}-${m.awayPen}p)</span>`:''}</div>
      <div><div class="r-team away">${at.name}</div></div>
    </div>`;
  }).join('');
}

function renderUpcoming() {
  const up = getAllMatches().filter(m=>m.status==='upcoming');
  const countEl = document.getElementById('upcomingCount');
  if (countEl) countEl.textContent = up.length + ' upcoming';
  const el = document.getElementById('upcomingList');
  if (!el) return;
  if (!up.length) { el.innerHTML='<div style="padding:16px 22px;text-align:center;color:var(--dim);font-family:Oswald,sans-serif;font-size:.78rem;letter-spacing:.1em;text-transform:uppercase;">All matches played ✓</div>'; return; }
  el.innerHTML = up.slice(0,5).map(m => {
    const ht=getTeam(m.homeId), at=getTeam(m.awayId);
    if (!ht||!at) return '';
    return `<div class="upcoming-row" onclick="openMatchDetailsPage(${m.id},'dashboard')">
      <div class="upc-time">${m.time||'TBD'}<br>${m.date?m.date.split(',')[0]:'—'}</div>
      <div class="upc-match">
        <div class="upc-teams"><span>${ht.name}</span> vs <span>${at.name}</span></div>
        <div class="upc-venue">${m.venue||TOURNAMENT.venue}</div>
      </div>
      <div class="upc-badge ${m.type==='group'?'gs':'qf'}">${roundLabel(m)}</div>
    </div>`;
  }).join('') + (up.length>5 ? `<div style="padding:10px;text-align:center;"><button class="btn-secondary" style="font-size:.72rem;padding:6px 14px;" onclick="navigate('schedule')">+${up.length-5} more</button></div>` : '');
}

function renderTmInfo() {
  const el = document.getElementById('tmInfo');
  if (!el) return;
  const t = TOURNAMENT;
  el.innerHTML = [
    ['Tournament', t.name], ['Division', t.division], ['Age Group', t.ageGroup],
    ['Format', t.format], ['Teams', t.totalTeams+' enrolled'],
    ['Groups', `${t.numGroups} groups of ${t.teamsPerGroup}`],
    ['Qualifiers', 'Top '+t.teamsQualify+' per group'],
    ['Venue', t.venue], ['Dates', `${t.startDate} — ${t.endDate}`],
  ].map(([k,v]) => `<div class="info-row"><span class="info-key">${k}</span><span class="info-val">${v}</span></div>`).join('');
}

function renderGroupsPage() {
  const allGroupDone = matches.filter(m=>m.type==='group').every(m=>m.status==='finished');
  const allQFDone = knockout.qf.length > 0 && knockout.qf.every(m=>m.status==='finished');
  const allSFDone = knockout.sf.length > 0 && knockout.sf.every(m=>m.status==='finished');
  const finalDone = knockout.final && knockout.final.status === 'finished';
  
  const btnQF    = document.getElementById('btnGenQF');
  const btnSF    = document.getElementById('btnGenSF');
  const btnFinal = document.getElementById('btnGenFinal');
  const btnDraw  = document.getElementById('btnDrawGroups');
  
  if (btnQF)    btnQF.style.display    = allGroupDone && TOURNAMENT.phase==='group' ? 'inline-flex' : 'none';
  if (btnSF)    btnSF.style.display    = allQFDone && TOURNAMENT.phase==='qf' ? 'inline-flex' : 'none';
  if (btnFinal) btnFinal.style.display = allSFDone && TOURNAMENT.phase==='sf' ? 'inline-flex' : 'none';
  if (btnDraw)  btnDraw.style.display  = TOURNAMENT.phase==='pre-draw' ? 'inline-flex' : 'none';
  
  const gl = Object.keys(groups);
  const tabsEl = document.getElementById('groupTabs');
  if (tabsEl) tabsEl.innerHTML = gl.map(g =>
    `<button class="group-tab ${g===activeGroup?'active':''}" onclick="switchGroup('${g}',this)">Group ${g}</button>`
  ).join('');
  renderGroupContent(activeGroup);
}

function switchGroup(g, btn) {
  activeGroup = g;
  document.querySelectorAll('.group-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderGroupContent(g);
}

function renderGroupContent(g) {
  const el = document.getElementById('groupContent');
  if (!el) return;
  const standings = getGroupStandings(g);
  const groupMs   = matches.filter(m => m.type==='group' && m.group===g);
  el.innerHTML = `<div class="group-grid">
    <div class="card">
      <div class="card-header">
        <div><div class="card-header-title">Group ${g} Standings</div><div class="card-header-sub">Top ${TOURNAMENT.teamsQualify} qualify</div></div>
      </div>
      <div class="standings-wrap">
        <table class="standings-table">
          <thead><tr>
            <th></th><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th>
          </tr></thead>
          <tbody>
            ${standings.map((s,i) => `<tr>
              <td><span class="pos-num ${i<TOURNAMENT.teamsQualify?'pos-q':i===TOURNAMENT.teamsQualify?'pos-r':'pos-d'}">${i+1}</span></td>
              <td><div class="team-cell">${teamLogo(s.team,22,5)}<span>${s.team.name}</span></div></td>
              <td>${s.P}</td><td>${s.W}</td><td>${s.D}</td><td>${s.L}</td>
              <td>${s.GF}</td><td>${s.GA}</td>
              <td style="color:${s.GD>0?'var(--green)':s.GD<0?'var(--red)':'var(--muted)'}">${s.GD>0?'+':''}${s.GD}</td>
              <td><span class="pts-val">${s.Pts}</span></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <div class="card-header">
        <div><div class="card-header-title">Group ${g} Matches</div><div class="card-header-sub">${groupMs.filter(m=>m.status==='finished').length}/${groupMs.length} played</div></div>
      </div>
      <div style="padding:8px 0;">
        ${groupMs.map(m => {
          const ht=getTeam(m.homeId), at=getTeam(m.awayId);
          if (!ht||!at) return '';
          const score = m.status!=='upcoming' ? `<span style="font-family:'Bebas Neue',sans-serif;font-size:1rem;color:${m.status==='live'?'var(--red)':'var(--white)'};">${m.homeScore}–${m.awayScore}</span>` : `<span style="font-size:.72rem;color:var(--dim);">vs</span>`;
          return `<div class="gm-row" style="cursor:pointer;" onclick="openMatchDetailsPage(${m.id},'groups')">
            <div class="gm-team right ${m.status==='finished'&&m.homeScore>m.awayScore?'w':''}">${ht.abbr}</div>
            <div class="gm-score">${score}</div>
            <div class="gm-team ${m.status==='finished'&&m.awayScore>m.homeScore?'w':''}">${at.abbr}</div>
          </div>`;
        }).join('')}
      </div>
    </div>
  </div>`;
}

function renderSchedulePage() { renderScheduleList(currentScheduleFilter); updateLiveBadge(); }

function filterSchedule(f, btn) {
  currentScheduleFilter = f;
  document.querySelectorAll('#page-schedule .tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderScheduleList(f);
}

function renderScheduleList(filter, overrideData) {
  const all  = getAllMatches();
  const data = overrideData ? overrideData : (filter==='all' ? all : all.filter(m => m.status===filter));
  const liveN = all.filter(m=>m.status==='live').length;
  const lBadge = document.getElementById('liveCountBadge');
  if (lBadge) { lBadge.textContent=liveN+' Live'; lBadge.style.display=liveN>0?'inline-flex':'none'; }
  const listEl   = document.getElementById('scheduleList');
  const mobileEl = document.getElementById('scheduleMobile');
  if (!data.length) {
    if (listEl)   listEl.innerHTML   = '<div style="padding:28px;text-align:center;color:var(--dim);font-family:Oswald,sans-serif;letter-spacing:.1em;text-transform:uppercase;">No matches found.</div>';
    if (mobileEl) mobileEl.innerHTML = '';
    return;
  }
  if (listEl) listEl.innerHTML = `
    <table class="schedule-table">
      <thead><tr><th>Match</th><th>Round</th><th>Date</th><th>Venue</th><th>Score</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
        ${data.map(m => {
          const ht=getTeam(m.homeId), at=getTeam(m.awayId);
          if (!ht||!at) return '';
          const scored = m.status !== 'upcoming';
          const sClass = m.status==='live'?'s-live':m.status==='finished'?'s-finished':'s-upcoming';
          const rClass = m.type==='group'?'rb-gs':m.type==='qf'?'rb-qf':m.type==='sf'?'rb-sf':'rb-fin';
          return `<tr>
            <td><div class="match-teams-cell">${teamLogo(ht,22,5)}<span class="mt-home">${ht.abbr}</span><span class="mt-vs">vs</span><span class="mt-away">${at.abbr}</span>${teamLogo(at,22,5)}</div></td>
            <td><span class="round-badge ${rClass}">${roundLabel(m)}</span></td>
            <td style="color:var(--muted);font-size:.8rem;">${m.date||'TBD'} ${m.time?'· '+m.time:''}</td>
            <td style="color:var(--muted);font-size:.78rem;">${m.venue||TOURNAMENT.venue}</td>
            <td>${scored?`<span class="score-cell"><span class="g">${m.homeScore}</span>–${m.awayScore}</span>`:'<span style="color:var(--dim);">—</span>'}</td>
            <td><span class="status-badge ${sClass}">${m.status.toUpperCase()}</span></td>
            <td><div class="action-cell">
              <button class="btn-icon" onclick="openMatchDetailsPage(${m.id},'schedule')" title="Open match">
                <svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
            </div></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  if (mobileEl) mobileEl.innerHTML = data.map(m => {
    const ht=getTeam(m.homeId), at=getTeam(m.awayId);
    if (!ht||!at) return '';
    const score = m.status!=='upcoming' ? `${m.homeScore}–${m.awayScore}` : 'vs';
    return `<div class="match-mobile-card ${m.status}" onclick="openMatchDetailsPage(${m.id},'schedule')" style="display:flex;align-items:center;gap:10px;">
      <div style="flex:1;">
        <div style="font-family:'Oswald',sans-serif;font-weight:700;font-size:.85rem;letter-spacing:.05em;text-transform:uppercase;">${ht.abbr} vs ${at.abbr}</div>
        <div style="font-size:.68rem;color:var(--muted);margin-top:2px;">${roundLabel(m)} · ${m.date||'TBD'}</div>
      </div>
      <div style="font-family:'Bebas Neue',sans-serif;font-size:1.2rem;letter-spacing:.06em;">${score}</div>
      <svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:none;stroke:var(--muted);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;"><polyline points="9 18 15 12 9 6"/></svg>
    </div>`;
  }).join('');
}

function openEnterResult(id) {
  const m = getMatch(id);
  if (!m) { showToast('Match not found','error'); return; }
  openMatchDetailsPage(id, sessionStorage.getItem('currentPage') || 'dashboard');
}

function openEnterResultFromDash() {
  const m = getAllMatches().find(m=>m.status==='live') || getAllMatches().find(m=>m.status==='upcoming');
  if (m) openMatchDetailsPage(m.id, 'dashboard');
  else showToast('No active matches found','info');
}

function setMatchStatus(s, btn) {
  currentResultStatus = s;
  document.querySelectorAll('#enterResultModal .tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function togglePenalty() {
  penaltyActive = !penaltyActive;
  const penToggle = document.getElementById('penToggle');
  const penSec    = document.getElementById('penaltySection');
  if (penToggle) penToggle.classList.toggle('on', penaltyActive);
  if (penSec)    penSec.style.display = penaltyActive ? 'block' : 'none';
}

function addEventRow(min='', type='goal', player='', tid=null) {
  const list = document.getElementById('eventsList');
  if (!list) return;
  const id   = 'ev'+(++eventCounter);
  const m    = currentResultMatchId ? getMatch(currentResultMatchId) : null;
  const ht   = m ? getTeam(m.homeId) : null;
  const at   = m ? getTeam(m.awayId) : null;
  const row  = document.createElement('div');
  row.className = 'event-row'; row.id = id;
  row.innerHTML = `
    <input type="number" min="1" max="120" placeholder="Min" value="${min||''}" class="form-control" style="padding:6px;font-size:.82rem;">
    <select class="form-control" style="padding:6px;font-size:.82rem;">
      <option value="goal"         ${type==='goal'?'selected':''}> Goal</option>
      <option value="yellow_card"  ${type==='yellow_card'?'selected':''}>🟨 Yellow Card</option>
      <option value="red_card"     ${type==='red_card'?'selected':''}>🟥 Red Card</option>
      <option value="own_goal"     ${type==='own_goal'?'selected':''}>🥅 Own Goal</option>
      <option value="penalty_goal" ${type==='penalty_goal'?'selected':''}>🎯 Penalty Goal</option>
    </select>
    <input type="text" placeholder="Player name" value="${player||''}" class="form-control" style="padding:6px;font-size:.82rem;">
    <select class="form-control team-sel" style="padding:6px;font-size:.82rem;">
      <option value="">Team</option>
      ${ht ? `<option value="${ht.id}" ${tid===ht.id?'selected':''}>${ht.abbr}</option>` : ''}
      ${at ? `<option value="${at.id}" ${tid===at.id?'selected':''}>${at.abbr}</option>` : ''}
    </select>
    <button class="event-del" onclick="document.getElementById('${id}').remove()">
      <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>`;
  list.appendChild(row);
}
function addEvent() { addEventRow(); }

function saveResult() {
  const m = getMatch(currentResultMatchId);
  if (!m) return;
  
  const homeScore = parseInt(document.getElementById('erHomeScore')?.value) || 0;
  const awayScore = parseInt(document.getElementById('erAwayScore')?.value) || 0;
  const status = currentResultStatus;
  
  let homePen = null, awayPen = null;
  if (penaltyActive) {
    homePen = parseInt(document.getElementById('erHomePen')?.value) || 0;
    awayPen = parseInt(document.getElementById('erAwayPen')?.value) || 0;
  }
  
  // Mark as syncing
  isSyncing = true;
  showToast('Saving result...', 'info');
  
  // Send to backend API
  saveMatchResult(currentResultMatchId, homeScore, awayScore, status, { home: homePen, away: awayPen })
    .then(() => {
      // Update local state
      m.homeScore = homeScore;
      m.awayScore = awayScore;
      m.status = status;
      m.homePen = homePen;
      m.awayPen = awayPen;
      m.events = [];
      
      document.querySelectorAll('#eventsList .event-row').forEach(row => {
        const inp = row.querySelectorAll('input,select');
        if (inp.length < 4) return;
        const min = parseInt(inp[0].value), type = inp[1].value, player = inp[2].value.trim(), tid = inp[3].value ? parseInt(inp[3].value) : null;
        if (min || player) {
          m.events.push({ min: min || 0, type, player, tid });
          // Also send event to backend
          addMatchEvent(currentResultMatchId, type, min, null, player, tid).catch(e => console.error('Failed to save event:', e));
        }
      });
      
      closeModal('enterResultModal');
      const ht = getTeam(m.homeId), at = getTeam(m.awayId);
      showToast(`${ht?.abbr || ''} ${m.homeScore}–${m.awayScore} ${at?.abbr || ''} saved ✓`, 'success');
      refreshAll();
      isSyncing = false;
    })
    .catch(error => {
      console.error('Error saving result:', error);
      showToast('Failed to save result: ' + error.message, 'error');
      isSyncing = false;
    });
}

function finishLiveMatch(id) {
  const m = getMatch(id);
  if (!m) return;
  
  isSyncing = true;
  saveMatchResult(id, m.homeScore, m.awayScore, 'finished', m.homePen !== null ? { home: m.homePen, away: m.awayPen } : null)
    .then(() => {
      m.status = 'finished';
      showToast('Match ended — result confirmed. ✓', 'success');
      refreshAll();
      isSyncing = false;
    })
    .catch(error => {
      console.error('Error finishing match:', error);
      showToast('Failed to finish match', 'error');
      isSyncing = false;
    });
}

function viewMatchEvents(id) { openMatchDetailsPage(id, sessionStorage.getItem('currentPage') || 'dashboard'); }

function previewDraw() {
  const el = document.getElementById('drawGroupPreview');
  if (!el) return;
  const ids = [...TEAMS.map(t=>t.id)];
  for (let i=ids.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [ids[i],ids[j]]=[ids[j],ids[i]]; }
  const gl = ['A','B','C','D'];
  pendingDraw = {};
  gl.forEach((g,i) => { pendingDraw[g] = ids.slice(i*4, i*4+4); });
  el.innerHTML = gl.map(g => `
    <div class="draw-group-card">
      <div class="draw-group-title">Group ${g}</div>
      ${pendingDraw[g].map(id => {
        const t = getTeam(id);
        return `<div class="draw-team-pill">${t ? t.name : id}</div>`;
      }).join('')}
    </div>`).join('');
}

function confirmDraw() {
  if (!Object.keys(pendingDraw).length) { showToast('Click Re-Draw to preview first.','info'); return; }
  
  isSyncing = true;
  showToast('Saving group draw to backend...', 'info');
  
  // Convert pending draw to API format and send to backend
  drawGroups(TOURNAMENT.id, pendingDraw)
    .then(() => {
      groups = { ...pendingDraw };
      TOURNAMENT.phase = 'group';
      buildGroupMatches();
      closeModal('drawGroupsModal');
      showToast('Groups drawn! Group stage matches generated. ✓', 'success');
      refreshAll();
      isSyncing = false;
    })
    .catch(error => {
      console.error('Error drawing groups:', error);
      showToast('Failed to draw groups: ' + error.message, 'error');
      isSyncing = false;
    });
}

function openGenerateRoundModal(roundType = 'qf') {
  window._generatingRound = roundType;
  
  if (roundType === 'qf') {
    const st = {};
    ['A','B','C','D'].forEach(g => { st[g]=getGroupStandings(g); });
    const matchups = [
      {home:st.A[0],away:st.B[1],label:'A1 vs B2'},
      {home:st.C[0],away:st.D[1],label:'C1 vs D2'},
      {home:st.B[0],away:st.A[1],label:'B1 vs A2'},
      {home:st.D[0],away:st.C[1],label:'D1 vs C2'},
    ];
    window._pendingMatchups = matchups;
  } else if (roundType === 'sf') {
    const qfWinners = knockout.qf
      .filter(m => m.status === 'finished')
      .sort((a,b) => b.id - a.id)
      .map(m => ({
        team: getTeam(m.homeScore > m.awayScore ? m.homeId : m.awayId),
        teamId: m.homeScore > m.awayScore ? m.homeId : m.awayId
      }));
    if (qfWinners.length < 4) { showToast('Need 4 QF matches finished first', 'warning'); return; }
    const matchups = [
      {home:{team:qfWinners[0].team},away:{team:qfWinners[1].team},label:'SF 1'},
      {home:{team:qfWinners[2].team},away:{team:qfWinners[3].team},label:'SF 2'},
    ];
    window._pendingMatchups = matchups;
  } else if (roundType === 'final') {
    const sfWinners = knockout.sf
      .filter(m => m.status === 'finished')
      .sort((a,b) => b.id - a.id)
      .map(m => ({
        team: getTeam(m.homeScore > m.awayScore ? m.homeId : m.awayId),
        teamId: m.homeScore > m.awayScore ? m.homeId : m.awayId
      }));
    if (sfWinners.length < 2) { showToast('Need 2 SF matches finished first', 'warning'); return; }
    const matchups = [
      {home:{team:sfWinners[0].team},away:{team:sfWinners[1].team},label:'Final'},
    ];
    window._pendingMatchups = matchups;
  }
  
  const el = document.getElementById('genRoundMatchups');
  if (el) el.innerHTML = window._pendingMatchups.map(mu => `
    <div class="ko-matchup">
      <span class="ko-matchup-num">${mu.label.split(' ')[0]}</span>
      <span class="ko-teams">${mu.home.team.name}<span class="vs">vs</span>${mu.away.team.name}</span>
    </div>`).join('');
  openModal('generateRoundModal');
}

function confirmGenerateRound() {
  const matchups = window._pendingMatchups;
  const roundType = window._generatingRound || 'qf';
  if (!matchups || !TOURNAMENT.id) return;
  
  isSyncing = true;
  showToast('Generating round...', 'info');
  
  generateKnockoutRound(TOURNAMENT.id, roundType, matchups)
    .then((newMatches) => {
      if (roundType === 'qf') {
        knockout.qf = newMatches.map(m => transformMatch(m));
        TOURNAMENT.phase = 'qf';
        showToast('Quarter-Final matches generated! ✓', 'success');
      } else if (roundType === 'sf') {
        knockout.sf = newMatches.map(m => transformMatch(m));
        TOURNAMENT.phase = 'sf';
        showToast('Semi-Final matches generated! ✓', 'success');
      } else if (roundType === 'final') {
        knockout.final = newMatches.length > 0 ? transformMatch(newMatches[0]) : null;
        TOURNAMENT.phase = 'final';
        showToast('Final match created! ✓', 'success');
      }
      
      closeModal('generateRoundModal');
      refreshAll();
      navigate('bracket');
      isSyncing = false;
    })
    .catch(error => {
      console.error('Error generating round:', error);
      showToast('Failed to generate round: ' + error.message, 'error');
      isSyncing = false;
    });
}

/**
 * Transform API match to internal format
 */
function transformMatch(apiMatch) {
  return {
    id: apiMatch.id,
    type: apiMatch.match_type || 'group',
    group: apiMatch.group || null,
    homeId: apiMatch.home_team_id,
    awayId: apiMatch.away_team_id,
    homeScore: apiMatch.home_score,
    awayScore: apiMatch.away_score,
    homePen: apiMatch.home_penalties || null,
    awayPen: apiMatch.away_penalties || null,
    date: apiMatch.match_date,
    time: apiMatch.match_time,
    venue: apiMatch.venue,
    status: apiMatch.status || 'upcoming',
    events: apiMatch.events || [],
  };
}

function renderBracket() {
  const el = document.getElementById('bracketGrid');
  if (!el) return;
  const st = {};
  ['A','B','C','D'].forEach(g => { st[g]=getGroupStandings(g); });
  let html = '';

  html += `<div class="bracket-round">
    <div class="bracket-round-title">Group Qualifiers</div>
    ${['A','B','C','D'].map(g => `
      <div style="margin-bottom:10px;">
        <div style="font-family:'Oswald',sans-serif;font-size:.66rem;letter-spacing:.18em;text-transform:uppercase;color:var(--muted);padding:6px 10px;background:rgba(0,212,255,.04);border-bottom:1px solid var(--rail);">Group ${g}</div>
        ${st[g].slice(0,2).map((s,i)=>`
          <div class="bm-team ${i===0?'winner':''}">
            <div class="bm-name">${s.team.name}</div>
            <span style="font-size:.7rem;color:var(--muted);">${s.Pts}pts</span>
          </div>`).join('')}
      </div>`).join('')}
  </div>`;

  html += `<div class="bracket-round">
    <div class="bracket-round-title">Quarter-Finals</div>
    ${(knockout.qf||[]).length
      ? knockout.qf.map(m => bracketMatchHTML(m)).join('')
      : `<div style="border:1px dashed var(--rail2);padding:28px 14px;text-align:center;color:var(--dim);font-family:'Oswald',sans-serif;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;margin:8px;">Generate QF from Groups</div>`}
  </div>`;

  html += `<div class="bracket-round">
    <div class="bracket-round-title">Semi-Finals</div>
    ${(knockout.sf||[]).length
      ? knockout.sf.map(m => bracketMatchHTML(m)).join('')
      : `<div style="border:1px dashed var(--rail2);padding:44px 14px;text-align:center;color:var(--dim);font-family:'Oswald',sans-serif;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;margin:8px;">After QF</div>`}
  </div>`;

  html += `<div class="bracket-round">
    <div class="bracket-round-title">Final</div>
    ${knockout.final ? bracketMatchHTML(knockout.final) : `<div style="border:1px dashed var(--rail2);padding:44px 14px;text-align:center;color:var(--dim);font-family:'Oswald',sans-serif;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;margin:8px;">After SF</div>`}
    ${knockout.champion ? `<div style="text-align:center;padding:20px 14px;background:var(--gold-dim);border:1px solid rgba(245,197,24,.3);margin-top:10px;">
      <div style="font-size:2rem;">🏆</div>
      <div style="font-family:'Bebas Neue',sans-serif;font-size:1.4rem;color:var(--gold);letter-spacing:.06em;margin-top:6px;">Champion</div>
      <div style="font-family:'Oswald',sans-serif;font-size:.9rem;font-weight:700;color:var(--white);margin-top:4px;">${knockout.champion.name}</div>
    </div>` : ''}
  </div>`;

  el.innerHTML = html;
}

function bracketMatchHTML(m) {
  if (!m) return '';
  const ht=getTeam(m.homeId), at=getTeam(m.awayId);
  const scored = m.status !== 'upcoming';
  const sClass = m.status==='live'?'s-live':m.status==='finished'?'s-finished':'s-upcoming';
  return `<div class="bracket-match" onclick="openMatchDetailsPage(${m.id},'bracket')">
    <div class="bm-team ${scored&&m.homeScore>m.awayScore?'winner':''}">
      <div class="bm-name">${ht?ht.name:'TBD'}</div>
      ${scored?`<span class="bm-score">${m.homeScore}</span>`:`<span class="bm-tbd">—</span>`}
    </div>
    <div class="bm-team ${scored&&m.awayScore>m.homeScore?'winner':''}">
      <div class="bm-name">${at?at.name:'TBD'}</div>
      ${scored?`<span class="bm-score">${m.awayScore}</span>`:`<span class="bm-tbd">—</span>`}
    </div>
    <div style="padding:6px 10px;border-top:1px solid var(--rail);display:flex;align-items:center;justify-content:space-between;">
      <span class="status-badge ${sClass}" style="font-size:.58rem;">${m.status.toUpperCase()}</span>
      <span style="font-size:.65rem;color:var(--dim);font-family:'Oswald',sans-serif;letter-spacing:.08em;">${roundLabel(m)}</span>
    </div>
  </div>`;
}

function updateLiveBadge() {
  const n = getAllMatches().filter(m=>m.status==='live').length;
  const nav = document.getElementById('navLiveBadge');
  const bn  = document.getElementById('bnLiveBadge');
  if (nav) nav.style.display=n>0?'inline':'none';
  if (bn)  bn.style.display=n>0?'inline':'none';
  const notif = document.getElementById('notifDot');
  if (notif) notif.style.display=n>0?'block':'none';
  const scoreStrip = document.getElementById('scoreStrip');
  if (scoreStrip) renderScoreStrip(scoreStrip);
}

function renderScoreStrip(el) {
  const live = getAllMatches().filter(m=>m.status==='live');
  const upcoming = getAllMatches().filter(m=>m.status==='upcoming').slice(0,3);
  const shown = [...live, ...upcoming].slice(0,4);
  if (!shown.length) { el.innerHTML='<div style="padding:0 20px;font-family:Oswald,sans-serif;font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);">No live matches</div>'; return; }
  el.innerHTML = shown.map(m => {
    const ht=getTeam(m.homeId), at=getTeam(m.awayId);
    if (!ht||!at) return '';
    const isLive = m.status==='live';
    return `<div class="score-match" onclick="openMatchDetailsPage(${m.id},'dashboard')" style="cursor:pointer;">
      <div class="sm-team right ${isLive?'w':''}">${ht.abbr}</div>
      <div class="sm-score">
        ${isLive?`<div class="live-pip"></div>`:''}
        ${isLive?`${m.homeScore}<span class="sm-sep">—</span>${m.awayScore}`:`<span style="font-size:1rem;color:var(--dim);">— : —</span>`}
      </div>
      <div class="sm-team ${isLive?'w':''}">${at.abbr}</div>
      ${isLive?`<span class="sm-min">${roundLabel(m)}</span>`:`<span class="sm-time">${m.time||'TBD'}</span>`}
    </div>`;
  }).join('');
  // update ticker
  const ti = document.getElementById('tickerContent');
  if (ti) {
    const chunks = ['⚽ Corozal District Cup 2025'];
    live.forEach(m => {
      const ht=getTeam(m.homeId),at=getTeam(m.awayId);
      if (ht&&at) chunks.push(`🔴 ${ht.abbr} ${m.homeScore}–${m.awayScore} ${at.abbr}`);
    });
    chunks.push(`${TOURNAMENT.name}  ·  ${TOURNAMENT.venue}`);
    chunks.push(`${getAllMatches().filter(m=>m.status==='finished').length} matches completed`);
    ti.textContent = chunks.map(c => c + ' \u2002\u2756\u2002 ').join('') + chunks[0] + ' \u2002\u2756\u2002 ';
  }
}

function refreshAll() {
  const pg = document.querySelector('.page.active');
  if (!pg) return;
  const id = pg.id.replace('page-','');
  if (id==='dashboard') renderDashboard();
  if (id==='groups')    renderGroupsPage();
  if (id==='schedule')  renderSchedulePage();
  if (id==='bracket')   renderBracket();
  updateLiveBadge();
}

function logoutUser() {
  showConfirm(
    'Log Out',
    'Are you sure you want to log out?',
    'warning',
    () => {
      showToast('Logging out...', 'info');
      setTimeout(() => { window.location.href = '../index.html'; }, 1200);
    }
  );
}

function handleSearch(val) {
  if (!val.trim()) { refreshAll(); return; }
  
  // Navigate to schedule page if not already there
  const pg = document.querySelector('.page.active');
  const currentPage = pg ? pg.id.replace('page-','') : 'dashboard';
  if (currentPage !== 'schedule') { navigate('schedule'); }
  
  // Now do the search
  setTimeout(() => {
    const q = val.toLowerCase();
    if (!q.trim()) { renderSchedulePage(); return; }
    
    const all = getAllMatches();
    const data = all.filter(m => {
      const ht = getTeam(m.homeId), at = getTeam(m.awayId);
      if (!ht || !at) return false;
      return ht.name.toLowerCase().includes(q) || 
             ht.abbr.toLowerCase().includes(q) ||
             at.name.toLowerCase().includes(q) || 
             at.abbr.toLowerCase().includes(q) ||
             roundLabel(m).toLowerCase().includes(q);
    });
    
    renderScheduleList('__search__', data);
  }, 100);
}

/**
 * Post-init dashboard setup. Called after a successful initializeTournamentManager(),
 * both from DOMContentLoaded and from selectTournamentAndInit() after picker selection.
 */
async function finalizeDashboard() {
  isInitialized = true;

  // Populate TEAMS array from backend data
  if (TournamentState.teams && TournamentState.teams.length > 0) {
    TEAMS.length = 0; // Clear existing
    TournamentState.teams.forEach(t => {
      TEAMS.push({
        id: t.id,
        name: t.team_name,
        abbr: t.team_abbreviation || t.team_name.substring(0, 3).toUpperCase(),
        color: t.team_color || '#666',
      });
    });
  }

  // Sync groups and matches from API
  Object.assign(groups, TournamentState.groups);
  matches = TournamentState.matches.map(m => transformMatch(m));
  if (TournamentState.knockout) {
    Object.assign(knockout, TournamentState.knockout);
  }

  if (!document.getElementById('pageTitle')) return;
  previewDraw();
  const lastPage = sessionStorage.getItem('currentPage') || 'dashboard';
  navigate(lastPage);
  updateLiveBadge();

  if (typeof SessionHelper !== 'undefined') {
    SessionHelper.getUserInfo(data => {
      if (data && data.user) {
        const u = data.user;
        const n = document.getElementById('tmName');
        const a = document.getElementById('tmAvatar');
        if (n) n.textContent = u.full_name;
        if (a) {
          a.style.cursor = 'pointer';
          a.title = 'Click to upload profile photo';
          if (u.profile_image) {
            a.style.backgroundImage = `url('${u.profile_image}')`;
            a.style.backgroundSize = 'cover';
            a.style.backgroundPosition = 'center';
            a.textContent = '';
          } else {
            a.textContent = u.full_name.charAt(0).toUpperCase();
          }
          a.onclick = () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = e => uploadTMProfileImage(e.target.files[0], a);
            input.click();
          };
        }
      }
    });
  }

  // Show "Switch Tournament" button if manager has more than one assignment
  fetchAllAssignedTournaments().then(list => {
    const btn = document.getElementById('btnSwitchTournament');
    if (btn && list && list.length > 1) btn.style.display = 'flex';
  });

  // Set up auto-refresh every 30 seconds (clear any previous interval first)
  if (_refreshIntervalId) clearInterval(_refreshIntervalId);
  _refreshIntervalId = setInterval(async () => {
    if (!isSyncing && isInitialized) {
      await refreshTournamentData();
      Object.assign(groups, TournamentState.groups);
      matches = TournamentState.matches.map(m => transformMatch(m));
      refreshAll();
    }
  }, 30000);
}

document.addEventListener('DOMContentLoaded', async () => {
  // Initialize tournament manager with backend API
  const success = await initializeTournamentManager();

  if (!success) {
    // If the tournament picker is showing, wait for the user to select — don't redirect
    if (TournamentState.showingPicker) return;
    showToast('Failed to initialize tournament manager', 'error');
    redirectToHome();
    return;
  }

  await finalizeDashboard();
});
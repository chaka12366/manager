// ═══════════════════════════════════════
// MATCH DETAILS PAGE — wired to new HTML
// ═══════════════════════════════════════

let currentMatchDetailId = null;
let matchDetailsBackPage = 'dashboard';
let mdCurrentStatus = 'live';
let mdPenaltyActive = false;
let mdEventCounter = 0;

function getURLParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function goBack(e) {
  if (e) e.preventDefault();
  const backPage = sessionStorage.getItem('lastPage') || 'dashboard';
  sessionStorage.removeItem('currentMatchId');
  sessionStorage.setItem('currentPage', backPage);
  window.location.href = 'index.html?page=' + backPage;
}

document.addEventListener('DOMContentLoaded', () => {
  const backLink = document.querySelector('.back-link');
  if (backLink) backLink.addEventListener('click', goBack);

  const urlId   = getURLParam('id');
  const urlBack = getURLParam('back');

  if (urlBack) {
    const decoded = decodeURIComponent(urlBack);
    matchDetailsBackPage = decoded.replace(/index\.html\??.*/, '').replace(/football-tracker\.html\??.*/, '').replace(/^\//, '') || decoded;
    sessionStorage.setItem('lastPage', matchDetailsBackPage);
  } else {
    matchDetailsBackPage = sessionStorage.getItem('lastPage') || 'dashboard';
  }

  const matchId = urlId ? parseInt(urlId, 10) : parseInt(sessionStorage.getItem('currentMatchId') || '0', 10);
  if (!matchId) { setTimeout(goBack, 400); return; }
  waitForMatch(matchId);
});

function waitForMatch(id, attempts) {
  attempts = attempts || 0;
  if (typeof getMatch !== 'function' || typeof getAllMatches !== 'function') {
    if (attempts > 20) { showToast('Failed to load match data', 'error'); setTimeout(goBack, 1000); return; }
    setTimeout(() => waitForMatch(id, attempts + 1), 100);
    return;
  }
  const m = getMatch(id);
  if (!m) {
    if (attempts > 20) { showToast('Match #' + id + ' not found', 'error'); setTimeout(goBack, 1000); return; }
    setTimeout(() => waitForMatch(id, attempts + 1), 100);
    return;
  }
  openMatchDetailsView(id);
}

// ─── MAIN RENDER ─────────────────────────────────
function openMatchDetailsView(id) {
  const m = getMatch(id);
  if (!m) { showToast('Match not found', 'error'); setTimeout(goBack, 1000); return; }

  currentMatchDetailId = id;
  mdEventCounter  = 0;
  mdPenaltyActive = false;

  const ht = getTeam(m.homeId);
  const at = getTeam(m.awayId);
  if (!ht || !at) { showToast('Team data missing', 'error'); setTimeout(goBack, 1000); return; }

  const isKnockout = m.type !== 'group';

  // breadcrumb
  const bc = document.getElementById('topbarBreadcrumb');
  if (bc) bc.textContent = `${ht.abbr} vs ${at.abbr} · ${roundLabel(m)}`;

  // hero card
  const statusPill = document.getElementById('mdStatus');
  if (statusPill) {
    statusPill.textContent = m.status.toUpperCase();
    statusPill.className = 'match-status-pill ' + (m.status==='live'?'msp-live':m.status==='finished'?'msp-fin':'msp-up');
  }
  setText('mdSub', `${roundLabel(m)} · ${m.date||'Date TBD'} · ${m.venue||TOURNAMENT.venue}`);

  // team logos
  const hl = document.getElementById('mdHomeTeamLogo');
  const al = document.getElementById('mdAwayTeamLogo');
  if (hl) { hl.style.background = ht.color; hl.textContent = ht.abbr; }
  if (al) { al.style.background = at.color; al.textContent = at.abbr; }
  setText('mdHomeTeamName', ht.name);
  setText('mdAwayTeamName', at.name);

  // scores
  const hs = document.getElementById('mdHomeScore');
  const as_ = document.getElementById('mdAwayScore');
  if (hs) hs.textContent = m.status !== 'upcoming' ? String(m.homeScore ?? 0) : '—';
  if (as_) as_.textContent = m.status !== 'upcoming' ? String(m.awayScore ?? 0) : '—';

  // penalties
  const pensEl = document.getElementById('mdPensDisplay');
  if (pensEl) {
    if (m.homePen !== null && m.homePen !== undefined) {
      pensEl.style.display = 'block';
      pensEl.textContent = `(Pens: ${m.homePen} – ${m.awayPen})`;
    } else {
      pensEl.style.display = 'none';
    }
  }

  // title/time
  setText('mdTitle', `${ht.name} vs ${at.name}`);

  // info cells
  setText('mdRound',  roundLabel(m));
  setText('mdDate',   m.date  || 'TBD');
  setText('mdTime',   m.time  || 'TBD');
  setText('mdVenue',  m.venue || TOURNAMENT.venue);

  // start button
  const startWrap = document.getElementById('mdStartWrap');
  if (startWrap) startWrap.style.display = m.status === 'upcoming' ? 'block' : 'none';

  // edit form defaults
  setText('mdHomeScoreLabel', ht.name + ' Score');
  setText('mdAwayScoreLabel', at.name + ' Score');
  setVal('mdHomeScoreInput', m.homeScore ?? 0);
  setVal('mdAwayScoreInput', m.awayScore ?? 0);

  mdCurrentStatus = m.status === 'upcoming' ? 'live' : m.status;
  toggleClass('mdStatusLive', 'active', mdCurrentStatus === 'live');
  toggleClass('mdStatusFin',  'active', mdCurrentStatus === 'finished');

  setStyle('mdPenaltyToggleWrap', 'display', isKnockout ? 'block' : 'none');
  mdPenaltyActive = m.homePen !== null && m.homePen !== undefined;
  toggleClass('mdPenToggle', 'on', mdPenaltyActive);
  setStyle('mdPenaltySection', 'display', mdPenaltyActive ? 'block' : 'none');
  setText('mdHomePenLabel', ht.name + ' Pens');
  setText('mdAwayPenLabel', at.name + ' Pens');
  if (mdPenaltyActive) {
    setVal('mdHomePenInput', m.homePen ?? 0);
    setVal('mdAwayPenInput', m.awayPen ?? 0);
  }

  // events list in edit form
  const evList = document.getElementById('mdEventsList');
  if (evList) evList.innerHTML = '';
  (m.events || []).forEach(ev => mdAddEventRow(ev.min, ev.type, ev.player, ev.tid, ht, at));

  // hide form initially
  const form = document.getElementById('matchEditForm');
  if (form) form.classList.remove('open');

  // events timeline display
  renderTimeline(m);

  // subtitle
  const evSub = document.getElementById('eventsSubtitle');
  if (evSub) evSub.textContent = m.events && m.events.length
    ? `${m.events.length} event${m.events.length !== 1 ? 's' : ''} recorded`
    : 'Goals, cards & incidents';
}

// ─── TIMELINE ────────────────────────────────────
function renderTimeline(m) {
  const el = document.getElementById('matchEventsCards');
  if (!el) return;
  if (!m || !m.events || m.events.length === 0) {
    el.innerHTML = '<div class="tl-empty">No events recorded yet.</div>';
    return;
  }
  const icons = {
    goal: `
      <div class="ev-icon ev-goal">
        <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:white;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;">
          <circle cx="12" cy="12" r="10"/>
          <polygon points="12,7 14.5,10 17.5,10 16,13 17.5,16 14.5,15.5 12,17 9.5,15.5 6.5,16 8,13 6.5,10 9.5,10"/>
        </svg>
      </div>`,
    own_goal: `
      <div class="ev-icon ev-own-goal">
        <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:white;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;">
          <circle cx="12" cy="12" r="10"/>
          <polygon points="12,7 14.5,10 17.5,10 16,13 17.5,16 14.5,15.5 12,17 9.5,15.5 6.5,16 8,13 6.5,10 9.5,10"/>
          <polyline points="17,3 20,3 20,6" stroke="white" stroke-width="2"/>
          <line x1="20" y1="3" x2="15" y2="8"/>
        </svg>
      </div>`,
    penalty_goal: `
      <div class="ev-icon ev-penalty">
        <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:white;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;">
          <circle cx="12" cy="12" r="10"/>
          <circle cx="12" cy="12" r="3"/>
          <line x1="12" y1="2"  x2="12" y2="6"/>
          <line x1="12" y1="18" x2="12" y2="22"/>
          <line x1="2"  y1="12" x2="6"  y2="12"/>
          <line x1="18" y1="12" x2="22" y2="12"/>
        </svg>
      </div>`,
    yellow_card: `<div class="ev-yellow-card"></div>`,
    red_card: `<div class="ev-red-card"></div>`,
    second_yellow: `<div class="ev-second-yellow"></div>`,
    substitution: `
      <div class="ev-icon ev-sub">
        <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:white;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;">
          <path d="M7 16V4m0 0L3 8m4-4l4 4"/>
          <path d="M17 8v12m0 0l4-4m-4 4l-4-4"/>
        </svg>
      </div>`
  };
  const typeLabel = { goal:'Goal', yellow_card:'Yellow Card', red_card:'Red Card', own_goal:'Own Goal', penalty_goal:'Penalty Goal' };
  el.innerHTML = m.events
    .slice()
    .sort((a,b) => a.min - b.min)
    .map(ev => {
      const team = ev.tid ? getTeam(ev.tid) : null;
      const ht = getTeam(m.homeId);
      const isHome = team && ht && team.id === ht.id;
      return `<div class="tl-item">
        <div class="tl-min">${ev.min}'</div>
        <div class="tl-icon">${icons[ev.type] || '•'}</div>
        <div class="tl-body">
          <div class="tl-player">${ev.player || 'Unknown'}</div>
          <div class="tl-meta">${typeLabel[ev.type] || ev.type.replace(/_/g,' ')}${team ? ' · ' + team.name : ''}</div>
        </div>
        <div class="tl-side">
          ${team ? `<span class="tl-team-badge" style="border-color:${team.color}40;color:${team.color};">${team.abbr}</span>` : ''}
        </div>
      </div>`;
    }).join('');
}

// Helper functions are now in shared.js

// ─── START MATCH ─────────────────────────────────
function mdStartMatch() {
  const m = getMatch(currentMatchDetailId);
  if (!m) { showToast('Match not found', 'error'); return; }
  m.status = 'live';
  m.homeScore = m.homeScore === null ? 0 : m.homeScore;
  m.awayScore = m.awayScore === null ? 0 : m.awayScore;
  saveTournamentData();
  const ht = getTeam(m.homeId), at = getTeam(m.awayId);
  showToast(`${ht?.name || ''} vs ${at?.name || ''} — MATCH STARTED (LIVE)`, 'success');
  openMatchDetailsView(currentMatchDetailId);
}

// ─── EDIT FORM ────────────────────────────────────
function mdToggleEdit() {
  const form = document.getElementById('matchEditForm');
  if (form) form.classList.toggle('open');
}

function mdSetStatus(s, btn) {
  mdCurrentStatus = s;
  document.querySelectorAll('#mdStatusLive, #mdStatusFin').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function mdTogglePenalty() {
  mdPenaltyActive = !mdPenaltyActive;
  toggleClass('mdPenToggle', 'on', mdPenaltyActive);
  setStyle('mdPenaltySection', 'display', mdPenaltyActive ? 'block' : 'none');
}

// ─── EVENT ROWS ───────────────────────────────────
function mdAddEventRow(min, type, player, tid, ht, at) {
  if (!ht || !at) {
    const m = currentMatchDetailId ? getMatch(currentMatchDetailId) : null;
    ht = m ? getTeam(m.homeId) : null;
    at = m ? getTeam(m.awayId) : null;
  }
  min    = min    === undefined ? '' : min;
  type   = type   || 'goal';
  player = player || '';
  tid    = tid    || null;

  const list = document.getElementById('mdEventsList');
  if (!list) return;

  const id  = 'mdev' + (++mdEventCounter);
  const row = document.createElement('div');
  row.className = 'event-row';
  row.id = id;
  row.innerHTML = `
    <input type="number" min="0" max="120" value="${min}" placeholder="Min" class="form-control" style="padding:6px;font-size:.82rem;">
    <select class="form-control" style="padding:6px;font-size:.82rem;">
      <option value="goal"         ${type==='goal'?'selected':''}>⚽ Goal</option>
      <option value="yellow_card"  ${type==='yellow_card'?'selected':''}>🟨 Yellow Card</option>
      <option value="red_card"     ${type==='red_card'?'selected':''}>🟥 Red Card</option>
      <option value="own_goal"     ${type==='own_goal'?'selected':''}>🥅 Own Goal</option>
      <option value="penalty_goal" ${type==='penalty_goal'?'selected':''}>🎯 Penalty Goal</option>
    </select>
    <input type="text" value="${player}" placeholder="Player name" class="form-control" style="padding:6px;font-size:.82rem;">
    <select class="form-control team-sel" style="padding:6px;font-size:.82rem;">
      <option value="">Team</option>
      ${ht ? `<option value="${ht.id}" ${tid===ht.id?'selected':''}>${ht.abbr}</option>` : ''}
      ${at ? `<option value="${at.id}" ${tid===at.id?'selected':''}>${at.abbr}</option>` : ''}
    </select>
    <button class="event-remove" onclick="document.getElementById('${id}').remove()">
      <i class="bi bi-x-lg"></i>
    </button>`;
  list.appendChild(row);
}

function mdAddEvent() { mdAddEventRow(); }

// ─── SAVE ────────────────────────────────────────
function mdSaveResult() {
  const m = getMatch(currentMatchDetailId);
  if (!m) { showToast('Match not found', 'error'); return; }

  const homeScore = parseInt(document.getElementById('mdHomeScoreInput')?.value) || 0;
  const awayScore = parseInt(document.getElementById('mdAwayScoreInput')?.value) || 0;
  const status = mdCurrentStatus;

  let homePen = null, awayPen = null;
  if (mdPenaltyActive) {
    homePen = parseInt(document.getElementById('mdHomePenInput')?.value) || 0;
    awayPen = parseInt(document.getElementById('mdAwayPenInput')?.value) || 0;
  }

  // Save to backend API
  if (typeof isSyncing !== 'undefined') isSyncing = true;
  showToast('Saving match result...', 'info');

  saveMatchResult(currentMatchDetailId, homeScore, awayScore, status, { home: homePen, away: awayPen })
    .then(() => {
      // Update local state
      m.homeScore = homeScore;
      m.awayScore = awayScore;
      m.status = status;
      m.homePen = homePen;
      m.awayPen = awayPen;
      m.events = [];

      // Save events to backend
      document.querySelectorAll('#mdEventsList .event-row').forEach(row => {
        const inp = row.querySelectorAll('input, select');
        if (inp.length < 4) return;
        const min = parseInt(inp[0].value);
        const type = inp[1].value;
        const player = inp[2].value.trim();
        const tid = inp[3].value ? parseInt(inp[3].value) : null;
        if (min || player) {
          m.events.push({ min: min || 0, type, player, tid });
          // Send event to backend
          if (typeof addMatchEvent === 'function') {
            addMatchEvent(currentMatchDetailId, type, min, null, player, tid)
              .catch(e => console.error('Failed to save event:', e));
          }
        }
      });

      const ht = getTeam(m.homeId);
      const at = getTeam(m.awayId);
      showToast(`${ht?.abbr || ''} ${m.homeScore}–${m.awayScore} ${at?.abbr || ''} saved ✓`, 'success');

      // ─── AUTO-CROWN CHAMPION IF FINAL MATCH FINISHED ──────────────
      if (m.type === 'final' && m.status === 'finished') {
        let winner = null;
        
        // Determine winner: penalties override regulation if present
        if (m.homePen !== null && m.awayPen !== null) {
          winner = m.homePen > m.awayPen ? ht : at;
        } else {
          winner = m.homeScore > m.awayScore ? ht : at;
        }
        
        if (winner) {
          if (typeof knockout !== 'undefined') knockout.champion = winner;
          if (typeof TOURNAMENT !== 'undefined') TOURNAMENT.phase = 'completed';
          showToast(`🏆 ${winner.name} IS CHAMPION! 🏆`, 'success');
        }
      }

      // Close the edit form and refresh the view
      const form = document.getElementById('matchEditForm');
      if (form) form.classList.remove('open');
      openMatchDetailsView(currentMatchDetailId);
      
      if (typeof isSyncing !== 'undefined') isSyncing = false;
    })
    .catch(error => {
      console.error('Error saving match result:', error);
      showToast('Failed to save result: ' + error.message, 'error');
      if (typeof isSyncing !== 'undefined') isSyncing = false;
    });
}
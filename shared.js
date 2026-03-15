// ═══════════════════════════════════════
// SHARED UTILITIES
// ═══════════════════════════════════════

// DOM Helpers
function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
function setHTML(id, val) { const el = document.getElementById(id); if (el) el.innerHTML = val; }
function setVal(id, val)  { const el = document.getElementById(id); if (el) el.value = val; }
function setStyle(id, prop, val) { const el = document.getElementById(id); if (el) el.style[prop] = val; }
function toggleClass(id, cls, force) { const el = document.getElementById(id); if (el) el.classList.toggle(cls, force); }

// Toast notifications
function showToast(msg, type='info') {
  const wrap = document.getElementById('toastContainer');
  if (!wrap) return;
  
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3.05h16.94a2 2 0 0 0 1.71-3.05L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
  };
  
  toast.innerHTML = (icons[type] || icons.info) + msg;
  wrap.appendChild(toast);
  
  setTimeout(() => {
    toast.style.animation = 'toastIn .25s ease reverse';
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}

// Round labels for matches
function roundLabel(m) {
  if (m.type === 'group') return `Group ${m.group}`;
  if (m.type === 'qf') return 'Quarter-Final';
  if (m.type === 'sf') return 'Semi-Final';
  if (m.type === 'third') return '3rd Place Match';
  if (m.type === 'final') return 'Final';
  return 'Match';
}

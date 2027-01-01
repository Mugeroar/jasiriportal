// core.js — shared toolkit for all Jasiri Portal hubs
import { auth, db } from './firebase-config.js';
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import {
  ref, onValue, get, set, push, update, remove, query, orderByChild, equalTo
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-database.js";

/* ---------- constants ---------- */
export const MODULES = {
  efh: { code: 'EFH', name: 'Finance Hub',     icon: 'fa-coins',          href: 'efh.html', tone: 'gold'   },
  elh: { code: 'ELH', name: 'Logistics Hub',   icon: 'fa-truck-fast',     href: 'elh.html', tone: 'blue'   },
  erh: { code: 'ERH', name: 'Resource Hub',    icon: 'fa-warehouse',      href: 'erh.html', tone: 'teal'   },
  esh: { code: 'ESH', name: 'Sales Hub',       icon: 'fa-chart-line',     href: 'esh.html', tone: 'green'  },
  emh: { code: 'EMH', name: 'Management Hub',  icon: 'fa-user-tie',       href: 'emh.html', tone: 'purple' },
  eph: { code: 'EPH', name: 'Procurement Hub', icon: 'fa-cart-shopping',  href: 'eph.html', tone: 'orange' },
  dashboard: { code: 'Dashboard', name: 'Dashboard', icon: 'fa-gauge-high', href: 'dashboard.html', tone: 'orange' },
  prh: { code: 'PRH', name: 'Production Hub',  icon: 'fa-industry',       href: 'prh.html', tone: 'red'    },
  hubs: { code: 'DIR', name: 'Modules & Tools', icon: 'fa-table-cells-large',        href: 'hubs.html', tone: 'green' }
};

export const PATHS = {
  admins:             'jasiri_portal/admins',
  roles:              'jasiri_portal/roles',
  presence:           'jasiri_portal/presence',
  dashboard:          'jasiri_portal/dashboard',
  locations:          'jasiri_portal/dashboard/locations',
  stats:              'jasiri_portal/dashboard/stats',
  views:              'jasiri_portal/views',
  transactions:       'jasiri_portal/shared/transactions',
  invoices:           'jasiri_portal/shared/invoices',
  purchases:          'jasiri_portal/shared/purchases',
  shipments:          'jasiri_portal/shared/shipments',
  inventory:          'jasiri_portal/shared/inventory',
  orders:             'jasiri_portal/shared/orders',
  approvals:          'jasiri_portal/shared/approvals',
  audit:              'jasiri_portal/shared/audit',
  suppliers:          'jasiri_portal/shared/suppliers',
  bom:                'jasiri_portal/shared/bom',
  stockMovements:     'jasiri_portal/shared/stockMovements',
  workOrders:         'jasiri_portal/shared/workOrders',
  transfers:          'jasiri_portal/shared/transfers',
  productionRequests: 'jasiri_portal/shared/productionRequests'
};

/* ---------- guards + lifecycle ---------- */
const _timers = new Set();
const _listeners = [];
const _unsubs = [];
let _alive = true;

export function safe(fn, ctx){
  return function(){
    try { return fn.apply(ctx || this, arguments); }
    catch (err) { if (window.console && console.warn) console.warn('[Jasiri core]', err); }
  };
}
export function addListener(target, type, handler, opts){
  if (!target || !target.addEventListener) return;
  const wrapped = safe(handler, target);
  target.addEventListener(type, wrapped, opts);
  _listeners.push({ target, type, handler: wrapped, opts });
}
export function setTimer(fn, ms){
  const id = setTimeout(safe(fn), ms);
  _timers.add(id);
  return id;
}
export function clearTimer(id){ clearTimeout(id); _timers.delete(id); }
export function trackUnsub(fn){ if (typeof fn === 'function') _unsubs.push(fn); }

export function initLifecycle(){
  addListener(document, 'visibilitychange', () => {
    document.documentElement.dataset.hidden = document.hidden ? '1' : '0';
  });
  const clean = safe(() => {
    _alive = false;
    _timers.forEach(clearTimeout); _timers.clear();
    _listeners.forEach(l => { try { l.target.removeEventListener(l.type, l.handler, l.opts); } catch(e){} });
    _listeners.length = 0;
    _unsubs.forEach(u => { try { u(); } catch(e){} }); _unsubs.length = 0;
  });
  addListener(window, 'pagehide', clean, { once: true });
  addListener(window, 'beforeunload', clean, { once: true });
}
export function isAlive(){ return _alive; }

/* ---------- THEME SYSTEM (Vercel-style) ---------- */
let _themeInitialized = false;
export function initTheme(){
  if (_themeInitialized) return;
  _themeInitialized = true;
  const html = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem('jasiri-theme'); } catch(e){}
  if (saved === 'light' || saved === 'dark'){
    html.setAttribute('data-theme', saved);
  } else {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    html.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  }
}
export function toggleTheme(){
  const html = document.documentElement;
  const current = html.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  try { localStorage.setItem('jasiri-theme', next); } catch(e){}
  // Update any theme toggle icons
  document.querySelectorAll('[data-theme-icon]').forEach(el => {
    el.className = next === 'dark' ? 'fas fa-moon' : 'fas fa-sun';
  });
  return next;
}
export function getTheme(){
  return document.documentElement.getAttribute('data-theme') || 'dark';
}
export function mountThemeToggle(buttonId){
  const btn = document.getElementById(buttonId || 'themeToggle');
  if (!btn) return;
  const icon = btn.querySelector('i') || btn;
  const updateIcon = () => {
    const theme = getTheme();
    if (icon && icon !== btn) {
      icon.className = theme === 'dark' ? 'fas fa-moon' : 'fas fa-sun';
    }
  };
  updateIcon();
  addListener(btn, 'click', () => { toggleTheme(); updateIcon(); });
}

/* ---------- SIDEBAR HELPERS ---------- */
export function initSidebar(sidebarId, toggleId, mobileBtnId){
  const sidebar = document.getElementById(sidebarId || 'sidebar');
  const toggle = document.getElementById(toggleId || 'sidebarToggle');
  const mobileBtn = document.getElementById(mobileBtnId || 'mobileMenuBtn');
  if (!sidebar) return;

  // Auto-upgrade legacy white-box sidebar logo to transparent emblem (zero HTML edits on hub pages)
  const brandImg = sidebar.querySelector('.sidebar-brand img');
  if (brandImg && brandImg.getAttribute('src') && brandImg.getAttribute('src').includes('j(1).webp')) {
    brandImg.src = './jasiri-emblem.png';
    brandImg.style.borderRadius = '50%';
    brandImg.style.objectFit = 'contain';
    brandImg.style.background = 'transparent';
    brandImg.style.width = '32px';
    brandImg.style.height = '32px';
  }

  const isMobile = () => window.innerWidth <= 900;

  if (toggle){
    addListener(toggle, 'click', () => {
      if (isMobile()) sidebar.classList.toggle('mobile-open');
      else sidebar.classList.toggle('collapsed');
    });
  }
  if (mobileBtn){
    addListener(mobileBtn, 'click', () => sidebar.classList.toggle('mobile-open'));
  }
  addListener(window, 'resize', () => {
    if (!isMobile()) sidebar.classList.remove('mobile-open');
  });
  // Close on nav click (mobile)
  sidebar.querySelectorAll('.nav-item').forEach(item => {
    addListener(item, 'click', () => {
      if (isMobile()) sidebar.classList.remove('mobile-open');
    });
  });
  // Mark active nav item based on current page
  const currentPage = window.location.pathname.split('/').pop() || 'dashboard.html';
  sidebar.querySelectorAll('.nav-item').forEach(item => {
    const href = item.getAttribute('href');
    if (href && (href === currentPage || currentPage === '' && href === 'dashboard.html')) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });
}

/* ---------- toast + global error net ---------- */
let _toastEl = null, _toastTimer = null;
export function toast(msg, ms){
  try {
    if (!_toastEl){
      _toastEl = document.createElement('div');
      _toastEl.setAttribute('role', 'status');
      _toastEl.setAttribute('aria-live', 'polite');
      _toastEl.className = 'toast';
      document.body.appendChild(_toastEl);
    }
    _toastEl.textContent = msg;
    _toastEl.classList.add('show');
    if (_toastTimer) clearTimer(_toastTimer);
    _toastTimer = setTimer(() => {
      if (_toastEl) _toastEl.classList.remove('show');
    }, ms || 2600);
  } catch(e){}
}
window.addEventListener('error', () => toast('Something went wrong — please retry.'), true);
window.addEventListener('unhandledrejection', () => toast('Something went wrong — please retry.'), true);

/* ---------- formatting ---------- */
export function kes(v){
  if (v == null || isNaN(Number(v))) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  let out;
  if (abs >= 1e6) out = (n/1e6).toFixed(2) + 'M';
  else if (abs >= 1e3) out = (n/1e3).toFixed(1) + 'K';
  else out = n.toFixed(0);
  return 'KES ' + out;
}
export function kesFull(v){
  if (v == null || isNaN(Number(v))) return '—';
  return 'KES ' + Number(v).toLocaleString('en-KE', { maximumFractionDigits: 0 });
}
export function fmtDate(ts){
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-KE', { day:'2-digit', month:'short', year:'numeric' });
}
export function fmtDateTime(ts){
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-KE', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
}
export function relTime(ts){
  if (!ts) return '—';
  const d = new Date(ts).getTime();
  if (isNaN(d)) return '—';
  const diff = Date.now() - d;
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  const day = Math.floor(h / 24);
  return day + 'd ago';
}
export function initialsFrom(name, email){
  const src = (name || email || 'U').trim();
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}
export function escapeHtml(s){
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

/* ---------- auth + presence ---------- */
let _currentUser = null;
export function currentUser(){ return _currentUser; }

export function requireAuth(onReady){
  initLifecycle();
  initTheme();
  try {
    const unsub = onAuthStateChanged(auth, async user => {
      _currentUser = user || null;
      if (!user){ window.location.replace('index.html'); return; }
      try { await user.getIdToken(true); } catch(e){}
      writePresence(user, true);
      (async () => {
        let role = 'operations';
        let isAdmin = false;
        try {
          const snap = await get(ref(db, PATHS.roles + '/' + user.uid));
          if (snap && snap.exists()){
            const v = snap.val();
            const r = v && (v.role || v);
            if (r === 'admin' || r === 'operations') role = r;
          }
          const adm = await get(ref(db, PATHS.admins + '/' + user.uid));
          if (adm && adm.exists() && adm.val() === true){ isAdmin = true; role = 'admin'; }
        } catch(e){}
        try { onReady && onReady(user, role, isAdmin); } catch(e){ console.warn(e); }
        try { mountJasiriAssistant({ role }); } catch(e){}
      })();
    });
    trackUnsub(unsub);
  } catch(e){ window.location.replace('index.html'); }
  addListener(document, 'visibilitychange', () => {
    if (_currentUser) writePresence(_currentUser, !document.hidden);
  });
  addListener(window, 'beforeunload', () => {
    if (_currentUser) writePresence(_currentUser, false);
  });
}

export function writePresence(user, online){
  if (!user || !user.uid) return;
  try {
    set(ref(db, PATHS.presence + '/' + user.uid), {
      online: !!online,
      lastSeen: Date.now(),
      email: user.email || null,
      name: user.displayName || (user.email || '').split('@')[0] || 'User'
    }).catch(()=>{});
  } catch(e){}
}

export async function doSignOut(){
  try {
    if (_currentUser) writePresence(_currentUser, false);
    await signOut(auth);
    window.location.replace('index.html');
  } catch(e){ toast('Could not sign out. Please try again.'); }
}

/* ---------- shared writes ---------- */
export async function addTransaction(tx){
  const id = push(ref(db, PATHS.transactions)).key;
  const payload = Object.assign({
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    createdByEmail: _currentUser ? _currentUser.email : null
  }, tx);
  await set(ref(db, PATHS.transactions + '/' + id), payload);
  return id;
}
export async function addInvoice(inv){
  const id = push(ref(db, PATHS.invoices)).key;
  const payload = Object.assign({
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null
  }, inv);
  await set(ref(db, PATHS.invoices + '/' + id), payload);
  return id;
}
export async function addPurchase(p){
  const id = push(ref(db, PATHS.purchases)).key;
  const payload = Object.assign({
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null
  }, p);
  await set(ref(db, PATHS.purchases + '/' + id), payload);
  return id;
}
export async function addAudit(entry){
  try {
    const id = push(ref(db, PATHS.audit)).key;
    await set(ref(db, PATHS.audit + '/' + id), Object.assign({
      at: Date.now(),
      by: _currentUser ? _currentUser.uid : null,
      byEmail: _currentUser ? _currentUser.email : null
    }, entry));
  } catch(e){}
}

/* ---------- suppliers ---------- */
export async function addSupplier(s){
  const id = push(ref(db, PATHS.suppliers)).key;
  const payload = Object.assign({
    status: 'active',
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    createdByEmail: _currentUser ? _currentUser.email : null
  }, s);
  await set(ref(db, PATHS.suppliers + '/' + id), payload);
  return id;
}
export async function updateSupplier(id, s){
  await update(ref(db, PATHS.suppliers + '/' + id), s);
}
export async function removeSupplier(id){
  await remove(ref(db, PATHS.suppliers + '/' + id));
}

/* ---------- purchase orders ---------- */
export async function createPurchaseOrder(po){
  const id = push(ref(db, PATHS.purchases)).key;
  const payload = Object.assign({
    status: 'ordered',
    paid: false,
    source: 'eph',
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    createdByEmail: _currentUser ? _currentUser.email : null
  }, po);
  await set(ref(db, PATHS.purchases + '/' + id), payload);
  return id;
}
export async function receivePurchaseOrder(id, po){
  await update(ref(db, PATHS.purchases + '/' + id), {
    status: 'received',
    receivedAt: Date.now()
  });
}

/* ---------- inventory ---------- */
export async function addInventoryItem(item){
  const id = push(ref(db, PATHS.inventory)).key;
  const payload = Object.assign({
    quantity: 0,
    reorderLevel: 0,
    source: 'erh',
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    updatedAt: Date.now()
  }, item);
  await set(ref(db, PATHS.inventory + '/' + id), payload);
  return id;
}
export async function updateInventoryItem(id, patch){
  await update(ref(db, PATHS.inventory + '/' + id), Object.assign({
    updatedAt: Date.now()
  }, patch));
}
export async function removeInventoryItem(id){
  await remove(ref(db, PATHS.inventory + '/' + id));
}
export async function adjustStock(id, delta){
  const snap = await get(ref(db, PATHS.inventory + '/' + id));
  if (!snap || !snap.exists()) return null;
  const cur = snap.val() || {};
  const next = Math.max(0, (Number(cur.quantity) || 0) + Number(delta || 0));
  await update(ref(db, PATHS.inventory + '/' + id), { quantity: next, updatedAt: Date.now() });
  return next;
}

/* ---------- location-aware inventory lookup ---------- */
export function findInventoryRow(items, sku, location){
  const s = String(sku || '').trim().toLowerCase();
  const l = String(location || 'unassigned').trim().toLowerCase();
  if (!s) return null;
  for (const k in items){
    const it = items[k];
    if (!it || !it.sku) continue;
    if (String(it.sku).trim().toLowerCase() === s &&
        String(it.location || 'unassigned').trim().toLowerCase() === l){
      return { key: k, item: it };
    }
  }
  return null;
}

export async function decrementStockAtLocation(sku, location, qty){
  const s = String(sku || '').trim().toLowerCase();
  const l = String(location || 'unassigned').trim().toLowerCase();
  const q = Number(qty) || 0;
  if (!s || q <= 0) return null;
  const snap = await get(ref(db, PATHS.inventory));
  const items = snap && snap.exists() ? snap.val() : {};
  const hit = findInventoryRow(items, s, l);
  if (!hit) return null;
  const cur = hit.item || {};
  const next = Math.max(0, (Number(cur.quantity) || 0) - q);
  await update(ref(db, PATHS.inventory + '/' + hit.key), {
    quantity: next,
    updatedAt: Date.now()
  });
  return next;
}

export async function postPurchaseToInventory(po){
  const lines = Object.values(po.lines || {});
  for (const line of lines){
    if (!line || !line.sku) continue;
    const all = await get(ref(db, PATHS.inventory));
    const items = all && all.exists() ? all.val() : {};
    let matchKey = null;
    for (const k in items){
      if (items[k] && items[k].sku === line.sku){ matchKey = k; break; }
    }
    if (matchKey){
      const cur = items[matchKey] || {};
      const next = Math.max(0, (Number(cur.quantity) || 0) + Number(line.qty || 0));
      await update(ref(db, PATHS.inventory + '/' + matchKey), { quantity: next, updatedAt: Date.now() });
    } else {
      await addInventoryItem({
        sku: line.sku,
        name: line.name || line.sku,
        category: 'procurement',
        unitCost: Number(line.unitCost) || 0,
        price: Number(line.unitCost) || 0,
        quantity: Number(line.qty) || 0,
        location: 'unassigned',
        source: 'eph'
      });
    }
  }
}

/* ---------- approvals ---------- */
export async function requestApproval(payload){
  const id = push(ref(db, PATHS.approvals)).key;
  const data = Object.assign({
    createdAt: Date.now(),
    requestedBy: _currentUser ? _currentUser.uid : null,
    requestedByEmail: _currentUser ? _currentUser.email : null,
    status: 'pending'
  }, payload);
  await set(ref(db, PATHS.approvals + '/' + id), data);
  return id;
}
export async function decideApproval(id, decision){
  if (decision !== 'approved' && decision !== 'rejected') return;
  await update(ref(db, PATHS.approvals + '/' + id), {
    status: decision,
    decidedBy: _currentUser ? _currentUser.uid : null,
    decidedByEmail: _currentUser ? _currentUser.email : null,
    decidedAt: Date.now()
  });
}

/* ---------- audit lookup ---------- */
export function subscribeAuditForRef(reference, onData){
  if (!reference) return null;
  try {
    const q = query(ref(db, PATHS.audit), orderByChild('reference'), equalTo(reference));
    const unsub = onValue(q, snap => {
      const v = snap.val() || {};
      const items = Object.keys(v).map(k => Object.assign({ _key: k }, v[k]))
        .sort((a, b) => (b.at || 0) - (a.at || 0));
      try { onData(items); } catch(e){}
    }, () => { try { onData([]); } catch(e){} });
    trackUnsub(unsub);
    return unsub;
  } catch(e){ return null; }
}

/* ---------- live readers ---------- */
export function subscribe(path, onData, onErr){
  try {
    const r = ref(db, path);
    const unsub = onValue(r, snap => {
      const v = snap.val() || {};
      const items = Object.keys(v).map(k => {
        const o = v[k] || {};
        o._key = k;
        return o;
      });
      try { onData(items, snap); } catch(e){ console.warn(e); }
    }, err => { if (onErr) onErr(err); });
    trackUnsub(unsub);
    return unsub;
  } catch(e){ return null; }
}
export function subscribeRaw(path, onData, onErr){
  try {
    const unsub = onValue(ref(db, path), snap => {
      try { onData(snap.val(), snap); } catch(e){ console.warn(e); }
    }, err => { if (onErr) onErr(err); });
    trackUnsub(unsub);
    return unsub;
  } catch(e){ return null; }
}

/* ---------- data-driven grid ---------- */
export function renderGrid(opts){
  const { head, body, rows, view, sort, onSort, renderCell } = opts;
  if (!head || !body) return;
  const cols = (view && view.columns) ? view.columns : [];
  const sortCol = sort ? sort.col : null;
  const sortDir = sort ? sort.dir : 'desc';
  head.innerHTML = '<tr>' + cols.map(c => {
    const isSort = sortCol === c.key;
    const cls = (c.sortable ? 'sortable ' : 'no-sort ') + (isSort ? ('sort-' + sortDir) : '');
    const align = c.align === 'right' ? ' style="text-align:right"' : '';
    return `<th class="${cls.trim()}" data-sort="${c.key}"${align}>${escapeHtml(c.label)}</th>`;
  }).join('') + '<th class="no-sort" style="text-align:right">Actions</th></tr>';
  if (!rows || !rows.length){ body.innerHTML = ''; return; }
  body.innerHTML = rows.map(row => {
    const key = escapeHtml(row._key || '');
    let html = `<tr data-key="${key}" style="cursor:pointer">`;
    cols.forEach(c => {
      const raw = row[c.key];
      let display;
      if (typeof renderCell === 'function'){
        const custom = renderCell(row, c);
        display = custom != null ? custom : escapeHtml(raw == null ? '—' : raw);
      } else {
        display = escapeHtml(raw == null ? '—' : raw);
      }
      const cls = (c.align === 'right' ? 'right ' : '') + (c.cls || '');
      html += `<td class="${cls.trim()}">${display}</td>`;
    });
    html += '<td><div class="row-actions"><button class="row-btn" data-open="' + key + '" title="Open"><i class="fas fa-up-right-from-square"></i></button></div></td>';
    html += '</tr>';
    return html;
  }).join('');
  addListener(head, 'click', e => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    const newDir = (sortCol === key && sortDir === 'desc') ? 'asc' : 'desc';
    if (typeof onSort === 'function') onSort(key, newDir);
  });
}
export function loadViewConfig(module, fallback){
  return new Promise(resolve => {
    try {
      get(ref(db, PATHS.views + '/' + module)).then(snap => {
        if (snap && snap.exists()){
          const v = snap.val();
          if (v && Array.isArray(v.columns) && v.columns.length){ resolve(v); return; }
        }
        resolve(fallback);
      }).catch(() => resolve(fallback));
    } catch(e){ resolve(fallback); }
  });
}

/* ---------- topbar builder (shell-aware) ---------- */
export function renderTopbar(activeModule, user, role){
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const mod = MODULES[activeModule] || null;
  const displayName = user.displayName || (user.email || '').split('@')[0] || 'User';
  const isAdmin = role === 'admin';

  bar.innerHTML = `
    <button class="mobile-menu-btn" id="mobileMenuBtn" type="button" aria-label="Open menu">
      <i class="fas fa-bars"></i>
    </button>
    <div class="tb-search">
      <i class="fas fa-magnifying-glass"></i>
      <input type="search" id="tb-search-input" placeholder="Search modules, tools, notices…" aria-label="Search">
      <span class="kbd-hint" style="font-size:10px;opacity:.6;padding:2px 6px;border:1px solid var(--border-subtle);border-radius:4px;white-space:nowrap">Ctrl K</span>
    </div>
    <div class="tb-right">
      <div class="tb-clock" id="tb-clock">—</div>
      <button class="theme-toggle" id="themeToggle" type="button" aria-label="Toggle theme" title="Toggle theme">
        <i class="fas fa-moon" id="themeIcon"></i>
      </button>
      <button class="tb-icon-btn" type="button" aria-label="Notifications">
        <i class="fas fa-bell"></i>
        <span class="badge" id="notifBadge" style="display:none">0</span>
      </button>
      <div class="tb-user">
        <div class="tb-avatar">${escapeHtml(initialsFrom(user.displayName, user.email))}</div>
        <div class="tb-user-meta">
          <b>${escapeHtml(displayName)}</b>
          <span>${isAdmin ? 'Administrator' : 'Operations Manager'}</span>
        </div>
      </div>
      <button class="tb-signout" id="tb-signout" type="button" aria-label="Sign out" title="Sign out">
        <i class="fas fa-arrow-right-from-bracket"></i>
      </button>
    </div>
  `;

  // Clock
  const clock = document.getElementById('tb-clock');
  if (clock){
    const tick = () => {
      const d = new Date();
      const t = [d.getHours(), d.getMinutes(), d.getSeconds()]
        .map(n => String(n).padStart(2,'0')).join(':');
      const tz = (Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(d).find(p => p.type === 'timeZoneName') || {}).value || '';
      clock.textContent = tz ? `${t} ${tz}` : t;
    };
    tick();
    const id = setInterval(tick, 1000);
    _timers.add(id);
  }

  // Theme toggle
  mountThemeToggle('themeToggle');

  // Sign out
  const out = document.getElementById('tb-signout');
  if (out) addListener(out, 'click', doSignOut);

  // Ctrl/Cmd + K shortcut to focus topbar search
  const sInput = document.getElementById('tb-search-input');
  if (sInput) {
    addListener(document, 'keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        sInput.focus();
      }
    });
  }

  // Mobile menu
  const mobileBtn = document.getElementById('mobileMenuBtn');
  if (mobileBtn) {
    addListener(mobileBtn, 'click', () => {
      const sb = document.getElementById('sidebar');
      if (sb) sb.classList.toggle('mobile-open');
    });
  }
}

/* ---------- constellation ---------- */
export function mountConstellation(canvasId){
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;
  const canvas = document.getElementById(canvasId || 'constellation');
  if (!canvas || !canvas.getContext) return;
  let ctx;
  try { ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }); }
  catch(e){ try { ctx = canvas.getContext('2d'); } catch(e2){ ctx = null; } }
  if (!ctx) return;

  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  let W = 0, H = 0, particles = [];
  const mouse = { x: -9999, y: -9999, active: false };
  let rafId = null, lastTime = 0, resizeTimer = null;

  function build(){
    const count = Math.min(70, Math.floor((window.innerWidth * window.innerHeight) / 20000));
    particles = [];
    for (let i = 0; i < count; i++){
      particles.push({
        x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight,
        vx: (Math.random() - .5) * 0.018, vy: (Math.random() - .5) * 0.018,
        r: Math.random() * 1.3 + 0.4, a: Math.random() * 0.4 + 0.12
      });
    }
  }
  function resize(){
    try {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.floor(W * DPR); canvas.height = Math.floor(H * DPR);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0); build();
    } catch(e){ if (rafId) cancelAnimationFrame(rafId); rafId = null; }
  }
  function step(dt){
    if (dt > 100) dt = 100;
    for (let i = 0; i < particles.length; i++){
      const p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < 0){ p.x = 0; p.vx *= -1; } else if (p.x > W){ p.x = W; p.vx *= -1; }
      if (p.y < 0){ p.y = 0; p.vy *= -1; } else if (p.y > H){ p.y = H; p.vy *= -1; }
      if (mouse.active){
        const dx = mouse.x - p.x, dy = mouse.y - p.y;
        const d2 = dx*dx + dy*dy;
        if (d2 < 130*130 && d2 > 0.01){
          const d = Math.sqrt(d2); p.x -= dx / d * 0.3; p.y -= dy / d * 0.3;
        }
      }
    }
  }
  function draw(){
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < particles.length; i++){
      const p = particles[i];
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245,196,81,' + p.a.toFixed(2) + ')'; ctx.fill();
    }
    for (let i = 0; i < particles.length; i++){
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j++){
        const b = particles[j];
        const dx = a.x - b.x, dy = a.y - b.y, d2 = dx*dx + dy*dy;
        if (d2 < 110*110){
          const d = Math.sqrt(d2), alpha = (1 - d / 110) * 0.22;
          ctx.strokeStyle = 'rgba(245,196,81,' + alpha.toFixed(3) + ')';
          ctx.lineWidth = 0.55;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
  }
  function loop(now){
    if (!_alive) return;
    if (!document.hidden){
      if (!lastTime) lastTime = now;
      const dt = now - lastTime; lastTime = now;
      step(dt); draw();
    } else { lastTime = 0; }
    rafId = requestAnimationFrame(safe(loop));
  }
  resize();
  _unsubs.push(() => { if (rafId) cancelAnimationFrame(rafId); rafId = null; });
  addListener(window, 'resize', () => {
    if (resizeTimer) clearTimer(resizeTimer);
    resizeTimer = setTimer(resize, 180);
  }, { passive: true });
  addListener(window, 'mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; }, { passive: true });
  addListener(window, 'mouseleave', () => { mouse.active = false; mouse.x = -9999; mouse.y = -9999; }, { passive: true });
  lastTime = 0;
  rafId = requestAnimationFrame(safe(loop));
}

/* ---------- PRH additions ---------- */
export async function addBOM(bom){
  const id = push(ref(db, PATHS.bom)).key;
  const payload = Object.assign({
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    createdByEmail: _currentUser ? _currentUser.email : null
  }, bom);
  await set(ref(db, PATHS.bom + '/' + id), payload);
  return id;
}
export async function updateBOM(id, patch){
  await update(ref(db, PATHS.bom + '/' + id), Object.assign({ updatedAt: Date.now() }, patch));
}
export async function removeBOM(id){
  await remove(ref(db, PATHS.bom + '/' + id));
}
export async function addStockMovement(mv){
  const id = push(ref(db, PATHS.stockMovements)).key;
  await set(ref(db, PATHS.stockMovements + '/' + id), Object.assign({
    createdAt: Date.now(),
    createdBy: _currentUser ? _currentUser.uid : null,
    createdByEmail: _currentUser ? _currentUser.email : null
  }, mv));
  return id;
}
export async function addProductionRequest(req){
  const id = push(ref(db, PATHS.productionRequests)).key;
  const payload = Object.assign({
    createdAt: Date.now(),
    requestedBy: _currentUser ? _currentUser.uid : null,
    requestedByEmail: _currentUser ? _currentUser.email : null,
    status: 'pending'
  }, req);
  await set(ref(db, PATHS.productionRequests + '/' + id), payload);
  return id;
}

/* ---------- ESH fulfill helper (store-aware, backward compatible) ---------- */
export async function fulfillOrderAndDecrementStock(orderId, order, storeKey){
  const lines = Object.values(order.lines || {});
  const store = String(
    (storeKey != null ? storeKey : (order && (order.store || order.location))) || ''
  ).trim().toLowerCase();

  if (lines.length){
    const all = await get(ref(db, PATHS.inventory));
    const items = all && all.exists() ? all.val() : {};

    const skuToKey = {};
    for (const k in items){
      const it = items[k];
      if (it && it.sku) skuToKey[String(it.sku).toLowerCase()] = k;
    }

    for (const line of lines){
      const sku = String(line.sku || '').toLowerCase();
      let key = null;

      if (store){
        const hit = findInventoryRow(items, sku, store);
        if (hit) key = hit.key;
        else console.warn('[fulfill] no inventory row for', sku, 'at store', store);
      } else {
        key = skuToKey[sku];
      }

      if (!key) continue;
      const cur = items[key] || {};
      const next = Math.max(0, (Number(cur.quantity) || 0) - (Number(line.qty) || 0));
      await update(ref(db, PATHS.inventory + '/' + key), {
        quantity: next,
        updatedAt: Date.now()
      });
    }
  }

  const patch = {
    status: 'fulfilled',
    fulfilledAt: Date.now()
  };
  if (store) patch.store = store;
  await update(ref(db, PATHS.orders + '/' + orderId), patch);
}

/* ---------- Shell helper: render sidebar nav ---------- */
export function renderSidebarNav(activeModule){
  const nav = document.getElementById('sidebarNav');
  if (!nav) return;

  const currentPage = (window.location.pathname.split('/').pop() || 'dashboard.html').toLowerCase();

  const groups = [
    {
      title: 'Operations',
      items: [
        { module: 'dashboard', label: 'Dashboard', icon: 'fa-gauge-high' },
        { module: 'hubs',      label: 'Modules & Tools', icon: 'fa-table-cells-large' },
        { module: 'efh',       label: 'Finance Hub', icon: 'fa-coins' },
        { module: 'esh',       label: 'Sales Hub', icon: 'fa-chart-line' },
        { module: 'eph',       label: 'Procurement Hub', icon: 'fa-cart-shopping' },
        { module: 'erh',       label: 'Resource Hub', icon: 'fa-warehouse' },
        { module: 'prh',       label: 'Production Hub', icon: 'fa-industry' },
        { module: 'elh',       label: 'Logistics Hub', icon: 'fa-truck-fast' },
        { module: 'emh',       label: 'Management Hub', icon: 'fa-user-tie' }
      ]
    },
    {
      title: 'Administration',
      items: [
        { href: 'users.html',    label: 'User Management', icon: 'fa-users-gear' },
        { href: 'roles.html',    label: 'Roles & Permissions', icon: 'fa-shield-halved' },
        { href: 'audit.html',    label: 'Audit Logs', icon: 'fa-clipboard-list' },
        { href: 'settings.html', label: 'System Settings', icon: 'fa-gear' }
      ]
    },
    {
      title: 'Workspaces',
      items: [
        { href: 'project-management.html',   label: 'Project Management', icon: 'fa-diagram-project' },
        { href: 'intranet.html',             label: 'Intranet', icon: 'fa-building-user' },
        { href: 'operations-analytics.html', label: 'Analytics', icon: 'fa-chart-column' },
        { href: 'downloads-uploads.html',    label: 'Downloads & Uploads', icon: 'fa-cloud-arrow-down' }
      ]
    }
  ];

  let html = '';
  groups.forEach(group => {
    html += `<div class="nav-group"><div class="nav-group-title">${group.title}</div>`;
    group.items.forEach(item => {
      if (item.module){
        const mod = MODULES[item.module];
        if (!mod) return;
        const isAct = item.module === activeModule || mod.href.toLowerCase() === currentPage;
        html += `<a class="nav-item ${isAct ? 'active' : ''}" href="${mod.href}">
          <i class="fas ${item.icon}"></i>
          <span class="nav-label">${item.label}</span>
        </a>`;
      } else {
        const isAct = item.href.toLowerCase() === currentPage;
        html += `<a class="nav-item ${isAct ? 'active' : ''}" href="${item.href}">
          <i class="fas ${item.icon}"></i>
          <span class="nav-label">${item.label}</span>
        </a>`;
      }
    });
    html += '</div>';
  });

  nav.innerHTML = html;
}

/* ---------- JASIRI ASSISTANT (Floating AI Portal Guide) ---------- */
// Set this URL after deploying jasiri-assistant-worker.js to Cloudflare Workers.
// Leave empty to use built-in instant navigation/help replies with zero API calls.
export const ASSISTANT_ENDPOINT = 'https://icy-meadow-715f.info-iammugera.workers.dev';

const ASSISTANT_DIRECTORY = [
  { name: 'Dashboard', href: 'dashboard.html', desc: 'Personal home, pinned favorites, notices & system status', tags: ['home', 'overview', 'start', 'main'] },
  { name: 'Modules & Tools', href: 'hubs.html', desc: 'Searchable directory of all 7 hubs & 11 ERP tools with pinning', tags: ['hubs', 'tools', 'directory', 'all', 'pin', 'favorites'] },
  { name: 'Finance Hub (EFH)', href: 'efh.html', desc: 'Treasury, receivables, payables and the central ledger', tags: ['finance', 'ledger', 'treasury', 'accounts', 'ar', 'ap', 'money', 'accounting'] },
  { name: 'Sales Hub (ESH)', href: 'esh.html', desc: 'Orders, customers, invoices and revenue generation', tags: ['sales', 'customer', 'order', 'revenue', 'sell'] },
  { name: 'Procurement Hub (EPH)', href: 'eph.html', desc: 'Suppliers, purchase orders and strategic sourcing', tags: ['procurement', 'supplier', 'vendor', 'sourcing', 'buy', 'po'] },
  { name: 'Resource Hub (ERH)', href: 'erh.html', desc: 'Inventory, stock ledger, adjustments and reorder rules', tags: ['inventory', 'stock', 'resource', 'reorder', 'sku'] },
  { name: 'Production Hub (PRH)', href: 'prh.html', desc: 'BOM, work orders, material issue and production cost', tags: ['production', 'manufacturing', 'bom', 'work order', 'factory'] },
  { name: 'Logistics Hub (ELH)', href: 'elh.html', desc: 'Shipments, deliveries, carriers and transport cost', tags: ['logistics', 'delivery', 'shipping', 'carrier', 'transport', 'dispatch'] },
  { name: 'Management Hub (EMH)', href: 'emh.html', desc: 'Approvals, org KPIs, audit timeline and oversight', tags: ['management', 'approve', 'approval', 'kpi', 'oversight', 'manager'] },
  { name: 'Purchase Orders', href: 'purchase-orders.html', desc: 'Raise, receive & settle purchase orders', tags: ['po', 'purchase order', 'raise po', 'receive'] },
  { name: 'Invoice Management', href: 'invoice-management.html', desc: 'Receive, confirm, approve and settle invoices', tags: ['invoice', 'billing', 'bill', 'settle', 'pay'] },
  { name: 'Transfer Orders', href: 'transfer-orders.html', desc: 'Move stock between locations', tags: ['transfer', 'move stock', 'branch'] },
  { name: 'Shipment Overview', href: 'shipment-overview.html', desc: 'All shipments in one tracking view', tags: ['shipment', 'track', 'tracking'] },
  { name: 'Product Info Mgmt', href: 'product-information-management.html', desc: 'Master catalog, SKUs and pricing', tags: ['product', 'catalog', 'sku', 'price', 'pim'] },
  { name: 'Warehouse Mgmt', href: 'warehouse-management.html', desc: 'Bins, zones and picking', tags: ['warehouse', 'bin', 'zone', 'pick', 'wms'] },
  { name: 'Stores', href: 'stores.html', desc: 'Register & manage store locations', tags: ['store', 'location', 'branch', 'shop'] },
  { name: 'Project Management', href: 'project-management.html', desc: 'Plans, tasks and milestones', tags: ['project', 'task', 'milestone', 'plan'] },
  { name: 'Intranet', href: 'intranet.html', desc: 'Internal news, announcements & resources', tags: ['intranet', 'news', 'notice', 'announcement', 'policy'] },
  { name: 'Analytics', href: 'operations-analytics.html', desc: 'KPIs, trends and reports', tags: ['analytics', 'report', 'trend', 'chart', 'bi'] },
  { name: 'Downloads & Uploads', href: 'downloads-uploads.html', desc: 'File transfers and bulk exports', tags: ['download', 'upload', 'export', 'import', 'csv', 'file'] },
  { name: 'User Management', href: 'users.html', desc: 'Manage user accounts', tags: ['user', 'account', 'staff', 'member'] },
  { name: 'Roles & Permissions', href: 'roles.html', desc: 'Configure access & hub rights', tags: ['role', 'permission', 'access', 'rbac', 'security'] },
  { name: 'Audit Logs', href: 'audit.html', desc: 'Track system activity history', tags: ['audit', 'log', 'history', 'track'] },
  { name: 'System Settings', href: 'settings.html', desc: 'Portal preferences and configuration', tags: ['setting', 'config', 'theme', 'preference'] }
];

function _localAssistantReply(prompt){
  const q = (prompt || '').toLowerCase();
  if (/^(hi|hello|hey|habari|mambo)/.test(q.trim())){
    return {
      text: "Hello! I'm the **Jasiri Assistant**. Ask me where to find any hub, tool, or workflow across the portal.",
      links: [
        { label: 'Modules & Tools', href: 'hubs.html' },
        { label: 'Dashboard', href: 'dashboard.html' }
      ]
    };
  }
  const scored = ASSISTANT_DIRECTORY.map(item => {
    let score = 0;
    if (q.includes(item.name.toLowerCase())) score += 8;
    item.tags.forEach(t => { if (q.includes(t)) score += 3; });
    item.desc.toLowerCase().split(/\W+/).forEach(w => { if (w.length > 3 && q.includes(w)) score += 1; });
    return { item, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

  if (scored.length){
    const top = scored.slice(0, 3).map(x => x.item);
    return {
      text: `Here ${top.length === 1 ? 'is the best place' : 'are the best places'} in Jasiri Portal for that:`,
      links: top.map(t => ({ label: t.name, href: t.href, desc: t.desc }))
    };
  }
  return {
    text: "I'm currently running in instant Portal Guide mode. Try asking about Finance, Sales, Purchase Orders, Invoices, Inventory, Approvals, or open the full directory below.",
    links: [
      { label: 'Open Modules & Tools Directory', href: 'hubs.html' },
      { label: 'Back to Dashboard', href: 'dashboard.html' }
    ]
  };
}

export function mountJasiriAssistant(opts){
  if (document.getElementById('jasiriAssistantRoot')) return;
  const endpoint = (opts && opts.endpoint) || ASSISTANT_ENDPOINT;
  const userRole = (opts && opts.role) || 'operations';
  const currentPage = window.location.pathname.split('/').pop() || 'dashboard.html';

  const style = document.createElement('style');
  style.id = 'jasiriAssistantStyles';
  style.textContent = `
    .ja-fab{
      position:fixed;right:22px;bottom:22px;z-index:9990;
      display:inline-flex;align-items:center;gap:8px;
      height:44px;padding:0 16px;border-radius:999px;cursor:pointer;
      background:linear-gradient(125deg,#B4EC3C 0%,#5ED659 60%,#26B96E 100%);
      color:#061205;border:none;font-weight:700;font-size:12.5px;letter-spacing:.15px;
      box-shadow:0 10px 28px rgba(38,185,110,.32),0 2px 6px rgba(0,0,0,.35);
      transition:transform .2s ease,box-shadow .2s ease;
    }
    .ja-fab:hover{transform:translateY(-2px);box-shadow:0 14px 34px rgba(38,185,110,.42),0 4px 10px rgba(0,0,0,.4)}
    .ja-fab i{font-size:14px}
    .ja-panel{
      position:fixed;right:22px;bottom:76px;z-index:9991;
      width:min(368px,calc(100vw - 24px));height:min(490px,calc(100vh - 108px));
      display:flex;flex-direction:column;overflow:hidden;
      border-radius:16px;border:1px solid rgba(168,224,56,.28);
      background:#0D120E;color:#F3F5F1;
      box-shadow:0 24px 70px rgba(0,0,0,.72);
      opacity:0;pointer-events:none;transform:translateY(14px) scale(.98);
      transition:opacity .2s ease,transform .2s ease;
    }
    [data-theme="light"] .ja-panel{
      background:#FFFFFF;color:#121A13;border-color:rgba(31,107,46,.22);
      box-shadow:0 20px 55px rgba(17,26,19,.18);
    }
    .ja-panel.open{opacity:1;pointer-events:auto;transform:translateY(0) scale(1)}
    .ja-head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:13px 14px;border-bottom:1px solid rgba(255,255,255,.08);
      background:rgba(168,224,56,.06);
    }
    [data-theme="light"] .ja-head{border-bottom-color:rgba(17,26,19,.08);background:#F3F7F2}
    .ja-title{display:flex;align-items:center;gap:9px;font-weight:600;font-size:13px}
    .ja-title-ic{
      width:28px;height:28px;border-radius:8px;display:grid;place-items:center;
      background:rgba(168,224,56,.16);color:#A8E038;font-size:12px;
    }
    [data-theme="light"] .ja-title-ic{background:rgba(31,107,46,.12);color:#1F6B2E}
    .ja-sub{display:block;font-size:10px;font-weight:400;opacity:.62;margin-top:1px}
    .ja-close{
      width:28px;height:28px;border-radius:8px;border:none;cursor:pointer;
      background:transparent;color:inherit;opacity:.65;font-size:13px;display:grid;place-items:center;
    }
    .ja-close:hover{opacity:1;background:rgba(255,255,255,.08)}
    .ja-msgs{
      flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;
      font-size:12.5px;line-height:1.5;
    }
    .ja-msg{padding:9px 12px;border-radius:12px;max-width:90%;word-wrap:break-word}
    .ja-msg.bot{
      align-self:flex-start;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.07);
    }
    [data-theme="light"] .ja-msg.bot{background:#F3F6F2;border-color:rgba(17,26,19,.08)}
    .ja-msg.user{
      align-self:flex-end;background:linear-gradient(135deg,#1F6B2E,#2E8B42);color:#FFFFFF;
    }
    .ja-links{display:flex;flex-direction:column;gap:6px;margin-top:8px}
    .ja-link{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 10px;border-radius:8px;text-decoration:none;
      background:rgba(168,224,56,.10);border:1px solid rgba(168,224,56,.26);
      color:#DDF7A0;font-size:11.5px;font-weight:500;
    }
    [data-theme="light"] .ja-link{background:#EDF5EB;border-color:rgba(31,107,46,.24);color:#1F6B2E}
    .ja-link:hover{border-color:#A8E038}
    .ja-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 10px}
    .ja-chip{
      font-size:11px;padding:5px 10px;border-radius:999px;cursor:pointer;
      background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);color:inherit;opacity:.85;
    }
    [data-theme="light"] .ja-chip{background:#F4F7F3;border-color:rgba(17,26,19,.12)}
    .ja-chip:hover{opacity:1;border-color:#A8E038}
    .ja-form{
      display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);
    }
    [data-theme="light"] .ja-form{border-top-color:rgba(17,26,19,.08)}
    .ja-input{
      flex:1;min-width:0;padding:9px 11px;border-radius:9px;font-size:12.5px;outline:none;
      background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.12);color:inherit;
    }
    [data-theme="light"] .ja-input{background:#F6F9F5;border-color:rgba(17,26,19,.14)}
    .ja-input:focus{border-color:#A8E038}
    .ja-send{
      width:36px;height:36px;border-radius:9px;border:none;cursor:pointer;flex-shrink:0;
      background:#A8E038;color:#061205;display:grid;place-items:center;font-size:12px;
    }
    .ja-send:disabled{opacity:.5;cursor:not-allowed}
    @media (max-width:520px){
      .ja-fab span{display:none}
      .ja-fab{padding:0;width:48px;height:48px;justify-content:center;right:14px;bottom:14px}
      .ja-panel{right:12px;bottom:70px}
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'jasiriAssistantRoot';
  root.innerHTML = `
    <div class="ja-panel" id="jaPanel" role="dialog" aria-label="Jasiri Assistant">
      <div class="ja-head">
        <div class="ja-title">
          <div class="ja-title-ic"><i class="fas fa-wand-magic-sparkles"></i></div>
          <div>Jasiri Assistant<span class="ja-sub">${endpoint ? 'AI · Connected' : 'Portal Guide'}</span></div>
        </div>
        <button class="ja-close" id="jaClose" type="button" aria-label="Close assistant"><i class="fas fa-xmark"></i></button>
      </div>
      <div class="ja-msgs" id="jaMsgs">
        <div class="ja-msg bot">Hi! I'm the <strong>Jasiri Assistant</strong>. Ask me where to find any hub, tool, or workflow in the portal.</div>
      </div>
      <div class="ja-chips" id="jaChips">
        <button class="ja-chip" type="button">Where do I raise a PO?</button>
        <button class="ja-chip" type="button">Open Finance Hub</button>
        <button class="ja-chip" type="button">Show all hubs &amp; tools</button>
      </div>
      <form class="ja-form" id="jaForm">
        <input class="ja-input" id="jaInput" type="text" placeholder="Ask Jasiri Assistant…" autocomplete="off">
        <button class="ja-send" id="jaSend" type="submit" aria-label="Send"><i class="fas fa-paper-plane"></i></button>
      </form>
    </div>
    <button class="ja-fab" id="jaFab" type="button" aria-label="Open Jasiri Assistant">
      <i class="fas fa-wand-magic-sparkles"></i><span>Jasiri Assistant</span>
    </button>
  `;
  document.body.appendChild(root);

  const panel = document.getElementById('jaPanel');
  const fab = document.getElementById('jaFab');
  const closeBtn = document.getElementById('jaClose');
  const msgs = document.getElementById('jaMsgs');
  const chips = document.getElementById('jaChips');
  const form = document.getElementById('jaForm');
  const input = document.getElementById('jaInput');
  const sendBtn = document.getElementById('jaSend');

  function appendMsg(role, text, links){
    const div = document.createElement('div');
    div.className = 'ja-msg ' + role;
    const safe = escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
    div.innerHTML = safe;
    if (Array.isArray(links) && links.length){
      const wrap = document.createElement('div');
      wrap.className = 'ja-links';
      links.forEach(l => {
        const a = document.createElement('a');
        a.className = 'ja-link';
        a.href = l.href;
        a.innerHTML = `<span>${escapeHtml(l.label)}</span><i class="fas fa-arrow-right" style="font-size:10px"></i>`;
        wrap.appendChild(a);
      });
      div.appendChild(wrap);
    }
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
    return div;
  }

  async function ask(text){
    const clean = (text || '').trim();
    if (!clean) return;
    appendMsg('user', clean);
    input.value = '';
    sendBtn.disabled = true;

    const thinking = appendMsg('bot', 'Thinking…');
    try {
      if (endpoint){
        const headers = { 'Content-Type': 'application/json' };
        try {
          const fbUser = _currentUser || (typeof auth !== 'undefined' && auth && auth.currentUser) || null;
          if (fbUser && typeof fbUser.getIdToken === 'function'){
            const idToken = await fbUser.getIdToken();
            if (idToken) headers['Authorization'] = 'Bearer ' + idToken;
          }
        } catch(e){ console.warn('Jasiri Assistant token error:', e); }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ message: clean, page: currentPage, role: userRole })
        });
        const data = await res.json();
        thinking.remove();
        appendMsg('bot', data.reply || 'I could not generate a response right now.', data.links || []);
      } else {
        const local = _localAssistantReply(clean);
        thinking.remove();
        appendMsg('bot', local.text, local.links);
      }
    } catch (err) {
      thinking.remove();
      const fallback = _localAssistantReply(clean);
      appendMsg('bot', fallback.text, fallback.links);
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  }

  addListener(fab, 'click', () => {
    const open = panel.classList.toggle('open');
    if (open) setTimeout(() => input.focus(), 120);
  });
  addListener(closeBtn, 'click', () => panel.classList.remove('open'));
  addListener(form, 'submit', e => { e.preventDefault(); ask(input.value); });
  addListener(chips, 'click', e => {
    const btn = e.target.closest('.ja-chip');
    if (btn) ask(btn.textContent);
  });
}

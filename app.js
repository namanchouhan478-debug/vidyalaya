// Vidyalaya – School management app (attendance, fees, homework, notices, results)
const SUPABASE_URL = 'https://siseqgyjrmyjwjmaeewo.supabase.co';
const SUPABASE_KEY = 'sb_publishable_HW_wTQvV7JObPcOlxPfRKg_IAj4oz7X';
const EMAIL_DOMAIN = 'vidyalaya.local';
const APP_URL = 'https://namanchouhan478-debug.github.io/vidyalaya/';
const IN_ANDROID_APP = /VidyalayaApp/.test(navigator.userAgent);
const SB_LIB = window.SB_LIB || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const { createClient } = await import(SB_LIB);
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

/* ================= state & helpers ================= */
const state = { user: null, me: null, school: null, classes: [], subjects: [], staff: [] };
const app = document.getElementById('app');
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SPIN = '<div class="spin"></div>';
const isAdmin = () => state.me?.role === 'admin';
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${+d} ${MONTHS[+m - 1]} ${y}`; };
const fmtDMY = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}-${m}-${y}`; };
const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const LS = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  $('#toast').append(t); setTimeout(() => t.remove(), type === 'err' ? 4500 : 2600);
}
async function q(p) {
  const { data, error, count } = await p;
  if (error) { toast(niceError(error), 'err'); throw error; }
  return count !== undefined && count !== null && data === null ? count : data;
}
function niceError(e) {
  const m = e?.message || String(e);
  if (/duplicate key.*admission/i.test(m)) return 'This admission number already exists';
  if (/duplicate key.*(classes|subjects|exams).*name|_school_id_name_key/i.test(m)) return 'This name already exists';
  if (/violates foreign key.*students.*class|students_class_id_school_id_fkey/i.test(m)) return 'This class still has students. Move or remove them first.';
  if (/row-level security/i.test(m)) return 'You do not have permission for this';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No internet connection';
  return m;
}
async function fetchAll(build) {
  const out = []; let from = 0;
  for (;;) {
    const { data, error } = await build().range(from, from + 999);
    if (error) { toast(niceError(error), 'err'); throw error; }
    out.push(...data); if (data.length < 1000) break; from += 1000;
  }
  return out;
}
function modal(html, { wide = false } = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
  const f = bg.querySelector('input:not([type=hidden]),select,textarea'); if (f && window.innerWidth > 700) setTimeout(() => f.focus(), 50);
  return { el: bg.firstElementChild, close };
}
function confirmBox(text, okLabel = 'Yes', danger = true) {
  return new Promise((res) => {
    const m = modal(`<h2>Please confirm</h2><p>${text}</p><div class="modal-f"><button class="btn sec" data-no>Cancel</button><button class="btn ${danger ? 'bad' : ''}" data-yes>${esc(okLabel)}</button></div>`);
    m.el.querySelector('[data-no]').onclick = () => { m.close(); res(false); };
    m.el.querySelector('[data-yes]').onclick = () => { m.close(); res(true); };
  });
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.lbl = btn.innerHTML; btn.disabled = true; btn.innerHTML = label || 'Please wait…'; }
  else { btn.disabled = false; if (btn.dataset.lbl) btn.innerHTML = btn.dataset.lbl; }
}
function formData(form) { const o = {}; new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; }
function printHTML(html) { $('#print-area').innerHTML = html; setTimeout(() => window.print(), 100); }
function schoolHeader() {
  const s = state.school;
  return `<div class="ph"><h1>${esc(s.name)}</h1>${s.address ? `<p>${esc(s.address)}</p>` : ''}${s.phone ? `<p>Phone: ${esc(s.phone)}</p>` : ''}</div>`;
}

/* ---------- classes / subjects ---------- */
const sortClasses = (a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name, 'en', { numeric: true });
const className = (id) => state.classes.find((c) => c.id === id)?.name || '—';
const subjectName = (id) => state.subjects.find((s) => s.id === id)?.name || '';
function classOptions(sel, { all = false, allLabel = 'All classes' } = {}) {
  return (all ? `<option value="">${allLabel}</option>` : '') + state.classes.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}
function subjectOptions(sel, { none = false } = {}) {
  return (none ? '<option value="">— Subject —</option>' : '') + state.subjects.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
}
function defaultClass() {
  const saved = LS.get('vid_cls', '');
  if (state.classes.some((c) => c.id === saved)) return saved;
  return state.classes.find((c) => c.class_teacher_id === state.me.id)?.id || state.classes[0]?.id || '';
}
const rememberClass = (id) => id && LS.set('vid_cls', id);
async function loadStudents(classId, { includeLeft = false } = {}) {
  return fetchAll(() => {
    let b = sb.from('students').select('*');
    if (classId) b = b.eq('class_id', classId);
    if (!includeLeft) b = b.eq('active', true);
    return b.order('roll_no', { ascending: true, nullsFirst: false }).order('name');
  });
}
function sortStudents(list) {
  const ord = new Map(state.classes.map((c, i) => [c.id, i]));
  return list.sort((a, b) => (ord.get(a.class_id) ?? 999) - (ord.get(b.class_id) ?? 999) || (a.roll_no ?? 9999) - (b.roll_no ?? 9999) || a.name.localeCompare(b.name));
}
function noClasses(el) {
  el.innerHTML += `<div class="card empty"><div class="big">🏫</div><p>No classes yet.</p>${isAdmin() ? '<a class="btn" href="#/settings">Add classes in School Setup</a>' : '<p class="small">Ask the admin to add classes.</p>'}</div>`;
}

/* ---------- WhatsApp ---------- */
function waPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 && d.length <= 13 ? d : '';
}
function openWA(phone, text) {
  const p = waPhone(phone);
  window.open(p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}
const T = {
  absent: {
    hi: (d) => `नमस्ते,\nआपका बच्चा/बच्ची *${d.name}* (${d.cls}) आज ${d.date} को स्कूल में *अनुपस्थित* रहा/रही।\nकृपया कारण बताएं।\n\n– ${d.school}`,
    en: (d) => `Dear Parent,\n*${d.name}* (${d.cls}) was *absent* from school on ${d.date}.\nPlease let us know the reason.\n\n– ${d.school}`,
  },
  fee: {
    hi: (d) => `नमस्ते,\n*${d.name}* (${d.cls}) की *${d.amount}* फीस बाकी है।\nकृपया जल्द से जल्द जमा करें।\n\n– ${d.school}`,
    en: (d) => `Dear Parent,\nFee of *${d.amount}* is pending for *${d.name}* (${d.cls}).\nKindly pay at the earliest.\n\n– ${d.school}`,
  },
  receipt: {
    hi: (d) => `नमस्ते,\n*${d.name}* (${d.cls}) की *${d.amount}* फीस प्राप्त हुई।\nरसीद नं: ${d.no}\nदिनांक: ${d.date}\nबाकी फीस: ${d.balance}\n\nधन्यवाद – ${d.school}`,
    en: (d) => `Dear Parent,\nWe have received *${d.amount}* fee for *${d.name}* (${d.cls}).\nReceipt No: ${d.no}\nDate: ${d.date}\nBalance: ${d.balance}\n\nThank you – ${d.school}`,
  },
  result: {
    hi: (d) => `*${d.exam} – परिणाम*\nनाम: ${d.name} (${d.cls})\n\n${d.lines}\n\nकुल: ${d.total} (${d.pct}%)\nग्रेड: ${d.grade}   रैंक: ${d.rank}\n\n– ${d.school}`,
    en: (d) => `*${d.exam} – Result*\nName: ${d.name} (${d.cls})\n\n${d.lines}\n\nTotal: ${d.total} (${d.pct}%)\nGrade: ${d.grade}   Rank: ${d.rank}\n\n– ${d.school}`,
  },
  homework: {
    hi: (d) => `*${d.cls} – गृहकार्य (${d.date})*\n\n${d.lines}\n\n– ${d.school}`,
    en: (d) => `*${d.cls} – Homework (${d.date})*\n\n${d.lines}\n\n– ${d.school}`,
  },
  notice: {
    hi: (d) => `*📢 सूचना: ${d.title}*\n\n${d.body}\n\n– ${d.school}`,
    en: (d) => `*📢 Notice: ${d.title}*\n\n${d.body}\n\n– ${d.school}`,
  },
};
const msg = (kind, d) => T[kind][state.school?.msg_lang === 'en' ? 'en' : 'hi']({ ...d, school: state.school.name });

/* ---------- account function ---------- */
async function callAccount(body) {
  const { data, error } = await sb.functions.invoke('account', { body });
  if (error) {
    let m = error.message;
    try { const j = await error.context.json(); m = j.error || m; } catch {}
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
const emailFor = (code, username) => `${username}.${code}@${EMAIL_DOMAIN}`;

/* ================= auth screens ================= */
function renderLogin(message = '') {
  const code = LS.get('vid_school', '');
  app.innerHTML = `
  <div class="auth-wrap"><div class="auth">
    <div class="logo"><div class="mark">🏫</div><h1>Vidyalaya</h1><p>Smart school management</p></div>
    <div class="card">
      <h2>Staff Login</h2>
      ${message ? `<p class="badge bad" style="display:block;padding:.5rem .7rem;margin-bottom:.8rem">${esc(message)}</p>` : ''}
      <form id="loginF">
        <label class="f">School code<input name="code" required autocapitalize="none" autocomplete="organization" value="${esc(code)}" placeholder="e.g. shsp"></label>
        <label class="f">Username<input name="username" required autocapitalize="none" autocomplete="username" placeholder="e.g. principal"></label>
        <label class="f">Password<input name="password" type="password" required autocomplete="current-password"></label>
        <button class="btn block">Login</button>
      </form>
      <p class="center small muted" style="margin:1rem 0 0">New school? <a href="#" id="toReg">Register your school</a></p>
    </div>
  </div></div>`;
  $('#toReg').onclick = (e) => { e.preventDefault(); renderRegister(); };
  $('#loginF').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target), btn = e.target.querySelector('button');
    const code = f.code.toLowerCase(), username = f.username.toLowerCase();
    busy(btn, true, 'Logging in…');
    const { error } = await sb.auth.signInWithPassword({ email: emailFor(code, username), password: f.password });
    busy(btn, false);
    if (error) {
      toast(/invalid/i.test(error.message) ? 'Wrong school code, username or password' : /banned/i.test(error.message) ? 'This account has been deactivated by the admin' : niceError(error), 'err');
      return;
    }
    LS.set('vid_school', code);
    boot();
  };
}

function renderRegister() {
  app.innerHTML = `
  <div class="auth-wrap"><div class="auth">
    <div class="logo"><div class="mark">🏫</div><h1>Register School</h1><p>Create your school account</p></div>
    <div class="card">
      <form id="regF">
        <label class="f">School name<input name="school_name" required placeholder="Saraswati High School"></label>
        <label class="f">School code (used at login)<input name="school_code" required autocapitalize="none" pattern="[a-zA-Z0-9]{3,20}" placeholder="e.g. shsp"><span class="muted small">3–20 letters/numbers, no spaces</span></label>
        <div class="grid g2 stack">
          <label class="f">Address<input name="address" placeholder="Village, Block"></label>
          <label class="f">School phone<input name="phone" inputmode="tel"></label>
        </div>
        <h3 style="margin-top:.4rem">Admin (Principal) login</h3>
        <label class="f">Your name<input name="full_name" required></label>
        <div class="grid g2 stack">
          <label class="f">Username<input name="username" required autocapitalize="none" pattern="[a-zA-Z0-9._]{3,30}" placeholder="principal"></label>
          <label class="f">Password<input name="password" type="password" minlength="6" required></label>
        </div>
        <label class="f">Registration key<input name="register_key" required autocapitalize="characters" placeholder="Given by Vidyalaya team"></label>
        <button class="btn block">Create school</button>
      </form>
      <p class="center small" style="margin:1rem 0 0"><a href="#" id="toLogin">← Back to login</a></p>
    </div>
  </div></div>`;
  $('#toLogin').onclick = (e) => { e.preventDefault(); renderLogin(); };
  $('#regF').onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target), btn = e.target.querySelector('button');
    f.school_code = f.school_code.toLowerCase(); f.username = f.username.toLowerCase();
    busy(btn, true, 'Creating…');
    try {
      await callAccount({ action: 'register_school', ...f });
      const { error } = await sb.auth.signInWithPassword({ email: emailFor(f.school_code, f.username), password: f.password });
      if (error) throw error;
      LS.set('vid_school', f.school_code);
      toast('School created! Welcome 🎉', 'ok');
      location.hash = '#/dashboard';
      boot();
    } catch (err) { toast(niceError(err), 'err'); busy(btn, false); }
  };
}

/* ================= boot & shell ================= */
async function loadContext() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return false;
  state.user = session.user;
  const { data: me, error } = await sb.from('profiles').select('*, schools(*)').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  if (!me || !me.active) { await sb.auth.signOut(); renderLogin('Your account is not active. Contact the school admin.'); return null; }
  state.me = me; state.school = me.schools;
  await reloadMasters();
  return true;
}
async function reloadMasters() {
  const [cls, subs, staff] = await Promise.all([
    q(sb.from('classes').select('*')),
    q(sb.from('subjects').select('*').order('sort_order').order('name')),
    q(sb.from('profiles').select('id, full_name, username, role, phone, active').order('full_name')),
  ]);
  state.classes = cls.sort(sortClasses); state.subjects = subs; state.staff = staff;
}

const NAV = [
  { r: 'dashboard', ic: '🏠', t: 'Dashboard' },
  { r: 'attendance', ic: '✅', t: 'Attendance' },
  { r: 'students', ic: '🎓', t: 'Students' },
  { r: 'fees', ic: '💰', t: 'Fees', admin: true },
  { r: 'homework', ic: '📚', t: 'Homework' },
  { r: 'notices', ic: '📢', t: 'Notices' },
  { r: 'results', ic: '📝', t: 'Results' },
  { r: 'settings', ic: '⚙️', t: 'School Setup', admin: true },
  { r: 'account', ic: '👤', t: 'My Account' },
];

function renderShell() {
  const nav = NAV.filter((n) => !n.admin || isAdmin());
  app.innerHTML = `
  <header class="topbar">
    <button class="iconbtn" id="menuBtn" aria-label="Menu">☰</button>
    <div class="title"><b>${esc(state.school.name)}</b><span id="pageTitle"></span></div>
    <button class="iconbtn" id="refreshBtn" title="Refresh" aria-label="Refresh">⟳</button>
  </header>
  <div class="shell">
    <nav class="sidebar" id="sidebar">
      <div class="who"><b>${esc(state.me.full_name)}</b><span><i>${esc(state.me.role)}</i> · @${esc(state.me.username)}</span></div>
      ${nav.map((n) => `<a href="#/${n.r}" data-r="${n.r}"><span class="ic">${n.ic}</span>${n.t}</a>`).join('')}
      <a href="#" id="logoutBtn"><span class="ic">🚪</span>Logout</a>
    </nav>
    <div class="backdrop" id="backdrop"></div>
    <main class="main" id="main"></main>
  </div>`;
  const side = $('#sidebar'), bd = $('#backdrop');
  const closeMenu = () => { side.classList.remove('open'); bd.classList.remove('open'); };
  $('#menuBtn').onclick = () => { side.classList.add('open'); bd.classList.add('open'); };
  bd.onclick = closeMenu;
  side.addEventListener('click', (e) => { if (e.target.closest('a')) closeMenu(); });
  $('#logoutBtn').onclick = async (e) => { e.preventDefault(); if (await confirmBox('Logout from this device?', 'Logout', false)) { await sb.auth.signOut(); renderLogin(); } };
  $('#refreshBtn').onclick = async () => { await reloadMasters(); route(); toast('Updated'); };
}

function route() {
  const main = $('#main'); if (!main) return;
  let r = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'dashboard';
  let n = NAV.find((x) => x.r === r);
  if (!n || (n.admin && !isAdmin())) { r = 'dashboard'; n = NAV[0]; }
  $$('#sidebar a[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === r));
  $('#pageTitle').textContent = n.t;
  main.innerHTML = '';
  const el = document.createElement('div');
  main.append(el);
  window.scrollTo(0, 0);
  VIEWS[r](el).catch((e) => { console.error(e); if (el.isConnected && !el.innerHTML) el.innerHTML = `<div class="card empty">Could not load. ${esc(niceError(e))}</div>`; });
}

async function boot() {
  app.innerHTML = SPIN;
  try {
    const ok = await loadContext();
    if (ok === false) return renderLogin();
    if (ok === null) return;
    renderShell(); route();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="auth-wrap"><div class="auth card center"><h2>Could not connect</h2><p class="muted">${esc(niceError(e))}</p><button class="btn" onclick="location.reload()">Try again</button></div></div>`;
  }
}
window.addEventListener('hashchange', () => { if (state.me && $('#main')) route(); });
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { state.me = null; } });

/* tabs helper */
function tabs(el, defs, first) {
  const names = Object.keys(defs);
  el.insertAdjacentHTML('beforeend', `<div class="tabs">${names.map((k) => `<button data-tab="${k}">${defs[k].label}</button>`).join('')}</div><div class="tabc"></div>`);
  const box = el.querySelector('.tabc'), bar = el.querySelector('.tabs');
  const show = (name, arg) => {
    $$('button', bar).forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    box.innerHTML = '';
    const inner = document.createElement('div'); box.append(inner);
    defs[name].fn(inner, arg, show).catch((e) => console.error(e));
  };
  bar.onclick = (e) => { const b = e.target.closest('button[data-tab]'); if (b) show(b.dataset.tab); };
  show(first || names[0]);
  return show;
}

/* ================= DASHBOARD ================= */
async function vDashboard(el) {
  const t = todayISO();
  el.innerHTML = `<h1>Namaste, ${esc(state.me.full_name.split(' ')[0])} 👋</h1><p class="muted" style="margin-top:-.3rem">${fmtDate(t)}</p>
    <div id="d-setup"></div><div class="grid g4" id="d-stats">${SPIN}</div>
    <div class="grid g2 stack" style="margin-top:1rem">
      <div class="card"><div class="card-h"><h3>Today's attendance</h3><a class="btn sm" href="#/attendance">Mark</a></div><div id="d-att">${SPIN}</div></div>
      <div class="card"><div class="card-h"><h3>Latest notices</h3><a class="btn sm sec" href="#/notices">All</a></div><div id="d-not">${SPIN}</div></div>
    </div>`;
  const [stuCount, att, notices] = await Promise.all([
    q(sb.from('students').select('id', { count: 'exact', head: true }).eq('active', true)),
    fetchAll(() => sb.from('attendance').select('class_id,status').eq('date', t)),
    q(sb.from('notices').select('*').order('created_at', { ascending: false }).limit(4)),
  ]);
  const P = att.filter((a) => a.status === 'P').length, A = att.filter((a) => a.status === 'A').length;
  let feeHtml = '';
  if (isAdmin()) {
    const [pend, paid] = await Promise.all([
      fetchAll(() => sb.from('student_fee_summary').select('balance').eq('active', true).gt('balance', 0)),
      fetchAll(() => sb.from('fee_payments').select('amount').eq('paid_on', t)),
    ]);
    feeHtml = `<div class="stat warn"><div class="n">${money(pend.reduce((s, x) => s + +x.balance, 0))}</div><div class="l">Fees pending (${pend.length} students)</div></div>
      <div class="stat ok"><div class="n">${money(paid.reduce((s, x) => s + +x.amount, 0))}</div><div class="l">Collected today</div></div>`;
  } else {
    const mine = state.classes.filter((c) => c.class_teacher_id === state.me.id);
    feeHtml = `<div class="stat"><div class="n">${mine.length ? esc(mine.map((c) => c.name).join(', ')) : '—'}</div><div class="l">My class (class teacher)</div></div>
      <div class="stat"><div class="n">${state.classes.length}</div><div class="l">Classes</div></div>`;
  }
  if (!el.isConnected) return;
  $('#d-stats', el).innerHTML = `
    <div class="stat pri"><div class="n">${stuCount ?? 0}</div><div class="l">Students</div></div>
    <div class="stat ${A ? 'bad' : 'ok'}"><div class="n">${P} / ${A}</div><div class="l">Present / Absent today</div></div>${feeHtml}`;

  const marked = new Set(att.map((a) => a.class_id));
  const pending = state.classes.filter((c) => !marked.has(c.id));
  $('#d-att', el).innerHTML = state.classes.length === 0 ? '<p class="muted">No classes yet.</p>' :
    `<p><b>${marked.size}</b> of ${state.classes.length} classes marked.</p>` +
    (pending.length ? `<p class="small muted">Not marked yet:</p><div class="chip-row">${pending.map((c) => `<span class="badge warn">${esc(c.name)}</span>`).join('')}</div>` : '<span class="badge ok">All classes done ✔</span>');
  $('#d-not', el).innerHTML = notices.length ? notices.map((n) => `<div class="notice"><b>${esc(n.title)}</b><div class="meta">${fmtDate(n.created_at)} · ${n.class_id ? esc(className(n.class_id)) : 'All classes'}</div></div>`).join('') : '<p class="muted">No notices yet.</p>';

  if (isAdmin()) {
    const teachers = state.staff.filter((s) => s.role === 'teacher').length;
    const steps = [
      ['Add classes', state.classes.length > 0, '#/settings'],
      ['Add subjects', state.subjects.length > 0, '#/settings'],
      ['Add students', (stuCount ?? 0) > 0, '#/students'],
      ['Create teacher logins', teachers > 0, '#/settings'],
    ];
    if (steps.some((s) => !s[1])) {
      $('#d-setup', el).innerHTML = `<div class="card steps"><h3>Get your school ready 🚀</h3>${steps.map((s, i) => `<div class="stepi ${s[1] ? 'done' : ''}"><span class="dot">${s[1] ? '✔' : i + 1}</span><span class="grow" style="flex:1">${s[0]}</span>${s[1] ? '' : `<a class="btn sm" href="${s[2]}">Start</a>`}</div>`).join('')}</div>`;
    }
  }
}

/* ================= ATTENDANCE ================= */
async function vAttendance(el) {
  el.innerHTML = '<h1>Attendance</h1>';
  if (!state.classes.length) return noClasses(el);
  tabs(el, { mark: { label: 'Mark attendance', fn: attMark }, report: { label: 'Monthly report', fn: attReport } });
}
async function attMark(box) {
  const t = todayISO();
  box.innerHTML = `<div class="card"><div class="row">
      <label class="f grow">Class<select id="a-cls">${classOptions(defaultClass())}</select></label>
      <label class="f grow">Date<input type="date" id="a-date" value="${t}" max="${t}"></label></div>
    <div id="a-list">${SPIN}</div></div>`;
  const clsSel = $('#a-cls', box), dateIn = $('#a-date', box), list = $('#a-list', box);
  let students = [], status = {};
  const load = async () => {
    list.innerHTML = SPIN;
    const cid = clsSel.value, d = dateIn.value || t; rememberClass(cid);
    const [st, ex] = await Promise.all([loadStudents(cid), fetchAll(() => sb.from('attendance').select('student_id,status').eq('class_id', cid).eq('date', d))]);
    students = st; status = {};
    const exMap = new Map(ex.map((x) => [x.student_id, x.status]));
    students.forEach((s) => { status[s.id] = exMap.get(s.id) || 'P'; });
    render(ex.length > 0);
  };
  const counts = () => { const c = { P: 0, A: 0, L: 0 }; students.forEach((s) => c[status[s.id]]++); return c; };
  const render = (already) => {
    if (!students.length) { list.innerHTML = `<div class="empty"><div class="big">🎓</div>No students in this class.${isAdmin() ? ' <a href="#/students">Add students</a>' : ''}</div>`; return; }
    const c = counts();
    list.innerHTML = `
      ${already ? '<p class="badge pri" style="display:block;padding:.45rem .7rem">Already marked for this date — you can edit and save again.</p>' : ''}
      <div class="row" style="margin:.6rem 0"><span class="badge ok">P ${c.P}</span><span class="badge bad">A ${c.A}</span><span class="badge warn">L ${c.L}</span><span class="spacer"></span><button class="btn sm sec" data-all>All present</button></div>
      <div class="list">${students.map((s) => `
        <div class="item"><span class="roll">${s.roll_no ?? '–'}</span><div class="main-t"><b>${esc(s.name)}</b><span class="sub">${esc(s.father_name || '')}</span></div>
          <div class="seg" data-sid="${s.id}">${['P', 'A', 'L'].map((k) => `<button class="${k} ${status[s.id] === k ? 'on' : ''}" data-st="${k}">${k}</button>`).join('')}</div></div>`).join('')}
      </div>
      <div class="sticky-bottom"><button class="btn block ok" data-save>Save attendance (${students.length})</button></div>
      <p class="small muted">P = Present, A = Absent, L = Leave</p>`;
  };
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('.seg button');
    if (b) { const sid = b.parentElement.dataset.sid; status[sid] = b.dataset.st; $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b)); const c = counts(); const bs = $$('.badge', list).filter((x) => /^[PAL] /.test(x.textContent)); if (bs.length === 3) { bs[0].textContent = 'P ' + c.P; bs[1].textContent = 'A ' + c.A; bs[2].textContent = 'L ' + c.L; } return; }
    if (e.target.closest('[data-all]')) { students.forEach((s) => (status[s.id] = 'P')); render(false); return; }
    const sv = e.target.closest('[data-save]');
    if (sv) {
      const d = dateIn.value || t, cid = clsSel.value;
      busy(sv, true, 'Saving…');
      try {
        await q(sb.from('attendance').upsert(students.map((s) => ({ student_id: s.id, class_id: cid, date: d, status: status[s.id] })), { onConflict: 'student_id,date' }));
        toast('Attendance saved ✔', 'ok');
        const absent = students.filter((s) => status[s.id] === 'A');
        if (absent.length) showAbsentees(absent, cid, d);
        render(true);
      } catch { busy(sv, false); }
    }
  });
  clsSel.onchange = load; dateIn.onchange = load;
  await load();
}
function showAbsentees(absent, cid, d) {
  const m = modal(`<div class="modal-h"><h2>Absent today (${absent.length})</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <p class="small muted">Tap to send a WhatsApp message to each parent.</p>
    <div class="list">${absent.map((s) => `<div class="item"><span class="roll">${s.roll_no ?? '–'}</span><div class="main-t"><b>${esc(s.name)}</b><span class="sub">${esc(s.parent_phone || 'No phone number')}</span></div>
      ${waPhone(s.parent_phone) ? `<button class="btn sm wa" data-id="${s.id}">WhatsApp</button>` : '<span class="badge">No number</span>'}</div>`).join('')}</div>
    <div class="modal-f"><button class="btn sec" data-close>Done</button></div>`);
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const s = absent.find((x) => x.id === b.dataset.id);
    openWA(s.parent_phone, msg('absent', { name: s.name, cls: className(cid), date: fmtDMY(d) }));
    b.textContent = 'Sent ✔'; b.classList.remove('wa'); b.classList.add('sec');
  });
}
async function attReport(box) {
  const ym = todayISO().slice(0, 7);
  box.innerHTML = `<div class="card"><div class="row">
      <label class="f grow">Class<select id="r-cls">${classOptions(defaultClass())}</select></label>
      <label class="f grow">Month<input type="month" id="r-mon" value="${ym}" max="${ym}"></label></div>
    <div id="r-out">${SPIN}</div></div>`;
  const out = $('#r-out', box);
  const load = async () => {
    out.innerHTML = SPIN;
    const cid = $('#r-cls', box).value, mon = $('#r-mon', box).value || ym; rememberClass(cid);
    const [st, sum] = await Promise.all([loadStudents(cid), q(sb.rpc('attendance_month_summary', { p_class: cid, p_month: mon + '-01' }))]);
    const map = new Map(sum.map((r) => [r.student_id, r]));
    const days = Math.max(0, ...sum.map((r) => r.present + r.absent + r.leave));
    if (!st.length) { out.innerHTML = '<div class="empty">No students.</div>'; return; }
    const rows = st.map((s) => { const r = map.get(s.id) || { present: 0, absent: 0, leave: 0 }; const tot = r.present + r.absent + r.leave; return { s, ...r, pct: tot ? Math.round((r.present / tot) * 100) : null }; });
    const [y, m] = mon.split('-');
    const title = `Attendance – ${className(cid)} – ${MONTHS[+m - 1]} ${y}`;
    const table = (forPrint) => `<table class="${forPrint ? '' : 't'}"><thead><tr><th>Roll</th><th>Name</th><th class="num">P</th><th class="num">A</th><th class="num">L</th><th class="num">%</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.s.roll_no ?? ''}</td><td>${esc(r.s.name)}</td><td class="num">${r.present}</td><td class="num">${r.absent}</td><td class="num">${r.leave}</td><td class="num">${r.pct === null ? '–' : forPrint ? r.pct + '%' : `<span class="badge ${r.pct >= 75 ? 'ok' : r.pct >= 50 ? 'warn' : 'bad'}">${r.pct}%</span>`}</td></tr>`).join('')}</tbody></table>`;
    out.innerHTML = `<div class="row" style="margin-bottom:.5rem"><span class="muted">Working days marked: <b>${days}</b></span><span class="spacer"></span><button class="btn sm sec" data-print>🖨 Print</button></div><div class="tw">${table(false)}</div>`;
    $('[data-print]', out).onclick = () => printHTML(`<div class="pdoc">${schoolHeader()}<div class="ptitle">${esc(title)}</div><p>Working days: ${days}</p>${table(true)}</div>`);
  };
  $('#r-cls', box).onchange = load; $('#r-mon', box).onchange = load;
  await load();
}

/* ================= STUDENTS ================= */
async function vStudents(el) {
  el.innerHTML = `<div class="card-h"><h1 style="margin:0">Students</h1>${isAdmin() ? '<div class="row"><button class="btn sec" data-bulk>⬆ Bulk add</button><button class="btn" data-add>+ Add student</button></div>' : ''}</div>`;
  if (!state.classes.length) return noClasses(el);
  el.insertAdjacentHTML('beforeend', `<div class="card"><div class="row">
      <label class="f grow">Class<select id="s-cls">${classOptions(defaultClass(), { all: true })}</select></label>
      <label class="f grow">Search<input id="s-q" placeholder="Name, father, phone, adm. no"></label></div>
      <label class="small"><input type="checkbox" id="s-left"> Show students who left</label>
    <div id="s-list" style="margin-top:.6rem">${SPIN}</div></div>`);
  const list = $('#s-list', el);
  let all = [];
  const load = async () => {
    list.innerHTML = SPIN;
    const cid = $('#s-cls', el).value; if (cid) rememberClass(cid);
    all = sortStudents(await loadStudents(cid || null, { includeLeft: $('#s-left', el).checked }));
    render();
  };
  const render = () => {
    const s = $('#s-q', el).value.trim().toLowerCase();
    const rows = all.filter((x) => !s || [x.name, x.father_name, x.parent_phone, x.admission_no].some((v) => String(v || '').toLowerCase().includes(s)));
    list.innerHTML = rows.length ? `<p class="small muted">${rows.length} students</p><div class="list">${rows.map((x) => `
      <div class="item clickable" data-id="${x.id}"><span class="roll">${x.roll_no ?? '–'}</span>
        <div class="main-t"><b>${esc(x.name)} ${x.active ? '' : '<span class="badge bad">Left</span>'}</b><span class="sub">${esc(className(x.class_id))}${x.father_name ? ' · S/D/o ' + esc(x.father_name) : ''}${x.parent_phone ? ' · ' + esc(x.parent_phone) : ''}</span></div>
        <span class="muted">›</span></div>`).join('')}</div>` : `<div class="empty"><div class="big">🎓</div>No students found.</div>`;
  };
  $('#s-cls', el).onchange = load; $('#s-left', el).onchange = load; $('#s-q', el).oninput = render;
  list.onclick = (e) => { const it = e.target.closest('[data-id]'); if (it) studentDetail(all.find((x) => x.id === it.dataset.id), load); };
  $('[data-add]', el)?.addEventListener('click', () => studentForm(null, load, $('#s-cls', el).value));
  $('[data-bulk]', el)?.addEventListener('click', () => bulkAdd(load, $('#s-cls', el).value));
  await load();
}
function studentForm(s, done, cid) {
  const v = s || { class_id: cid || defaultClass() };
  const m = modal(`<div class="modal-h"><h2>${s ? 'Edit student' : 'Add student'}</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <form id="stF">
      <div class="grid g2 stack">
        <label class="f">Name *<input name="name" required value="${esc(v.name)}"></label>
        <label class="f">Class *<select name="class_id" required>${classOptions(v.class_id)}</select></label>
        <label class="f">Roll no.<input name="roll_no" type="number" min="0" value="${esc(v.roll_no)}"></label>
        <label class="f">Admission no.<input name="admission_no" value="${esc(v.admission_no)}"></label>
        <label class="f">Father's name<input name="father_name" value="${esc(v.father_name)}"></label>
        <label class="f">Mother's name<input name="mother_name" value="${esc(v.mother_name)}"></label>
        <label class="f">Parent mobile (WhatsApp)<input name="parent_phone" inputmode="tel" value="${esc(v.parent_phone)}" placeholder="10 digit number"></label>
        <label class="f">Date of birth<input name="dob" type="date" value="${esc(v.dob)}"></label>
      </div>
      <label class="f">Address<input name="address" value="${esc(v.address)}"></label>
      <div class="modal-f"><button type="button" class="btn sec" data-close>Cancel</button><button class="btn">Save</button></div>
    </form>`, { wide: true });
  $('#stF', m.el).onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target), btn = e.target.querySelector('button:not([type])');
    const row = { name: f.name, class_id: f.class_id, roll_no: num(f.roll_no), admission_no: f.admission_no || null, father_name: f.father_name || null, mother_name: f.mother_name || null, parent_phone: f.parent_phone || null, dob: f.dob || null, address: f.address || null };
    if (row.parent_phone && !waPhone(row.parent_phone)) { toast('Mobile number looks wrong (10 digits needed)', 'err'); return; }
    busy(btn, true, 'Saving…');
    try {
      if (s) await q(sb.from('students').update(row).eq('id', s.id)); else await q(sb.from('students').insert(row));
      toast('Saved ✔', 'ok'); m.close(); rememberClass(row.class_id); done && done();
    } catch { busy(btn, false); }
  };
}
function bulkAdd(done, cid) {
  const m = modal(`<div class="modal-h"><h2>Bulk add students</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <label class="f">Class<select id="b-cls">${classOptions(cid || defaultClass())}</select></label>
    <label class="f">One student per line: <span class="muted">Roll, Name, Father name, Mobile, Admission no.</span>
      <textarea id="b-txt" rows="9" placeholder="1, Rahul Sharma, Ramesh Sharma, 9876543210, 1021&#10;2, Priya Patel, Suresh Patel, 9123456780"></textarea></label>
    <p class="small muted">Tip: copy columns from Excel and paste here (tabs also work). Only Name is required.</p>
    <div id="b-prev" class="small"></div>
    <div class="modal-f"><button class="btn sec" data-close>Cancel</button><button class="btn" id="b-save">Add students</button></div>`, { wide: true });
  const parse = () => $('#b-txt', m.el).value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const p = l.split(/\t|,/).map((x) => x.trim());
    let [roll, name, father, phone, adm] = p;
    if (p.length === 1 || (roll && isNaN(+roll))) { [name, father, phone, adm] = p; roll = ''; }
    return { roll_no: num(roll), name, father_name: father || null, parent_phone: phone || null, admission_no: adm || null };
  }).filter((r) => r.name);
  $('#b-txt', m.el).oninput = () => { const r = parse(); $('#b-prev', m.el).textContent = r.length ? `${r.length} students ready. First: ${r[0].name}` : ''; };
  $('#b-save', m.el).onclick = async (e) => {
    const rows = parse(); if (!rows.length) return toast('Paste at least one student', 'err');
    const class_id = $('#b-cls', m.el).value;
    busy(e.target, true, 'Adding…');
    try { await q(sb.from('students').insert(rows.map((r) => ({ ...r, class_id })))); toast(`${rows.length} students added ✔`, 'ok'); m.close(); rememberClass(class_id); done && done(); }
    catch { busy(e.target, false); }
  };
}
async function studentDetail(s, done) {
  const t = todayISO();
  const m = modal(`<div class="modal-h"><h2>${esc(s.name)}</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <table class="t"><tbody>
      <tr><th>Class</th><td>${esc(className(s.class_id))}</td></tr><tr><th>Roll no.</th><td>${esc(s.roll_no ?? '')}</td></tr>
      <tr><th>Admission no.</th><td>${esc(s.admission_no || '')}</td></tr><tr><th>Father</th><td>${esc(s.father_name || '')}</td></tr>
      <tr><th>Mother</th><td>${esc(s.mother_name || '')}</td></tr><tr><th>Mobile</th><td>${esc(s.parent_phone || '')}</td></tr>
      <tr><th>Date of birth</th><td>${fmtDate(s.dob)}</td></tr><tr><th>Address</th><td>${esc(s.address || '')}</td></tr>
    </tbody></table>
    <div class="grid g2" id="sd-stats" style="margin-top:.8rem">${SPIN}</div>
    <div class="modal-f" style="justify-content:flex-start">
      ${s.parent_phone ? `<a class="btn sec sm" href="tel:${esc(s.parent_phone)}">📞 Call</a><button class="btn wa sm" data-wa>WhatsApp</button>` : ''}
      ${isAdmin() ? `<button class="btn sec sm" data-edit>✏️ Edit</button><button class="btn sec sm" data-left>${s.active ? 'Mark as left' : 'Re-admit'}</button><button class="btn danger-ghost sm" data-del>Delete</button>` : ''}
    </div>`, { wide: true });
  m.el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-wa]')) openWA(s.parent_phone, '');
    if (e.target.closest('[data-edit]')) { m.close(); studentForm(s, done); }
    if (e.target.closest('[data-left]')) { await q(sb.from('students').update({ active: !s.active }).eq('id', s.id)); toast('Updated ✔', 'ok'); m.close(); done && done(); }
    if (e.target.closest('[data-del]')) {
      if (await confirmBox(`Delete <b>${esc(s.name)}</b> permanently? Attendance, fees and marks of this student will also be deleted. (Use "Mark as left" to keep records.)`, 'Delete')) {
        await q(sb.from('students').delete().eq('id', s.id)); toast('Deleted'); m.close(); done && done();
      }
    }
  });
  const [att, fee] = await Promise.all([
    fetchAll(() => sb.from('attendance').select('status').eq('student_id', s.id).gte('date', t.slice(0, 7) + '-01')),
    isAdmin() ? q(sb.from('student_fee_summary').select('*').eq('student_id', s.id).maybeSingle()) : Promise.resolve(null),
  ]);
  const p = att.filter((a) => a.status === 'P').length;
  const box = $('#sd-stats', m.el); if (!box) return;
  box.innerHTML = `<div class="stat"><div class="n">${att.length ? Math.round((p / att.length) * 100) + '%' : '–'}</div><div class="l">Attendance this month (${p}/${att.length})</div></div>` +
    (fee ? `<div class="stat ${+fee.balance > 0 ? 'bad' : 'ok'}"><div class="n">${money(fee.balance)}</div><div class="l">Fee balance</div></div>` : '');
}

/* ================= FEES ================= */
async function vFees(el) {
  el.innerHTML = '<h1>Fees</h1>';
  if (!state.classes.length) return noClasses(el);
  tabs(el, {
    pending: { label: 'Pending', fn: feePending },
    student: { label: 'Collect fee', fn: feeStudent },
    add: { label: 'Add class fee', fn: feeAddClass },
    report: { label: 'Collection', fn: feeCollection },
  });
}
async function feePending(box, _a, show) {
  box.innerHTML = `<div class="card"><div class="row"><label class="f grow">Class<select id="p-cls">${classOptions('', { all: true })}</select></label></div><div id="p-out">${SPIN}</div></div>`;
  const out = $('#p-out', box);
  const load = async () => {
    out.innerHTML = SPIN;
    const cid = $('#p-cls', box).value;
    let rows = await fetchAll(() => { let b = sb.from('student_fee_summary').select('*').eq('active', true).gt('balance', 0); if (cid) b = b.eq('class_id', cid); return b; });
    rows = sortStudents(rows);
    const total = rows.reduce((s, r) => s + +r.balance, 0);
    out.innerHTML = rows.length ? `<div class="stat warn" style="margin-bottom:.6rem"><div class="n">${money(total)}</div><div class="l">Total pending · ${rows.length} students</div></div>
      <div class="list">${rows.map((r) => `<div class="item wrap"><span class="roll">${r.roll_no ?? '–'}</span><div class="main-t"><b>${esc(r.name)}</b><span class="sub">${esc(className(r.class_id))} · Paid ${money(r.total_paid)} of ${money(r.total_due)}</span></div>
        <div class="acts"><b style="color:var(--bad)">${money(r.balance)}</b>${waPhone(r.parent_phone) ? `<button class="btn sm wa" data-wa="${r.student_id}">Remind</button>` : ''}<button class="btn sm" data-collect="${r.student_id}">Collect</button></div></div>`).join('')}</div>`
      : '<div class="empty"><div class="big">🎉</div>No pending fees.</div>';
    out.onclick = (e) => {
      const w = e.target.closest('[data-wa]'), c = e.target.closest('[data-collect]');
      if (w) { const r = rows.find((x) => x.student_id === w.dataset.wa); openWA(r.parent_phone, msg('fee', { name: r.name, cls: className(r.class_id), amount: money(r.balance) })); w.textContent = 'Sent ✔'; w.classList.replace('wa', 'sec'); }
      if (c) show('student', c.dataset.collect);
    };
  };
  $('#p-cls', box).onchange = load;
  await load();
}
async function feeStudent(box, preId) {
  box.innerHTML = `<div class="card"><label class="f">Find student<input id="f-q" placeholder="Type student name or admission no." autocomplete="off"></label><div id="f-res"></div></div><div id="f-acc"></div>`;
  const res = $('#f-res', box), acc = $('#f-acc', box);
  let timer;
  $('#f-q', box).oninput = (e) => {
    clearTimeout(timer);
    const v = e.target.value.trim().replace(/[%,()]/g, '');
    if (v.length < 2) { res.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const rows = await q(sb.from('students').select('*').eq('active', true).or(`name.ilike.%${v}%,admission_no.ilike.%${v}%`).order('name').limit(15));
      res.innerHTML = rows.length ? `<div class="list">${rows.map((s) => `<div class="item clickable" data-id="${s.id}"><span class="roll">${s.roll_no ?? '–'}</span><div class="main-t"><b>${esc(s.name)}</b><span class="sub">${esc(className(s.class_id))}${s.father_name ? ' · ' + esc(s.father_name) : ''}</span></div></div>`).join('')}</div>` : '<p class="muted small">No student found.</p>';
      res.onclick = (ev) => { const it = ev.target.closest('[data-id]'); if (it) { res.innerHTML = ''; $('#f-q', box).value = ''; openAccount(rows.find((x) => x.id === it.dataset.id)); } };
    }, 300);
  };
  const openAccount = async (s) => {
    acc.innerHTML = SPIN;
    const [sum, dues, pays] = await Promise.all([
      q(sb.from('student_fee_summary').select('*').eq('student_id', s.id).single()),
      q(sb.from('fee_dues').select('*').eq('student_id', s.id).order('created_at')),
      q(sb.from('fee_payments').select('*').eq('student_id', s.id).order('paid_on', { ascending: false }).order('receipt_no', { ascending: false })),
    ]);
    acc.innerHTML = `<div class="card">
      <div class="card-h"><div><h2 style="margin:0">${esc(s.name)}</h2><span class="muted small">${esc(className(s.class_id))} · Roll ${s.roll_no ?? '–'}${s.father_name ? ' · ' + esc(s.father_name) : ''}</span></div>
        <div class="row"><button class="btn sec sm" data-due>+ Add fee</button><button class="btn ok" data-pay>₹ Receive payment</button></div></div>
      <div class="grid g3"><div class="stat"><div class="n">${money(sum.total_due)}</div><div class="l">Total fee</div></div>
        <div class="stat ok"><div class="n">${money(sum.total_paid)}</div><div class="l">Paid</div></div>
        <div class="stat ${+sum.balance > 0 ? 'bad' : 'ok'}"><div class="n">${money(sum.balance)}</div><div class="l">Balance</div></div></div>
      ${+sum.balance > 0 && waPhone(s.parent_phone) ? '<button class="btn wa sm" data-remind style="margin-top:.7rem">Send fee reminder on WhatsApp</button>' : ''}
      <h3 style="margin-top:1rem">Fee items</h3>
      ${dues.length ? `<div class="tw"><table class="t"><thead><tr><th>Fee</th><th>Due date</th><th class="num">Amount</th><th></th></tr></thead><tbody>${dues.map((d) => `<tr><td>${esc(d.title)}</td><td class="nowrap">${fmtDMY(d.due_date)}</td><td class="num">${money(d.amount)}</td><td class="right"><button class="btn danger-ghost sm" data-deldue="${d.id}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No fee added yet. Use "Add fee" or "Add class fee".</p>'}
      <h3 style="margin-top:1rem">Payments</h3>
      ${pays.length ? `<div class="tw"><table class="t"><thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th class="num">Amount</th><th></th></tr></thead><tbody>${pays.map((p) => `<tr><td>#${p.receipt_no}</td><td class="nowrap">${fmtDMY(p.paid_on)}</td><td>${esc(p.mode)}</td><td class="num">${money(p.amount)}</td><td class="right" style="white-space:nowrap"><button class="btn ghost sm" data-rcpt="${p.id}">Receipt</button><button class="btn danger-ghost sm" data-delpay="${p.id}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No payments yet.</p>'}
    </div>`;
    acc.onclick = async (e) => {
      const tgt = e.target;
      if (tgt.closest('[data-remind]')) openWA(s.parent_phone, msg('fee', { name: s.name, cls: className(s.class_id), amount: money(sum.balance) }));
      if (tgt.closest('[data-due]')) addDue(s, () => openAccount(s));
      if (tgt.closest('[data-pay]')) receivePayment(s, +sum.balance, () => openAccount(s));
      const r = tgt.closest('[data-rcpt]'); if (r) showReceipt(s, pays.find((p) => p.id === r.dataset.rcpt), +sum.balance);
      const dd = tgt.closest('[data-deldue]'); if (dd && await confirmBox('Remove this fee item?', 'Remove')) { await q(sb.from('fee_dues').delete().eq('id', dd.dataset.deldue)); openAccount(s); }
      const dp = tgt.closest('[data-delpay]'); if (dp && await confirmBox('Delete this payment? The receipt will be cancelled.', 'Delete')) { await q(sb.from('fee_payments').delete().eq('id', dp.dataset.delpay)); toast('Payment deleted'); openAccount(s); }
    };
  };
  if (preId) { const s = await q(sb.from('students').select('*').eq('id', preId).single()); openAccount(s); }
}
function addDue(s, done) {
  const m = modal(`<div class="modal-h"><h2>Add fee – ${esc(s.name)}</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <form id="dueF"><label class="f">Fee title<input name="title" required placeholder="Annual fee 2026-27" list="feeTitles"></label>
    <datalist id="feeTitles"><option>Annual fee</option><option>Tuition fee</option><option>Admission fee</option><option>Exam fee</option><option>Transport fee</option><option>Books &amp; uniform</option></datalist>
    <div class="grid g2"><label class="f">Amount (₹)<input name="amount" type="number" min="1" step="0.01" required></label><label class="f">Due date<input name="due_date" type="date"></label></div>
    <div class="modal-f"><button type="button" class="btn sec" data-close>Cancel</button><button class="btn">Add</button></div></form>`);
  $('#dueF', m.el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button:not([type])'); busy(btn, true);
    try { await q(sb.from('fee_dues').insert({ student_id: s.id, title: f.title, amount: +f.amount, due_date: f.due_date || null })); toast('Fee added ✔', 'ok'); m.close(); done(); } catch { busy(btn, false); }
  };
}
function receivePayment(s, balance, done) {
  const m = modal(`<div class="modal-h"><h2>Receive payment</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <p class="muted" style="margin-top:-.4rem">${esc(s.name)} · ${esc(className(s.class_id))} · Balance <b>${money(balance)}</b></p>
    <form id="payF"><div class="grid g2"><label class="f">Amount (₹)<input name="amount" type="number" min="1" step="0.01" required value="${balance > 0 ? balance : ''}"></label>
      <label class="f">Date<input name="paid_on" type="date" value="${todayISO()}" max="${todayISO()}" required></label>
      <label class="f">Mode<select name="mode"><option>Cash</option><option>UPI</option><option>Bank transfer</option><option>Cheque</option></select></label>
      <label class="f">Note<input name="note" placeholder="optional"></label></div>
    <div class="modal-f"><button type="button" class="btn sec" data-close>Cancel</button><button class="btn ok">Save &amp; get receipt</button></div></form>`);
  $('#payF', m.el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button:not([type])'); busy(btn, true, 'Saving…');
    try {
      const p = await q(sb.from('fee_payments').insert({ student_id: s.id, amount: +f.amount, paid_on: f.paid_on, mode: f.mode, note: f.note || null }).select().single());
      toast('Payment saved ✔', 'ok'); m.close(); done();
      showReceipt(s, p, balance - +f.amount);
    } catch { busy(btn, false); }
  };
}
function receiptDoc(s, p, bal) {
  return `<div class="pdoc">${schoolHeader()}<div class="ptitle">FEE RECEIPT</div>
    <table class="kv"><tr><td><b>Receipt No:</b> ${p.receipt_no}</td><td style="text-align:right"><b>Date:</b> ${fmtDMY(p.paid_on)}</td></tr>
    <tr><td><b>Student:</b> ${esc(s.name)}</td><td style="text-align:right"><b>Class:</b> ${esc(className(s.class_id))}</td></tr>
    <tr><td><b>Father:</b> ${esc(s.father_name || '')}</td><td style="text-align:right"><b>Roll No:</b> ${s.roll_no ?? ''}</td></tr></table><br>
    <table><tr><th style="text-align:left">Description</th><th style="text-align:right">Amount</th></tr>
    <tr><td>Fee received (${esc(p.mode)})${p.note ? ' – ' + esc(p.note) : ''}</td><td style="text-align:right">${money(p.amount)}</td></tr>
    <tr><td><b>Balance remaining</b></td><td style="text-align:right"><b>${money(bal)}</b></td></tr></table>
    <div class="sign"><span>Parent's signature</span><span>Received by / Principal</span></div></div>`;
}
function showReceipt(s, p, bal) {
  const m = modal(`<div class="modal-h"><h2>Receipt #${p.receipt_no}</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <div class="card" style="background:#fafbfd">${esc(s.name)} · ${esc(className(s.class_id))}<br><b style="font-size:1.4rem">${money(p.amount)}</b> <span class="muted">on ${fmtDate(p.paid_on)} (${esc(p.mode)})</span><br><span class="muted small">Balance: ${money(bal)}</span></div>
    <div class="modal-f"><button class="btn sec" data-print>🖨 Print</button>${waPhone(s.parent_phone) ? '<button class="btn wa" data-wa>Send on WhatsApp</button>' : ''}<button class="btn sec" data-close>Close</button></div>`);
  m.el.querySelector('[data-print]').onclick = () => printHTML(receiptDoc(s, p, bal));
  m.el.querySelector('[data-wa]')?.addEventListener('click', () => openWA(s.parent_phone, msg('receipt', { name: s.name, cls: className(s.class_id), amount: money(p.amount), no: p.receipt_no, date: fmtDMY(p.paid_on), balance: money(bal) })));
}
async function feeAddClass(box) {
  box.innerHTML = `<div class="card"><h3>Add a fee to all students of a class</h3><p class="small muted">Example: "Annual fee 2026-27 – ₹6,000" for Class 5. Each student gets this fee in their account.</p>
    <form id="cfF"><div class="grid g2 stack">
      <label class="f">Class<select name="class_id">${classOptions('', { all: true, allLabel: '— All classes —' })}</select></label>
      <label class="f">Fee title<input name="title" required list="feeTitles2" placeholder="Annual fee 2026-27"></label>
      <label class="f">Amount per student (₹)<input name="amount" type="number" min="1" step="0.01" required></label>
      <label class="f">Due date<input name="due_date" type="date"></label></div>
      <datalist id="feeTitles2"><option>Annual fee</option><option>Tuition fee – Monthly</option><option>Exam fee</option><option>Transport fee</option></datalist>
      <button class="btn">Add fee</button></form></div>`;
  $('#cfF', box).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button');
    const st = await loadStudents(f.class_id || null);
    if (!st.length) return toast('No students in this class', 'err');
    if (!(await confirmBox(`Add <b>${esc(f.title)}</b> of <b>${money(f.amount)}</b> to <b>${st.length}</b> students of ${f.class_id ? esc(className(f.class_id)) : 'all classes'}?`, 'Add fee', false))) return;
    busy(btn, true, 'Adding…');
    try {
      for (let i = 0; i < st.length; i += 500) await q(sb.from('fee_dues').insert(st.slice(i, i + 500).map((s) => ({ student_id: s.id, title: f.title, amount: +f.amount, due_date: f.due_date || null }))));
      toast(`Fee added to ${st.length} students ✔`, 'ok'); e.target.reset();
    } finally { busy(btn, false); }
  };
}
async function feeCollection(box) {
  const t = todayISO();
  box.innerHTML = `<div class="card"><div class="row"><label class="f grow">From<input type="date" id="c-from" value="${t.slice(0, 7)}-01"></label><label class="f grow">To<input type="date" id="c-to" value="${t}"></label></div><div id="c-out">${SPIN}</div></div>`;
  const out = $('#c-out', box);
  const load = async () => {
    out.innerHTML = SPIN;
    const from = $('#c-from', box).value, to = $('#c-to', box).value;
    const rows = await fetchAll(() => sb.from('fee_payments').select('*, students(name, class_id)').gte('paid_on', from).lte('paid_on', to).order('paid_on', { ascending: false }).order('receipt_no', { ascending: false }));
    const total = rows.reduce((s, r) => s + +r.amount, 0);
    const byMode = {}; rows.forEach((r) => (byMode[r.mode] = (byMode[r.mode] || 0) + +r.amount));
    const table = (pr) => `<table class="${pr ? '' : 't'}"><thead><tr><th>Rcpt</th><th>Date</th><th>Student</th><th>Class</th><th>Mode</th><th class="num" style="text-align:right">Amount</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.receipt_no}</td><td>${fmtDMY(r.paid_on)}</td><td>${esc(r.students?.name)}</td><td>${esc(className(r.students?.class_id))}</td><td>${esc(r.mode)}</td><td class="num" style="text-align:right">${money(r.amount)}</td></tr>`).join('')}
      <tr><td colspan="5"><b>Total</b></td><td class="num" style="text-align:right"><b>${money(total)}</b></td></tr></tbody></table>`;
    out.innerHTML = `<div class="row" style="margin-bottom:.6rem"><div class="stat ok"><div class="n">${money(total)}</div><div class="l">${rows.length} payments · ${Object.entries(byMode).map(([k, v]) => `${esc(k)} ${money(v)}`).join(' · ') || '—'}</div></div><span class="spacer"></span>${rows.length ? '<button class="btn sm sec" data-print>🖨 Print</button>' : ''}</div>
      ${rows.length ? `<div class="tw">${table(false)}</div>` : '<div class="empty">No payments in these dates.</div>'}`;
    $('[data-print]', out)?.addEventListener('click', () => printHTML(`<div class="pdoc">${schoolHeader()}<div class="ptitle">Fee Collection: ${fmtDMY(from)} to ${fmtDMY(to)}</div>${table(true)}</div>`));
  };
  $('#c-from', box).onchange = load; $('#c-to', box).onchange = load;
  await load();
}

/* ================= HOMEWORK ================= */
async function vHomework(el) {
  const t = todayISO();
  el.innerHTML = '<h1>Homework</h1>';
  if (!state.classes.length) return noClasses(el);
  el.insertAdjacentHTML('beforeend', `<div class="card"><h3>Give homework</h3><form id="hwF"><div class="grid g3">
      <label class="f">Class<select name="class_id" id="hw-cls">${classOptions(defaultClass())}</select></label>
      <label class="f">Subject<select name="subject_id">${subjectOptions('', { none: true })}</select></label>
      <label class="f">Date<input name="date" type="date" value="${t}" id="hw-date"></label></div>
      <label class="f">Homework<textarea name="details" required placeholder="e.g. Learn table of 12. Write page 45 Q1–5 in notebook."></textarea></label>
      <div class="row"><button class="btn">Save homework</button><button type="button" class="btn wa" id="hw-share">Share day's homework on WhatsApp</button></div></form></div>
    <div class="card"><div class="card-h"><h3>Recent homework</h3></div><div id="hw-list">${SPIN}</div></div>`);
  const list = $('#hw-list', el), clsSel = $('#hw-cls', el);
  const load = async () => {
    const cid = clsSel.value; rememberClass(cid);
    const rows = await q(sb.from('homework').select('*').eq('class_id', cid).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(40));
    list.innerHTML = rows.length ? rows.map((h) => `<div class="notice"><b>${esc(subjectName(h.subject_id) || 'General')}</b> <span class="meta">· ${fmtDate(h.date)} · ${esc(className(h.class_id))}</span>
      <div class="pre">${esc(h.details)}</div>${isAdmin() || h.created_by === state.me.id ? `<button class="btn danger-ghost sm" data-del="${h.id}">Delete</button>` : ''}</div>`).join('') : '<p class="muted">No homework for this class yet.</p>';
  };
  list.onclick = async (e) => { const d = e.target.closest('[data-del]'); if (d && await confirmBox('Delete this homework?', 'Delete')) { await q(sb.from('homework').delete().eq('id', d.dataset.del)); load(); } };
  clsSel.onchange = load;
  $('#hwF', el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button:not([type])'); busy(btn, true, 'Saving…');
    try { await q(sb.from('homework').insert({ class_id: f.class_id, subject_id: f.subject_id || null, date: f.date || t, details: f.details })); toast('Homework saved ✔', 'ok'); e.target.details.value = ''; load(); } finally { busy(btn, false); }
  };
  $('#hw-share', el).onclick = async () => {
    const cid = clsSel.value, d = $('#hw-date', el).value || t;
    const rows = await q(sb.from('homework').select('*').eq('class_id', cid).eq('date', d).order('created_at'));
    if (!rows.length) return toast('No homework saved for this class and date', 'err');
    openWA('', msg('homework', { cls: className(cid), date: fmtDMY(d), lines: rows.map((h) => `📘 *${subjectName(h.subject_id) || 'General'}*: ${h.details}`).join('\n\n') }));
  };
  await load();
}

/* ================= NOTICES ================= */
async function vNotices(el) {
  el.innerHTML = `<h1>Notices</h1><div class="card"><h3>New notice</h3><form id="nF">
      <div class="grid g2 stack"><label class="f">Title<input name="title" required placeholder="Holiday on Monday"></label>
      <label class="f">For<select name="class_id">${classOptions('', { all: true, allLabel: 'All classes' })}</select></label></div>
      <label class="f">Message<textarea name="body" required></textarea></label>
      <button class="btn">Post notice</button></form></div>
    <div class="card"><h3>All notices</h3><div id="n-list">${SPIN}</div></div>`;
  const list = $('#n-list', el);
  let rows = [];
  const load = async () => {
    rows = await q(sb.from('notices').select('*').order('created_at', { ascending: false }).limit(60));
    const author = (id) => state.staff.find((s) => s.id === id)?.full_name || '';
    list.innerHTML = rows.length ? rows.map((n) => `<div class="notice"><b>${esc(n.title)}</b><div class="meta">${fmtDate(n.created_at)} · ${n.class_id ? esc(className(n.class_id)) : 'All classes'}${author(n.created_by) ? ' · ' + esc(author(n.created_by)) : ''}</div>
      <div class="pre" style="margin:.3rem 0">${esc(n.body)}</div><div class="row" style="gap:.3rem"><button class="btn wa sm" data-wa="${n.id}">Share on WhatsApp</button>${isAdmin() || n.created_by === state.me.id ? `<button class="btn danger-ghost sm" data-del="${n.id}">Delete</button>` : ''}</div></div>`).join('') : '<p class="muted">No notices yet.</p>';
  };
  list.onclick = async (e) => {
    const w = e.target.closest('[data-wa]'); if (w) { const n = rows.find((x) => x.id === w.dataset.wa); openWA('', msg('notice', { title: n.title, body: n.body })); }
    const d = e.target.closest('[data-del]'); if (d && await confirmBox('Delete this notice?', 'Delete')) { await q(sb.from('notices').delete().eq('id', d.dataset.del)); load(); }
  };
  $('#nF', el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button'); busy(btn, true, 'Posting…');
    try { await q(sb.from('notices').insert({ title: f.title, body: f.body, class_id: f.class_id || null })); toast('Notice posted ✔', 'ok'); e.target.reset(); load(); } finally { busy(btn, false); }
  };
  await load();
}

/* ================= RESULTS ================= */
async function vResults(el) {
  el.innerHTML = '<h1>Results</h1>';
  if (!state.classes.length) return noClasses(el);
  const defs = { enter: { label: 'Enter marks', fn: resEnter }, report: { label: 'Report cards', fn: resReport } };
  if (isAdmin()) defs.exams = { label: 'Exams', fn: resExams };
  tabs(el, defs);
}
async function getExams() { return q(sb.from('exams').select('*').order('exam_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })); }
function needExam(box) {
  box.innerHTML = `<div class="card empty"><div class="big">📝</div><p>No exams created yet.</p>${isAdmin() ? '<p class="small">Open the <b>Exams</b> tab and add an exam like "Half Yearly 2026".</p>' : '<p class="small">Ask the admin to create an exam.</p>'}</div>`;
}
async function resExams(box) {
  box.innerHTML = `<div class="card"><h3>Add exam</h3><form id="exF" class="row"><input name="name" class="grow" required placeholder="Half Yearly 2026" style="flex:2"><input name="exam_date" type="date" class="grow"><button class="btn">Add</button></form>
    <div class="chip-row" style="margin-top:.6rem">${['Unit Test 1', 'Quarterly', 'Half Yearly', 'Unit Test 2', 'Pre-Board', 'Annual'].map((x) => `<button type="button" class="chip" data-p="${x}">${x}</button>`).join('')}</div></div>
    <div class="card"><h3>Exams</h3><div id="ex-list">${SPIN}</div></div>`;
  const list = $('#ex-list', box);
  const load = async () => {
    const ex = await getExams();
    list.innerHTML = ex.length ? `<div class="list">${ex.map((x) => `<div class="item"><div class="main-t"><b>${esc(x.name)}</b><span class="sub">${fmtDate(x.exam_date) || 'No date'}</span></div><button class="btn danger-ghost sm" data-del="${x.id}">Delete</button></div>`).join('')}</div>` : '<p class="muted">No exams yet.</p>';
  };
  box.onclick = async (e) => {
    const p = e.target.closest('[data-p]'); if (p) { $('#exF', box).elements.name.value = `${p.dataset.p} ${new Date().getFullYear()}`; }
    const d = e.target.closest('[data-del]'); if (d && await confirmBox('Delete this exam and ALL its marks?', 'Delete')) { await q(sb.from('exams').delete().eq('id', d.dataset.del)); load(); }
  };
  $('#exF', box).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    await q(sb.from('exams').insert({ name: f.name, exam_date: f.exam_date || null })); toast('Exam added ✔', 'ok'); e.target.reset(); load();
  };
  await load();
}
async function resEnter(box) {
  const exams = await getExams();
  if (!exams.length) return needExam(box);
  if (!state.subjects.length) { box.innerHTML = `<div class="card empty">No subjects yet. ${isAdmin() ? '<a href="#/settings">Add subjects</a>' : 'Ask the admin to add subjects.'}</div>`; return; }
  box.innerHTML = `<div class="card"><div class="grid g4">
      <label class="f">Exam<select id="m-ex">${exams.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f">Class<select id="m-cls">${classOptions(defaultClass())}</select></label>
      <label class="f">Subject<select id="m-sub">${subjectOptions(LS.get('vid_sub', ''))}</select></label>
      <label class="f">Max marks<input id="m-max" type="number" min="1" value="100"></label></div>
    <div id="m-list">${SPIN}</div></div>`;
  const list = $('#m-list', box);
  let students = [];
  const load = async () => {
    list.innerHTML = SPIN;
    const ex = $('#m-ex', box).value, cid = $('#m-cls', box).value, sub = $('#m-sub', box).value;
    rememberClass(cid); LS.set('vid_sub', sub);
    students = await loadStudents(cid);
    const ids = students.map((s) => s.id);
    const existing = ids.length ? await q(sb.from('marks').select('student_id,marks,max_marks').eq('exam_id', ex).eq('subject_id', sub).in('student_id', ids)) : [];
    const mm = new Map(existing.map((r) => [r.student_id, r]));
    if (existing[0]) $('#m-max', box).value = +existing[0].max_marks;
    if (!students.length) { list.innerHTML = '<div class="empty">No students in this class.</div>'; return; }
    list.innerHTML = `${existing.length ? `<p class="badge pri" style="display:block;padding:.45rem .7rem">${existing.length} marks already saved — you can edit.</p>` : ''}
      <div class="list">${students.map((s) => { const r = mm.get(s.id); return `<div class="item"><span class="roll">${s.roll_no ?? '–'}</span><div class="main-t"><b>${esc(s.name)}</b></div>
        <input class="marks-in" type="number" step="0.5" min="0" inputmode="decimal" data-sid="${s.id}" value="${r && r.marks !== null ? +r.marks : ''}" placeholder="${r && r.marks === null ? 'AB' : '—'}"></div>`; }).join('')}</div>
      <p class="small muted">Leave empty if the student was absent.</p>
      <div class="sticky-bottom"><button class="btn block ok" data-save>Save marks</button></div>`;
    $$('.marks-in', list).forEach((inp, i, arr) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); arr[i + 1]?.focus(); } }));
  };
  list.addEventListener('click', async (e) => {
    const sv = e.target.closest('[data-save]'); if (!sv) return;
    const ex = $('#m-ex', box).value, sub = $('#m-sub', box).value, max = +$('#m-max', box).value;
    if (!(max > 0)) return toast('Enter max marks', 'err');
    const rows = []; let bad = false;
    $$('.marks-in', list).forEach((inp) => {
      const v = num(inp.value);
      inp.style.borderColor = '';
      if (v !== null && (v < 0 || v > max)) { bad = true; inp.style.borderColor = 'var(--bad)'; }
      rows.push({ exam_id: ex, subject_id: sub, student_id: inp.dataset.sid, marks: v, max_marks: max });
    });
    if (bad) return toast(`Marks must be between 0 and ${max}`, 'err');
    busy(sv, true, 'Saving…');
    try { await q(sb.from('marks').upsert(rows, { onConflict: 'exam_id,student_id,subject_id' })); toast('Marks saved ✔', 'ok'); } finally { busy(sv, false); }
  });
  ['#m-ex', '#m-cls', '#m-sub'].forEach((s) => ($(s, box).onchange = load));
  await load();
}
const gradeOf = (p) => (p >= 91 ? 'A1' : p >= 81 ? 'A2' : p >= 71 ? 'B1' : p >= 61 ? 'B2' : p >= 51 ? 'C1' : p >= 41 ? 'C2' : p >= 33 ? 'D' : 'E');
async function resReport(box) {
  const exams = await getExams();
  if (!exams.length) return needExam(box);
  box.innerHTML = `<div class="card"><div class="grid g2">
      <label class="f">Exam<select id="rc-ex">${exams.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f">Class<select id="rc-cls">${classOptions(defaultClass())}</select></label></div><div id="rc-out">${SPIN}</div></div>`;
  const out = $('#rc-out', box);
  const load = async () => {
    out.innerHTML = SPIN;
    const exId = $('#rc-ex', box).value, cid = $('#rc-cls', box).value, exam = exams.find((x) => x.id === exId);
    rememberClass(cid);
    const students = await loadStudents(cid);
    const ids = students.map((s) => s.id);
    const marks = ids.length ? await fetchAll(() => sb.from('marks').select('student_id,subject_id,marks,max_marks').eq('exam_id', exId).in('student_id', ids)) : [];
    if (!marks.length) { out.innerHTML = '<div class="empty">No marks entered for this exam and class yet.</div>'; return; }
    const subIds = state.subjects.map((s) => s.id).filter((id) => marks.some((m) => m.subject_id === id));
    const res = students.map((s) => {
      const mine = marks.filter((m) => m.student_id === s.id);
      const per = subIds.map((sid) => mine.find((m) => m.subject_id === sid) || null);
      const got = per.reduce((a, m) => a + (m && m.marks !== null ? +m.marks : 0), 0);
      const max = per.reduce((a, m) => a + (m ? +m.max_marks : 0), 0);
      const pct = max ? Math.round((got / max) * 1000) / 10 : 0;
      const fail = per.some((m) => m && (m.marks === null || (+m.marks / +m.max_marks) * 100 < 33));
      return { s, per, got, max, pct, grade: gradeOf(pct), result: fail ? 'Needs improvement' : 'Pass', has: mine.length > 0 };
    }).filter((r) => r.has);
    const sorted = [...res].sort((a, b) => b.pct - a.pct);
    res.forEach((r) => (r.rank = sorted.findIndex((x) => x.pct === r.pct) + 1));
    const mk = (m) => (!m ? '–' : m.marks === null ? 'AB' : +m.marks);
    out.innerHTML = `<div class="row" style="margin-bottom:.5rem"><span class="muted">${res.length} students</span><span class="spacer"></span><button class="btn sm sec" data-printall>🖨 Print all report cards</button></div>
      <div class="tw"><table class="t"><thead><tr><th>Roll</th><th>Name</th>${subIds.map((id) => `<th class="num">${esc(subjectName(id))}</th>`).join('')}<th class="num">Total</th><th class="num">%</th><th>Grade</th><th class="num">Rank</th><th></th></tr></thead>
      <tbody>${res.map((r, i) => `<tr><td>${r.s.roll_no ?? ''}</td><td>${esc(r.s.name)}</td>${r.per.map((m) => `<td class="num">${mk(m)}</td>`).join('')}<td class="num"><b>${r.got}/${r.max}</b></td><td class="num">${r.pct}</td><td><span class="badge ${r.result === 'Pass' ? 'ok' : 'bad'}">${r.grade}</span></td><td class="num">${r.rank}</td>
        <td style="white-space:nowrap"><button class="btn ghost sm" data-card="${i}">Card</button>${waPhone(r.s.parent_phone) ? `<button class="btn ghost sm" data-wa="${i}" style="color:var(--wa)">WhatsApp</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    const card = (r) => `<div class="pdoc">${schoolHeader()}<div class="ptitle">REPORT CARD – ${esc(exam.name)}</div>
      <table class="kv"><tr><td><b>Name:</b> ${esc(r.s.name)}</td><td style="text-align:right"><b>Class:</b> ${esc(className(cid))}</td></tr>
      <tr><td><b>Father:</b> ${esc(r.s.father_name || '')}</td><td style="text-align:right"><b>Roll No:</b> ${r.s.roll_no ?? ''}</td></tr></table><br>
      <table><tr><th style="text-align:left">Subject</th><th>Max Marks</th><th>Marks Obtained</th></tr>
      ${subIds.map((id, k) => { const m = r.per[k]; return `<tr><td>${esc(subjectName(id))}</td><td style="text-align:center">${m ? +m.max_marks : '–'}</td><td style="text-align:center">${mk(m)}</td></tr>`; }).join('')}
      <tr><td><b>Total</b></td><td style="text-align:center"><b>${r.max}</b></td><td style="text-align:center"><b>${r.got}</b></td></tr></table><br>
      <table class="kv"><tr><td><b>Percentage:</b> ${r.pct}%</td><td><b>Grade:</b> ${r.grade}</td><td><b>Rank:</b> ${r.rank}</td><td style="text-align:right"><b>Result:</b> ${r.result}</td></tr></table>
      <div class="sign"><span>Class Teacher</span><span>Parent</span><span>Principal</span></div></div>`;
    out.onclick = (e) => {
      const c = e.target.closest('[data-card]'); if (c) printHTML(card(res[+c.dataset.card]));
      if (e.target.closest('[data-printall]')) printHTML(res.map(card).join(''));
      const w = e.target.closest('[data-wa]');
      if (w) {
        const r = res[+w.dataset.wa];
        openWA(r.s.parent_phone, msg('result', { exam: exam.name, name: r.s.name, cls: className(cid), lines: subIds.map((id, k) => `${subjectName(id)}: ${mk(r.per[k])}/${r.per[k] ? +r.per[k].max_marks : '–'}`).join('\n'), total: `${r.got}/${r.max}`, pct: r.pct, grade: r.grade, rank: r.rank }));
      }
    };
  };
  $('#rc-ex', box).onchange = load; $('#rc-cls', box).onchange = load;
  await load();
}

/* ================= SETTINGS (admin) ================= */
async function vSettings(el) {
  el.innerHTML = '<h1>School Setup</h1>';
  tabs(el, { school: { label: 'School', fn: setSchool }, classes: { label: 'Classes', fn: setClasses }, subjects: { label: 'Subjects', fn: setSubjects }, staff: { label: 'Teachers & staff', fn: setStaff } }, state.classes.length ? 'school' : 'classes');
}
async function setSchool(box) {
  const s = state.school;
  box.innerHTML = `<div class="card"><form id="scF">
    <label class="f">School name<input name="name" required value="${esc(s.name)}"></label>
    <div class="grid g2 stack"><label class="f">Address<input name="address" value="${esc(s.address)}"></label><label class="f">Phone<input name="phone" value="${esc(s.phone)}"></label></div>
    <label class="f">Language of WhatsApp messages to parents<select name="msg_lang"><option value="hi" ${s.msg_lang === 'hi' ? 'selected' : ''}>Hindi (हिंदी)</option><option value="en" ${s.msg_lang === 'en' ? 'selected' : ''}>English</option></select></label>
    <p class="small muted">School code for login: <b>${esc(s.code)}</b> (cannot be changed)</p>
    <button class="btn">Save</button></form></div>`;
  $('#scF', box).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    const row = await q(sb.from('schools').update({ name: f.name, address: f.address || null, phone: f.phone || null, msg_lang: f.msg_lang }).eq('id', s.id).select().single());
    state.school = row; $('.topbar .title b').textContent = row.name; toast('Saved ✔', 'ok');
  };
}
async function setClasses(box) {
  const PRESET = ['Nursery', 'LKG', 'UKG', ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`)];
  const render = () => {
    const have = new Set(state.classes.map((c) => c.name.toLowerCase()));
    box.innerHTML = `<div class="card"><h3>Quick add</h3><p class="small muted">Tap classes to select, then press Add.</p>
      <div class="chip-row" id="pc">${PRESET.filter((p) => !have.has(p.toLowerCase())).map((p) => `<button class="chip" data-p="${p}">${p}</button>`).join('') || '<span class="muted small">All standard classes added.</span>'}</div>
      <div class="row" style="margin-top:.7rem"><button class="btn" id="pcAdd">Add selected</button><span class="muted small">or</span><input id="cName" class="grow" placeholder="Custom name e.g. Class 5 A"><button class="btn sec" id="cAdd">Add</button></div></div>
      <div class="card"><h3>Classes (${state.classes.length})</h3>${state.classes.length ? `<div class="list">${state.classes.map((c) => `<div class="item"><div class="main-t"><b>${esc(c.name)}</b><span class="sub">Class teacher: ${esc(state.staff.find((s) => s.id === c.class_teacher_id)?.full_name || '—')}</span></div>
        <button class="btn sec sm" data-edit="${c.id}">Edit</button><button class="btn danger-ghost sm" data-del="${c.id}">✕</button></div>`).join('')}</div>` : '<p class="muted">No classes yet.</p>'}</div>`;
  };
  const addNames = async (names) => {
    const base = state.classes.length;
    const order = (n) => { const i = PRESET.indexOf(n); return i >= 0 ? i * 10 : (base + 20) * 10; };
    await q(sb.from('classes').insert(names.map((n) => ({ name: n, sort_order: order(n) }))));
    await reloadMasters(); toast('Classes added ✔', 'ok'); render();
  };
  box.onclick = async (e) => {
    const chip = e.target.closest('.chip'); if (chip) chip.classList.toggle('on');
    if (e.target.id === 'pcAdd') { const n = $$('#pc .chip.on', box).map((c) => c.dataset.p); if (!n.length) return toast('Select classes first', 'err'); await addNames(n); }
    if (e.target.id === 'cAdd') { const n = $('#cName', box).value.trim(); if (n) await addNames([n]); }
    const d = e.target.closest('[data-del]');
    if (d && await confirmBox(`Delete <b>${esc(className(d.dataset.del))}</b>? (Only possible if it has no students.)`, 'Delete')) { await q(sb.from('classes').delete().eq('id', d.dataset.del)); await reloadMasters(); render(); }
    const ed = e.target.closest('[data-edit]'); if (ed) editClass(state.classes.find((c) => c.id === ed.dataset.edit), render);
  };
  render();
}
function editClass(c, done) {
  const m = modal(`<div class="modal-h"><h2>Edit class</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <form id="ecF"><label class="f">Name<input name="name" required value="${esc(c.name)}"></label>
    <label class="f">Class teacher<select name="class_teacher_id"><option value="">— None —</option>${state.staff.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === c.class_teacher_id ? 'selected' : ''}>${esc(s.full_name)}</option>`).join('')}</select></label>
    <label class="f">Order (smaller comes first)<input name="sort_order" type="number" value="${c.sort_order}"></label>
    <div class="modal-f"><button type="button" class="btn sec" data-close>Cancel</button><button class="btn">Save</button></div></form>`);
  $('#ecF', m.el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    await q(sb.from('classes').update({ name: f.name, class_teacher_id: f.class_teacher_id || null, sort_order: +f.sort_order || 0 }).eq('id', c.id));
    await reloadMasters(); m.close(); toast('Saved ✔', 'ok'); done();
  };
}
async function setSubjects(box) {
  const PRESET = ['Hindi', 'English', 'Mathematics', 'Science', 'Social Science', 'Sanskrit', 'Computer', 'General Knowledge', 'Drawing', 'EVS', 'Physics', 'Chemistry', 'Biology'];
  const render = () => {
    const have = new Set(state.subjects.map((c) => c.name.toLowerCase()));
    box.innerHTML = `<div class="card"><h3>Quick add</h3><div class="chip-row" id="ps">${PRESET.filter((p) => !have.has(p.toLowerCase())).map((p) => `<button class="chip" data-p="${p}">${p}</button>`).join('')}</div>
      <div class="row" style="margin-top:.7rem"><button class="btn" id="psAdd">Add selected</button><input id="sName" class="grow" placeholder="Other subject"><button class="btn sec" id="sAdd">Add</button></div></div>
      <div class="card"><h3>Subjects (${state.subjects.length})</h3>${state.subjects.length ? `<div class="list">${state.subjects.map((s) => `<div class="item"><div class="main-t"><b>${esc(s.name)}</b></div><button class="btn danger-ghost sm" data-del="${s.id}">✕</button></div>`).join('')}</div>` : '<p class="muted">No subjects yet.</p>'}</div>`;
  };
  const add = async (names) => {
    const base = state.subjects.length;
    await q(sb.from('subjects').insert(names.map((n, i) => ({ name: n, sort_order: base + i }))));
    await reloadMasters(); toast('Subjects added ✔', 'ok'); render();
  };
  box.onclick = async (e) => {
    const chip = e.target.closest('.chip'); if (chip) chip.classList.toggle('on');
    if (e.target.id === 'psAdd') { const n = $$('#ps .chip.on', box).map((c) => c.dataset.p); if (!n.length) return toast('Select subjects first', 'err'); await add(n); }
    if (e.target.id === 'sAdd') { const n = $('#sName', box).value.trim(); if (n) await add([n]); }
    const d = e.target.closest('[data-del]');
    if (d && await confirmBox('Delete this subject? Marks entered for it will also be deleted.', 'Delete')) { await q(sb.from('subjects').delete().eq('id', d.dataset.del)); await reloadMasters(); render(); }
  };
  render();
}
async function setStaff(box) {
  const render = () => {
    box.innerHTML = `<div class="card"><div class="card-h"><h3>Teachers & staff (${state.staff.length})</h3><button class="btn" data-add>+ Add teacher</button></div>
      <p class="small muted">Each teacher logs in with school code <b>${esc(state.school.code)}</b> + their own username and password.</p>
      <div class="list">${state.staff.map((s) => `<div class="item"><div class="main-t"><b>${esc(s.full_name)} ${s.active ? '' : '<span class="badge bad">Inactive</span>'}</b><span class="sub">@${esc(s.username)} · <span class="badge ${s.role === 'admin' ? 'pri' : ''}">${s.role}</span>${s.phone ? ' · ' + esc(s.phone) : ''}</span></div>
        ${s.id === state.me.id ? '<span class="badge">You</span>' : `<button class="btn sec sm" data-edit="${s.id}">Manage</button>`}</div>`).join('')}</div></div>`;
  };
  box.onclick = (e) => {
    if (e.target.closest('[data-add]')) staffForm(render);
    const ed = e.target.closest('[data-edit]'); if (ed) staffManage(state.staff.find((s) => s.id === ed.dataset.edit), render);
  };
  render();
}
function staffForm(done) {
  const m = modal(`<div class="modal-h"><h2>Add teacher / staff</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <form id="sfF"><label class="f">Full name<input name="full_name" required></label>
    <div class="grid g2 stack"><label class="f">Username<input name="username" required autocapitalize="none" pattern="[a-zA-Z0-9._]{3,30}" placeholder="e.g. sunita"></label>
      <label class="f">Password<input name="password" required minlength="6" placeholder="min 6 characters"></label>
      <label class="f">Mobile<input name="phone" inputmode="tel"></label>
      <label class="f">Role<select name="role"><option value="teacher">Teacher</option><option value="admin">Admin (office / principal)</option></select></label></div>
    <p class="small muted">Admin can manage fees, students and settings. Teachers can mark attendance, give homework, post notices and enter marks.</p>
    <div class="modal-f"><button type="button" class="btn sec" data-close>Cancel</button><button class="btn">Create login</button></div></form>`);
  $('#sfF', m.el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), btn = e.target.querySelector('button:not([type])'); f.username = f.username.toLowerCase();
    busy(btn, true, 'Creating…');
    try {
      await callAccount({ action: 'create_staff', ...f });
      await reloadMasters(); m.close(); done();
      const info = `School code: ${state.school.code}\nUsername: ${f.username}\nPassword: ${f.password}`;
      const m2 = modal(`<h2>Login created ✔</h2><p>Share these details with <b>${esc(f.full_name)}</b>:</p><div class="card pre" style="background:#fafbfd">${esc(info)}</div>
        <div class="modal-f">${waPhone(f.phone) ? '<button class="btn wa" data-wa>Send on WhatsApp</button>' : ''}<button class="btn sec" data-close>Done</button></div>`);
      m2.el.querySelector('[data-wa]')?.addEventListener('click', () => openWA(f.phone, `${state.school.name} – Vidyalaya app login\n\n${info}\n\nOpen: ${APP_URL}`));
    } catch (err) { toast(niceError(err), 'err'); busy(btn, false); }
  };
}
function staffManage(s, done) {
  const m = modal(`<div class="modal-h"><h2>${esc(s.full_name)}</h2><button class="iconbtn" data-close style="color:var(--muted)">✕</button></div>
    <p class="muted" style="margin-top:-.4rem">@${esc(s.username)}</p>
    <form id="smF"><div class="grid g2 stack"><label class="f">Full name<input name="full_name" value="${esc(s.full_name)}"></label><label class="f">Mobile<input name="phone" value="${esc(s.phone)}"></label></div>
      <label class="f">Role<select name="role"><option value="teacher" ${s.role === 'teacher' ? 'selected' : ''}>Teacher</option><option value="admin" ${s.role === 'admin' ? 'selected' : ''}>Admin</option></select></label>
      <button class="btn sm">Save details</button></form>
    <hr style="border:0;border-top:1px solid var(--line);margin:1rem 0">
    <form id="rpF" class="row"><input name="password" class="grow" minlength="6" required placeholder="New password"><button class="btn sec sm">Reset password</button></form>
    <div class="modal-f"><button class="btn ${s.active ? 'bad' : 'ok'}" data-act>${s.active ? 'Deactivate login' : 'Activate login'}</button></div>`);
  const run = async (body, btn, okMsg) => {
    busy(btn, true);
    try { await callAccount(body); await reloadMasters(); toast(okMsg, 'ok'); m.close(); done(); } catch (err) { toast(niceError(err), 'err'); busy(btn, false); }
  };
  $('#smF', m.el).onsubmit = (e) => { e.preventDefault(); const f = formData(e.target); run({ action: 'update_staff', user_id: s.id, ...f }, e.target.querySelector('button'), 'Saved ✔'); };
  $('#rpF', m.el).onsubmit = (e) => { e.preventDefault(); const f = formData(e.target); run({ action: 'reset_password', user_id: s.id, password: f.password }, e.target.querySelector('button'), 'Password changed ✔'); };
  m.el.querySelector('[data-act]').onclick = async (e) => {
    if (s.active && !(await confirmBox(`${esc(s.full_name)} will not be able to login. Continue?`, 'Deactivate'))) return;
    run({ action: 'set_active', user_id: s.id, active: !s.active }, e.target, s.active ? 'Login deactivated' : 'Login activated');
  };
}

/* ================= ACCOUNT ================= */
async function vAccount(el) {
  el.innerHTML = `<h1>My Account</h1>
    <div class="card"><table class="t"><tbody><tr><th>Name</th><td>${esc(state.me.full_name)}</td></tr><tr><th>Role</th><td>${esc(state.me.role)}</td></tr>
      <tr><th>School code</th><td>${esc(state.school.code)}</td></tr><tr><th>Username</th><td>${esc(state.me.username)}</td></tr></tbody></table></div>
    <div class="card"><h3>Change password</h3><form id="pwF"><label class="f">New password<input name="p1" type="password" minlength="6" required></label><label class="f">Confirm password<input name="p2" type="password" minlength="6" required></label><button class="btn">Change password</button></form></div>
    ${IN_ANDROID_APP ? '' : '<div class="card"><h3>Install on phone</h3><p class="small muted">Android (Chrome): open the menu ⋮ → <b>Add to Home screen</b> / <b>Install app</b>. The app will open like a normal app.</p></div>'}
    <button class="btn bad" id="lo">Logout</button>`;
  $('#pwF', el).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    if (f.p1 !== f.p2) return toast('Passwords do not match', 'err');
    const { error } = await sb.auth.updateUser({ password: f.p1 });
    if (error) return toast(niceError(error), 'err');
    toast('Password changed ✔', 'ok'); e.target.reset();
  };
  $('#lo', el).onclick = async () => { await sb.auth.signOut(); renderLogin(); };
}

const VIEWS = { dashboard: vDashboard, attendance: vAttendance, students: vStudents, fees: vFees, homework: vHomework, notices: vNotices, results: vResults, settings: vSettings, account: vAccount };
boot();

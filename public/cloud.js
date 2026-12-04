// CLINIC 360 — capa de nube: autenticación, alta de clínica, invitaciones y sincronización con Firestore.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, initializeAuth, inMemoryPersistence, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, deleteDoc, collection, onSnapshot, writeBatch, query, where, getDocs, updateDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (e) { db = initializeFirestore(app, {}); }

const ARR = ['staff','patients','services','appts','invoices','records','plans','inventory','moves','expenses','documents','waitlist','requests','blocks','users','log','odoLog','pendingItems'];
const META = ['clinic','roles','templates','labs'];
const CLINICAL = ['records','plans','odo','odoLog'];
const SORT_DESC = { log: 'at', odoLog: 'date', moves: 'date' };
const MODE_KEY = 'c360_mode';

let me = null, cid = null, myRole = null, myClinical = false, booted = false, staging = null, unsubs = [], pendingWrites = 0, renderTimer = null;
const synced = {};

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const restricted = () => !['Administrador', 'Profesional'].includes(myRole) && !myClinical;
const clinicalOf = u => ['Administrador', 'Profesional'].includes(u.role) || (Array.isArray(u.perms) && u.perms.includes('expediente'));
// JSON estable: claves ordenadas, sin campos internos (_x) ni undefined
function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) { if (k.startsWith('_') || v[k] === undefined) continue; o[k] = norm(v[k]); } return o; }
  return v;
}
const J = v => JSON.stringify(norm(v));
const getMode = () => { try { return localStorage.getItem(MODE_KEY); } catch (e) { return null; } };
const setMode = m => { try { localStorage.setItem(MODE_KEY, m); } catch (e) {} };
const ref = path => doc(db, 'clinics', cid, ...path.split('/'));

function status(t, warn) { const el = $('#syncState'); if (el) { el.textContent = t; el.style.color = warn ? 'var(--amb)' : ''; } }
function refreshStatus() {
  if (!navigator.onLine) status('Sin conexión: los cambios se guardan y se envían al reconectar.', true);
  else status(pendingWrites ? 'Guardando en la nube…' : 'Sincronizado en la nube');
}
addEventListener('online', refreshStatus); addEventListener('offline', refreshStatus);

const ERR = {
  'auth/invalid-credential': 'Correo o contraseña incorrectos.', 'auth/wrong-password': 'Correo o contraseña incorrectos.', 'auth/user-not-found': 'No existe una cuenta con ese correo.',
  'auth/email-already-in-use': 'Ya existe una cuenta con ese correo. Usa “Entrar”.', 'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
  'auth/invalid-email': 'El correo no es válido.', 'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.', 'auth/network-request-failed': 'Sin conexión a internet.',
  'permission-denied': 'No tienes permiso para esta acción.',
  'auth/unauthorized-domain': 'Este sitio aún no está autorizado para entrar con Google. El administrador debe agregarlo en Firebase → Authentication → Configuración → Dominios autorizados.',
  'auth/popup-closed-by-user': 'Se cerró la ventana de Google antes de terminar.', 'auth/cancelled-popup-request': 'Se cerró la ventana de Google antes de terminar.',
  'auth/account-exists-with-different-credential': 'Ese correo ya tiene cuenta con contraseña. Entra con correo y contraseña.',
  'auth/operation-not-allowed': 'Este método de acceso no está activado en Firebase.'
};
const errMsg = e => ERR[e && e.code] || (e && e.message) || 'Ocurrió un error.';

/* ---------- pantallas ---------- */
function screen(html) {
  let el = $('#authScreen');
  if (!el) { el = document.createElement('div'); el.id = 'authScreen'; el.className = 'lock'; el.style.overflowY = 'auto'; document.body.appendChild(el); }
  el.innerHTML = `<div class="card" style="width:min(420px,92vw);margin:24px auto"><div class="brand" style="padding:0 0 14px"><div class="mk"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></div><div><b>CLINIC 360</b><span>Gestión de consultorios</span></div></div>${html}</div>`;
  return el;
}
const closeScreen = () => { const el = $('#authScreen'); if (el) el.remove(); };
const msgBox = (t, ok) => `<div class="${ok ? 'warn' : 'err'}" style="${ok ? 'background:var(--grn-soft);color:var(--grn)' : ''}">${esc(t)}</div>`;

function loginScreen(mode = 'login', note = '') {
  const reg = mode === 'register';
  const el = screen(`<h3 style="font-size:20px;margin-bottom:4px">${reg ? 'Crear cuenta' : 'Entrar'}</h3><p class="mut sm" style="margin:0 0 14px">${reg ? 'Si te invitaron a una clínica, usa el mismo correo de la invitación.' : 'Accede con tu correo y contraseña.'}</p>
  <div id="authMsg">${note}</div>
  <form id="authForm" class="fg" style="grid-template-columns:1fr">
   ${reg ? '<label class="f"><span>Nombre</span><input name="name" autocomplete="name" required></label>' : ''}
   <label class="f"><span>Correo</span><input name="email" type="email" autocomplete="email" required></label>
   <label class="f"><span>Contraseña</span><input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="6" required></label>
   <button class="btn" type="submit">${reg ? 'Crear cuenta' : 'Entrar'}</button>
  </form>
  <div class="row" style="margin:14px 0 4px;gap:10px;color:var(--mut);font-size:13px"><span style="flex:1;border-top:1px solid var(--bd)"></span>o<span style="flex:1;border-top:1px solid var(--bd)"></span></div>
  <button class="btn ghost" id="googleBtn" type="button" style="width:100%"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Continuar con Google</button>
  <div class="row" style="margin-top:12px;justify-content:space-between">
   <button class="btn link" id="authToggle" type="button">${reg ? 'Ya tengo cuenta' : 'Crear una cuenta nueva'}</button>
   ${reg ? '' : '<button class="btn link" id="authReset" type="button">Olvidé mi contraseña</button>'}
  </div>`);
  const f = el.querySelector('#authForm');
  f.onsubmit = async e => {
    e.preventDefault(); const o = Object.fromEntries(new FormData(f)); const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Un momento…';
    try {
      if (reg) { const c = await createUserWithEmailAndPassword(auth, o.email.trim(), o.password); await updateProfile(c.user, { displayName: o.name.trim() }); }
      else await signInWithEmailAndPassword(auth, o.email.trim(), o.password);
    } catch (err) { el.querySelector('#authMsg').innerHTML = msgBox(errMsg(err)); b.disabled = false; b.textContent = reg ? 'Crear cuenta' : 'Entrar'; }
  };
  el.querySelector('#googleBtn').onclick = async () => {
    const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, p); }
    catch (err) {
      if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') { try { await signInWithRedirect(auth, p); return; } catch (e2) { err = e2; } }
      el.querySelector('#authMsg').innerHTML = msgBox(errMsg(err));
    }
  };
  el.querySelector('#authToggle').onclick = () => loginScreen(reg ? 'login' : 'register');
  const r = el.querySelector('#authReset');
  if (r) r.onclick = async () => {
    const em = f.email.value.trim(); if (!em) { el.querySelector('#authMsg').innerHTML = msgBox('Escribe tu correo y vuelve a tocar “Olvidé mi contraseña”.'); f.email.focus(); return; }
    try { await sendPasswordResetEmail(auth, em); el.querySelector('#authMsg').innerHTML = msgBox('Te enviamos un correo para cambiar la contraseña.', true); }
    catch (err) { el.querySelector('#authMsg').innerHTML = msgBox(errMsg(err)); }
  };
  setTimeout(() => f.querySelector('input').focus(), 30);
}

function loadingScreen(t) { screen(`<p style="margin:6px 0" id="loadTxt">${esc(t)}</p><div style="height:6px;background:var(--soft);border-radius:4px;overflow:hidden"><div id="loadBar" style="height:100%;width:30%;background:var(--acc);transition:width .3s"></div></div>`); }
const loadProgress = (t, pct) => { const a = $('#loadTxt'), b = $('#loadBar'); if (a) a.textContent = t; if (b && pct != null) b.style.width = pct + '%'; };

function errorScreen(e) {
  const el = screen(`<h3 style="font-size:18px">No se pudo abrir la clínica</h3>${msgBox(errMsg(e))}<div class="row"><button class="btn" id="retry">Reintentar</button><button class="btn ghost" id="out">Salir</button></div>`);
  el.querySelector('#retry').onclick = () => location.reload();
  el.querySelector('#out').onclick = () => window.C360_logout();
}

function setupScreen() {
  const name = me.displayName || me.email.split('@')[0];
  const el = screen(`<h3 style="font-size:20px;margin-bottom:4px">Hola, ${esc(name)}</h3><p class="mut sm" style="margin:0 0 14px">Tu cuenta aún no pertenece a ninguna clínica. Crea la tuya (quedarás como Administrador) o pide al administrador de tu clínica que te invite con el correo <b>${esc(me.email)}</b>.</p>
  <div id="authMsg"></div>
  <form id="setupForm" class="fg" style="grid-template-columns:1fr">
   <label class="f"><span>Nombre del consultorio</span><input name="clinic" required placeholder="Ej. Clínica Dental San Benito"></label>
   <div><div class="sec-t" style="margin-top:0">Modalidades</div><div class="row"><label class="chk"><input type="checkbox" name="modes" value="dental" checked> Dental</label><label class="chk"><input type="checkbox" name="modes" value="medical" checked> Médica</label></div></div>
   <div><div class="sec-t" style="margin-top:0">Empezar con</div><label class="chk"><input type="radio" name="start" value="empty" checked> Clínica vacía (lista para trabajar)</label><label class="chk" style="margin-top:6px"><input type="radio" name="start" value="demo"> Datos de demostración (para probar)</label></div>
   <button class="btn" type="submit">Crear mi clínica</button>
  </form>
  <div class="row" style="margin-top:12px;justify-content:space-between"><button class="btn link" id="recheck" type="button">Ya me invitaron: volver a revisar</button><button class="btn link" id="out" type="button">Salir</button></div>`);
  el.querySelector('#out').onclick = () => window.C360_logout();
  el.querySelector('#recheck').onclick = () => location.reload();
  const f = el.querySelector('#setupForm');
  f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f); const modes = fd.getAll('modes'); const cname = String(fd.get('clinic') || '').trim();
    if (!modes.length) { el.querySelector('#authMsg').innerHTML = msgBox('Elige al menos una modalidad.'); return; }
    if (!cname) return;
    loadingScreen('Creando la clínica…');
    try { await createClinic(cname, modes, fd.get('start') === 'demo'); await startSync(); }
    catch (err) { console.error(err); errorScreen(err); }
  };
}

/* ---------- alta de clínica ---------- */
async function createClinic(name, modes, demo) {
  const email = me.email.toLowerCase();
  cid = doc(collection(db, 'clinics')).id;
  await setDoc(doc(db, 'clinics', cid), { name, owner: me.uid, ownerEmail: email, createdAt: new Date().toISOString() });
  await setDoc(doc(db, 'clinics', cid, 'members', me.uid), { role: 'Administrador', email, name: me.displayName || email, joinedAt: new Date().toISOString() });
  await setDoc(doc(db, 'userIndex', me.uid), { clinicId: cid });
  myRole = 'Administrador';
  const D = window.C360.seed();
  D.clinic.name = name; D.clinic.modes = modes; D.clinic.mode = modes[0]; D.clinic.email = email; setMode(modes[0]);
  if (!demo) {
    for (const k of ['patients','appts','invoices','records','plans','moves','expenses','documents','waitlist','requests','blocks','odoLog','log','pendingItems']) D[k] = [];
    D.odo = {}; D.inventory = []; D.clinic.phone = ''; D.clinic.whatsapp = ''; D.clinic.address = '';
    D.users = [];
  } else D.users = D.users.filter(u => u.role !== 'Administrador');
  D.log.unshift({ id: newId(), at: new Date().toISOString(), user: me.displayName || email, text: 'Clínica creada en la nube' + (demo ? ' con datos de demostración' : '') });
  ensureSelf(D);
  const ops = diffOps(D);
  await commitOps(ops, (done, total) => loadProgress(`Guardando datos iniciales… ${done} de ${total}`, Math.round(done / total * 100)));
}

/* ---------- identidad dentro de la app ---------- */
function ensureSelf(D) {
  const email = me.email.toLowerCase();
  let u = (D.users || []).find(x => (x.email || '').toLowerCase() === email);
  if (!u) { u = { id: 'u' + me.uid.slice(0, 10), name: me.displayName || email.split('@')[0], role: myRole, email, staffId: '' }; (D.users = D.users || []).push(u); }
  if (myRole && u.role !== myRole) u.role = myRole;
  D.currentUser = u.id;
}

/* ---------- diferencias locales → escrituras ---------- */
function diffOps(D) {
  const ops = [];
  for (const k of ARR) {
    if (CLINICAL.includes(k) && restricted()) continue;
    const prev = synced[k] || new Map(), cur = new Map();
    for (const it of D[k] || []) {
      if (!it.id) it.id = newId();
      const j = J(it); cur.set(it.id, j);
      if (prev.get(it.id) !== j) {
        if (j.length > 1000000) { window.C360.toast('Un registro supera 1 MB (archivos adjuntos). Reduce los adjuntos.'); cur.set(it.id, prev.get(it.id)); continue; }
        ops.push({ t: 'set', path: `${k}/${it.id}`, data: JSON.parse(j), key: k, prev: prev.get(it.id) });
      }
    }
    for (const [id, j] of prev) if (!cur.has(id)) ops.push({ t: 'del', path: `${k}/${id}`, key: k, prev: j });
    synced[k] = cur;
  }
  if (!restricted()) {
    const prev = synced.odo || new Map(), cur = new Map();
    for (const pid of Object.keys(D.odo || {})) { const j = J(D.odo[pid]); cur.set(pid, j); if (prev.get(pid) !== j) ops.push({ t: 'set', path: `odo/${pid}`, data: { t: JSON.parse(j) } }); }
    for (const pid of prev.keys()) if (!cur.has(pid)) ops.push({ t: 'del', path: `odo/${pid}` });
    synced.odo = cur;
  }
  const pm = synced.meta || new Map();
  for (const k of META) {
    let v = D[k]; if (v === undefined || v === null) continue; if (k === 'clinic') { v = { ...v }; delete v.mode; }
    const j = J(v); if (pm.get(k) !== j) { ops.push({ t: 'set', path: `meta/${k}`, data: { v: JSON.parse(j) } }); pm.set(k, j); }
  }
  synced.meta = pm;
  return ops;
}

async function commitOps(ops, onProgress) {
  if (!ops.length) return;
  pendingWrites++; refreshStatus();
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      for (const o of ops.slice(i, i + 400)) o.t === 'set' ? b.set(ref(o.path), o.data) : b.delete(ref(o.path));
      await b.commit();
      if (onProgress) onProgress(Math.min(i + 400, ops.length), ops.length);
    }
  } finally { pendingWrites--; refreshStatus(); }
}

/* Invitaciones y roles: cuando el administrador agrega, cambia o quita usuarios con correo */
async function syncAccess(ops) {
  if (myRole !== 'Administrador') return;
  const email0 = me.email.toLowerCase();
  for (const o of ops.filter(x => x.key === 'users')) {
    const before = o.prev ? JSON.parse(o.prev) : null, after = o.t === 'set' ? o.data : null;
    const oldEmail = (before && before.email || '').toLowerCase().trim(), newEmail = (after && after.email || '').toLowerCase().trim();
    try {
      if (oldEmail && oldEmail !== newEmail && oldEmail !== email0) {
        await deleteDoc(doc(db, 'invites', oldEmail)).catch(() => {});
        const ms = await getDocs(query(collection(db, 'clinics', cid, 'members'), where('email', '==', oldEmail)));
        for (const m of ms.docs) await deleteDoc(m.ref);
      }
      if (newEmail && newEmail !== email0) {
        await setDoc(doc(db, 'invites', newEmail), { clinicId: cid, role: after.role, clinical: clinicalOf(after), name: after.name || '', invitedBy: email0, at: new Date().toISOString() });
        const ms = await getDocs(query(collection(db, 'clinics', cid, 'members'), where('email', '==', newEmail)));
        for (const m of ms.docs) if (m.data().role !== after.role || (m.data().clinical === true) !== clinicalOf(after)) await updateDoc(m.ref, { role: after.role, clinical: clinicalOf(after) });
      }
    } catch (e) { console.warn('access sync', e); window.C360.toast('No se pudo actualizar el acceso de ' + (newEmail || oldEmail)); }
  }
}

window.C360_onSave = D => {
  if (!booted) return;
  ensureSelf(D);
  if (D.clinic && D.clinic.mode) setMode(D.clinic.mode);
  const ops = diffOps(D);
  commitOps(ops).catch(e => { console.error(e); window.C360.toast('No se guardó en la nube: ' + errMsg(e)); });
  if (ops.some(o => o.key === 'users')) syncAccess(ops);
  if (ops.some(o => ['appts', 'staff', 'services', 'blocks'].includes(o.key) || (o.path || '').startsWith('meta/'))) schedulePublish();
};

/* El Administrador crea la cuenta de una persona del personal sin cerrar su propia sesión */
let auth2 = null;
window.C360_createAccount = async ({ name, email, role, password, sendReset, perms }) => {
  const clinical = clinicalOf({ role, perms });
  if (myRole !== 'Administrador') throw new Error('Solo el Administrador puede crear cuentas.');
  email = String(email || '').trim().toLowerCase();
  if (!auth2) auth2 = initializeAuth(initializeApp(firebaseConfig, 'clinic360-admin'), { persistence: inMemoryPersistence });
  const pw = password || (newId() + newId() + 'A9!');
  let newUid = null, existed = false;
  try {
    const c = await createUserWithEmailAndPassword(auth2, email, pw);
    newUid = c.user.uid; await updateProfile(c.user, { displayName: name }).catch(() => {});
    await signOut(auth2).catch(() => {});
  } catch (e) {
    if (e.code !== 'auth/email-already-in-use') throw new Error(errMsg(e));
    existed = true;
  }
  if (newUid) {
    await setDoc(doc(db, 'clinics', cid, 'members', newUid), { role, clinical, email, name, createdBy: me.email.toLowerCase(), joinedAt: new Date().toISOString() });
    await setDoc(doc(db, 'userIndex', newUid), { clinicId: cid });
  }
  await setDoc(doc(db, 'invites', email), { clinicId: cid, role, clinical, name, invitedBy: me.email.toLowerCase(), at: new Date().toISOString() });
  let mailed = false;
  if (sendReset || !password) { try { await sendPasswordResetEmail(auth, email); mailed = true; } catch (e) { console.warn(e); } }
  return { existed, mailed };
};
window.C360_resetPassword = async email => { await sendPasswordResetEmail(auth, String(email).trim()); };

window.C360_logout = async () => { unsubs.forEach(u => u()); unsubs = []; try { await signOut(auth); } catch (e) {} location.hash = ''; location.reload(); };

/* ---------- citas en línea: disponibilidad pública y reservas ---------- */
const pad2 = n => String(n).padStart(2, '0');
const dStr = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const todayStr = () => dStr(new Date());
const addDaysStr = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return dStr(d); };
let lastPub = '', pubTimer = null;
function publicDoc(D) {
  const T = todayStr(), bk = D.clinic.booking || {}, days = Math.min(90, +bk.days || 30), lim = addDaysStr(T, days);
  const modes = D.clinic.modes || ['dental', 'medical'];
  const tl = (area, k) => (((D.templates || {})[area] || {})[k] || {}).label || '';
  return {
    name: D.clinic.name || '', logo: /^data:image\//.test(D.clinic.logo || '') ? D.clinic.logo : '', phone: D.clinic.phone || '', whatsapp: D.clinic.whatsapp || '', address: D.clinic.address || '', modes,
    bookingEnabled: bk.enabled !== false && !((D.clinic.offMods || []).includes('citas')),
    booking: { days, step: +bk.step || 30, notice: +bk.notice || 0, message: bk.message || '', hours: bk.hours || null },
    staff: (D.staff || []).filter(x => x.active !== false && (x.role === 'Médico' || x.role === 'Odontólogo') && modes.includes(x.area) && x.online !== false)
      .map(x => ({ id: x.id, name: x.name, area: x.area, spec: tl(x.area, x.specialty), days: x.days || [], start: x.start, end: x.end, color: x.color || '' })),
    services: (D.services || []).filter(v => modes.includes(v.area) && v.online !== false).map(v => ({ id: v.id, name: v.name, area: v.area, duration: +v.duration || 30, price: +v.price || 0 })),
    busy: (D.appts || []).filter(a => a.date >= T && a.date <= lim && a.status !== 'cancelada' && a.status !== 'ausente').map(a => ({ s: a.staffId, d: a.date, t: a.time, m: +a.duration || 30 })),
    blocks: (D.blocks || []).filter(b => b.to >= T).map(b => ({ staffId: b.staffId || '', from: b.from, to: b.to }))
  };
}
function publishNow(D) {
  const p = publicDoc(D || window.C360.getDB()), j = J(p);
  if (j === lastPub) return Promise.resolve();
  lastPub = j;
  return setDoc(doc(db, 'public', cid), { ...p, updatedAt: new Date().toISOString() }).catch(e => { lastPub = ''; console.warn('public', e); });
}
function schedulePublish() { clearTimeout(pubTimer); pubTimer = setTimeout(() => { if (booted) publishNow(); }, 1200); }

async function processBookings(docs) {
  const D = window.C360.getDB(); let n = 0; const done = [];
  for (const d of docs) {
    const b = d.data(), apptId = 'bk_' + d.id;
    if (!D.appts.some(a => a.id === apptId)) {
      const dig = String(b.phone || '').replace(/\D/g, '');
      let p = dig.length >= 8 && D.patients.find(x => String(x.phone || '').replace(/\D/g, '').slice(-8) === dig.slice(-8));
      if (!p) {
        const pid = 'pb_' + (dig.slice(-8) || d.id);
        p = D.patients.find(x => x.id === pid);
        if (!p) { p = { id: pid, name: b.name, phone: b.phone, email: b.email || '', sex: '', dob: '', doc: '', address: '', emName: '', emPhone: '', allergies: '', history: '', meds: '', notes: 'Registrado al reservar en línea', photo: '', createdAt: todayStr() }; D.patients.push(p); }
      }
      const sv = (D.services || []).find(v => v.id === b.serviceId);
      D.appts.push({ id: apptId, patientId: p.id, staffId: b.staffId, date: b.date, time: b.time, duration: +b.duration || 30, serviceId: b.serviceId || '', reason: sv ? sv.name : (b.reason || 'Consulta'), status: 'pendiente', notes: 'Reservada en línea' + (b.reason ? ': ' + b.reason : ''), reminders: {}, createdAt: todayStr(), online: true });
      D.log.unshift({ id: newId(), at: new Date().toISOString(), user: 'Citas en línea', text: `Cita reservada en línea: ${b.name}, ${b.date} ${b.time}` });
      n++;
    }
    done.push(d);
  }
  if (n) { window.C360_onSave(D); scheduleRender(); window.C360.toast(n === 1 ? 'Nueva cita reservada en línea' : n + ' citas reservadas en línea'); }
  await publishNow(D);   // primero se publica el horario ocupado, luego se libera el candado
  for (const d of done) {
    try { await updateDoc(d.ref, { status: 'procesada' }); if (d.data().slotId) await deleteDoc(doc(db, 'public', cid, 'slots', d.data().slotId)); }
    catch (e) { console.warn('booking', e); }
  }
}
function watchBookings() {
  unsubs.push(onSnapshot(query(collection(db, 'public', cid, 'bookings'), where('status', '==', 'nueva')),
    s => { if (!s.empty) processBookings(s.docs); }, e => console.warn('bookings', e)));
}
window.C360_bookingLink = () => cid ? new URL('reservar.html?c=' + cid, location.href).href : '';

/* ---------- sincronización en tiempo real ---------- */
function emptyDB() { const D = { clinic: {}, roles: {}, templates: {}, odo: {}, currentUser: '' }; for (const k of ARR) D[k] = []; return D; }
const live = () => booted ? window.C360.getDB() : staging;

function applyArr(k, snap) {
  const D = live(); const byId = new Map((D[k] || []).map(x => [x.id, x])); const next = [], m = new Map();
  for (const d of snap.docs) {
    const v = d.data(); if (!v.id) v.id = d.id; m.set(v.id, J(v));
    const ex = byId.get(v.id);
    if (ex) { for (const key of Object.keys(ex)) if (!(key in v)) delete ex[key]; Object.assign(ex, v); next.push(ex); } else next.push(v);
  }
  const s = SORT_DESC[k]; if (s) next.sort((a, b) => String(b[s] || '').localeCompare(String(a[s] || '')));
  D[k] = next; synced[k] = m;
}
function applyOdo(snap) { const D = live(); const o = {}, m = new Map(); for (const d of snap.docs) { o[d.id] = d.data().t || {}; m.set(d.id, J(o[d.id])); } D.odo = o; synced.odo = m; }
function applyMeta(snap) {
  const D = live(); const m = synced.meta || new Map();
  for (const d of snap.docs) {
    const v = d.data().v; if (!META.includes(d.id) || v == null) continue; m.set(d.id, J(v));
    if (d.id === 'clinic') { const mode = getMode(); v.mode = (mode && (v.modes || []).includes(mode)) ? mode : (v.modes || ['dental'])[0]; }
    D[d.id] = v;
  }
  synced.meta = m;
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const busy = $('#modal').innerHTML || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && document.activeElement.closest('main'));
    if (busy) { scheduleRender(); return; }
    ensureSelf(window.C360.getDB()); window.C360.render(); refreshStatus(); schedulePublish();
  }, busy0() ? 1500 : 250);
}
const busy0 = () => !!$('#modal').innerHTML;

async function startSync() {
  staging = emptyDB(); booted = false;
  const cols = ARR.filter(k => !(CLINICAL.includes(k) && restricted()));
  const pending = new Set([...cols, 'meta', ...(restricted() ? [] : ['odo'])]);
  const total = pending.size;
  loadingScreen('Cargando datos de la clínica…');
  const done = k => { if (!pending.has(k)) return; pending.delete(k); loadProgress('Cargando datos de la clínica…', Math.round((total - pending.size) / total * 100)); if (!pending.size && !booted) boot(); };
  const onErr = k => e => { console.warn('snapshot', k, e); done(k); if (booted && e.code === 'permission-denied') window.C360.toast('Acceso denegado a ' + k); };
  for (const k of cols) unsubs.push(onSnapshot(collection(db, 'clinics', cid, k), s => { applyArr(k, s); done(k); if (booted) scheduleRender(); }, onErr(k)));
  unsubs.push(onSnapshot(collection(db, 'clinics', cid, 'meta'), s => { applyMeta(s); done('meta'); if (booted) scheduleRender(); }, onErr('meta')));
  if (!restricted()) unsubs.push(onSnapshot(collection(db, 'clinics', cid, 'odo'), s => { applyOdo(s); done('odo'); if (booted) scheduleRender(); }, onErr('odo')));
}

function boot() {
  const D = staging;
  if (!D.clinic || !D.clinic.name) { const s = window.C360.seed(); for (const k of META) if ((!D[k] || !Object.keys(D[k]).length) && s[k]) D[k] = s[k]; }
  if (!D.clinic.modes) D.clinic.modes = ['dental', 'medical'];
  if (!D.clinic.mode) D.clinic.mode = getMode() && D.clinic.modes.includes(getMode()) ? getMode() : D.clinic.modes[0];
  if (!D.log) D.log = [];
  ensureSelf(D);
  window.C360.setDB(D); booted = true; staging = null;
  closeScreen(); window.C360.start(); refreshStatus();
  watchBookings(); setTimeout(() => publishNow(), 1500);
}

/* ---------- flujo de acceso ---------- */
getRedirectResult(auth).catch(e => { if (!me) loginScreen('login', msgBox(errMsg(e))); });
onAuthStateChanged(auth, async user => {
  if (!user) { me = null; loginScreen(); return; }
  if (me && me.uid === user.uid && booted) return;
  me = user; loadingScreen('Verificando acceso…');
  try {
    const email = user.email.toLowerCase();
    let clinicId = null;
    const idx = await getDoc(doc(db, 'userIndex', user.uid));
    if (idx.exists()) {
      clinicId = idx.data().clinicId;
      const m = await getDoc(doc(db, 'clinics', clinicId, 'members', user.uid)).catch(() => null);
      if (m && m.exists()) { myRole = m.data().role; myClinical = m.data().clinical === true; } else clinicId = null;
    }
    if (!clinicId) {
      const inv = await getDoc(doc(db, 'invites', email)).catch(() => null);
      if (inv && inv.exists()) {
        clinicId = inv.data().clinicId; myRole = inv.data().role; myClinical = inv.data().clinical === true;
        await setDoc(doc(db, 'clinics', clinicId, 'members', user.uid), { role: myRole, clinical: myClinical, email, name: user.displayName || inv.data().name || email, joinedAt: new Date().toISOString() });
        await setDoc(doc(db, 'userIndex', user.uid), { clinicId });
      }
    }
    if (!clinicId) { setupScreen(); return; }
    cid = clinicId; await startSync();
  } catch (e) { console.error(e); errorScreen(e); }
});

/**
 * js/app.js
 * سامانه بعثت — منطق اپ (فاز ۱ بازطراحی‌شده به سبک اپ، شبیه IronLog)
 * فعلاً احراز هویت نمایشی (Demo) است؛ در فاز اتصال Firebase واقعی،
 * فقط تابع‌های doLogin/doLogout با Firebase Auth جایگزین می‌شوند،
 * ساختار DOM/ناوبری بدون تغییر باقی می‌ماند.
 */

const DATA_URL = 'basat-data.json';
let DB = null;

/* کلیدهای localStorage — در فاز ۷ با Collectionهای Firestore جایگزین می‌شوند:
   REG_USERS_KEY -> users/students ,  OVERRIDES_KEY -> students (فیلدهای پروفایل) ,
   ENROLL_REQ_KEY -> enrollments */
const REG_USERS_KEY = 'basat_registered_users';
const OVERRIDES_KEY = 'basat_profile_overrides';
const ENROLL_REQ_KEY = 'basat_enroll_requests';
/* کلیدهای جدید فاز ۳ (در فاز ۷ با Collectionهای Firestore جایگزین می‌شوند):
   ATTEND_KEY -> attendance ,  CLASS_ANN_KEY -> announcements (scope:class) ,  CERT_KEY -> certificates */
const ATTEND_KEY = 'basat_attendance';
const CLASS_ANN_KEY = 'basat_class_announcements';
const CERT_KEY = 'basat_certificates';
/* کلیدهای جدید فاز ۴ — پنل مدیر (در فاز ۷ با Collectionهای Firestore جایگزین می‌شوند):
   ADMIN_CLASSES_KEY/ADMIN_PRODUCTS_KEY/ADMIN_ANN_KEY/ADMIN_CATEGORIES_KEY -> هرکدام یک "overlay"
   {added:[], edited:{id:patch}, deletedIds:[]} روی داده‌ی پایه‌ی basat-data.json */
const ADMIN_CLASSES_KEY = 'basat_admin_classes';
const ADMIN_PRODUCTS_KEY = 'basat_admin_products';
const ADMIN_ANN_KEY = 'basat_admin_announcements';
const ADMIN_CATEGORIES_KEY = 'basat_admin_categories';

const state = {
  loginMode: 'student', // student | coach | admin
  session: null,        // { role, name, nationalId, phone, enrolledClassIds, pendingClassIds, birthDate, grade, address, profileComplete }
  activeTab: 'home',
  pendingEnrollClassId: null, // اگر کاربر خواست ثبت‌نام کند ولی پروفایل ناقص بود، اینجا نگه می‌داریم
  enrollDraft: null,          // { classId, receiptBase64, fileName }
};

/* ---------- کمکی‌های ذخیره‌سازی محلی (شبیه‌سازی دیتابیس — فاز ۲) ---------- */
function loadJSON(key, fallback){
  try{ const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
  catch(e){ return fallback; }
}
function saveJSON(key, val){ localStorage.setItem(key, JSON.stringify(val)); }

function getRegisteredUsers(){ return loadJSON(REG_USERS_KEY, []); }
function saveRegisteredUsers(list){ saveJSON(REG_USERS_KEY, list); }
function getOverrides(){ return loadJSON(OVERRIDES_KEY, {}); }
function saveOverrides(obj){ saveJSON(OVERRIDES_KEY, obj); }
function getEnrollRequests(){ return loadJSON(ENROLL_REQ_KEY, []); }
function saveEnrollRequests(list){ saveJSON(ENROLL_REQ_KEY, list); }
function getAttendance(){ return loadJSON(ATTEND_KEY, {}); }
function saveAttendance(v){ saveJSON(ATTEND_KEY, v); }
function getClassAnnouncements(){ return loadJSON(CLASS_ANN_KEY, []); }
function saveClassAnnouncements(v){ saveJSON(CLASS_ANN_KEY, v); }
function getCertificates(){ return loadJSON(CERT_KEY, []); }
function saveCertificates(v){ saveJSON(CERT_KEY, v); }

/* ---------- Overlay عمومی برای داده‌های مدیریت‌شده توسط مدیر (فاز ۴) ---------- */
function getOverlayStore(key){ return loadJSON(key, { added: [], edited: {}, deletedIds: [] }); }
function saveOverlayStore(key, val){ saveJSON(key, val); }
/* داده‌ی مؤثر = (پایه‌ی JSON منهای حذف‌شده‌ها + patchهای ویرایش) بعلاوه‌ی موارد جدید (جدیدترین اول) */
function applyOverlay(base, key){
  const o = getOverlayStore(key);
  const kept = base.filter(it => !o.deletedIds.includes(it.id))
    .map(it => o.edited[it.id] ? { ...it, ...o.edited[it.id] } : it);
  return o.added.slice().reverse().concat(kept);
}
function addOverlayItem(key, obj){ const o = getOverlayStore(key); o.added.push(obj); saveOverlayStore(key, o); }
function editOverlayItem(key, id, patch){
  const o = getOverlayStore(key);
  const addedIdx = o.added.findIndex(a => a.id === id);
  if(addedIdx > -1){ o.added[addedIdx] = { ...o.added[addedIdx], ...patch }; }
  else { o.edited[id] = { ...(o.edited[id] || {}), ...patch }; }
  saveOverlayStore(key, o);
}
function deleteOverlayItem(key, id){
  const o = getOverlayStore(key);
  o.added = o.added.filter(a => a.id !== id);
  delete o.edited[id];
  if(!o.deletedIds.includes(id)) o.deletedIds.push(id);
  saveOverlayStore(key, o);
}

function effectiveClasses(){ return applyOverlay(DB.classes, ADMIN_CLASSES_KEY); }
function effectiveProducts(){ return applyOverlay(DB.products, ADMIN_PRODUCTS_KEY); }
function effectiveAnnouncementsBase(){ return applyOverlay(DB.announcements, ADMIN_ANN_KEY); }
function effectiveCategories(){ return applyOverlay(DB.categories, ADMIN_CATEGORIES_KEY); }

/* ---------- توست ---------- */
/* ---------- حالت خالی ---------- */
function emptyStateHTML(text){
  return `<div class="empty-state">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 8v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><path d="M3 8l2.45-4.9A2 2 0 0 1 7.24 2h9.52a2 2 0 0 1 1.79 1.1L21 8"/><path d="M3 8h18"/><path d="M12 12v4M10 14h4"/></svg>
    <p>${text}</p>
  </div>`;
}

/* ---------- انیمیشن شمارش اعداد آماری ---------- */
function animateStatCards(wrap){
  if(!wrap) return;
  wrap.querySelectorAll('.stat-val').forEach(el => {
    const target = faToEn(el.textContent).replace(/[^\d]/g,'');
    const num = parseInt(target, 10);
    if(isNaN(num)){ return; }
    let cur = 0;
    const steps = Math.min(24, Math.max(8, num));
    const inc = num / steps || 1;
    el.textContent = toFa(0);
    const timer = setInterval(() => {
      cur += inc;
      if(cur >= num){ el.textContent = toFa(num); clearInterval(timer); }
      else{ el.textContent = toFa(Math.round(cur)); }
    }, 420 / steps);
  });
}

let toastTimer = null;
const TOAST_ICONS = {
  success:'<svg class="toast-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>',
  error:'<svg class="toast-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
  info:'<svg class="toast-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg>'
};
function showToast(msg, type){
  type = type || 'info';
  const el = document.getElementById('toast');
  el.innerHTML = (TOAST_ICONS[type] || TOAST_ICONS.info) + `<span>${msg}</span>`;
  el.className = 'show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

/* ---------- تقویم شمسی (الگوریتم استاندارد میلادی→شمسی) ---------- */
function gregorianToJalali(gy, gm, gd){
  const g_d_m = [0,31,59,90,120,151,181,212,243,273,304,334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  const jm = (days < 186) ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
  return { jy, jm, jd };
}
function todayJalali(){
  const t = new Date();
  return gregorianToJalali(t.getFullYear(), t.getMonth() + 1, t.getDate());
}
const jalaliMonths = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];

const faDigits = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹'];
function toFa(s){ return String(s).replace(/[0-9]/g, d => faDigits[d]); }
function fmtPrice(n){ return toFa(n.toLocaleString('en-US')) + ' تومان'; }
function faToEn(s){
  return String(s).replace(/[۰-۹]/g, d => faDigits.indexOf(d));
}
/* تبدیل رشته تاریخ شمسی ذخیره‌شده (مثل «۱۴۰۴/۰۵/۱۰») به {jy,jm,jd} برای مقایسه/فیلتر بازه‌ی زمانی گزارش‌ها */
function parseJalaliDateStr(str){
  if(!str) return null;
  const parts = faToEn(str).split('/').map(n => parseInt(n, 10));
  if(parts.length !== 3 || parts.some(isNaN)) return null;
  return { jy: parts[0], jm: parts[1], jd: parts[2] };
}
/* عدد ترتیبی تقریبی برای مقایسه‌ی دو تاریخ شمسی (کافی برای فیلتر بازه‌های گزارش) */
function jalaliOrdinal(j){ return j.jy * 400 + (j.jm - 1) * 31 + j.jd; }
function matchesReportPeriod(dateStr, period){
  if(period === 'all') return true;
  const j = parseJalaliDateStr(dateStr);
  if(!j) return false;
  const today = todayJalali();
  if(period === 'daily') return j.jy === today.jy && j.jm === today.jm && j.jd === today.jd;
  if(period === 'monthly') return j.jy === today.jy && j.jm === today.jm;
  if(period === 'yearly') return j.jy === today.jy;
  if(period === 'weekly') return (jalaliOrdinal(today) - jalaliOrdinal(j)) >= 0 && (jalaliOrdinal(today) - jalaliOrdinal(j)) <= 7;
  return true;
}

/* ---------- بارگذاری داده ---------- */
async function loadData(){
  const res = await fetch(DATA_URL, { cache: 'no-store' });
  if(!res.ok) throw new Error('خطا در بارگذاری داده');
  DB = await res.json();
}

/* ---------- سشن (نمایشی — بعداً با Firebase Auth جایگزین می‌شود) ---------- */
function saveSession(session){
  state.session = session;
  localStorage.setItem('basat_session', JSON.stringify(session));
}
function readSession(){
  try{
    const raw = localStorage.getItem('basat_session');
    return raw ? JSON.parse(raw) : null;
  }catch(e){ return null; }
}
function clearSession(){
  state.session = null;
  localStorage.removeItem('basat_session');
}

/* ---------- ورود ---------- */
const roleLabel = { student: 'دانش‌آموز / والدین', coach: 'مربی', admin: 'مدیر' };

function setupLoginModeSwitch(){
  document.querySelectorAll('.login-switch button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.login-switch button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.loginMode = btn.dataset.mode;
      document.getElementById('loginTitle').textContent = 'ورود ' + roleLabel[state.loginMode];
      document.getElementById('loginError').classList.add('hidden');
      document.getElementById('goRegisterBtn').classList.toggle('hidden', state.loginMode !== 'student');
    });
  });
}

/* پیدا کردن کاربر بین دموی JSON و کاربران ثبت‌نامی جدید (فقط نقش دانش‌آموز/والدین قابل ثبت‌نام اولیه است) */
function findUser(role, nationalId, phone){
  const demo = DB.demoUsers[role];
  if(demo && demo.nationalId === nationalId && demo.phone === phone){
    return { nationalId: demo.nationalId, phone: demo.phone, name: demo.name, enrolledClassIds: demo.enrolledClassIds || [] };
  }
  if(role === 'student'){
    const found = getRegisteredUsers().find(u => u.nationalId === nationalId && u.phone === phone);
    if(found) return found;
  }
  return null;
}

/* ساخت آبجکت کامل سشن با ادغام فیلدهای پروفایل (Overrides) */
function buildSession(role, baseUser){
  const ov = getOverrides()[baseUser.nationalId] || {};
  return {
    role,
    name: baseUser.name,
    nationalId: baseUser.nationalId,
    phone: baseUser.phone,
    enrolledClassIds: [...(baseUser.enrolledClassIds || []), ...(ov.enrolledClassIdsExtra || [])],
    pendingClassIds: ov.pendingClassIds || [],
    birthDate: ov.birthDate || null,
    grade: ov.grade || null,
    address: ov.address || null,
    profileComplete: !!ov.profileComplete,
  };
}

function setupLoginForm(){
  document.getElementById('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const nationalId = document.getElementById('loginNationalId').value.trim();
    const phone = document.getElementById('loginPhone').value.trim();
    const errEl = document.getElementById('loginError');

    const user = findUser(state.loginMode, nationalId, phone);
    if(user){
      saveSession(buildSession(state.loginMode, user));
      errEl.classList.add('hidden');
      enterApp();
    } else {
      errEl.textContent = state.loginMode === 'student'
        ? 'کد ملی یا شماره تماس اشتباه است. اگر حساب ندارید، ثبت‌نام اولیه کنید.'
        : 'کد ملی یا شماره تماس اشتباه است.';
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('demoFillBtn').addEventListener('click', () => {
    const demo = DB.demoUsers[state.loginMode];
    document.getElementById('loginNationalId').value = demo.nationalId;
    document.getElementById('loginPhone').value = demo.phone;
  });

  document.getElementById('goRegisterBtn').addEventListener('click', showRegisterScreen);
  document.getElementById('backToLoginBtn').addEventListener('click', showLoginScreen);
}

/* ---------- اعتبارسنجی ---------- */
function isValidNationalId(v){ return /^[0-9]{10}$/.test(v); }
function isValidPhone(v){ return /^09[0-9]{9}$/.test(v); }

function isNationalIdTaken(id){
  return Object.values(DB.demoUsers).some(u => u.nationalId === id) ||
    getRegisteredUsers().some(u => u.nationalId === id);
}
function isPhoneTaken(phone){
  return Object.values(DB.demoUsers).some(u => u.phone === phone) ||
    getRegisteredUsers().some(u => u.phone === phone);
}

/* ---------- ثبت‌نام اولیه (فاز ۲) ---------- */
function setupRegisterForm(){
  const nameEl = document.getElementById('regName');
  const nidEl = document.getElementById('regNationalId');
  const phoneEl = document.getElementById('regPhone');

  nameEl.addEventListener('input', () => {
    const hint = document.getElementById('regNameHint');
    if(nameEl.value && nameEl.value.trim().length < 3){
      hint.textContent = 'نام باید حداقل ۳ حرف باشد.'; hint.classList.add('err'); nameEl.classList.add('invalid'); nameEl.classList.remove('valid');
    } else { hint.textContent = ''; hint.classList.remove('err'); nameEl.classList.remove('invalid'); nameEl.classList.toggle('valid', !!nameEl.value); }
  });
  nidEl.addEventListener('input', () => {
    const hint = document.getElementById('regNationalIdHint');
    if(nidEl.value && !isValidNationalId(nidEl.value)){
      hint.textContent = 'کد ملی باید دقیقاً ۱۰ رقم باشد.'; hint.classList.add('err'); nidEl.classList.add('invalid'); nidEl.classList.remove('valid');
    } else { hint.textContent = ''; hint.classList.remove('err'); nidEl.classList.remove('invalid'); nidEl.classList.toggle('valid', !!nidEl.value); }
  });
  phoneEl.addEventListener('input', () => {
    const hint = document.getElementById('regPhoneHint');
    if(phoneEl.value && !isValidPhone(phoneEl.value)){
      hint.textContent = 'شماره باید ۱۱ رقم و با ۰۹ شروع شود.'; hint.classList.add('err'); phoneEl.classList.add('invalid'); phoneEl.classList.remove('valid');
    } else { hint.textContent = ''; hint.classList.remove('err'); phoneEl.classList.remove('invalid'); phoneEl.classList.toggle('valid', !!phoneEl.value); }
  });

  document.getElementById('registerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = document.getElementById('registerError');
    const name = nameEl.value.trim();
    const nationalId = nidEl.value.trim();
    const phone = phoneEl.value.trim();

    if(name.length < 3){ return showRegisterError('نام و نام‌خانوادگی را کامل وارد کنید.'); }
    if(!isValidNationalId(nationalId)){ return showRegisterError('کد ملی معتبر نیست (۱۰ رقم).'); }
    if(!isValidPhone(phone)){ return showRegisterError('شماره تماس معتبر نیست.'); }
    if(isNationalIdTaken(nationalId)){ return showRegisterError('این کد ملی قبلاً در سامانه ثبت شده — از صفحه ورود استفاده کنید.'); }
    if(isPhoneTaken(phone)){ return showRegisterError('این شماره تماس قبلاً در سامانه ثبت شده — از صفحه ورود استفاده کنید.'); }

    const newUser = { nationalId, phone, name, enrolledClassIds: [] };
    const list = getRegisteredUsers();
    list.push(newUser);
    saveRegisteredUsers(list);

    errEl.classList.add('hidden');
    saveSession(buildSession('student', newUser));
    state.loginMode = 'student';
    showToast('حساب شما با موفقیت ساخته شد. لطفاً پروفایل را تکمیل کنید.', 'success');
    enterApp();
    switchTab('profile');
  });

  function showRegisterError(msg){
    const errEl = document.getElementById('registerError');
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  }
}

function showLoginScreen(){
  document.getElementById('registerScreen').classList.add('hidden');
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('goRegisterBtn').classList.toggle('hidden', state.loginMode !== 'student');
}

function showRegisterScreen(){
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('registerScreen').classList.remove('hidden');
  document.getElementById('registerError').classList.add('hidden');
  document.getElementById('registerForm').reset();
}

function enterApp(){
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  document.getElementById('sessionName').textContent = state.session.name;
  document.getElementById('sessionRole').textContent = roleLabel[state.session.role];
  applyRoleVisibility();
  renderHome();
  renderClasses();
  renderAnnouncements();
  renderProfile();
  renderCoachPanel();
  if(state.session.role === 'admin'){ adminState.section = 'dashboard'; renderAdminSection(); }
  switchTab('home');
}

function applyRoleVisibility(){
  const role = state.session.role;
  document.querySelectorAll('[data-role-only]').forEach(el => {
    const allowed = el.dataset.roleOnly.split(',');
    el.classList.toggle('hidden', !allowed.includes(role));
  });
}

/* ---------- ناوبری پایین (Bottom Nav) ---------- */
function switchTab(tab){
  state.activeTab = tab;
  document.querySelectorAll('.tab-page').forEach(p => p.classList.add('hidden'));
  document.getElementById('tab-' + tab).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
  const activeBtn = document.querySelector(`.nav-btn[data-tab="${tab}"]`);
  if(activeBtn) activeBtn.classList.add('active');
  moveNavIndicator(activeBtn);
}

function moveNavIndicator(btn){
  const indicator = document.getElementById('navIndicator');
  if(!btn || !indicator) return;
  indicator.style.opacity = '1';
  indicator.style.width = btn.offsetWidth + 'px';
  indicator.style.transform = `translateX(${btn.offsetLeft}px)`;
  indicator.classList.add('pulse');
  clearTimeout(moveNavIndicator._t);
  moveNavIndicator._t = setTimeout(() => indicator.classList.remove('pulse'), 380);
}

function setupBottomNav(){
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  window.addEventListener('resize', () => {
    const activeBtn = document.querySelector('.nav-btn.active');
    moveNavIndicator(activeBtn);
  });
}

/* ---------- صفحه خانه ---------- */
function renderHome(){
  const wrap = document.getElementById('homeStats');
  const role = state.session.role;

  if(role === 'admin'){
    const pendingReqCount = getEnrollRequests().filter(r => r.status === 'pending').length;
    wrap.innerHTML = `
      <div class="stat-card"><div class="stat-val">${toFa(effectiveClasses().length)}</div><div class="stat-lbl">کلاس فعال</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(pendingReqCount)}</div><div class="stat-lbl">در انتظار تأیید</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(DB.coaches.length)}</div><div class="stat-lbl">مربی</div></div>
    `;
  } else if(role === 'coach'){
    const myClasses = effectiveClasses().filter(c => c.coachName === state.session.name);
    wrap.innerHTML = `
      <div class="stat-card"><div class="stat-val">${toFa(myClasses.length)}</div><div class="stat-lbl">کلاس من</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(myClasses.reduce((s,c)=>s+c.enrolledCount,0))}</div><div class="stat-lbl">دانش‌آموز</div></div>
    `;
  } else {
    const enrolledIds = state.session.enrolledClassIds || [];
    const pendingIds = state.session.pendingClassIds || [];
    wrap.innerHTML = `
      <div class="stat-card"><div class="stat-val">${toFa(enrolledIds.length)}</div><div class="stat-lbl">کلاس ثبت‌نامی</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(pendingIds.length)}</div><div class="stat-lbl">در انتظار بررسی</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(effectiveAnnouncementsBase().length)}</div><div class="stat-lbl">اطلاعیه جدید</div></div>
    `;
  }

  const annWrap = document.getElementById('homeAnnouncements');
  const recentAnn = allAnnouncements().slice(0,2);
  annWrap.innerHTML = recentAnn.length ? recentAnn.map(a => `
    <div class="glass-card">
      <div class="card-badge">${announcementLabel(a.category)}</div>
      <h3>${a.title}</h3>
      <p class="muted">${a.summary}</p>
      <div class="card-meta">${a.date}</div>
    </div>
  `).join('') : emptyStateHTML('هنوز اطلاعیه‌ای ثبت نشده است.');

  animateStatCards(wrap);
}

/* اطلاعیه‌های سراسری (JSON) + اطلاعیه‌های کلاسی که مربی‌ها ثبت کرده‌اند (فاز ۳)، جدیدترین اول */
function allAnnouncements(){
  return [...getClassAnnouncements().slice().reverse(), ...effectiveAnnouncementsBase()];
}

function announcementLabel(cat){
  const labels = { general:'عمومی', classes:'کلاس‌ها', competitions:'مسابقات', events:'رویدادها', parents:'والدین', urgent:'فوری' };
  return labels[cat] || cat;
}

/* ---------- صفحه کلاس‌ها ---------- */
function renderClasses(){
  const wrap = document.getElementById('classesList');
  const isStudent = state.session.role === 'student';
  const myEnrolled = isStudent ? (state.session.enrolledClassIds || []) : [];
  const myPending = isStudent ? (state.session.pendingClassIds || []) : [];

  wrap.innerHTML = effectiveClasses().map(c => {
    const enrolled = isStudent && myEnrolled.includes(c.id);
    const pending = isStudent && !enrolled && myPending.includes(c.id);
    let actionHtml = '', rejectedInfo = '';
    if(isStudent){
      if(enrolled){ actionHtml = ''; }
      else if(pending){ actionHtml = ''; }
      else {
        const lastRej = getEnrollRequests()
          .filter(r => r.nationalId === state.session.nationalId && r.classId === c.id && r.status === 'rejected')
          .slice(-1)[0];
        if(lastRej) rejectedInfo = `<div class="card-meta" style="color:#e08b80;">درخواست قبلی رد شد: ${lastRej.rejectReason}</div>`;
        if(c.status === 'full'){ actionHtml = `<button class="enroll-btn" disabled>تکمیل ظرفیت</button>`; }
        else { actionHtml = `<button class="enroll-btn" data-enroll-class="${c.id}">${lastRej ? 'ثبت‌نام مجدد' : 'ثبت‌نام'}</button>`; }
      }
    }
    return `
    <div class="glass-card class-card">
      <div class="card-badge">${categoryTitle(c.categoryId)}</div>
      ${enrolled ? '<span class="card-badge enrolled-badge">ثبت‌نام شده</span>' : ''}
      ${pending ? '<span class="status-badge pending">در انتظار بررسی</span>' : ''}
      <h3>${c.title}</h3>
      <p class="muted">${c.description}</p>
      <div class="card-meta">مربی: ${c.coachName} · ${c.schedule}</div>
      ${rejectedInfo}
      <div class="class-footer">
        <span class="price">${fmtPrice(c.price)}</span>
        <span class="seat-tag ${c.status}">${c.status === 'full' ? 'تکمیل ظرفیت' : `${toFa(c.enrolledCount)}/${toFa(c.capacity)} نفر`}</span>
      </div>
      ${actionHtml ? `<div style="margin-top:10px;">${actionHtml}</div>` : ''}
    </div>
  `;}).join('') || emptyStateHTML('در حال حاضر کلاسی برای نمایش وجود ندارد.');

  wrap.querySelectorAll('[data-enroll-class]').forEach(btn => {
    btn.addEventListener('click', () => openEnrollFlow(btn.dataset.enrollClass));
  });
}
function categoryTitle(id){
  const cat = effectiveCategories().find(c => c.id === id);
  return cat ? cat.title : '';
}

/* ---------- ثبت‌نام در کلاس (فاز ۲) ---------- */
function openEnrollFlow(classId){
  if(!state.session.profileComplete){
    state.pendingEnrollClassId = classId;
    switchTab('profile');
    showToast('برای ثبت‌نام در کلاس، ابتدا پروفایل خود را کامل کنید.');
    return;
  }
  showEnrollScreen(classId);
}

function showEnrollScreen(classId){
  const cls = effectiveClasses().find(c => c.id === classId);
  if(!cls) return;
  state.enrollDraft = { classId, receiptBase64: null, fileName: null };

  document.getElementById('enrollBody').innerHTML = `
    <div class="glass-card">
      <div class="card-badge">${categoryTitle(cls.categoryId)}</div>
      <h3>${cls.title}</h3>
      <p class="muted">${cls.description}</p>
      <div class="card-meta">مربی: ${cls.coachName} · ${cls.schedule}</div>
      <div class="class-footer"><span class="price">${fmtPrice(cls.price)}</span></div>
    </div>
    <div class="sec-title">آپلود رسید پرداخت</div>
    <label class="file-drop" id="receiptDropLabel">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M17 8l-5-5-5 5"></path><path d="M12 3v12"></path></svg>
      <div id="receiptDropText">برای انتخاب تصویر رسید ضربه بزنید</div>
      <input type="file" accept="image/*" id="receiptInput" style="display:none;">
    </label>
    <img id="receiptPreview" class="receipt-preview hidden" alt="رسید پرداخت">
    <button class="btn btn-primary" style="margin-top:16px;" id="submitEnrollBtn" disabled>ارسال درخواست ثبت‌نام</button>
  `;

  const input = document.getElementById('receiptInput');
  input.addEventListener('change', () => {
    const file = input.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.enrollDraft.receiptBase64 = reader.result;
      state.enrollDraft.fileName = file.name;
      document.getElementById('receiptDropText').textContent = file.name;
      const preview = document.getElementById('receiptPreview');
      preview.src = reader.result;
      preview.classList.remove('hidden');
      document.getElementById('submitEnrollBtn').disabled = false;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('submitEnrollBtn').addEventListener('click', submitEnrollment);

  document.getElementById('enrollScreen').classList.remove('hidden');
}

function closeEnrollScreen(){
  document.getElementById('enrollScreen').classList.add('hidden');
  state.enrollDraft = null;
}

function submitEnrollment(){
  const draft = state.enrollDraft;
  if(!draft || !draft.receiptBase64){ showToast('لطفاً ابتدا تصویر رسید را انتخاب کنید.', 'error'); return; }

  const requests = getEnrollRequests();
  requests.push({
    id: 'req_' + Date.now(),
    nationalId: state.session.nationalId,
    classId: draft.classId,
    receiptBase64: draft.receiptBase64,
    fileName: draft.fileName,
    date: formatJalaliDate(todayJalali()),
    status: 'pending',
  });
  saveEnrollRequests(requests);

  const overrides = getOverrides();
  const existing = overrides[state.session.nationalId] || {};
  const pending = new Set(existing.pendingClassIds || []);
  pending.add(draft.classId);
  overrides[state.session.nationalId] = { ...existing, pendingClassIds: Array.from(pending) };
  saveOverrides(overrides);

  state.session.pendingClassIds = Array.from(pending);
  saveSession(state.session);

  closeEnrollScreen();
  showToast('درخواست ثبت‌نام شما ارسال شد و در انتظار بررسی مدیر است.', 'success');
  renderClasses();
  renderHome();
}

function formatJalaliDate(j){ return `${toFa(j.jy)}/${toFa(String(j.jm).padStart(2,'0'))}/${toFa(String(j.jd).padStart(2,'0'))}`; }

function setupEnrollScreen(){
  document.getElementById('enrollCloseBtn').addEventListener('click', closeEnrollScreen);
}

/* ---------- صفحه اطلاعیه‌ها ---------- */
function renderAnnouncements(){
  const wrap = document.getElementById('announcementsList');
  const list = allAnnouncements();
  wrap.innerHTML = list.length ? list.map(a => `
    <div class="glass-card">
      <div class="card-badge">${announcementLabel(a.category)}</div>
      <h3>${a.title}</h3>
      <p class="muted">${a.summary}</p>
      <div class="card-meta">${a.date}</div>
    </div>
  `).join('') : emptyStateHTML('هنوز اطلاعیه‌ای ثبت نشده است.');
}

/* ---------- صفحه پروفایل ---------- */
function renderProfile(){
  document.getElementById('profileName').textContent = state.session.name;
  document.getElementById('profileRole').textContent = roleLabel[state.session.role];
  document.getElementById('profileAvatar').textContent = state.session.name.trim().charAt(0);

  if(state.session.role !== 'student') return;

  const badge = document.getElementById('profileCompleteBadge');
  badge.textContent = state.session.profileComplete ? 'تکمیل شده' : 'تکمیل نشده';
  badge.className = 'profile-complete-badge ' + (state.session.profileComplete ? 'yes' : 'no');

  populateProfileForm();
  renderMyCertificates();
}

/* گواهی‌های شخصی دانش‌آموز (نمایش + دانلود PDF/تصویر) */
function renderMyCertificates(){
  const wrap = document.getElementById('myCertList');
  if(!wrap) return;
  const myCerts = getCertificates().filter(c => c.studentNationalId === state.session.nationalId).slice().reverse();
  if(!myCerts.length){
    wrap.innerHTML = '<p class="muted" style="padding:4px;">هنوز گواهی‌ای برای شما صادر نشده است.</p>';
    return;
  }
  wrap.innerHTML = myCerts.map(c => `
    <div class="verify-result-card ${c.revoked ? 'invalid' : 'valid'}" id="myCert_${c.id}">
      <span class="verify-badge ${c.revoked ? 'invalid' : 'valid'}">${c.revoked ? 'باطل‌شده' : 'معتبر'}</span>
      <h3>${c.className}</h3>
      <div class="card-meta">مربی: ${c.coachName} · تاریخ صدور: ${c.date}</div>
      <div class="card-meta">شناسه یکتای گواهی: ${c.code}</div>
      <img class="verify-qr" src="${qrImageUrl(c.code)}" alt="کد QR گواهی">
      <button type="button" class="btn btn-primary" style="margin-top:10px;" data-download-cert="${c.id}">دانلود گواهی (PDF)</button>
    </div>
  `).join('');

  wrap.querySelectorAll('[data-download-cert]').forEach(btn => {
    btn.addEventListener('click', () => downloadCertificateAsPdf(btn.dataset.downloadCert));
  });
}

function downloadCertificateAsPdf(certId){
  if(typeof html2canvas === 'undefined' || typeof window.jspdf === 'undefined'){
    showToast('کتابخانه PDF بارگذاری نشد. اتصال اینترنت را بررسی کنید.', 'error');
    return;
  }
  const el = document.getElementById('myCert_' + certId);
  if(!el) return;
  showToast('در حال ساخت PDF...');
  html2canvas(el, { backgroundColor: '#0d0d10', scale: 2 }).then(canvas => {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const imgWidth = pageWidth - 40;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 20, 20, imgWidth, imgHeight);
    pdf.save('گواهی-' + certId + '.pdf');
  }).catch(() => showToast('خطا در ساخت PDF.', 'error'));
}

function populateProfileForm(){
  const dayEl = document.getElementById('pfBirthDay');
  const monthEl = document.getElementById('pfBirthMonth');
  const yearEl = document.getElementById('pfBirthYear');
  const gradeEl = document.getElementById('pfGrade');
  const addrEl = document.getElementById('pfAddress');

  if(dayEl.options.length === 0){
    dayEl.innerHTML = '<option value="">روز</option>' +
      Array.from({length:31}, (_,i)=>i+1).map(d => `<option value="${d}">${toFa(d)}</option>`).join('');
    monthEl.innerHTML = '<option value="">ماه</option>' +
      jalaliMonths.map((m,i) => `<option value="${i+1}">${m}</option>`).join('');
    const curJy = todayJalali().jy;
    const years = [];
    for(let y = curJy - 3; y >= curJy - 22; y--) years.push(y);
    yearEl.innerHTML = '<option value="">سال</option>' +
      years.map(y => `<option value="${y}">${toFa(y)}</option>`).join('');
    gradeEl.innerHTML = '<option value="">انتخاب کنید</option>' +
      DB.grades.map(g => `<option value="${g.id}">${g.title}</option>`).join('');
  }

  const bd = state.session.birthDate;
  dayEl.value = bd ? bd.jd : '';
  monthEl.value = bd ? bd.jm : '';
  yearEl.value = bd ? bd.jy : '';
  gradeEl.value = state.session.grade || '';
  addrEl.value = state.session.address || '';
  updateAgeHint();
}

function updateAgeHint(){
  const yearEl = document.getElementById('pfBirthYear');
  const hint = document.getElementById('pfAgeHint');
  const jy = parseInt(yearEl.value, 10);
  if(jy){
    const age = todayJalali().jy - jy;
    hint.textContent = `سن تقریبی: ${toFa(age)} سال`;
  } else {
    hint.textContent = '';
  }
}

function setupProfileForm(){
  document.getElementById('pfBirthYear').addEventListener('change', updateAgeHint);

  document.getElementById('profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const jd = document.getElementById('pfBirthDay').value;
    const jm = document.getElementById('pfBirthMonth').value;
    const jy = document.getElementById('pfBirthYear').value;
    const grade = document.getElementById('pfGrade').value;
    const address = document.getElementById('pfAddress').value.trim();

    if(!jd || !jm || !jy || !grade || !address){
      showToast('لطفاً همه فیلدهای پروفایل را تکمیل کنید.', 'error');
      return;
    }

    const overrides = getOverrides();
    const existing = overrides[state.session.nationalId] || {};
    overrides[state.session.nationalId] = {
      ...existing,
      birthDate: { jy: parseInt(jy,10), jm: parseInt(jm,10), jd: parseInt(jd,10) },
      grade, address,
      profileComplete: true,
    };
    saveOverrides(overrides);

    state.session.birthDate = overrides[state.session.nationalId].birthDate;
    state.session.grade = grade;
    state.session.address = address;
    state.session.profileComplete = true;
    saveSession(state.session);

    showToast('پروفایل با موفقیت ذخیره شد.', 'success');
    renderProfile();

    if(state.pendingEnrollClassId){
      const cid = state.pendingEnrollClassId;
      state.pendingEnrollClassId = null;
      openEnrollFlow(cid);
    }
  });
}

/* ================= پنل مربی (فاز ۳) ================= */

/* کلاس‌های همین مربی */
function getCoachClasses(){
  return effectiveClasses().filter(c => c.coachName === state.session.name);
}

/* دانش‌آموزان یک کلاس (ثبت‌نام‌شده یا در انتظار بررسی) — ترکیب کاربر دموی JSON + کاربران ثبت‌نامی جدید */
function getClassStudents(classId){
  const list = [];
  const overrides = getOverrides();
  const demo = DB.demoUsers.student;
  if(demo){
    const dov = overrides[demo.nationalId] || {};
    const enrolled = (demo.enrolledClassIds || []).includes(classId) || (dov.enrolledClassIdsExtra || []).includes(classId);
    const pending = (dov.pendingClassIds || []).includes(classId);
    if(enrolled || pending) list.push({ nationalId: demo.nationalId, name: demo.name, enrolled, pending });
  }
  getRegisteredUsers().forEach(u => {
    const uov = overrides[u.nationalId] || {};
    const enrolled = (u.enrolledClassIds || []).includes(classId);
    const pending = (uov.pendingClassIds || []).includes(classId);
    if(enrolled || pending) list.push({ nationalId: u.nationalId, name: u.name, enrolled, pending });
  });
  return list;
}

function renderCoachPanel(){
  if(!state.session || state.session.role !== 'coach') return;
  const classes = getCoachClasses();
  const wrap = document.getElementById('coachClassesList');
  wrap.innerHTML = classes.length ? classes.map(c => {
    const students = getClassStudents(c.id);
    const enrolledCount = students.filter(s => s.enrolled).length;
    const pendingCount = students.filter(s => s.pending).length;
    return `
    <div class="glass-card">
      <div class="card-badge">${categoryTitle(c.categoryId)}</div>
      <h3>${c.title}</h3>
      <div class="card-meta">${c.schedule}</div>
      <div class="class-footer">
        <span class="seat-tag">${toFa(enrolledCount)} دانش‌آموز${pendingCount ? ' · ' + toFa(pendingCount) + ' در انتظار' : ''}</span>
        <button class="enroll-btn" data-coach-class="${c.id}">مدیریت کلاس</button>
      </div>
    </div>`;
  }).join('') : '<p class="muted" style="padding:4px;">شما در حال حاضر مربی هیچ کلاسی نیستید.</p>';

  wrap.querySelectorAll('[data-coach-class]').forEach(btn => {
    btn.addEventListener('click', () => openCoachOverlay(btn.dataset.coachClass));
  });

  renderCoachCertList();
}

function renderCoachCertList(){
  const wrap = document.getElementById('coachCertList');
  if(!wrap) return;
  const myClassIds = getCoachClasses().map(c => c.id);
  const certs = getCertificates().filter(ct => myClassIds.includes(ct.classId)).slice().reverse();
  wrap.innerHTML = certs.length ? certs.map(ct => `
    <div class="glass-card">
      <h3 style="margin-bottom:2px;">${ct.studentName}</h3>
      <p class="muted">${ct.className} · ${ct.date}</p>
      <span class="cert-code">کد گواهی: ${ct.code}</span>
    </div>
  `).join('') : '<p class="muted" style="padding:4px;">هنوز گواهی‌ای صادر نشده است.</p>';
}

/* اورلی مدیریت کلاس مربی: حضور و غیاب / اطلاعیه / صدور گواهی */
let coachOverlayState = { classId: null, section: 'attendance' };

function openCoachOverlay(classId){
  coachOverlayState = { classId, section: 'attendance' };
  const cls = effectiveClasses().find(c => c.id === classId);
  if(!cls) return;
  document.getElementById('coachOverlayTitle').textContent = cls.title;
  document.querySelectorAll('#coachMiniTabs button').forEach(b => b.classList.toggle('active', b.dataset.sec === 'attendance'));
  renderCoachOverlayBody();
  document.getElementById('coachOverlay').classList.remove('hidden');
}

function closeCoachOverlay(){
  document.getElementById('coachOverlay').classList.add('hidden');
  coachOverlayState = { classId: null, section: 'attendance' };
}

function renderCoachOverlayBody(){
  const { classId, section } = coachOverlayState;
  const body = document.getElementById('coachOverlayBody');
  if(section === 'attendance') body.innerHTML = attendanceSectionHtml(classId);
  else if(section === 'announcement') body.innerHTML = announcementSectionHtml();
  else body.innerHTML = certificateSectionHtml(classId);
  wireCoachOverlayBody();
}

function attendanceSectionHtml(classId){
  const students = getClassStudents(classId).filter(s => s.enrolled);
  const dateStr = formatJalaliDate(todayJalali());
  const attend = getAttendance();
  const dayData = (attend[classId] && attend[classId][dateStr]) || {};
  const rows = students.map(s => `
    <div class="attend-row">
      <span>${s.name}</span>
      <div class="attend-btns">
        <button type="button" class="attend-btn present ${dayData[s.nationalId] === 'present' ? 'active' : ''}" data-nid="${s.nationalId}" data-status="present">حاضر</button>
        <button type="button" class="attend-btn absent ${dayData[s.nationalId] === 'absent' ? 'active' : ''}" data-nid="${s.nationalId}" data-status="absent">غایب</button>
      </div>
    </div>`).join('');
  return `<div class="sec-title" style="margin-top:0;">حضور و غیاب امروز (${dateStr})</div>` +
    (rows || '<p class="muted">دانش‌آموز ثبت‌نام‌شده‌ای در این کلاس نیست.</p>');
}

function certificateSectionHtml(classId){
  const students = getClassStudents(classId).filter(s => s.enrolled);
  const rows = students.map(s => `
    <div class="glass-card coach-student-row">
      <span>${s.name}</span>
      <button type="button" class="enroll-btn" data-cert-nid="${s.nationalId}">صدور گواهی</button>
    </div>`).join('');
  return `<div class="sec-title" style="margin-top:0;">صدور گواهی حضور</div>` +
    (rows || '<p class="muted">دانش‌آموز ثبت‌نام‌شده‌ای در این کلاس نیست.</p>');
}

function announcementSectionHtml(){
  return `
    <div class="sec-title" style="margin-top:0;">ثبت اطلاعیه برای این کلاس</div>
    <form id="coachAnnForm" novalidate>
      <div class="field">
        <label>عنوان</label>
        <input type="text" id="coachAnnTitle" required>
      </div>
      <div class="field">
        <label>دسته‌بندی</label>
        <select id="coachAnnCategory">
          <option value="classes">کلاس‌ها</option>
          <option value="general">عمومی</option>
          <option value="competitions">مسابقات</option>
          <option value="events">رویدادها</option>
          <option value="parents">والدین</option>
          <option value="urgent">فوری</option>
        </select>
      </div>
      <div class="field">
        <label>متن اطلاعیه</label>
        <textarea id="coachAnnSummary" required></textarea>
      </div>
      <button type="submit" class="btn btn-primary">ثبت اطلاعیه</button>
    </form>
  `;
}

function wireCoachOverlayBody(){
  const { classId, section } = coachOverlayState;
  if(section === 'attendance'){
    document.querySelectorAll('#coachOverlayBody .attend-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.dataset.nid, status = btn.dataset.status;
        const all = getAttendance();
        if(!all[classId]) all[classId] = {};
        const dateStr = formatJalaliDate(todayJalali());
        if(!all[classId][dateStr]) all[classId][dateStr] = {};
        all[classId][dateStr][nid] = status;
        saveAttendance(all);
        renderCoachOverlayBody();
        showToast('وضعیت حضور ثبت شد.', 'success');
      });
    });
  } else if(section === 'certificate'){
    document.querySelectorAll('#coachOverlayBody [data-cert-nid]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.dataset.certNid;
        const student = getClassStudents(classId).find(s => s.nationalId === nid);
        const cls = effectiveClasses().find(c => c.id === classId);
        if(!student || !cls) return;
        const certs = getCertificates();
        certs.push({
          id: 'cert_' + Date.now(),
          classId, className: cls.title,
          studentNationalId: nid, studentName: student.name,
          coachName: state.session.name,
          date: formatJalaliDate(todayJalali()),
          code: 'BST-' + Date.now().toString(36).toUpperCase(),
          revoked: false,
        });
        saveCertificates(certs);
        showToast('گواهی برای ' + student.name + ' صادر شد.', 'success');
        renderCoachCertList();
      });
    });
  } else if(section === 'announcement'){
    document.getElementById('coachAnnForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('coachAnnTitle').value.trim();
      const category = document.getElementById('coachAnnCategory').value;
      const summary = document.getElementById('coachAnnSummary').value.trim();
      if(!title || !summary){ showToast('عنوان و متن اطلاعیه را کامل کنید.', 'error'); return; }
      const cls = effectiveClasses().find(c => c.id === classId);
      const list = getClassAnnouncements();
      list.push({
        id: 'cann_' + Date.now(),
        classId, className: cls ? cls.title : '',
        title, summary, category,
        date: formatJalaliDate(todayJalali()),
        coachName: state.session.name,
      });
      saveClassAnnouncements(list);
      showToast('اطلاعیه ثبت شد.', 'success');
      closeCoachOverlay();
      renderAnnouncements();
      renderHome();
    });
  }
}

function setupCoachOverlay(){
  document.getElementById('coachOverlayCloseBtn').addEventListener('click', closeCoachOverlay);
  document.querySelectorAll('#coachMiniTabs button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#coachMiniTabs button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      coachOverlayState.section = btn.dataset.sec;
      renderCoachOverlayBody();
    });
  });
}

function setupCoachTabLink(){
  const btn = document.getElementById('goCoachTabBtn');
  if(btn) btn.addEventListener('click', () => switchTab('coach'));
}

/* ================= پنل مدیر (فاز ۴) ================= */

let adminState = { section: 'dashboard' };

/* پیدا کردن کاربر پایه (دموی JSON یا ثبت‌نامی جدید) بر اساس کد ملی، برای عملیات تأیید/رد */
function getStudentBaseUser(nationalId){
  const demo = DB.demoUsers.student;
  if(demo && demo.nationalId === nationalId) return { type: 'demo', user: demo };
  const list = getRegisteredUsers();
  const idx = list.findIndex(u => u.nationalId === nationalId);
  if(idx > -1) return { type: 'registered', user: list[idx], idx, list };
  return null;
}

/* افزایش/کاهش ظرفیت پرشده‌ی کلاس، با به‌روزرسانی خودکار وضعیت active/full */
function adjustClassEnrolledCount(classId, delta){
  const cls = effectiveClasses().find(c => c.id === classId);
  if(!cls) return;
  const newCount = Math.max(0, (cls.enrolledCount || 0) + delta);
  const patch = { enrolledCount: newCount };
  if(newCount >= cls.capacity) patch.status = 'full';
  else if(cls.status === 'full' && newCount < cls.capacity) patch.status = 'active';
  editOverlayItem(ADMIN_CLASSES_KEY, classId, patch);
}

function approveEnrollRequest(reqId){
  const requests = getEnrollRequests();
  const req = requests.find(r => r.id === reqId);
  if(!req || req.status !== 'pending') return;
  req.status = 'approved';
  req.decisionDate = formatJalaliDate(todayJalali());
  saveEnrollRequests(requests);

  const overrides = getOverrides();
  const ov = overrides[req.nationalId] || {};
  ov.pendingClassIds = (ov.pendingClassIds || []).filter(id => id !== req.classId);

  const base = getStudentBaseUser(req.nationalId);
  if(base && base.type === 'registered'){
    const u = base.user;
    u.enrolledClassIds = u.enrolledClassIds || [];
    if(!u.enrolledClassIds.includes(req.classId)) u.enrolledClassIds.push(req.classId);
    base.list[base.idx] = u;
    saveRegisteredUsers(base.list);
  } else {
    ov.enrolledClassIdsExtra = ov.enrolledClassIdsExtra || [];
    if(!ov.enrolledClassIdsExtra.includes(req.classId)) ov.enrolledClassIdsExtra.push(req.classId);
  }
  overrides[req.nationalId] = ov;
  saveOverrides(overrides);

  adjustClassEnrolledCount(req.classId, +1);
  showToast('درخواست ثبت‌نام تأیید شد.', 'success');
  renderAdminSection();
}

function rejectEnrollRequest(reqId, reason){
  const requests = getEnrollRequests();
  const req = requests.find(r => r.id === reqId);
  if(!req || req.status !== 'pending') return;
  req.status = 'rejected';
  req.rejectReason = (reason || '').trim() || 'بدون توضیح';
  req.decisionDate = formatJalaliDate(todayJalali());
  saveEnrollRequests(requests);

  const overrides = getOverrides();
  const ov = overrides[req.nationalId] || {};
  ov.pendingClassIds = (ov.pendingClassIds || []).filter(id => id !== req.classId);
  overrides[req.nationalId] = ov;
  saveOverrides(overrides);

  showToast('درخواست رد شد.', 'error');
  renderAdminSection();
}

function openRejectPrompt(reqId){
  const reason = prompt('دلیل رد درخواست را برای اطلاع کاربر وارد کنید:');
  if(reason === null) return; // انصراف کاربر
  rejectEnrollRequest(reqId, reason);
}

/* ---------- تنظیمات هر نوع موجودیت قابل مدیریت توسط مدیر ---------- */
const ADMIN_ENTITY_CONFIG = {
  classes: {
    key: ADMIN_CLASSES_KEY, title: 'کلاس‌ها', addLabel: 'افزودن کلاس جدید', getList: effectiveClasses,
    fields: [
      { id: 'title', label: 'عنوان', type: 'text', required: true },
      { id: 'description', label: 'توضیحات', type: 'textarea', required: true },
      { id: 'categoryId', label: 'دسته‌بندی', type: 'select', optionsFn: () => effectiveCategories().map(c => ({ value: c.id, label: c.title })), required: true },
      { id: 'coachName', label: 'نام مربی', type: 'text', required: true },
      { id: 'price', label: 'شهریه (تومان)', type: 'number', required: true },
      { id: 'capacity', label: 'ظرفیت', type: 'number', required: true },
      { id: 'schedule', label: 'زمان‌بندی', type: 'text', required: true },
      { id: 'status', label: 'وضعیت', type: 'select', options: [{ value: 'active', label: 'فعال' }, { value: 'full', label: 'تکمیل ظرفیت' }], required: true },
    ],
    render: (c) => `<h3>${c.title}</h3><p class="muted">${categoryTitle(c.categoryId)} · ${c.coachName}</p><div class="card-meta">${fmtPrice(c.price)} · ${toFa(c.enrolledCount || 0)}/${toFa(c.capacity)} نفر</div>`,
    defaults: () => ({ id: 'cls_' + Date.now(), enrolledCount: 0, status: 'active' }),
  },
  products: {
    key: ADMIN_PRODUCTS_KEY, title: 'محصولات', addLabel: 'افزودن محصول جدید', getList: effectiveProducts,
    fields: [
      { id: 'title', label: 'عنوان محصول', type: 'text', required: true },
      { id: 'studentName', label: 'توضیح / سازنده', type: 'text', required: true },
      { id: 'price', label: 'قیمت (تومان)', type: 'number', required: true },
      { id: 'status', label: 'وضعیت موجودی', type: 'select', options: [{ value: 'available', label: 'موجود' }, { value: 'unavailable', label: 'ناموجود' }], required: true },
    ],
    render: (p) => `<h3>${p.title}</h3><p class="muted">${p.studentName}</p><div class="card-meta">${fmtPrice(p.price)} · ${p.status === 'available' ? 'موجود' : 'ناموجود'}</div>`,
    defaults: () => ({ id: 'prod_' + Date.now() }),
  },
  announcements: {
    key: ADMIN_ANN_KEY, title: 'اطلاعیه‌ها', addLabel: 'افزودن اطلاعیه جدید', getList: effectiveAnnouncementsBase,
    fields: [
      { id: 'title', label: 'عنوان', type: 'text', required: true },
      { id: 'category', label: 'دسته‌بندی', type: 'select', options: [{ value: 'general', label: 'عمومی' }, { value: 'classes', label: 'کلاس‌ها' }, { value: 'competitions', label: 'مسابقات' }, { value: 'events', label: 'رویدادها' }, { value: 'parents', label: 'والدین' }, { value: 'urgent', label: 'فوری' }], required: true },
      { id: 'summary', label: 'متن اطلاعیه', type: 'textarea', required: true },
    ],
    render: (a) => `<div class="card-badge">${announcementLabel(a.category)}</div><h3>${a.title}</h3><p class="muted">${a.summary}</p><div class="card-meta">${a.date}</div>`,
    defaults: () => ({ id: 'ann_' + Date.now(), date: formatJalaliDate(todayJalali()) }),
  },
  categories: {
    key: ADMIN_CATEGORIES_KEY, title: 'دسته‌بندی‌ها', addLabel: 'افزودن دسته‌بندی جدید', getList: effectiveCategories,
    fields: [ { id: 'title', label: 'عنوان دسته‌بندی', type: 'text', required: true } ],
    render: (c) => `<h3>${c.title}</h3>`,
    defaults: () => ({ id: 'cat_' + Date.now() }),
  },
};

/* ---------- گزارش‌گیری PDF/Excel سمت کلاینت (فاز ۵) ---------- */
const REPORT_TYPES = {
  enrollments: { label: 'ثبت‌نام‌ها', hasPeriod: true, build: reportEnrollments },
  payments: { label: 'پرداخت‌ها (ثبت‌نام‌های تأییدشده)', hasPeriod: true, build: reportPayments },
  attendance: { label: 'حضور و غیاب', hasPeriod: true, build: reportAttendance },
  classes: { label: 'کلاس‌ها', hasPeriod: false, build: reportClasses },
  coaches: { label: 'مربیان', hasPeriod: false, build: reportCoaches },
  students: { label: 'دانش‌آموزان', hasPeriod: false, build: reportStudents },
};

function adminReportsHtml(){
  const opts = Object.entries(REPORT_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  return `
    <div class="glass-card">
      <div class="field">
        <label>نوع گزارش</label>
        <select id="repType">${opts}</select>
      </div>
      <div class="field" id="repPeriodField">
        <label>بازه زمانی</label>
        <select id="repPeriod">
          <option value="daily">روزانه (امروز)</option>
          <option value="weekly">هفتگی (۷ روز اخیر)</option>
          <option value="monthly">ماهانه (این ماه)</option>
          <option value="yearly">سالانه (امسال)</option>
          <option value="all">همه بازه‌ها</option>
        </select>
      </div>
      <button type="button" class="btn btn-primary" id="repGenerateBtn">تولید گزارش</button>
    </div>
    <div id="repResultWrap"></div>
  `;
}

function reportEnrollments(period){
  const rows = getEnrollRequests()
    .filter(r => matchesReportPeriod(r.date, period))
    .map(r => {
      const cls = effectiveClasses().find(c => c.id === r.classId);
      const base = getStudentBaseUser(r.nationalId);
      const statusFa = { pending: 'در انتظار بررسی', approved: 'تأیید شده', rejected: 'رد شده' }[r.status] || r.status;
      return [base ? base.user.name : r.nationalId, cls ? cls.title : r.classId, r.date, statusFa, r.status === 'rejected' ? (r.rejectReason || '') : ''];
    });
  return { title: 'گزارش ثبت‌نام‌ها', headers: ['نام دانش‌آموز', 'کلاس', 'تاریخ درخواست', 'وضعیت', 'دلیل رد'], rows };
}

function reportPayments(period){
  const rows = getEnrollRequests()
    .filter(r => r.status === 'approved' && matchesReportPeriod(r.decisionDate || r.date, period))
    .map(r => {
      const cls = effectiveClasses().find(c => c.id === r.classId);
      const base = getStudentBaseUser(r.nationalId);
      return [base ? base.user.name : r.nationalId, cls ? cls.title : r.classId, r.decisionDate || r.date, cls ? cls.price : 0];
    });
  const total = rows.reduce((s, r) => s + (Number(r[3]) || 0), 0);
  if(rows.length) rows.push(['', '', 'جمع کل', total]);
  return { title: 'گزارش پرداخت‌ها', headers: ['دانش‌آموز', 'کلاس', 'تاریخ تأیید', 'مبلغ (تومان)'], rows };
}

function reportAttendance(period){
  const attend = getAttendance();
  const rows = [];
  Object.keys(attend).forEach(classId => {
    const cls = effectiveClasses().find(c => c.id === classId);
    const students = getClassStudents(classId);
    Object.keys(attend[classId]).forEach(dateStr => {
      if(!matchesReportPeriod(dateStr, period)) return;
      const dayData = attend[classId][dateStr];
      Object.keys(dayData).forEach(nid => {
        const st = students.find(s => s.nationalId === nid);
        rows.push([cls ? cls.title : classId, st ? st.name : nid, dateStr, dayData[nid] === 'present' ? 'حاضر' : 'غایب']);
      });
    });
  });
  return { title: 'گزارش حضور و غیاب', headers: ['کلاس', 'دانش‌آموز', 'تاریخ', 'وضعیت'], rows };
}

function reportClasses(){
  const rows = effectiveClasses().map(c => [c.title, categoryTitle(c.categoryId), c.coachName, c.capacity, c.enrolledCount, c.status === 'full' ? 'تکمیل ظرفیت' : 'فعال', c.price]);
  return { title: 'گزارش کلاس‌ها', headers: ['عنوان کلاس', 'دسته‌بندی', 'مربی', 'ظرفیت', 'ثبت‌نامی', 'وضعیت', 'شهریه (تومان)'], rows };
}

function reportCoaches(){
  const rows = DB.coaches.map(co => {
    const classes = effectiveClasses().filter(c => c.coachName === co.name);
    const studentsCount = classes.reduce((s, c) => s + (c.enrolledCount || 0), 0);
    const certCount = getCertificates().filter(ct => ct.coachName === co.name).length;
    return [co.name, co.specialty, classes.length, studentsCount, certCount];
  });
  return { title: 'گزارش مربیان', headers: ['نام مربی', 'تخصص', 'تعداد کلاس', 'تعداد دانش‌آموز', 'گواهی صادرشده'], rows };
}

function reportStudents(){
  const overrides = getOverrides();
  const all = [];
  const demo = DB.demoUsers.student;
  if(demo) all.push(demo);
  all.push(...getRegisteredUsers());
  const rows = all.map(u => {
    const ov = overrides[u.nationalId] || {};
    const gradeObj = DB.grades.find(g => g.id === ov.grade);
    const enrolledCount = (u.enrolledClassIds || []).length + (ov.enrolledClassIdsExtra || []).length;
    return [u.name, u.nationalId, u.phone, gradeObj ? gradeObj.title : '—', enrolledCount];
  });
  return { title: 'گزارش دانش‌آموزان', headers: ['نام', 'کد ملی', 'شماره تماس', 'پایه تحصیلی', 'تعداد کلاس ثبت‌نامی'], rows };
}

function renderReportTable(report){
  const wrap = document.getElementById('repResultWrap');
  const bodyRows = report.rows.length
    ? report.rows.map(r => `<tr>${r.map(cell => `<td>${cell === '' || cell === null || cell === undefined ? '—' : cell}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${report.headers.length}" class="report-empty">داده‌ای برای این بازه یافت نشد.</td></tr>`;
  wrap.innerHTML = `
    <div class="report-toolbar">
      <button type="button" class="btn btn-primary" id="repExportExcelBtn">خروجی Excel</button>
      <button type="button" class="btn btn-ghost" id="repExportPdfBtn">خروجی PDF</button>
    </div>
    <div id="repPrintArea">
      <div class="report-print-title">${report.title}</div>
      <div class="report-table-wrap">
        <table class="report-table" id="repTable">
          <thead><tr>${report.headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    </div>
  `;
  document.getElementById('repExportExcelBtn').addEventListener('click', () => exportReportToExcel(report));
  document.getElementById('repExportPdfBtn').addEventListener('click', () => exportReportToPdf(report));
}

function exportReportToExcel(report){
  if(typeof XLSX === 'undefined'){ showToast('کتابخانه Excel بارگذاری نشد. اتصال اینترنت را بررسی کنید.', 'error'); return; }
  try{
    const aoa = [report.headers, ...report.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'گزارش');
    XLSX.writeFile(wb, report.title + '.xlsx');
  }catch(e){ showToast('خطا در ساخت فایل Excel.', 'error'); }
}

/* رندر کردن جدول گزارش به‌صورت تصویر (برای حفظ صحیح فونت فارسی) و ساخت PDF از روی آن */
function exportReportToPdf(report){
  if(typeof html2canvas === 'undefined' || typeof window.jspdf === 'undefined'){
    showToast('کتابخانه PDF بارگذاری نشد. اتصال اینترنت را بررسی کنید.', 'error');
    return;
  }
  const el = document.getElementById('repPrintArea');
  showToast('در حال ساخت PDF...');
  html2canvas(el, { backgroundColor: '#0d0d10', scale: 2 }).then(canvas => {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const imgWidth = pageWidth - 40;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 20, 20, imgWidth, imgHeight);
    pdf.save(report.title + '.pdf');
  }).catch(() => showToast('خطا در ساخت PDF.', 'error'));
}

function wireAdminReports(){
  const typeEl = document.getElementById('repType');
  const periodField = document.getElementById('repPeriodField');
  const genBtn = document.getElementById('repGenerateBtn');
  if(!typeEl || !genBtn) return;

  function togglePeriodField(){
    const hasPeriod = REPORT_TYPES[typeEl.value].hasPeriod;
    periodField.classList.toggle('hidden', !hasPeriod);
  }
  typeEl.addEventListener('change', togglePeriodField);
  togglePeriodField();

  genBtn.addEventListener('click', () => {
    const type = typeEl.value;
    const period = document.getElementById('repPeriod').value;
    const cfg = REPORT_TYPES[type];
    const report = cfg.hasPeriod ? cfg.build(period) : cfg.build();
    renderReportTable(report);
  });
}

function setupAdminTabs(){
  document.querySelectorAll('#adminTabs button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#adminTabs button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      adminState.section = btn.dataset.asec;
      renderAdminSection();
    });
  });
}

function goAdminSection(sec){
  adminState.section = sec;
  document.querySelectorAll('#adminTabs button').forEach(b => b.classList.toggle('active', b.dataset.asec === sec));
  renderAdminSection();
}

function renderAdminSection(){
  if(!state.session || state.session.role !== 'admin') return;
  const body = document.getElementById('adminSectionBody');
  const sec = adminState.section;
  if(sec === 'dashboard') body.innerHTML = adminDashboardHtml();
  else if(sec === 'requests') body.innerHTML = adminRequestsHtml();
  else if(sec === 'certificates') body.innerHTML = adminCertificatesHtml();
  else if(sec === 'reports') body.innerHTML = adminReportsHtml();
  else body.innerHTML = adminEntityListHtml(sec);
  wireAdminSection();
  if(sec === 'reports') wireAdminReports();
  if(sec === 'dashboard') animateStatCards(body);
}

/* ---------- مدیریت گواهی‌ها — تأیید/ابطال (فاز ۵) ---------- */
function adminCertificatesHtml(){
  const certs = getCertificates().slice().reverse();
  if(!certs.length) return '<p class="muted" style="padding:4px;">هنوز گواهی‌ای صادر نشده است.</p>';
  return certs.map(ct => `
    <div class="glass-card cert-admin-row">
      <div>
        <h3 style="margin-bottom:2px;">${ct.studentName}</h3>
        <p class="muted">${ct.className} · ${ct.date}</p>
        <span class="cert-code ${ct.revoked ? 'cert-revoked' : ''}">کد: ${ct.code} — ${ct.revoked ? 'باطل‌شده' : 'معتبر'}</span>
      </div>
      <button type="button" class="btn ${ct.revoked ? 'btn-primary' : 'btn-ghost'}" style="width:auto;padding:8px 14px;" data-toggle-revoke="${ct.id}">${ct.revoked ? 'فعال‌سازی مجدد' : 'ابطال'}</button>
    </div>`).join('');
}
function toggleCertificateRevoke(certId){
  const certs = getCertificates();
  const cert = certs.find(c => c.id === certId);
  if(!cert) return;
  cert.revoked = !cert.revoked;
  saveCertificates(certs);
  showToast(cert.revoked ? 'گواهی باطل شد.' : 'گواهی مجدداً فعال شد.');
  renderAdminSection();
}

function adminDashboardHtml(){
  const totalStudents = 1 + getRegisteredUsers().length; // دانش‌آموز دموی پیش‌فرض + ثبت‌نامی‌های جدید
  const requests = getEnrollRequests();
  const todayStr = formatJalaliDate(todayJalali());
  const tj = todayJalali();
  const monthPrefix = `${toFa(tj.jy)}/${toFa(String(tj.jm).padStart(2, '0'))}`;
  const todayCount = requests.filter(r => r.date === todayStr).length;
  const monthCount = requests.filter(r => r.date && r.date.startsWith(monthPrefix)).length;
  const pendingCount = requests.filter(r => r.status === 'pending').length;
  const activeCount = effectiveClasses().filter(c => c.status === 'active').length;
  const latestAnn = effectiveAnnouncementsBase().slice(0, 3);

  return `
    <div class="stats-row">
      <div class="stat-card"><div class="stat-val">${toFa(totalStudents)}</div><div class="stat-lbl">دانش‌آموز</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(DB.coaches.length)}</div><div class="stat-lbl">مربی</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(activeCount)}</div><div class="stat-lbl">کلاس فعال</div></div>
    </div>
    <div class="stats-row">
      <div class="stat-card"><div class="stat-val">${toFa(todayCount)}</div><div class="stat-lbl">ثبت‌نام امروز</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(monthCount)}</div><div class="stat-lbl">ثبت‌نام این ماه</div></div>
      <div class="stat-card"><div class="stat-val">${toFa(pendingCount)}</div><div class="stat-lbl">در انتظار تأیید</div></div>
    </div>
    <div class="sec-title" style="margin-top:18px;">دسترسی سریع</div>
    <div class="admin-quick-grid">
      <button type="button" class="glass-card admin-quick-btn" data-goto="requests">بررسی درخواست‌ها ${pendingCount ? `<span class="qty-badge">${toFa(pendingCount)}</span>` : ''}</button>
      <button type="button" class="glass-card admin-quick-btn" data-goto="classes">مدیریت کلاس‌ها</button>
      <button type="button" class="glass-card admin-quick-btn" data-goto="products">مدیریت محصولات</button>
      <button type="button" class="glass-card admin-quick-btn" data-goto="announcements">مدیریت اطلاعیه‌ها</button>
      <button type="button" class="glass-card admin-quick-btn" data-goto="certificates">مدیریت گواهی‌ها</button>
      <button type="button" class="glass-card admin-quick-btn" data-goto="reports">گزارش‌گیری</button>
    </div>
    <div class="sec-title">آخرین اطلاعیه‌ها</div>
    ${latestAnn.length ? latestAnn.map(a => `
      <div class="glass-card">
        <div class="card-badge">${announcementLabel(a.category)}</div>
        <h3>${a.title}</h3>
        <p class="muted">${a.summary}</p>
        <div class="card-meta">${a.date}</div>
      </div>`).join('') : '<p class="muted">اطلاعیه‌ای ثبت نشده است.</p>'}
  `;
}

function adminRequestsHtml(){
  const requests = getEnrollRequests().filter(r => r.status === 'pending').slice().reverse();
  if(!requests.length) return '<p class="muted" style="padding:4px;">درخواست در انتظار بررسی وجود ندارد.</p>';
  return requests.map(r => {
    const cls = effectiveClasses().find(c => c.id === r.classId);
    const base = getStudentBaseUser(r.nationalId);
    const studentName = base ? base.user.name : r.nationalId;
    return `
    <div class="glass-card">
      <h3>${studentName}</h3>
      <p class="muted">${cls ? cls.title : r.classId} · ${r.date}</p>
      <img class="receipt-preview" src="${r.receiptBase64}" alt="رسید پرداخت" style="max-height:180px;object-fit:contain;">
      <div class="admin-req-actions">
        <button type="button" class="btn btn-primary" data-approve="${r.id}">تأیید</button>
        <button type="button" class="btn btn-ghost" data-reject="${r.id}">رد درخواست</button>
      </div>
    </div>`;
  }).join('');
}

function adminEntityListHtml(type){
  const cfg = ADMIN_ENTITY_CONFIG[type];
  const items = cfg.getList();
  const listHtml = items.length ? items.map(it => `
    <div class="glass-card admin-entity-row">
      <div class="admin-entity-info">${cfg.render(it)}</div>
      <div class="admin-entity-actions">
        <button type="button" class="icon-btn" data-edit="${type}:${it.id}" aria-label="ویرایش">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
        </button>
        <button type="button" class="icon-btn" data-delete="${type}:${it.id}" aria-label="حذف">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>
        </button>
      </div>
    </div>`).join('') : '<p class="muted" style="padding:4px;">موردی ثبت نشده است.</p>';
  return `<button type="button" class="btn btn-primary" style="margin-bottom:12px;" data-add="${type}">${cfg.addLabel}</button>` + listHtml;
}

function wireAdminSection(){
  const body = document.getElementById('adminSectionBody');
  if(!body) return;
  body.querySelectorAll('[data-approve]').forEach(btn => btn.addEventListener('click', () => approveEnrollRequest(btn.dataset.approve)));
  body.querySelectorAll('[data-reject]').forEach(btn => btn.addEventListener('click', () => openRejectPrompt(btn.dataset.reject)));
  body.querySelectorAll('[data-goto]').forEach(btn => btn.addEventListener('click', () => goAdminSection(btn.dataset.goto)));
  body.querySelectorAll('[data-toggle-revoke]').forEach(btn => btn.addEventListener('click', () => toggleCertificateRevoke(btn.dataset.toggleRevoke)));
  body.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', () => openAdminForm(btn.dataset.add, null)));
  body.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => {
    const [type, id] = btn.dataset.edit.split(':');
    openAdminForm(type, id);
  }));
  body.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', () => {
    const [type, id] = btn.dataset.delete.split(':');
    if(confirm('این مورد حذف شود؟')){
      deleteOverlayItem(ADMIN_ENTITY_CONFIG[type].key, id);
      showToast('حذف شد.', 'success');
      renderAdminSection();
      if(type === 'classes'){ renderClasses(); renderCoachPanel(); }
      if(type === 'announcements'){ renderAnnouncements(); renderHome(); }
    }
  }));
}

/* ---------- فرم افزودن/ویرایش عمومی (اورلی مشترک برای هر نوع موجودیت) ---------- */
function openAdminForm(type, id){
  const cfg = ADMIN_ENTITY_CONFIG[type];
  const editingItem = id ? cfg.getList().find(it => it.id === id) : null;
  document.getElementById('adminFormTitle').textContent = (editingItem ? 'ویرایش ' : 'افزودن ') + cfg.title;

  const fieldsHtml = cfg.fields.map(f => {
    const val = editingItem ? (editingItem[f.id] ?? '') : '';
    if(f.type === 'textarea'){
      return `<div class="field"><label>${f.label}</label><textarea id="af_${f.id}" ${f.required ? 'required' : ''}>${val}</textarea></div>`;
    } else if(f.type === 'select'){
      const opts = f.optionsFn ? f.optionsFn() : f.options;
      return `<div class="field"><label>${f.label}</label><select id="af_${f.id}">${opts.map(o => `<option value="${o.value}" ${String(val) === String(o.value) ? 'selected' : ''}>${o.label}</option>`).join('')}</select></div>`;
    }
    return `<div class="field"><label>${f.label}</label><input type="${f.type === 'number' ? 'number' : 'text'}" id="af_${f.id}" value="${val}" ${f.required ? 'required' : ''}></div>`;
  }).join('');

  document.getElementById('adminFormBody').innerHTML = `
    <form id="adminEntityForm" novalidate>
      ${fieldsHtml}
      <button type="submit" class="btn btn-primary">${editingItem ? 'ذخیره تغییرات' : 'افزودن'}</button>
    </form>
  `;

  document.getElementById('adminEntityForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const patch = {};
    let invalid = false;
    cfg.fields.forEach(f => {
      const el = document.getElementById('af_' + f.id);
      let v = el.value;
      if(f.type === 'number') v = v === '' ? '' : Number(v);
      if(f.required && (v === '' || v === null)) invalid = true;
      patch[f.id] = v;
    });
    if(invalid){ showToast('لطفاً همه فیلدهای الزامی را تکمیل کنید.', 'error'); return; }

    if(editingItem){
      editOverlayItem(cfg.key, editingItem.id, patch);
      showToast('تغییرات ذخیره شد.', 'success');
    } else {
      addOverlayItem(cfg.key, { ...cfg.defaults(), ...patch });
      showToast('مورد جدید افزوده شد.', 'success');
    }

    closeAdminForm();
    renderAdminSection();
    if(type === 'classes'){ renderClasses(); renderCoachPanel(); }
    if(type === 'announcements'){ renderAnnouncements(); renderHome(); }
  });

  document.getElementById('adminFormOverlay').classList.remove('hidden');
}
function closeAdminForm(){
  document.getElementById('adminFormOverlay').classList.add('hidden');
  document.getElementById('adminFormBody').innerHTML = '';
}
function setupAdminForm(){
  document.getElementById('adminFormCloseBtn').addEventListener('click', closeAdminForm);
}
function setupAdminTabLink(){
  const btn = document.getElementById('goAdminTabBtn');
  if(btn) btn.addEventListener('click', () => switchTab('admin'));
}

/* ================= استعلام اعتبار گواهی (فاز ۵ — عمومی، بدون نیاز به ورود) ================= */
function showVerifyScreen(){
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('registerScreen').classList.add('hidden');
  document.getElementById('verifyScreen').classList.remove('hidden');
  document.getElementById('verifyResultWrap').innerHTML = '';
  document.getElementById('verifyForm').reset();
}
function backFromVerify(){
  document.getElementById('verifyScreen').classList.add('hidden');
  showLoginScreen();
}
/* آدرس تصویر QR — سرویس عمومی بدون نیاز به کلید API، فقط کد گواهی را انکود می‌کند */
function qrImageUrl(text){
  return 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=' + encodeURIComponent(text);
}
function verifyCertificateByCode(rawCode){
  const code = (rawCode || '').trim().toUpperCase();
  const wrap = document.getElementById('verifyResultWrap');
  if(!code){ wrap.innerHTML = ''; return; }
  const cert = getCertificates().find(c => c.code.toUpperCase() === code);
  if(!cert){
    wrap.innerHTML = `
      <div class="verify-result-card invalid">
        <span class="verify-badge invalid">نامعتبر</span>
        <h3>گواهی یافت نشد</h3>
        <p class="muted">کد وارد‌شده در سامانه ثبت نشده است. لطفاً کد را بررسی کنید.</p>
      </div>`;
    return;
  }
  if(cert.revoked){
    wrap.innerHTML = `
      <div class="verify-result-card invalid">
        <span class="verify-badge invalid">باطل‌شده</span>
        <h3>${cert.studentName}</h3>
        <p class="muted">${cert.className}</p>
        <div class="card-meta">تاریخ صدور: ${cert.date} · کد: ${cert.code}</div>
        <p class="muted" style="margin-top:8px;">این گواهی توسط مدیریت کانون باطل شده و دیگر معتبر نیست.</p>
      </div>`;
    return;
  }
  wrap.innerHTML = `
    <div class="verify-result-card valid">
      <div class="verify-stamp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg></div>
      <span class="verify-badge valid">معتبر</span>
      <h3>${cert.studentName}</h3>
      <p class="muted">${cert.className}</p>
      <div class="card-meta">مربی: ${cert.coachName} · تاریخ صدور: ${cert.date}</div>
      <div class="card-meta">شناسه یکتای گواهی: ${cert.code}</div>
      <img class="verify-qr" src="${qrImageUrl(cert.code)}" alt="کد QR گواهی">
    </div>`;
}
function setupVerifyScreen(){
  document.getElementById('goVerifyBtn').addEventListener('click', showVerifyScreen);
  document.getElementById('backFromVerifyBtn').addEventListener('click', backFromVerify);
  document.getElementById('verifyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    verifyCertificateByCode(document.getElementById('verifyCodeInput').value);
  });
}

function setupLogout(){
  document.getElementById('logoutBtn').addEventListener('click', () => {
    clearSession();
    showLoginScreen();
  });
}

/* ---------- شروع برنامه ---------- */
(async function init(){
  try{
    await loadData();
  }catch(e){
    document.body.innerHTML = '<div style="padding:24px;text-align:center;color:#ccc;">خطا در بارگذاری داده‌ها. اتصال اینترنت را بررسی کنید.</div>';
    return;
  }
  setupLoginModeSwitch();
  setupLoginForm();
  setupRegisterForm();
  setupProfileForm();
  setupEnrollScreen();
  setupCoachOverlay();
  setupCoachTabLink();
  setupAdminTabs();
  setupAdminForm();
  setupAdminTabLink();
  setupVerifyScreen();
  setupBottomNav();
  setupLogout();

  const existing = readSession();
  if(existing){
    // سازگاری با سشن‌های قدیمی‌تر که فیلدهای فاز ۲ را نداشتند
    state.session = {
      enrolledClassIds: [], pendingClassIds: [], birthDate: null, grade: null,
      address: null, profileComplete: false, nationalId: null, phone: null,
      ...existing,
    };
    state.loginMode = existing.role;
    enterApp();
  } else {
    showLoginScreen();
  }
})();

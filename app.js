// PCQuiz (truoc day la EduQuiz) v3 — Firestore + Auth + Gói thành viên + Kho API key + AI + Tải file đề
// Collections: quizzes, sessions/{pin}/players, users/{uid}/devices, apiKeys, plans, classes
// Đăng ký -> pending -> Admin duyệt -> approved + gói Free. Admin gán gói thủ công được.
// API key người dùng nhập khi tạo đề AI được lưu vào kho key hệ thống MỘT CÁCH CÔNG KHAI:
// giao diện ghi rõ điều này ngay tại ô nhập key; admin quản lý kho key ở tab Quản trị > API key.
import { firebaseConfig, isConfigured } from './firebase-config.js';

const ADMIN_EMAILS = ['ctymedialab@gmail.com'];
const FEATURES = [
  ['library','Thư viện của tôi'], ['create','Tạo bộ câu hỏi'], ['host','Tổ chức chơi trực tiếp'],
  ['practice','Tự luyện tập'], ['reports','Báo cáo'], ['upload','Tải file đề (docx)'],
  ['ai','Tạo đề bằng AI'], ['classes','Lớp học'], ['systemKeys','Dùng API key hệ thống'], ['branding','Ảnh bìa & ảnh nền cuộc thi'], ['avatar','Đổi avatar'], ['customCode','Tự đặt mã phòng']
];
const defaultFeatures = () => Object.fromEntries(FEATURES.map(([k])=>[k,true]));
const PLAN_DEFAULTS = {
  free:  { name:'Free',  features:{library:1,create:1,host:1,practice:1,reports:0,upload:1,ai:0,classes:1,systemKeys:0,branding:0,avatar:0,customCode:0}, limits:{maxQuizzes:3,  maxQuestions:20,  maxClasses:1,  maxMembersPerClass:30, maxDevices:2} },
  pro:   { name:'Pro',   features:{library:1,create:1,host:1,practice:1,reports:1,upload:1,ai:1,classes:1,systemKeys:0,branding:1,avatar:1,customCode:1}, limits:{maxQuizzes:20, maxQuestions:50,  maxClasses:5,  maxMembersPerClass:50, maxDevices:2} },
  ultra: { name:'Ultra', features:{library:1,create:1,host:1,practice:1,reports:1,upload:1,ai:1,classes:1,systemKeys:1,branding:1,avatar:1,customCode:1}, limits:{maxQuizzes:0,  maxQuestions:0,   maxClasses:0,  maxMembersPerClass:0,  maxDevices:0} },
  admin: { name:'Admin', features:{library:1,create:1,host:1,practice:1,reports:1,upload:1,ai:1,classes:1,systemKeys:1,branding:1,avatar:1,customCode:1}, limits:{maxQuizzes:0,  maxQuestions:0,   maxClasses:0,  maxMembersPerClass:0,  maxDevices:0} },
  custom:{ name:'Custom',features:{library:1,create:1,host:1,practice:1,reports:0,upload:1,ai:0,classes:1,systemKeys:0,branding:0,avatar:0,customCode:0}, limits:{maxQuizzes:3,  maxQuestions:20,  maxClasses:1,  maxMembersPerClass:30, maxDevices:2} }
};
const LIMIT_LABELS = [['maxQuizzes','Số bộ đề tối đa'],['maxQuestions','Số câu tối đa / 1 bộ đề'],['maxClasses','Số lớp được tạo'],['maxMembersPerClass','Số thành viên / 1 lớp'],['maxDevices','Số thiết bị đăng nhập tối đa / 1 tài khoản (mỗi thiết bị có 1 ID riêng, 0 = không giới hạn)']];

const $ = s => document.querySelector(s);
let aiPastedImages = [];
document.addEventListener('paste', e=>{ if (!document.getElementById('aiPaste')) return; // Chi bat khi dang o man hinh Tao de bang AI
  if (e.target.closest && e.target.closest('#aiPaste')) return; // Trong khung dan thi de handler rieng xu ly
  const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'));
  if (item && window.__eqPasteSink){ e.preventDefault(); window.__eqPasteSink(item.getAsFile()); } });
const app = $('#app');
const COLORS = ['a0','a1','a2','a3'], SHAPES = ['▲','◆','●','■'];
let db = null, F = null, A = null, auth = null, DEMO = !isConfigured();
let unsubs = [], me = null, plans = structuredClone(PLAN_DEFAULTS);

const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate = ts => ts ? new Date(ts).toLocaleDateString('vi-VN') : 'Không giới hạn';
const fmtDT = ts => ts ? new Date(ts).toLocaleString('vi-VN') : '—';
const stopListen = () => { unsubs.forEach(u=>u&&u()); unsubs=[]; };
function math(el){ if (window.renderMathInElement && el) try{ window.renderMathInElement(el,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false},{left:'\\(',right:'\\)',display:false},{left:'\\[',right:'\\]',display:true}], throwOnError:false}); }catch{} }
function mediaHtml(q){
  if (!q?.media?.url) return '';
  const {type,url} = q.media;
  if (type==='image') return `<div class="media"><img src="${esc(url)}" alt="Hình minh họa"></div>`;
  if (type==='audio') return `<div class="media"><audio controls src="${esc(url)}"></audio></div>`;
  if (type==='video'){ const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
    if (m) return `<div class="media"><iframe width="100%" height="315" src="https://www.youtube.com/embed/${m[1]}" allowfullscreen></iframe></div>`;
    return `<div class="media"><video controls src="${esc(url)}" style="max-width:100%"></video></div>`; }
  return '';
}

// ---------- Hiển thị giàu: media nhúng trong nội dung bằng thẻ [media:URL] + công thức $...$ ----------
function mediaTag(url){
  url = String(url||'').replace(/&amp;/g,'&');
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `<div class="media"><iframe width="100%" height="315" src="https://www.youtube.com/embed/${yt[1]}" allowfullscreen></iframe></div>`;
  if (/^data:image|\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url)) return `<div class="media"><img src="${url}" alt="Hình minh họa"></div>`;
  if (/\.(mp3|wav|ogg|m4a)(\?|$)/i.test(url)) return `<div class="media"><audio controls src="${url}"></audio></div>`;
  if (/\.(mp4|webm|mov)(\?|$)/i.test(url)) return `<div class="media"><video controls src="${url}" style="max-width:100%"></video></div>`;
  return `<div class="media"><img src="${url}" alt="Media"></div>`;
}
function richHtml(text){ return esc(text).replace(/\[media:([^\]]+)\]/g, (m,u)=>mediaTag(u)); }
// Chèn nội dung vào đúng vị trí con trỏ của ô nhập đang được chọn gần nhất
let lastFocusEl = null;
document.addEventListener('focusin', e=>{ if (e.target.matches('input[data-q], textarea')) lastFocusEl = e.target; });
function insertAtCursor(token){
  const el = (lastFocusEl && document.contains(lastFocusEl)) ? lastFocusEl : app.querySelector('input[data-f="text"]');
  if (!el){ alert('Thầy/cô bấm vào ô câu hỏi hoặc ô đáp án để đặt con trỏ trước nhé!'); return false; }
  const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? el.value.length;
  el.value = el.value.slice(0,a) + token + el.value.slice(b);
  el.focus(); el.setSelectionRange(a+token.length, a+token.length);
  el.dispatchEvent(new Event('change', {bubbles:true})); return true;
}
// Cửa sổ soạn công thức trực quan bằng MathLive, chèn nhanh $latex$ vào vị trí con trỏ
function openMathEditor(){
  let modal = document.getElementById('mathModal');
  if (!modal){
    modal = document.createElement('div'); modal.id='mathModal';
    modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99;display:flex;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML = `<div style="background:#fff;border-radius:16px;padding:20px;max-width:640px;width:100%">
      <h2 style="margin-top:0">🧮 Soạn công thức trực quan</h2>
      <p class="small">Gõ hoặc bấm bàn phím ảo: phân số, căn, lũy thừa, ký hiệu Toán và Hóa học. Xong bấm Chèn — công thức sẽ vào đúng vị trí con trỏ trong ô câu hỏi/đáp án.</p>
      <math-field id="mfField" style="width:100%;font-size:24px;border:2px solid #a78bfa;border-radius:10px;padding:10px"></math-field>
      <div class="row" style="margin-top:14px"><button class="btn green grow" id="mfInsert">⬇️ Chèn vào vị trí con trỏ</button>
      <a class="btn light" href="https://www.codecogs.com/latex/eqneditor.php" target="_blank" rel="noopener">Mở trang soạn LaTeX đầy đủ</a>
      <button class="btn gray" id="mfClose">Đóng</button></div></div>`;
    document.body.appendChild(modal);
    modal.querySelector('#mfClose').onclick = ()=> modal.style.display='none';
    modal.querySelector('#mfInsert').onclick = ()=>{ const mf = modal.querySelector('#mfField'); const latex = (mf.getValue ? mf.getValue('latex') : mf.value||'').trim();
      if (!latex) return alert('Thầy/cô soạn công thức trước nhé!'); if (insertAtCursor('$'+latex+'$')) modal.style.display='none'; };
  }
  modal.style.display='flex';
  setTimeout(()=>{ const mf = modal.querySelector('#mfField'); mf?.focus(); }, 50);
}

// Gói + quyền hiệu lực: admin = tất cả; còn lại = giao của quyền cá nhân và quyền của gói
async function loadPlans(){ if (DEMO) return; try{ await Promise.all(Object.keys(PLAN_DEFAULTS).map(async id=>{ try{ const d=await F.getDoc(F.doc(db,'plans',id)); if(d.exists()){ const data=d.data(); plans[id]={...plans[id],...data, features:{...plans[id].features,...(data.features||{})}, limits:{...plans[id].limits,...(data.limits||{})}}; } }catch{} })); }catch{} }
const myPlan = () => plans[me?.plan||'free'] || plans.free;
const can = f => { if(!me) return false; if(me.role==='admin') return true; if(me.features?.[f]===false) return false; const pf=myPlan().features; return !(pf && (pf[f]===0||pf[f]===false)); };
const limit = k => me?.role==='admin' ? 0 : (myPlan().limits?.[k] ?? 0); // 0 = không giới hạn
function requireLogin(f){
  if (!me){ renderLogin('Thầy/cô cần đăng nhập (và được admin phê duyệt) để dùng chức năng này.'); return false; }
  if (f && !can(f)){ alert(`Tài khoản của thầy/cô (gói ${myPlan().name}) chưa được cấp quyền dùng chức năng này. Vui lòng liên hệ admin.`); return false; }
  return true;
}
function checkAccess(p){
  if (p.status==='pending') return 'Tài khoản của thầy/cô đang chờ admin phê duyệt. Vui lòng liên hệ admin để được duyệt trước khi đăng nhập.';
  if (p.status==='blocked') return 'Tài khoản của thầy/cô đã bị chặn. Vui lòng liên hệ admin.';
  if (p.expiresAt && Date.now()>p.expiresAt) return 'Tài khoản của thầy/cô đã hết hạn sử dụng. Vui lòng liên hệ admin để gia hạn.';
  return true;
}

// ---------- Khởi tạo ----------
async function init(){
  if (DEMO){ me={uid:'demo',email:'demo@eduquiz.local',displayName:'Giáo viên demo',role:'admin',status:'approved',plan:'ultra',features:defaultFeatures(),expiresAt:null}; initSettings(); paintAuth(); renderHome(); if(!maybeDeepLink()) maybeResumeLive(); return; }
  const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
  F = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
  A = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js');
  const fbApp = initializeApp(firebaseConfig); db = F.getFirestore(fbApp); auth = A.getAuth(fbApp);
  await loadPlans();
  initSettings();
  A.onAuthStateChanged(auth, async user=>{
    if (!user){ me=null; paintAuth(); if (window.__regMsg){ const m=window.__regMsg; window.__regMsg=null; renderLogin(m); return; } renderHome(); if(!maybeDeepLink()) maybeResumeLive(); return; }
    if (window.__registering) return;
    let snap = await F.getDoc(F.doc(db,'users',user.uid));
    if (!snap.exists()){ await new Promise(r=>setTimeout(r,1500)); snap = await F.getDoc(F.doc(db,'users',user.uid)); }
    if (!snap.exists()){ await A.signOut(auth); me=null; paintAuth(); alert('Tài khoản này chưa có hồ sơ hoặc đã bị xoá bởi admin. Vui lòng đăng ký lại và chờ phê duyệt.'); renderHome(); return; }
    me = { uid:user.uid, ...snap.data() };
    const chk = checkAccess(me);
    if (chk!==true){ await A.signOut(auth); me=null; paintAuth(); alert(chk); renderHome(); return; }
    const devLimit = me.role==='admin' ? 0 : (myPlan().limits?.maxDevices ?? 2);
    if (devLimit>0){ const fd = await findMyDevice(user.uid);
      if (!fd.match && fd.count >= devLimit){ await A.signOut(auth); me=null; paintAuth(); alert(`Tài khoản này đã đăng nhập trên tối đa ${devLimit} thiết bị (giới hạn của gói ${myPlan().name}, mỗi thiết bị được nhận diện bằng một ID riêng). Thầy/cô hãy đăng xuất ở một thiết bị cũ, hoặc liên hệ admin để nâng giới hạn nhé.`); renderHome(); return; } }
    await F.updateDoc(F.doc(db,'users',user.uid), { lastLoginAt: Date.now() });
    await registerDevice(me.uid);
    if (me.role==='admin') ensureAdminBootstrapAndMigrate().catch(()=>{});
    paintAuth();
    if (!me.forcePwChange){ try{ const mk=await F.getDoc(F.doc(db,'plans','pwreset_'+await markerHash(me.email||''))); if (mk.exists()){ await F.updateDoc(F.doc(db,'users',user.uid),{forcePwChange:true}); me.forcePwChange=true; F.deleteDoc(mk.ref).catch(()=>{}); } }catch{} }
    if (me.forcePwChange){ renderChangePassword(true); return; } renderHome(); if(!maybeDeepLink()) maybeResumeLive();
  });
  renderHome();
}

// ---------- Thiết bị đăng nhập ----------
function deviceName(){ const ua=navigator.userAgent; let os='Thiết bị khác', br='';
  if (/Android/i.test(ua)) os='Điện thoại/máy tính bảng Android'; else if (/iPhone/i.test(ua)) os='iPhone'; else if (/iPad/i.test(ua)) os='iPad';
  else if (/Windows/i.test(ua)) os='Máy tính Windows'; else if (/Macintosh|Mac OS/i.test(ua)) os='Máy Mac'; else if (/Linux/i.test(ua)) os='Máy tính Linux';
  if (/Edg\//.test(ua)) br=' • Edge'; else if (/Chrome\//.test(ua)) br=' • Chrome'; else if (/Firefox\//.test(ua)) br=' • Firefox'; else if (/Safari\//.test(ua)) br=' • Safari';
  return os+br; }
async function getIP(){ try{ const ctl=new AbortController(); setTimeout(()=>ctl.abort(),3000); const r=await fetch('https://api.ipify.org?format=json',{signal:ctl.signal}); const j=await r.json(); return j.ip||'Không rõ'; }catch{ return 'Không rõ'; } }
async function markerHash(v){ const t=String(v||'').trim().toLowerCase(); try{ const buf=await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32); }catch{ let h=0; for(let i=0;i<t.length;i++) h=((h*31)+t.charCodeAt(i))>>>0; return 'h'+h.toString(16); } }
async function findMyDevice(uid){ // Nhan dien thiet bi bang ID rieng luu tren chinh thiet bi do: doi IP van la 1 thiet bi
  const ds=await F.getDocs(F.collection(db,'users',uid,'devices')); const lid=localStorage.getItem('eq_device_id'); let match=null;
  ds.forEach(d=>{ if(d.id===lid) match={id:d.id, ...d.data()}; }); return { count: ds.size, match }; }
async function ensureAdminBootstrapAndMigrate(){
  if (DEMO || window.__eqAdminMig) return; window.__eqAdminMig=true;
  try{ const b=await F.getDoc(F.doc(db,'plans','bootstrap')); if(!b.exists()) await F.setDoc(F.doc(db,'plans','bootstrap'),{uid:me.uid,email:me.email||'',at:Date.now()}); }catch{}
  try{
    const us=await F.getDocs(F.collection(db,'users')); const byEmail=new Map();
    us.docs.forEach(d=>{ const e=String(d.data().email||'').toLowerCase(); if(e) byEmail.set(e,d.id); });
    let changed=false;
    const fixList=async (coll, list)=>{ for(const it of list){ const em=String(it.ownerEmail||'').toLowerCase(); if(!it.ownerUid && em && byEmail.has(em)){ await F.updateDoc(F.doc(db,coll,it.id||it.code),{ownerUid:byEmail.get(em)}); changed=true; } } };
    await fixList('quizzes', await store.listQuizzes());
    await fixList('classes', await store.listClasses());
    await fixList('contests', await contestList());
    if(changed) bustCache();
  }catch{}
}
async function registerDevice(uid){ let id=localStorage.getItem('eq_device_id'); if(!id){ id='dev'+Date.now()+Math.floor(Math.random()*99999); localStorage.setItem('eq_device_id',id); }
  const ref=F.doc(db,'users',uid,'devices',id); const old=await F.getDoc(ref); const ip=await getIP();
  const prev=(old.exists()&&Array.isArray(old.data().logins))?old.data().logins:[];
  const logins=[{at:Date.now(), ip}, ...prev].slice(0,30); // Lich su dang nhap cua thiet bi (moi nhat truoc, giu 30 lan)
  await F.setDoc(ref,{ name:deviceName(), ip, userAgent:navigator.userAgent, firstLoginAt: old.exists()?old.data().firstLoginAt:Date.now(), lastLoginAt: Date.now(), logins }); }

// ---------- Thanh tài khoản + điều hướng ----------
const NAV_FEATURES = { library:'library', import:'upload', ai:'ai', classes:'classes', reports:'reports' };
function paintNav(){ document.querySelectorAll('[data-nav]').forEach(b=>{ const n=b.dataset.nav; if(n==='admin'||n==='home') return;
  if(!me){ b.style.display=''; return; } // Chua dang nhap: hien tat ca de thay/co biet va dang nhap
  let ok;
  if(n==='create') ok = can('create')||can('upload')||can('ai');
  else if(n==='contests') ok = can('host')||can('create');
  else { const f=NAV_FEATURES[n]; ok = f? can(f) : true; }
  b.style.display = ok? '' : 'none'; }); }
const nameClass = u => { if(!u) return 'uname-free'; if(u.role==='admin') return 'rainbow-text'; const pl=u.plan||'free'; return pl==='ultra'?'uname-ultra':pl==='pro'?'uname-pro':pl==='custom'?'uname-custom':'uname-free'; };
const faviconUrl = () => document.querySelector('link[rel~="icon"]')?.href || '';
const avatarHtml = (u, sz=30) => { const a=u?.avatar; if(a && a.startsWith('data:')) return `<img class="uavatar" src="${a}" style="width:${sz}px;height:${sz}px;border:2px solid #fff;box-shadow:0 1px 4px #0003;vertical-align:middle">`; if(a) return `<span style="font-size:${Math.round(sz*0.85)}px;line-height:1;vertical-align:middle">${a}</span>`; return `<img class="uavatar" src="${faviconUrl()}" style="width:${sz}px;height:${sz}px;border:2px solid #fff;box-shadow:0 1px 4px #0003;vertical-align:middle;border-radius:8px">`; };
function renderContact(){
  stopListen();
  app.innerHTML=`<div class="card join" style="max-width:480px"><h1>📞 Liên hệ tác giả</h1>
  <p class="small">Mọi thắc mắc, góp ý về PCQuiz, thầy/cô vui lòng liên hệ tác giả:</p>
  <div class="card" style="background:#f0fdf4;text-align:left">
    <p>📱 <b>Số điện thoại:</b> <a href="tel:0977722961" style="font-weight:800;color:#15803d;text-decoration:none">0977 722 961</a></p>
    <p>💬 <b>Zalo:</b> <b>0977 722 961</b></p>
    <div class="row"><a class="btn green grow" href="tel:0977722961" style="text-align:center;text-decoration:none">📞 Gọi ngay</a><a class="btn grow" href="https://zalo.me/0977722961" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;background:#0068ff">💬 Nhắn Zalo</a></div>
  </div>
  <button class="btn light" id="contactBack">← Về trang chủ</button></div>`;
  $('#contactBack').onclick=()=>renderHome();
}
const myDeviceId = () => { let id=localStorage.getItem('eq_device_id'); if(!id){ id='dev'+Date.now()+Math.floor(Math.random()*99999); localStorage.setItem('eq_device_id',id); } return id; };
function renderChangePassword(forced){
  if(!me) return renderLogin();
  stopListen();
  app.innerHTML=`<div class="card join" style="max-width:460px"><h1>🔑 Đổi mật khẩu</h1>
  ${forced?'<div class="notice">Mật khẩu của thầy/cô vừa được đặt lại (qua email hoặc bởi admin). Vui lòng đặt mật khẩu mới (khác mật khẩu cũ) để tiếp tục sử dụng.</div>':''}
  <input id="pwCur" type="password" placeholder="Mật khẩu hiện tại">
  <input id="pwNew" type="password" placeholder="Mật khẩu mới (ít nhất 6 ký tự)">
  <input id="pwNew2" type="password" placeholder="Nhập lại mật khẩu mới">
  <button class="btn green" style="width:100%" id="pwSave">💾 Đổi mật khẩu</button>
  ${forced?'':'<button class="btn light" style="width:100%;margin-top:8px" id="pwBack">← Quay lại</button>'}
  <p class="small" id="pwMsg"></p></div>`;
  const back=$('#pwBack'); if(back) back.onclick=()=>renderHome();
  $('#pwSave').onclick=async()=>{ const cur=$('#pwCur').value, nw=$('#pwNew').value, nw2=$('#pwNew2').value;
    if(!cur||nw.length<6) return alert('Thầy/cô nhập mật khẩu hiện tại và mật khẩu mới ít nhất 6 ký tự nhé!');
    if(nw!==nw2) return alert('Mật khẩu mới nhập lại chưa khớp.');
    if(nw===cur) return alert('Mật khẩu mới phải khác mật khẩu cũ.');
    if(DEMO){ me.forcePwChange=false; alert('Đã đổi mật khẩu (bản demo).'); renderHome(); return; }
    try{ const user=auth.currentUser; const cred=A.EmailAuthProvider.credential(user.email, cur); await A.reauthenticateWithCredential(user, cred); await A.updatePassword(user, nw);
      if(me.forcePwChange){ await F.updateDoc(F.doc(db,'users',me.uid),{forcePwChange:false}); me.forcePwChange=false; }
      alert('✔ Đổi mật khẩu thành công!'); renderHome();
    }catch(e){ alert('Đổi mật khẩu chưa được: '+(['auth/wrong-password','auth/invalid-credential'].includes(e.code)?'Mật khẩu hiện tại chưa đúng.':e.message)); } };
}
function renderProfile(){
  if(!me) return renderLogin();
  if(!can('avatar')){ alert('Tài khoản của bạn chưa được cấp quyền đổi avatar. Vui lòng liên hệ admin để được cấp quyền.'); return; }
  stopListen();
  let av = me.avatar||'';
  app.innerHTML = `<div class="card join" style="max-width:540px"><h1>🖼️ Avatar của tôi</h1>
  <div id="profPrev" style="margin:12px 0">${avatarHtml({avatar:av}, 88)}</div>
  <p class="small">Chọn một hình đại diện có sẵn:</p>
  ${avatarPickerHtml('profAvPick')}
  <p class="small" style="margin-top:16px">Hoặc tải ảnh của riêng mình lên:</p>
  <input type="file" accept="image/*" id="profFile">
  <div class="row" style="justify-content:center;margin-top:12px"><button class="btn green" id="profSave">💾 Lưu avatar</button><button class="btn light" id="profRemove">Xóa avatar</button></div>
  <p class="small" id="profMsg"></p></div>`;
  const getAv = wireAvatarPicker('profAvPick');
  if (av && AVATARS.includes(av)){ const cur=app.querySelector(`#profAvPick [data-av="${av}"]`); if(cur) cur.click(); }
  app.querySelectorAll('#profAvPick [data-av]').forEach(b=>b.addEventListener('click',()=>{ av=b.dataset.av; $('#profPrev').innerHTML=avatarHtml({avatar:av},88); }));
  $('#profFile').onchange=async e=>{ const f=e.target.files[0]; if(!f) return; av=await compressImage(f,256); $('#profPrev').innerHTML=avatarHtml({avatar:av},88); };
  $('#profRemove').onclick=()=>{ av=''; $('#profPrev').innerHTML=avatarHtml({avatar:''},88); };
  $('#profSave').onclick=async()=>{ const final = av;
    if (DEMO){ me.avatar=final; }
    else { await F.updateDoc(F.doc(db,'users',me.uid), { avatar: final }); me.avatar=final; }
    paintAuth(); $('#profMsg').textContent='✔ Đã lưu avatar mới!'; };
}
function paintAuth(){ const el=$('#authArea'); if(!el) return; paintNav();
  const lg0=$('#logoHome'); if(lg0){ lg0.onclick=()=>{ if(me?.role==='admin'){ stopListen(); renderAdmin('members'); } }; lg0.style.cursor = me?.role==='admin' ? 'pointer' : 'default'; lg0.title = me?.role==='admin' ? 'Bấm để mở Quản trị' : ''; }
  el.innerHTML = me ? `<span style="position:relative;display:inline-block;text-align:left"><span style="display:inline-flex;align-items:center;gap:7px"><span id="myAvatar" ${can('avatar')?'style="cursor:pointer" title="Bấm để đổi avatar"':''}>${avatarHtml(me,30)}</span><span id="myName" class="${nameClass(me)}" style="cursor:pointer" title="Bấm để xem thông tin tài khoản">${esc(me.displayName||me.email)} ▾</span></span><span id="userMenu" style="display:none;position:absolute;right:0;top:calc(100% + 10px);background:#fff;border:2px solid #e9d5ff;border-radius:12px;box-shadow:0 12px 32px #0003;padding:12px 14px;min-width:240px;z-index:3000"><span class="small" style="display:block">Gói thành viên: <b class="${nameClass(me)}">${esc(myPlan().name)}</b></span><span class="small" style="display:block;margin-top:4px">Hạn sử dụng: <b>${me.expiresAt?fmtDate(me.expiresAt):'Không giới hạn'}</b></span>${me.role==='admin'?'<span class="small" style="display:block;margin-top:4px">Vai trò: <b>👑 Admin</b></span>':''}<button id="menuPw" class="btn light" style="width:100%;margin-top:10px;padding:7px 10px;font-size:14px">🔑 Đổi mật khẩu</button><button id="menuContact" class="btn light" style="width:100%;margin-top:10px;padding:7px 10px;font-size:14px">📞 Liên hệ tác giả</button><button id="menuLogout" class="btn red" style="width:100%;margin-top:10px;padding:7px 10px;font-size:14px">🚪 Đăng xuất</button></span></span>`
                    : `<button id="loginBtn">Đăng nhập</button> <button id="regBtn">Đăng ký</button>`;
  if (me){ $('#menuLogout').onclick=async()=>{ stopListen(); if(!DEMO) await A.signOut(auth); me=null; paintAuth(); renderHome(); };
    const avEl=$('#myAvatar'); if(avEl && can('avatar')) avEl.onclick=()=>renderProfile();
    const mc=$('#menuContact'); if(mc) mc.onclick=()=>{ const m=document.getElementById('userMenu'); if(m) m.style.display='none'; renderContact(); };
    const mp=$('#menuPw'); if(mp) mp.onclick=()=>{ const m=document.getElementById('userMenu'); if(m) m.style.display='none'; renderChangePassword(false); };
    const nm=$('#myName'), um=$('#userMenu');
    if(nm&&um){ nm.onclick=e=>{ e.stopPropagation(); um.style.display = um.style.display==='none' ? 'block' : 'none'; };
      if(window.__umClose) document.removeEventListener('click', window.__umClose);
      window.__umClose = e=>{ const m=document.getElementById('userMenu'); if(m && !m.contains(e.target)) m.style.display='none'; };
      document.addEventListener('click', window.__umClose); } }
  else { $('#loginBtn').onclick=()=>renderLogin(); $('#regBtn').onclick=()=>renderRegister(); }
}
document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{ stopListen(); const n=b.dataset.nav;
  if(n==='home') renderHome();
  else if(n==='admin'){ if(me?.role==='admin') renderAdmin('members'); else alert('Mục này chỉ dành cho admin.'); }
  else if(n==='library'){ if(requireLogin('library')) renderLibrary(); }
  else if(n==='create'){ if(requireLogin()) renderCreateHub(); }
  else if(n==='import'){ if(requireLogin('upload')) renderImport(); }
  else if(n==='ai'){ if(requireLogin('ai')) renderAI(); }
  else if(n==='classes'){ if(requireLogin('classes')) renderClasses(); }
  else if(n==='contests'){ if(requireLogin()) renderContestHub(); }
  else if(n==='reports'){ if(requireLogin('reports')) renderReports(); }
});

// ---------- Đăng ký / Đăng nhập ----------
function renderRegister(msg){
  const stL = window.__siteSettings||{};
  if (stL.regLock && !DEMO){ app.innerHTML=`<div class="card join"><h1>🔒 Đăng ký đang tạm khóa</h1><p class="small">Hệ thống hiện không mở đăng ký tài khoản mới. Thầy/cô vui lòng liên hệ tác giả để được hỗ trợ tạo tài khoản.</p><button class="btn green" style="width:100%" id="lkContact">📞 Liên hệ tác giả</button><p class="small">Đã có tài khoản? <a href="#" id="goLogin2">Đăng nhập</a></p></div>`;
    $('#lkContact').onclick=()=>renderContact(); $('#goLogin2').onclick=e=>{e.preventDefault();renderLogin();}; return; }
  app.innerHTML=`<div class="card join"><h1>📝 Đăng ký tài khoản giáo viên</h1>${msg?`<div class="notice">${esc(msg)}</div>`:''}
  <input id="rn" placeholder="Họ và tên của thầy/cô"><input id="re" type="email" placeholder="Email"><input id="rp" type="password" placeholder="Mật khẩu (ít nhất 6 ký tự)">
  <button class="btn green" style="width:100%" id="doReg">Đăng ký</button>
  ${(window.__siteSettings||{}).regFree?'<p class="small">Hệ thống đang mở <b>đăng ký tự do</b>: đăng ký xong là đăng nhập dùng ngay với <b>gói Free</b>, không cần chờ phê duyệt.</p>':'<p class="small">Sau khi đăng ký, tài khoản ở trạng thái <b>chờ phê duyệt</b>. Admin duyệt xong thầy/cô mới đăng nhập được, và khi được duyệt sẽ tự động dùng <b>gói Free</b>.</p>'}
  <p class="small">Đã có tài khoản? <a href="#" id="goLogin">Đăng nhập</a></p></div>`;
  $('#goLogin').onclick=e=>{e.preventDefault();renderLogin();};
  $('#doReg').onclick=async()=>{ const name=$('#rn').value.trim(), email=$('#re').value.trim(), pass=$('#rp').value;
    if(!name||!email||pass.length<6) return alert('Thầy/cô nhập họ tên, email và mật khẩu ít nhất 6 ký tự nhé!');
    if(DEMO) return alert('Bản demo chưa nối Firebase nên chưa đăng ký được.');
    const st2 = window.__siteSettings||{};
    if (st2.regLock) return renderRegister();
    const devId = myDeviceId(); const ip = await getIP();
    const ipKey = (ip && ip!=='Không rõ') ? 'regip_' + await markerHash(ip) : '';
    const devDoc = await F.getDoc(F.doc(db,'plans','regdev_'+devId));
    const ipDoc = ipKey ? await F.getDoc(F.doc(db,'plans',ipKey)) : null;
    if (devDoc.exists() || (ipDoc && ipDoc.exists())){
      app.innerHTML=`<div class="card join"><h1>⚠️ Đăng ký thất bại</h1><div class="notice">Hệ thống nghi ngờ bạn Spam tài khoản, quá trình đăng ký thất bại.</div><p class="small">Mỗi thiết bị / địa chỉ IP chỉ được đăng ký 01 tài khoản. Nếu thầy/cô cho rằng đây là nhầm lẫn, vui lòng liên hệ tác giả để được hỗ trợ:</p><button class="btn green" style="width:100%" id="spamContact">📞 Liên hệ tác giả</button><p class="small"><a href="#" id="spamHome">← Về trang chủ</a></p></div>`;
      $('#spamContact').onclick=()=>renderContact(); $('#spamHome').onclick=e=>{e.preventDefault();renderHome();}; return; }
    window.__registering=true;
    try{ const cred=await A.createUserWithEmailAndPassword(auth,email,pass);
      let bootExists=false; try{ bootExists=(await F.getDoc(F.doc(db,'plans','bootstrap'))).exists(); }catch{}
      const isFirstAdmin = !bootExists || ADMIN_EMAILS.includes(email.toLowerCase());
      const profile={ email, displayName:name, role:isFirstAdmin?'admin':'teacher', status:(isFirstAdmin||st2.regFree)?'approved':'pending',
        plan:'free', features:defaultFeatures(), expiresAt:isFirstAdmin?null:Date.now()+365*24*3600*1000, createdAt:Date.now(), lastLoginAt:0 };
      if (isFirstAdmin && !bootExists){ const batch=F.writeBatch(db); batch.set(F.doc(db,'users',cred.user.uid),profile); batch.set(F.doc(db,'plans','bootstrap'),{uid:cred.user.uid,email,at:Date.now()}); await batch.commit(); }
      else await F.setDoc(F.doc(db,'users',cred.user.uid),profile);
      try{ await F.setDoc(F.doc(db,'plans','regdev_'+devId),{ at:Date.now() }); if(ipKey) await F.setDoc(F.doc(db,'plans',ipKey),{ at:Date.now() }); }catch{}
      window.__regMsg = (isFirstAdmin?'Đăng ký thành công! Đây là tài khoản admin đầu tiên nên đã được duyệt sẵn — thầy/cô đăng nhập luôn nhé.':(st2.regFree?'Đăng ký thành công! Hệ thống đang mở đăng ký tự do nên tài khoản dùng được ngay với gói Free — thầy/cô đăng nhập luôn nhé.':'Đăng ký thành công! Tài khoản đang chờ admin phê duyệt. Khi được duyệt, tài khoản tự động dùng gói Free.'));
      window.__registering=false;
      await A.signOut(auth);
      if (window.__regMsg){ const m=window.__regMsg; window.__regMsg=null; renderLogin(m); }
    }catch(e){ window.__registering=false; alert('Đăng ký chưa được: '+(e.code==='auth/email-already-in-use'?'Email này đã được đăng ký.':e.message)); } };
}
function renderLogin(msg){
  app.innerHTML=`<div class="card join"><h1>🔐 Đăng nhập</h1>${msg?`<div class="notice">${esc(msg)}</div>`:''}
  <input id="le" type="email" placeholder="Email"><input id="lp" type="password" placeholder="Mật khẩu">
  <button class="btn green" style="width:100%" id="doLogin">Đăng nhập</button>
  <button class="btn light" style="width:100%;margin-top:8px" id="forgotBtn">🔑 Quên mật khẩu</button>
  <div id="forgotBox" style="display:none;margin-top:10px"><div class="notice">Nhập email tài khoản — hệ thống sẽ gửi <b>email đặt lại mật khẩu chính thức của Firebase</b> tới địa chỉ đó. Sau khi đặt lại mật khẩu qua email và đăng nhập lại, hệ thống sẽ yêu cầu thầy/cô <b>đổi mật khẩu mới ngay trong ứng dụng</b> mới dùng tiếp được.</div><input id="fe" type="email" placeholder="Email tài khoản"><button class="btn green" style="width:100%" id="forgotSend">📧 Gửi email đặt lại mật khẩu</button><p class="small" id="forgotMsg"></p><p class="small">Không nhận được email? Kiểm tra hộp thư rác, hoặc <a href="#" id="forgotContact">liên hệ tác giả</a>.</p></div>
  <p class="small">Chưa có tài khoản? <a href="#" id="goReg">Đăng ký</a> (cần admin phê duyệt)</p>
  <p class="small">Học sinh không cần tài khoản — nhập mã PIN ở Trang chủ để vào chơi.</p></div>`;
  $('#goReg').onclick=e=>{e.preventDefault();renderRegister();};
  $('#forgotBtn').onclick=()=>{ $('#forgotBox').style.display='block'; $('#fe').value=$('#le').value; };
  $('#forgotContact').onclick=e=>{e.preventDefault();renderContact();};
  $('#forgotSend').onclick=async()=>{ const email=($('#fe').value.trim()||$('#le').value.trim()); if(!email) return alert('Thầy/cô nhập email tài khoản nhé!');
    if(DEMO) return alert('Bản demo chưa nối Firebase.');
    try{ await A.sendPasswordResetEmail(auth,email);
      try{ await F.setDoc(F.doc(db,'plans','pwreset_'+await markerHash(email)), { at:Date.now() }); }catch{}
      $('#forgotMsg').textContent='✔ Đã gửi email đặt lại mật khẩu tới '+email+'. Thầy/cô mở email và bấm vào liên kết trong thư để đặt lại mật khẩu nhé.';
    }catch(e){ alert('Chưa gửi được email: '+(e.code==='auth/user-not-found'?'Email này chưa được đăng ký.':e.message)); } };
  $('#doLogin').onclick=async()=>{ const email=$('#le').value.trim(), pass=$('#lp').value;
    if(!email||!pass) return alert('Thầy/cô nhập email và mật khẩu nhé!'); if(DEMO) return alert('Bản demo chưa nối Firebase.');
    try{ await A.signInWithEmailAndPassword(auth,email,pass); }
    catch(e){ alert('Đăng nhập chưa được: '+(['auth/invalid-credential','auth/wrong-password','auth/user-not-found'].includes(e.code)?'Sai email hoặc mật khẩu.':e.message)); } };
}

// ---------- Lớp dữ liệu quiz / phiên chơi / lớp học ----------
// Bộ nhớ đệm trong phiên: danh sách đề/lớp/cuộc thi chỉ tải lại khi có thay đổi hoặc sau 60 giây,
// và với giáo viên thường chỉ truy vấn đúng dữ liệu của mình (ownerUid) thay vì tải toàn bộ hệ thống.
const __cache = { key:'', quizzes:null, quizzesAt:0, classes:null, classesAt:0, contests:null, contestsAt:0 };
function bustCache(){ __cache.quizzes=null; __cache.classes=null; __cache.contests=null; }
const store = {
  async createQuiz(q){ if(DEMO){ const id='q'+Date.now(); const all=JSON.parse(localStorage.getItem('eq_quizzes')||'[]'); all.push({id,...q}); localStorage.setItem('eq_quizzes',JSON.stringify(all)); return id; }
    const r=await F.addDoc(F.collection(db,'quizzes'),{...q,createdAt:F.serverTimestamp()}); bustCache(); return r.id; },
  async listQuizzes(){ if(DEMO) return JSON.parse(localStorage.getItem('eq_quizzes')||'[]');
    const ck=(me?.uid||'')+'|'+(me?.role||''); if(__cache.quizzes && __cache.key===ck && Date.now()-__cache.quizzesAt<60000) return __cache.quizzes;
    let out;
    if(me?.role==='admin'){ const s=await F.getDocs(F.query(F.collection(db,'quizzes'),F.orderBy('createdAt','desc'))); out=s.docs.map(d=>({id:d.id,...d.data()})); }
    else if(!me?.uid){ out=[]; }
    else { const s=await F.getDocs(F.query(F.collection(db,'quizzes'),F.where('ownerUid','==',me.uid))); out=s.docs.map(d=>({id:d.id,...d.data()}));
      const ts=q=>q.createdAt?.seconds? q.createdAt.seconds*1000 : (typeof q.createdAt==='number'? q.createdAt : 0);
      out.sort((a,b)=>ts(b)-ts(a)); }
    __cache.key=ck; __cache.quizzes=out; __cache.quizzesAt=Date.now(); return out; },
  async getQuiz(id){ if(DEMO) return (await this.listQuizzes()).find(q=>q.id===id);
    const d=await F.getDoc(F.doc(db,'quizzes',id)); return d.exists()?{id:d.id,...d.data()}:null; },
  async updateQuiz(id, data){ if(DEMO){ const all=JSON.parse(localStorage.getItem('eq_quizzes')||'[]'); const i=all.findIndex(q=>q.id===id); if(i>=0){ all[i]={...all[i],...data}; localStorage.setItem('eq_quizzes',JSON.stringify(all)); } return; }
    await F.updateDoc(F.doc(db,'quizzes',id), data); bustCache(); },
  async flagCheat(pin, playerId, qIdx){
    if(DEMO){ const arr=await this.listPlayers(pin); const p=arr.find(x=>x.id===playerId); if(!p||p.cheats?.[qIdx]) return; p.cheats={...(p.cheats||{}),[qIdx]:true}; p.cheatCount=(p.cheatCount||0)+1; localStorage.setItem('eq_players_'+pin,JSON.stringify(arr)); window.dispatchEvent(new Event('eq-change')); return; }
    const ref=F.doc(db,'sessions',pin,'players',playerId); const sn=await F.getDoc(ref); if(!sn.exists()||sn.data().cheats?.[qIdx]) return;
    await F.updateDoc(ref,{ cheatCount:(sn.data().cheatCount||0)+1, [`cheats.${qIdx}`]:true }); },
  async createSession(quiz, customPin){
    let pin='';
    if (customPin){
      pin=normalizeRoomCode(customPin); if(!pin) throw new Error('Mã PIN tự đặt gồm 4–10 ký tự chữ hoặc số (ví dụ 123456, LOP5A1), không dấu, không khoảng trắng.');
      if (await contestGet(pin)) throw new Error('Mã PIN '+pin+' đã được dùng cho một cuộc thi hoặc bài tập. Thầy/cô chọn mã khác nhé!');
      const old=await this.getSession(pin);
      if (old && old.status!=='closed' && old.status!=='finished') throw new Error('Mã PIN '+pin+' đang được dùng cho một phòng trực tiếp khác. Thầy/cô chọn mã khác nhé!');
      if (old) await deleteSessionRoom(pin);
    } else {
      for(let i=0;i<12;i++){ const c=String(Math.floor(100000+Math.random()*900000)); if(!(await contestGet(c)) && !(await this.getSession(c))){ pin=c; break; } }
      if(!pin) pin=String(Math.floor(100000+Math.random()*900000));
    }
    const data={quizId:quiz.id,title:quiz.title,questions:quiz.questions,status:'lobby',currentQuestion:-1,questionStartedAt:0,createdAt:Date.now(),hostUid:me?.uid||'',cover:quiz.cover||'',coverFade:quiz.coverFade??80,contestBg:quiz.contestBg||'',bgFade:quiz.bgFade??85};
    if(DEMO){ localStorage.setItem('eq_session_'+pin,JSON.stringify(data)); localStorage.setItem('eq_players_'+pin,'[]'); }
    else await F.setDoc(F.doc(db,'sessions',pin),{...data,createdAt:F.serverTimestamp()}); return pin; },
  async getSession(pin){ if(DEMO){ const v=localStorage.getItem('eq_session_'+pin); return v?JSON.parse(v):null; }
    const s=await F.getDoc(F.doc(db,'sessions',pin)); return s.exists()?s.data():null; },
  async setSession(pin,patch){ if(DEMO){ const cur=await this.getSession(pin); localStorage.setItem('eq_session_'+pin,JSON.stringify({...cur,...patch})); window.dispatchEvent(new Event('eq-change')); }
    else await F.updateDoc(F.doc(db,'sessions',pin),patch); },
  async join(pin,nickname,avatar){ const id='p'+(crypto.randomUUID?crypto.randomUUID().replace(/-/g,'').slice(0,24):Date.now().toString(36)+Math.random().toString(36).slice(2,14)); const p={nickname,avatar:avatar||'🙂',score:0,streak:0,answers:{},cheatCount:0,cheats:{},joinedAt:Date.now()};
    if(DEMO){ const arr=JSON.parse(localStorage.getItem('eq_players_'+pin)||'[]'); arr.push({id,...p}); localStorage.setItem('eq_players_'+pin,JSON.stringify(arr)); window.dispatchEvent(new Event('eq-change')); }
    else await F.setDoc(F.doc(db,'sessions',pin,'players',id),p); return id; },
  async listPlayers(pin){ if(DEMO) return JSON.parse(localStorage.getItem('eq_players_'+pin)||'[]');
    const s=await F.getDocs(F.collection(db,'sessions',pin,'players')); return s.docs.map(d=>({id:d.id,...d.data()})); },
  async getPlayer(pin,id){ if(DEMO){ const arr=await this.listPlayers(pin); return arr.find(x=>x.id===id)||null; }
    const d=await F.getDoc(F.doc(db,'sessions',pin,'players',id)); return d.exists()?{id:d.id,...d.data()}:null; },
  async topPlayers(pin,n){ if(DEMO){ const arr=await this.listPlayers(pin); return arr.sort((a,b)=>(b.score||0)-(a.score||0)).slice(0,n); }
    try{ const s=await F.getDocs(F.query(F.collection(db,'sessions',pin,'players'), F.orderBy('score','desc'), F.limit(n))); return s.docs.map(d=>({id:d.id,...d.data()})); }
    catch{ const arr=await this.listPlayers(pin); return arr.sort((a,b)=>(b.score||0)-(a.score||0)).slice(0,n); } },
  async countPlayersAbove(pin,score){ if(DEMO){ const arr=await this.listPlayers(pin); return arr.filter(x=>(x.score||0)>score).length; }
    try{ const c=await F.getCountFromServer(F.query(F.collection(db,'sessions',pin,'players'), F.where('score','>',score))); return c.data().count; }
    catch{ const arr=await this.listPlayers(pin); return arr.filter(x=>(x.score||0)>score).length; } },
  async answer(pin,playerId,qIdx,choice,points,correct){
    if(DEMO){ const arr=await this.listPlayers(pin); const p=arr.find(x=>x.id===playerId); if(!p||p.answers[qIdx])return; p.answers[qIdx]={choice,points,correct}; p.score+=points; p.streak=correct?p.streak+1:0; localStorage.setItem('eq_players_'+pin,JSON.stringify(arr)); window.dispatchEvent(new Event('eq-change')); }
    else { const ref=F.doc(db,'sessions',pin,'players',playerId); const s=await F.getDoc(ref); if(!s.exists()||s.data().answers?.[qIdx])return; const d=s.data();
      await F.updateDoc(ref,{score:(d.score||0)+points, streak:correct?(d.streak||0)+1:0, [`answers.${qIdx}`]:{choice,points,correct}}); } },
  onSession(pin,cb){ if(DEMO){ window.addEventListener('eq-change',async()=>cb(await this.getSession(pin))); cb(this.getSession(pin)); }
    else unsubs.push(F.onSnapshot(F.doc(db,'sessions',pin),async s=>cb(s.exists()?s.data():null))); },
  onPlayers(pin,cb){ if(DEMO){ window.addEventListener('eq-change',async()=>cb(await this.listPlayers(pin))); this.listPlayers(pin).then(cb); }
    else unsubs.push(F.onSnapshot(F.collection(db,'sessions',pin,'players'),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))))); },
  async listClasses(){ if(DEMO) return JSON.parse(localStorage.getItem('eq_classes')||'[]');
    const ck=(me?.uid||'')+'|'+(me?.role||''); if(__cache.classes && __cache.key===ck && Date.now()-__cache.classesAt<60000) return __cache.classes;
    let out;
    if(me?.role==='admin'){ const s=await F.getDocs(F.collection(db,'classes')); out=s.docs.map(d=>({id:d.id,...d.data()})); }
    else if(!me?.uid){ out=[]; }
    else { const s=await F.getDocs(F.query(F.collection(db,'classes'),F.where('ownerUid','==',me.uid))); out=s.docs.map(d=>({id:d.id,...d.data()})); }
    __cache.key=ck; __cache.classes=out; __cache.classesAt=Date.now(); return out; },
  async getClass(id){ if(DEMO){ const all=await this.listClasses(); return all.find(c=>c.id===id)||null; }
    const d=await F.getDoc(F.doc(db,'classes',id)); return d.exists()?{id:d.id,...d.data()}:null; },
  async saveClass(c){ if(DEMO){ const all=await this.listClasses(); if(c.id){ const i=all.findIndex(x=>x.id===c.id); all[i]=c; } else { c.id='c'+Date.now(); all.push(c); } localStorage.setItem('eq_classes',JSON.stringify(all)); return c.id; }
    if(c.id){ await F.updateDoc(F.doc(db,'classes',c.id),c); bustCache(); return c.id; } const r=await F.addDoc(F.collection(db,'classes'),{...c,createdAt:F.serverTimestamp()}); bustCache(); return r.id; },
  async deleteQuiz(id){ if(DEMO){ localStorage.setItem('eq_quizzes', JSON.stringify((await this.listQuizzes()).filter(x=>x.id!==id))); } else { await F.deleteDoc(F.doc(db,'quizzes',id)); bustCache(); } },
  async deleteClass(id){ if(DEMO){ localStorage.setItem('eq_classes',JSON.stringify((await this.listClasses()).filter(x=>x.id!==id))); } else { await F.deleteDoc(F.doc(db,'classes',id)); bustCache(); } }
};
async function checkQuizLimits(newQuestionsCount, excludeId){
  const limQ=limit('maxQuizzes'); if(limQ>0){ const mine=(await store.listQuizzes()).filter(q=>q.ownerUid===me.uid && q.id!==excludeId); if(mine.length>=limQ) return `Gói ${myPlan().name} chỉ cho tạo tối đa ${limQ} bộ đề. Thầy/cô nâng cấp gói hoặc liên hệ admin.`; }
  const limN=limit('maxQuestions'); if(limN>0 && newQuestionsCount>limN) return `Gói ${myPlan().name} chỉ cho tối đa ${limN} câu cho 1 bộ đề (bộ này có ${newQuestionsCount} câu).`;
  return true;
}

// ---------- Trang chủ ----------

const AVATARS = ['🦊','🐼','🦄','🐶','🐱','🦁','🐸','🐵','🦉','🐙','🦖','🐳','🍕','🚀','⭐','🎧','🌈','⚽'];
const shuffleArr = a => { const x=[...a]; for(let i=x.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [x[i],x[j]]=[x[j],x[i]]; } return x; };
function pickHomeworkQuestions(ct){
  const all = Array.isArray(ct?.questions) ? ct.questions : [];
  const wanted = ct?.numQuestions>0 ? Math.min(ct.numQuestions, all.length) : all.length;
  return shuffleArr(all).slice(0,wanted).map(q=>{
    const base = q.type==='tf' ? (Array.isArray(q.answers)&&q.answers.length ? q.answers : ['Đúng','Sai']) : q.answers;
    if (!Array.isArray(base) || base.length<2) return q;
    const idxs = shuffleArr(base.map((_,j)=>j));
    return {...q, answers: idxs.map(j=>base[j]), correct: idxs.indexOf(q.correct)};
  });
}
function avatarPickerHtml(id){ return `<div class="row" id="${id}" style="justify-content:center;gap:6px">${AVATARS.map((a,i)=>`<button type="button" class="btn ${i===0?'':'light'}" data-av="${a}" style="font-size:26px;padding:6px 10px">${a}</button>`).join('')}</div>`; }
function wireAvatarPicker(id){ let sel = AVATARS[0]; const box = document.getElementById(id); if(!box) return ()=>sel;
  box.querySelectorAll('[data-av]').forEach(b=>b.onclick=()=>{ sel=b.dataset.av; box.querySelectorAll('[data-av]').forEach(x=>x.classList.add('light')); b.classList.remove('light'); });
  return ()=>sel; }
// ---------- Vào phòng bằng liên kết / mã QR (không cần nhập mã) ----------
// Liên kết vào phòng có dạng: <địa chỉ trang>?code=123456 — mở liên kết hoặc quét mã QR là vào thẳng màn hình nhập biệt danh/avatar.
function roomLink(code){ return location.origin + location.pathname + '?code=' + encodeURIComponent(code); }
function normalizeRoomCode(text){ const t=String(text||'').trim().toUpperCase().replace(/\s+/g,''); return /^[A-Z0-9]{4,10}$/.test(t)?t:''; }
function extractRoomCode(text){
  const t = String(text||'').trim(); if(!t) return '';
  const m = t.match(/[?&#](?:code|pin|room)=([A-Za-z0-9]{4,10})\b/); if (m) return m[1].toUpperCase();
  const whole = normalizeRoomCode(t); if (whole) return whole;
  const d = t.match(/\b(\d{6})\b/); return d ? d[1] : '';
}
async function deleteSessionRoom(code){
  if (DEMO){ localStorage.removeItem('eq_session_'+code); localStorage.removeItem('eq_players_'+code); return; }
  const ps = await F.getDocs(F.collection(db,'sessions',code,'players'));
  for (let i=0;i<ps.docs.length;i+=400){ const batch=F.writeBatch(db); ps.docs.slice(i,i+400).forEach(d=>batch.delete(d.ref)); await batch.commit(); }
  await F.deleteDoc(F.doc(db,'sessions',code));
}
function qrImgHtml(code, size){
  const s = size||180;
  return `<img alt="Mã QR vào phòng ${esc(code)}" width="${s}" height="${s}" style="background:#fff;border:1px solid #ddd;border-radius:10px;padding:4px" src="https://api.qrserver.com/v1/create-qr-code/?size=${s}x${s}&margin=6&data=${encodeURIComponent(roomLink(code))}">`;
}
async function copyRoomLink(code, btn){
  const link = roomLink(code);
  try{ await navigator.clipboard.writeText(link); }
  catch{ const ta=document.createElement('textarea'); ta.value=link; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); }catch{} ta.remove(); }
  if (btn){ const old=btn.textContent; btn.textContent='✔ Đã chép liên kết'; setTimeout(()=>{ btn.textContent=old; },2000); }
}
function shareRoomHtml(code, size){
  return `<div style="margin-top:12px"><p class="small" style="margin:4px 0"><b>📱 Vào phòng ngay không cần nhập mã:</b> học sinh quét mã QR bằng camera điện thoại, hoặc bấm vào liên kết được gửi (Zalo, tin nhắn…):</p>
  ${qrImgHtml(code, size)}
  <input readonly value="${esc(roomLink(code))}" onclick="this.select()" style="text-align:center;margin-top:8px;font-size:13px">
  <div class="row" style="justify-content:center;margin-top:6px"><button class="btn light" type="button" data-copylink="${esc(code)}">🔗 Sao chép liên kết vào phòng</button></div></div>`;
}
function wireShareRoom(root){
  (root||app).querySelectorAll('[data-copylink]').forEach(b=>b.onclick=()=>copyRoomLink(b.dataset.copylink, b));
}
async function enterRoomByCode(code){
  const s = await store.getSession(code); if (s){ if (s.status==='closed'||s.status==='finished'){ alert('🚪 Phòng thi này đã đóng. Em hỏi thầy/cô để biết thêm nhé!'); return; } return renderJoinSetup(code); }
  const ct = await contestGet(code); if (ct) return renderContestGate(code);
  alert('Không tìm thấy phòng nào với mã này. Em kiểm tra lại mã giúp thầy/cô nhé!');
  return false;
}
// Bắt đầu phòng trực tiếp: người có quyền "Tự đặt mã phòng" được chọn mã PIN riêng, còn lại dùng mã ngẫu nhiên như cũ
async function startLive(quiz){
  if (!can('customCode')){ renderHost(await store.createSession(quiz)); return; }
  app.innerHTML=`<div class="card center"><h1>📺 Tổ chức trực tiếp</h1><p><b>${esc(quiz.title)}</b> • ${quiz.questions.length} câu</p>
  <label class="small" style="text-align:left;display:block"><b>Mã PIN tự đặt (không bắt buộc)</b> — 4–10 ký tự chữ hoặc số, ví dụ 123456 hoặc LOP5A1. Để trống thì hệ thống tự tạo mã 6 số.</label>
  <input id="livePin" placeholder="Để trống = mã ngẫu nhiên" maxlength="10" style="text-align:center;font-size:20px;font-weight:800;letter-spacing:2px;text-transform:uppercase">
  <div class="row" style="justify-content:center;margin-top:10px"><button class="btn green" id="liveGo">▶ Bắt đầu phòng chờ</button><button class="btn light" id="liveBack">← Quay lại thư viện</button></div></div>`;
  $('#liveBack').onclick=()=>renderLibrary();
  $('#liveGo').onclick=async()=>{ const raw=$('#livePin').value.trim(); const pin=raw?normalizeRoomCode(raw):''; if(raw&&!pin) return alert('Mã PIN tự đặt gồm 4–10 ký tự chữ hoặc số (ví dụ 123456, LOP5A1), không dấu, không khoảng trắng.');
    try{ renderHost(await store.createSession(quiz, pin||undefined)); }catch(e){ alert(e.message); } };
}
// Mở liên kết ?code=... là tự vào phòng ngay (chỉ xử lý 1 lần khi trang vừa tải)
function maybeDeepLink(){
  if (window.__eqDlDone) return false;
  const code = extractRoomCode(location.href);
  if (!code) return false;
  window.__eqDlDone = true;
  try{ history.replaceState(null,'',location.pathname); }catch{}
  enterRoomByCode(code);
  return true;
}
// Học sinh lỡ tải lại trang khi đang chơi trực tiếp: tự vào lại đúng phòng, đúng tài khoản người chơi cũ (chỉ xử lý 1 lần khi trang vừa tải)
async function maybeResumeLive(){
  if (window.__eqResumeDone) return; window.__eqResumeDone = true;
  let saved = null;
  try{ saved = JSON.parse(localStorage.getItem('eq_resume_live')||'null'); }catch{}
  if (!saved?.pin || !saved?.playerId) return;
  if (Date.now() - (saved.at||0) > 6*3600*1000){ try{ localStorage.removeItem('eq_resume_live'); }catch{} return; }
  try{
    const s = await store.getSession(saved.pin);
    if (!s || s.status==='finished'){ try{ localStorage.removeItem('eq_resume_live'); }catch{} return; }
    const meP = await store.getPlayer(saved.pin, saved.playerId);
    if (!meP){ try{ localStorage.removeItem('eq_resume_live'); }catch{} return; }
    renderPlayer(saved.pin, saved.playerId);
  }catch{}
}

// Man hinh nhap biet danh + chon avatar cho phong choi truc tiep (PIN)
function renderJoinSetup(pin){
  app.innerHTML = `<div class="card join"><h1>🎮 Sắp vào phòng rồi!</h1><p class="small">Mã phòng: <b>${pin}</b> • Em nhập biệt danh và chọn một avatar ngộ nghĩnh nhé</p>
  <input id="jnick" placeholder="Biệt danh của em" maxlength="30">
  <p class="small" style="text-align:left;margin:10px 0 4px"><b>Chọn avatar:</b></p>${avatarPickerHtml('avPick')}
  <button class="btn green" style="width:100%;margin-top:14px" id="readyBtn">✔ Sẵn sàng</button></div>`;
  const getAv = wireAvatarPicker('avPick');
  $('#readyBtn').onclick = async()=>{ const nick = $('#jnick').value.trim(); if(!nick) return alert('Em nhập biệt danh trước nhé!');
    const ss = await store.getSession(pin); if(ss && (ss.status==='closed'||ss.status==='finished')) return alert('🚪 Phòng thi này đã đóng.');
    const pid = await store.join(pin, nick, getAv());
    try{ localStorage.setItem('eq_resume_live', JSON.stringify({ pin, playerId: pid, nick, at: Date.now() })); }catch{}
    renderPlayer(pin, pid); };
}
function renderHome(){
  app.innerHTML=`${DEMO?'<div class="notice"><b>Đang ở chế độ demo.</b></div>':''}
  <div class="card join"><h1>🎓 PCQuiz</h1><p class="small">Nhập mã phòng do giáo viên cung cấp — mã PIN trò chơi hay mã phòng thi đều dùng chung ô này, không cần tài khoản. Có liên kết vào phòng thì dán thẳng vào ô dưới, hoặc quét mã QR là vào ngay.</p>
  <input id="roomCode" placeholder="Mã phòng hoặc dán liên kết vào phòng" style="text-align:center;font-size:20px;font-weight:800;letter-spacing:2px">
  <button class="btn green" style="width:100%;margin-top:10px" id="enterBtn">Vào phòng →</button>
  <button class="btn light" style="width:100%;margin-top:8px" id="scanBtn" type="button">📷 Quét mã QR vào phòng ngay</button>
  <div id="qrScanBox" style="display:none;margin-top:10px"><div id="qrReader" style="max-width:340px;margin:0 auto"></div>
  <button class="btn red" style="width:100%;margin-top:8px" id="scanStop" type="button">✖ Đóng camera</button>
  <p class="small">Hướng camera vào mã QR của thầy/cô — quét được là vào phòng ngay, không cần nhập mã. Nếu máy hỏi quyền dùng camera, em chọn “Cho phép” nhé.</p></div></div>
  <div class="card center"><h2>Thầy/cô tổ chức trò chơi?</h2><p class="small">${me?`Đang đăng nhập: <b>${esc(me.displayName||me.email)}</b> • Gói <b>${esc(myPlan().name)}</b> • Hạn dùng: ${fmtDate(me.expiresAt)}`:'Đăng nhập để tạo thư viện và kho câu hỏi riêng. Chưa có tài khoản thì Đăng ký — admin phê duyệt xong mới đăng nhập được và tự động dùng gói Free.'}</p>
  <button class="btn" onclick="document.querySelector('[data-nav=library]').click()">Mở thư viện của tôi →</button></div>`;
  const go = async()=>{ const code = extractRoomCode($('#roomCode').value);
    if (!code) return alert('Em nhập mã phòng do thầy/cô cung cấp (ví dụ 123456 hoặc LOP5A1), hoặc dán liên kết vào phòng, hoặc bấm nút quét mã QR nhé!');
    await enterRoomByCode(code); };
  $('#enterBtn').onclick = go;
  $('#roomCode').addEventListener('keydown', e=>{ if (e.key==='Enter') go(); });
  $('#roomCode').addEventListener('paste', ()=>setTimeout(()=>{ if (extractRoomCode($('#roomCode').value)) go(); }, 50));
  // Quét mã QR bằng camera (thư viện Html5Qrcode nạp từ index.html)
  let qrScanner = null;
  const stopScan = async()=>{ try{ if (qrScanner) await qrScanner.stop(); }catch{} try{ qrScanner?.clear(); }catch{} qrScanner = null; const b=$('#qrScanBox'); if (b) b.style.display='none'; };
  $('#scanStop').onclick = stopScan;
  $('#scanBtn').onclick = async()=>{
    if (!window.Html5Qrcode) return alert('Chưa tải được thư viện quét mã QR. Em kiểm tra kết nối mạng rồi tải lại trang, hoặc nhập mã phòng / dán liên kết nhé!');
    $('#qrScanBox').style.display = 'block';
    try{
      qrScanner = new window.Html5Qrcode('qrReader');
      await qrScanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 230, height: 230 } },
        async decoded => { const code = extractRoomCode(decoded); if (!code) return; await stopScan(); enterRoomByCode(code); },
        ()=>{});
    }catch(e){ await stopScan(); alert('Không mở được camera để quét mã. Em kiểm tra đã cấp quyền camera cho trang chưa, hoặc nhập mã phòng / dán liên kết vào ô trên nhé!'); }
  };
}

// ---------- Thư viện: hiện cả danh sách câu hỏi, có nút Sửa ----------
async function renderLibrary(){
  const all=await store.listQuizzes();
  const qs = me?.role==='admin' ? all : all.filter(q=>q.ownerUid===me?.uid);
  app.innerHTML=`<div class="card"><h1>📚 Thư viện của tôi</h1><p class="small">Gói ${esc(myPlan().name)}${limit('maxQuizzes')?` • Tối đa ${limit('maxQuizzes')} bộ đề`:''} • Đang có ${qs.length} bộ. Bấm “Xem câu hỏi” để xem nội dung, “Sửa bộ đề” để sửa câu hỏi, đáp án, media, công thức.</p>
  ${qs.length?'':'<p class="small">Chưa có bộ câu hỏi nào. Tạo mới, tải file docx, hoặc tạo bằng AI.</p>'}
  ${qs.map(q=>`<div class="card" style="background:#fafafa">${q.cover?`<img src="${q.cover}" style="width:100%;height:150px;object-fit:cover;border-radius:12px;margin-bottom:10px">`:''}<div class="row"><div class="grow"><b>${esc(q.title)}</b><br><span class="small">${esc(q.subject||'')} • ${q.questions.length} câu hỏi${q.ownerEmail?` • của ${esc(q.ownerEmail)}`:''}</span></div>
  <button class="btn green" data-host="${q.id}" ${can('host')?'':'disabled'}>▶ Cuộc thi</button>
  <button class="btn light" data-practice="${q.id}">Tự luyện tập</button>
  <button class="btn light" data-viewq="${q.id}">👁️ Xem câu hỏi</button>
  <button class="btn" data-editq="${q.id}" ${can('create')?'':'disabled'}>✏️ Sửa bộ đề</button>
  <button class="btn red" data-delq="${q.id}">🗑️ Xóa bộ đề</button></div>
  <div data-qlist="${q.id}" style="display:none;margin-top:10px">${q.questions.map((qq,i)=>`<div style="border-top:1px solid #eee;padding:8px 0"><b>Câu ${i+1}:</b> ${richHtml(qq.text)} <span class="small">(${qq.time||20} giây • ${qq.points||0} điểm)</span>${mediaHtml(qq)}
  ${(qq.type==='tf'?['Đúng','Sai']:qq.answers).map((a,j)=>`<div class="small" style="margin-left:14px">${SHAPES[j]} ${richHtml(a)}${j===qq.correct?' <b style="color:#16a34a">✔ Đáp án đúng</b>':''}</div>`).join('')}</div>`).join('')}</div></div>`).join('')}</div>`;
  math(app);
  app.querySelectorAll('[data-host]').forEach(b=>b.onclick=async()=>{ const q=await store.getQuiz(b.dataset.host); startLive(q); });
  app.querySelectorAll('[data-practice]').forEach(b=>b.onclick=async()=>{ if(requireLogin('practice')) renderPractice(await store.getQuiz(b.dataset.practice)); });
  app.querySelectorAll('[data-viewq]').forEach(b=>b.onclick=()=>{ const el=app.querySelector(`[data-qlist="${b.dataset.viewq}"]`); el.style.display = el.style.display==='none'?'block':'none'; math(el); });
  app.querySelectorAll('[data-editq]').forEach(b=>b.onclick=async()=>{ const q=await store.getQuiz(b.dataset.editq); renderCreate(q.questions, q.title, q.subject, q.id, q.cover||'', q.contestBg||'', q.coverFade, q.bgFade); });
  app.querySelectorAll('[data-delq]').forEach(b=>b.onclick=async()=>{ const q=await store.getQuiz(b.dataset.delq); if(confirm('Xóa hẳn bộ đề “'+(q?.title||'')+'” khỏi thư viện? Bộ đề sẽ biến mất và không tổ chức được nữa.')){ await store.deleteQuiz(b.dataset.delq); renderLibrary(); } });
}

// ---------- Tạo / sửa câu hỏi: Media + công thức Toán/Hóa ----------
function emptyQ(){ return {text:'',type:'quiz',answers:['','','',''],correct:0,time:20,points:1000,media:null}; }

// Hub khi bam "Tao bo cau hoi": 3 tuy chon
function renderCreateHub(){
  app.innerHTML=`<div class="card"><h1>➕ Tạo bộ câu hỏi</h1><p class="small">Thầy/cô chọn cách tạo bộ đề:</p>
  <div class="row" style="align-items:stretch">
  ${can('create')?`<button class="btn grow" id="hubManual" style="padding:22px;font-size:18px;background:#dbeafe;color:#1e3a5f;border:2px solid #93c5fd">✍️<br>Tạo thủ công<br><span class="small" style="font-weight:400">Tự soạn từng câu hỏi, đáp án, media và công thức</span></button>`:''}
  ${can('upload')?`<button class="btn grow" id="hubUpload" style="padding:22px;font-size:18px;background:#dcfce7;color:#14532d;border:2px solid #86efac">📄<br>Tải file đề lên<br><span class="small" style="font-weight:400">File Word (.docx) với đáp án đúng in đậm</span></button>`:''}
  ${can('ai')?`<button class="btn grow" id="hubAI" style="padding:22px;font-size:18px;background:#f3e8ff;color:#581c87;border:2px solid #d8b4fe">🤖<br>Tạo bằng AI<br><span class="small" style="font-weight:400">Nhập chủ đề hoặc đính kèm tài liệu, AI soạn câu hỏi</span></button>`:''}
  </div>${(!can('create')&&!can('upload')&&!can('ai'))?'<p class="small">Tài khoản của thầy/cô chưa được cấp quyền tạo bộ câu hỏi. Vui lòng liên hệ admin.</p>':''}</div>`;
  const m=$('#hubManual'); if(m) m.onclick=()=>renderCreate();
  const u=$('#hubUpload'); if(u) u.onclick=()=>renderImport();
  const a=$('#hubAI'); if(a) a.onclick=()=>renderAI();
}
// Hub khi bam "Cuoc thi": 2 tuy chon Truc tiep / Gian tiep
function renderContestHub(){
  app.innerHTML=`<div class="card"><h1>🏆 Cuộc thi</h1><p class="small">Thầy/cô chọn hình thức tổ chức:</p>
  <div class="row" style="align-items:stretch">
  ${can('host')?`<button class="btn grow" id="ctLive" style="padding:22px;font-size:18px;background:#ffedd5;color:#7c2d12;border:2px solid #fdba74">📺<br>Trực tiếp<br><span class="small" style="font-weight:400">Tổ chức cuộc thi trực tiếp bằng mã PIN</span></button>`:''}
  ${can('create')?`<button class="btn grow" id="ctAsync" style="padding:22px;font-size:18px;background:#ccfbf1;color:#134e4a;border:2px solid #5eead4">🕒<br>Gián tiếp<br><span class="small" style="font-weight:400">Mở cuộc thi trong khoảng thời gian nhất định</span></button>`:''}
  ${can('create')?`<button class="btn grow" id="ctHw" style="padding:22px;font-size:18px;background:#dbeafe;color:#1e3a8a;border:2px solid #93c5fd">📚<br>Bài tập<br><span class="small" style="font-weight:400">Ôn luyện kiến thức, thi không tính tốc độ</span></button>`:''}
  </div>${(!can('host')&&!can('create'))?'<p class="small">Tài khoản của thầy/cô chưa được cấp quyền tổ chức cuộc thi. Vui lòng liên hệ admin.</p>':''}</div>`;
  const l=$('#ctLive'); if(l) l.onclick=()=>renderLibrary();
  const a=$('#ctAsync'); if(a) a.onclick=()=>renderContests();
  const h=$('#ctHw'); if(h) h.onclick=()=>renderHomework();
}
function renderCreate(prefill, title0, subject0, editId, cover0, bg0, cFade0, bFade0){
  let questions = prefill ? structuredClone(prefill) : [emptyQ()];
  let coverImg = cover0||'', bgImg = bg0||'';
  let coverFade = (cFade0===undefined||cFade0===null)?80:+cFade0, bgFade = (bFade0===undefined||bFade0===null)?85:+bFade0;
  const draw=()=>{ app.innerHTML=`<div class="card"><h1>✏️ Tạo bộ câu hỏi</h1>
    <input id="qt" placeholder="Tiêu đề bộ câu hỏi" value="${esc(title0||'')}"><input id="qs" placeholder="Môn học / chủ đề" value="${esc(subject0||'')}">
    ${can('branding')?`<div class="row"><div class="grow"><label class="small"><b>🖼️ Ảnh bìa bộ đề</b> (hiện ở Thư viện và phòng chờ)</label><input type="file" accept="image/*" id="coverFile"><div id="coverPrev">${coverImg?`<img src="${coverImg}" style="width:100%;max-height:150px;object-fit:cover;border-radius:10px">`:''}</div>
    <div class="row"><label class="small">Độ mờ ảnh bìa: <b id="coverFadeVal">${coverFade}%</b></label><input type="range" id="coverFadeR" min="0" max="100" value="${coverFade}" class="grow" style="width:auto;margin:0"><button type="button" class="btn red" id="coverDel" style="padding:6px 12px;font-size:13px">🗑️ Xóa ảnh bìa</button></div></div>
    <div class="grow"><label class="small"><b>🌄 Ảnh nền cuộc thi</b> (hiện ở khu vực thi của học sinh)</label><input type="file" accept="image/*" id="bgFile"><div id="bgPrev">${bgImg?`<img src="${bgImg}" style="width:100%;max-height:150px;object-fit:cover;border-radius:10px">`:''}</div>
    <div class="row"><label class="small">Độ mờ ảnh nền: <b id="bgFadeVal">${bgFade}%</b></label><input type="range" id="bgFadeR" min="0" max="100" value="${bgFade}" class="grow" style="width:auto;margin:0"><button type="button" class="btn red" id="bgDel" style="padding:6px 12px;font-size:13px">🗑️ Xóa ảnh nền</button></div></div></div>`:''}
    <div class="notice small">💡 <b>Công thức Toán/Hóa:</b> viết trong dấu $, ví dụ $x^2+2x+1=0$, phân số $\\frac{1}{2}$, hóa học $\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}$, ký hiệu $H_2O$, $\\sqrt{16}$, $\\alpha, \\beta, \\pi$. Xem trước ở khung dưới mỗi câu.<br>
    🖼️ <b>Media:</b> dán link ảnh/video/âm thanh, hoặc tải ảnh lên (ảnh được nén nhỏ). Video YouTube dán link watch là xem được.</div>
    <div id="qlist"></div>
    <div class="row stickybar"><button class="btn light" id="addQ">+ Thêm câu hỏi</button><button class="btn green grow" id="saveQ">💾 Lưu vào thư viện của tôi</button></div></div>`;
    $('#qlist').innerHTML=questions.map((q,i)=>`<div class="card" style="background:#fafafa"><b>Câu ${i+1}</b>
      <input data-q="${i}" data-f="text" placeholder="Nội dung câu hỏi (gõ $...$ cho công thức)" value="${richHtml(q.text)}">
      <div class="small" style="background:#fff;border:1px dashed #bbb;border-radius:8px;padding:8px">Xem trước: <span data-preview="${i}">${richHtml(q.text)}</span>${mediaHtml(q)}</div>
      <div class="row"><select data-q="${i}" data-f="type"><option value="quiz" ${q.type==='quiz'?'selected':''}>Trắc nghiệm</option><option value="tf" ${q.type==='tf'?'selected':''}>Đúng / Sai</option></select>
      <select data-q="${i}" data-f="time">${[10,15,20,25,30,45,60,90,120].map(t=>`<option ${q.time===t?'selected':''} value="${t}">${t} giây</option>`).join('')}</select>
      <select data-q="${i}" data-f="points">${[500,1000,1500,2000].map(p=>`<option ${q.points===p?'selected':''} value="${p}">${p+' điểm'}</option>`).join('')}</select></div>
      <div class="row"><select data-q="${i}" data-f="mtype"><option value="">Media: không có</option><option value="image" ${q.media?.type==='image'?'selected':''}>Ảnh</option><option value="video" ${q.media?.type==='video'?'selected':''}>Video</option><option value="audio" ${q.media?.type==='audio'?'selected':''}>Âm thanh</option></select>
      <input class="grow" data-q="${i}" data-f="murl" placeholder="Dán link media (https://...)" value="${esc(q.media?.url?.startsWith('data:')?'':(q.media?.url||''))}">
      <label class="btn light" style="cursor:pointer">📷 Tải ảnh<input type="file" accept="image/*" data-upload="${i}" style="display:none"></label></div>
      <div class="row"><button class="btn light" data-mathbtn="${i}">🧮 Soạn công thức trực quan</button><button class="btn light" data-insmedia="${i}">⬇️ Chèn media vào vị trí con trỏ</button><span class="small">Đặt con trỏ vào ô câu hỏi/đáp án trước, rồi bấm chèn.</span></div>
      ${q.type==='tf'?`<div class="row"><button class="btn ${q.correct===0?'green':'light'}" data-tf="${i}" data-v="0">✔ Đúng là đáp án đúng</button><button class="btn ${q.correct===1?'green':'light'}" data-tf="${i}" data-v="1">✖ Sai là đáp án đúng</button></div>`
      : q.answers.map((a,j)=>`<div class="row"><span class="shape" style="color:#7c3aed">${SHAPES[j]}</span><input class="grow" data-q="${i}" data-a="${j}" placeholder="Phương án ${j+1} (gõ $...$ cho công thức)" value="${richHtml(a)}"><label><input type="radio" name="c${i}" data-q="${i}" data-c="${j}" ${q.correct===j?'checked':''} style="width:auto"> Đúng</label></div>`).join('')}
      <div class="small" style="background:#fff;border:1px dashed #bbb;border-radius:8px;padding:8px;margin-top:8px">Xem trước đáp án (như học sinh thấy):
      ${q.type==='tf'?`<div class="answers" style="pointer-events:none;margin-top:6px"><button class="ans a0" style="min-height:44px;padding:10px;font-size:15px">✔ Đúng</button><button class="ans a1" style="min-height:44px;padding:10px;font-size:15px">✖ Sai</button></div>`
      :`<div class="answers" style="pointer-events:none;margin-top:6px">${q.answers.map((a,j)=>`<button class="ans ${COLORS[j]}" style="min-height:44px;padding:10px;font-size:15px"><span class="shape">${SHAPES[j]}</span><span data-preview-a="${i}-${j}">${richHtml(a)}</span></button>`).join('')}</div>`}</div>
      <button class="btn red" data-del="${i}">Xoá câu này</button></div>`).join('');
    app.querySelectorAll('[data-preview]').forEach(el=>math(el.parentElement));
    app.querySelectorAll('input,select').forEach(el=>el.onchange=sync);
    app.querySelectorAll('[data-upload]').forEach(inp=>inp.onchange=async()=>{ const f=inp.files[0]; if(!f) return; sync(); questions[+inp.dataset.upload].media={type:'image',url:await compressImage(f)}; draw(); });
    app.querySelectorAll('[data-mathbtn]').forEach(b=>b.onclick=()=>{ sync(); openMathEditor(); });
    const cf=$('#coverFile'); if(cf) cf.onchange=async()=>{ const f=cf.files[0]; if(!f) return; coverImg=await compressImage(f); $('#coverPrev').innerHTML=`<img src="${coverImg}" style="width:100%;max-height:150px;object-fit:cover;border-radius:10px">`; };
    const bf=$('#bgFile'); if(bf) bf.onchange=async()=>{ const f=bf.files[0]; if(!f) return; bgImg=await compressImage(f); $('#bgPrev').innerHTML=`<img src="${bgImg}" style="width:100%;max-height:150px;object-fit:cover;border-radius:10px">`; };
    const cfr=$('#coverFadeR'); if(cfr) cfr.oninput=()=>{ coverFade=+cfr.value; $('#coverFadeVal').textContent=coverFade+'%'; };
    const bfr=$('#bgFadeR'); if(bfr) bfr.oninput=()=>{ bgFade=+bfr.value; $('#bgFadeVal').textContent=bgFade+'%'; };
    const cd=$('#coverDel'); if(cd) cd.onclick=()=>{ coverImg=''; $('#coverPrev').innerHTML=''; const f=$('#coverFile'); if(f) f.value=''; };
    const bd=$('#bgDel'); if(bd) bd.onclick=()=>{ bgImg=''; $('#bgPrev').innerHTML=''; const f=$('#bgFile'); if(f) f.value=''; };
    app.querySelectorAll('[data-insmedia]').forEach(b=>b.onclick=()=>{ sync(); const q=questions[+b.dataset.insmedia]; const url=q.media?.url||''; if(!url) return alert('Câu này chưa có media. Thầy/cô dán link media hoặc tải ảnh lên trước nhé!'); insertAtCursor('[media:'+url+']'); });
    app.querySelectorAll('[data-q]').forEach(el=>{ el.addEventListener('input', sync); el.addEventListener('change', sync); });
    app.querySelectorAll('[data-tf]').forEach(b=>b.onclick=()=>{ sync(); questions[+b.dataset.tf].correct=+b.dataset.v; draw(); });
    app.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ sync(); questions.splice(+b.dataset.del,1); draw(); });
    $('#addQ').onclick=()=>{ sync(); const limN=limit('maxQuestions'); if(limN>0&&questions.length>=limN) return alert(`Gói ${myPlan().name} tối đa ${limN} câu / bộ đề.`); questions.push(emptyQ()); draw(); };
    $('#saveQ').onclick=async()=>{ sync(); const title=$('#qt').value.trim(); if(!title||questions.some(q=>!q.text.trim())) return alert('Thầy điền tiêu đề và nội dung cho mọi câu hỏi nhé!');
      questions.forEach(q=>{ if(q.type==='tf') q.answers=['Đúng','Sai']; q.time=+q.time; q.points=+q.points; if(q.media&&!q.media.url) q.media=null; });
      const chk=await checkQuizLimits(questions.length, editId); if(chk!==true) return alert(chk);
      if(editId){ await store.updateQuiz(editId,{title,subject:$('#qs').value.trim(),questions,cover:coverImg,contestBg:bgImg,coverFade,bgFade}); alert('Đã cập nhật bộ đề!'); }
      else await store.createQuiz({title,subject:$('#qs').value.trim(),questions,cover:coverImg,contestBg:bgImg,coverFade,bgFade,ownerUid:me?.uid||'',ownerEmail:me?.email||''});
      renderLibrary(); };
    function sync(){ app.querySelectorAll('[data-q]').forEach(el=>{ const q=questions[+el.dataset.q]; if(!q) return;
      if(el.dataset.f==='text') q.text=el.value; else if(el.dataset.f==='type') q.type=el.value; else if(el.dataset.f==='time') q.time=el.value; else if(el.dataset.f==='points') q.points=el.value;
      else if(el.dataset.f==='mtype'||el.dataset.f==='murl'){ q.media=q.media||{type:'',url:''}; if(el.dataset.f==='mtype') q.media.type=el.value; else if(!q.media.url?.startsWith('data:')) q.media.url=el.value; if(!q.media.type&&q.media.url) q.media.type='image'; }
      if(el.dataset.a!==undefined) q.answers[+el.dataset.a]=el.value; if(el.dataset.c!==undefined&&el.checked) q.correct=+el.dataset.c; });
      app.querySelectorAll('[data-preview]').forEach(el=>{ el.innerHTML=richHtml(questions[+el.dataset.preview]?.text||''); math(el.parentElement); });
      app.querySelectorAll('[data-preview-a]').forEach(el=>{ const [qi,aj]=el.dataset.previewA.split('-').map(Number); el.innerHTML=richHtml(questions[qi]?.answers?.[aj]||''); math(el.closest('.small')||el.parentElement); }); }
  }; draw();
}
function compressImage(file, maxW){ return new Promise(res=>{ const img=new Image(); img.onload=()=>{ const max=maxW||900, sc=Math.min(1,max/Math.max(img.width,img.height));
  const cv=document.createElement('canvas'); cv.width=img.width*sc; cv.height=img.height*sc; cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height); res(cv.toDataURL('image/jpeg',0.82)); };
  img.onerror=()=>res(''); img.src=URL.createObjectURL(file); }); }

// ---------- Tải file đề docx: đáp án đúng được IN ĐẬM ----------
async function compressDataUrl(dataUrl, maxW=900){ return new Promise(res=>{ const img=new Image(); img.onload=()=>{ try{ const sc=Math.min(1,maxW/Math.max(img.width,img.height)); const cv=document.createElement('canvas'); cv.width=Math.round(img.width*sc); cv.height=Math.round(img.height*sc); const cx=cv.getContext('2d'); cx.fillStyle='#fff'; cx.fillRect(0,0,cv.width,cv.height); cx.drawImage(img,0,0,cv.width,cv.height); res(cv.toDataURL('image/jpeg',0.82)); }catch{ res(dataUrl); } }; img.onerror=()=>res(dataUrl); img.src=dataUrl; }); }
async function parseDocxQuestions(file){
  const zip = await window.JSZip.loadAsync(file);
  const xml = await zip.file('word/document.xml').async('string');
  // Anh nhung trong file Word: map rId -> dataURL (da nen nho de vua gioi han luu tru)
  const imgByRid = {};
  try{
    const relFile = zip.file('word/_rels/document.xml.rels');
    if (relFile){ const rels = await relFile.async('string');
      const relMap = {}; [...rels.matchAll(/<Relationship[^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"/g)].forEach(mm=>relMap[mm[1]]=mm[2]);
      for (const [rid,target] of Object.entries(relMap)){ if (!/media\//.test(target)) continue;
        const path = target.startsWith('word/') ? target : 'word/'+target.replace(/^\//,'');
        const f = zip.file(path); if (!f) continue;
        const b64 = await f.async('base64'); const ext=(path.split('.').pop()||'png').toLowerCase();
        const mime = (ext==='jpg'||ext==='jpeg') ? 'image/jpeg' : ext==='gif' ? 'image/gif' : 'image/png';
        imgByRid[rid] = await compressDataUrl('data:'+mime+';base64,'+b64);
      }
    }
  }catch(e){}
  const dec = t => t.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
  const paras = [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map(m=>{
    const runs=[...m[0].matchAll(/<w:r[\s>][\s\S]*?<\/w:r>/g)].map(r=>{ const t=[...r[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map(x=>x[1]).join('');
      const bold = /<w:b\s*\/>|<w:b>/.test(r[0]) && !/<w:b[^>]*w:val="(?:false|0|off)"/.test(r[0]); return {t,bold}; });
    const imgs=[...m[0].matchAll(/<a:blip[^>]*r:embed="(rId\d+)"/g)].map(x=>imgByRid[x[1]]).filter(Boolean);
    const maths=[...m[0].matchAll(/<m:oMath[\s>][\s\S]*?<\/m:oMath>/g)].map(b=>dec([...b[0].matchAll(/<m:t[^>]*>([\s\S]*?)<\/m:t>/g)].map(x=>x[1]).join(''))).filter(t=>t.trim());
    return { text: dec(runs.map(r=>r.t).join('')).trim(), hasBold: runs.some(r=>r.bold&&r.t.trim()), imgs, maths };
  }).filter(p=>p.text||p.imgs.length||p.maths.length);
  const questions=[]; let cur=null;
  const optRe=/^([A-Da-d])\s*[.)]\s*(.*)$/, qRe=/^(?:Câu|Cau)?\s*\d+\s*[.)]\s*(.*)$/i;
  for(const p of paras){
    const withMath = txt => txt + (p.maths.length? ' ' + p.maths.map(mt=>'$'+mt+'$').join(' ') : '');
    const putImgs = ()=>{ if(!cur) return; p.imgs.forEach(u=>{ if(!cur.media) cur.media={type:'image',url:u}; else cur.text += ' [media:'+u+']'; }); };
    const om=p.text.match(optRe);
    if (om && cur){ const idx='ABCD'.indexOf(om[1].toUpperCase()); cur.answers[idx]=withMath(om[2].trim()); if(p.hasBold) cur.correct=idx; putImgs(); continue; }
    const qm=p.text.match(qRe);
    if (qm && !om){ if(cur) questions.push(cur); cur={text:withMath(qm[1].trim()),type:'quiz',answers:['','','',''],correct:0,time:20,points:1000,media:null,_boldFound:false}; putImgs(); continue; }
    if (cur && !om){ cur.text += (cur.text?' ':'')+withMath(p.text); putImgs(); }
  }
  if(cur) questions.push(cur);
  questions.forEach(q=>{ q.answers=q.answers.map(a=>a||''); });
  return questions.filter(q=>q.text && q.answers.filter(Boolean).length>=2);
}
function renderImport(){
  app.innerHTML=`<div class="card"><h1>📄 Tải file đề (.docx)</h1>
  <div class="notice small"><b>Định dạng file cần có:</b> mỗi câu bắt đầu bằng “Câu 1.” hoặc “1.”, các phương án ghi “A. ...”, “B. ...”, “C. ...”, “D. ...” và <b>đáp án đúng được in đậm</b> trong Word. Hệ thống đọc chữ in đậm để biết đáp án đúng.<br>Ví dụ:<br>Câu 1. Thủ đô của Việt Nam là gì?<br>A. Huế &nbsp; <b>B. Hà Nội</b> &nbsp; C. Đà Nẵng &nbsp; D. Cần Thơ<br><span class="small">(Nếu các phương án nằm cùng 1 dòng như ví dụ, hãy để mỗi phương án 1 dòng trong Word để đọc chính xác nhất.)</span></div>
  <input type="file" id="docxFile" accept=".docx">
  <input id="ititle" placeholder="Tiêu đề bộ đề (mặc định lấy tên file)">
  <button class="btn green" id="doImport">Đọc file và xem trước</button><div id="iprev" style="margin-top:14px"></div></div>`;
  $('#doImport').onclick=async()=>{ const f=$('#docxFile').files[0]; if(!f) return alert('Thầy chọn file .docx trước nhé!');
    try{ const qs=await parseDocxQuestions(f);
      if(!qs.length){ $('#iprev').innerHTML='<div class="notice">Không đọc được câu hỏi nào. Thầy kiểm tra lại định dạng: “Câu 1.” + phương án A./B./C./D. mỗi phương án 1 dòng, đáp án đúng in đậm.</div>'; return; }
      const noBold = qs.filter(q=>q.correct===0).length;
      $('#iprev').innerHTML=`<p class="big">Đọc được ${qs.length} câu hỏi</p>${qs.map((q,i)=>`<p class="small">Câu ${i+1}: ${richHtml(q.text)}<br>${q.answers.map((a,j)=>`${SHAPES[j]} ${richHtml(a)}${j===q.correct?' <b>✔ đáp án đúng</b>':''}`).join('<br>')}</p>`).join('')}
      <button class="btn green" id="saveImport">💾 Lưu ${qs.length} câu vào thư viện</button> <button class="btn light" id="editImport">Mở trong trình tạo để sửa</button>`;
      $('#saveImport').onclick=async()=>{ const chk=await checkQuizLimits(qs.length); if(chk!==true) return alert(chk);
        await store.createQuiz({title:$('#ititle').value.trim()||f.name.replace(/\.docx$/i,''),subject:'Tải từ file Word',questions:qs,ownerUid:me.uid,ownerEmail:me.email}); alert('Đã lưu vào thư viện!'); renderLibrary(); };
      $('#editImport').onclick=()=>renderCreate(qs, $('#ititle').value.trim()||f.name.replace(/\.docx$/i,''), 'Tải từ file Word');
    }catch(e){ $('#iprev').innerHTML='<div class="notice">Đọc file chưa được: '+esc(e.message)+'</div>'; } };
}

// ---------- Kho API key hệ thống (Gemini) + xoay vòng ----------
const maskKey = k => '...' + String(k||'').slice(-3);
async function addKeyToPool(key, addedBy){
  if (DEMO || !key || !me?.uid) return null;
  try{ const own = await F.getDocs(F.query(F.collection(db,'apiKeys'),F.where('addedByUid','==',me.uid))); const dup = own.docs.find(d=>d.data().key===key); if (dup) return dup.id; }catch{}
  const r = await F.addDoc(F.collection(db,'apiKeys'), { key, addedBy: addedBy||me?.email||'', addedByUid: me?.uid||'', addedAt: Date.now(), status:'ready', lastUsedAt:0, lastError:'' });
  return r.id;
}
async function poolKeys(){
  if (DEMO) return [];
  const s = await F.getDocs(F.collection(db,'apiKeys'));
  const order = {ready:0, quota:1, error:2};
  // Lay ca key dang loi/het han muc de thu lai (tu phuc hoi khi chay duoc), key san sang dung truoc
  return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>((order[a.status]??0)-(order[b.status]??0)) || ((a.lastUsedAt||0)-(b.lastUsedAt||0)));
}
async function markKey(id, patch){ if(!DEMO) await F.updateDoc(F.doc(db,'apiKeys',id), patch); }
// Danh sach model DA KIEM CHUNG TRUC TIEP ngay 18/11/2026 bang key trong kho:
// - gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-flash-lite-latest: tra loi 1-3 giay, JSON dung.
// - gemini-3-flash-preview: chay duoc nhung cham hon (~10 giay), de lam du phong cuoi.
// KHONG dung lai cac model cu: gemini-3.8-flash va gemini-flash-latest treo qua 30 giay khong tra loi,
// gemini-3.5-flash/3.6-flash bao 503 qua tai, gemini-2.5-flash/2.0-flash da bi Google ngung (404).
const GEMINI_MODELS = ['gemini-3.6-flash','gemini-3-flash-preview','gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-flash-lite-latest'];
const AI_ATTEMPT_TIMEOUT_MS = 60000; // Moi lan goi model toi da 60 giay (model manh tao 20 cau + tai lieu can hon 20 giay), qua la tu ngat va chuyen model khac
const AI_TOTAL_TIMEOUT_MS = 90000;   // Toan bo lan tao de toi da 90 giay, khong bao gio treo vo han
const isModelError = e => e?.status===404 || /model[^.]*?(not found|no longer available|not supported)|is not found for API version/i.test(e?.message||'');
const isTransientError = e => e?.status===503 || e?.status===500 || /high demand|overloaded|UNAVAILABLE|temporarily|try again later/i.test(e?.message||'');
const isNetworkError = e => e?.name==='TypeError' || /failed to fetch|networkerror|load failed|network request failed/i.test(e?.message||'');
const NETWORK_MSG = 'Không kết nối được tới máy chủ Google AI (Failed to fetch). Đây là lỗi kết nối mạng hoặc trình duyệt chặn, KHÔNG phải lỗi API key. Cách xử lý: 1) Kiểm tra lại kết nối mạng. 2) Nếu đang dùng trình duyệt Brave: bấm biểu tượng con sư tử ở thanh địa chỉ và hạ Shields xuống (Shields Down) cho trang này; tắt app chặn quảng cáo/VPN nếu có. 3) Hoặc mở trang bằng Chrome rồi thử lại.';
const sleepMs = ms => new Promise(r=>setTimeout(r,ms));
async function callGemini(parts, key, ctl={}){
  let lastErr = null, sawTransient = false, sawNetwork = false, sawTimeout = false;
  const deadline = ctl.deadline || (Date.now() + AI_TOTAL_TIMEOUT_MS);
  for (const model of GEMINI_MODELS){
    if (ctl.signal?.aborted){ const err=new Error('Đã huỷ tạo câu hỏi.'); err.cancelled=true; throw err; }
    const remain = deadline - Date.now();
    if (remain <= 0){ sawTimeout = true; break; }
    // Moi lan goi co dong ho ngat rieng: model treo qua thoi gian nay thi bo qua ngay, khong de ca trang dung yen
    const ac = new AbortController();
    const timer = setTimeout(()=>ac.abort(), Math.min(AI_ATTEMPT_TIMEOUT_MS, remain));
    const onParentAbort = ()=>ac.abort();
    if (ctl.signal){ if (ctl.signal.aborted) ac.abort(); else ctl.signal.addEventListener('abort', onParentAbort, {once:true}); }
    try{
      ctl.onProgress?.(model);
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent?key='+encodeURIComponent(key), {
        method:'POST', headers:{'Content-Type':'application/json'}, signal: ac.signal,
        body: JSON.stringify({ contents:[{parts}], generationConfig:{ responseMimeType:'application/json', temperature:(ctl.temperature ?? 0.4), maxOutputTokens:32768 } }) });
      const j = await r.json().catch(()=>({}));
      if (!r.ok){ const err=new Error(j?.error?.message||('HTTP '+r.status)); err.status=r.status; throw err; }
      const text = j?.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
      if (!text){ const err=new Error('Model '+model+' trả về rỗng'+(j?.candidates?.[0]?.finishReason?(' ('+j.candidates[0].finishReason+')'):'')); err.modelError=true; throw err; }
      return text;
    }catch(e){
      lastErr = e;
      if (ctl.signal?.aborted){ const err=new Error('Đã huỷ tạo câu hỏi.'); err.cancelled=true; throw err; }
      if (e?.name==='AbortError'){ sawTimeout=true; continue; } // Het 20 giay ma model chua tra loi -> chuyen model khac ngay
      if (isModelError(e)) continue;
      if (isNetworkError(e)){ sawNetwork=true; continue; }
      if (isTransientError(e)){ sawTransient=true; continue; }
      throw e;
    }finally{ clearTimeout(timer); if (ctl.signal) ctl.signal.removeEventListener?.('abort', onParentAbort); }
  }
  if (sawNetwork){ const err=new Error(NETWORK_MSG); err.network=true; throw err; }
  if (sawTimeout && !sawTransient){ const err=new Error('Model AI phản hồi quá chậm (quá '+Math.round(AI_ATTEMPT_TIMEOUT_MS/1000)+' giây mỗi lần thử và quá thời gian chờ tối đa). Đây là lỗi phía máy chủ Google, không phải lỗi API key. Thầy/cô bấm tạo lại, hoặc chờ khoảng 1 phút rồi thử lại nhé.'); err.timeout=true; err.transient=true; throw err; }
  if (sawTransient){ const err=new Error('Máy chủ AI của Google đang quá tải do nhu cầu cao (lỗi tạm thời phía Google, không phải lỗi API key). Thầy/cô chờ khoảng 1 phút rồi bấm tạo lại nhé.'); err.transient=true; throw err; }
  const err = new Error('Không có model Gemini nào khả dụng lúc này. Lỗi cuối: '+(lastErr?.message||'')); err.modelError = true; err.status = lastErr?.status; throw err;
}

async function generateWithRotation(parts, ownKey, ctl={}){
  if (!ctl.deadline) ctl.deadline = Date.now() + AI_TOTAL_TIMEOUT_MS;
  const candidates = [];
  if (ownKey){ const id = await addKeyToPool(ownKey, me?.email); candidates.push({id, key:ownKey, own:true}); }
  if (can('systemKeys') || me?.role==='admin'){ (await poolKeys()).forEach(k=>{ if(!candidates.some(c=>c.key===k.key)) candidates.push({id:k.id, key:k.key}); }); }
  if (!candidates.length) throw new Error('Chưa có API key khả dụng. Thầy/cô nhập API key Gemini của mình, hoặc nhờ admin cấp quyền “Dùng API key hệ thống”.');
  let lastErr = null;
  for (const c of candidates){
    try{ const text = await callGemini(parts, c.key, ctl); if (c.id) await markKey(c.id, { status:'ready', lastUsedAt: Date.now(), lastError:'' }); return text; }
    catch(e){ lastErr = e;
      if (e.cancelled) throw e;
      if (e.timeout) throw e;
      if (e.network || isNetworkError(e)){ const ne = new Error(NETWORK_MSG); ne.network = true; throw ne; }
      if (e.transient || isTransientError(e)){ const te = new Error('Máy chủ AI của Google đang quá tải do nhu cầu cao (lỗi tạm thời phía Google, không phải lỗi API key). Thầy/cô chờ khoảng 1 phút rồi bấm tạo lại nhé.'); te.transient = true; throw te; }
      if (e.modelError || isModelError(e)) throw e; // Loi model la loi cua he thong, khong phai loi cua key -> khong danh dau key, khong thu key khac
      const quota = e.status===429 || /quota|rate|RESOURCE_EXHAUSTED/i.test(e.message||'');
      if (c.id) await markKey(c.id, { status: quota?'quota':'error', lastError: String(e.message||e).slice(0,200), lastUsedAt: Date.now() });
      continue; }
  }
  throw new Error('Tất cả API key đều lỗi hoặc hết hạn mức. Lỗi cuối: '+(lastErr?.message||'không rõ'));
}
async function extractFileForAI(file){
  // File chỉ đọc tại trình duyệt để tạo câu hỏi, KHÔNG lưu lên hệ thống
  if (!file) return { parts:[], note:'' };
  const ext = (file.name.split('.').pop()||'').toLowerCase();
  if (file.type.startsWith('image/')){ const b64 = await new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(String(r.result).split(',')[1]); r.readAsDataURL(file); });
    return { parts:[{ inlineData:{ mimeType:file.type, data:b64 } }], note:' (có ảnh đính kèm: '+file.name+')' }; }
  if (ext==='pdf'){ const pdfB64=async()=>{ const b=new Uint8Array(await file.arrayBuffer()); let s=''; for(let i=0;i<b.length;i+=32768) s+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(s); };
    try{ const buf=await file.arrayBuffer(); const pdf=await window.pdfjsLib.getDocument({data:buf}).promise; let txt='';
      for(let i=1;i<=Math.min(pdf.numPages,60);i++){ const pg=await pdf.getPage(i); const tc=await pg.getTextContent(); txt+=tc.items.map(x=>x.str).join(' ')+'\n'; }
      // PDF scan/anh: trich text gan nhu rong -> gui PDF goc cho Gemini doc truc tiep (Gemini API nhan application/pdf)
      if (txt.trim().length<800 && file.size<=20*1024*1024) return { parts:[{ inlineData:{ mimeType:'application/pdf', data:await pdfB64() } }], note:' (có PDF đính kèm: '+file.name+')' };
      return { parts:[{text:'Tài liệu tham khảo (trích từ PDF):\n'+txt.slice(0,60000)}], note:' (có tài liệu PDF: '+file.name+')' };
    }catch{ return { parts:[{ inlineData:{ mimeType:'application/pdf', data:await pdfB64() } }], note:' (có PDF đính kèm: '+file.name+')' }; } }
  if (ext==='docx'){ const zip=await window.JSZip.loadAsync(file); const xml=await zip.file('word/document.xml').async('string');
    const dec=t=>t.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&amp;/g,'&');
    const txt=[...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map(m=>[...m[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map(x=>dec(x[1])).join('')).join('\n');
    return { parts:[{text:'Tài liệu tham khảo (trích từ Word):\n'+txt.slice(0,60000)}], note:' (có tài liệu Word: '+file.name+')' }; }
  return { parts:[], note:'' };
}

function repairAIJson(text){
  let out='', inStr=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(!inStr){
      if(ch===','){ let j=i+1; while(j<text.length && /\s/.test(text[j])) j++; if(text[j]===']'||text[j]==='}') continue; }
      out+=ch; if(ch==='"') inStr=true; continue;
    }
    if(ch==='"'){ out+=ch; inStr=false; continue; }
    if(ch==='\\'){
      const next=text[i+1]||'';
      if(next==='"'||next==='\\'||next==='/'){ out+=ch+next; i++; continue; }
      if(next==='u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i+2,i+6))){ out+=text.slice(i,i+6); i+=5; continue; }
      if(/^[A-Za-z]{2,}/.test(text.slice(i+1))){ out+='\\\\'; continue; }
      if('bfnrt'.includes(next)){ out+=ch+next; i++; continue; }
      out+='\\\\'; continue;
    }
    const code=ch.charCodeAt(0);
    if(code<0x20){ out+= ch==='\n'?'\\n':ch==='\r'?'\\r':ch==='\t'?'\\t':'\\u'+code.toString(16).padStart(4,'0'); continue; }
    out+=ch;
  }
  return out;
}
function parseAIJson(raw){
  const text=String(raw||'').replace(/```json|```/g,'').trim();
  const candidates=[text];
  const start=text.indexOf('{'), end=text.lastIndexOf('}');
  if(start>=0&&end>start) candidates.push(text.slice(start,end+1));
  for(const c of candidates){ try{ return JSON.parse(c); }catch{} }
  for(const c of candidates){ try{ return JSON.parse(repairAIJson(c)); }catch{} }
  throw new Error('AI trả về không đúng định dạng JSON. Thầy/cô bấm tạo lại nhé!');
}
async function generateAIJson(parts, ownKey, ctl){
  let lastErr=null;
  for(let attempt=0; attempt<2; attempt++){
    const raw=await generateWithRotation(parts, ownKey, ctl);
    try{ return parseAIJson(raw); }catch(e){ lastErr=e; }
  }
  throw lastErr || new Error('AI trả về không đúng định dạng JSON. Thầy/cô bấm tạo lại nhé!');
}
const aiNormText = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/−/g,'-').replace(/≤/g,'<=').replace(/≥/g,'>=').replace(/≠/g,'!=').replace(/×/g,'*').replace(/÷/g,'/').replace(/[^a-z0-9<>=\-+*/.,%()!]+/g,' ').replace(/\s*([<>=\-+*/.,%()!])\s*/g,'$1').replace(/\s+/g,' ').trim();
function aiNumericValue(s){
  let t=String(s||'').trim().replace(/\$/g,'').replace(/\s+/g,'');
  if(!t) return null;
  let pct=false; if(t.endsWith('%')){ pct=true; t=t.slice(0,-1); }
  const num=x=>{ let v=String(x); if(/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) v=v.replace(/\./g,'').replace(',','.'); else if(v.includes(',')&&v.includes('.')) v=v.replace(/\./g,'').replace(',','.'); else v=v.replace(',','.'); return parseFloat(v); };
  const frac=t.match(/^(-?\d+(?:[.,]\d+)?)\/(-?\d+(?:[.,]\d+)?)$/);
  if(frac){ const d=num(frac[2]); if(!d||!Number.isFinite(d)) return null; const v=num(frac[1])/d; return Number.isFinite(v)?(pct?v/100:v):null; }
  if(/^-?\d+(?:[.,]\d+)?$/.test(t)){ const v=num(t); return Number.isFinite(v)?(pct?v/100:v):null; }
  return null;
}
function aiBalancedMath(s){
  const t=String(s||''); if(((t.match(/\$/g)||[]).length%2)!==0) return false;
  let depth=0; for(const ch of t){ if(ch==='{') depth++; else if(ch==='}'){ depth--; if(depth<0) return false; } }
  return depth===0;
}
function normalizeAIQuestion(q,time){
  if(!q||typeof q!=='object') return null;
  const text=String(q.text||'').trim();
  if(text.length<3||!aiBalancedMath(text)) return null;
  if(!Array.isArray(q.answers)||q.answers.length!==4) return null;
  const answers=q.answers.map(a=>String(a??'').trim().replace(/^[A-D][\.)]\s*/i,''));
  if(answers.some(a=>!a||!aiBalancedMath(a))) return null;
  const correct=(typeof q.correct==='string'&&/^\d+$/.test(q.correct.trim()))?+q.correct:q.correct;
  if(!Number.isInteger(correct)||correct<0||correct>3) return null;
  const seen=new Set(), nums=[];
  for(const a of answers){ const k=aiNormText(a); if(!k||seen.has(k)) return null; seen.add(k); const nv=aiNumericValue(a); if(nv!==null){ if(nums.some(x=>Math.abs(x-nv)<1e-9)) return null; nums.push(nv); } }
  return {text,type:'quiz',answers,correct,time:+time||20,points:1000,media:null,solution:String(q.solution||'').trim()};
}
function collectAIQuestions(parsed,time,seen,limit){
  const out=[]; const list=Array.isArray(parsed)?parsed:(parsed?.questions||[]);
  for(const raw of list){ const q=normalizeAIQuestion(raw,time); if(!q) continue; const key=aiNormText(q.text); if(!key||seen.has(key)) continue; seen.add(key); out.push(q); if(out.length>=limit) break; }
  return out;
}
async function verifyAIQuestions(qs,topic,extraParts,ownKey,ctl){
  const checks=new Map(); const chunkSize=20; const vctl={...ctl, temperature:0.1};
  const hasDoc = Array.isArray(extraParts) && extraParts.length>0;
  const grounding = hasDoc ? ' Tài liệu đính kèm là căn cứ kiến thức để kiểm chứng: hãy nắm kiến thức trong tài liệu và chỉ chấp nhận câu hỏi kiểm tra đúng phần kiến thức đó. Câu hỏi được diễn đạt lại, đổi cách hỏi hoặc vận dụng kiến thức vào ví dụ/tình huống/số liệu mới; không loại câu chỉ vì cách hỏi, ví dụ hay số liệu không xuất hiện nguyên văn trong tài liệu. Chỉ đặt answer=-1 khi câu hỏi đòi hỏi kiến thức ngoài phạm vi tài liệu, mâu thuẫn với tài liệu, hoặc kiến thức trong tài liệu không đủ để xác định đáp án đúng; ghi rõ lý do vào issue.' : '';
  for(let start=0;start<qs.length;start+=chunkSize){
    const chunk=qs.slice(start,start+chunkSize);
    const payload=chunk.map((q,i)=>({index:start+i,text:q.text,answers:q.answers}));
    const prompt='Bạn là giáo viên kiểm chứng đề trắc nghiệm. Chủ đề: "'+topic+'". Hãy TỰ GIẢI từng câu dưới đây một cách độc lập, không đoán theo vị trí phương án. Với câu Toán, hãy tính toán cẩn thận từng bước và đối chiếu kết quả với từng phương án; chú ý các phương án tương đương nhau (ví dụ 1/2 và 0,5).'+grounding+' Chỉ trả về JSON thuần dạng {"checks":[{"index":0,"answer":0,"confidence":"high","solution":"lời giải ngắn gọn","issue":""}]}. Mọi dấu gạch chéo ngược trong công thức phải được thoát đúng chuẩn JSON. answer là vị trí đáp án đúng từ 0 đến 3. Nếu câu mơ hồ, không có đáp án đúng, hoặc có hơn một đáp án đúng, đặt answer=-1 và ghi lý do vào issue. Dữ liệu câu hỏi: '+JSON.stringify(payload);
    const parsed=await generateAIJson([{text:prompt},...extraParts],ownKey,vctl); const list=Array.isArray(parsed)?parsed:(parsed.checks||[]);
    for(const c of list){ const idx=+c?.index; if(!Number.isInteger(idx)) continue; const ans=+c?.answer; checks.set(idx,{answer:Number.isInteger(ans)?ans:-1,confidence:String(c?.confidence||'').toLowerCase(),solution:String(c?.solution||''),issue:String(c?.issue||'')}); }
  }
  return checks;
}

function parseGeminiText(raw, time){
  const text=String(raw||'').replace(/\r/g,'');
  try{ const p=parseAIJson(text); const qs=collectAIQuestions(p,time||20,new Set(),200); if(qs.length) return qs; }catch{}
  const out=[]; const seen=new Set();
  let blocks=text.split(/(?=^\s*(?:\*\*)?\s*Câu\s*\d+\s*[:.)])/im).filter(b=>/Câu\s*\d+/i.test(b));
  if(!blocks.length) blocks=text.split(/(?=^\s*\d+\s*[.)]\s)/m).filter(b=>/[A-D]\s*[.)]/.test(b));
  const findOpt=(b,letter,from)=>{ const re=new RegExp('(?:^|\\n|\\s)(?:\\*\\*)?'+letter+'\\s*[.)]\\s*(?:\\*\\*)?\\s*','g'); re.lastIndex=from; const m=re.exec(b); return m?{start:m.index, contentStart:m.index+m[0].length}:null; };
  for(const b of blocks){
    const ansMatch=b.match(/(?:Đáp án(?: đúng)?|Answer)\s*[:\-]?\s*\**\s*([A-D])/i);
    if(!ansMatch) continue;
    const correct='ABCD'.indexOf(ansMatch[1].toUpperCase());
    const pos=[]; let from=0, ok=true;
    for(const L of ['A','B','C','D']){ const pp=findOpt(b,L,from); if(!pp){ ok=false; break; } pos.push(pp); from=pp.contentStart; }
    if(!ok) continue;
    const qtext=b.slice(0,pos[0].start).replace(/^\s*(?:\*\*)?\s*(?:Câu\s*)?\d+\s*[:.)]\s*/i,'').replace(/\*\*/g,'').trim();
    const answers=pos.map((pp,k)=>{ const end=k<3?pos[k+1].start:b.length; return b.slice(pp.contentStart,end).replace(/(?:Đáp án|Answer|Giải thích|Explanation|Lời giải)[\s\S]*$/i,'').replace(/\*\*/g,'').trim(); });
    const q=normalizeAIQuestion({text:qtext,answers,correct},time||20);
    if(!q) continue; const key=aiNormText(q.text); if(seen.has(key)) continue; seen.add(key); out.push(q);
  }
  return out;
}

// ---------- Tạo đề bằng AI ----------
function renderAI(){
  app.innerHTML=`<div class="card"><h1>🤖 Tạo đề bằng AI (Google Gemini)</h1>
  <input id="aiTopic" placeholder="Chủ đề, ví dụ: Ôn tập phân số lớp 5, Bài 12 Sinh học 10...">
  <div class="row"><label class="small">Số câu <input id="aiCount" type="number" value="10" min="1" max="40" style="width:90px"></label>
  <label class="small">Mức độ <select id="aiLevel" style="width:auto"><option>Dễ</option><option selected>Trung bình</option><option>Khó</option><option>Hỗn hợp</option></select></label>
  <label class="small">Thời gian/câu <select id="aiTime" style="width:auto">${[10,15,20,25,30,45,60,90,120].map(t=>`<option ${t===20?'selected':''} value="${t}">${t} giây</option>`).join('')}</select></label></div>
  <label class="small"><b>Tài liệu tham khảo (không bắt buộc):</b> PDF, Word (.docx) hoặc ảnh — có thể chọn nhiều tài liệu cùng lúc. Có thể bấm Ctrl+V để dán ảnh chụp màn hình vào khung dưới. File chỉ dùng để tạo câu hỏi trong lần này, <b>không lưu vào hệ thống</b> để tránh tốn lưu lượng.</label>
  <input type="file" id="aiFile" accept=".pdf,.docx,image/*" multiple>
  <div id="aiFileName" class="small" style="margin:4px 0"></div>
  <div class="row"><a class="btn light" href="https://taphuan.nxbgd.vn/" target="_blank" rel="noopener">📚 Mở SGK phổ thông</a><span class="small">Mở kho sách giáo khoa điện tử của NXB Giáo dục để tham khảo nội dung khi tạo đề.</span></div>
  <div id="aiPaste" contenteditable="true" style="border:2px dashed #bbb;border-radius:10px;padding:14px;min-height:56px;background:#fff">Bấm vào đây rồi nhấn Ctrl+V để dán ảnh chụp màn hình…</div>
  <div id="aiPastePrev"></div>
  <label class="small"><b>API key Gemini của thầy/cô</b> (lấy miễn phí tại Google AI Studio — aistudio.google.com/apikey)${can('systemKeys')||me?.role==='admin'?' — hoặc để trống để dùng kho key hệ thống':''}:</label>
  <input id="aiKey" type="password" placeholder="AIza..." autocomplete="off">
  <div class="row"><a class="btn light" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">🔑 Tới trang lấy API key miễn phí</a><button class="btn" id="saveKey" type="button">💾 Lưu API key</button><span class="small" id="saveKeyMsg"></span></div>
  <p class="small">Key sẽ được lưu vào kho key chung của hệ thống để dùng chung; lần sau thầy/cô không cần nhập lại.</p>
  <button class="btn green" id="doAI">✨ Tạo câu hỏi bằng AI</button> <button class="btn red" id="aiCancel" type="button" style="display:none">⏹ Huỷ tạo</button> <span id="aiStatus" class="small"></span>
  <p class="small">Hệ thống tự kiểm tra đủ số câu, loại câu trùng hoặc lỗi định dạng và kiểm chứng đáp án (đặc biệt câu Toán) trước khi hiện đề. Nếu AI chưa đạt, hệ thống sẽ tự tạo bổ sung hoặc báo tạo lại thay vì đưa ra đề thiếu hay sai đáp án. Khi thầy/cô đính kèm tài liệu, AI học kiến thức từ tài liệu để ra đề kiểm tra đúng phần kiến thức đó; AI có thể đổi cách hỏi và vận dụng kiến thức để tạo đủ số câu yêu cầu, nhưng không đưa kiến thức ngoài tài liệu vào đề.</p>
  <hr>
  <h2>⚡ Tạo nhanh bằng trang Gemini</h2>
  <p class="small">Dùng trang Gemini để tạo đề nhanh, rồi dán kết quả về đây: hệ thống đọc đề, <b>kiểm chứng đáp án</b> và lưu vào thư viện. Cách làm: 1) Bấm "Tạo prompt" rồi "Sao chép prompt". 2) Bấm "Mở Gemini", đính kèm tài liệu (nếu có) rồi dán prompt. 3) Sao chép toàn bộ kết quả của Gemini, dán vào ô dưới và bấm "Đọc đề và kiểm chứng".</p>
  <div class="row"><button class="btn light" id="gemPromptBtn" type="button">📝 Tạo prompt</button><button class="btn light" id="gemCopy" type="button">📋 Sao chép prompt</button><a class="btn" href="https://gemini.google.com/app" target="_blank" rel="noopener">🌐 Mở Gemini</a><span class="small" id="gemMsg"></span></div>
  <textarea id="gemPrompt" rows="5" style="width:100%" placeholder="Prompt sẽ hiện ở đây..."></textarea>
  <textarea id="gemPaste" rows="6" style="width:100%" placeholder="Dán toàn bộ kết quả của Gemini vào đây..."></textarea>
  <button class="btn green" id="gemParse" type="button">✅ Đọc đề và kiểm chứng</button>
  <div id="aiResult" style="margin-top:14px"></div></div>`;
  let pastedImages = aiPastedImages;
  const drawPastePrev = ()=>{ const box=$('#aiPastePrev'); if(!box) return;
    box.innerHTML = pastedImages.length? `<p class="small">📎 Đã có <b>${pastedImages.length} ảnh</b> chụp màn hình đính kèm — xem từng ảnh bên dưới, bấm ✕ Bỏ để loại ảnh không cần:</p>` + pastedImages.map((f,i)=>`<span style="display:inline-block;text-align:center;margin:4px;vertical-align:top"><img src="${URL.createObjectURL(f)}" style="width:92px;height:68px;object-fit:cover;border-radius:8px;border:2px solid #a78bfa"><br><span class="small"><b>Ảnh ${i+1}</b></span> <button type="button" class="btn red" data-rmpaste="${i}" style="padding:1px 8px;font-size:12px">✕ Bỏ</button></span>`).join('') : '';
    box.querySelectorAll('[data-rmpaste]').forEach(b=>b.onclick=()=>{ pastedImages.splice(+b.dataset.rmpaste,1); drawPastePrev(); }); };
  const savedKey = localStorage.getItem('eq_my_key')||''; if (savedKey && !$('#aiKey').value) $('#aiKey').value = savedKey;
  $('#saveKey').onclick = async()=>{ const k = $('#aiKey').value.trim(); if(!k) return alert('Thầy/cô dán API key vào ô trước rồi bấm Lưu nhé!');
    localStorage.setItem('eq_my_key', k); try{ await addKeyToPool(k, me?.email); }catch(e){}
    $('#saveKeyMsg').textContent = 'Đã lưu API key thành công ✔ Từ nay thầy/cô không cần dán lại key nữa.'; };
  window.__eqPasteSink = f=>{ pastedImages.push(f); drawPastePrev(); };
  $('#aiPaste').addEventListener('paste', e=>{ const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/')); if(item){ e.preventDefault(); pastedImages.push(item.getAsFile()); drawPastePrev(); } });
  $('#aiFile').addEventListener('change', ()=>{ const fs=[...$('#aiFile').files]; $('#aiFileName').innerHTML = fs.length? `📎 Đã chọn ${fs.length} tài liệu: ${fs.map(f=>`<b>${esc(f.name)}</b> (${(f.size/1024).toFixed(0)} KB)`).join(', ')}` : ''; });
  const showAIResult=(qs, statusText)=>{
    const title=$('#aiTopic').value.trim()||'Bộ đề AI';
    $('#aiStatus').textContent=statusText;
    $('#aiResult').innerHTML=`${qs.map((q,i)=>`<p class="small">Câu ${i+1}: ${richHtml(q.text)}<br>${q.answers.map((a,j)=>`${SHAPES[j]} ${richHtml(a)}${j===q.correct?' <b>✔</b>':''}`).join('<br>')}</p>`).join('')}
      <div class="row"><button class="btn green" id="aiSave">💾 Lưu vào thư viện</button><button class="btn light" id="aiEdit">Mở trong trình tạo để sửa</button></div>`;
    $('#aiSave').onclick=async()=>{ const chk=await checkQuizLimits(qs.length); if(chk!==true) return alert(chk);
      await store.createQuiz({title,subject:'Tạo bằng AI',questions:qs,ownerUid:me.uid,ownerEmail:me.email}); alert('Đã lưu vào thư viện!'); renderLibrary(); };
    $('#aiEdit').onclick=()=>renderCreate(qs, title, 'Tạo bằng AI');
  };
  const buildGemPrompt=()=>{
    const topic=$('#aiTopic').value.trim()||'(chủ đề thầy/cô tự điền)';
    const count=Math.max(1,Math.min(40,+$('#aiCount').value||10));
    const hasFiles=($('#aiFile').files.length+pastedImages.length)>0;
    return `Hãy đóng vai giáo viên chuyên gia và tạo đúng ${count} câu hỏi trắc nghiệm 4 phương án bằng tiếng Việt về chủ đề: "${topic}". Mức độ: ${$('#aiLevel').value}.\n${hasFiles?'Tôi sẽ đính kèm tài liệu trong cuộc trò chuyện này. Tài liệu là căn cứ kiến thức: hãy học kiến thức từ tài liệu, xác định trọng tâm và ra đề đa dạng đúng trọng tâm đó; được vận dụng kiến thức vào ví dụ/số liệu mới để đủ số câu, nhưng không đưa kiến thức ngoài tài liệu vào đề.\n':''}Mỗi câu có đúng 1 đáp án đúng và 3 phương án sai hợp lý, không tương đương đáp án đúng. Trước khi chốt đáp án, hãy tự giải từng câu thật cẩn thận (câu Toán phải tính toán đầy đủ).\nTrình bày đúng định dạng sau cho từng câu, không thêm lời dẫn:\nCâu 1: [nội dung câu hỏi]\nA. [phương án A]\nB. [phương án B]\nC. [phương án C]\nD. [phương án D]\nĐáp án: [chữ cái đáp án đúng]\nGiải thích: [lời giải ngắn gọn]\nCông thức viết dạng $...$ nếu cần.`;
  };
  $('#gemPromptBtn').onclick=()=>{ $('#gemPrompt').value=buildGemPrompt(); $('#gemMsg').textContent='Đã tạo prompt ✔'; };
  $('#gemCopy').onclick=async()=>{ if(!$('#gemPrompt').value) $('#gemPrompt').value=buildGemPrompt(); try{ await navigator.clipboard.writeText($('#gemPrompt').value); $('#gemMsg').textContent='Đã sao chép prompt ✔'; }catch(e){ $('#gemPrompt').select(); $('#gemMsg').textContent='Thầy/cô bấm Ctrl+C để sao chép nhé!'; } };
  $('#gemParse').onclick=async()=>{
    const qs=parseGeminiText($('#gemPaste').value, +$('#aiTime').value||20);
    if(!qs.length) return alert('Chưa đọc được câu hỏi nào. Thầy/cô kiểm tra lại kết quả đã dán (cần dạng Câu 1: ... A. ... B. ... C. ... D. ... Đáp án: ...) nhé!');
    const topic=$('#aiTopic').value.trim()||'Bộ đề AI';
    const requested=Math.max(1,Math.min(40,+$('#aiCount').value||10));
    let note=`Đã đọc ${qs.length} câu từ Gemini.${qs.length<requested?` Còn thiếu ${requested-qs.length} câu so với ${requested} câu thầy/cô yêu cầu — thầy/cô yêu cầu Gemini bổ sung hoặc tự thêm câu trước khi lưu.`:''}`;
    const ownKey=$('#aiKey').value.trim()||localStorage.getItem('eq_my_key')||'';
    if(ownKey||can('systemKeys')||me?.role==='admin'){
      $('#gemParse').disabled=true; $('#aiStatus').textContent='Đang kiểm chứng đáp án…';
      try{
        const allParts=[];
        for (const upFile of $('#aiFile').files){ const e1=await extractFileForAI(upFile); allParts.push(...e1.parts); }
        for (let k=0;k<pastedImages.length;k++){ const e2=await extractFileForAI(pastedImages[k]); allParts.push(...e2.parts); }
        const checks=await verifyAIQuestions(qs, topic, allParts, ownKey, {deadline:Date.now()+180000});
        let corr=0; const bad=[];
        qs.forEach((q,i)=>{ const c=checks.get(i); if(c&&c.answer>=0&&c.answer<=3&&c.answer!==q.correct&&c.confidence==='high'){ q.correct=c.answer; corr++; } else if(!c||c.answer!==q.correct) bad.push(i+1); });
        note+=` Đã kiểm chứng đáp án${corr?`, sửa ${corr} câu`:''}.${bad.length?` Câu ${bad.join(', ')} cần thầy/cô kiểm tra lại trước khi lưu.`:''}`;
      }catch(e){ note+=' (Chưa kiểm chứng được: '+e.message+')'; }
      $('#gemParse').disabled=false;
    } else note+=' Thầy/cô rà soát đáp án trước khi lưu nhé!';
    showAIResult(qs, note);
  };
  $('#doAI').onclick=async()=>{
    const topic=$('#aiTopic').value.trim(); if(!topic) return alert('Thầy/cô nhập chủ đề trước nhé!');
    if ($('#doAI').disabled) return;
    const count=Math.max(1,Math.min(40,+$('#aiCount').value||10)), ownKey=($('#aiKey').value.trim()||localStorage.getItem('eq_my_key')||''); if($('#aiKey').value.trim()) localStorage.setItem('eq_my_key',$('#aiKey').value.trim());
    // Chong treo: co dong ho dem giay, bao dang thu model nao, nut Huy, va thoi han toi da — khong de trang dung yen vo han
    const ac = new AbortController();
    const ctl = { signal: ac.signal, deadline: Date.now() + Math.min(420000, Math.max(180000, count*9000)), model: '', phase: 'Đang tạo câu hỏi' };
    ctl.onProgress = m => { ctl.model = m; };
    const startedAt = Date.now();
    const drawStatus = ()=>{ const s = Math.floor((Date.now()-startedAt)/1000); $('#aiStatus').textContent = (ctl.phase||'Đang tạo câu hỏi')+', thầy/cô chờ một chút… ('+s+' giây'+(ctl.model?', đang thử model '+ctl.model:'')+')'; };
    drawStatus(); const statusTimer = setInterval(drawStatus, 1000);
    $('#doAI').disabled = true; $('#aiCancel').style.display = ''; $('#aiCancel').onclick = ()=>ac.abort();
    try{
      const allParts=[], docNames=[];
      for (const upFile of $('#aiFile').files){ const e1=await extractFileForAI(upFile); allParts.push(...e1.parts); docNames.push(upFile.name); }
      for (let k=0;k<pastedImages.length;k++){ const e2=await extractFileForAI(pastedImages[k]); allParts.push(...e2.parts); docNames.push('Ảnh chụp màn hình '+(k+1)); }
      const extra = { parts: allParts, note: docNames.length? ' (dựa trên tài liệu: '+docNames.join(', ')+')' : '' };
      const hasDoc = extra.parts.length>0;
      const docGrounding = hasDoc ? 'TÀI LIỆU LÀ CĂN CỨ KIẾN THỨC: Hãy đóng vai giáo viên chuyên gia về lĩnh vực của tài liệu: học và nắm vững kiến thức trong tài liệu đính kèm, xác định các trọng tâm kiến thức, rồi ra đề đa dạng (nhận biết, thông hiểu, vận dụng) đúng các trọng tâm đó, tránh hỏi vụn vặt ngoài trọng tâm. Được diễn đạt lại, đổi cách hỏi, vận dụng kiến thức vào ví dụ/tình huống/số liệu mới và hỏi cùng một kiến thức ở nhiều góc độ để tạo đủ số câu yêu cầu; không bị giới hạn bởi số ý nêu trực tiếp trong tài liệu. Tuy nhiên không đưa vào kiến thức, khái niệm, định nghĩa hay nội dung ngoài phạm vi kiến thức của tài liệu, và không làm trái với tài liệu. Chủ đề ở trên chỉ là phạm vi mong muốn; phần nào nằm ngoài kiến thức tài liệu thì bỏ qua. Trong "solution", nêu ngắn gọn kiến thức trong tài liệu mà câu hỏi kiểm tra.\n' : '';
      const aiTime = +$('#aiTime').value;
      const requestQuestions = async(need, avoidTexts)=>{
        const avoid = avoidTexts.length ? `\nKhông được trùng hoặc gần giống các câu đã có sau đây:\n${avoidTexts.slice(-40).map((t,i)=>`${i+1}. ${String(t).slice(0,180)}`).join('\n')}` : '';
        const prompt=`Hãy đóng vai giáo viên chuyên gia về lĩnh vực này và tạo đúng ${need} câu hỏi trắc nghiệm 4 phương án bằng TIẾNG VIỆT về chủ đề: "${topic}". Mức độ: ${$('#aiLevel').value}. Các câu phải đa dạng, đúng trọng tâm kiến thức, không lặp lại nội dung hay ý hỏi của nhau.
${docGrounding}Mỗi câu có đúng 1 đáp án đúng và 3 phương án sai hợp lý nhưng không tương đương đáp án đúng. Được dùng công thức dạng $...$ (LaTeX) và công thức hóa học khi cần.
Trước khi chốt đáp án, hãy tự giải từng câu: với câu Toán phải tính toán cẩn thận, kiểm tra kết quả tính được khớp đúng một phương án; không để hai phương án tương đương nhau (ví dụ 1/2 và 0,5).
Chỉ trả về JSON thuần (không markdown) dạng: {"questions":[{"text":"...","answers":["...","...","...","..."],"correct":0,"solution":"lời giải hoặc lý do ngắn gọn chứng minh đáp án"}]}. Mọi dấu gạch chéo ngược trong công thức LaTeX phải được thoát đúng chuẩn JSON (viết hai dấu gạch chéo ngược thay cho một dấu, ví dụ $\\\\frac{1}{2}$).
correct là vị trí đáp án đúng từ 0 đến 3, hãy xáo trộn vị trí đáp án đúng giữa các câu.${avoid}`;
        return generateAIJson([{text:prompt}, ...extra.parts], ownKey, ctl);
      };
      let candidates=[]; const seenAI=new Set();
      for(let round=0; round<12 && candidates.length<count; round++){
        ctl.phase = round===0 ? (hasDoc?'Đang tạo câu hỏi theo kiến thức tài liệu':'Đang tạo câu hỏi') : `Đang bổ sung câu còn thiếu (${candidates.length}/${count})`;
        const needNow=count-candidates.length;
        const parsed = await requestQuestions(Math.min(20, needNow), candidates.map(q=>q.text));
        candidates.push(...collectAIQuestions(parsed, aiTime, seenAI, needNow));
      }
      if(candidates.length<count) throw new Error(hasDoc ? `AI chưa tạo đủ ${count} câu đạt kiểm tra theo kiến thức tài liệu (mới có ${candidates.length} câu). Thầy/cô bấm tạo lại nhé!` : `AI chưa tạo đủ ${count} câu hợp lệ (mới có ${candidates.length} câu đạt kiểm tra định dạng và không trùng lặp). Thầy/cô bấm tạo lại nhé!`);
      let replacedAI=0, correctedAI=0;
      ctl.phase=hasDoc?'Đang kiểm chứng đáp án theo kiến thức tài liệu':'Đang kiểm chứng đáp án';
      let checks=await verifyAIQuestions(candidates, topic, extra.parts, ownKey, ctl);
      for(let vround=0; vround<2; vround++){
        const disputed=[];
        candidates.forEach((q,i)=>{ const c=checks.get(i); if(!c||c.answer!==q.correct) disputed.push(i); });
        if(!disputed.length) break;
        const toReplace=[];
        disputed.forEach(i=>{ const c=checks.get(i); if(c&&c.answer>=0&&c.answer<=3&&c.confidence==='high'){ candidates[i].correct=c.answer; correctedAI++; } else toReplace.push(i); });
        if(!toReplace.length) break;
        ctl.phase='Đang thay câu chưa đạt kiểm chứng';
        const fresh=[];
        for(let br=0; br<6 && fresh.length<toReplace.length; br++){
          const parsed=await requestQuestions(Math.min(20, toReplace.length-fresh.length), [...candidates.map(q=>q.text), ...fresh.map(q=>q.text)]);
          fresh.push(...collectAIQuestions(parsed, aiTime, seenAI, toReplace.length-fresh.length));
        }
        if(!fresh.length) break;
        const replacedIdx=[];
        toReplace.forEach((idx,k)=>{ if(fresh[k]){ candidates[idx]=fresh[k]; replacedIdx.push(idx); replacedAI++; } });
        ctl.phase=hasDoc?'Đang kiểm chứng đáp án theo kiến thức tài liệu':'Đang kiểm chứng đáp án';
        const rechecks=await verifyAIQuestions(replacedIdx.map(i=>candidates[i]), topic, extra.parts, ownKey, ctl);
        replacedIdx.forEach((idx,k)=>{ const c=rechecks.get(k); if(c) checks.set(idx,c); else checks.delete(idx); });
      }
      candidates.forEach((q,i)=>{ const c=checks.get(i); if(c&&c.answer>=0&&c.answer<=3&&c.answer!==q.correct){ q.correct=c.answer; correctedAI++; } });
      const qs=candidates.slice(0,count).map(q=>({text:q.text,type:'quiz',answers:q.answers,correct:q.correct,time:q.time,points:1000,media:null}));
      showAIResult(qs, `Đã tạo đủ ${qs.length} câu ${hasDoc?'theo kiến thức tài liệu ':''}và kiểm chứng đáp án${extra.note}.${replacedAI?` Đã thay ${replacedAI} câu chưa đạt kiểm chứng.`:''}${correctedAI?` Đã sửa vị trí đáp án của ${correctedAI} câu theo kiểm chứng.`:''}`);
    }catch(e){ if (e?.cancelled || ac.signal.aborted){ $('#aiStatus').textContent='Đã huỷ tạo câu hỏi.'; } else { $('#aiStatus').textContent=''; alert('Tạo đề chưa được: '+e.message); } }
    finally{ clearInterval(statusTimer); $('#doAI').disabled = false; $('#aiCancel').style.display = 'none'; }
  };
}

// ---------- Lớp học ----------
async function renderClasses(){
  const all=await store.listClasses();
  const mine = me?.role==='admin' ? all : all.filter(c=>c.ownerUid===me?.uid);
  app.innerHTML=`<div class="card"><h1>🏫 Lớp học của tôi</h1><p class="small">Gói ${esc(myPlan().name)}${limit('maxClasses')?` • Tối đa ${limit('maxClasses')} lớp`:''}${limit('maxMembersPerClass')?` • Tối đa ${limit('maxMembersPerClass')} thành viên/lớp`:''}</p>
  <div class="row"><input class="grow" id="clsName" placeholder="Tên lớp mới, ví dụ: 5A1"><button class="btn green" id="addCls">+ Tạo lớp</button></div>
  ${mine.map(c=>`<div class="card" style="background:#fafafa"><b>${esc(c.name)}</b> <span class="small">(${(c.members||[]).length} thành viên)</span>
    <div>${(c.members||[]).map((m,i)=>`<span class="player">${esc(m)} <a href="#" data-rm="${c.id}:${i}" style="color:#4c1d95">✕</a></span>`).join('')}</div>
    <div><label class="small"><b>Thêm học sinh vào lớp:</b> dán hoặc nhập danh sách, <b>mỗi học sinh 1 hàng</b> (dán từ Excel, Word hay Zalo đều được; tên trùng trong lớp sẽ tự bỏ qua):</label>
    <textarea data-memberlist="${c.id}" rows="4" placeholder="Nguyễn Văn A&#10;Trần Thị B&#10;Lê Văn C"></textarea>
    <div class="row"><button class="btn light" data-addm="${c.id}">+ Thêm danh sách vào lớp</button><button class="btn red" data-delcls="${c.id}">Xoá lớp</button></div></div></div>`).join('')||'<p class="small">Chưa có lớp nào.</p>'}</div>`;
  $('#addCls').onclick=async()=>{ const name=$('#clsName').value.trim(); if(!name) return alert('Thầy nhập tên lớp nhé!');
    const limC=limit('maxClasses'); if(limC>0&&mine.length>=limC) return alert(`Gói ${myPlan().name} tối đa ${limC} lớp.`);
    await store.saveClass({name,ownerUid:me.uid,ownerEmail:me.email,members:[]}); renderClasses(); };
  app.querySelectorAll('[data-addm]').forEach(b=>b.onclick=async()=>{ const c=mine.find(x=>x.id===b.dataset.addm); const ta=app.querySelector(`[data-memberlist="${c.id}"]`); const names=(ta?.value||'').split(/\n+/).map(x=>x.trim()).filter(Boolean); if(!names.length) return alert('Thầy dán/nhập danh sách học sinh (mỗi học sinh 1 hàng) nhé!');
    const limM=limit('maxMembersPerClass'); const cur=[...(c.members||[])]; const fresh=names.filter(n=>!cur.includes(n)); let add=fresh;
    if(limM>0 && cur.length+fresh.length>limM){ add=fresh.slice(0, Math.max(0, limM-cur.length)); if(!add.length) return alert(`Gói ${myPlan().name} tối đa ${limM} thành viên / lớp.`); }
    c.members=[...cur, ...add]; await store.saveClass(c); alert(`Đã thêm ${add.length} học sinh vào lớp ${c.name}${names.length-add.length>0?` (bỏ qua ${names.length-add.length} tên trùng hoặc vượt giới hạn gói)`:''}.`); renderClasses(); });
  app.querySelectorAll('[data-rm]').forEach(a=>a.onclick=async e=>{ e.preventDefault(); const [cid,idx]=a.dataset.rm.split(':'); const c=mine.find(x=>x.id===cid); c.members.splice(+idx,1); await store.saveClass(c); renderClasses(); });
  app.querySelectorAll('[data-delcls]').forEach(b=>b.onclick=async()=>{ if(confirm('Xoá lớp này?')){ await store.deleteClass(b.dataset.delcls); renderClasses(); } });
}

// ---------- Sắp xếp bảng: mọi bảng có class "sortable" đều có nút ↕ ở từng cột ----------
function enableSorting(root){
  root.querySelectorAll('table.sortable').forEach(table=>{
    const head = table.rows[0]; if(!head) return;
    [...head.cells].forEach((th,idx)=>{ if(th.dataset.nosort) return;
      const btn=document.createElement('button'); btn.textContent=' ↕'; btn.title='Sắp xếp cột này'; btn.style.cssText='border:0;background:#eee;border-radius:6px;cursor:pointer;padding:2px 7px;margin-left:4px';
      let asc=true;
      btn.onclick=()=>{ const rows=[...table.rows].slice(1); const val=r=>{ const c=r.cells[idx]; const v=(c?.dataset?.sort ?? c?.textContent ?? '').trim(); const n=parseFloat(v.replace(/[^\d.-]/g,'')); return v!==''&&!isNaN(n)&&/^[\d\s.,:/-]+$/.test(v)?n:v.toLowerCase(); };
        rows.sort((a,b)=>{ const x=val(a),y=val(b); return (x<y?-1:x>y?1:0)*(asc?1:-1); }); asc=!asc; rows.forEach(r=>table.appendChild(r)); };
      th.appendChild(btn); });
  });
}

// ---------- Quản trị: tab Thành viên / API key / Gói thành viên ----------
function renderAdmin(tab){
  app.innerHTML=`<div class="card"><h1>👑 Quản trị hệ thống</h1>
  <div class="row">
    <button class="btn ${tab==='members'?'':'light'}" data-tab="members">👥 Thành viên</button>
    <button class="btn ${tab==='keys'?'':'light'}" data-tab="keys">🔑 API key</button>
    <button class="btn ${tab==='plans'?'':'light'}" data-tab="plans">💎 Gói thành viên</button>
    <button class="btn ${tab==='settings'?'':'light'}" data-tab="settings">⚙️ Cài đặt khác</button>
  </div><div id="tabBody" style="margin-top:14px"></div></div>`;
  app.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>renderAdmin(b.dataset.tab));
  ({members:renderAdminMembers, keys:renderAdminKeys, plans:renderAdminPlans, settings:renderAdminSettings})[tab]($('#tabBody'));
}
async function renderAdminDevices(uid){
  stopListen();
  const us = await F.getDoc(F.doc(db,'users',uid)); const u = us.exists()? us.data() : {};
  const ds = await F.getDocs(F.collection(db,'users',uid,'devices'));
  const rows = ds.docs.map(d=>({id:d.id, ...d.data()})).sort((a,b)=>(b.lastLoginAt||0)-(a.lastLoginAt||0));
  app.innerHTML = `<div class="card"><h1>📱 Thiết bị đăng nhập</h1>
  <p><b>${esc(u.displayName||'(chưa có tên)')}</b> • ${esc(u.email||'')} • Tổng số thiết bị: <b>${rows.length}</b></p>
  <p class="small">Mỗi thiết bị có một ID riêng — thiết bị dùng ID đó đăng nhập ở IP khác vẫn tính là cùng một thiết bị. Bấm vào một dòng thiết bị để xem chi tiết lịch sử đăng nhập của thiết bị đó.</p>
  ${rows.length? `<div style="overflow-x:auto"><table class="sortable"><tr><th>STT</th><th>Tên thiết bị</th><th>ID thiết bị</th><th>Đăng nhập lần đầu</th><th>Đăng nhập gần nhất</th><th>IP gần nhất</th></tr>
  ${rows.map((v,ix)=>{ const logs=(Array.isArray(v.logins)&&v.logins.length)?v.logins:[{at:v.lastLoginAt,ip:v.ip},{at:v.firstLoginAt,ip:v.ip}].filter(x=>x.at);
    return `<tr data-devrow="${esc(v.id)}" style="cursor:pointer" title="Bấm để xem lịch sử đăng nhập"><td data-sort="${ix+1}">${ix+1}</td><td><b>${esc(v.name)}</b></td><td><span class="small">${esc(v.id)}</span></td><td data-sort="${v.firstLoginAt||0}">${fmtDT(v.firstLoginAt)}</td><td data-sort="${v.lastLoginAt||0}">${fmtDT(v.lastLoginAt)}</td><td>${esc(v.ip||'')}</td></tr>
  <tr data-devdetail="${esc(v.id)}" style="display:none"><td colspan="6"><b class="small">🕘 Chi tiết lịch sử đăng nhập của thiết bị "${esc(v.name)}":</b><table><tr><th>STT</th><th>Thời gian đăng nhập</th><th>Địa chỉ IP</th></tr>${logs.map((l,j)=>`<tr><td>${j+1}</td><td>${fmtDT(l.at)}</td><td>${esc(l.ip||'Không rõ')}</td></tr>`).join('')||'<tr><td colspan="3">Chưa có lịch sử.</td></tr>'}</table></td></tr>`; }).join('')}</table></div>` : '<p class="small">Chưa có thiết bị nào đăng nhập.</p>'}
  <button class="btn" id="devBack">← Quay lại Quản trị thành viên</button></div>`;
  enableSorting(app);
  $('#devBack').onclick=()=>renderAdmin('members');
  app.querySelectorAll('[data-devrow]').forEach(r=>r.onclick=()=>{ const d=app.querySelector(`[data-devdetail="${r.dataset.devrow}"]`); if(d) d.style.display=d.style.display==='none'?'':'none'; });
}
async function renderAdminMembers(box){
  if (DEMO){ box.innerHTML='<p>Bản demo chưa nối Firebase.</p>'; return; }
  const snap=await F.getDocs(F.query(F.collection(db,'users'),F.orderBy('createdAt','asc')));
  const users=snap.docs.map(d=>({uid:d.id,...d.data()}));
  const statusTxt={pending:'⏳ Chờ duyệt',approved:'✅ Đang hoạt động',blocked:'🚫 Đã chặn'};
  box.innerHTML=`<p class="small">${users.length} thành viên • Bấm ↕ trên đầu cột để sắp xếp • Bấm số thiết bị để xem tên thiết bị + IP.</p>
  <div style="overflow-x:auto"><table class="sortable"><tr><th>Thành viên</th><th>Trạng thái</th><th>Gói</th><th>Hạn sử dụng</th><th>Thiết bị</th><th data-nosort>Thao tác</th></tr>
  ${users.map(u=>`<tr>
    <td>${avatarHtml(u,26)} <b class="${nameClass(u)}">${esc(u.displayName||'(chưa có tên)')}</b><br><span class="small">${esc(u.email)}${u.role==='admin'?' • 👑 Admin':''}<br>Đăng ký: ${fmtDate(u.createdAt)}</span></td>
    <td>${statusTxt[u.status]||esc(u.status)}</td>
    <td><b>${esc((plans[u.plan||'free']?.name)||'Free')}</b></td>
    <td data-sort="${u.expiresAt||9999999999999}">${fmtDate(u.expiresAt)}${u.expiresAt&&Date.now()>u.expiresAt?' <b style="color:#e11d48">(hết hạn)</b>':''}</td>
    <td><button class="btn light" data-devices="${u.uid}">📱 Xem (<span data-devcount="${u.uid}">…</span>)</button><div data-devlist="${u.uid}"></div></td>
    <td><div class="row">
      ${u.status==='pending'?`<button class="btn green" data-act="approve" data-u="${u.uid}">Duyệt</button>`:''}
      ${u.status!=='blocked'?`<button class="btn red" data-act="block" data-u="${u.uid}">Chặn</button>`:`<button class="btn green" data-act="unblock" data-u="${u.uid}">Bỏ chặn</button>`}
      <button class="btn light" data-act="resetpw" data-u="${u.uid}">🔑 Reset MK</button>
      <button class="btn light" data-act="edit" data-u="${u.uid}">Sửa</button>
      ${u.uid!==me.uid?`<button class="btn gray" data-act="delete" data-u="${u.uid}">Xoá</button>`:''}
    </div><div data-edit="${u.uid}"></div></td></tr>`).join('')}</table></div>`;
  enableSorting(box);
  function can2(u,k){ if(u.role==='admin') return true; if(u.features?.[k]===false) return false; const pf=plans[u.plan||'free']?.features; return !(pf&&(pf[k]===0||pf[k]===false)); }
  users.forEach(async u=>{ const ds=await F.getDocs(F.collection(db,'users',u.uid,'devices')); const el=box.querySelector(`[data-devcount="${u.uid}"]`); if(el) el.textContent=ds.size; });
  box.querySelectorAll('[data-devices]').forEach(b=>b.onclick=()=>renderAdminDevices(b.dataset.devices));
  box.querySelectorAll('[data-act]').forEach(b=>b.onclick=async()=>{ const uid=b.dataset.u, act=b.dataset.act, ref=F.doc(db,'users',uid), u=users.find(x=>x.uid===uid);
    if(act==='approve'){ await F.updateDoc(ref,{status:'approved', plan:u.plan||'free'}); renderAdmin('members'); }
    if(act==='block'&&confirm(`Chặn tài khoản ${u.email}?`)){ await F.updateDoc(ref,{status:'blocked'}); renderAdmin('members'); }
    if(act==='unblock'){ await F.updateDoc(ref,{status:'approved'}); renderAdmin('members'); }
    if(act==='delete'&&confirm(`XOÁ thành viên ${u.email}? Tài khoản sẽ không đăng nhập được nữa.`)){ const ds=await F.getDocs(F.collection(db,'users',uid,'devices')); for(const d of ds.docs) await F.deleteDoc(d.ref); await F.deleteDoc(ref); renderAdmin('members'); }
    if(act==='resetpw'){ if(!confirm(`Reset mật khẩu cho ${u.email}?\n\nHệ thống sẽ gửi email đặt lại mật khẩu của Firebase tới địa chỉ này, đồng thời bật chế độ bắt buộc đổi mật khẩu ở lần đăng nhập tiếp theo.`)) return;
      try{ await A.sendPasswordResetEmail(auth, u.email); await F.updateDoc(ref,{forcePwChange:true}); alert(`Đã gửi email đặt lại mật khẩu tới ${u.email} và bật chế độ bắt buộc đổi mật khẩu khi đăng nhập.`); }
      catch(e){ alert('Chưa gửi được email đặt lại mật khẩu: '+e.message); } }
    if(act==='edit'){ const eb=box.querySelector(`[data-edit="${uid}"]`);
      eb.innerHTML=`<div style="min-width:280px;text-align:left">
      <input data-e="name" value="${esc(u.displayName||'')}" placeholder="Tên thành viên">
      <label class="small">Gói thành viên:</label><select data-e="plan">${Object.entries(plans).map(([id,p])=>`<option value="${id}" ${(u.plan||'free')===id?'selected':''}>${esc(p.name)}</option>`).join('')}</select>
      <label class="small">Hạn sử dụng:</label><input data-e="exp" type="date" value="${u.expiresAt?new Date(u.expiresAt).toISOString().slice(0,10):''}">
      <label class="small"><input type="checkbox" data-e="noexp" ${!u.expiresAt?'checked':''} style="width:auto"> Không giới hạn hạn dùng</label><br>
      <label class="small">Vai trò:</label><select data-e="role"><option value="teacher" ${u.role!=='admin'?'selected':''}>Giáo viên</option><option value="admin" ${u.role==='admin'?'selected':''}>Admin</option></select>
      <b class="small">Chức năng được sử dụng (mặc định theo gói, tùy chỉnh riêng cho thành viên này):</b><br>
      ${FEATURES.map(([k,label])=>`<label class="small"><input type="checkbox" data-e="f-${k}" ${plans[u.plan||'free']?.features?.[k]?'checked':''} style="width:auto"> ${label}</label><br>`).join('')}
      <button class="btn green" data-save="${uid}">💾 Lưu thay đổi</button></div>`;
      eb.querySelector('[data-e="plan"]').onchange=e=>{ const pf=plans[e.target.value]?.features||{}; FEATURES.forEach(([k])=>{ const c=eb.querySelector(`[data-e="f-${k}"]`); if(c) c.checked=!!pf[k]; }); };
      eb.querySelector('[data-save]').onclick=async()=>{ const features={}; FEATURES.forEach(([k])=>features[k]=eb.querySelector(`[data-e="f-${k}"]`).checked);
        const noexp=eb.querySelector('[data-e="noexp"]').checked, expVal=eb.querySelector('[data-e="exp"]').value;
        await F.updateDoc(ref,{displayName:eb.querySelector('[data-e="name"]').value.trim(), plan:eb.querySelector('[data-e="plan"]').value, role:eb.querySelector('[data-e="role"]').value, features, expiresAt:noexp?null:(expVal?new Date(expVal+'T23:59:59').getTime():null)});
        alert('Đã lưu thay đổi.'); renderAdmin('members'); }; }
  });
}
async function renderAdminKeys(box){
  if (DEMO){ box.innerHTML='<p>Bản demo chưa nối Firebase.</p>'; return; }
  const snap=await F.getDocs(F.collection(db,'apiKeys'));
  const keys=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.addedAt||0)-(a.addedAt||0));
  const badge={ready:'<span class="badge" style="background:#16a34a;color:#fff">🟢 Sẵn sàng</span>', quota:'<span class="badge" style="background:#fcd34d">🟡 Hết hạn mức</span>', error:'<span class="badge" style="background:#e11d48;color:#fff">🔴 Lỗi</span>'};
  box.innerHTML=`<p class="small">Kho API key Gemini của hệ thống. Hệ thống tự xoay vòng key sẵn sàng khi tạo đề AI; key hết hạn mức sẽ chuyển vàng, key lỗi chuyển đỏ.</p>
  <div class="row"><input class="grow" id="newKey" placeholder="Thêm API key Gemini mới (AIza...)"><button class="btn green" id="addKeyBtn">+ Thêm key</button></div>
  <div style="overflow-x:auto"><table class="sortable"><tr><th>API key</th><th>Người thêm</th><th>Ngày giờ thêm</th><th>Trạng thái</th><th>Lần dùng cuối</th><th data-nosort>Thao tác</th></tr>
  ${keys.map(k=>`<tr><td><code style="font-size:16px">${esc(maskKey(k.key))}</code> <button class="btn light" data-copy="${k.id}">📋 Copy đầy đủ</button></td>
    <td>${esc(k.addedBy||'')}</td><td data-sort="${k.addedAt||0}">${fmtDT(k.addedAt)}</td><td>${badge[k.status]||badge.ready}${k.lastError?`<br><span class="small">${esc(k.lastError)}</span>`:''}</td>
    <td data-sort="${k.lastUsedAt||0}">${fmtDT(k.lastUsedAt)}</td>
    <td><div class="row">${k.status!=='ready'?`<button class="btn light" data-reset="${k.id}">Đặt lại sẵn sàng</button>`:''}<button class="btn red" data-delkey="${k.id}">Xoá</button></div></td></tr>`).join('')||'<tr><td colspan="6">Chưa có API key nào trong kho.</td></tr>'}
  </table></div>`;
  enableSorting(box);
  $('#addKeyBtn').onclick=async()=>{ const v=$('#newKey').value.trim(); if(!v) return alert('Admin dán API key vào ô nhé!'); await addKeyToPool(v, me.email); renderAdmin('keys'); };
  box.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{ const k=keys.find(x=>x.id===b.dataset.copy);
    try{ await navigator.clipboard.writeText(k.key); alert('Đã copy đầy đủ API key.'); }catch{ prompt('Copy API key này:', k.key); } });
  box.querySelectorAll('[data-delkey]').forEach(b=>b.onclick=async()=>{ if(confirm('Xoá API key này khỏi kho hệ thống?')){ await F.deleteDoc(F.doc(db,'apiKeys',b.dataset.delkey)); renderAdmin('keys'); } });
  box.querySelectorAll('[data-reset]').forEach(b=>b.onclick=async()=>{ await markKey(b.dataset.reset,{status:'ready',lastError:''}); renderAdmin('keys'); });
}
async function renderAdminSettings(box){
  const st = window.__siteSettings||{};
  const fx = st.effect||{};
  let bgImg = st.bgImage||'';
  const FXOPTS = [['none','Không có hiệu ứng'],['rain','🌧️ Mưa rơi'],['snow','❄️ Tuyết rơi'],['hearts','💗 Trái tim rơi'],['mai','🌼 Hoa mai (Tết)'],['dao','🌸 Hoa đào (Tết)'],['banhchung','🟩 Bánh chưng (Tết)'],['tree','🎄 Cây thông Noel'],['reindeer','🦌 Tuần lộc'],['santa','🎅 Ông già Noel']];
  box.innerHTML = `<p class="small">Cài đặt chung cho toàn bộ trang — áp dụng ngay cho mọi người dùng, không cần tải lại trang.</p>
  <div class="card" style="background:#fafafa"><h2>🏷️ Phiên bản</h2>
  <label class="small">Số phiên bản hiển thị ở chân trang: <input id="stVersion" value="${esc(st.version||'1.0')}" style="width:160px" placeholder="Ví dụ: 1.0"></label></div>
  <div class="card" style="background:#fafafa"><h2>🖼️ Hình nền trang</h2>
  <input type="file" accept="image/*" id="stBgFile"><div id="stBgPrev">${bgImg?`<img src="${bgImg}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px">`:''}</div>
  <button class="btn red" id="stBgDel" style="padding:6px 12px;font-size:13px">🗑️ Xóa hình nền trang</button></div>
  <div class="card" style="background:#fafafa"><h2>✨ Hiệu ứng trang (theo mùa, ngày lễ)</h2>
  <label class="small">Chọn hiệu ứng: <select id="stFxType" style="width:auto">${FXOPTS.map(([v,l])=>`<option value="${v}" ${(fx.type||'none')===v?'selected':''}>${l}</option>`).join('')}</select></label>
  <div class="row"><label class="small">Mật độ: <b id="stFxDenVal">${fx.density??30}</b></label><input type="range" id="stFxDen" min="5" max="80" value="${fx.density??30}" class="grow" style="width:auto;margin:0"></div>
  <div class="row"><label class="small">Tốc độ rơi: <b id="stFxSpdVal">${fx.speed??1}</b>x</label><input type="range" id="stFxSpd" min="0.3" max="2.5" step="0.1" value="${fx.speed??1}" class="grow" style="width:auto;margin:0"></div>
  <div class="row"><label class="small">Kích cỡ hạt: <b id="stFxSizeVal">${fx.size??22}</b>px</label><input type="range" id="stFxSize" min="12" max="44" value="${fx.size??22}" class="grow" style="width:auto;margin:0"></div>
  <p class="small">Mật độ là số hạt rơi trên màn hình cùng lúc. Hiệu ứng chỉ để ngắm, không che nút bấm (bấm xuyên qua được).</p></div>
  <div class="card" style="background:#fafafa"><h2>🎨 CSS tuỳ chỉnh (nhúng vào thẻ &lt;head&gt;)</h2>
  <p class="small">Dán mã CSS vào đây để tự tạo hiệu ứng trang riêng (đổi màu nền, viền thẻ, hoạt ảnh...). CSS được chèn vào thẻ &lt;head&gt; của trang và áp dụng cho mọi người dùng. Ví dụ: <code>.card{border:2px solid #f9a8d4}</code></p>
  <textarea id="stCss" rows="7" style="font-family:Consolas,monospace;font-size:14px" placeholder="/* Dán CSS tuỳ chỉnh tại đây */">${esc(st.customCss||'')}</textarea></div>
  <div class="card" style="background:#fafafa"><h2>🔐 Đăng ký tài khoản</h2>
  <label class="small"><input type="checkbox" id="stRegFree" ${st.regFree?'checked':''} style="width:auto"> <b>Đăng ký tự do</b> — đăng ký xong dùng ngay, không cần admin phê duyệt</label><br>
  <label class="small"><input type="checkbox" id="stRegLock" ${st.regLock?'checked':''} style="width:auto"> <b>Khóa đăng ký</b> — không cho đăng ký tài khoản mới (khi đang khóa, Đăng ký tự do không còn tác dụng)</label>
  <p class="small">Hệ thống tự chống spam: mỗi thiết bị / địa chỉ IP chỉ được đăng ký 1 tài khoản; đăng ký thêm sẽ bị từ chối kèm bảng liên hệ tác giả.</p></div>
  <button class="btn green" id="stSave">💾 Lưu cài đặt</button> <span id="stMsg" class="small"></span>`;
  const bf=$('#stBgFile'); if(bf) bf.onchange=async()=>{ const f=bf.files[0]; if(!f) return; bgImg=await compressImage(f); $('#stBgPrev').innerHTML=`<img src="${bgImg}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px">`; };
  const bd=$('#stBgDel'); if(bd) bd.onclick=()=>{ bgImg=''; $('#stBgPrev').innerHTML=''; const f=$('#stBgFile'); if(f) f.value=''; };
  const den=$('#stFxDen'); if(den) den.oninput=()=>{ $('#stFxDenVal').textContent=den.value; };
  const spd=$('#stFxSpd'); if(spd) spd.oninput=()=>{ $('#stFxSpdVal').textContent=spd.value; };
  const siz=$('#stFxSize'); if(siz) siz.oninput=()=>{ $('#stFxSizeVal').textContent=siz.value; };
  $('#stSave').onclick=async()=>{ await saveSiteSettings({ version: $('#stVersion').value.trim()||'1.0', bgImage: bgImg, effect:{ type: $('#stFxType').value, density:+$('#stFxDen').value, speed:+$('#stFxSpd').value, size:+$('#stFxSize').value }, customCss: $('#stCss').value, regFree: $('#stRegFree').checked, regLock: $('#stRegLock').checked });
    $('#stMsg').textContent='✔ Đã lưu — cài đặt đang được áp dụng cho mọi người dùng.'; };
}
async function renderAdminPlans(box){
  await loadPlans();
  box.innerHTML=`<p class="small">Cài đặt các gói thành viên. Người dùng được duyệt sẽ tự dùng gói <b>Free</b>; admin gán gói khác trong tab Thành viên → Sửa. Nhập <b>0 = không giới hạn</b> ở các ô số lượng.</p>
  ${Object.entries(plans).map(([id,p])=>`<div class="card" style="background:#fafafa"><h2>Gói ${esc(p.name)}</h2>
    <b class="small">Chức năng được dùng:</b><br>
    ${FEATURES.map(([k,label])=>`<label class="small" style="margin-right:12px"><input type="checkbox" data-plan="${id}" data-pf="${k}" ${p.features?.[k]?'checked':''} style="width:auto"> ${label}</label>`).join('')}
    <div class="row" style="margin-top:10px">${LIMIT_LABELS.map(([k,label])=>`<label class="small">${label}<input type="number" min="0" data-plan="${id}" data-pl="${k}" value="${p.limits?.[k]??0}" style="width:110px"></label>`).join('')}</div>
    <button class="btn green" data-saveplan="${id}">💾 Lưu gói ${esc(p.name)}</button></div>`).join('')}`;
  box.querySelectorAll('[data-saveplan]').forEach(b=>b.onclick=async()=>{ const id=b.dataset.saveplan; const features={}, limits={};
    FEATURES.forEach(([k])=>features[k]=box.querySelector(`[data-plan="${id}"][data-pf="${k}"]`).checked?1:0);
    LIMIT_LABELS.forEach(([k])=>limits[k]=Math.max(0,+box.querySelector(`[data-plan="${id}"][data-pl="${k}"]`).value||0));
    plans[id]={...plans[id],features,limits};
    if(!DEMO) await F.setDoc(F.doc(db,'plans',id),{name:plans[id].name,features,limits});
    alert('Đã lưu cài đặt gói '+plans[id].name+'.'); paintAuth(); });
}

// ---------- Phòng chơi (giáo viên + học sinh) ----------
function renderHost(pin){
  stopListen(); let players=[], session=null, timer=null, localBoard=false, advancedFor=-1;
  app.innerHTML=`<div class="card center" id="hostCard"><div id="lobbyHead"><h2>📺 Phòng chờ — chiếu màn hình này cho lớp xem</h2><p>Vào PCQuiz • Nhập mã PIN:</p><div class="pinbox">${pin}</div>
  ${shareRoomHtml(pin, 190)}
  <p id="pcount" class="big">Đang chờ học sinh…</p><div id="plist"></div>
  <label class="small" style="display:block;margin-top:12px"><input type="checkbox" id="antiCheat" checked style="width:auto"> ⚠️ Bật cảnh báo gian lận (học sinh rời màn hình câu hỏi: điểm câu đó chỉ còn 50%, có ghi vào báo cáo)</label>
  <div class="row" style="justify-content:center;margin-top:14px"><button class="btn green" id="startBtn">▶ Bắt đầu trò chơi</button><button class="btn red" id="closeRoomBtn">🚪 Đóng phòng thi</button></div></div><div id="stage"></div></div>`;
  wireShareRoom(app);
  const applyHostBg=()=>{ const hc=$('#hostCard'); if(!hc||!session) return; const inGame=session.status!=='lobby'; const url=inGame?(session.contestBg||session.cover):session.cover; const fade=inGame?(session.bgFade??85):(session.coverFade??80); if(url){ const f=Math.min(1,Math.max(0,(+fade||0)/100)); hc.style.backgroundImage=`linear-gradient(rgba(255,255,255,${f}),rgba(255,255,255,${f})),url('${url}')`; hc.style.backgroundSize='cover'; hc.style.backgroundPosition='center'; } else hc.style.backgroundImage=''; };
    const crb=$('#closeRoomBtn'); if(crb) crb.onclick=async()=>{ if(!confirm('Đóng phòng thi này? Buổi thi sẽ kết thúc và học sinh không vào thêm được.')) return; await store.setSession(pin,{status:'closed'}); renderLibrary(); };
  const closeOnNav=async()=>{ try{ const s=await store.getSession(pin); if(s&&s.status!=='finished'&&s.status!=='closed') await store.setSession(pin,{status:'closed'}); }catch{} };
  document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click', closeOnNav, { once:true }));
  store.onSession(pin,s=>{ if(session&&s&&s.status!==session.status) localBoard=false; session=s; if(s){ applyHostBg(); showStage(); } });
  // Gom các cập nhật người chơi trong 500ms xử lý 1 lần: phòng hàng nghìn học sinh vẫn mượt, không vẽ lại toàn màn hình theo từng lượt trả lời
  let latestPs=null, procT=null, plistKey='';
  function processPlayers(){
    procT=null; if(!latestPs) return; const ps=latestPs;
    players=ps.sort((a,b)=>(b.score||0)-(a.score||0));
    const pc=$('#pcount'); if(!pc) return;
    if(!session || session.status==='lobby'){ pc.textContent=`${ps.length} học sinh đã vào`;
      const key=ps.map(x=>x.id).join('|');
      if(key!==plistKey){ plistKey=key; const pl=$('#plist'); if(pl) pl.innerHTML=ps.map(x=>`<span class="player">${x.avatar||'🙂'} ${esc(x.nickname)} • ${x.score||0}đ</span>`).join(''); }
      return; }
    pc.textContent='Bảng điểm trực tiếp';
    // Tất cả học sinh đã chọn đáp án -> chuyển ngay sang màn hình đáp án/chuyển câu, không cần chờ hết giờ
    if(session.status==='playing' && ps.length>0 && advancedFor!==session.currentQuestion && ps.every(x=>x.answers?.[session.currentQuestion])){
      advancedFor=session.currentQuestion; store.setSession(pin,{status:'showing_answer'}); return; }
    if(session.status==='playing'){ const c=$('#hostAnsCount'); if(c) c.textContent=`${ps.filter(x=>x.answers?.[session.currentQuestion]).length}/${ps.length} bạn đã trả lời`; return; }
    showStage();
  }
  store.onPlayers(pin,ps=>{ latestPs=ps; if(!procT) procT=setTimeout(processPlayers,500); });
  $('#startBtn').onclick=async()=>{ await store.setSession(pin,{status:'playing',currentQuestion:0,questionStartedAt:Date.now(),antiCheat: $('#antiCheat')?.checked!==false}); };
  function showStage(){ const s=session; if(!s||s.status==='lobby') return; const sb=$('#startBtn'); if(sb) sb.style.display='none';
    const lh=$('#lobbyHead'); if(lh) lh.style.display='none'; // Đã bắt đầu thi: ẩn hẳn giao diện phòng chờ (PIN, QR, danh sách chờ), chỉ tập trung vào màn hình câu hỏi
    const st=$('#stage'); if(!st) return; const q=s.questions[s.currentQuestion];
    if(s.status==='finished'){ st.innerHTML=podium(players)+`<button class="btn" onclick="location.reload()">Về trang chủ</button>`; enableSorting(st); return; }
    if(s.status==='leaderboard'){ st.innerHTML=leaderboard(players)+`<button class="btn green" id="nextBtn">${s.currentQuestion+1>=s.questions.length?'🏁 Kết thúc & vinh danh':'Câu tiếp theo →'}</button>`; enableSorting(st);
      $('#nextBtn').onclick=async()=>s.currentQuestion+1>=s.questions.length?store.setSession(pin,{status:'finished'}):store.setSession(pin,{status:'playing',currentQuestion:s.currentQuestion+1,questionStartedAt:Date.now()}); return; }
    if(s.status==='showing_answer'){ const counts=[0,0,0,0]; players.forEach(p=>{ const a=p.answers?.[s.currentQuestion]; if(a) counts[a.choice]++; });
      const isLast = s.currentQuestion+1>=s.questions.length;
      st.innerHTML=`<h2>Đáp án đúng: ${SHAPES[q.correct]} ${richHtml(q.answers[q.correct])}</h2>${mediaHtml(q)}<p>${counts.map((c,i)=>`${SHAPES[i]}: ${c} bạn`).join(' • ')}</p><p class="small">${players.filter(p=>p.answers?.[s.currentQuestion]?.correct).length}/${players.length} bạn trả lời đúng</p>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn light" id="lbBtn">🏆 Xem xếp hạng</button><button class="btn green" id="nextQBtn">${isLast?'🏁 Kết thúc & vinh danh':'Câu tiếp theo →'}</button></div>
      <p class="small">Xem xếp hạng là không bắt buộc — thầy/cô có thể bấm thẳng “${isLast?'Kết thúc & vinh danh':'Câu tiếp theo'}” để đi tiếp.</p>`; math(st);
      $('#lbBtn').onclick=()=>store.setSession(pin,{status:'leaderboard'});
      $('#nextQBtn').onclick=async()=>isLast?store.setSession(pin,{status:'finished'}):store.setSession(pin,{status:'playing',currentQuestion:s.currentQuestion+1,questionStartedAt:Date.now()}); return; }
    if(localBoard){ st.innerHTML=leaderboard(players)+`<button class="btn" id="backQ">← Quay lại câu hỏi</button>`; enableSorting(st); $('#backQ').onclick=()=>{ localBoard=false; showStage(); }; return; }
    const remain=Math.max(0,q.time-Math.floor((Date.now()-(s.questionStartedAt||Date.now()))/1000));
    // Khi câu hỏi đang hiện và đồng hồ đang chạy: KHÔNG hiện menu xem xếp hạng / hiện đáp án — menu chỉ hiện khi câu kết thúc (màn hình đáp án)
    st.innerHTML=`<p class="badge">Câu ${s.currentQuestion+1}/${s.questions.length}</p><h2>${richHtml(q.text)}</h2>${mediaHtml(q)}<div class="timer"><i id="hostBar" style="width:${remain/q.time*100}%"></i></div><p class="small">⏱️ Còn <b id="hostLeft">${remain}</b> giây • <span id="hostAnsCount">${players.filter(p=>p.answers?.[s.currentQuestion]).length}/${players.length} bạn đã trả lời</span></p>
    <div class="answers">${(q.type==='tf'?['Đúng','Sai']:q.answers).map((a,i)=>`<button class="ans ${COLORS[i]}"><span class="shape">${SHAPES[i]}</span>${richHtml(a)}</button>`).join('')}</div>`; math(st);
    clearInterval(timer); timer=setInterval(()=>{ const r=Math.max(0,q.time-Math.floor((Date.now()-(s.questionStartedAt||Date.now()))/1000));
      const el=$('#hostLeft'), bar=$('#hostBar'); if(!el){ clearInterval(timer); return; }
      el.textContent=r; if(bar) bar.style.width=(r/q.time*100)+'%';
      if(r<=0){ clearInterval(timer); store.setSession(pin,{status:'showing_answer'}); } },250);
  }
}
function renderPlayer(pin, playerId){
  stopListen(); let answeredFor=-1, cheatedQ=-1, curSession=null, pTimer=null, checkedFor=-1;
  const onLeave=async()=>{ const ss=curSession; if(!ss||ss.status!=='playing'||!ss.antiCheat) return; if(answeredFor===ss.currentQuestion||cheatedQ===ss.currentQuestion) return;
    cheatedQ=ss.currentQuestion; await store.flagCheat(pin,playerId,ss.currentQuestion);
    const st=$('#pstage'); if(st&&!st.querySelector('.cheatwarn')) st.insertAdjacentHTML('afterbegin','<div class="notice cheatwarn">⚠️ <b>Cảnh báo gian lận:</b> Em đã rời khỏi màn hình câu hỏi. Điểm của câu này chỉ còn <b>50%</b> và lần rời màn hình này sẽ hiện trong báo cáo của thầy/cô.</div>'); };
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) onLeave(); });
  window.addEventListener('blur', onLeave);
  window.addEventListener('pagehide', onLeave);
  app.innerHTML=`<div class="card center" id="pstage"><h2>Đã vào phòng!</h2><p>Nhìn lên màn hình của thầy/cô và chờ câu hỏi nhé…</p></div>`;
  store.onSession(pin,async s=>{ if(!s) return; curSession=s; clearInterval(pTimer); const st=$('#pstage'); if(!st) return;
    { const inGame=s.status!=='lobby'; const url=inGame?(s.contestBg||s.cover):s.cover; const fade=inGame?(s.bgFade??85):(s.coverFade??80); if(url){ const f=Math.min(1,Math.max(0,(+fade||0)/100)); st.style.backgroundImage=`linear-gradient(rgba(255,255,255,${f}),rgba(255,255,255,${f})),url('${url}')`; st.style.backgroundSize='cover'; st.style.backgroundPosition='center'; } }
    if(s.status==='closed'){ try{ localStorage.removeItem('eq_resume_live'); }catch{} st.innerHTML=`<h2>🚪 Phòng thi đã đóng</h2><p>Người tổ chức đã đóng phòng thi này. Cảm ơn em đã tham gia!</p><button class="btn" onclick="location.reload()">← Về trang chủ</button>`; return; }
    if(s.status==='lobby'){ st.innerHTML=`<h2>✅ Đã vào phòng chờ</h2><p>Chờ thầy/cô bấm Bắt đầu…</p>`; return; }
    if(s.status==='finished'){ try{ localStorage.removeItem('eq_resume_live'); }catch{} (async()=>{ const m=await store.getPlayer(pin,playerId); const top=await store.topPlayers(pin,10); const above=await store.countPlayersAbove(pin, m?.score||0); st.innerHTML=`<h2>🏁 Trò chơi kết thúc!</h2><p class="big">Em xếp hạng ${above+1} • ${m?.score||0} điểm</p>`+podium(top.length?top:(m?[m]:[])); enableSorting(st); })(); return; }
    if(s.status==='showing_answer'){ store.getPlayer(pin,playerId).then(m=>{ const a=m?.answers?.[s.currentQuestion];
      st.innerHTML = a?(a.correct?`<h2>🎉 Đúng rồi! +${a.points} điểm</h2>`:`<h2>Chưa đúng rồi, cố lên câu sau nhé!</h2>`):`<h2>Hết giờ! Em chưa trả lời câu này.</h2>`; }); return; }
    if(s.status==='leaderboard'){ store.topPlayers(pin,10).then(ps=>{ st.innerHTML=leaderboard(ps,playerId); enableSorting(st); }); return; }
    const q=s.questions[s.currentQuestion];
    // Sau khi tải lại trang: đọc lại đáp án đã lưu trên hệ thống để biết câu này em đã trả lời chưa, tránh trả lời 2 lần
    if(checkedFor!==s.currentQuestion){ const qIdx=s.currentQuestion; checkedFor=qIdx;
      try{ const meP=await store.getPlayer(pin,playerId);
        if(meP?.answers?.[qIdx]) answeredFor=qIdx;
        if(meP?.cheats?.[qIdx]) cheatedQ=qIdx;
      }catch{}
      if(!curSession || curSession.status!=='playing' || curSession.currentQuestion!==qIdx) return; }
    if(answeredFor===s.currentQuestion){ st.innerHTML=`<h2>✔ Đã trả lời!</h2><p>Chờ các bạn khác…</p>`; return; }
    const remain0=Math.max(0,q.time-Math.floor((Date.now()-(s.questionStartedAt||Date.now()))/1000));
    st.innerHTML=`<p class="badge">Câu ${s.currentQuestion+1}/${s.questions.length}</p> <span class="badge" id="pLeft" style="background:#fda4af;color:#881337">⏱️ ${remain0} giây</span>
    <div style="background:#eee;border-radius:99px;height:10px;margin:8px 0"><div id="pBar" style="background:#fb7185;height:10px;border-radius:99px;width:${remain0/q.time*100}%"></div></div>
    <h2>${richHtml(q.text)}</h2>${mediaHtml(q)}<div class="answers">${(q.type==='tf'?['Đúng','Sai']:q.answers).map((a,i)=>`<button class="ans ${COLORS[i]}" data-a="${i}"><span class="shape">${SHAPES[i]}</span>${richHtml(a)}</button>`).join('')}</div>`; math(st);
    clearInterval(pTimer); pTimer=setInterval(()=>{ const left=Math.max(0,q.time-Math.floor((Date.now()-(s.questionStartedAt||Date.now()))/1000));
      const el=$('#pLeft'), bar=$('#pBar'); if(!el){ clearInterval(pTimer); return; }
      el.textContent='⏱️ '+left+' giây'; if(bar) bar.style.width=(left/q.time*100)+'%';
      if(left<=0){ clearInterval(pTimer); el.textContent='⏱️ Hết giờ — chờ thầy/cô công bố đáp án…'; st.querySelectorAll('[data-a]').forEach(b=>b.disabled=true); } },250);
    st.querySelectorAll('[data-a]').forEach(b=>b.onclick=async()=>{ const choice=+b.dataset.a; const elapsed=Date.now()-(s.questionStartedAt||Date.now());
      const correct=choice===q.correct; let points=correct?Math.round(q.points*(1-Math.min(elapsed/(q.time*1000),1)/2)):0; if(correct&&cheatedQ===s.currentQuestion) points=Math.round(points*0.5);
      answeredFor=s.currentQuestion; clearInterval(pTimer); await store.answer(pin,playerId,s.currentQuestion,choice,points,correct); st.innerHTML=`<h2>✔ Đã trả lời!</h2><p>Chờ các bạn khác…</p>`; });
  });
}
async function renderPractice(quiz){ let i=0, score=0, qStart=Date.now(); const step=()=>{ qStart=Date.now(); if(i>=quiz.questions.length){ app.innerHTML=`<div class="card center"><h1>🏁 Hoàn thành!</h1><p class="big">Điểm của em: ${score}</p><button class="btn" onclick="location.reload()">Về trang chủ</button></div>`; return; }
  const q=quiz.questions[i]; app.innerHTML=`<div class="card"><p class="badge">Câu ${i+1}/${quiz.questions.length}</p><h2>${richHtml(q.text)}</h2>${mediaHtml(q)}<div class="answers">${(q.type==='tf'?['Đúng','Sai']:q.answers).map((a,j)=>`<button class="ans ${COLORS[j]}" data-a="${j}"><span class="shape">${SHAPES[j]}</span>${richHtml(a)}</button>`).join('')}</div></div>`; math(app);
  app.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{ const elapsed=Date.now()-qStart; if(+b.dataset.a===q.correct){ const pts=Math.round((q.points||1000)*(1-Math.min(elapsed/((q.time||20)*1000),1)/2)); score+=pts; alert('🎉 Đúng rồi! +'+pts+' điểm (tính theo tốc độ trả lời)'); } else alert('Chưa đúng. Đáp án đúng là: '+q.answers[q.correct]); i++; step(); }); }; step(); }

// ---------- Cuộc thi (phòng thi có khung giờ, mật mã, giới hạn số lần làm) ----------

const dtLocal = ms => { const d=new Date(ms - new Date().getTimezoneOffset()*60000); return d.toISOString().slice(0,16); };
const fmtDuration = ms => { if (ms==null || isNaN(ms)) return '—'; const sec=Math.max(0,Math.round(ms/1000)); return Math.floor(sec/60)+' phút '+(sec%60)+' giây'; };
async function contestCreate(data){
  const {customCode, ...rest} = data||{};
  let code='';
  if (customCode){
    code=normalizeRoomCode(customCode); if(!code) throw new Error('Mã phòng tự đặt gồm 4–10 ký tự chữ hoặc số (ví dụ 123456, LOP5A1), không dấu, không khoảng trắng.');
    if (await contestGet(code)) throw new Error('Mã phòng '+code+' đã được dùng cho một cuộc thi hoặc bài tập khác. Thầy/cô chọn mã khác nhé!');
    const s=await store.getSession(code);
    if (s){ if (s.status!=='closed' && s.status!=='finished') throw new Error('Mã phòng '+code+' đang được dùng cho một phòng trực tiếp. Thầy/cô chọn mã khác nhé!'); await deleteSessionRoom(code); }
  } else {
    for(let i=0;i<12;i++){ const c=String(Math.floor(100000+Math.random()*900000)); if(!(await contestGet(c)) && !(await store.getSession(c))){ code=c; break; } }
    if(!code) code=String(Math.floor(100000+Math.random()*900000));
  }
  if (DEMO){ localStorage.setItem('eq_contest_'+code, JSON.stringify({code,...rest})); return code; }
  await F.setDoc(F.doc(db,'contests',code), {code,...rest}); bustCache(); return code;
}
async function contestGet(code){
  if (DEMO){ const r=localStorage.getItem('eq_contest_'+String(code).trim()); return r?JSON.parse(r):null; }
  const d = await F.getDoc(F.doc(db,'contests',String(code).trim())); return d.exists() ? {code:d.id,...d.data()} : null;
}
async function contestList(){
  if (DEMO){ const out=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k?.startsWith('eq_contest_')) out.push(JSON.parse(localStorage.getItem(k))); } return out.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)); }
  const ck=(me?.uid||'')+'|'+(me?.role||''); if(__cache.contests && __cache.key===ck && Date.now()-__cache.contestsAt<60000) return __cache.contests;
  let out;
  if(me?.role==='admin'){ const sn=await F.getDocs(F.collection(db,'contests')); out=sn.docs.map(d=>({code:d.id,...d.data()})); }
  else if(!me?.uid){ out=[]; }
  else { const sn=await F.getDocs(F.query(F.collection(db,'contests'),F.where('ownerUid','==',me.uid))); out=sn.docs.map(d=>({code:d.id,...d.data()})); }
  out.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  __cache.key=ck; __cache.contests=out; __cache.contestsAt=Date.now(); return out;
}
async function contestPatch(code, patch){
  if (DEMO){ const k='eq_contest_'+code; const c=JSON.parse(localStorage.getItem(k)||'null'); if(c){ Object.assign(c,patch); localStorage.setItem(k, JSON.stringify(c)); } return; }
  await F.updateDoc(F.doc(db,'contests',String(code)), patch); bustCache(); }
async function contestDelete(code){
  if (DEMO){ localStorage.removeItem('eq_contest_'+code); localStorage.removeItem('eq_results_'+code); return; }
  const rs = await F.getDocs(F.collection(db,'contests',code,'results'));
  for (const d of rs.docs) await F.deleteDoc(d.ref);
  await F.deleteDoc(F.doc(db,'contests',code)); bustCache();
}
async function contestSubmitResult(code, res){
  if (DEMO){ const arr=JSON.parse(localStorage.getItem('eq_results_'+code)||'[]'); arr.push(res); localStorage.setItem('eq_results_'+code, JSON.stringify(arr)); return; }
  await F.addDoc(F.collection(db,'contests',code,'results'), res);
}
async function contestResults(code){
  if (DEMO) return JSON.parse(localStorage.getItem('eq_results_'+code)||'[]');
  const sn = await F.getDocs(F.collection(db,'contests',code,'results')); return sn.docs.map(d=>({id:d.id,...d.data()}));
}
// Đếm/top kết quả bằng truy vấn tổng hợp của Firestore: phòng thi hàng nghìn học sinh vẫn nhẹ
async function contestResultCount(code){ if (DEMO) return (await contestResults(code)).length;
  try{ const c=await F.getCountFromServer(F.collection(db,'contests',code,'results')); return c.data().count; }
  catch{ return (await contestResults(code)).length; } }
async function contestAttemptCount(code, nameKey){ if (DEMO) return (await contestResults(code)).filter(r=>r.nameKey===nameKey).length;
  try{ const c=await F.getCountFromServer(F.query(F.collection(db,'contests',code,'results'), F.where('nameKey','==',nameKey))); return c.data().count; }
  catch{ return (await contestResults(code)).filter(r=>r.nameKey===nameKey).length; } }
async function contestCountAbove(code, score){ if (DEMO) return (await contestResults(code)).filter(r=>(r.score||0)>score).length;
  try{ const c=await F.getCountFromServer(F.query(F.collection(db,'contests',code,'results'), F.where('score','>',score))); return c.data().count; }
  catch{ return (await contestResults(code)).filter(r=>(r.score||0)>score).length; } }
async function contestTopResults(code, n){ if (DEMO) return (await contestResults(code)).sort((a,b)=>(b.score-a.score)||(a.finishedAt-b.finishedAt)).slice(0,n);
  try{ const sn=await F.getDocs(F.query(F.collection(db,'contests',code,'results'), F.orderBy('score','desc'), F.limit(n))); return sn.docs.map(d=>({id:d.id,...d.data()})); }
  catch{ return (await contestResults(code)).sort((a,b)=>(b.score-a.score)||(a.finishedAt-b.finishedAt)).slice(0,n); } }
const resultDuration = r => (r?.durationMs!=null ? +r.durationMs : Math.max(0,(r?.finishedAt||0)-(r?.startedAt||0)));
const attemptLimitOf = ct => { if(ct?.mode==='homework' && (ct.maxAttempts===0||ct.maxAttempts==='0')) return 0; const n=parseInt(ct?.maxAttempts,10); return Number.isFinite(n)&&n>0?n:1; };
const attemptsLeftText = ct => attemptLimitOf(ct)===0 ? 'không giới hạn số lần làm' : `tối đa ${attemptLimitOf(ct)} lần làm`;
const canRetryAttempt = (ct, attemptsBefore) => attemptLimitOf(ct)===0 || ((attemptsBefore||0)+1 < attemptLimitOf(ct));
function parseHomeworkAttempts(value){ const raw=String(value??'').trim(); if(raw==='') return 1; const n=Number(raw); if(!Number.isInteger(n)||n<0||n>10) return null; return n; }
async function contestHomeworkRank(code,res){
  const total=await contestResultCount(code);
  const better=r=> (r.score||0)>(res.score||0) || ((r.score||0)===(res.score||0) && resultDuration(r)<resultDuration(res));
  if(DEMO){ const all=await contestResults(code); return {rank:all.filter(better).length+1,total}; }
  try{
    const above=await contestCountAbove(code,res.score||0);
    let equalFaster=0;
    try{ const c=await F.getCountFromServer(F.query(F.collection(db,'contests',code,'results'),F.where('score','==',res.score||0),F.where('durationMs','<',resultDuration(res)))); equalFaster=c.data().count; }
    catch{ const sn=await F.getDocs(F.query(F.collection(db,'contests',code,'results'),F.where('score','==',res.score||0))); equalFaster=sn.docs.map(d=>d.data()).filter(r=>resultDuration(r)<resultDuration(res)).length; }
    return {rank:above+equalFaster+1,total};
  }catch{ const all=await contestResults(code); return {rank:all.filter(better).length+1,total}; }
}

// Màn hình giáo viên: tạo + quản lý cuộc thi

// Màn hình giáo viên: tạo + quản lý BÀI TẬP (chế độ thứ 3, tách riêng khỏi cuộc thi gián tiếp)
async function renderHomework(){
  const quizzes = (await store.listQuizzes()).filter(q=>me?.role==='admin'||q.ownerUid===me?.uid);
  const classes = (await store.listClasses()).filter(c=>me?.role==='admin'||c.ownerUid===me?.uid);
  const mine = (await contestList()).filter(c=>(me?.role==='admin'||c.ownerUid===me?.uid) && c.mode==='homework');
  const now = Date.now();
  const statusOf = c => c.closed ? '<b style="color:#e11d48">🔒 Đã đóng</b>' : now < c.startAt ? '<b style="color:#d97706">Chưa mở</b>' : now > c.endAt ? '<b style="color:#e11d48">Đã đóng</b>' : '<b style="color:#16a34a">Đang mở</b>';
  app.innerHTML = `<div class="card"><h1>📚 Tạo bài tập</h1>
  <label class="small"><b>Chọn bộ đề</b></label>
  <select id="hwQuiz">${quizzes.map(q=>`<option value="${q.id}">${esc(q.title)} (${q.questions.length} câu)</option>`).join('')||'<option value="">— Chưa có bộ đề nào —</option>'}</select>
  <label class="small"><b>Chọn lớp</b> (không bắt buộc — chọn 1 hoặc nhiều lớp; nếu có chọn lớp, học sinh phải <b>chọn lớp rồi chọn tên theo danh sách lớp</b>, không tự nhập biệt danh)</label>
  <div id="hwClassBox" style="margin:4px 0 10px">${classes.length? classes.map(c=>`<label class="small" style="margin-right:16px"><input type="checkbox" data-hwclass="${c.id}" style="width:auto"> ${esc(c.name)}</label>`).join('') : '<span class="small">Chưa có lớp nào — tạo lớp ở mục 🏫 Lớp học nếu muốn học sinh chọn tên theo lớp.</span>'}</div>
  <div class="row"><label class="small grow">Mở bài từ ngày giờ <input id="hwStart" type="datetime-local" value="${dtLocal(now)}"></label>
  <label class="small grow">Đến ngày giờ <input id="hwEnd" type="datetime-local" value="${dtLocal(now+7*24*3600*1000)}"></label></div>
  <div class="row"><label class="small grow">Tổng thời gian làm bài (phút) <input id="hwMinutes" type="number" value="45" min="1" max="600" style="width:110px"></label>
  <label class="small grow">Tổng điểm của cả bài (điểm) <input id="hwPoints" type="number" value="100" min="1" max="10000" style="width:110px"></label>
  <label class="small">Số lần làm tối đa (0 = không giới hạn) <input id="hwAttempts" type="number" value="1" min="0" max="10" style="width:90px"></label></div>
  <div class="row"><label class="small grow">Mật mã phòng (không bắt buộc) <input id="hwPass" placeholder="Để trống nếu không đặt mật mã"></label>
  <label class="small">Số câu mỗi lần làm (0 = tất cả; ít hơn tổng số câu thì hệ thống chọn ngẫu nhiên) <input id="hwNumQ" type="number" value="0" min="0" max="100" style="width:90px"></label></div>
  ${can('customCode')?`<div class="row"><label class="small grow">Mã phòng tự đặt (không bắt buộc) <input id="hwCode" placeholder="Để trống = hệ thống tự tạo mã 6 số; tự đặt: 4–10 ký tự chữ/số, ví dụ LOP5A1" maxlength="10" style="text-transform:uppercase"></label></div>`:''}
  <label class="small" style="display:block"><input type="checkbox" id="hwAnti" checked style="width:auto"> ⚠️ Bật chống gian lận (ghi số lần học sinh rời màn hình vào thống kê)</label>
  <label class="small" style="display:block"><input type="checkbox" id="hwShowRank" style="width:auto"> 🏅 Cho học sinh xem xếp hạng của mình sau khi nộp bài (xếp theo điểm, rồi tổng thời gian làm bài; học sinh chỉ thấy hạng của mình)</label>
  <label class="small" style="display:block"><input type="checkbox" id="hwShowReview" style="width:auto"> 📖 Cho học sinh xem lại bài làm và đáp án sau khi nộp bài</label>
  <button class="btn green" id="hwCreate">📚 Tạo bài tập</button>
  <p class="small">Chế độ bài tập: mỗi câu đúng được <b>tổng điểm ÷ số câu</b> điểm, sai 0 điểm; không tính giờ từng câu — chỉ tính <b>tổng thời gian</b> của cả bài. Nếu số câu mỗi lần làm ít hơn tổng số câu của bộ đề, hệ thống chọn ngẫu nhiên đủ số câu đó; mỗi lần làm, thứ tự câu hỏi và phương án trả lời đều được xáo trộn. Học sinh làm theo danh sách câu hỏi bên phải màn hình, nộp bài xong <b>chỉ xem được điểm của mình</b> (và hạng của mình nếu thầy/cô bật mục xem xếp hạng; xem lại bài làm và đáp án nếu thầy/cô bật mục tương ứng). Học sinh vào bằng <b>mã phòng 6 số</b> tại Trang chủ hoặc quét QR / bấm liên kết ở mỗi bài tập bên dưới.</p></div>
  <div class="card"><h2>Bài tập của tôi (${mine.length})</h2>
  ${mine.length? mine.map(c=>`<div class="card" style="background:#fafafa"><div class="row"><div class="grow"><b>${esc(c.title)}</b> ${statusOf(c)}<br><span class="small">Mã phòng: <b style="font-size:18px">${esc(c.code)}</b> • ${esc(c.className||'Không chọn lớp')} • ${c.questions?.length||0} câu • ⏱️ ${c.totalMinutes||45} phút • Tổng ${c.totalPoints||100} điểm • ${attemptsLeftText(c)}${c.showRanking?' • HS xem được hạng':''}${c.showReview?' • HS xem lại bài':''}${c.numQuestions>0?` • Mỗi lần làm ${c.numQuestions} câu ngẫu nhiên`:''}<br>Từ ${fmtDT(c.startAt)} đến ${fmtDT(c.endAt)}${c.password?' • Có mật mã':''}</span></div>
  <button class="btn light" data-hwshare="${c.code}">📱 QR / Liên kết</button><button class="btn light" data-hwedit="${c.code}">✏️ Sửa</button><button class="btn" data-hwstats="${c.code}">📊 Thống kê</button>${c.closed?'':`<button class="btn gray" data-hwclose="${c.code}">🔒 Đóng</button>`}<button class="btn red" data-hwdel="${c.code}">Xóa</button></div>
  <div data-hwsharebox="${c.code}" style="display:none;text-align:center">${shareRoomHtml(c.code, 150)}</div></div>`).join('') : '<p class="small">Chưa có bài tập nào.</p>'}</div>`;
  $('#hwCreate').onclick = async()=>{
    const quiz = quizzes.find(q=>q.id===$('#hwQuiz').value); if(!quiz) return alert('Thầy/cô chưa có bộ đề nào. Tạo bộ đề trước nhé!');
    const startAt = new Date($('#hwStart').value).getTime(), endAt = new Date($('#hwEnd').value).getTime();
    if(!startAt||!endAt||endAt<=startAt) return alert('Khung giờ chưa hợp lệ: giờ kết thúc phải sau giờ bắt đầu.');
    const selCls = classes.filter(c=>app.querySelector(`[data-hwclass="${c.id}"]`)?.checked);
    const hwAttempts = parseHomeworkAttempts($('#hwAttempts').value); if(hwAttempts===null) return alert('Số lần làm tối đa chưa hợp lệ: nhập 0 để không giới hạn, hoặc nhập số từ 1 đến 10.');
    const hwCodeRaw = $('#hwCode')?.value.trim()||''; const hwCode = hwCodeRaw?normalizeRoomCode(hwCodeRaw):''; if(hwCodeRaw&&!hwCode) return alert('Mã phòng tự đặt gồm 4–10 ký tự chữ hoặc số (ví dụ 123456, LOP5A1), không dấu, không khoảng trắng.');
    let code; try{ code = await contestCreate({ customCode: hwCode||undefined, cover: quiz.cover||'', contestBg: quiz.contestBg||'', bgFade: quiz.bgFade??85, quizId: quiz.id, title: quiz.title, subject: quiz.subject||'', questions: quiz.questions,
      classId: selCls[0]?.id||'', classIds: selCls.map(c=>c.id), className: selCls.map(c=>c.name).join(', '), startAt, endAt, password: $('#hwPass').value.trim(),
      maxAttempts: hwAttempts, antiCheat: $('#hwAnti').checked, numQuestions: Math.max(0,+$('#hwNumQ').value||0), showLeaderboard: false, showRanking: $('#hwShowRank').checked, showReview: $('#hwShowReview').checked,
      mode: 'homework', totalMinutes: Math.max(1,+$('#hwMinutes').value||45), totalPoints: Math.max(1,+$('#hwPoints').value||100),
      ownerUid: me?.uid||'', ownerEmail: me?.email||'', createdAt: Date.now() }); }catch(e){ return alert(e.message); }
    alert('Đã tạo bài tập! Mã phòng: '+code+'\nThầy/cô gửi mã này cho học sinh, hoặc bấm nút "📱 QR / Liên kết" ở bài tập vừa tạo để chép liên kết / cho học sinh quét mã QR vào thẳng bài tập trong khung giờ đã đặt.');
    renderHomework();
  };
  app.querySelectorAll('[data-hwshare]').forEach(b=>b.onclick=()=>{ const el=app.querySelector(`[data-hwsharebox="${b.dataset.hwshare}"]`); el.style.display = el.style.display==='none'?'block':'none'; });
  wireShareRoom(app);
  app.querySelectorAll('[data-hwstats]').forEach(b=>b.onclick=()=>renderContestStats(b.dataset.hwstats));
  app.querySelectorAll('[data-hwedit]').forEach(b=>b.onclick=()=>renderHomeworkEdit(b.dataset.hwedit));
  app.querySelectorAll('[data-hwdel]').forEach(b=>b.onclick=async()=>{ if(confirm('Xóa bài tập này và toàn bộ kết quả của học sinh?')){ await contestDelete(b.dataset.hwdel); renderHomework(); } });
  app.querySelectorAll('[data-hwclose]').forEach(b=>b.onclick=async()=>{ if(confirm('Đóng bài tập này? Học sinh sẽ không vào làm bài được nữa.')){ await contestPatch(b.dataset.hwclose,{closed:true}); renderHomework(); } });
}

async function renderHomeworkEdit(code){
  const ct = await contestGet(code); if(!ct || ct.mode!=='homework'){ alert('Không tìm thấy bài tập.'); return renderHomework(); }
  const classes = (await store.listClasses()).filter(c=>me?.role==='admin'||c.ownerUid===me?.uid);
  const quizzes = (await store.listQuizzes()).filter(q=>me?.role==='admin'||q.ownerUid===me?.uid);
  const curQuiz = quizzes.find(q=>q.id===ct.quizId);
  const selected = new Set((Array.isArray(ct.classIds)&&ct.classIds.length)?ct.classIds:(ct.classId?[ct.classId]:[]));
  app.innerHTML=`<div class="card"><h1>✏️ Sửa bài tập</h1>
  <p><b>${esc(ct.title)}</b> • Mã phòng <b>${esc(ct.code)}</b> • ${ct.questions?.length||0} câu<br><span class="small">Thay đổi áp dụng cho các lượt làm sau khi lưu; kết quả đã nộp trước đó được giữ nguyên.</span></p>
  <label class="small"><b>Chọn lại bộ đề</b></label>
  <select id="hweQuiz">${curQuiz?'':`<option value="${esc(ct.quizId||'')}" selected>${esc(ct.title)} (${ct.questions?.length||0} câu) — đề hiện tại</option>`}${quizzes.map(q=>`<option value="${q.id}" ${q.id===ct.quizId?'selected':''}>${esc(q.title)} (${q.questions.length} câu)</option>`).join('')}</select>
  <label class="small"><b>Chọn lớp</b> (không bắt buộc — chọn 1 hoặc nhiều lớp; nếu có chọn lớp, học sinh chọn lớp rồi chọn tên theo danh sách lớp)</label>
  <div style="margin:4px 0 10px">${classes.length? classes.map(c=>`<label class="small" style="margin-right:16px"><input type="checkbox" data-hweclass="${c.id}" ${selected.has(c.id)?'checked':''} style="width:auto"> ${esc(c.name)}</label>`).join('') : '<span class="small">Chưa có lớp nào.</span>'}</div>
  <div class="row"><label class="small grow">Mở bài từ ngày giờ <input id="hweStart" type="datetime-local" value="${dtLocal(ct.startAt)}"></label>
  <label class="small grow">Đến ngày giờ <input id="hweEnd" type="datetime-local" value="${dtLocal(ct.endAt)}"></label></div>
  <div class="row"><label class="small grow">Tổng thời gian làm bài (phút) <input id="hweMinutes" type="number" value="${ct.totalMinutes||45}" min="1" max="600" style="width:110px"></label>
  <label class="small grow">Tổng điểm của cả bài (điểm) <input id="hwePoints" type="number" value="${ct.totalPoints||100}" min="1" max="10000" style="width:110px"></label>
  <label class="small">Số lần làm tối đa (0 = không giới hạn) <input id="hweAttempts" type="number" value="${attemptLimitOf(ct)}" min="0" max="10" style="width:90px"></label></div>
  <div class="row"><label class="small grow">Mật mã phòng (không bắt buộc) <input id="hwePass" value="${esc(ct.password||'')}" placeholder="Để trống nếu không đặt mật mã"></label>
  <label class="small">Số câu mỗi lần làm (0 = tất cả; ít hơn tổng số câu thì hệ thống chọn ngẫu nhiên) <input id="hweNumQ" type="number" value="${ct.numQuestions||0}" min="0" max="100" style="width:90px"></label></div>
  <label class="small" style="display:block"><input type="checkbox" id="hweAnti" ${ct.antiCheat?'checked':''} style="width:auto"> ⚠️ Bật chống gian lận (ghi số lần học sinh rời màn hình vào thống kê)</label>
  <label class="small" style="display:block"><input type="checkbox" id="hweShowRank" ${ct.showRanking?'checked':''} style="width:auto"> 🏅 Cho học sinh xem xếp hạng của mình sau khi nộp bài (xếp theo điểm, rồi tổng thời gian làm bài; học sinh chỉ thấy hạng của mình)</label>
  <label class="small" style="display:block"><input type="checkbox" id="hweShowReview" ${ct.showReview?'checked':''} style="width:auto"> 📖 Cho học sinh xem lại bài làm và đáp án sau khi nộp bài</label>
  ${ct.closed?'<label class="small" style="display:block"><input type="checkbox" id="hweReopen" style="width:auto"> 🔓 Mở lại bài tập sau khi lưu (bài đang đóng)</label>':''}
  <div class="row"><button class="btn green" id="hweSave">💾 Lưu thay đổi</button><button class="btn light" id="hweBack">← Quay lại Bài tập của tôi</button></div></div>`;
  $('#hweBack').onclick=()=>renderHomework();
  $('#hweSave').onclick=async()=>{
    const startAt=new Date($('#hweStart').value).getTime(), endAt=new Date($('#hweEnd').value).getTime();
    if(!startAt||!endAt||endAt<=startAt) return alert('Khung giờ chưa hợp lệ: giờ kết thúc phải sau giờ bắt đầu.');
    const attempts=parseHomeworkAttempts($('#hweAttempts').value); if(attempts===null) return alert('Số lần làm tối đa chưa hợp lệ: nhập 0 để không giới hạn, hoặc nhập số từ 1 đến 10.');
    const totalMinutes=Math.max(1,+$('#hweMinutes').value||45), totalPoints=Math.max(1,+$('#hwePoints').value||100);
    const selCls=classes.filter(c=>app.querySelector(`[data-hweclass="${c.id}"]`)?.checked);
    const quiz=quizzes.find(q=>q.id===$('#hweQuiz').value);
    const quizChanged=!!quiz && quiz.id!==ct.quizId;
    if(quizChanged){ const n=await contestResultCount(code); if(n>0 && !confirm(`Bài tập này đã có ${n} lượt làm bài. Đổi sang đề "${quiz.title}" sẽ áp dụng cho các lượt làm sau; kết quả đã nộp vẫn giữ nguyên nhưng thống kê sẽ gồm cả hai đề. Thầy/cô vẫn đổi đề chứ?`)) return; }
    await contestPatch(code,{ classId:selCls[0]?.id||'', classIds:selCls.map(c=>c.id), className:selCls.map(c=>c.name).join(', '), startAt, endAt, password:$('#hwePass').value.trim(), maxAttempts:attempts, antiCheat:$('#hweAnti').checked, numQuestions:Math.max(0,+$('#hweNumQ').value||0), totalMinutes, totalPoints, showRanking:$('#hweShowRank').checked, showReview:$('#hweShowReview').checked, showLeaderboard:false, closed: ct.closed ? !$('#hweReopen')?.checked : false, ...(quizChanged?{quizId:quiz.id,title:quiz.title,subject:quiz.subject||'',questions:quiz.questions,cover:quiz.cover||'',contestBg:quiz.contestBg||'',bgFade:quiz.bgFade??85}:{}) });
    alert('Đã lưu thay đổi bài tập!'); renderHomework();
  };
}

async function renderContests(){
  const quizzes = (await store.listQuizzes()).filter(q=>me?.role==='admin'||q.ownerUid===me?.uid);
  const classes = (await store.listClasses()).filter(c=>me?.role==='admin'||c.ownerUid===me?.uid);
  const mine = (await contestList()).filter(c=>(me?.role==='admin'||c.ownerUid===me?.uid) && c.mode!=='homework');
  const now = Date.now();
  const statusOf = c => c.closed ? '<b style="color:#e11d48">🔒 Đã đóng</b>' : now < c.startAt ? '<b style="color:#d97706">Chưa mở</b>' : now > c.endAt ? '<b style="color:#e11d48">Đã đóng</b>' : '<b style="color:#16a34a">Đang mở</b>';
  app.innerHTML = `<div class="card"><h1>🕒 Tạo cuộc thi gián tiếp</h1>
  <label class="small"><b>Chọn bộ đề</b></label>
  <select id="ctQuiz">${quizzes.map(q=>`<option value="${q.id}">${esc(q.title)} (${q.questions.length} câu)</option>`).join('')||'<option value="">— Chưa có bộ đề nào —</option>'}</select>
  <label class="small"><b>Chọn lớp</b> (không bắt buộc — chọn 1 hoặc nhiều lớp; nếu có chọn lớp, học sinh phải <b>chọn lớp rồi chọn tên theo danh sách lớp</b>, không tự nhập biệt danh)</label>
  <div id="ctClassBox" style="margin:4px 0 10px">${classes.length? classes.map(c=>`<label class="small" style="margin-right:16px"><input type="checkbox" data-ctclass="${c.id}" style="width:auto"> ${esc(c.name)}</label>`).join('') : '<span class="small">Chưa có lớp nào — tạo lớp ở mục 🏫 Lớp học nếu muốn học sinh chọn tên theo lớp.</span>'}</div>
  <div class="row"><label class="small grow">Thi từ ngày giờ <input id="ctStart" type="datetime-local" value="${dtLocal(now)}"></label>
  <label class="small grow">Đến ngày giờ <input id="ctEnd" type="datetime-local" value="${dtLocal(now+2*3600*1000)}"></label></div>
  <div class="row"><label class="small grow">Mật mã phòng thi (không bắt buộc) <input id="ctPass" placeholder="Để trống nếu không đặt mật mã"></label>
  <label class="small">Số lần làm lại tối đa <input id="ctAttempts" type="number" value="1" min="1" max="10" style="width:90px"></label></div>
  ${can('customCode')?`<div class="row"><label class="small grow">Mã phòng tự đặt (không bắt buộc) <input id="ctCode" placeholder="Để trống = hệ thống tự tạo mã 6 số; tự đặt: 4–10 ký tự chữ/số, ví dụ LOP5A1" maxlength="10" style="text-transform:uppercase"></label></div>`:''}
  <label class="small" style="display:block"><input type="checkbox" id="ctAnti" checked style="width:auto"> ⚠️ Bật chống gian lận (rời màn hình khi đang làm: điểm câu đó còn 50%, ghi số lần vào thống kê)</label>
  <label class="small"><b>Số câu hỏi mỗi lần thi</b> — để <b>0</b> là lấy tất cả câu trong bộ đề; nếu đặt số, mỗi lần làm bài hệ thống tự chọn ngẫu nhiên đủ số câu đó và xáo trộn thứ tự câu lẫn phương án <input id="ctNumQ" type="number" value="0" min="0" max="100" style="width:90px"></label>
  <label class="small" style="display:block"><input type="checkbox" id="ctShowBoard" style="width:auto"> 🏆 Cho học sinh xem bảng xếp hạng đầy đủ sau khi nộp bài (thứ hạng, tên, thời gian làm bài, điểm)</label>
  <button class="btn green" id="ctCreate">🏆 Tạo cuộc thi</button> <span id="ctMsg" class="small"></span>
  <p class="small">Học sinh vào bằng <b>mã phòng thi 6 số</b> tại Trang chủ, hoặc bấm nút <b>📱 QR / Liên kết</b> ở mỗi cuộc thi bên dưới để lấy mã QR / liên kết vào thẳng phòng thi (không cần nhập mã). Ngoài khung giờ trên, học sinh không vào được phòng thi.</p></div>
  <div class="card"><h2>Cuộc thi gián tiếp của tôi (${mine.length})</h2>
  ${mine.length? mine.map(c=>`<div class="card" style="background:#fafafa"><div class="row"><div class="grow"><b>${esc(c.title)}</b> ${statusOf(c)}<br><span class="small">Mã phòng thi: <b style="font-size:18px">${esc(c.code)}</b> • ${esc(c.className||'Không chọn lớp')} • ${c.questions?.length||0} câu • Tối đa ${c.maxAttempts||1} lần làm${c.numQuestions>0?` • Mỗi lần thi ${c.numQuestions} câu ngẫu nhiên`:''}${c.showLeaderboard?' • HS xem được BXH':''}<br>Từ ${fmtDT(c.startAt)} đến ${fmtDT(c.endAt)}${c.password?' • Có mật mã':''}</span></div>
  <button class="btn light" data-share="${c.code}">📱 QR / Liên kết</button><button class="btn" data-stats="${c.code}">📊 Thống kê</button>${c.closed?'':`<button class="btn gray" data-closect="${c.code}">🔒 Đóng</button>`}<button class="btn red" data-delct="${c.code}">Xóa</button></div>
  <div data-sharebox="${c.code}" style="display:none;text-align:center">${shareRoomHtml(c.code, 150)}</div></div>`).join('') : '<p class="small">Chưa có cuộc thi nào.</p>'}</div>`;
  $('#ctCreate').onclick = async()=>{
    const quiz = quizzes.find(q=>q.id===$('#ctQuiz').value); if(!quiz) return alert('Thầy/cô chưa có bộ đề nào. Tạo bộ đề trước nhé!');
    const startAt = new Date($('#ctStart').value).getTime(), endAt = new Date($('#ctEnd').value).getTime();
    if(!startAt||!endAt||endAt<=startAt) return alert('Khung giờ thi chưa hợp lệ: giờ kết thúc phải sau giờ bắt đầu.');
    const selCls = classes.filter(c=>app.querySelector(`[data-ctclass="${c.id}"]`)?.checked);
    const ctCodeRaw = $('#ctCode')?.value.trim()||''; const ctCode = ctCodeRaw?normalizeRoomCode(ctCodeRaw):''; if(ctCodeRaw&&!ctCode) return alert('Mã phòng tự đặt gồm 4–10 ký tự chữ hoặc số (ví dụ 123456, LOP5A1), không dấu, không khoảng trắng.');
    let code; try{ code = await contestCreate({ customCode: ctCode||undefined, cover: quiz.cover||'', contestBg: quiz.contestBg||'', bgFade: quiz.bgFade??85, quizId: quiz.id, title: quiz.title, subject: quiz.subject||'', questions: quiz.questions,
      classId: selCls[0]?.id||'', classIds: selCls.map(c=>c.id), className: selCls.map(c=>c.name).join(', '), startAt, endAt, password: $('#ctPass').value.trim(),
      maxAttempts: Math.max(1,Math.min(10,+$('#ctAttempts').value||1)), antiCheat: $('#ctAnti').checked, numQuestions: Math.max(0,+$('#ctNumQ').value||0), showLeaderboard: $('#ctShowBoard').checked, mode: 'contest',
      ownerUid: me?.uid||'', ownerEmail: me?.email||'', createdAt: Date.now() }); }catch(e){ return alert(e.message); }
    alert('Đã tạo cuộc thi! Mã phòng thi: '+code+'\nThầy/cô gửi mã này cho học sinh, hoặc bấm nút "📱 QR / Liên kết" ở cuộc thi vừa tạo để chép liên kết / cho học sinh quét mã QR vào thẳng phòng thi trong khung giờ đã đặt.');
    renderContests();
  };
  app.querySelectorAll('[data-share]').forEach(b=>b.onclick=()=>{ const el=app.querySelector(`[data-sharebox="${b.dataset.share}"]`); el.style.display = el.style.display==='none'?'block':'none'; });
  wireShareRoom(app);
  app.querySelectorAll('[data-stats]').forEach(b=>b.onclick=()=>renderContestStats(b.dataset.stats));
  app.querySelectorAll('[data-delct]').forEach(b=>b.onclick=async()=>{ if(confirm('Xóa cuộc thi này và toàn bộ kết quả của học sinh?')){ await contestDelete(b.dataset.delct); renderContests(); } });
  app.querySelectorAll('[data-closect]').forEach(b=>b.onclick=async()=>{ if(confirm('Đóng cuộc thi này? Học sinh sẽ không vào làm bài được nữa.')){ await contestPatch(b.dataset.closect,{closed:true}); renderContests(); } });
}

// Cổng vào phòng thi cho học sinh
const fadeBgStyle = (url, fade) => { if(!url) return ''; const f=Math.min(1,Math.max(0,((fade??85))/100)); return ` style="background-image:linear-gradient(rgba(255,255,255,${f}),rgba(255,255,255,${f})),url('${url}');background-size:cover;background-position:center"`; };
const ctBgStyle = ct => fadeBgStyle(ct?.contestBg, ct?.bgFade);
async function renderContestGate(code, nickname){
  const ct = await contestGet(code);
  if (!ct){ alert('Không tìm thấy phòng thi này. Em kiểm tra lại mã phòng thi nhé!'); return; }
  const now = Date.now(), open = !ct.closed && now>=ct.startAt && now<=ct.endAt;
  const classIds = (Array.isArray(ct.classIds)&&ct.classIds.length)? ct.classIds : (ct.classId?[ct.classId]:[]);
  let gateClasses = [];
  if (classIds.length){ try{ gateClasses = (await Promise.all(classIds.map(id=>store.getClass(id)))).filter(Boolean); }catch{} }
  const rosterMode = gateClasses.length>0;
  app.innerHTML = `<div class="card join"${ctBgStyle(ct)}><h1>🏆 ${esc(ct.title)}</h1>
  <p class="small">${ct.className?`Lớp: <b>${esc(ct.className)}</b> • `:''}${ct.mode==='homework' ? (ct.numQuestions>0?`Làm ${ct.numQuestions} câu (chọn ngẫu nhiên từ ${ct.questions.length} câu của bộ đề; thứ tự câu và đáp án xáo trộn mỗi lần làm)`:ct.questions.length+' câu hỏi (thứ tự câu và đáp án xáo trộn mỗi lần làm)') : (ct.numQuestions>0?`Thi ${ct.numQuestions} câu (chọn ngẫu nhiên từ ${ct.questions.length} câu của bộ đề)`:ct.questions.length+' câu hỏi')} • ${attemptLimitOf(ct)===0?'Mỗi em được làm <b>không giới hạn số lần</b>':'Mỗi em được làm tối đa <b>'+attemptLimitOf(ct)+' lần</b>'}${ct.mode==='homework'?`<br>📚 <b>Chế độ bài tập:</b> tổng thời gian làm bài <b>${ct.totalMinutes||45} phút</b> • Tổng điểm <b>${ct.totalPoints||100}</b> (đúng mỗi câu được tổng điểm ÷ số câu, sai 0 điểm)${ct.showRanking?' • Nộp bài xong em xem được xếp hạng của mình':''}${ct.showReview?' • Nộp bài xong em xem lại được bài làm và đáp án':''}`:''}<br>Khung giờ thi: từ <b>${fmtDT(ct.startAt)}</b> đến <b>${fmtDT(ct.endAt)}</b></p>
  <div id="ctResume"></div>
  ${open? `${rosterMode? `<label class="small" style="text-align:left;display:block"><b>Chọn lớp của em:</b></label><select id="gClass">${gateClasses.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
  <label class="small" style="text-align:left;display:block"><b>Chọn tên của em trong danh sách lớp:</b></label><select id="gName"></select>` : `<input id="gNick" placeholder="Họ tên của em" value="${esc(nickname||'')}">`}
  <p class="small" style="text-align:left;margin:10px 0 4px"><b>Chọn avatar:</b></p>${avatarPickerHtml('gAvPick')}
  ${ct.password?'<input id="gPass" type="password" placeholder="Mật mã phòng thi">':''}
  <button class="btn green" style="width:100%" id="gStart">✔ Sẵn sàng — Bắt đầu làm bài</button>
  ${ct.mode==='homework'?`<p class="small">Làm bài theo danh sách câu hỏi bên phải màn hình: bấm số câu để chuyển câu, chọn phương án rồi bấm Nộp bài khi làm xong. ${ct.antiCheat?'Lưu ý: rời khỏi màn hình khi đang làm bài sẽ bị ghi số lần vào thống kê của thầy/cô.':''}</p>`:`<p class="small">Trả lời xong mỗi câu, hệ thống tự chuyển sang câu tiếp theo. ${ct.antiCheat?'Lưu ý: rời khỏi màn hình khi đang làm bài sẽ bị trừ 50% điểm câu đó và ghi vào thống kê.':''}</p>`}`
  : `<div class="notice">${ct.closed?'🔒 Cuộc thi đã bị đóng bởi người tổ chức. Hẹn em ở cuộc thi khác nhé!':now<ct.startAt?'⏰ Chưa đến giờ thi. Em quay lại trong khung giờ ở trên nhé!':'⛔ Đã hết thời gian thi, phòng thi đã đóng.'}</div>
  <button class="btn" style="width:100%" onclick="location.reload()">← Về trang chủ</button>`}</div>`;
  if (!open) return;
  const getGAv = wireAvatarPicker('gAvPick');
  const fillNames = ()=>{ const sel=$('#gName'); if(!sel) return; const cls=gateClasses.find(c=>c.id===$('#gClass')?.value) || gateClasses[0]; const mem=(cls?.members||[]).filter(Boolean); sel.innerHTML = mem.length? mem.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('') : '<option value="">— Lớp chưa có danh sách học sinh —</option>'; };
  if (rosterMode){ const gc=$('#gClass'); if(gc) gc.onchange=fillNames; fillNames(); }
  // Có bài làm dở đã lưu trên máy này (lỡ tải lại trang) thì cho làm tiếp, không mất bài và không tốn thêm lượt làm
  let savedCt = null;
  try{ savedCt = JSON.parse(localStorage.getItem('eq_resume_contest')||'null'); }catch{}
  if (savedCt && savedCt.code===ct.code && savedCt.qs?.length){
    const box = $('#ctResume'), doneN = (savedCt.answers||[]).length;
    if (box) box.innerHTML = `<div class="notice">▶ <b>${esc(savedCt.nickname)}</b> đang làm dở bài thi này (đã trả lời ${doneN}/${savedCt.qs.length} câu) — có phải em vừa tải lại trang không?<br>
    <button class="btn green" id="ctResumeBtn" style="margin-top:8px">↪ Tiếp tục làm bài</button> <button class="btn light" id="ctDiscardBtn" style="margin-top:8px">Bỏ bài làm dở</button></div>`;
    const gn=$('#gNick'); if(gn) gn.value = savedCt.nickname||'';
    const rb = $('#ctResumeBtn'); if (rb) rb.onclick = ()=> (savedCt.hw ? renderHomeworkPlay(ct, savedCt.nickname, savedCt.attemptsBefore||0, savedCt.avatar, savedCt) : renderContestPlay(ct, savedCt.nickname, savedCt.attemptsBefore||0, savedCt.avatar, savedCt));
    const db2 = $('#ctDiscardBtn'); if (db2) db2.onclick = ()=>{ try{ localStorage.removeItem('eq_resume_contest'); }catch{} savedCt = null; if (box) box.innerHTML=''; };
  }
  $('#gStart').onclick = async()=>{
    const nick = rosterMode ? ($('#gName')?.value||'').trim() : $('#gNick').value.trim();
    if(!nick) return alert(rosterMode ? 'Em chọn lớp và chọn tên của mình trong danh sách trước nhé!' : 'Em nhập họ tên trước nhé!');
    if (ct.password && $('#gPass').value.trim() !== ct.password) return alert('Mật mã phòng thi chưa đúng. Em hỏi lại thầy/cô nhé!');
    const nameKey = nick.toLowerCase();
    if (savedCt && savedCt.code===ct.code && nameKey===String(savedCt.nickname||'').trim().toLowerCase() && savedCt.qs?.length) return (savedCt.hw ? renderHomeworkPlay(ct, savedCt.nickname, savedCt.attemptsBefore||0, savedCt.avatar, savedCt) : renderContestPlay(ct, savedCt.nickname, savedCt.attemptsBefore||0, savedCt.avatar, savedCt));
    const done = await contestAttemptCount(ct.code, nameKey);
    const localDone = +(localStorage.getItem('eq_ctatt_'+ct.code+'_'+nameKey)||0);
    const used = Math.max(done, localDone);
    const limit = attemptLimitOf(ct);
    if (limit>0 && used >= limit) return alert('Em đã hết số lần làm bài cho phép ('+limit+' lần). Em liên hệ thầy/cô nếu cần làm lại nhé!');
    localStorage.setItem('eq_ctatt_'+ct.code+'_'+nameKey, used+1);
    if (ct.mode==='homework') renderHomeworkPlay(ct, nick, used, getGAv()); else renderContestPlay(ct, nick, used, getGAv());
  };
}

// Học sinh làm bài thi: tự chuyển câu, tính điểm theo tốc độ, chống gian lận
function renderContestPlay(ct, nickname, attemptsBefore, avatar, saved){
  stopListen();
  // Có tiến trình đã lưu (học sinh lỡ tải lại trang) thì làm tiếp đúng bài đó: cùng bộ câu đã xáo, cùng điểm và số câu đã làm
  let qs, i, score, correctCount, cheatCount, startedAt;
  if (saved?.qs?.length){ qs = saved.qs; i = Math.min(Math.max(saved.i||0, (saved.answers||[]).length), qs.length-1); score = saved.score||0; correctCount = saved.correctCount||0; cheatCount = saved.cheatCount||0; startedAt = saved.startedAt||Date.now(); }
  else { const pool = shuffleArr(ct.questions).slice(0, ct.numQuestions>0 ? Math.min(ct.numQuestions, ct.questions.length) : ct.questions.length);
    qs = pool.map(q=>{ if (q.type==='tf' || !Array.isArray(q.answers) || q.answers.length<2) return q;
      const idxs = shuffleArr(q.answers.map((_,j)=>j));
      return {...q, answers: idxs.map(j=>q.answers[j]), correct: idxs.indexOf(q.correct)}; });
    i = 0; score = 0; correctCount = 0; cheatCount = 0; startedAt = Date.now(); }
  const nameKey = nickname.trim().toLowerCase();
  let finished=false, locked=false, cheated=false, qStart=0, timerInt=null;
  const answers = saved?.answers ? [...saved.answers] : [];
  function saveProg(){ if (finished) return; try{ localStorage.setItem('eq_resume_contest', JSON.stringify({ code: ct.code, nickname, avatar: avatar||'🙂', attemptsBefore: attemptsBefore||0, qs, i, score, correctCount, cheatCount, answers, startedAt, savedAt: Date.now() })); }catch{} }
  const onVis = ()=>{ if (document.hidden) markCheat(); };
  const onBlur = ()=>markCheat();
  document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur); window.addEventListener('pagehide', onBlur);
  function cleanup(){ clearInterval(timerInt); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); window.removeEventListener('pagehide', onBlur); }
  function markCheat(){
    if (finished || locked || ct.antiCheat===false || cheated) return;
    cheated = true; cheatCount++;
    const w = $('#ctWarn'); if (w) w.style.display='block';
  }
  async function finish(){
    if (finished) return; finished = true; cleanup();
    try{ localStorage.removeItem('eq_resume_contest'); }catch{}
    const res = { name: nickname, avatar: avatar||'🙂', nameKey, className: ct.className||'', score, correctCount, total: qs.length, cheatCount, attempt: (attemptsBefore||0)+1, startedAt, finishedAt: Date.now(), durationMs: Date.now()-startedAt, answers };
    await contestSubmitResult(ct.code, res);
    const ranked = await contestTopResults(ct.code, 50);
    const totalCount = await contestResultCount(ct.code);
    const rank = (await contestCountAbove(ct.code, score)) + 1;
    const boardHtml = ct.showLeaderboard ? `<h3 style="margin-top:18px">🏆 Bảng xếp hạng</h3><table class="sortable"><tr><th>Hạng</th><th>Học sinh</th><th>Thời gian làm bài</th><th>Điểm</th></tr>${ranked.map((r,ix)=>{ const dur = (r.durationMs!=null)? r.durationMs : ((r.finishedAt||0)-(r.startedAt||0)); return `<tr ${r.nameKey===nameKey&&r.finishedAt===res.finishedAt?'style="background:#fff3cd;font-weight:800"':''}><td data-sort="${ix+1}">${ix+1}</td><td>${r.avatar||'🙂'} ${esc(r.name)}</td><td data-sort="${dur}">${fmtDuration(dur)}</td><td data-sort="${r.score||0}"><b>${r.score||0}</b>${r.maxScore?(' / '+r.maxScore):''}</td></tr>`; }).join('')}</table>` + (totalCount>ranked.length ? ('<p class="small">Bảng chỉ hiển thị '+ranked.length+' bạn điểm cao nhất trong tổng số '+totalCount+' lượt làm bài.</p>') : '') : '';
    app.innerHTML = `<div class="card center"${ctBgStyle(ct)}><h1>🏁 Đã nộp bài!</h1>
    <p class="big">Điểm của em: ${score}</p>
    <p>Số câu đúng: <b>${correctCount}/${qs.length}</b> • Xếp hạng hiện tại: <b>${'thứ '+rank+' / '+totalCount}</b>${ct.antiCheat?`<br>Số lần rời màn hình: <b>${cheatCount}</b>`:''}</p>
    ${boardHtml}
    <div class="row" style="justify-content:center">${(attemptsBefore||0)+1 < (ct.maxAttempts||1) ? '<button class="btn" id="ctRetry">↻ Làm lại bài thi</button>' : ''}<button class="btn green" onclick="location.reload()">Về trang chủ</button></div></div>`;
    enableSorting(app);
    const rt = $('#ctRetry'); if (rt) rt.onclick = ()=>{ localStorage.setItem('eq_ctatt_'+ct.code+'_'+nameKey, (attemptsBefore||0)+2 > (ct.maxAttempts||1) ? (ct.maxAttempts||1) : (attemptsBefore||0)+2); renderContestPlay(ct, nickname, (attemptsBefore||0)+1, avatar); };
  }
  function answer(choice){
    if (locked || finished) return; locked = true; clearInterval(timerInt);
    const q = qs[i], elapsed = Date.now()-qStart, correct = choice===q.correct;
    let pts = correct ? Math.round((q.points||1000)*(1-Math.min(elapsed/((q.time||20)*1000),1)/2)) : 0;
    if (correct && cheated && ct.antiCheat!==false) pts = Math.round(pts*0.5);
    score += pts; if (correct) correctCount++;
    answers.push({choice, correct, points: pts, cheated}); saveProg();
    app.querySelectorAll('[data-ca]').forEach(b=>{ b.disabled = true; const j=+b.dataset.ca;
      if (j===q.correct) b.style.background='#86efac';
      else if (j===choice) b.style.background='#c00'; b.style.color='#fff'; });
    const fb = $('#ctFb'); if (fb) fb.innerHTML = correct ? `🎉 Đúng rồi! +${pts} điểm${cheated&&ct.antiCheat!==false?' (đã giảm 50% vì rời màn hình)':''}` : (choice<0 ? '⏰ Hết giờ câu này!' : 'Chưa đúng rồi. Đáp án đúng đã được tô xanh.');
    setTimeout(()=>{ i++; if (i>=qs.length || Date.now()>ct.endAt) finish(); else drawQ(); }, 1000);
  }
  function drawQ(){
    cheated = false; locked = false; qStart = Date.now(); saveProg();
    const q = qs[i], total = q.time||20, list = q.type==='tf' ? ['Đúng','Sai'] : q.answers;
    app.innerHTML = `<div class="card"${ctBgStyle(ct)}><div class="row"><span class="tag">Câu ${i+1}/${qs.length}</span><span class="tag">Điểm: ${score}</span><span class="tag" id="ctLeft">⏱️ ${total} giây</span></div>
    <div style="background:#eee;border-radius:99px;height:10px;margin:8px 0"><div id="ctBar" style="background:#a78bfa;height:10px;border-radius:99px;width:100%"></div></div>
    <div class="notice" id="ctWarn" style="display:none">⚠️ <b>Cảnh báo gian lận:</b> Em đã rời khỏi màn hình làm bài. Điểm câu này chỉ còn <b>50%</b> và lần rời màn hình sẽ hiện trong thống kê của thầy/cô.</div>
    <h2>${richHtml(q.text)}</h2>${mediaHtml(q)}
    <div class="answers">${list.map((a,j)=>`<button class="ans c${j}" data-ca="${j}">${SHAPES[j]} ${richHtml(a)}</button>`).join('')}</div>
    <p class="small" id="ctFb" style="min-height:22px"></p></div>`;
    math(app);
    app.querySelectorAll('[data-ca]').forEach(b=>b.onclick=()=>answer(+b.dataset.ca));
    clearInterval(timerInt);
    timerInt = setInterval(()=>{ const left = total - Math.floor((Date.now()-qStart)/1000);
      const el = $('#ctLeft'), bar = $('#ctBar'); if (!el){ clearInterval(timerInt); return; }
      el.textContent = '⏱️ '+Math.max(0,left)+' giây'; if (bar) bar.style.width = Math.max(0,left/total*100)+'%';
      if (Date.now() > ct.endAt){ finish(); return; }
      if (left<=0) answer(-1);
    }, 250);
  }
  drawQ();
}

// Học sinh làm BÀI TẬP: tổng thời gian chung, đúng có điểm (tổng điểm ÷ số câu) — sai 0 điểm, bảng câu hỏi bên phải
function renderHomeworkPlay(ct, nickname, attemptsBefore, avatar, saved){
  stopListen();
  let qs, picks, cur, startedAt, cheatCount;
  if (saved?.qs?.length && saved.hw){ qs = saved.qs; picks = Array.isArray(saved.picks)? [...saved.picks] : qs.map(()=>-1); cur = Math.min(saved.cur||0, qs.length-1); startedAt = saved.startedAt||Date.now(); cheatCount = saved.cheatCount||0; }
  else { qs = pickHomeworkQuestions(ct); picks = qs.map(()=>-1); cur = 0; startedAt = Date.now(); cheatCount = 0; }
  const nameKey = nickname.trim().toLowerCase();
  const totalSec = Math.max(1,(ct.totalMinutes||45))*60;
  const perQ = (ct.totalPoints||100) / Math.max(1,qs.length);
  let finished=false, timerInt=null, away=false;
  function saveProg(){ if (finished) return; try{ localStorage.setItem('eq_resume_contest', JSON.stringify({ code: ct.code, hw:true, nickname, avatar: avatar||'🙂', attemptsBefore: attemptsBefore||0, qs, picks, answers: picks.filter(x=>x>=0).map(x=>({choice:x})), cur, cheatCount, startedAt, savedAt: Date.now() })); }catch{} }
  const onVis = ()=>{ if (document.hidden) markCheat(); else away=false; };
  const onBlur = ()=>markCheat();
  const onFocus = ()=>{ away=false; };
  document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur); window.addEventListener('pagehide', onBlur); window.addEventListener('focus', onFocus);
  function cleanup(){ clearInterval(timerInt); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); window.removeEventListener('pagehide', onBlur); window.removeEventListener('focus', onFocus); }
  function markCheat(){ if (finished || ct.antiCheat===false || away) return; away=true; cheatCount++; const w=$('#hwWarn'); if(w) w.style.display='block'; saveProg(); }
  async function finish(auto){
    if (finished) return; finished=true; cleanup();
    try{ localStorage.removeItem('eq_resume_contest'); }catch{}
    let correctCount=0; const answers = qs.map((q,ix)=>{ const c = picks[ix]===q.correct; if (c) correctCount++; return { choice: picks[ix], correct: c, points: c? perQ : 0 }; });
    const score = Math.round(correctCount*perQ*100)/100;
    const res = { name: nickname, avatar: avatar||'🙂', nameKey, className: ct.className||'', score, maxScore: ct.totalPoints||100, correctCount, total: qs.length, cheatCount, attempt: (attemptsBefore||0)+1, startedAt, finishedAt: Date.now(), durationMs: Date.now()-startedAt, answers, mode:'homework' };
    await contestSubmitResult(ct.code, res);
    let rankHtml='';
    if(ct.showRanking){ try{ const rk=await contestHomeworkRank(ct.code,res); rankHtml=`<p class="big">🏅 Xếp hạng của em: hạng ${rk.rank} / ${rk.total}</p><p class="small">Xếp hạng tính theo điểm từ cao xuống thấp; cùng điểm thì thời gian làm bài ngắn hơn xếp trước. Em chỉ thấy hạng của mình, không thấy điểm của bạn khác.</p>`; }catch{ rankHtml='<p class="small">Chưa tính được xếp hạng lúc này; kết quả của em đã được gửi cho thầy/cô.</p>'; } }
    let reviewHtml='';
    if(ct.showReview){ reviewHtml=`<div style="text-align:left;margin-top:14px"><h2>📖 Xem lại bài làm</h2>${qs.map((q,ix)=>{ const list=Array.isArray(q.answers)&&q.answers.length?q.answers:(q.type==='tf'?['Đúng','Sai']:[]); const picked=picks[ix]; return `<div class="card" style="background:#fafafa"><p><b>Câu ${ix+1}:</b> ${richHtml(q.text)} ${picked===q.correct?'<b style="color:#16a34a">✔ Đúng</b>':'<b style="color:#dc2626">✗ Sai</b>'}</p>${list.map((a,j)=>`<p class="small" style="${j===q.correct?'background:#dcfce7;border-radius:8px;padding:4px 8px':(j===picked?'background:#fee2e2;border-radius:8px;padding:4px 8px':'padding:4px 8px')}">${SHAPES[j]||''} ${richHtml(a)}${j===q.correct?' <b>✔ Đáp án đúng</b>':''}${j===picked?' <b>(em đã chọn)</b>':''}</p>`).join('')}${picked<0?'<p class="small">Em chưa trả lời câu này.</p>':''}</div>`; }).join('')}</div>`; }
    app.innerHTML = `<div class="card center"${ctBgStyle(ct)}><h1>${auto?'⏰ Hết giờ — bài đã tự nộp!':'🎉 Đã nộp bài!'}</h1>
    <p class="big">Điểm của em: ${score} / ${ct.totalPoints||100}</p>
    <p>Số câu đúng: <b>${correctCount}/${qs.length}</b> (mỗi câu đúng ${Math.round(perQ*100)/100} điểm) • Thời gian làm: <b>${fmtDuration(res.durationMs)}</b>${ct.antiCheat?`<br>Số lần rời màn hình: <b>${cheatCount}</b>`:''}</p>
    ${rankHtml}
    <p class="small">${(ct.showRanking||ct.showReview)?'Kết quả đã được gửi cho thầy/cô.':'Em chỉ xem được điểm của mình thôi nhé. Kết quả đã được gửi cho thầy/cô.'}</p>
    ${reviewHtml}
    <div class="row" style="justify-content:center">${canRetryAttempt(ct,attemptsBefore) ? '<button class="btn" id="hwRetry">↻ Làm lại</button>' : ''}<button class="btn green" onclick="location.reload()">Về trang chủ</button></div></div>`;
    const rt = $('#hwRetry'); if (rt) rt.onclick = ()=>renderHomeworkPlay(ct, nickname, (attemptsBefore||0)+1, avatar);
  }
  function drawHw(){
    saveProg();
    const q = qs[cur], list = Array.isArray(q.answers)&&q.answers.length ? q.answers : (q.type==='tf' ? ['Đúng','Sai'] : []);
    const answeredN = picks.filter(x=>x>=0).length;
    const remain = Math.max(0, totalSec - Math.floor((Date.now()-startedAt)/1000));
    app.innerHTML = `<div class="card"${ctBgStyle(ct)}><div class="row"><span class="tag">📚 Bài tập: ${esc(ct.title)}</span><span class="tag" id="hwLeft">⏱️ Còn ${Math.floor(remain/60)}:${String(remain%60).padStart(2,'0')}</span><span class="tag">Đã làm ${answeredN}/${qs.length} câu</span></div>
    <div class="notice" id="hwWarn" style="display:none">⚠️ Hệ thống ghi nhận em đã rời khỏi màn hình làm bài. Số lần rời màn hình sẽ hiện trong thống kê của thầy/cô.</div>
    <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap">
      <div class="grow" style="min-width:260px">
        <p class="badge">Câu ${cur+1}/${qs.length}</p>
        <h2>${richHtml(q.text)}</h2>${mediaHtml(q)}
        <div class="answers">${list.map((a,j)=>`<button class="ans c${j}" data-hwa="${j}" ${picks[cur]===j?'style="outline:4px solid #16a34a;outline-offset:2px"':''}>${SHAPES[j]} ${richHtml(a)}${picks[cur]===j?' ✔':''}</button>`).join('')}</div>
        <div class="row" style="margin-top:12px"><button class="btn light" id="hwPrev" ${cur===0?'disabled':''}>← Câu trước</button><button class="btn light" id="hwNext" ${cur===qs.length-1?'disabled':''}>Câu tiếp →</button><button class="btn green grow" id="hwSubmit">📤 Nộp bài</button></div>
        <p class="small">Bấm vào phương án để chọn (trước khi nộp bài, em đổi lại đáp án thoải mái). Bấm vào số câu ở bảng bên phải để chuyển nhanh tới câu đó.</p>
      </div>
      <div style="min-width:170px;max-width:230px;background:#fff;border:2px solid #e9d5ff;border-radius:12px;padding:10px">
        <b class="small">📋 Danh sách câu hỏi</b>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(38px,1fr));gap:6px;margin-top:8px">${qs.map((_,ix)=>`<button class="btn ${picks[ix]>=0?'':'light'}" data-hwq="${ix}" style="padding:7px 0;${picks[ix]>=0?'background:#bbf7d0;color:#14532d;':''}${ix===cur?'outline:3px solid #7c3aed;outline-offset:1px':''}">${ix+1}</button>`).join('')}</div>
        <p class="small" style="margin-top:8px">Câu có nền <b style="color:#16a34a">xanh nhạt</b> là câu em đã làm.</p>
      </div>
    </div></div>`;
    math(app);
    app.querySelectorAll('[data-hwa]').forEach(b=>b.onclick=()=>{ picks[cur]=+b.dataset.hwa; drawHw(); });
    app.querySelectorAll('[data-hwq]').forEach(b=>b.onclick=()=>{ cur=+b.dataset.hwq; drawHw(); });
    const pv=$('#hwPrev'); if(pv) pv.onclick=()=>{ if(cur>0){ cur--; drawHw(); } };
    const nx=$('#hwNext'); if(nx) nx.onclick=()=>{ if(cur<qs.length-1){ cur++; drawHw(); } };
    const sb=$('#hwSubmit'); if(sb) sb.onclick=()=>{ const left=qs.length-picks.filter(x=>x>=0).length; if(left>0 && !confirm(`Em còn ${left} câu chưa làm. Vẫn nộp bài chứ?`)) return; if(!confirm('Nộp bài ngay bây giờ? Nộp xong sẽ không sửa được nữa.')) return; finish(false); };
    clearInterval(timerInt);
    timerInt = setInterval(()=>{ const r=Math.max(0, totalSec - Math.floor((Date.now()-startedAt)/1000)); const el=$('#hwLeft'); if(!el){ clearInterval(timerInt); return; }
      el.textContent='⏱️ Còn '+Math.floor(r/60)+':'+String(r%60).padStart(2,'0');
      if (Date.now()>ct.endAt || r<=0) finish(true);
    }, 500);
  }
  drawHw();
}

// Thống kê cuộc thi cho giáo viên: tự xếp hạng theo điểm, sắp xếp mọi cột
async function renderContestStats(code){
  const ct = await contestGet(code); if(!ct){ alert('Không tìm thấy cuộc thi.'); return; }
  const rs = await contestResults(code);
  const isHw = ct.mode==='homework';
  const ranked = [...rs].sort((a,b)=> isHw ? ((b.score-a.score)||(resultDuration(a)-resultDuration(b))||(a.finishedAt-b.finishedAt)) : ((b.score-a.score)||(a.finishedAt-b.finishedAt)));
  const rankMap = new Map(); let lastRankKey=null,lastRank=0;
  ranked.forEach((r,ix)=>{ const key=isHw?`${r.score||0}|${resultDuration(r)}`:String(ix); if(key!==lastRankKey){ lastRank=ix+1; lastRankKey=key; } rankMap.set(r,lastRank); });
  const rankOf = r => rankMap.get(r);
  app.innerHTML = `<div class="card"><h1>📊 ${isHw?'Thống kê bài tập':'Thống kê cuộc thi'}</h1>
  <p><b>${esc(ct.title)}</b> • Mã phòng thi <b>${esc(ct.code)}</b>${ct.className?` • Lớp ${esc(ct.className)}`:''}<br><span class="small">Khung giờ: ${fmtDT(ct.startAt)} → ${fmtDT(ct.endAt)} • Đã có ${rs.length} lượt làm bài • ${isHw?'Bảng tự xếp hạng theo điểm từ cao xuống thấp; cùng điểm thì thời gian làm bài ngắn hơn xếp trước.':'Bảng tự xếp hạng theo điểm từ cao xuống thấp.'} Bấm ↕ ở từng cột để sắp xếp lại.</span></p>
  <table class="sortable"><tr><th>Hạng</th><th>Học sinh</th><th>Ngày giờ làm</th><th>Điểm</th><th>Thời gian làm</th><th>Số câu đúng</th><th>⚠️ Số lần gian lận</th><th>Lần làm thứ</th></tr>
  ${ranked.map(r=>`<tr><td data-sort="${rankOf(r)}">${rankOf(r)}</td><td>${r.avatar||'🙂'} ${esc(r.name)}</td><td data-sort="${r.finishedAt||0}">${fmtDT(r.finishedAt)}</td><td data-sort="${r.score||0}"><b>${r.score||0}</b>${r.maxScore?(' / '+r.maxScore):''}</td><td data-sort="${resultDuration(r)}">${fmtDuration(resultDuration(r))}</td><td data-sort="${r.correctCount||0}">${r.correctCount||0}/${r.total||0}</td><td data-sort="${r.cheatCount||0}">${r.cheatCount||0}</td><td data-sort="${r.attempt||1}">${r.attempt||1}</td></tr>`).join('')||'<tr><td colspan="8">Chưa có học sinh nào làm bài.</td></tr>'}
  </table>
  <button class="btn" onclick="document.querySelector('[data-nav=contests]').click()">← Quay lại danh sách cuộc thi</button></div>`;
  enableSorting(app);
}

async function renderReports(){
  const now = Date.now();
  const mineCt = ct => me?.role==='admin'||ct.ownerUid===me?.uid;
  const all = await contestList();
  const ended = all.filter(ct=>mineCt(ct) && (ct.closed || now>ct.endAt)).sort((a,b)=>(b.endAt||0)-(a.endAt||0));
  const open = all.filter(ct=>mineCt(ct) && !ct.closed && now>=ct.startAt && now<=ct.endAt).sort((a,b)=>(a.endAt||0)-(b.endAt||0));
  app.innerHTML=`<div class="card"><h1>📊 Báo cáo</h1>
  <h2>🏁 Các cuộc thi đã kết thúc (${ended.length})</h2>
  ${ended.length? ended.map(ct=>`<div class="card" style="background:#fafafa"><div class="row"><div class="grow"><b>${esc(ct.title)}</b>${ct.mode==='homework'?' <span class="tag">📚 Bài tập</span>':''} ${ct.closed?'<b style="color:#e11d48">🔒 Đã đóng</b>':'<span class="small">(đã hết giờ)</span>'}<br><span class="small">Mã phòng thi ${esc(ct.code)} • ${fmtDT(ct.startAt)} → ${fmtDT(ct.endAt)} • Đã có <span data-repcount="${esc(ct.code)}">…</span> lượt làm bài</span></div>
  <button class="btn" data-endedview="${esc(ct.code)}">📊 Xem bảng xếp hạng</button></div></div>`).join('') : '<p class="small">Chưa có cuộc thi nào đã kết thúc.</p>'}
  <h2>🏆 Các cuộc thi đang mở (${open.length})</h2>
  <p class="small">Các cuộc thi đang trong khung giờ mở. Thầy/cô có thể xem bảng xếp hạng, sửa thông tin hoặc đóng phòng thi ngay tại đây.</p>
  ${open.length? open.map(ct=>`<div class="card" style="background:#fafafa"><div class="row"><div class="grow"><b>${esc(ct.title)}</b>${ct.mode==='homework'?' <span class="tag">📚 Bài tập</span>':''} <b style="color:#16a34a">● Đang mở</b><br><span class="small">Mã phòng thi ${esc(ct.code)} • Đóng lúc: ${fmtDT(ct.endAt)} • Đã có <span data-repcount="${esc(ct.code)}">…</span> lượt làm bài</span></div>
  <button class="btn" data-repview="${esc(ct.code)}">👁️ Xem</button><button class="btn light" data-repedit="${esc(ct.code)}">✏️ Sửa</button><button class="btn red" data-repclose="${esc(ct.code)}">🔒 Đóng</button></div></div>`).join('') : '<p class="small">Hiện không có cuộc thi nào đang mở. Vào mục 🏆 Cuộc thi → Gián tiếp để tạo và mở cuộc thi mới nhé.</p>'}
  </div>`;
  app.querySelectorAll('[data-endedview]').forEach(b=>b.onclick=()=>renderContestStats(b.dataset.endedview));
  app.querySelectorAll('[data-repview]').forEach(b=>b.onclick=()=>renderContestStats(b.dataset.repview));
  app.querySelectorAll('[data-repedit]').forEach(b=>b.onclick=()=>renderContestEdit(b.dataset.repedit));
  app.querySelectorAll('[data-repclose]').forEach(b=>b.onclick=async()=>{ if(!confirm('Đóng cuộc thi này? Học sinh sẽ không vào làm bài được nữa.')) return; await contestPatch(b.dataset.repclose,{closed:true}); renderReports(); });
  [...ended, ...open].forEach(async ct=>{ const el=app.querySelector(`[data-repcount="${ct.code}"]`); if(el){ el.textContent=await contestResultCount(ct.code); } });
}
async function renderContestEdit(code){
  const ct = await contestGet(code); if(!ct){ alert('Không tìm thấy cuộc thi.'); return; }
  const toLocal = ts => new Date(ts - new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  const hwQuizzes = ct.mode==='homework' ? (await store.listQuizzes()).filter(q=>me?.role==='admin'||q.ownerUid===me?.uid) : [];
  const hwCurQuiz = hwQuizzes.find(q=>q.id===ct.quizId);
  app.innerHTML=`<div class="card"><h1>✏️ ${ct.mode==='homework'?'Sửa bài tập':'Sửa cuộc thi'}</h1>
  <p><b>${esc(ct.title)}</b> • Mã phòng thi <b>${esc(ct.code)}</b></p>
  ${ct.mode==='homework'?`<label class="small"><b>Chọn lại bộ đề</b></label><select id="ceQuiz">${hwCurQuiz?'':`<option value="${esc(ct.quizId||'')}" selected>${esc(ct.title)} (${ct.questions?.length||0} câu) — đề hiện tại</option>`}${hwQuizzes.map(q=>`<option value="${q.id}" ${q.id===ct.quizId?'selected':''}>${esc(q.title)} (${q.questions.length} câu)</option>`).join('')}</select>`:''}
  <label class="small">Giờ bắt đầu <input id="ceStart" type="datetime-local" value="${toLocal(ct.startAt)}"></label>
  <label class="small">Giờ kết thúc <input id="ceEnd" type="datetime-local" value="${toLocal(ct.endAt)}"></label>
  <label class="small">Mật mã phòng thi (để trống nếu không dùng) <input id="cePass" value="${esc(ct.password||'')}"></label>
  <div class="row"><label class="small">${ct.mode==='homework'?'Số lần làm tối đa (0 = không giới hạn)':'Số lần làm lại tối đa'} <input id="ceAttempts" type="number" value="${attemptLimitOf(ct)}" min="${ct.mode==='homework'?0:1}" max="10" style="width:90px"></label>
  <label class="small">${ct.mode==='homework'?'Số câu mỗi lần làm (0 = tất cả; ít hơn tổng số câu thì hệ thống chọn ngẫu nhiên)':'Số câu mỗi lần thi (0 = tất cả)'} <input id="ceNumQ" type="number" value="${ct.numQuestions||0}" min="0" max="100" style="width:90px"></label></div>
  <label class="small" style="display:block"><input type="checkbox" id="ceAnti" ${ct.antiCheat?'checked':''} style="width:auto"> ${ct.mode==='homework'?'⚠️ Bật chống gian lận (ghi số lần học sinh rời màn hình vào thống kê)':'⚠️ Bật chống gian lận (chuyển tab, thu nhỏ cửa sổ, rời màn hình khi đang làm: điểm câu đó còn 50%)'}</label>
  <label class="small" style="display:block"><input type="checkbox" id="ceShow" ${(ct.mode==='homework'?ct.showRanking:ct.showLeaderboard)?'checked':''} style="width:auto"> ${ct.mode==='homework'?'🏅 Cho học sinh xem xếp hạng của mình sau khi nộp bài (chỉ thấy hạng của mình)':'🏆 Cho học sinh xem bảng xếp hạng đầy đủ sau khi nộp bài'}</label>
  ${ct.mode==='homework'?`<label class="small" style="display:block"><input type="checkbox" id="ceShowReview" ${ct.showReview?'checked':''} style="width:auto"> 📖 Cho học sinh xem lại bài làm và đáp án sau khi nộp bài</label>`:''}
  ${ct.mode==='homework'?`<div class="row"><label class="small">Tổng thời gian làm bài (phút) <input id="ceHwMinutes" type="number" value="${ct.totalMinutes||45}" min="1" max="600" style="width:110px"></label><label class="small">Tổng điểm của bài <input id="ceHwPoints" type="number" value="${ct.totalPoints||100}" min="1" max="10000" style="width:110px"></label></div><p class="small">📚 Đây là cuộc thi dạng <b>bài tập</b>: đúng có điểm (tổng điểm ÷ số câu), sai 0 điểm; học sinh chỉ xem được điểm của mình, thấy hạng của mình nếu bật mục xem xếp hạng, và xem lại bài làm cùng đáp án nếu bật mục xem lại bài.</p>`:''}
  <div class="row"><button class="btn green" id="ceSave">💾 Lưu thay đổi</button><button class="btn light" id="ceBack">← Quay lại Báo cáo</button></div></div>`;
  $('#ceBack').onclick=()=>renderReports();
  $('#ceSave').onclick=async()=>{ const startAt=new Date($('#ceStart').value).getTime(), endAt=new Date($('#ceEnd').value).getTime();
    if(!startAt||!endAt||endAt<=startAt) return alert('Khung giờ thi chưa hợp lệ: giờ kết thúc phải sau giờ bắt đầu.');
    const attempts = ct.mode==='homework' ? parseHomeworkAttempts($('#ceAttempts').value) : Math.max(1,Math.min(10,+$('#ceAttempts').value||1));
    if(attempts===null) return alert('Số lần làm tối đa chưa hợp lệ: nhập 0 để không giới hạn, hoặc nhập số từ 1 đến 10.');
    const ceQuiz = ct.mode==='homework' ? hwQuizzes.find(q=>q.id===$('#ceQuiz')?.value) : null;
    const ceQuizChanged = !!ceQuiz && ceQuiz.id!==ct.quizId;
    if(ceQuizChanged){ const n=await contestResultCount(code); if(n>0 && !confirm(`Bài tập này đã có ${n} lượt làm bài. Đổi sang đề "${ceQuiz.title}" sẽ áp dụng cho các lượt làm sau; kết quả đã nộp vẫn giữ nguyên nhưng thống kê sẽ gồm cả hai đề. Thầy/cô vẫn đổi đề chứ?`)) return; }
    await contestPatch(code,{ startAt, endAt, password: $('#cePass').value.trim(), maxAttempts: attempts, numQuestions: Math.max(0,+$('#ceNumQ').value||0), antiCheat: $('#ceAnti').checked, ...(ct.mode==='homework' ? { showRanking: $('#ceShow').checked, showReview: $('#ceShowReview').checked, showLeaderboard: false } : { showLeaderboard: $('#ceShow').checked }), ...(document.getElementById('ceHwMinutes')? { totalMinutes: Math.max(1,+$('#ceHwMinutes').value||45), totalPoints: Math.max(1,+$('#ceHwPoints').value||100) } : {}), ...(ceQuizChanged?{quizId:ceQuiz.id,title:ceQuiz.title,subject:ceQuiz.subject||'',questions:ceQuiz.questions,cover:ceQuiz.cover||'',contestBg:ceQuiz.contestBg||'',bgFade:ceQuiz.bgFade??85}:{}) });
    alert('Đã lưu thay đổi cuộc thi!'); renderReports(); };
}
const leaderboard=(ps,m)=>`<h2>🏆 Bảng xếp hạng</h2><table class="sortable"><tr><th>Hạng</th><th>Người chơi</th><th>Điểm</th></tr>${ps.slice(0,10).map((p,i)=>`<tr ${m&&p.id===m?'style="background:#fff3cd;font-weight:800"':''}><td data-sort="${i+1}">${i+1}</td><td>${p.avatar||'🙂'} ${esc(p.nickname)} ${p.streak>=3?'🔥':''}</td><td data-sort="${p.score||0}">${p.score||0} điểm</td></tr>`).join('')}</table>`;
const podium=ps=>{ const t=[ps[1],ps[0],ps[2]].filter(Boolean); return `<h2>👑 Bục vinh quang</h2><div class="podium">${t.map(p=>`<div class="pod"><div style="font-size:28px">${p.avatar||'🙂'}</div><div>${esc(p.nickname)}</div><div class="bar">${p.score||0}đ</div></div>`).join('')}</div>`+leaderboard(ps); };

// ---------- Cài đặt chung của trang (Quản trị → Cài đặt khác) ----------
window.__siteSettings = {};
function applyFx(){
  const layer = document.getElementById('fxLayer'); if(!layer) return;
  layer.innerHTML='';
  const fx = (window.__siteSettings||{}).effect||{}; const type = fx.type||'none';
  if (type==='none') return;
  const n = Math.min(100, Math.max(1, +fx.density||30)), spd = +fx.speed||1, size = +fx.size||22;
  const glyphs = { tree:['🎄'], reindeer:['🦌'], santa:['🎅','🎄','🎁'] };
  for (let i=0;i<n;i++){
    const el = document.createElement('span'); el.className='fxp';
    const base = type==='rain' ? (0.6+Math.random()*0.5) : type==='snow' ? (10+Math.random()*8) : (type==='mai'||type==='dao') ? (8+Math.random()*6) : type==='hearts' ? (9+Math.random()*6) : (9+Math.random()*7);
    const dur = base / spd;
    el.style.left = (Math.random()*100)+'vw';
    el.style.setProperty('--drift', (Math.random()*10-5).toFixed(1)+'vw');
    el.style.animationDuration = dur+'s';
    el.style.animationDelay = (-Math.random()*dur)+'s';
    const mid = document.createElement('span'); mid.className='fxin';
    mid.style.animationDuration = (1.8+Math.random()*1.6)+'s';
    mid.style.animationDelay = (-Math.random()*2)+'s';
    if (type==='rain'){ mid.classList.add('fxrain'); mid.style.height = Math.round(size*3)+'px'; }
    else if (type==='snow'){ mid.classList.add('fxsnow'); const d=Math.round(4+Math.random()*(size*0.55)); mid.style.width=d+'px'; mid.style.height=d+'px'; mid.style.opacity=(0.5+Math.random()*0.45).toFixed(2); if(Math.random()<0.35) mid.style.filter='blur(1px)'; }
    else if (type==='mai' || type==='dao'){ mid.classList.add('fxpetal', type); mid.style.width=Math.round(size*(0.75+Math.random()*0.4))+'px'; mid.style.height=Math.round(size*(0.6+Math.random()*0.3))+'px'; mid.style.animationName='fxflutter'; mid.style.animationDuration=(2.2+Math.random()*2)+'s'; }
    else if (type==='hearts'){ const h=document.createElement('span'); h.className='fxheart'; const d=Math.round(size*(0.62+Math.random()*0.4)); h.style.width=d+'px'; h.style.height=d+'px'; h.style.opacity=(0.75+Math.random()*0.25).toFixed(2); mid.appendChild(h); }
    else if (type==='banhchung'){ mid.classList.add('fxbc'); mid.style.width=size+'px'; mid.style.height=size+'px'; }
    else { const g = glyphs[type]||['❄']; mid.classList.add('fxemoji'); mid.textContent = g[Math.floor(Math.random()*g.length)]; mid.style.fontSize = Math.round(size*(0.8+Math.random()*0.6))+'px'; }
    el.appendChild(mid);
    layer.appendChild(el);
  }
}
function applySettings(){
  const st = window.__siteSettings||{};
  const f = document.getElementById('siteFooterText');
  if (f) f.textContent = `PCQuiz - Tổ chức cuộc thi trực tuyến - Version ${st.version||'1.0'}`;
  if (st.bgImage){ document.body.style.backgroundImage = `linear-gradient(rgba(250,248,255,.88),rgba(250,248,255,.88)),url('${st.bgImage}')`; document.body.style.backgroundSize='cover'; document.body.style.backgroundAttachment='fixed'; document.body.style.backgroundPosition='center'; }
  else document.body.style.backgroundImage='';
  let cs = document.getElementById('customCssStyle');
  if (st.customCss){ if(!cs){ cs=document.createElement('style'); cs.id='customCssStyle'; document.head.appendChild(cs); } cs.textContent = st.customCss; }
  else if (cs) cs.textContent='';
  applyFx();
}
async function saveSiteSettings(patch){
  const cur = { ...(window.__siteSettings||{}), ...patch };
  if (DEMO){ localStorage.setItem('eq_site_settings', JSON.stringify(cur)); window.__siteSettings = cur; applySettings(); return; }
  await F.setDoc(F.doc(db,'plans','siteSettings'), cur, { merge:true });
}
function initSettings(){
  if (DEMO){ try{ window.__siteSettings = JSON.parse(localStorage.getItem('eq_site_settings')||'{}'); }catch{ window.__siteSettings={}; } applySettings(); return; }
  if (F && db) F.onSnapshot(F.doc(db,'plans','siteSettings'), sn=>{ window.__siteSettings = sn.exists()? sn.data() : {}; applySettings(); }, ()=>{});
}

init();

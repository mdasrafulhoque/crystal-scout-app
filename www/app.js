// Crystal Open Scouts — App (website content + login + Friday attendance + yearly report)
const CFG = window.APP_CONFIG || {};
const DAY = Number.isInteger(CFG.MEETING_DAY) ? CFG.MEETING_DAY : 5;
const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
const native = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = (n) => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[n];

/* ---------------- date helpers (Asia/Dhaka) ---------------- */
const dhakaToday = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
const pd = (s) => new Date(s + "T00:00:00Z");
const iso = (d) => d.toISOString().slice(0, 10);
const dow = (s) => pd(s).getUTCDay();
const addDays = (s, n) => { const d = pd(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const lastMeeting = (s) => addDays(s, -((dow(s) - DAY + 7) % 7));
const nextMeeting = (s) => addDays(s, (DAY - dow(s) + 7) % 7);
function meetingDates(year, upTo) {
  const out = []; const end = `${year}-12-31` < upTo ? `${year}-12-31` : upTo;
  for (let d = nextMeeting(`${year}-01-01`); d <= end; d = addDays(d, 7)) out.push(d);
  return out;
}
const bn = (n) => Number(n).toLocaleString("bn-BD");
const bnY = (n) => Number(n).toLocaleString("bn-BD", { useGrouping: false });
const bnDate = (s, opt = { day: "numeric", month: "long", year: "numeric" }) =>
  pd(s).toLocaleDateString("bn-BD", { ...opt, timeZone: "UTC" });
const bnShort = (s) => pd(s).toLocaleDateString("bn-BD", { day: "numeric", month: "short", timeZone: "UTC" });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initial = (n) => esc((n || "?").trim().charAt(0).toUpperCase());

/* ---------------- Demo API (local only) ---------------- */
function makeDemoApi() {
  const KEY = "crystal_demo_v1"; let mem = null;
  const load = () => { try { const v = localStorage.getItem(KEY); if (v) return JSON.parse(v); } catch {} return mem; };
  const save = (s) => { mem = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
  const uid = () => Math.random().toString(36).slice(2, 10);
  let s = load();
  if (!s) {
    const names = ["রাফি আহমেদ", "তানভীর হাসান", "নুসরাত জাহান", "সাকিব রহমান", "মিম আক্তার", "আরিফ হোসেন"];
    s = { users: [], members: [], attendance: [], cancelled: [], session: null };
    const add = (name, email, role, status, pw) => {
      const auth_id = email ? uid() : null; const id = uid();
      if (email) s.users.push({ auth_id, email, password: pw });
      s.members.push({ id, auth_id, name, email, phone: "", role, status, created_at: new Date().toISOString() });
      return id;
    };
    add("ডেমো অ্যাডমিন", "admin@demo.com", "admin", "active", "123456");
    const ids = [add(names[0], "member@demo.com", "member", "active", "123456")];
    names.slice(1, 5).forEach((n) => ids.push(add(n, null, "member", "active")));
    add(names[5], "new@demo.com", "member", "pending", "123456");
    const today = dhakaToday(); const y = +today.slice(0, 4);
    const past = meetingDates(y, addDays(today, -1));
    past.forEach((d, i) => ids.forEach((id, j) => { if ((i * 7 + j * 3) % 10 < 7 - j) s.attendance.push({ id: uid(), member_id: id, meeting_date: d, source: "admin" }); }));
    if (past.length > 6) s.cancelled.push({ meeting_date: past[past.length - 5], reason: "ঈদের ছুটি" });
    save(s);
  }
  const me = () => s.members.find((m) => m.auth_id && m.auth_id === s.session);
  const commit = () => save(s);
  return {
    demo: true,
    async session() { return s.session ? { id: s.session } : null; },
    async signIn(email, pw) {
      const u = s.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && u.password === pw);
      if (!u) throw new Error("ইমেইল বা পাসওয়ার্ড ভুল");
      s.session = u.auth_id; commit();
    },
    async signUp(name, phone, email, pw) {
      if (s.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new Error("এই ইমেইলে আগেই অ্যাকাউন্ট আছে");
      const auth_id = uid(); s.users.push({ auth_id, email, password: pw });
      s.members.push({ id: uid(), auth_id, name, email, phone, role: "member", status: "pending", created_at: new Date().toISOString() });
      s.session = auth_id; commit(); return { needsConfirm: false };
    },
    async signOut() { s.session = null; commit(); },
    async me() { return me() || null; },
    async listMembers() { return [...s.members]; },
    async addMember(row) { s.members.push({ id: uid(), auth_id: null, email: null, role: "member", status: "active", created_at: new Date().toISOString(), ...row }); commit(); },
    async updateMember(id, patch) { Object.assign(s.members.find((m) => m.id === id), patch); commit(); },
    async deleteMember(id) { s.members = s.members.filter((m) => m.id !== id); s.attendance = s.attendance.filter((a) => a.member_id !== id); commit(); },
    async attendance(from, to, memberId) {
      return s.attendance.filter((a) => a.meeting_date >= from && a.meeting_date <= to && (!memberId || a.member_id === memberId));
    },
    async markPresent(memberId, date, source) {
      const m = me();
      if (source === "self" && (date !== dhakaToday() || dow(date) !== DAY || s.cancelled.some((c) => c.meeting_date === date))) throw new Error("আজ প্রেজেন্ট দেওয়া যাবে না");
      if (!s.attendance.some((a) => a.member_id === memberId && a.meeting_date === date))
        s.attendance.push({ id: uid(), member_id: memberId, meeting_date: date, source, marked_by: m && m.id });
      commit();
    },
    async unmark(memberId, date) { s.attendance = s.attendance.filter((a) => !(a.member_id === memberId && a.meeting_date === date)); commit(); },
    async cancelled(from, to) { return s.cancelled.filter((c) => c.meeting_date >= from && c.meeting_date <= to); },
    async cancelMeeting(date, reason) { if (!s.cancelled.some((c) => c.meeting_date === date)) s.cancelled.push({ meeting_date: date, reason }); commit(); },
    async restoreMeeting(date) { s.cancelled = s.cancelled.filter((c) => c.meeting_date !== date); commit(); },
    async resetDemo() { try { localStorage.removeItem(KEY); } catch {} mem = null; location.reload(); },
  };
}

/* ---------------- Supabase API ---------------- */
async function makeSupabaseApi() {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const ok = ({ data, error }) => { if (error) throw new Error(trErr(error.message)); return data; };
  return {
    demo: false,
    async session() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    async signUp(name, phone, email, password) {
      const data = ok(await sb.auth.signUp({ email, password, options: { data: { name, phone } } }));
      return { needsConfirm: !data.session };
    },
    async signOut() { await sb.auth.signOut(); },
    async me() {
      const u = (await sb.auth.getUser()).data.user; if (!u) return null;
      return ok(await sb.from("members").select("*").eq("auth_id", u.id).maybeSingle());
    },
    async listMembers() { return ok(await sb.from("members").select("*").order("name")); },
    async addMember(row) { ok(await sb.from("members").insert({ ...row, status: "active", role: "member" })); },
    async updateMember(id, patch) { ok(await sb.from("members").update(patch).eq("id", id)); },
    async deleteMember(id) { ok(await sb.from("members").delete().eq("id", id)); },
    async attendance(from, to, memberId) {
      let q = sb.from("attendance").select("member_id,meeting_date,source").gte("meeting_date", from).lte("meeting_date", to).limit(20000);
      if (memberId) q = q.eq("member_id", memberId);
      return ok(await q);
    },
    async markPresent(member_id, meeting_date, source) {
      const me = await this.me();
      const r = await sb.from("attendance").insert({ member_id, meeting_date, source, marked_by: me && me.id });
      if (r.error && r.error.code !== "23505") throw new Error(trErr(r.error.message));
    },
    async unmark(member_id, meeting_date) { ok(await sb.from("attendance").delete().eq("member_id", member_id).eq("meeting_date", meeting_date)); },
    async cancelled(from, to) { return ok(await sb.from("cancelled_meetings").select("*").gte("meeting_date", from).lte("meeting_date", to)); },
    async cancelMeeting(meeting_date, reason) { ok(await sb.from("cancelled_meetings").upsert({ meeting_date, reason })); },
    async restoreMeeting(d) { ok(await sb.from("cancelled_meetings").delete().eq("meeting_date", d)); },
  };
}
function trErr(m) {
  if (/Invalid login/i.test(m)) return "ইমেইল বা পাসওয়ার্ড ভুল";
  if (/already registered/i.test(m)) return "এই ইমেইলে আগেই অ্যাকাউন্ট আছে";
  if (/Email not confirmed/i.test(m)) return "ইমেইল এখনো কনফার্ম করা হয়নি — ইনবক্স চেক করুন";
  if (/row-level security/i.test(m)) return "এই কাজের অনুমতি নেই (শুধু শুক্রবারের মিটিংয়ের দিনে নিজে প্রেজেন্ট দেওয়া যায়)";
  if (/Password should be/i.test(m)) return "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে";
  if (/Failed to fetch|NetworkError/i.test(m)) return "ইন্টারনেট সংযোগ নেই";
  return m;
}

/* ---------------- state & utils ---------------- */
const S = { api: null, me: null, tab: "attend", adminTab: "meeting", authMode: "login", selDate: null, year: +dhakaToday().slice(0, 4), cache: {} };
const $app = document.getElementById("app");
let toastT;
function toast(msg) { const t = document.getElementById("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
async function guard(fn) { try { await fn(); } catch (e) { console.error(e); toast(e.message || "কিছু একটা সমস্যা হয়েছে"); } }
function openUrl(url) { const B = plugin("Browser"); if (native() && B) B.open({ url }); else window.open(url, "_blank", "noopener"); }

const ICON = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  attend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18M9 15l2 2 4-4"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
};


/* in-app dialog (instead of prompt/confirm) */
function ask(msg, input = false, def = "") {
  return new Promise((res) => {
    const w = document.createElement("div"); w.className = "modal";
    w.innerHTML = `<div class="modal-box"><p style="margin:0 0 10px">${esc(msg)}</p>${input ? `<input id="askIn" value="${esc(def)}">` : ""}
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn ghost sm" data-r="0">না</button><button class="btn sm" data-r="1">ঠিক আছে</button></div></div>`;
    document.body.appendChild(w); const inp = w.querySelector("#askIn"); if (inp) inp.focus();
    w.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (!b) return;
      const okk = b.dataset.r === "1"; const v = inp ? inp.value : true; w.remove(); res(okk ? v : input ? null : false); });
  });
}

/* ---------------- boot ---------------- */
async function boot() {
  try { S.api = DEMO ? makeDemoApi() : await makeSupabaseApi(); }
  catch (e) { $app.innerHTML = `<div class="auth"><div class="card"><h2>সংযোগ হয়নি</h2><p class="muted">ইন্টারনেট চালু করে আবার চেষ্টা করুন।</p><button class="btn block" onclick="location.reload()">আবার চেষ্টা</button></div></div>`; return; }
  await route();
}
async function route() {
  const sess = await S.api.session();
  if (!sess) return renderAuth();
  S.me = await S.api.me();
  if (!S.me || S.me.status !== "active") return renderWaiting();
  if (S.tab === "admin" && S.me.role !== "admin") S.tab = "attend";
  renderShell();
}

/* ---------------- auth screens ---------------- */
function renderAuth(msg = "") {
  const login = S.authMode === "login";
  $app.innerHTML = `
  <div class="auth">
    <div class="head"><div class="logo big" style="margin:0 auto">C</div><h1>Crystal Open Scouts</h1><div class="muted small">Bangladesh Scouts · Dhaka District Rover</div></div>
    ${DEMO ? `<div class="card small" style="background:#fff8e1">ডেমো মোড — অ্যাডমিন: <b>admin@demo.com</b>, সদস্য: <b>member@demo.com</b>, পাসওয়ার্ড: <b>123456</b></div>` : ""}
    <div class="card">
      <div class="seg"><button data-act="authmode" data-v="login" class="${login ? "on" : ""}">লগইন</button><button data-act="authmode" data-v="signup" class="${!login ? "on" : ""}">নতুন অ্যাকাউন্ট</button></div>
      <form id="authForm">
        ${login ? "" : `<label>পূর্ণ নাম</label><input name="name" required autocomplete="name"><label>মোবাইল নম্বর</label><input name="phone" type="tel" autocomplete="tel">`}
        <label>ইমেইল</label><input name="email" type="email" required autocomplete="email">
        <label>পাসওয়ার্ড</label><input name="password" type="password" minlength="6" required autocomplete="${login ? "current-password" : "new-password"}">
        <div class="spacer"></div>
        <button class="btn block" type="submit">${login ? "লগইন করুন" : "অ্যাকাউন্ট খুলুন"}</button>
      </form>
      ${msg ? `<p class="small" style="color:var(--ok)">${esc(msg)}</p>` : ""}
      ${login ? "" : `<p class="small muted">অ্যাকাউন্ট খোলার পর অ্যাডমিন অনুমোদন দিলে তবেই হাজিরা দিতে পারবেন।</p>`}
    </div>
    <button class="btn ghost block" data-act="website">ওয়েবসাইট দেখুন</button>
  </div>`;
  document.getElementById("authForm").onsubmit = (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector("button"); btn.disabled = true;
    guard(async () => {
      if (login) { await S.api.signIn(f.email.trim(), f.password); await route(); }
      else {
        const r = await S.api.signUp(f.name.trim(), (f.phone || "").trim(), f.email.trim(), f.password);
        if (r.needsConfirm) { S.authMode = "login"; renderAuth("অ্যাকাউন্ট তৈরি হয়েছে! ইমেইলে পাঠানো লিংকে ক্লিক করে কনফার্ম করুন, তারপর লগইন করুন।"); }
        else await route();
      }
    }).finally(() => (btn.disabled = false));
  };
}
function renderWaiting() {
  const inactive = S.me && S.me.status === "inactive";
  $app.innerHTML = `<div class="auth"><div class="head"><div class="logo big" style="margin:0 auto">C</div></div>
    <div class="card" style="text-align:center"><h2>${inactive ? "অ্যাকাউন্ট নিষ্ক্রিয়" : "অনুমোদনের অপেক্ষায়"}</h2>
    <p class="muted">${inactive ? "আপনার অ্যাকাউন্টটি অ্যাডমিন নিষ্ক্রিয় করেছেন।" : `আসসালামু আলাইকুম${S.me ? ", " + esc(S.me.name) : ""}! অ্যাডমিন আপনার অ্যাকাউন্ট অনুমোদন দিলেই হাজিরা দিতে পারবেন।`}</p>
    <button class="btn block" data-act="reload">আবার চেক করুন</button><div class="spacer"></div><button class="btn ghost block" data-act="logout">লগআউট</button></div></div>`;
}

/* ---------------- shell ---------------- */
function renderShell() {
  const isAdmin = S.me.role === "admin";
  const tabs = [["home", "হোম"], ["attend", "হাজিরা"], ...(isAdmin ? [["admin", "অ্যাডমিন"]] : []), ["me", "প্রোফাইল"]];
  $app.innerHTML = `<div class="shell">
    <header class="topbar"><div class="logo">C</div><h1>Crystal Open Scouts<small>${esc(S.me.name)}${isAdmin ? " · অ্যাডমিন" : ""}</small></h1><div class="sp"></div>
      <button class="tab" style="color:#fff;flex:none" data-act="refresh" aria-label="রিফ্রেশ">${ICON.refresh}</button></header>
    ${DEMO ? `<div class="demo-banner">ডেমো মোড: ডেটা শুধু এই ডিভাইসে থাকছে। আসল ব্যবহারের জন্য config.js-এ Supabase যোগ করুন।</div>` : ""}
    <main id="view"><div class="empty">লোড হচ্ছে…</div></main>
    <nav class="tabs"><div class="tabs-in">${tabs.map(([k, l]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${ICON[k]}<span>${l}</span></button>`).join("")}</div></nav>
  </div>`;
  renderView();
}
async function renderView() {
  const v = document.getElementById("view"); if (!v) return;
  await guard(async () => {
    if (S.tab === "home") v.innerHTML = viewHome();
    else if (S.tab === "attend") v.innerHTML = await viewAttend();
    else if (S.tab === "admin") v.innerHTML = await viewAdmin();
    else v.innerHTML = viewMe();
  });
}

/* ---------------- Home (website content) ---------------- */
function viewHome() {
  const acts = [
    ["🌙", "বার্ষিক ইফতার মাহফিল", "Annual Iftaar Mahfil — শামস হল, জাতীয় সদর দপ্তর, বাংলাদেশ স্কাউটস।"],
    ["💎", "ক্রিস্টাল অ্যাম্বিগ্রাম", "Crystal Ambigram"],
    ["🏕️", "ক্রু মিটিং", "Crew Meeting — আমাদের ডেন-এ নিয়মিত মিটিং।"],
    ["🎬", "ছোট ক্লিপ, বড় গল্প", "Some short clips of long stories — ওয়েবসাইটে দেখুন।"],
  ];
  return `
  <div class="card hero"><h2>Crystal Open Scouts</h2><p style="margin:0;opacity:.9">কমিউনিটি-ভিত্তিক স্কাউটিং — ব্যক্তি, সংগঠন ও সমাজের উন্নয়নে।</p></div>
  <div class="card"><h2>আমরা যার অংশ</h2><ul class="chain">
    <li>World Organization of the Scout Movement</li><li>Asia-Pacific Scout Region</li><li>Bangladesh Scouts</li>
    <li>Bangladesh Scouts Rover Region</li><li>Bangladesh Scouts Dhaka District Rover</li><li>Crystal Open Scouts</li></ul></div>
  <div class="card"><h2>আমরা কী করি?</h2>
    <p style="margin:0 0 8px">শান্তিপূর্ণ ও আত্মবিশ্বাসী অংশগ্রহণ এবং কমিউনিটি-ভিত্তিক স্কাউটিংয়ে আমরা অঙ্গীকারবদ্ধ।</p>
    <p style="margin:0" class="muted">আমাদের কাজ ব্যক্তিগত, সাংগঠনিক ও সামাজিক উন্নয়ন ঘিরে — যাতে সদস্যরা শিক্ষা, স্বাস্থ্য, জীবিকা ও শিখনে স্বাবলম্বী হতে পারে।</p></div>
  <div class="card"><span class="pill warn">বারো বছর</span><h2 style="margin-top:8px">স্কাউটের চর প্রকল্প</h2>
    <p style="margin:0">২০০৯ সাল থেকে লালমনিরহাটের স্কাউটের চর এলাকায় ২৫০টিরও বেশি পরিবারের জীবনমান উন্নয়নে আমরা কাজ করছি। সবচেয়ে বড় অর্জন — একটি ফ্রি প্রাথমিক বিদ্যালয়।</p></div>
  <h2 style="font-size:17px;margin:4px 0 10px">কার্যক্রম</h2>
  <div class="grid2">${acts.map(([i, t, d]) => `<div class="act"><div class="ico">${i}</div><h3>${t}</h3><div class="small muted">${d}</div></div>`).join("")}</div>
  <div class="spacer"></div>
  <button class="btn block" data-act="website">পূর্ণ ওয়েবসাইট দেখুন — crystalscout.org</button>`;
}

/* ---------------- Attendance (member) ---------------- */
async function viewAttend() {
  const today = dhakaToday(); const y = +today.slice(0, 4);
  const [mine, canc] = await Promise.all([S.api.attendance(`${y}-01-01`, `${y}-12-31`, S.me.id), S.api.cancelled(`${y}-01-01`, `${y}-12-31`)]);
  const pSet = new Set(mine.map((a) => a.meeting_date)); const cMap = new Map(canc.map((c) => [c.meeting_date, c.reason]));
  const isDay = dow(today) === DAY; const todayCancelled = cMap.has(today);
  let top;
  if (isDay && !todayCancelled) {
    top = pSet.has(today)
      ? `<div class="done-badge">✓ আজ আপনি উপস্থিত</div><p class="small muted" style="text-align:center;margin:8px 0 0">${bnDate(today)} · শুক্রবারের মিটিং</p>`
      : `<p class="muted small" style="margin:0 0 10px;text-align:center">আজ ${bnDate(today)} — শুক্রবারের মিটিং চলছে</p><button class="btn present" data-act="present">✋ আমি উপস্থিত</button>`;
  } else if (isDay) {
    top = `<div class="done-badge" style="background:#fff1cc;color:#8a6500">আজকের মিটিং বাতিল</div>${cMap.get(today) ? `<p class="small muted" style="text-align:center">কারণ: ${esc(cMap.get(today))}</p>` : ""}`;
  } else {
    const nx = nextMeeting(today);
    top = `<p class="muted small" style="margin:0">পরবর্তী মিটিং</p><h2 style="font-size:22px;margin:2px 0 6px">শুক্রবার, ${bnDate(nx)}</h2><p class="small muted" style="margin:0">মিটিংয়ের দিন এখানে "আমি উপস্থিত" বাটন আসবে।</p>`;
  }
  const held = meetingDates(y, today).filter((d) => !cMap.has(d));
  const present = held.filter((d) => pSet.has(d)).length;
  const pct = held.length ? Math.round((present / held.length) * 100) : 0;
  const all = meetingDates(y, `${y}-12-31`);
  const grid = all.map((d) => {
    const cls = cMap.has(d) ? "c" : d > today ? "f" : pSet.has(d) ? "p" : d === today ? "" : "a";
    const mark = cMap.has(d) ? "বাতিল" : d > today ? "" : pSet.has(d) ? "✓" : d === today ? "আজ" : "✗";
    return `<div class="fd ${cls}">${bnShort(d)}<br><b>${mark}</b></div>`;
  }).join("");
  return `<div class="card">${top}</div>
  <div class="card"><h2>${bnY(y)} সালে আমার হাজিরা</h2>
    <div class="stat"><div><b>${bn(present)}</b><span class="small muted">উপস্থিত</span></div><div><b>${bn(held.length - present)}</b><span class="small muted">অনুপস্থিত</span></div><div><b>${bn(pct)}%</b><span class="small muted">হার</span></div></div>
    <div class="bar" style="margin-top:12px"><i style="width:${pct}%"></i></div>
    <p class="small muted" style="margin:8px 0 0">মোট মিটিং হয়েছে: ${bn(held.length)}টি (বাতিল বাদে)</p></div>
  <div class="card"><h2>সব শুক্রবার</h2><div class="fridays">${grid}</div>
    <p class="small muted" style="margin:10px 0 0"><span class="pill ok">✓ উপস্থিত</span> <span class="pill no">✗ অনুপস্থিত</span> <span class="pill warn">বাতিল</span></p></div>`;
}

/* ---------------- Admin ---------------- */
async function viewAdmin() {
  const seg = `<div class="seg">${[["meeting", "মিটিং হাজিরা"], ["members", "সদস্য"], ["report", "বার্ষিক রিপোর্ট"]].map(([k, l]) => `<button class="${S.adminTab === k ? "on" : ""}" data-act="atab" data-v="${k}">${l}</button>`).join("")}</div>`;
  if (S.adminTab === "members") return seg + (await adminMembers());
  if (S.adminTab === "report") return seg + (await adminReport());
  return seg + (await adminMeeting());
}

async function adminMeeting() {
  const today = dhakaToday();
  if (!S.selDate) S.selDate = lastMeeting(today);
  const d = S.selDate;
  const opts = []; for (let x = lastMeeting(today), i = 0; i < 80; i++, x = addDays(x, -7)) opts.push(x);
  if (!opts.includes(d)) opts.unshift(d);
  const [members, att, canc] = await Promise.all([S.api.listMembers(), S.api.attendance(d, d), S.api.cancelled(d, d)]);
  const active = members.filter((m) => m.status === "active").sort((a, b) => a.name.localeCompare(b.name, "bn"));
  const pSet = new Set(att.map((a) => a.member_id)); const isC = canc.length > 0;
  const count = active.filter((m) => pSet.has(m.id)).length;
  return `<div class="card">
    <label style="margin-top:0">মিটিংয়ের তারিখ (শুক্রবার)</label>
    <select data-chg="seldate">${opts.map((o) => `<option value="${o}" ${o === d ? "selected" : ""}>${bnDate(o)}${o === today ? " (আজ)" : ""}</option>`).join("")}</select>
    <div class="row" style="margin-top:12px"><div class="grow">${isC ? `<span class="pill warn">এই মিটিং বাতিল${canc[0].reason ? " — " + esc(canc[0].reason) : ""}</span>` : `<b style="font-size:20px;color:var(--green)">${bn(count)}</b> <span class="muted">/ ${bn(active.length)} জন উপস্থিত</span>`}</div>
      ${isC ? `<button class="btn sm ghost" data-act="restore">মিটিং চালু করুন</button>` : `<button class="btn sm danger" data-act="cancelmeet">মিটিং বাতিল</button>`}</div></div>
  ${isC ? "" : `<div class="card"><div class="row" style="margin-bottom:6px"><h2 class="grow" style="margin:0">সদস্য তালিকা</h2><button class="btn sm ghost" data-act="allpresent">সবাই উপস্থিত</button></div>
    <p class="small muted" style="margin:0 0 6px">টিক দিলে উপস্থিত, আবার চাপলে বাতিল।</p>
    <ul class="list">${active.map((m) => { const on = pSet.has(m.id); const src = att.find((a) => a.member_id === m.id);
      return `<li><div class="avatar">${initial(m.name)}</div><div class="grow"><div>${esc(m.name)}</div><div class="small muted">${on ? (src && src.source === "self" ? "নিজে দিয়েছে" : "অ্যাডমিন দিয়েছে") : m.auth_id ? "" : "অ্যাকাউন্ট নেই"}</div></div>
      <button class="chk ${on ? "on" : ""}" data-act="toggle" data-id="${m.id}" data-on="${on ? 1 : 0}" aria-label="উপস্থিত">${on ? "✓" : ""}</button></li>`; }).join("") || `<li class="empty">কোনো সক্রিয় সদস্য নেই</li>`}</ul></div>`}`;
}

async function adminMembers() {
  const members = (await S.api.listMembers()).sort((a, b) => a.name.localeCompare(b.name, "bn"));
  const pending = members.filter((m) => m.status === "pending");
  const others = members.filter((m) => m.status !== "pending");
  const row = (m) => {
    const self = m.id === S.me.id;
    return `<li><div class="avatar">${initial(m.name)}</div><div class="grow"><div>${esc(m.name)} ${m.role === "admin" ? '<span class="pill ok">অ্যাডমিন</span>' : ""} ${m.status === "inactive" ? '<span class="pill no">নিষ্ক্রিয়</span>' : ""}</div>
      <div class="small muted">${esc(m.phone || m.email || (m.auth_id ? "" : "অ্যাকাউন্ট ছাড়া সদস্য"))}</div></div>
      ${self ? '<span class="small muted">আপনি</span>' : `<select data-chg="memact" data-id="${m.id}" style="width:auto;padding:6px 8px"><option value="">⋯</option>
        ${m.auth_id ? (m.role === "admin" ? '<option value="unadmin">অ্যাডমিন বাদ</option>' : '<option value="admin">অ্যাডমিন বানান</option>') : ""}
        ${m.status === "active" ? '<option value="deact">নিষ্ক্রিয় করুন</option>' : '<option value="act">সক্রিয় করুন</option>'}
        <option value="rename">নাম পরিবর্তন</option><option value="del">মুছে ফেলুন</option></select>`}</li>`;
  };
  return `${pending.length ? `<div class="card" style="border-color:var(--gold)"><h2>অনুমোদনের অপেক্ষায় (${bn(pending.length)})</h2><ul class="list">${pending.map((m) => `<li><div class="avatar">${initial(m.name)}</div><div class="grow"><div>${esc(m.name)}</div><div class="small muted">${esc([m.phone, m.email].filter(Boolean).join(" · "))}</div></div>
      <button class="btn sm" data-act="approve" data-id="${m.id}">অনুমোদন</button><button class="btn sm danger" data-act="reject" data-id="${m.id}">বাতিল</button></li>`).join("")}</ul></div>` : ""}
  <div class="card"><h2>সদস্য যোগ করুন</h2><p class="small muted" style="margin:0">যাদের ফোন/অ্যাকাউন্ট নেই, তাদের নাম এখানে যোগ করুন — অ্যাডমিন তাদের হাজিরা দিবেন।</p>
    <form id="addForm"><label>নাম</label><input name="name" required><label>মোবাইল (ঐচ্ছিক)</label><input name="phone" type="tel"><div class="spacer"></div><button class="btn block">যোগ করুন</button></form></div>
  <div class="card"><h2>সব সদস্য (${bn(others.length)})</h2><ul class="list">${others.map(row).join("")}</ul></div>`;
}

async function buildReport(y) {
  const today = dhakaToday();
  const [members, att, canc] = await Promise.all([S.api.listMembers(), S.api.attendance(`${y}-01-01`, `${y}-12-31`), S.api.cancelled(`${y}-01-01`, `${y}-12-31`)]);
  const cSet = new Set(canc.map((c) => c.meeting_date));
  const held = meetingDates(y, today).filter((d) => !cSet.has(d)); const heldSet = new Set(held);
  const cnt = new Map(); att.forEach((a) => { if (heldSet.has(a.meeting_date)) cnt.set(a.member_id, (cnt.get(a.member_id) || 0) + 1); });
  const rows = members.filter((m) => m.status === "active" || cnt.has(m.id)).map((m) => {
    const p = cnt.get(m.id) || 0; return { m, p, a: held.length - p, pct: held.length ? Math.round((p / held.length) * 100) : 0 };
  }).sort((a, b) => b.p - a.p || a.m.name.localeCompare(b.m.name, "bn"));
  return { rows, held: held.length, cancelled: canc.length };
}

async function adminReport() {
  const y = S.year; const thisY = +dhakaToday().slice(0, 4);
  const years = []; for (let i = thisY; i >= thisY - 5; i--) years.push(i);
  const r = await buildReport(y); S.cache.report = { y, ...r };
  return `<div class="card"><div class="row"><div class="grow"><label style="margin-top:0">বছর</label>
      <select data-chg="year">${years.map((v) => `<option value="${v}" ${v === y ? "selected" : ""}>${bnY(v)}</option>`).join("")}</select></div></div>
    <div class="stat" style="margin-top:12px"><div><b>${bn(r.held)}</b><span class="small muted">মিটিং হয়েছে</span></div><div><b>${bn(r.cancelled)}</b><span class="small muted">বাতিল</span></div><div><b>${bn(r.rows.length)}</b><span class="small muted">সদস্য</span></div></div></div>
  <div class="card"><div class="row" style="margin-bottom:8px"><h2 class="grow" style="margin:0">কে কতদিন উপস্থিত</h2><button class="btn sm" data-act="export">Excel/CSV</button></div>
    <table><thead><tr><th>#</th><th>নাম</th><th class="n">উপস্থিত</th><th class="n">অনুপস্থিত</th><th class="n">হার</th></tr></thead><tbody>
    ${r.rows.map((x, i) => `<tr><td>${bn(i + 1)}</td><td>${esc(x.m.name)}${x.m.status === "inactive" ? ' <span class="pill no">নিষ্ক্রিয়</span>' : ""}<div class="bar"><i style="width:${x.pct}%"></i></div></td><td class="n"><b>${bn(x.p)}</b></td><td class="n">${bn(x.a)}</td><td class="n">${bn(x.pct)}%</td></tr>`).join("") || `<tr><td colspan="5" class="empty">কোনো ডেটা নেই</td></tr>`}
    </tbody></table></div>`;
}

async function exportCsv() {
  const r = S.cache.report; if (!r) return;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["#", "Name", "Phone", "Email", "Present", "Absent", "Total meetings", "Percent"].map(q).join(",")];
  r.rows.forEach((x, i) => lines.push([i + 1, x.m.name, x.m.phone, x.m.email, x.p, x.a, r.held, x.pct + "%"].map(q).join(",")));
  const csv = "﻿" + lines.join("\r\n"); const name = `crystal-scout-attendance-${r.y}.csv`;
  const FS = plugin("Filesystem"), SH = plugin("Share");
  if (native() && FS && SH) {
    const w = await FS.writeFile({ path: name, data: csv, directory: "CACHE", encoding: "utf8" });
    await SH.share({ title: name, url: w.uri, dialogTitle: "রিপোর্ট শেয়ার/সেভ করুন" }); return;
  }
  const file = new File([csv], name, { type: "text/csv" });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { try { await navigator.share({ files: [file], title: name }); return; } catch {} }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  toast("রিপোর্ট ডাউনলোড হয়েছে");
}

/* ---------------- Profile ---------------- */
function viewMe() {
  const m = S.me;
  return `<div class="card" style="text-align:center"><div class="avatar" style="width:64px;height:64px;font-size:26px;margin:0 auto 8px">${initial(m.name)}</div>
    <h2 style="margin:0">${esc(m.name)}</h2><div class="muted small">${esc(m.email || "")}${m.phone ? " · " + esc(m.phone) : ""}</div>
    <div style="margin-top:8px"><span class="pill ${m.role === "admin" ? "ok" : ""}">${m.role === "admin" ? "অ্যাডমিন" : "সদস্য"}</span></div></div>
  <div class="card"><button class="btn ghost block" data-act="website">ওয়েবসাইট দেখুন</button><div class="spacer"></div><button class="btn danger block" data-act="logout">লগআউট</button>
    ${DEMO ? `<div class="spacer"></div><button class="btn ghost block" data-act="resetdemo">ডেমো ডেটা রিসেট</button>` : ""}</div>
  <p class="small muted" style="text-align:center">Crystal Open Scouts App · v1.0</p>`;
}

/* ---------------- events ---------------- */
$app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v, id = el.dataset.id;
  guard(async () => {
    switch (act) {
      case "authmode": S.authMode = v; return renderAuth();
      case "website": return openUrl(CFG.WEBSITE_URL || "https://www.crystalscout.org/");
      case "reload": return route();
      case "logout": await S.api.signOut(); S.me = null; S.tab = "attend"; return renderAuth();
      case "resetdemo": return S.api.resetDemo();
      case "tab": S.tab = v; return renderShell();
      case "refresh": return route();
      case "atab": S.adminTab = v; return renderView();
      case "present": el.disabled = true; await S.api.markPresent(S.me.id, dhakaToday(), "self"); toast("ধন্যবাদ! আপনার উপস্থিতি নেওয়া হয়েছে ✓"); return renderView();
      case "toggle":
        if (el.dataset.on === "1") await S.api.unmark(id, S.selDate); else await S.api.markPresent(id, S.selDate, "admin");
        return renderView();
      case "allpresent": {
        const ms = (await S.api.listMembers()).filter((m) => m.status === "active");
        const have = new Set((await S.api.attendance(S.selDate, S.selDate)).map((a) => a.member_id));
        for (const m of ms) if (!have.has(m.id)) await S.api.markPresent(m.id, S.selDate, "admin");
        toast("সবাইকে উপস্থিত দেওয়া হয়েছে"); return renderView();
      }
      case "cancelmeet": { const r = await ask("মিটিং বাতিলের কারণ (ঐচ্ছিক):", true); if (r === null) return; await S.api.cancelMeeting(S.selDate, r.trim() || null); toast("মিটিং বাতিল করা হয়েছে"); return renderView(); }
      case "restore": await S.api.restoreMeeting(S.selDate); return renderView();
      case "approve": await S.api.updateMember(id, { status: "active" }); toast("অনুমোদন দেওয়া হয়েছে"); return renderView();
      case "reject": if (!(await ask("এই অনুরোধ বাতিল করে মুছে ফেলবেন?"))) return; await S.api.deleteMember(id); return renderView();
      case "export": return exportCsv();
    }
  });
});
$app.addEventListener("change", (e) => {
  const el = e.target.closest("[data-chg]"); if (!el) return;
  const k = el.dataset.chg;
  guard(async () => {
    if (k === "seldate") { S.selDate = el.value; return renderView(); }
    if (k === "year") { S.year = +el.value; return renderView(); }
    if (k === "memact") {
      const id = el.dataset.id, a = el.value; el.value = ""; if (!a) return;
      if (a === "admin") await S.api.updateMember(id, { role: "admin" });
      if (a === "unadmin") await S.api.updateMember(id, { role: "member" });
      if (a === "deact") await S.api.updateMember(id, { status: "inactive" });
      if (a === "act") await S.api.updateMember(id, { status: "active" });
      if (a === "rename") { const n = await ask("নতুন নাম:", true); if (!n || !n.trim()) return; await S.api.updateMember(id, { name: n.trim() }); }
      if (a === "del") { if (!(await ask("এই সদস্য ও তার সব হাজিরা মুছে যাবে। নিশ্চিত?"))) return; await S.api.deleteMember(id); }
      toast("আপডেট হয়েছে"); return renderView();
    }
  });
});
$app.addEventListener("submit", (e) => {
  if (e.target.id !== "addForm") return; e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  guard(async () => { await S.api.addMember({ name: f.name.trim(), phone: (f.phone || "").trim() || null }); toast("সদস্য যোগ হয়েছে"); renderView(); });
});

boot();

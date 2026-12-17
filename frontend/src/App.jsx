import { Fragment, createContext, useContext, useEffect, useRef, useState } from "react";

// Any crew call or applicant row can start a 1:1 conversation through this.
const DM = createContext(() => {});
const Nav = createContext(() => {});

// ---------------------------------------------------------------- helpers
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { data });
  return data;
}

const PLACEHOLDER = "/avatar-placeholder.png";
const Avatar = ({ src, size = 32 }) => <img className="avatar" src={src || PLACEHOLDER} alt="" width={size} height={size} />;

// CrewCall lockup: ring mark drawn on whole pixels so it stays sharp, wordmark as real text (Montserrat Bold).
const Logo = () => (
  <span className="logo">
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="18" cy="18" r="11" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="18" cy="18" r="6" fill="currentColor" />
    </svg>
    <span className="logo-word">CrewCall</span>
  </span>
);

// Top-bar icons (24px line icons, LinkedIn-style: icon over a short label)
const NavIcon = ({ name }) => {
  const d = {
    discover: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8 4.8-2.2z" /></>,
    post: <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M12 8v8M8 12h8" /></>,
    apps: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" /></>,
    messages: <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-5 4V5.5z" />,
    notifications: <><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
  }[name];
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
};
const seenKey = (email) => `notifSeen:${email}`;

// Backstage-style dropdown in the top bar
function NavDrop({ id, label, open, setOpen, active, right, children }) {
  const isOpen = open === id;
  return (
    <div className={`navdrop${isOpen ? " open" : ""}`}>
      <button type="button" className={active ? "active" : ""} aria-expanded={isOpen}
        onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? false : id); }}>
        {label} <span className="caret">▾</span>
      </button>
      {isOpen && <div className={`drop${right ? " right" : ""}`} onClick={(e) => e.stopPropagation()}>{children}</div>}
    </div>
  );
}
function NavPostings({ user, go }) {
  const [list, setList] = useState(null);
  const stats = usePostingStats(user.email);
  useEffect(() => { api("/api/postings").then((l) => setList(l.filter((p) => p.producer_email === user.email).sort((a, b) => b.id - a.id))); }, [user.email]);
  return (<>
    <div className="drop-head"><p className="drop-title">My Postings</p>
      <button className="link drop-all" onClick={() => go("mine")}>View All{list && list.length ? ` (${list.length})` : ""}</button></div>
    {!list ? <p className="stat">Loading…</p> : !list.length ? <p className="stat">You haven't posted any roles yet.</p> : (
      <ul className="drop-list">{list.slice(0, 2).map((p) => (
        <li key={p.id}><button onClick={() => go(`posting/${p.id}`)}><b>{p.role_text}</b><span className="stat">{p.project_title || p.project_text}</span>
          {stats[p.id] && <span className="stat activity">{activityLine(stats[p.id])}</span>}</button></li>
      ))}</ul>
    )}
  </>);
}
function NavApplications({ user, go }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    Promise.all([api("/api/postings"), api(`/api/me/applications?email=${encodeURIComponent(user.email)}`)]).then(([ps, apps]) =>
      setRows(apps.map((a) => ({ ...a, p: ps.find((p) => p.id === a.posting_id) })).filter((a) => a.p)
        .sort((x, y) => String(y.created_at || "").localeCompare(String(x.created_at || "")))));
  }, [user.email]);
  return (<>
    <div className="drop-head"><p className="drop-title">My Applications</p>
      <button className="link drop-all" onClick={() => go("apps")}>View All{rows && rows.length ? ` (${rows.length})` : ""}</button></div>
    {!rows ? <p className="stat">Loading…</p> : !rows.length ? <p className="stat">You haven't applied to any roles yet.</p> : (
      <ul className="drop-list">{rows.slice(0, 2).map((a) => (
        <li key={a.posting_id}><button onClick={() => go(`posting/${a.posting_id}`)}>
          <b>{a.p.role_text}</b><span className="stat">{a.p.project_title || a.p.project_text}</span>
          <span className={`badge st ${STAGE_CLASS[appStage(a).label] || ""}`}>{a.status === "Declined" ? "Declined" : appStage(a).label}</span></button></li>
      ))}</ul>
    )}
  </>);
}

// Number field that keeps what you type as text, so typing replaces the "0" (no "0500")
// and the field can be cleared. Empty shows a grey "0" and counts as 0.
const numText = (v) => (Number(v) ? String(Number(v)) : "");
function NumInput({ value, onChange, ...rest }) {
  const [text, setText] = useState(numText(value));
  useEffect(() => { if (Number(text || 0) !== Number(value || 0)) setText(numText(value)); }, [value]);
  return <input type="text" inputMode="decimal" placeholder="0" {...rest} value={text}
    onChange={(e) => {
      const t = e.target.value.replace(/[^\d.]/g, "").replace(/^0+(?=\d)/, "");
      if ((t.match(/\./g) || []).length > 1) return;
      setText(t); onChange(t === "" || t === "." ? 0 : Number(t));
    }} />;
}

// Photo crop step: drag to reposition, slider to zoom, saved as a small 256 px square.
const CROP = 240;
function PhotoCropper({ src, onDone, onCancel }) {
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef(null);
  useEffect(() => {
    const i = new Image();
    i.onload = () => {
      const sc = CROP / Math.min(i.width, i.height);
      setImg(i); setZoom(1); setPos({ x: (CROP - i.width * sc) / 2, y: (CROP - i.height * sc) / 2 });
    };
    i.src = src;
  }, [src]);
  if (!img) return null;
  const scaleFor = (z) => (CROP / Math.min(img.width, img.height)) * z;
  const scale = scaleFor(zoom);
  const clamp = (p, sc) => ({
    x: Math.min(0, Math.max(CROP - img.width * sc, p.x)),
    y: Math.min(0, Math.max(CROP - img.height * sc, p.y)),
  });
  function changeZoom(z) {   // zoom around the centre of the circle
    const cx = (CROP / 2 - pos.x) / scale, cy = (CROP / 2 - pos.y) / scale, ns = scaleFor(z);
    setZoom(z); setPos(clamp({ x: CROP / 2 - cx * ns, y: CROP / 2 - cy * ns }, ns));
  }
  function save() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    c.getContext("2d").drawImage(img, -pos.x / scale, -pos.y / scale, CROP / scale, CROP / scale, 0, 0, 256, 256);
    onDone(c.toDataURL("image/jpeg", 0.85));
  }
  return (
    <div className="panel cropper">
      <h3 style={{ marginTop: 0 }}>Adjust Your Photo</h3>
      <div className="crop-frame" style={{ width: CROP, height: CROP }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, start: pos }; }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const d = drag.current;
          setPos(clamp({ x: d.start.x + e.clientX - d.x, y: d.start.y + e.clientY - d.y }, scale));
        }}
        onPointerUp={() => { drag.current = null; }}>
        <img src={src} alt="" draggable={false}
          style={{ width: img.width * scale, height: img.height * scale, transform: `translate(${pos.x}px, ${pos.y}px)` }} />
      </div>
      <label className="row zoom">Zoom
        <input type="range" min="1" max="3" step="0.01" value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} />
      </label>
      <p className="stat">Drag the photo to reposition it.</p>
      <div className="row">
        <button type="button" className="primary" onClick={save}>Use Photo</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
const readFile = (file) => new Promise((resolve, reject) => {
  if (!file.type.startsWith("image/")) { reject(new Error("That file isn't an image.")); return; }
  const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file);
});
const yes = (v) => (v ? "Yes" : "No");

// ---------------------------------------------------------------- app shell
// Each page has its own address (#/discover, #/posting/12, ...) so the browser's back and forward buttons work.
const OPEN_PAGES = ["home", "account"];
const SCROLL_MEMORY = {};
const entryKey = () => `${(window.history.state && window.history.state.crewcallDepth) || 0}|${window.location.hash.replace(/^#\/?/, "") || "home"}`;
let CURRENT_KEY = "", SCROLL_SAVED = false;      // page -> window scroll, restored on Back
const pageFromHash = () => window.location.hash.replace(/^#\/?/, "") || "home";
// Each history entry is stamped with how many CrewCall pages came before it, so Back knows whether there is somewhere to return to.
const historyDepth = () => (window.history.state && window.history.state.crewcallDepth) || 0;
let LAST_DEPTH = historyDepth(), REPLACING = false, FROM_NAV = false;   // FROM_NAV: this page was opened from the top bar

// "← Back" on every page: returns to where you came from, or to Home if you opened this page directly.
function BackRow() {
  const go = useContext(Nav);
  const back = () => { if (historyDepth() > 0) window.history.back(); else go("home"); };
  return <p className="back-row"><button type="button" className="ghost" onClick={back}>← Back</button></p>;
}

export default function App() {
  const [page, setPage] = useState(pageFromHash);
  const [, setHistTick] = useState(0);
  const [tab, pageArg] = page.split("/");
  const setTab = (t, replace) => {
    if (pageFromHash() === t) return;
    if (!SCROLL_SAVED) { SCROLL_MEMORY[CURRENT_KEY] = window.scrollY; SCROLL_SAVED = true; }   // before the new page renders
    if (replace) { REPLACING = true; window.location.replace(`#/${t}`); } else window.location.hash = `/${t}`;
    setPage(t);
  };
  useEffect(() => {
    // Back/forward returns to the same spot on the page you left (pages load their data after a moment,
    // so keep trying until the page is tall enough). A page opened fresh starts at the top.
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    CURRENT_KEY = entryKey();
    let restoreTimer = null;
    const onHash = () => {
      if (!SCROLL_SAVED) SCROLL_MEMORY[CURRENT_KEY] = window.scrollY;   // (in-app links save it before the page changes)
      SCROLL_SAVED = false;
      const current = pageFromHash();
      const fromHistory = !!(window.history.state && "crewcallDepth" in window.history.state);
      if (fromHistory) LAST_DEPTH = historyDepth();
      else { if (!REPLACING) LAST_DEPTH += 1; window.history.replaceState({ ...(window.history.state || {}), crewcallDepth: LAST_DEPTH, crewcallNav: FROM_NAV }, ""); }
      REPLACING = false; FROM_NAV = false;
      CURRENT_KEY = entryKey();
      setHistTick((n) => n + 1);   // re-render once this entry is stamped, so Back shows or hides correctly
      setPage(current); setMenu(false); setBurger(false);
      const y = fromHistory ? SCROLL_MEMORY[CURRENT_KEY] || 0 : 0;
      clearInterval(restoreTimer);
      let tries = 0;
      window.scrollTo(0, y);
      if (y > 0) restoreTimer = setInterval(() => {
        tries += 1;
        window.scrollTo(0, y);
        if (Math.abs(window.scrollY - y) < 2 || tries > 40) clearInterval(restoreTimer);
      }, 50);
    };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); clearInterval(restoreTimer); };
  }, []);
  const [presetRole, setPresetRole] = useState("");
  const [email, setEmail] = useState(localStorage.getItem("email") || "");
  const [user, setUser] = useState({});
  const [loaded, setLoaded] = useState(!email);

  useEffect(() => {
    if (!email) return;
    api(`/api/me?email=${encodeURIComponent(email)}`).then(setUser).catch(() => setUser({})).finally(() => setLoaded(true));
  }, [email]);

  const onboarded = !!(user.email_verified && user.display_name && user.has_crew_profile);
  const [want, setWant] = useState(null);
  // LinkedIn-style gate: the landing page is open, everything else asks you to sign up first.
  const [signupFor, setSignupFor] = useState(null);   // the sign-up pop-up, and what the visitor was trying to do
  const go = (t) => {
    if (OPEN_PAGES.includes(t.split("/")[0]) || onboarded) { setTab(t); return; }
    setWant(t);
    if (user.email_verified) setTab("account");   // signed up but profile unfinished: straight to the profile step
    else setSignupFor(t);
  };
  useEffect(() => {   // landing on a members-only address (a link, or the back button after logging out)
    if (loaded && !onboarded && !OPEN_PAGES.includes(tab)) { setWant(page); setTab("account", true); }
  }, [loaded, onboarded, page]);
  useEffect(() => {
    if (onboarded && want) { setTab(want, true); setWant(null); }
  }, [onboarded, want]);
  const canSee = (t) => tab === t && (onboarded || OPEN_PAGES.includes(t));
  function logOut() {
    localStorage.removeItem("email"); setEmail(""); setUser({}); setTab("home");
  }

  function signedIn(u) {
    localStorage.setItem("email", u.email);
    setEmail(u.email);
    setUser(u);
  }
  function verifiedFromPopup(u) {   // returning members go straight to what they clicked; new ones build a profile first
    signedIn(u); setSignupFor(null);
    if (!(u.display_name && u.has_crew_profile)) setTab("account");
  }

  const [menu, setMenu] = useState(false);   // which dropdown is open: "postings" | "apps" | "me"
  const [burger, setBurger] = useState(false);   // the folded nav on narrow screens
  const navGo = (t) => { setMenu(false); setBurger(false); FROM_NAV = pageFromHash() !== t; go(t); };
  useEffect(() => {
    if (!menu && !burger) return;
    const close = () => { setMenu(false); setBurger(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu, burger]);
  const [unread, setUnread] = useState(0);
  useEffect(() => {   // unread count for the menu; refreshed when you change tabs
    if (!onboarded) return;
    api(`/api/dms?email=${encodeURIComponent(user.email)}`).then((l) => setUnread(l.reduce((n, c) => n + Number(c.unread), 0)));
  }, [onboarded, user.email, tab]);
  const [notifNew, setNotifNew] = useState(0);
  useEffect(() => {   // notifications newer than the last time you opened the Notifications page
    if (!onboarded) return;
    if (tab === "notifications") { setNotifNew(0); return; }
    api(`/api/notifications?email=${encodeURIComponent(user.email)}`).then((l) => {
      const seen = localStorage.getItem(seenKey(user.email)) || "";   // read after the fetch, so a visit in between counts
      setNotifNew(l.filter((n) => n.at > seen).length);
    });
  }, [onboarded, user.email, tab]);
  const [dmTarget, setDmTarget] = useState(null);
  const startDM = (t) => { setDmTarget(t); go("messages"); };
  const [q, setQ] = useState("");
  const runSearch = (e) => { e.preventDefault(); go(q.trim() ? `search/${encodeURIComponent(q.trim())}` : "search"); };

  return (
    <>
      <header>
        <button type="button" className="brand" onClick={() => go("home")} aria-label="CrewCall home"><Logo /></button>
        <form className="searchbar" role="search" onSubmit={runSearch}>
          <NavIcon name="search" />
          <input type="search" placeholder="Search crew calls" aria-label="Search crew calls" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <button type="button" className="burger" aria-label="Menu" aria-expanded={burger} onClick={(e) => { e.stopPropagation(); setBurger(!burger); setMenu(false); }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          {unread + notifNew > 0 && <span className="badge-num">{unread + notifNew > 9 ? "9+" : unread + notifNew}</span>}
        </button>
        <nav className={`topnav${burger ? " open" : ""}`} onClick={(e) => e.stopPropagation()}>
          {user.email ? (<>
            <NavDrop id="postings" label="Postings" open={menu} setOpen={setMenu} active={tab === "mine" || tab === "post"}>
              <NavPostings user={user} go={(t) => { navGo(t); }} />
            </NavDrop>
            <NavDrop id="apps" label="Applications" open={menu} setOpen={setMenu} active={tab === "apps"}>
              <NavApplications user={user} go={(t) => { navGo(t); }} />
            </NavDrop>
            <button className={tab === "messages" ? "active" : ""} onClick={() => { setDmTarget(null); navGo("messages"); }}>
              Messaging{unread > 0 && <span className="count">{unread}</span>}</button>
            <button className={tab === "notifications" ? "active" : ""} onClick={() => navGo("notifications")}>
              Notifications{notifNew > 0 && <span className="count">{notifNew}</span>}</button>
            <span className="nav-ctas">
              <button className={`outline nav-find${tab === "discover" ? " on" : ""}`} onClick={() => navGo("discover")}>Find a Role</button>
              <button className="primary nav-post" onClick={() => navGo("post")}>Post a Role</button>
            </span>
            <NavDrop id="me" label={<><Avatar src={user.photo} size={26} /><span className="me-name">Me</span></>} open={menu} setOpen={setMenu} active={tab === "account"} right>
              <div className="drop-links">
                <button onClick={() => { navGo("account"); }}>My Profile</button>
                <button onClick={() => { setMenu(false); setBurger(false); logOut(); }}>Log Out</button>
              </div>
            </NavDrop>
          </>) : (<>
            <button className={`nav-login${page === "account/login" ? " active" : ""}`} onClick={() => navGo("account/login")}>Log In</button>
            <button className={page === "account" ? "active" : ""} onClick={() => navGo("account")}>Sign Up</button>
            <span className="nav-ctas">
              <button className={`outline nav-find${tab === "discover" ? " on" : ""}`} onClick={() => navGo("discover")}>Find a Role</button>
              <button className="primary nav-post" onClick={() => navGo("post")}>Post a Role</button>
            </span>
          </>)}
        </nav>
      </header>
      {signupFor && <SignupModal want={signupFor} onUser={verifiedFromPopup} onClose={() => { setSignupFor(null); setWant(null); }} />}
      {canSee("home") && <Landing signedIn={!!user.email} signUp={() => go("account")} logIn={() => go("account/login")} go={go} pickRole={(r) => { setPresetRole(r); go("post"); }} />}
      <DM.Provider value={startDM}><Nav.Provider value={go}>
      <main>
        {onboarded && (tab === "posting" || tab === "person" || (tab === "messages" && dmTarget)
          || (tab === "account" && historyDepth() > 0 && !(window.history.state || {}).crewcallNav)) && <BackRow />}
        {canSee("account") && <Profile key={pageArg || "signup"} user={user} onUser={signedIn} go={go} want={want && want.split("/")[0]} loginMode={pageArg === "login"} />}
        {canSee("post") && <PostRole key={presetRole} presetRole={presetRole} user={user} onUser={signedIn} goAccount={() => go("account")} />}
        {canSee("discover") && <Discover user={user} />}
        {canSee("search") && <Search key={pageArg || ""} user={user} initial={pageArg ? decodeURIComponent(pageArg) : ""} />}
        {canSee("notifications") && <Notifications user={user} onSeen={() => setNotifNew(0)} />}
        {canSee("mine") && <MyPostings user={user} />}
        {canSee("apps") && <MyApplications user={user} />}
        {canSee("posting") && <PostingPage key={pageArg} id={Number(pageArg)} user={user} />}
        {canSee("person") && <PersonPage key={pageArg} id={decodeURIComponent(pageArg || "")} user={user} />}
        {canSee("messages") && <Messages key={dmTarget ? dmTarget.email : "all"} user={user} target={dmTarget}
          onRead={(l) => setUnread(l.reduce((n, c) => n + Number(c.unread), 0))} />}
      </main>
      </Nav.Provider></DM.Provider>
    </>
  );
}

// ---------------------------------------------------------------- landing page (index of the crew ecosystem)
const WANT_LABEL = { post: "post a role", discover: "see open crew calls", search: "search crew calls", mine: "see your postings",
  apps: "see your applications", messages: "message crew", posting: "see this crew call" };

// Pop-up when a visitor clicks something members-only. Verify the NYU email here, then carry on.
function SignupModal({ want, onUser, onClose }) {
  const what = WANT_LABEL[want.split("/")[0]] || "continue";
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal signup-modal signup-split" role="dialog" aria-modal="true" aria-labelledby="signup-title" onClick={(e) => e.stopPropagation()}>
        <div className="signup-photo" aria-hidden="true" />
        <div className="signup-body">
        <div className="modal-head">
          <h2 id="signup-title">Sign up to {what}</h2>
          <button className="ghost" onClick={onClose}>Not Now</button>
        </div>
        <p className="hint">CrewCall is free for NYU students. Already a member? Use the same NYU email to log in. (Demo: the code is shown here instead of emailed.)</p>
        <EmailStep user={{}} onUser={onUser} compact />
        </div>
      </div>
    </div>
  );
}

// Once a visitor scrolls past the banner, a slim bar at the bottom keeps sign-up in reach.
function SignupNudge({ onSignUp }) {
  const [show, setShow] = useState(false);
  const [closed, setClosed] = useState(sessionStorage.getItem("nudgeClosed") === "1");
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 420);
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show || closed) return null;
  return (
    <div className="nudge" role="region" aria-label="Sign up">
      <span><b>Find crew or your next set.</b> Join with your NYU email in about a minute.</span>
      <button className="primary" onClick={onSignUp}>Sign Up</button>
      <button className="nudge-x" aria-label="Dismiss" onClick={() => { sessionStorage.setItem("nudgeClosed", "1"); setClosed(true); }}>×</button>
    </div>
  );
}

const HOME_ICONS = {
  send: <><path d="M21 3 10 14" /><path d="M21 3 14.5 21l-4.5-7-7-4.5L21 3z" /></>,
  me: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.8 7-5.8s6.2 2.2 7 5.8" /></>,
  track: <><rect x="4" y="3.5" width="16" height="17" rx="2" /><path d="m8 9 1.5 1.5L12 8M8 15l1.5 1.5L12 14M14.5 9.5H16M14.5 15.5H16" /></>,
  post: <><path d="M3.5 10h17v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V10z" /><path d="M3.3 10 2.8 6.6a1 1 0 0 1 .8-1.1l14.8-2.4a1 1 0 0 1 1.2.8l.5 3.1L3.3 10z" /><path d="m8 4.6 2.3 3.6M13 3.8l2.3 3.6" /></>,
  find: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /><path d="M8 10.5h5M10.5 8v5" /></>,
  top: <><path d="M7 4h10v4a5 5 0 0 1-10 0V4z" /><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5" /><path d="M12 13v4M8.5 20h7M10 17h4" /></>,
  crew: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" /><circle cx="16.5" cy="9.5" r="2.4" /><path d="M15.5 14.4c2.4-.2 4.3 1.3 5 4.1" /></>,
  safety: <><path d="M12 3 5 6v5.5c0 4.4 3 8.2 7 9.5 4-1.3 7-5.1 7-9.5V6l-7-3z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  reel: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="7.8" r="1.6" /><circle cx="12" cy="16.2" r="1.6" /><circle cx="7.8" cy="12" r="1.6" /><circle cx="16.2" cy="12" r="1.6" /></>,
};
const HomeIcon = ({ name }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{HOME_ICONS[name]}</svg>
);

function Landing({ go, pickRole, signedIn, signUp, logIn }) {
  const [side, setSide] = useState("prod");   // How It Works: productions or crew
  const [st, setSt] = useState(null);
  useEffect(() => { api("/api/stats").then(setSt).catch(() => setSt(null)); }, []);
  return (
    <div className="landing">
      <section className="hero hero-photo" aria-label="Students filming on an NYU studio set">
        <div className="hero-inner hero-photo-inner">
          <div className="hero-copy">
          <h1>Find Your Crew.<br />Find Your Call.</h1>
          <p className="lede">CrewCall helps NYU film students find crew for their shoots and land roles on set, built by students, for students.</p>
          {signedIn ? (
            <div className="row">
              <button className="cta-quiet" onClick={() => go("discover")}>Find a Role</button>
              <button className="cta" onClick={() => go("post")}>Post a Role</button>
            </div>
          ) : (
            <>
              <div className="row">
                <button className="cta-quiet" onClick={() => go("discover")}>Find a Role</button>
                <button className="cta-quiet" onClick={() => go("post")}>Post a Role</button>
              </div>
              <div className="row hero-signup">
                <button className="cta" onClick={signUp}>Sign Up With Your NYU Email</button>
              </div>
              <p className="hero-note">Already a member? <button className="link" onClick={logIn}>Log in</button></p>
            </>
          )}
          </div>
        </div>
      </section>
      {!signedIn && <SignupNudge onSignUp={signUp} />}

      <section className="band band-warm">
        <div className="band-inner">
          <p className="kicker">The Process</p>
          <h2 className="section-title">How It Works</h2>
          <div className="find-tabs how-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={side === "prod"} className={side === "prod" ? "on" : ""} onClick={() => setSide("prod")}>For Productions</button>
            <button type="button" role="tab" aria-selected={side === "crew"} className={side === "crew" ? "on" : ""} onClick={() => setSide("crew")}>For Crew</button>
          </div>
          {side === "prod" ? (
          <div key="prod" className="trio trio-icons">
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="post" /></span><span className="num">1</span><h3>Post a Role</h3><p>Tell us the role, dates, pay and what you need.</p></div>
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="top" /></span><span className="num">2</span><h3>Get Your Top 10</h3><p>We find who fits and rank them on likely performance.</p></div>
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="send" /></span><span className="num">3</span><h3>Send Role Requests</h3><p>Invite the people you want straight from their profile.</p></div>
          </div>
          ) : (
          <div key="crew" className="trio trio-icons">
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="me" /></span><span className="num">1</span><h3>Build Your Profile</h3><p>Add the roles you want, your availability and experience.</p></div>
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="find" /></span><span className="num">2</span><h3>Get Matched to Roles</h3><p>Find a Role shows crew calls that match the roles you picked.</p></div>
            <div><span className="step-ico" aria-hidden="true"><HomeIcon name="track" /></span><span className="num">3</span><h3>Track Your Applications</h3><p>Apply in a click and watch it go from sent to booked.</p></div>
          </div>
          )}
        </div>
      </section>

      <section className="band band-dir">
        <div className="band-inner">
          <p className="kicker">The Directory</p>
          <h2 className="section-title">The CrewCall Directory</h2>
          <div className="stats stats-dir stats-fun">
            <div><span className="stat-ico" aria-hidden="true"><HomeIcon name="crew" /></span><b>{st ? st.people : "—"}</b><span>crew in the directory</span></div>
            <div><span className="stat-ico" aria-hidden="true"><HomeIcon name="safety" /></span><b>{st ? st.safety_trained : "—"}</b><span>safety-trained (FMTV-UT 101)</span></div>
            <div><span className="stat-ico" aria-hidden="true"><HomeIcon name="reel" /></span><b>{st ? st.with_portfolio : "—"}</b><span>with a portfolio or reel</span></div>
          </div>
          <p className="kicker roles-kicker">In Demand</p>
          <h2 className="section-title roles-title">Roles With the Most Available Crew</h2>
          <p className="section-sub">How many crew in the directory are interested in each role.</p>
          <div className="bento">
            {(st ? st.roles : []).map((r, i) => (
              <button key={r.role} className={`tile t${i % 4}`} onClick={() => pickRole(r.role)}
                style={{ "--pct": `${Math.round(100 * r.people / Math.max(1, st.roles[0].people))}%` }}>
                <span className="tile-rank">{String(i + 1).padStart(2, "0")}</span>
                <span className="tile-role">{r.role}</span>
                <span className="tile-count"><b>{r.people}</b> crew interested</span>
                <span className="tile-bar" aria-hidden="true"><span /></span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="band closing">
        <figure className="closing-inner">
          <img className="closing-photo" src="/photos/scorsese-portrait.jpg" alt="Martin Scorsese" width="900" height="938" />
          <div className="closing-text">
            <blockquote>“Every single person on your set plays a role in making your film. You absolutely need them, and you should trust their expertise.”</blockquote>
            <figcaption>Martin Scorsese<span>American director, NYU Tisch alum</span></figcaption>
          </div>
        </figure>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- 1 + 3: sign up -> one profile for everyone
const GRAD_YEARS = [2026, 2027, 2028, 2029, 2030];
// Same position list as the UGFTV crew sign-up form.
const POSITIONS = ["Production Assistant", "2nd Camera Assistant", "1st Camera Assistant", "2nd Assistant Director",
  "Assistant Director", "Script Supervisor", "Art Assistant", "Grip", "Key Grip", "Gaffer", "Editor",
  "Director of Photography", "Producer", "UPM / Line Producer", "Production Designer",
  "Art Director", "VFX / Colorist", "Sound Mixer", "Boom Operator", "Hair and Makeup", "Costume Designer",
  "BTS Photo", "Music Composer", "Driver", "Open to anything"];
const BANNERS = Array.from({ length: 16 }, (_, i) => `${i + 1}.jpg`);
const bannerUrl = (b) => (BANNERS.includes(b) ? `/banners/${b}` : null);
const bannerFor = (saved, key) => {
  if (BANNERS.includes(saved)) return `/banners/${saved}`;
  let h = 0;
  for (const ch of key || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `/banners/${BANNERS[h % BANNERS.length]}`;
};

const EMPTY_PROFILE = { photo: "", headline: "", roles_wanted: "", bio: "", experiences: [], skills: "", gear: "", social: "", has_license: false, safety_status: "",
  portfolio_url: "", contact_link: "", min_rate: 0, availability: "", max_daily_hours: "", available_days: "", work_locations: "" };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Profile({ user, onUser, go, want, loginMode }) {
  const [login, setLogin] = useState(!!loginMode);   // "Log in" opens the email step without the sign-up steps
  const [editing, setEditing] = useState(null);   // { section, exp } while a section's edit pop-up is open
  const [saved, setSaved] = useState(0);          // bump to reload the profile after a save
  const step = !user.email_verified ? "email" : (!user.display_name || !user.has_crew_profile) ? "profile" : "done";
  if (step === "done") return (
    <>
      <ProfileSummary key={saved} user={user} onEdit={(section, exp) => setEditing({ section, exp })} go={go} />
      {editing && <SectionEditModal user={user} section={editing.section} exp={editing.exp} onClose={() => { setEditing(null); setSaved(saved + 1); }}
        onUser={(u) => { if (u) onUser(u); setEditing(null); setSaved(saved + 1); }} />}
    </>
  );
  const idx = { email: 0, profile: 1, done: 2 }[step];
  return (
    <>
      {want && <p className="gate">{user.email_verified ? "Almost there. Finish your profile to" : "Sign up first to"} {{ post: "post a role", discover: "discover crew calls", search: "search crew calls", mine: "see your postings", messages: "see your messages" }[want] || "continue"}.{!user.email_verified && " Already have an account? Use the same NYU email to log in."}</p>}
      {!(step === "email" && login) && (
        <ol className="steps">
          {["NYU Email", "Your Profile", "Discover or Post Roles"].map((label, i) => (
            <li key={label} className={i < idx ? "done" : i === idx ? "now" : ""}><span>{i < idx ? "✓" : i + 1}</span>{label}</li>
          ))}
        </ol>
      )}
      {step === "email" && <EmailStep user={user} onUser={onUser} login={login} setLogin={setLogin} />}
      {step === "profile" && <ProfileStep user={user} onUser={onUser} />}
    </>
  );
}

function useRun() {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  async function run(fn, ok) {
    setErr(""); setMsg("");
    try { await fn(); if (ok) setMsg(ok); } catch (e) { setErr(e.message); }
  }
  const notes = <>{msg && <p className="success">{msg}</p>}{err && <p className="error">{err}</p>}</>;
  return [run, notes];
}

function EmailStep({ user, onUser, compact, login, setLogin }) {
  const [email, setEmail] = useState(user.email || "");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [run, notes] = useRun();
  return (
    <div className={compact ? "" : "card"}>
      {!compact && <h2>{login ? "Log In With Your NYU Email" : "Sign Up With Your NYU Email"}</h2>}
      {!compact && <p className="hint">{login ? "Welcome back. " : "CrewCall is only for NYU students. "}Demo: the code is shown here instead of emailed.</p>}
      <div className="row">
        <input autoFocus={compact} placeholder="netid@nyu.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="primary" onClick={() => run(async () => {
          const r = await api("/api/verify/start", { email });
          setDemoCode(r.demo_code);
        })}>Send Code</button>
      </div>
      {demoCode && (
        <div className="row" style={{ marginTop: 12 }}>
          <span className="stat">Demo code: <b>{demoCode}</b></span>
          <input placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="primary" onClick={() => run(async () => onUser(await api("/api/verify/confirm", { email, code })))}>Verify</button>
        </div>
      )}
      {notes}
      {!compact && setLogin && <p className="stat switch-auth">{login ? "New to CrewCall? " : "Already a member? "}
        <button type="button" className="link" onClick={() => setLogin(!login)}>{login ? "Sign up" : "Log in"}</button></p>}
    </div>
  );
}

// Roles grouped by department, head of department first, then down the ladder.
const DEPARTMENTS = [
  ["Producing", ["Producer", "UPM / Line Producer", "Production Assistant"]],
  ["Directing", ["Assistant Director", "2nd Assistant Director", "Script Supervisor"]],
  ["Camera", ["Director of Photography", "1st Camera Assistant", "2nd Camera Assistant"]],
  ["Grip & Electric", ["Gaffer", "Key Grip", "Grip"]],
  ["Art & Looks", ["Production Designer", "Art Director", "Art Assistant", "Hair and Makeup", "Costume Designer"]],
  ["Sound & Music", ["Sound Mixer", "Boom Operator", "Music Composer"]],
  ["Post-Production", ["Editor", "VFX / Colorist"]],
];
const OPEN_TO_ANYTHING = "Open to anything";
const OTHER_ROLES = ["Driver", "BTS Photo"];   // listed in the Other box, above the free-text field
const PICKER_ROLES = new Set([...DEPARTMENTS.flatMap(([, r]) => r), ...OTHER_ROLES, OPEN_TO_ANYTHING]);
const HEAD_ROLES = new Set(["Producer", "Assistant Director", "Director of Photography", "Gaffer", "Production Designer", "Sound Mixer", "Editor"]);

// "Other (write your own)": free text the ranker matches by similar words. Shows what it counts as.
function OtherRoleBox({ value, onChange, picked, onToggle }) {
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    if (!value.trim()) { setCounts(null); return; }
    const t = setTimeout(() => fetch(`/api/role-match?text=${encodeURIComponent(value)}`)
      .then((r) => (r.ok ? r.json() : null)).then((d) => setCounts(d ? d.roles : null)).catch(() => setCounts(null)), 350);
    return () => clearTimeout(t);
  }, [value]);
  return (
    <fieldset className={`dept other-dept ${value.trim() || OTHER_ROLES.some((r) => picked.includes(r)) ? "has" : ""}`}>
      <legend>Other</legend>
      {OTHER_ROLES.map((r) => (
        <label key={r} className={`dept-role ${picked.includes(r) ? "on" : ""}`}>
          <input type="checkbox" checked={picked.includes(r)} onChange={() => onToggle(r)} /><span>{r}</span>
        </label>
      ))}
      {onChange && <input aria-label="Other roles" placeholder="e.g. assistant positions, lighting" value={value} onChange={(e) => onChange(e.target.value)} />}
      {counts && <span className="stat">{counts.length ? <>Counts as: {counts.join(", ")}</> : "No matching crew role yet."}</span>}
    </fieldset>
  );
}

function RolePicker({ picked, onToggle, onOther, otherValue, openToAnything = true }) {
  const other = otherValue ?? picked.filter((r) => !PICKER_ROLES.has(r)).join("; ");
  return (
    <>
      <div className="dept-grid">
        {DEPARTMENTS.map(([dept, roles]) => {
          const n = roles.filter((r) => picked.includes(r)).length;
          return (
            <fieldset key={dept} className={`dept ${n ? "has" : ""}`}>
              <legend>{dept}{n > 0 && <span className="dept-n">{n}</span>}</legend>
              {roles.map((r) => (
                <label key={r} className={`dept-role ${picked.includes(r) ? "on" : ""}`}>
                  <input type="checkbox" checked={picked.includes(r)} onChange={() => onToggle(r)} />
                  <span>{r}</span>{HEAD_ROLES.has(r) && <span className="dept-head">Head</span>}
                </label>
              ))}
            </fieldset>
          );
        })}
        <OtherRoleBox value={other} onChange={onOther} picked={picked} onToggle={onToggle} />
      </div>
      {openToAnything && <div className="picker-bottom">
        <button type="button" className={`chip ${picked.includes(OPEN_TO_ANYTHING) ? "on" : ""}`} onClick={() => onToggle(OPEN_TO_ANYTHING)}>{OPEN_TO_ANYTHING}</button>
      </div>}
    </>
  );
}

const SECTION_TITLES = { license: "Edit Driver's License", basics: "Edit Intro", roles: "Edit Interested Roles", experience: "Edit Experience", work: "Edit Work Details",
  skills: "Edit Skills", gear: "Edit Gear Owned", portfolio: "Edit Portfolio & Socials" };

// A list of short items (skills, gear): type one and press Enter to add it, × to take it off.
// "focus pulling" -> "Focus Pulling"; words already capitalized (FX3, DaVinci) stay as typed.
const titleCase = (t) => t.replace(/(^|[\s/-])([a-z])/g, (m, a, c) => a + c.toUpperCase());

function TagInput({ value, onChange, placeholder, label, fix = (v) => v }) {
  const items = (value || "").split(/,\s*/).filter(Boolean);
  const [t, setT] = useState("");
  const add = () => {
    const v = fix(t.trim().replace(/,/g, " ").replace(/\s+/g, " "));
    if (v && !items.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...items.map(fix), v].join(", "));
    setT("");
  };
  return (
    <div className="tag-input">
      <div className="row" style={{ gap: 8 }}>
        <input aria-label={label} placeholder={placeholder} value={t} onChange={(e) => setT(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} />
        <button type="button" className="ghost" onClick={add} disabled={!t.trim()}>Add</button>
      </div>
      {items.length > 0 && <div className="chips" style={{ marginTop: 10 }}>
        {items.map((k) => <span key={k} className="chip on tag">{k}
          <button type="button" aria-label={`Remove ${k}`} onClick={() => onChange(items.filter((x) => x !== k).join(", "))}>×</button></span>)}
      </div>}
    </div>
  );
}

// Edit one section of your profile in a pop-up, LinkedIn-style.
function SectionEditModal({ user, section, exp, onClose, onUser }) {
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2 id="edit-title">{SECTION_TITLES[section]}</h2>
          <button type="button" className="x-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <ProfileStep user={user} only={section} exp={exp} onUser={onUser} onCancel={onClose} />
      </div>
    </div>
  );
}

// Sign-up shows every section on one page, in the same order as the profile; editing later shows one section.
// Sign-up wizard: one screen per profile tab (Intro, About, Experience, Skills & Equipment). (The same fields open one at a time in the profile's edit pop-ups.)
const PROFILE_STEPS = [
  { title: "Intro", parts: ["basics"] },
  { title: "About", parts: ["roles", "work"] },
  { title: "Experience", parts: ["experience"] },
  { title: "Skills & Equipment", parts: ["skills", "license", "gear", "portfolio"] },
];

function ProfileStep({ user, onUser, only, exp, onCancel }) {
  const [wiz, setWiz] = useState(0);
  const show = (t) => (only ? only === t : PROFILE_STEPS[wiz].parts.includes(t));
  const heading = (t) => !only && PROFILE_STEPS[wiz].parts.length > 1 && <h3 className="wiz-sub">{t}</h3>;
  const [a, setA] = useState({ display_name: user.display_name || "", phone: user.phone || "", grad_year: user.grad_year || "" });
  const [p, setP] = useState(EMPTY_PROFILE);
  const [run, notes] = useRun();
  useEffect(() => {
    api(`/api/profile?email=${encodeURIComponent(user.email)}`)
      .then((r) => r.email && setP({ ...EMPTY_PROFILE, ...r, min_rate: Number(r.min_rate) }));
  }, [user.email]);
  const set = (k, v) => setP({ ...p, [k]: v });
  const [cropSrc, setCropSrc] = useState(null);
  const [photoErr, setPhotoErr] = useState("");
  const picked = p.roles_wanted ? p.roles_wanted.replace("Costume Designer / Wardrobe", "Costume Designer").replace("Photo / BTS", "BTS Photo").split(", ").filter(Boolean) : [];
  const toggleRole = (r) => set("roles_wanted", (picked.includes(r) ? picked.filter((x) => x !== r) : [...picked, r]).join(", "));
  async function saveAll(profile, stayOpen) {
    await api("/api/account", { email: user.email, ...a });
    await api("/api/profile", { email: user.email, display_name: a.display_name, ...profile });
    if (!stayOpen) onUser(await api(`/api/me?email=${encodeURIComponent(user.email)}`));
  }
  return (
    <div className={only ? "" : "card"}>
      {!only && <>
        <p className="wiz-count">Step {wiz + 1} of {PROFILE_STEPS.length}</p>
        <h2 className="wiz-title">{PROFILE_STEPS[wiz].title}</h2>
        <div className="wiz-bar" aria-hidden="true">{PROFILE_STEPS.map((x, i) => <span key={x.title} className={i <= wiz ? "on" : ""} />)}</div>
      </>}
      {show("basics") && (<>
      {heading("About You")}
      <div className="row photo-row">
        <Avatar src={p.photo} size={88} />
        <label className="ghost upload">{p.photo ? "Change Photo" : "Add a Photo"}
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files[0]; e.target.value = "";
            setPhotoErr("");
            if (f) { try { setCropSrc(await readFile(f)); } catch (x) { setPhotoErr(x.message); } }
          }} />
        </label>
        {p.photo && !cropSrc && <button type="button" className="ghost" onClick={() => setCropSrc(p.photo)}>Adjust</button>}
        {p.photo && <button type="button" className="ghost" onClick={() => set("photo", "")}>Remove</button>}
      </div>
      {photoErr && <p className="error">{photoErr}</p>}
      {cropSrc && <PhotoCropper src={cropSrc} onCancel={() => setCropSrc(null)} onDone={(d) => { set("photo", d); setCropSrc(null); }} />}
      <div className="grid2" style={{ marginTop: 16 }}>
        <label className="f">Name<input value={a.display_name} onChange={(e) => setA({ ...a, display_name: e.target.value })} /></label>
        <label className="f">Graduation Year
          <select value={a.grad_year} onChange={(e) => setA({ ...a, grad_year: e.target.value })}>
            <option value="">Pick one</option>{GRAD_YEARS.map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <div className="f" style={{ marginTop: 16 }}>Cover Photo
        <div className="banner-pick" role="radiogroup" aria-label="Cover photo">
          {BANNERS.map((b) => (
            <button key={b} type="button" role="radio" aria-checked={p.banner === b} className={p.banner === b ? "on" : ""}
              style={{ backgroundImage: `url(/banners/thumbs/${b})` }} onClick={() => set("banner", b)} aria-label={`Cover photo ${b.split(".")[0]}`} />
          ))}
        </div>
      </div>
      <label className="f" style={{ marginTop: 16 }}>Headline
        <input maxLength={220} placeholder="e.g. Producer & Script Supervisor · NYU Tisch '26" value={p.headline || ""} onChange={(e) => set("headline", e.target.value)} />
      </label>
      <div className="grid2" style={{ marginTop: 16 }}>
        <label className="f">NYU Email<input value={user.email} disabled /></label>
        <label className="f">Phone (Optional)<input type="tel" placeholder="(212) 555-0123" value={a.phone} onChange={(e) => setA({ ...a, phone: e.target.value })} /></label>
      </div>
      </>)}
      {show("roles") && (<>
      {heading("Interested Roles")}
      <RolePicker picked={picked} onToggle={toggleRole}
        onOther={(text) => set("roles_wanted", [...picked.filter((r) => PICKER_ROLES.has(r)), text.replace(/,/g, ";")].filter((x) => x.trim()).join(", "))} />
      </>)}
      {show("experience") && (<>
      {heading("Set Experience")}
      <ExperienceEditor list={p.experiences || []} start={exp} onCancel={onCancel} onChange={(l) => {
        set("experiences", l);
        // In the pop-up each credit saves right away; opened on one credit, saving it also closes the pop-up.
        if (only) run(async () => { await saveAll({ ...p, experiences: l }, true); if (exp != null) onUser(null); });
      }} />
      </>)}
      {show("work") && (<>
      {heading("Work Details")}
      <div className="grid2">
        <label className="f">FMTV-UT 101 Production Safety & Set Protocol
          <select value={p.safety_status} onChange={(e) => set("safety_status", e.target.value)}>
            <option value="">Pick one</option>{["Completed", "In progress", "Not completed"].map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
        <label className="f">Minimum Day Rate ($, 0 = Will Work Unpaid)<NumInput value={p.min_rate} onChange={(v) => set("min_rate", v)} /></label>
        <div className="f">General Availability
          <div className="chips" style={{ marginTop: 6 }}>
            {WEEKDAYS.map((d) => {
              const days = (p.available_days || "").split(";").filter(Boolean);
              const on = days.includes(d);
              return <button type="button" key={d} className={`chip ${on ? "on" : ""}`}
                onClick={() => set("available_days", WEEKDAYS.filter((x) => (x === d ? !on : days.includes(x))).join(";"))}>{d}</button>;
            })}
          </div>
          <input aria-label="Availability notes" style={{ marginTop: 10 }} placeholder="Notes, e.g. free most of March" value={p.availability} onChange={(e) => set("availability", e.target.value)} />
        </div>
        <label className="f">Most Hours a Day
          <input type="number" min="1" max="24" placeholder="e.g. 12" value={p.max_daily_hours ?? ""} onChange={(e) => set("max_daily_hours", e.target.value)} /></label>
        <label className="f">Where You Can Work
          <input placeholder="e.g. Manhattan, Brooklyn, or Anywhere" value={p.work_locations || ""} onChange={(e) => set("work_locations", e.target.value)} /></label>
      </div>
      </>)}
      {show("skills") && (<>
      {heading("Skills")}
      <TagInput label="Add a skill" placeholder="e.g. Focus Pulling, Premiere Pro, Budgeting" value={p.skills} onChange={(v) => set("skills", v)} fix={titleCase} />
      </>)}
      {show("license") && (<>
      {heading("Driver's License")}
      <label className="row check"><input type="checkbox" checked={p.has_license} onChange={(e) => set("has_license", e.target.checked)} /> I have a driver's license and can drive a production van</label>
      </>)}
      {show("gear") && (<>
      {heading("Gear Owned")}
      <TagInput label="Add gear" placeholder="e.g. Sony FX3, Aputure 300d, Zoom F6" value={p.gear} onChange={(v) => set("gear", v)} />
      </>)}
      {show("portfolio") && (<>
      {heading("Portfolio & Socials")}
      <div className="grid2">
        <label className="f">Reel<input placeholder="e.g. vimeo.com/yourreel" value={p.portfolio_url} onChange={(e) => set("portfolio_url", e.target.value)} /></label>
        <label className="f">Portfolio / Website<input placeholder="e.g. yourname.com" value={p.contact_link} onChange={(e) => set("contact_link", e.target.value)} /></label>
        <label className="f">Instagram or Other Social<input placeholder="e.g. @yourhandle" value={p.social || ""} onChange={(e) => set("social", e.target.value)} /></label>
      </div>
      </>)}
      {only === "experience" && exp != null ? null : only === "experience" ? (
        <p className="row" style={{ marginTop: 20 }}><button className="primary" onClick={() => onUser(null)}>Done</button></p>
      ) : !only ? (
        <p className="row wiz-nav">
          {wiz > 0 && <button type="button" className="ghost" onClick={() => { setWiz(wiz - 1); window.scrollTo(0, 0); }}>Back</button>}
          {wiz < PROFILE_STEPS.length - 1
            ? <button type="button" className="primary" onClick={() => run(async () => {
                if (wiz === 0 && !a.display_name.trim()) throw new Error("Add your name.");
                if (wiz === 0 && !a.grad_year) throw new Error("Pick your graduation year.");
                await saveAll(p, true);   // save as you go, so nothing is lost
                setWiz(wiz + 1); window.scrollTo(0, 0);
              })}>Next</button>
            : <button type="button" className="primary" onClick={() => run(() => saveAll(p))}>Finish</button>}
        </p>
      ) : (
        <p className="row" style={{ marginTop: 20 }}><button className="primary" onClick={() => run(() => saveAll(p))}>Save</button>
          <button type="button" className="ghost" onClick={onCancel}>Cancel</button></p>
      )}
      {notes}
    </div>
  );
}

// ---------------------------------------------------------------- set experience, LinkedIn-style but for film credits
const EMPTY_EXP = { role: "", project: "", project_type: "", director: "", location: "", start: "", end: "", current: false, description: "", link: "" };
// Credits can be any role on a production, not only the crew roles people get hired for here.
const CREDIT_ROLES = ["Director", "Writer", "Writer / Director", "Producer", "Executive Producer", "Co-Producer", "Associate Producer",
  "Assistant Director", "Editor", "Cinematographer", "Actor", "Creator / Showrunner"];
// Credits store a full date (YYYY-MM-DD); older ones only have a month (YYYY-MM), shown as "Mar 2026".
const monthLabel = (d) => !d ? "" : d.length > 7
  ? new Date(`${d}T12:00`).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric" })
  : new Date(`${d}-01T12:00`).toLocaleString("en-US", { month: "short", year: "numeric" });
const asDate = (d) => (d && d.length === 7 ? `${d}-01` : d || "");
const expDates = (e) => `${monthLabel(e.start)}${e.start ? " – " : ""}${e.current ? "Present" : monthLabel(e.end)}`;

// A link card like LinkedIn's: the page's picture and title, or just the title if the page has no picture.
const PREVIEW_CACHE = {};
function LinkPreview({ url }) {
  const [d, setD] = useState(PREVIEW_CACHE[url] || null);
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => {
    if (PREVIEW_CACHE[url]) return;
    api(`/api/link-preview?url=${encodeURIComponent(url)}`).then((r) => { PREVIEW_CACHE[url] = r; setD(r); }).catch(() => setD({}));
  }, [url]);
  const href = /^https?:/.test(url) ? url : `https://${url}`;
  const site = (d && d.site) || href.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  return (
    <a className="link-card" href={href} target="_blank" rel="noreferrer">
      {d && d.image && imgOk && <img src={d.image} alt="" onError={() => setImgOk(false)} />}
      <span className="link-card-text"><b>{(d && d.title) || site}</b><span className="stat">{site}</span></span>
    </a>
  );
}

function ExperienceList({ list, onEdit, onRemove, onPencil }) {
  if (!list.length) return <p className="stat">No set experience added yet.</p>;
  return (
    <ul className="exp-list">
      {list.map((e, i) => (
        <li key={i}>
          <div className="exp-body">
            <b>{e.role}</b>
            <div>{e.project}{e.project_type && ` · ${e.project_type}`}</div>
            <div className="stat">{[expDates(e), e.director && `Dir. ${e.director}`, e.location].filter(Boolean).join(" · ")}</div>
            {e.description && <p>{e.description}</p>}
            {e.link && <LinkPreview url={e.link} />}
          </div>
          {onPencil && <button type="button" className="pp-edit" aria-label="Edit" title="Edit" onClick={() => onPencil(e)}><PencilIcon /></button>}
          {onEdit && (
            <div className="row">
              <button type="button" className="ghost" onClick={() => onEdit(i)}>Edit</button>
              <button type="button" className="ghost" onClick={() => onRemove(i)}>Remove</button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function ExperienceEditor({ list, onChange, start, onCancel }) {
  // { index, entry }. A pop-up can open straight onto a new entry, or onto one entry once the profile has loaded.
  const [draft, setDraft] = useState(start === "new" ? { index: null, entry: { ...EMPTY_EXP } } : null);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !Number.isInteger(start) || !list[start]) return;
    opened.current = true; setDraft({ index: start, entry: { ...EMPTY_EXP, ...list[start] } });
  }, [list, start]);
  const [opts, setOpts] = useState({ role_suggestions: [], project_suggestions: [] });
  const [err, setErr] = useState("");
  useEffect(() => { api("/api/options").then(setOpts); }, []);
  const e = draft && draft.entry;
  const set = (k, v) => setDraft({ ...draft, entry: { ...e, [k]: v } });
  function save() {
    if (!e.role.trim() || !e.project.trim()) { setErr("Add your role and the project title."); return; }
    if (e.start && !e.current && e.end && asDate(e.end) < asDate(e.start)) { setErr("End date is before the start date."); return; }
    const next = [...list];
    if (draft.index === null) next.unshift(e); else next[draft.index] = e;
    next.sort(byRecent);
    onChange(next); setDraft(null); setErr("");
  }
  const single = start != null;   // pop-up opened on one entry: show just that form, like LinkedIn
  return (
    <div style={{ marginTop: single ? 0 : 16 }}>
      {!single && <div className="row" style={{ justifyContent: "space-between" }}>
        <p className="f-label" style={{ margin: 0 }}>Set Experience</p>
        {!draft && <button type="button" className="ghost" onClick={() => setDraft({ index: null, entry: { ...EMPTY_EXP } })}>+ Add Experience</button>}
      </div>}
      {draft && (
        <div className={single ? "exp-form" : "panel exp-form"}>
          {!single && <h3 style={{ marginTop: 0 }}>{draft.index === null ? "Add Experience" : "Edit Experience"}</h3>}
          <div className="grid2">
            <label className="f">Role / Position<input list="exp-roles" placeholder="e.g. Gaffer" value={e.role} onChange={(x) => set("role", x.target.value)} />
              <datalist id="exp-roles">{[...new Set([...CREDIT_ROLES, ...opts.role_suggestions])].map((r) => <option key={r} value={r} />)}</datalist></label>
            <label className="f">Project Title<input placeholder="e.g. Night Bus" value={e.project} onChange={(x) => set("project", x.target.value)} /></label>
            <label className="f">Project Type or Class<input list="exp-projects" value={e.project_type} onChange={(x) => set("project_type", x.target.value)} />
              <datalist id="exp-projects">{opts.project_suggestions.map((r) => <option key={r} value={r} />)}</datalist></label>
            <label className="f">Director<input value={e.director} onChange={(x) => set("director", x.target.value)} /></label>
            <label className="f">Location<input placeholder="City, State" value={e.location} onChange={(x) => set("location", x.target.value)} /></label>
            <div className="grid2" style={{ gap: 12 }}>
              <label className="f">Start Date<input type="date" value={asDate(e.start)} onChange={(x) => set("start", x.target.value)} /></label>
              <label className="f">End Date<input type="date" disabled={e.current} value={e.current ? "" : asDate(e.end)} onChange={(x) => set("end", x.target.value)} /></label>
            </div>
          </div>
          <label className="row check"><input type="checkbox" checked={e.current} onChange={(x) => set("current", x.target.checked)} /> I'm currently on this production</label>
          <label className="f" style={{ marginTop: 12 }}>Description (Optional)
            <textarea placeholder="What you did, gear you ran, anything notable" value={e.description} onChange={(x) => set("description", x.target.value)} />
          </label>
          <label className="f" style={{ marginTop: 12 }}>Link (Optional)
            <input placeholder="Website, trailer, Vimeo or IMDb" value={e.link || ""} onChange={(x) => set("link", x.target.value)} />
          </label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" className="primary" onClick={save}>Save Experience</button>
            <button type="button" className="ghost" onClick={() => { setDraft(null); setErr(""); if (single && onCancel) onCancel(); }}>Cancel</button>
            {single && draft.index !== null && <button type="button" className="ghost danger" style={{ marginLeft: "auto" }}
              onClick={() => onChange(list.filter((_, j) => j !== draft.index))}>Delete Experience</button>}
          </div>
          {err && <p className="error">{err}</p>}
        </div>
      )}
      {!single && !draft && <ExperienceList list={list} onEdit={(i) => setDraft({ index: i, entry: { ...EMPTY_EXP, ...list[i] } })}
        onRemove={(i) => onChange(list.filter((_, j) => j !== i))} />}
    </div>
  );
}

// ---------------------------------------------------------------- 2: producer check, asked the first time someone posts
function ProducerStep({ user, onUser }) {
  const [f, setF] = useState({ production_name: user.production_name || "", course: user.course || "", production_role: user.production_role || "Producer" });
  const [projects, setProjects] = useState([]);
  const [run, notes] = useRun();
  useEffect(() => { api("/api/options").then((o) => setProjects(o.project_suggestions)); }, []);
  const set = (k, v) => setF({ ...f, [k]: v });
  return (
    <div className="card">
      <h2>Project Verification</h2>
      <p className="hint">The first time you post, we confirm the project and its class. Demo: approved on submit.</p>
      <div className="grid3">
        <label className="f">Production Name<input value={f.production_name} onChange={(e) => set("production_name", e.target.value)} /></label>
        <label className="f">Class or Project Type<input list="producer-projects" value={f.course} onChange={(e) => set("course", e.target.value)} />
          <datalist id="producer-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist></label>
        <label className="f">Your Role on It
          <select value={f.production_role} onChange={(e) => set("production_role", e.target.value)}>
            {["Producer", "Director", "Associate Producer", "UPM / Line Producer", "1st AD", "Other"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
      </div>
      <p><button className="primary" onClick={() => run(async () => onUser(await api("/api/producer/verify", { email: user.email, ...f })))}>Verify My Project</button></p>
      {notes}
    </div>
  );
}

const fullUrl = (u) => (/^https?:/.test(u) ? u : `https://${u}`);
const shortUrl = (u) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
// "@handle" or a bare handle means Instagram; a web address (tiktok.com/@you, x.com/you) is used as is.
const isWebAddress = (v) => !v.trim().startsWith("@") && (/^https?:|\//.test(v.trim()) || /\.(com|net|org|io|co|me|tv|art|studio|site)$/i.test(v.trim()));
const socialUrl = (v) => (isWebAddress(v) ? fullUrl(v.trim()) : `https://instagram.com/${v.trim().replace(/^@/, "")}`);
const socialText = (v) => (isWebAddress(v) ? shortUrl(v.trim()) : `@${v.trim().replace(/^@/, "")}`);
// Round icon button for a link; the icon comes from the site (Vimeo, YouTube, Instagram, TikTok…).
const SITE_ICONS = {
  vimeo: <path d="M21 8c-.1 2-1.5 4.8-4.2 8.2C14 19.7 11.7 21.5 9.8 21.5c-1.2 0-2.2-1.1-3-3.3L5.2 12.3C4.6 10.1 4 9 3.3 9c-.2 0-.7.3-1.6 1L.8 8.7l3-2.6C5.2 5 6.2 4.3 6.9 4.3c1.6-.2 2.6.9 3 3.4.4 2.6.7 4.2.8 4.9.5 2.1 1 3.1 1.5 3.1.4 0 1.1-.7 1.9-2 .9-1.4 1.3-2.4 1.4-3.1.1-1.2-.4-1.8-1.4-1.8-.5 0-1 .1-1.5.3 1-3.3 2.9-4.9 5.7-4.8 2.1.1 3 1.4 2.9 4z" fill="currentColor" stroke="none" />,
  youtube: <><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10 9.5v5l4.5-2.5z" fill="currentColor" /></>,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".8" fill="currentColor" /></>,
  tiktok: <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.4 2.6 2 4.2 4.5 4.5" />,
  x: <path d="M4 4l16 16M20 4L4 20" />,
  linkedin: <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 10.5V16M8 7.8v.1M11.5 16v-5.5M11.5 13c0-1.5 1-2.5 2.3-2.5S16 11.3 16 13v3" /></>,
  reel: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" fill="currentColor" /></>,
  web: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z" /></>,
};
function siteOf(url) {
  const h = url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase();
  if (h.includes("vimeo")) return "vimeo";
  if (h.includes("youtu")) return "youtube";
  if (h.includes("instagram")) return "instagram";
  if (h.includes("tiktok")) return "tiktok";
  if (h === "x.com" || h.includes("twitter")) return "x";
  if (h.includes("linkedin")) return "linkedin";
  return null;
}
function LinkIcon({ label, url, fallback }) {
  const icon = SITE_ICONS[siteOf(url) || fallback];
  return (
    <a className="link-icon" href={url} target="_blank" rel="noreferrer" title={label} aria-label={label}>
      <span className="link-icon-circle"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg></span>
    </a>
  );
}

function LinkRow({ label, url, text }) {
  return <div className="fact-row"><dt>{label}</dt><dd><a href={fullUrl(url)} target="_blank" rel="noreferrer">{text || shortUrl(url)}</a></dd></div>;
}

function FactRow({ label, value, ok }) {
  return <div className="fact-row"><dt>{label}</dt><dd className={ok ? "ok" : ""}>{ok && <span className="tick">✓ </span>}{value}</dd></div>;
}

// A crew call's key facts: a clean two-column list with small icons, then contact links. Empty fields are left out.
const FACT_ICONS = {
  dates: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  pay: <><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2.1 2.8.9 2.8 2.1-1.2 2-2.8 2c-1.3 0-2.4-.6-2.9-1.5M12 6v1.8M12 16.2V18" /></>,
  hours: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  crew: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" /><circle cx="16.5" cy="9.5" r="2.4" /><path d="M15.5 14.4c2.4-.2 4.3 1.3 5 4.1" /></>,
  location: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  director: <><path d="M3.5 10h17v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V10z" /><path d="M3.3 10 2.8 6.6a1 1 0 0 1 .8-1.1l14.8-2.4a1 1 0 0 1 1.2.8l.5 3.1L3.3 10z" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" /></>,
  phone: <path d="M6.6 3.5h2.6l1.5 4-2 1.3a10.5 10.5 0 0 0 6.5 6.5l1.3-2 4 1.5v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" />,
};
const FactIcon = ({ name }) => (
  <span className="kf-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{FACT_ICONS[name]}</svg></span>
);
const looksLikePhone = (t) => /^[+()\d\s.-]{7,}$/.test((t || "").trim());

function PostingFacts({ posting }) {
  const pay = Number(posting.pay_per_day) ? `$${Number(posting.pay_per_day)}/day` : "Unpaid";
  const hours = Number(posting.hours_per_day);
  const crew = Number(posting.crew_size);
  const other = (posting.other_contact || "").trim();
  const facts = [
    posting.start_date && ["dates", "Dates", dateRange(posting.start_date, posting.end_date)],
    ["pay", "Pay", pay],
    hours > 0 && ["hours", "Hours a Day", `${hours} hours`],
    crew > 0 && ["crew", "Crew Size", `${crew} people`],
    posting.location && posting.location.trim() && ["location", "Location", posting.location.trim()],
    posting.director_name && ["director", "Director", posting.director_name],
  ].filter(Boolean);
  return (
    <div className="kf-wrap">
      {posting.needs_license && <p className="kf-license"><CarIcon /> Driver's license required</p>}
      <dl className="kf">
        {facts.map(([icon, label, value]) => (
          <div key={label} className="kf-item"><FactIcon name={icon} /><div><dt>{label}</dt><dd>{value}</dd></div></div>
        ))}
      </dl>
      {(posting.producer_email || other) && (
        <p className="kf-contact"><span className="kf-contact-label">Contact</span>
          {posting.producer_email && <a href={`mailto:${posting.producer_email}`}><FactIcon name="mail" />{posting.producer_email}</a>}
          {other && (looksLikePhone(other)
            ? <a href={`tel:${other.replace(/[^\d+]/g, "")}`}><FactIcon name="phone" />{other}</a>
            : <span className="kf-other">{other}</span>)}
        </p>
      )}
    </div>
  );
}

function Fact({ label, value, ok }) {
  return (
    <div className={`fact ${ok ? "ok" : ""}`}>
      <span className="fact-label">{label}</span>
      <span className="fact-value">{ok && <span className="tick">✓</span>}{value}</span>
    </div>
  );
}

function ProfileSummary({ user, onEdit, go }) {
  return (
    <>
      <PublicProfile email={user.email} own onEdit={onEdit} />
    </>
  );
}

// ---------------------------------------------------------------- scoutable profile (what producers and crew see)
// Newest first: current credits, then by start date; credits without dates go last.
const byRecent = (a, b) => (!!b.current - !!a.current) || (!!b.start - !!a.start) || asDate(b.start).localeCompare(asDate(a.start));

// Line icons (LinkedIn-style verification shield, edit pencil, add, clapperboard).
const ShieldIcon = ({ size = 22 }) => (   // solid badge: fills stay crisp at small sizes, unlike thin strokes
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" shapeRendering="geometricPrecision">
    <path fill="currentColor" d="M12 2 4 5.2v6.1c0 5 3.4 9.3 8 10.7 4.6-1.4 8-5.7 8-10.7V5.2L12 2z" />
    <path fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="m8.4 12.2 2.5 2.5 4.8-5" />
  </svg>
);
function CarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v3H3z" /><circle cx="7.5" cy="13.5" r="1" /><circle cx="16.5" cy="13.5" r="1" />
    </svg>
  );
}

const TrashIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" />
  </svg>
);
const PencilIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15.2 5.2l3.6 3.6M4 20l1-4.6L16.4 4a1.8 1.8 0 0 1 2.6 0l1 1a1.8 1.8 0 0 1 0 2.6L8.6 19 4 20z" />
  </svg>
);
const PlusIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
const ClapperIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.5 10h17v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V10z" /><path d="M3.3 10 2.8 6.6a1 1 0 0 1 .8-1.1l14.8-2.4a1 1 0 0 1 1.2.8l.5 3.1L3.3 10z" /><path d="m8 4.6 2.3 3.6M13 3.8l2.3 3.6" />
  </svg>
);

const PROFILE_TAB = {};
// Recommendations are hidden for now (data and API stay); flip to true to bring the section back.
const SHOW_RECOMMENDATIONS = false;

function PublicProfile({ email, own, onEdit }) {
  const startDM = useContext(DM);
  const [who, setWho] = useState(null);
  const [prof, setProf] = useState(null);
  // Remember the open tab, so saving a section (which reloads the profile) keeps you where you were.
  const [tab, setTabState] = useState(() => (["about", "experience", "skills"].includes(PROFILE_TAB[email]) ? PROFILE_TAB[email] : "about"));
  const setTab = (t) => { PROFILE_TAB[email] = t; setTabState(t); };
  const [recs, setRecs] = useState([]);
  const [writing, setWriting] = useState(false);
  const [contact, setContact] = useState(false);
  const [asking, setAsking] = useState(false);   // the Send Role Request pop-up
  const viewer = localStorage.getItem("email") || "";
  const [endorse, setEndorse] = useState({});     // skill (lowercase) -> [{ email, name }]
  useEffect(() => {
    api(`/api/recommendations?email=${encodeURIComponent(email)}`).then(setRecs);
    api(`/api/endorsements?email=${encodeURIComponent(email)}`).then(setEndorse);
  }, [email]);
  useEffect(() => {
    api(`/api/me?email=${encodeURIComponent(email)}`).then(setWho);
    api(`/api/profile?email=${encodeURIComponent(email)}`).then(setProf);
  }, [email]);
  if (!who || !prof) return <div className="card"><p className="stat">Loading profile…</p></div>;

  const roles = (prof.roles_wanted || "").replace("Costume Designer / Wardrobe", "Costume Designer").replace("Photo / BTS", "BTS Photo").split(", ").filter(Boolean);
  const exps = [...(prof.experiences || [])].sort(byRecent);
  const skills = (prof.skills || "").split(/,\s*/).filter(Boolean).map(titleCase);
  const gear = (prof.gear || "").split(/,\s*/).filter(Boolean);
  const canEndorse = !own && viewer && viewer !== email;
  const toggleEndorse = (skill) => api("/api/endorsements", { email: viewer, about: email, skill }).then(setEndorse).catch((x) => alert(x.message));
  const name = who.display_name || prof.display_name || email;
  const Section = ({ title, to, add, children }) => (
    <section className="pp-section">
      <div className="pp-section-head"><h3>{title}</h3>
        {own && <span className="row" style={{ gap: 2 }}>
          {add && <button type="button" className="pp-edit" aria-label={`Add to ${title}`} title="Add" onClick={() => onEdit(to, "new")}><PlusIcon /></button>}
          <button type="button" className="pp-edit" aria-label={`Edit ${title}`} title="Edit" onClick={() => onEdit(to)}><PencilIcon /></button>
        </span>}
      </div>{children}
    </section>
  );
  // Empty sections: you see a quiet "Add"; everyone else doesn't see the section at all.
  const empty = (label, to, start) => own && <button type="button" className="add-link" onClick={() => onEdit(to, start)}>{label}</button>;
  const credits = (list) => <ExperienceList list={list} />;

  return (
    <>
      <div className="card pp">
        <div className="pp-cover" aria-hidden="true" style={{ backgroundImage: `url(${bannerFor(prof.banner, email)})` }} />
        <div className="pp-head">
          <div className="pp-main">
            <img className="pp-avatar" src={prof.photo || PLACEHOLDER} alt="" width="132" height="132" />
            <h2>{name} <span className="pp-verified" data-tip="NYU-verified" tabIndex={0} aria-label="NYU-verified"><ShieldIcon size={24} /></span></h2>
            {prof.headline ? <p className="pp-headline">{prof.headline}</p>
              : own && <p className="pp-headline"><button type="button" className="add-link" onClick={() => onEdit("basics")}>Add a headline</button></p>}
            <p className="pp-contact"><button type="button" className="link contact-link" onClick={() => setContact(true)}>Contact info</button></p>
            <div className="row" style={{ marginTop: 14 }}>
              {own ? <button className="primary" onClick={() => onEdit("basics")}>Edit Profile</button>
                : viewer && <>
                  <button className="primary" onClick={() => startDM({ email, name, photo: prof.photo })}>Message</button>
                  <button className="ghost" onClick={() => setAsking(true)}>Send Role Request</button></>}
              {(prof.portfolio_url || prof.contact_link) && <a className="ghost pill-link" href={fullUrl(prof.portfolio_url || prof.contact_link)} target="_blank" rel="noreferrer">Portfolio</a>}
            </div>
          </div>
          {exps.length > 0 && (   // two most recent projects, newest first, level with the name
            <ul className="pp-side">
              {exps.slice(0, 2).map((e, i) => (
                <li key={i}><span className="pp-ico"><ClapperIcon /></span><span><b>{e.project}</b><span className="stat">{e.role}</span></span></li>
              ))}
            </ul>
          )}
        </div>
        {contact && <ContactModal name={name} email={email} phone={who.phone} onClose={() => setContact(false)} />}
        {asking && <RoleRequestModal to={email} name={name} viewer={viewer} onClose={() => setAsking(false)} />}
        <div className="pp-tabs" role="tablist">
          {[["about", "About"], ["experience", "Experience"], ["skills", "Skills & Equipment"]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      </div>

      {tab === "about" && (<>
        {(own || roles.length > 0) && <div className="card"><Section title="Interested Roles" to="roles">
          {roles.length ? <div className="chips">{roles.map((r) => <span key={r} className="chip on static">{r}</span>)}</div> : empty("Add", "roles")}
        </Section></div>}
        <div className="card"><Section title="Work Details" to="work">
          <div className="facts">
            <Fact label="FMTV-UT 101 Safety Training" value={prof.safety_status || "Not given"} ok={prof.safety_status === "Completed"} />
            <Fact label="Minimum Day Rate" value={Number(prof.min_rate) ? `$${Number(prof.min_rate)}/day` : "Will work unpaid"} />
            {(prof.available_days || prof.availability) && <Fact label="General Availability" value={<>
              {prof.available_days && prof.available_days.split(";").join(", ")}
              {prof.availability && <span className={prof.available_days ? "fact-note" : ""}>{prof.availability}</span>}</>} />}
            {prof.max_daily_hours && <Fact label="Most Hours a Day" value={`${Number(prof.max_daily_hours)} hours`} />}
            {prof.work_locations && <Fact label="Where You Can Work" value={prof.work_locations.split(";").join(", ")} />}
          </div>
        </Section></div>
        {SHOW_RECOMMENDATIONS && <div className="card">
          <section className="pp-section">
            <div className="pp-section-head"><h3>Recommendations</h3>
              {!own && viewer && viewer !== email && <button type="button" className="ghost" onClick={() => setWriting(true)}>
                {recs.some((r) => r.author_email === viewer) ? "Edit Your Recommendation" : `Recommend ${name.split(" ")[0]}`}</button>}
            </div>
            {recs.length ? (
              <ul className="rec-list">{recs.map((r) => (
                <li key={r.author_email}>
                  <img className="avatar" src={r.photo || PLACEHOLDER} alt="" width="44" height="44" />
                  <div>
                    <b>{r.display_name || r.author_email}</b>
                    {r.headline && <div className="stat">{r.headline}</div>}
                    {r.relationship && <div className="stat">{r.relationship}</div>}
                    <p className="rec-text">{r.text}</p>
                  </div>
                </li>
              ))}</ul>
            ) : <p className="stat">No recommendations yet.</p>}
          </section>
        </div>}
        {writing && <RecommendModal about={email} name={name} viewer={viewer} existing={recs.find((r) => r.author_email === viewer)}
          onClose={() => setWriting(false)} onSaved={(l) => { setRecs(l); setWriting(false); }} />}
      </>)}
      {tab === "experience" && (<>
        <div className="card">
          {own || exps.length ? <Section title="Set Experience" to="experience" add>{exps.length ? credits(exps) : empty("Add", "experience", "new")}</Section>
            : <p className="stat empty-tab">No experience added yet.</p>}
        </div>
      </>)}
      {tab === "skills" && (<>
        {!own && !prof.has_license && !skills.length && !gear.length && !prof.portfolio_url && !prof.contact_link && !prof.social &&
          <div className="card"><p className="stat empty-tab">No skills or equipment added yet.</p></div>}
        {(own || prof.has_license) && <div className={`card${prof.has_license ? " license-card" : ""}`}><Section title="Driver's License" to="license">
          {prof.has_license ? <div className="license-row"><span className="license-ico" aria-hidden="true"><CarIcon /></span>
            <div><b>Licensed driver</b><div className="stat">Can drive a production van</div></div></div> : empty("Add", "license")}
        </Section></div>}
        {(own || skills.length > 0) && <div className="card"><Section title="Skills" to="skills">
          {skills.length ? <>
            <div className="chips">{skills.map((k) => {
              const by = endorse[k.toLowerCase()] || [];
              const mine = by.some((x) => x.email === viewer);
              const tip = by.length ? `Endorsed by ${by.map((x) => x.name).join(", ")}` : "No endorsements yet";
              return canEndorse
                ? <button key={k} type="button" className={`chip skill-chip${mine ? " on" : ""}`} title={`${mine ? "Remove your endorsement" : "Endorse"} · ${tip}`}
                    aria-pressed={mine} onClick={() => toggleEndorse(k)}>{mine && "✓ "}{k}{by.length > 0 && <span className="chip-n">{by.length}</span>}</button>
                : <span key={k} className="chip static skill-chip" title={tip}>{k}{by.length > 0 && <span className="chip-n">{by.length}</span>}</span>;
            })}</div>
            {canEndorse && <p className="stat muted" style={{ marginBottom: 0 }}>Tap a skill to endorse it.</p>}
          </> : empty("Add", "skills")}
        </Section></div>}
        {(own || gear.length > 0) && <div className="card"><Section title="Gear Owned" to="gear">
          {gear.length ? <div className="chips">{gear.map((k) => <span key={k} className="chip static">{k}</span>)}</div> : empty("Add", "gear")}
        </Section></div>}
        {(own || prof.portfolio_url || prof.contact_link || prof.social) && <div className="card"><Section title="Portfolio & Socials" to="portfolio">
          {prof.portfolio_url || prof.contact_link || prof.social ? (
            <div className="link-icons">
              {prof.portfolio_url && <LinkIcon label="Reel" url={fullUrl(prof.portfolio_url)} fallback="reel" />}
              {prof.contact_link && <LinkIcon label="Portfolio" url={fullUrl(prof.contact_link)} fallback="web" />}
              {prof.social && <LinkIcon label="Social" url={socialUrl(prof.social)} fallback="instagram" />}
            </div>
          ) : empty("Add", "portfolio")}
        </Section></div>}
      </>)}
    </>
  );
}

// Someone else's profile, opened from an applicant list or a conversation.
function ContactModal({ name, email, phone, onClose }) {
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal contact-modal" role="dialog" aria-modal="true" aria-labelledby="contact-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2 id="contact-title">{name}</h2>
          <button type="button" className="x-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <h3 className="contact-h">Contact Info</h3>
        <dl className="contact-list">
          <dt>Email</dt><dd><a href={`mailto:${email}`}>{email}</a></dd>
          {phone && <><dt>Phone</dt><dd><a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a></dd></>}
        </dl>
      </div>
    </div>
  );
}

function RecommendModal({ about, name, viewer, existing, onClose, onSaved }) {
  const [relationship, setRelationship] = useState(existing ? existing.relationship || "" : "");
  const [text, setText] = useState(existing ? existing.text : "");
  const [err, setErr] = useState("");
  const save = async () => {
    try { onSaved(await api("/api/recommendations", { email: viewer, about, relationship, text })); }
    catch (e) { setErr(e.message); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Recommend {name}</h2><button className="x-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <label className="f" style={{ marginTop: 16 }}>How You Worked Together
          <input placeholder="e.g. I was the DP on Night Swim; they were our Gaffer" value={relationship} onChange={(e) => setRelationship(e.target.value)} /></label>
        <label className="f" style={{ marginTop: 16 }}>Recommendation
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} /></label>
        {err && <p className="error">{err}</p>}
        <div className="row" style={{ marginTop: 16 }}>
          <button className="primary" onClick={save}>Post Recommendation</button>
          <button className="ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// Someone else's profile on its own page (#/person/<email> for members, #/person/<crew id> for directory crew).
const openPerson = (go, id) => go(`person/${encodeURIComponent(id)}`);

function PersonPage({ id, user }) {
  const [crew, setCrew] = useState(null);
  const isEmail = id.includes("@");
  useEffect(() => { if (!isEmail) api(`/api/crew/${encodeURIComponent(id)}`).then(setCrew).catch(() => setCrew({ error: true })); }, [id]);
  const back = null;   // the app shell shows ← Back on every page
  if (isEmail) return <>{back}<PublicProfile email={id} own={id === user.email} /></>;
  if (!crew) return <>{back}<div className="card"><p className="stat">Loading profile…</p></div></>;
  if (crew.error) return <>{back}<div className="card"><p className="stat">We couldn't find this person.</p></div></>;
  if (crew.email) return <>{back}<PublicProfile email={crew.email} own={crew.email === user.email} /></>;
  return <>{back}<DirectoryProfile crew={crew} /></>;
}

// Crew from the survey directory who haven't joined CrewCall: same layout as a profile, with what we know.
function DirectoryProfile({ crew }) {
  const banner = bannerFor(null, crew.crew_id);
  const roles = (crew.positions || []).map((r) => titleCase(r.replace("upm", "UPM")));
  return (
    <>
      <div className="card pp">
        <div className="pp-cover" aria-hidden="true" style={{ backgroundImage: `url(${banner})` }} />
        <div className="pp-head">
          <div className="pp-main">
            <img className="pp-avatar" src={PLACEHOLDER} alt="" width="132" height="132" />
            <h2>{crew.name}</h2>
            <p className="pp-headline">{crew.year_in_school}</p>
            <p className="stat">From the CrewCall survey directory. Names are anonymized for privacy, and this person hasn't joined CrewCall yet, so you can't message them or send a role request. Anyone marked On CrewCall in your top 10, or listed under Also on CrewCall, can get both.</p>
          </div>
        </div>
      </div>
      {roles.length > 0 && <div className="card"><section className="pp-section">
        <div className="pp-section-head"><h3>Interested Roles</h3></div>
        <div className="chips">{roles.map((r) => <span key={r} className="chip on static">{r}</span>)}</div>
      </section></div>}
      <div className="card"><section className="pp-section">
        <div className="pp-section-head"><h3>Work Details</h3></div>
        <div className="facts">
          <Fact label="FMTV-UT 101 Safety Training" value={crew.safety_status || "Not given"} ok={crew.safety_status === "Completed"} />
          <Fact label="Portfolio or Reel" value={crew.portfolio_seen ? "Yes" : "No"} ok={!!crew.portfolio_seen} />
          <Fact label="Set Experience" value={crew.prior_set_experience ? "Yes" : "No"} ok={!!crew.prior_set_experience} />
        </div>
      </section></div>
    </>
  );
}

// Poster -> person: "join my crew call". They accept (booked) or decline from the crew call page.
function RoleRequestModal({ to, name, viewer, onClose, postingId, onSent }) {
  const go = useContext(Nav);
  const list = usePostings();
  const mine = list && list.filter((p) => p.producer_email === viewer);
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (mine && mine.length && !pick) setPick(String(postingId && mine.some((p) => p.id === postingId) ? postingId : mine[0].id)); }, [list]);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  async function send() {
    setBusy(true); setErr("");
    try { await api(`/api/postings/${pick}/request`, { email: viewer, to, note }); setDone(true); if (onSent) onSent(Number(pick)); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="rr-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2 id="rr-title">Send Role Request</h2><button type="button" className="x-btn" aria-label="Close" onClick={onClose}>×</button></div>
        {done ? (<>
          <p className="success" style={{ marginBottom: 2 }}>Request sent!</p>
          <p className="stat" style={{ marginTop: 0 }}>We'll notify you when {name} responds.</p>
          <p className="row"><button className="primary" onClick={onClose}>Done</button></p>
        </>) : !mine ? <p className="stat">Loading your crew calls…</p> : !mine.length ? (<>
          <p className="stat">You haven't posted a crew call yet. Post one first, then send {name} a request for it.</p>
          <p className="row"><button className="primary" onClick={() => { onClose(); go("post"); }}>Post a Crew Call</button></p>
        </>) : (<>
          <p className="stat" style={{ marginTop: 0 }}>Ask {name} to join one of your crew calls. If they accept, they're booked.</p>
          <label className="f">Crew Call
            <select value={pick} onChange={(e) => setPick(e.target.value)}>
              {mine.map((p) => <option key={p.id} value={p.id}>{p.role_text}{p.project_title ? ` · ${p.project_title}` : ""}{p.start_date ? ` · ${dateRange(p.start_date, p.end_date)}` : ""}</option>)}
            </select>
          </label>
          <label className="f">Note (Optional)
            <textarea placeholder="Tell them a bit about the shoot" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {err && <p className="error">{err}</p>}
          <p className="row" style={{ marginTop: 12 }}>
            <button className="primary" disabled={busy || !pick} onClick={send}>{busy ? "Sending…" : "Send Request"}</button>
            <button className="ghost" onClick={onClose}>Cancel</button>
          </p>
        </>)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4 + 5 + 6 + 9: post a role -> model
// Same position list as the UGFTV crew-call form (plus PA, boom, HMU and driver, the hard-to-fill calls).
const CALL_POSITIONS = ["Producer", "Assistant Director", "Director of Photography", "1st Assistant Camera",
  "2nd Assistant Camera", "Production Designer", "Art Director", "Gaffer", "Key Grip", "Grip", "Script Supervisor",
  "Editor", "Assistant Editor", "Location Sound Mixer", "Boom Operator", "Sound Designer",
  "VFX Technical Director / Compositor / Colorist", "On-Set Still Photographer",
  "Production Assistant", "Art Assistant", "Hair & Makeup", "Costume Designer", "Driver"];

function shootDays(start, end) {
  if (!start || !end) return 1;
  const d = Math.round((new Date(end) - new Date(start)) / 86400000) + 1;
  return Math.max(d, 1);
}
const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");
const dateRange = (a, b) => (!b || a === b ? md(a) : `${md(a)}–${md(b)}`);

const POST_RESULTS_KEY = "crewcall-post-results";

function PostRole({ user, onUser, goAccount, presetRole }) {
  const [options, setOptions] = useState({ project_suggestions: [] });
  const saved = (window.history.state || {}).crewcallPostResults ? JSON.parse(sessionStorage.getItem(POST_RESULTS_KEY) || "null") : null;
  const [form, setForm] = useState(saved ? saved.form : {
    project_title: "", logline: "", director_name: "", production_role: user.production_role || "Producer",
    Project_Text: "", other_contact: user.phone || "",
    start_date: "", end_date: "", location: "", details: "",
    Daily_Hours: 0, Crew_Size: 0, Pay_Per_Day: 0, Required_Hours: 0, Needs_License: false,
  });
  const [positions, setPositions] = useState(saved ? saved.positions : presetRole ? [presetRole] : []);
  const [other, setOther] = useState(saved ? saved.other : "");
  const [results, setResults] = useState(saved ? saved.out : []);
  const [roleTab, setRoleTab] = useState(0);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState([]);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);   // blocks a fast double click before the button greys out

  useEffect(() => { api("/api/options").then(setOptions); }, []);
  useEffect(() => {   // fill in from the production details once they're verified
    setForm((f) => ({ ...f, production_role: user.production_role || f.production_role }));
  }, [user.production_role]);
  const set = (k, v) => setForm({ ...form, [k]: v });
  const toggle = (r) => setPositions(positions.includes(r) ? positions.filter((x) => x !== r) : [...positions, r]);

  async function submit(e) {
    e.preventDefault();
    if (sending.current) return;
    setError(""); setChoices([]); setResults([]);
    const seen = new Set();   // the same role picked and also typed under Other only posts once
    const roles = [...positions, ...other.split(/[,;]/).map((x) => x.trim()).filter(Boolean)]
      .filter((r) => { const k = r.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    if (!roles.length) { setError("Pick at least one crew position."); return; }
    if (form.end_date && form.start_date && form.end_date < form.start_date) { setError("End date is before the start date."); return; }
    if (!(form.Daily_Hours >= 1 && form.Daily_Hours <= 24)) { setError("Add the hours per day (1 to 24)."); return; }
    const Days = shootDays(form.start_date, form.end_date);
    const Description = `Shooting ${md(form.start_date)} to ${md(form.end_date)}${form.location.trim() ? ` in ${form.location.trim()}` : ""}. ${form.logline} ${form.details}`.trim();
    setBusy(true); sending.current = true;
    try {
      const out = [];
      let projectLabel = form.Project_Text;
      for (const role of roles) {   // one v2 prediction + one posting per position
        const base = { ...form, Project_Text: projectLabel, Role_Text: role, Days, Description,
                       Needs_License: form.Needs_License || role === "Driver" };   // drivers always need a license
        const r = await api("/api/predict", base);
        projectLabel = r.matched_role.Project_Label;
        const posting = await api("/api/postings", { email: user.email, ...base, Project_Text: projectLabel });
        out.push({ role, result: r, posting });
      }
      set("Project_Text", projectLabel);
      setResults(out); setRoleTab(0);
      if (out.length) { REPLACING = true; SCROLL_SAVED = true; window.location.replace(`#/posting/${out[0].posting.id}`); return; }
      // Remember the results on this history entry, so Back from a profile comes back to the top 10
      sessionStorage.setItem(POST_RESULTS_KEY, JSON.stringify({ out, form: { ...form, Project_Text: projectLabel }, positions, other }));
      window.history.replaceState({ ...(window.history.state || {}), crewcallPostResults: true }, "");
    } catch (e2) {
      setError(e2.message);
      const d = e2.data || {};
      if (d.field === "Project_Text" && d.suggestions && d.suggestions.length <= 6) setChoices(d.suggestions);
    } finally { setBusy(false); sending.current = false; }
  }

  if (!user.email_verified || !user.has_crew_profile) {
    return (
      <div className="card">
        <h2>Post a Role</h2>
        <p className="hint">Sign up with your NYU email and build your profile first.</p>
        <button className="primary" onClick={goAccount}>{user.email_verified ? "Finish My Profile" : "Sign Up"}</button>
      </div>
    );
  }
  if (!user.producer_verified) return <ProducerStep user={user} onUser={onUser} />;

  return (
    <>
      <form className="post-stack" onSubmit={submit}>
        <div className="card post-form post-intro">
          <div className="post-cover" role="img" aria-label="Illustration of a film crew: boom operator, crew member and camera operator" />
          <h2>Post a Crew Call</h2>
          <p className="stat" style={{ marginTop: 0 }}>Fill in the details below and we'll suggest the top 10 crew for each role. <span className="req">*</span> Required</p>
        </div>

        <section className="card post-sec">
        <h3 className="sec-title"><span className="num">1</span>Project Details</h3>
        <div className="grid2">
          <label className="f"><span>Project Title<span className="req">*</span></span><input required value={form.project_title} onChange={(e) => set("project_title", e.target.value)} /></label>
          <label className="f">Director's Name<input placeholder="First Last" value={form.director_name} onChange={(e) => set("director_name", e.target.value)} /></label>
        </div>
        <label className="f" style={{ marginTop: 12 }}>1-Sentence Logline<input value={form.logline} onChange={(e) => set("logline", e.target.value)} /></label>
        <div className="grid3" style={{ marginTop: 12 }}>
          <label className="f"><span>Your Production Role<span className="req">*</span></span><input required placeholder="e.g. Producer, Director" value={form.production_role} onChange={(e) => set("production_role", e.target.value)} /></label>
          <label className="f"><span>Project Type<span className="req">*</span></span>
            <input list="projects" required autoComplete="off" value={form.Project_Text} onChange={(e) => set("Project_Text", e.target.value)} placeholder="e.g. Sight & Sound: Filmmaking" />
            <datalist id="projects">{options.project_suggestions.map((p) => <option key={p} value={p} />)}</datalist>
          </label>
          <label className="f">Contact Information<input placeholder="Mobile, WhatsApp" value={form.other_contact} onChange={(e) => set("other_contact", e.target.value)} /></label>
        </div>
        </section>

        <section className="card post-sec">
        <h3 className="sec-title"><span className="num">2</span>Shoot Details</h3>
        <div className="grid3">
          <label className="f"><span>Production Start Date<span className="req">*</span></span><input type="date" required value={form.start_date} onChange={(e) => set("start_date", e.target.value)} /></label>
          <label className="f"><span>Production End Date<span className="req">*</span></span><input type="date" required value={form.end_date} onChange={(e) => set("end_date", e.target.value)} /></label>
          <label className="f">Location<input placeholder="e.g. Brooklyn, NY" value={form.location} onChange={(e) => set("location", e.target.value)} /></label>
          <label className="f"><span>Hours Per Day<span className="req">*</span></span><NumInput required value={form.Daily_Hours} onChange={(v) => set("Daily_Hours", v)} /></label>
          <label className="f">Crew Size<NumInput value={form.Crew_Size} onChange={(v) => set("Crew_Size", v)} /></label>
          <label className="f"><span>Pay ($ per day, 0 = Unpaid)<span className="req">*</span></span><NumInput value={form.Pay_Per_Day} onChange={(v) => set("Pay_Per_Day", v)} /></label>
        </div>
        {form.start_date && form.end_date && <p className="stat">{shootDays(form.start_date, form.end_date)} shoot day(s)</p>}
        <label className={`license-toggle${form.Needs_License ? " on" : ""}`}>
          <span className="license-ico" aria-hidden="true"><CarIcon /></span>
          <span className="license-text"><b>Requires a Driver's License</b>
            <span className="stat">Only crew with a license will be suggested.</span></span>
          <input type="checkbox" className="switch" checked={form.Needs_License} onChange={(e) => set("Needs_License", e.target.checked)} />
        </label>
        </section>

        <section className="card post-sec">
        <h3 className="sec-title"><span className="num">3</span>Crew Positions<span className="req">*</span></h3>
        <RolePicker picked={positions} onToggle={toggle} otherValue={other} onOther={setOther} openToAnything={false} />
        </section>

        <section className="card post-sec">
        <h3 className="sec-title"><span className="num">4</span>Additional Details <span className="stat">(Optional)</span></h3>
        <label className="f"><textarea aria-label="Production details, website or social (optional)" placeholder="Production details, website, social" value={form.details} onChange={(e) => set("details", e.target.value)} /></label>
        </section>

        <div className="post-submit">
          <button className="primary" type="submit" disabled={busy}>{busy ? "Posting…" : "Post & Find Crew"}</button>
          {error && <p className="error">{error}</p>}
        </div>
        {choices.length > 0 && (
          <div className="row">
            {choices.map((c) => (
              <button key={c} type="button" className="ghost" onClick={() => { set("Project_Text", c); setChoices([]); setError(""); }}>{c}</button>
            ))}
          </div>
        )}
      </form>

      {results.length > 1 && (
        <div className="role-tabs" role="tablist">
          {results.map((x, i) => (
            <button key={x.posting.id} type="button" role="tab" aria-selected={i === roleTab} className={i === roleTab ? "active" : ""}
              onClick={() => setRoleTab(i)}>{x.role}</button>
          ))}
        </div>
      )}
      {results.map((x, i) => (
        <div key={x.posting.id} hidden={i !== roleTab}>
          <RoleResult role={x.role} result={x.result} posting={x.posting} user={user} />
        </div>
      ))}
    </>
  );
}

// Top 10 row actions: members can be messaged and requested; survey-directory crew can only be viewed.
function MemberActions({ c, user, postingId, compact, requested }) {
  const go = useContext(Nav);
  const startDM = useContext(DM);
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const done = sent || (requested && requested.has(c.email));
  return (<>
    <button className="ghost" onClick={() => openPerson(go, c.email || c.crew_id)}>Profile</button>
    {c.email && c.email !== user.email && <>
      <button className="ghost" onClick={() => startDM({ email: c.email, name: c.name })}>Message</button>
      {done ? <button className="ghost" disabled>Requested</button>
        : <button className="primary" onClick={() => setAsking(true)}>{compact ? "Request" : "Send Role Request"}</button>}</>}
    {asking && <RoleRequestModal to={c.email} name={c.name} viewer={user.email} postingId={postingId} onClose={() => setAsking(false)}
      onSent={(pid) => { if (!postingId || pid === postingId) setSent(true); }} />}
  </>);
}
const OnCrewCall = ({ c }) => (c.email ? <span className="who-tag on">On CrewCall</span> : <span className="who-tag">Survey directory</span>);

function AlsoOnCrewCall({ members, user, postingId, requested }) {
  if (!members || !members.length) return null;
  return (
    <div className="also-members">
      <h4>Also on CrewCall</h4>
      <p className="stat" style={{ marginTop: 0 }}>Members who fit this role but aren't in the top 10. You can message them or send a role request.</p>
      <ul className="person-list">{members.map((c) => (
        <li key={c.crew_id}>
          <span className="person"><Avatar src={c.photo} size={40} /><span><b>{c.name}</b>
            <span className="stat">{[c.grad_year && `Class of ${c.grad_year}`, `Predicted ${Number(c.predicted_score).toFixed(2)}`].filter(Boolean).join(" · ")}</span></span></span>
          <span className="row"><MemberActions c={c} user={user} postingId={postingId} requested={requested} /></span>
        </li>
      ))}</ul>
    </div>
  );
}

function RoleResult({ role, result, posting, user }) {
  const go = useContext(Nav);
  const crew = result.recommended_crew;
  return (
    <div className="card">
      <h3>{role} <span className="stat">Top {crew.length} by predicted performance</span></h3>
      <p className="hint">
        {result.eligible_count} people in the directory want this role and are eligible.
        {result.safety_filter_applied && " Only crew with FMTV-UT 101 safety training are shown."}
      </p>
      {!crew.length && <p className="stat">No one fits this role yet.</p>}
      {crew.length > 0 && <div className="table-scroll"><table className="top10">
        <thead><tr><th>#</th><th>Name</th><th>Year</th><th>Safety Training</th><th>Portfolio</th><th>Set Experience</th><th>Predicted Rating</th><th></th></tr></thead>
        <tbody>
          {crew.map((c, i) => (
            <Fragment key={c.crew_id}>
            <tr>
              <td>{i + 1}</td><td><span className="who-cell"><Avatar src={c.photo} size={32} /><span className="who-name">{c.name}<OnCrewCall c={c} />{/driver/i.test(role) && c.has_license == null && <span className="who-tag">License not confirmed</span>}</span></span></td><td>{c.year_in_school}</td><td>{c.safety_status}</td>
              <td>{yes(c.portfolio_seen)}</td><td>{yes(c.prior_set_experience)}</td>
              <td>{c.predicted_score ?? c.score}</td>
              <td><span className="row top-actions"><MemberActions c={c} user={user} postingId={posting.id} compact /></span></td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table></div>}
      <AlsoOnCrewCall members={result.members_eligible} user={user} postingId={posting.id} />
    </div>
  );
}

function usePostings() {
  const [list, setList] = useState(null);
  useEffect(() => { api("/api/postings").then(setList); }, []);
  return list;
}

// "2 applicants · 1 request pending · 0 booked" for a role you posted
const activityLine = (a) => a && [`${a.applicants} applicant${a.applicants === 1 ? "" : "s"}`,
  a.pending ? `${a.pending} request${a.pending === 1 ? "" : "s"} pending` : null, `${a.booked} booked`].filter(Boolean).join(" · ");
function usePostingStats(email) {
  const [stats, setStats] = useState({});
  useEffect(() => { if (email) api(`/api/me/posting_stats?email=${encodeURIComponent(email)}`).then(setStats).catch(() => {}); }, [email]);
  return stats;
}

function PostingList({ list: all, user, empty, statusOf, canDelete, compact, activityOf }) {
  const go = useContext(Nav);
  const [gone, setGone] = useState([]);          // postings deleted from this list
  const [asking, setAsking] = useState(null);    // the posting the "Delete this posting?" pop-up is about
  const [err, setErr] = useState("");
  const list = all && all.filter((p) => !gone.includes(p.id));
  if (!list) return <p className="stat">Loading…</p>;
  if (!list.length) return typeof empty === "string" ? <p className="stat">{empty}</p> : empty;
  async function remove(p) {
    try { await api(`/api/postings/${p.id}/delete`, { email: user.email }); setGone([...gone, p.id]); setAsking(null); setErr(""); }
    catch (x) { setErr(x.message); }
  }
  return (
    <>
      <table>
        <tbody>
          {list.map((p) => (
            <Fragment key={p.id}>
            <tr className={`dept-row ${DEPT_CLASS[roleDept(p.role_text)]}`}>
              <td><span className="rg-dept">{roleDept(p.role_text)}</span><br /><b>{p.role_text}</b>{p.producer_email.startsWith("sample.") && <> <span className="badge">Sample</span></>}{p.filled && <> <span className="badge ok">Filled</span></>}
                {!compact && p.project_title && <div className="stat">{p.project_title}</div>}
                {activityOf && activityOf(p) && <div className="stat activity">{activityLine(activityOf(p))}</div>}</td>
              {!compact && <td>{p.project_text}{p.location && <div className="stat">{p.location}</div>}</td>}
              {compact ? <td>{Number(p.hours_per_day)} h days</td>
                : <td>{p.start_date ? dateRange(p.start_date, p.end_date) : `${p.days} day${p.days > 1 ? "s" : ""}`} · {Number(p.hours_per_day)} h</td>}
              <td>{Number(p.pay_per_day) ? `$${Number(p.pay_per_day)}/day` : "Unpaid"}</td>
              {statusOf && (() => { const a = statusOf(p) || {}; return (
                <td className="status-cell"><span className={`badge st ${STAGE_CLASS[appStage(a).label] || ""}`}>{a.status === "Declined" ? "Declined" : appStage(a).label}</span>
                  {a.created_at && <div className="stat">{dateShort(a.created_at)}</div>}</td>); })()}
              <td><span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                <button className="ghost" onClick={() => go(`posting/${p.id}`)}>Open</button>
                {canDelete && <button type="button" className="pp-edit trash-btn" aria-label={`Delete ${p.role_text} posting`} title="Delete"
                  onClick={() => { setErr(""); setAsking(p); }}><TrashIcon /></button>}
              </span></td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      {asking && (
        <div className="modal-bg" onClick={() => setAsking(null)}>
          <div className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="del-title" style={{ marginTop: 0 }}>Delete this posting?</h2>
            <p className="stat"><b>{asking.role_text}</b>{asking.project_title ? ` on ${asking.project_title}` : ""}. Its applications and bookings are deleted too. This can't be undone.</p>
            {err && <p className="error">{err}</p>}
            <p className="row" style={{ marginTop: 16 }}>
              <button type="button" className="primary danger-fill" onClick={() => remove(asking)}>Delete</button>
              <button type="button" className="ghost" onClick={() => setAsking(null)}>Cancel</button>
            </p>
          </div>
        </div>
      )}
    </>
  );
}

const GENERIC = new Set(["assistant", "director", "and", "the", "of", "on", "set", "technical", "1st", "2nd"]);
const ROLE_SHORT = { pa: "production assistant", ac: "camera assistant", "1st ac": "1st camera assistant", "2nd ac": "2nd camera assistant",
  ad: "assistant director", "1st ad": "assistant director", "2nd ad": "2nd assistant director", dp: "director of photography",
  hmu: "hair makeup", bts: "photographer", upm: "line producer", "boom op": "boom operator", "script sup": "script supervisor" };
function roleMatches(roleText, wanted) {
  const expand = (t) => ROLE_SHORT[t.trim().toLowerCase()] || t.toLowerCase();
  const r = expand(roleText), w = expand(wanted);
  if (!w) return false;
  if (r.includes(w) || w.includes(r)) return true;
  const words = (t) => t.split(/[^a-z0-9]+/).filter((x) => x && !GENERIC.has(x));
  return words(w).some((x) => words(r).includes(x));
}

// Light page header shared by every signed-in page: title, one line, a campus photo fading in on the right.
function PageHeader({ title, sub, photo, pos, left, icon, children }) {
  return (
    <section className={`page-hero${photo.includes("/") ? " page-hero-fit" : ""}`} style={{ "--hero-photo": `url(${photo.includes("/") ? photo : `/banners/${photo}`})`, "--hero-pos": pos || "center", ...(left ? { "--hero-left": left } : {}) }}>
      <div className="page-hero-text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </section>
  );
}
// Friendly empty state: an icon in a soft circle, a line, and an optional button.
function EmptyState({ icon, title, text, action, onAction }) {
  return (
    <div className="empty-state">
      <span className="empty-ico" aria-hidden="true"><NavIcon name={icon} /></span>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {action && <button type="button" className="cta-quiet" onClick={onAction}>{action}</button>}
    </div>
  );
}
const STAGE_CLASS = { "Sent": "st-sent", "Viewed": "st-viewed", "Role Request": "st-request", "Booked": "st-booked",
  "Not Selected": "st-end", "You Declined": "st-end" };

// Department of a posted role, for the colored tag on Find a Role cards.
function roleDept(roleText) {
  for (const [dept, roles] of DEPARTMENTS) if (roles.some((r) => roleMatches(roleText || "", r))) return dept;
  return "Other";
}
const DEPT_CLASS = { "Producing": "d-prod", "Directing": "d-dir", "Camera": "d-cam", "Grip & Electric": "d-ge",
  "Art & Looks": "d-art", "Sound & Music": "d-sound", "Post-Production": "d-post", "Other": "d-other" };

function RoleCards({ list, empty, limit }) {
  const go = useContext(Nav);
  if (!list) return <p className="stat">Loading…</p>;
  if (!list.length) return <p className="find-empty">{empty}</p>;
  return (
    <ul className="role-grid">{list.slice(0, limit || list.length).map((p) => {
      const dept = roleDept(p.role_text);
      const pay = Number(p.pay_per_day);
      return (
        <li key={p.id}>
          <button type="button" className={`rg-card ${DEPT_CLASS[dept]}`} onClick={() => go(`posting/${p.id}`)}>
            <span className="rg-top">
              <span className="rg-dept">{dept}</span>
              {p.producer_email.startsWith("sample.") && <span className="badge">Sample</span>}
            </span>
            <b className="rg-role">{p.role_text}</b>
            <span className="rg-prod">{[p.project_title, p.project_text].filter(Boolean).join(" · ")}</span>
            <span className="rg-chips">
              {p.start_date && <span className="rg-chip">{dateRange(p.start_date, p.end_date)}</span>}
              <span className="rg-chip">{pay ? `$${pay}/day` : "Unpaid"}</span>
              {p.location && <span className="rg-chip">{p.location}</span>}
            </span>
            <span className="rg-open">Open</span>
          </button>
        </li>
      );
    })}</ul>
  );
}

const FIND_PAGE = 9;
function Discover({ user }) {
  const list = usePostings();
  const [wanted, setWanted] = useState(null);
  const [tab, setTab] = useState(() => sessionStorage.getItem("findTab") || "");
  const [shown, setShownRaw] = useState(() => Number(sessionStorage.getItem("findShown")) || FIND_PAGE);
  const setShown = (n) => { setShownRaw(n); sessionStorage.setItem("findShown", String(n)); };
  useEffect(() => {
    api(`/api/profile?email=${encodeURIComponent(user.email)}`)
      .then((r) => setWanted((r.roles_wanted || "").split(", ").filter(Boolean)))
      .catch(() => setWanted([]));
  }, [user.email]);
  const [mineApps, setMineApps] = useState(null);   // crew calls you already applied to, were asked to join, or are booked on
  useEffect(() => { api(`/api/me/applications?email=${encodeURIComponent(user.email)}`).then((l) => setMineApps(new Set(l.map((a) => a.posting_id)))).catch(() => setMineApps(new Set())); }, [user.email]);
  // Filled crew calls are hidden; ones you're already part of stay out of Matches (they live in My Applications)
  const open = list && mineApps ? list.filter((p) => p.producer_email !== user.email && !p.filled).sort((a, b) => b.id - a.id) : null;
  const picks = open && wanted ? open.filter((p) => !mineApps.has(p.id) && wanted.some((w) => roleMatches(p.role_text, w))) : null;
  const rest = open && picks ? open.filter((p) => !picks.includes(p)) : null;
  const active = tab || (picks && !picks.length ? "rest" : "picks");
  const pick = (t) => { setTab(t); setShown(FIND_PAGE); sessionStorage.setItem("findTab", t); };
  const current = active === "picks" ? picks : rest;
  return (
    <div className="find-page">
      <PageHeader title="Find a Role" photo="/photos/studio.jpg"
        sub="Crew calls from NYU student productions. See roles matched to your profile, or browse every recent posting.">
        <div className="find-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={active === "picks"} className={active === "picks" ? "on" : ""} onClick={() => pick("picks")}>
            Matches Your Roles{picks && <span className="find-count">{picks.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={active === "rest"} className={active === "rest" ? "on" : ""} onClick={() => pick("rest")}>
            Recent Postings{rest && <span className="find-count">{rest.length}</span>}
          </button>
        </div>
      </PageHeader>
      {active === "picks" && wanted && !wanted.length && (
        <p className="find-empty">Add the roles you want on <a href="#/account">your profile</a> to see matching crew calls here.</p>
      )}
      {!(active === "picks" && wanted && !wanted.length) && (
        <RoleCards list={current} limit={shown}
          empty={active === "picks" ? "Nothing matching your roles right now. Check back soon, or look through Recent Postings." : "No other open crew calls yet."} />
      )}
      {current && current.length > shown && (
        <div className="find-more"><button type="button" className="cta-quiet" onClick={() => setShown(shown + FIND_PAGE)}>Show More ({current.length - shown} left)</button></div>
      )}
    </div>
  );
}

function Search({ user, initial = "" }) {
  const list = usePostings();
  const [projects, setProjects] = useState([]);
  const [f, setF] = useState({ q: initial, role: "", project: "", from: "", location: "", paid: false });
  const kw = f.q.trim().toLowerCase();
  useEffect(() => { api("/api/options").then((o) => setProjects(o.project_suggestions)); }, []);
  const set = (k, v) => setF({ ...f, [k]: v });
  const hits = list && list.filter((p) =>
    (!kw || [p.role_text, p.project_title, p.project_text, p.location, p.director_name].some((t) => (t || "").toLowerCase().includes(kw)) || roleMatches(p.role_text, kw)) &&
    (!f.role || roleMatches(p.role_text, f.role)) &&
    (!f.project || (p.project_text || "").toLowerCase().includes(f.project.toLowerCase())) &&
    (!f.from || !p.start_date || p.start_date >= f.from) &&
    (!f.location || (p.location || "").toLowerCase().includes(f.location.toLowerCase())) &&
    (!f.paid || Number(p.pay_per_day) > 0));
  return (
    <div className="page">
    <PageHeader title="Search Crew Calls" icon="search" photo="9.jpg" sub="Filter every open crew call by role, project, place and date." />
    <div className="card">
      <label className="f">Keyword<input placeholder="Role, project, director or place" value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
      <div className="grid3" style={{ marginTop: 12 }}>
        <label className="f">Role<input placeholder="e.g. Gaffer" value={f.role} onChange={(e) => set("role", e.target.value)} /></label>
        <label className="f">Class or Project Type<input list="search-projects" value={f.project} onChange={(e) => set("project", e.target.value)} />
          <datalist id="search-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist></label>
        <label className="f">Location<input placeholder="e.g. Brooklyn" value={f.location} onChange={(e) => set("location", e.target.value)} /></label>
        <label className="f">Shooting On or After<input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} /></label>
      </div>
      <label className="row check"><input type="checkbox" checked={f.paid} onChange={(e) => set("paid", e.target.checked)} /> Paid roles only</label>
      <p className="stat" style={{ marginTop: 16 }}>{hits ? `${hits.length} crew call${hits.length === 1 ? "" : "s"}` : ""}</p>
      <PostingList list={hits} user={user} empty="No crew calls match. Try fewer filters." />
    </div>
    </div>
  );
}

const NOTIF_ICON = { applicant: "apps", booked: "post", match: "discover", request: "messages", viewed: "apps" };
// Where an application is: Sent -> Viewed -> Role Request -> Booked (or an end state).
const APP_STEPS = ["Sent", "Viewed", "Role Request", "Booked"];
function appStage(a) {
  if (!a) return { step: 0, label: "Sent" };
  if (a.status === "Booked") return { step: 3, label: "Booked", ok: true };
  if (a.status === "Not Selected") return { step: a.viewed_at ? 1 : 0, label: "Not Selected", end: true };
  if (a.status === "Declined") return { step: 2, label: "You Declined", end: true };
  if (a.status === "Requested" || a.request_sent_at) return { step: 2, label: "Role Request" };
  if (a.viewed_at) return { step: 1, label: "Viewed" };
  return { step: 0, label: "Sent" };
}
function AppTracker({ app }) {
  const st = appStage(app);
  return (
    <ol className={`app-track${st.end ? " ended" : ""}`}>
      {APP_STEPS.map((label, i) => (
        <li key={label} className={i < st.step || (i === st.step && !st.end) ? "done" : ""} aria-current={i === st.step ? "step" : undefined}>
          <span className="app-dot">{i < st.step || (i === st.step && st.ok) ? "✓" : i + 1}</span>
          <span className="app-label">{i === st.step && st.end ? st.label : label}</span>
        </li>
      ))}
    </ol>
  );
}
const requestLabel = (status) => ({ Requested: "Request Sent", Booked: "Booked", Declined: "Declined" }[status] || status);
function Notifications({ user, onSeen }) {
  const go = useContext(Nav);
  const [list, setList] = useState(null);
  const [seen] = useState(() => localStorage.getItem(seenKey(user.email)) || "");
  useEffect(() => {
    api(`/api/notifications?email=${encodeURIComponent(user.email)}`).then((l) => {
      setList(l);
      if (l.length) localStorage.setItem(seenKey(user.email), l[0].at);
      onSeen();
    });
  }, [user.email]);
  return (
    <div className="page">
    <PageHeader title="Notifications" icon="notifications" photo="7.jpg" sub="Applications, role requests and bookings, newest first." />
    <div className="card">
      {!list ? <p className="stat">Loading…</p> : !list.length ? <EmptyState icon="notifications" title="Nothing new yet"
        text="When someone applies to your roles or a production answers you, it shows up here." action="Find a Role" onAction={() => go("discover")} /> : (
        <ul className="notif-list">
          {list.map((n, i) => (
            <li key={i}>
              <button type="button" className={n.at > seen ? "new" : ""} onClick={() => go(`posting/${n.posting_id}`)}>
                <span className={`pp-ico n-${n.kind}`}><NavIcon name={NOTIF_ICON[n.kind] || "notifications"} /></span>
                <span className="notif-text">{n.text}</span>
                <span className="stat">{timeShort(n.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
    </div>
  );
}

function MyPostings({ user }) {
  const go = useContext(Nav);
  const list = usePostings();
  const stats = usePostingStats(user.email);
  // One group per production (same title, type and dates), newest production first.
  const groups = [];
  for (const p of (list || []).filter((x) => x.producer_email === user.email).sort((a, b) => b.id - a.id)) {
    const key = [p.project_title || p.project_text, p.project_text, p.start_date, p.end_date].join("|");
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push(g = { key, title: p.project_title || p.project_text || "Untitled production", type: p.project_title ? p.project_text : "",
      dates: p.start_date ? dateRange(p.start_date, p.end_date) : "", location: p.location, items: [] });
    g.items.push(p);
  }
  return (
    <div className="page">
      <PageHeader title="Roles You Posted" icon="post" photo="/photos/slate.jpg" pos="60% 40%" sub="Open a role to see applicants and suggested crew." />
      {!list ? <p className="stat">Loading…</p> : !groups.length ? <div className="card"><EmptyState icon="post" title="No roles posted yet"
        text="Post a role for your production and we'll suggest the top 10 crew for it." action="Post a Role" onAction={() => go("post")} /></div>
        : groups.map((g) => (
          <section key={g.key} className="card prod-group">
            <div className="prod-head">
              <h3>{g.title}</h3>
              <span className="stat">{[g.type, g.dates, g.location].filter(Boolean).join(" · ")}</span>
              <span className="badge">{g.items.length} role{g.items.length === 1 ? "" : "s"}</span>
            </div>
            <PostingList list={g.items} user={user} canDelete compact activityOf={(p) => stats[p.id]} empty="All roles in this production were deleted." />
          </section>
        ))}
    </div>
  );
}

// Role requests waiting on you: a production asked you to join their crew call. Accept books you.
function RoleRequests({ apps, list, user, onAnswered }) {
  const go = useContext(Nav);
  const [msg, setMsg] = useState("");
  const open = apps && list ? apps.filter((a) => a.status === "Requested").map((a) => ({ a, p: list.find((x) => x.id === a.posting_id) })).filter((x) => x.p) : [];
  async function respond(pid, accept) {
    try {
      await api(`/api/postings/${pid}/respond`, { email: user.email, accept });
      onAnswered(await api(`/api/me/applications?email=${encodeURIComponent(user.email)}`));
      setMsg(accept ? "You're booked. The production will reach out with details." : "Request declined.");
    } catch (x) { setMsg(x.message); }
  }
  if (!open.length && !msg) return null;
  return (
    <div className="card role-requests">
      <div className="pp-section-head"><h3>Role Requests</h3></div>
      <p className="stat" style={{ marginTop: 0 }}>Productions that asked you to join their crew call. Accept to get booked.</p>
      {msg && <p className="success">{msg}</p>}
      <ul className="person-list">{open.map(({ a, p }) => (
        <li key={p.id}>
          <button type="button" className="person" onClick={() => go(`posting/${p.id}`)}>
            <span><b>{p.role_text}</b><span className="stat">{[p.project_title, p.start_date && dateRange(p.start_date, p.end_date), Number(p.pay_per_day) ? `$${Number(p.pay_per_day)}/day` : "Unpaid"].filter(Boolean).join(" · ")}</span></span>
          </button>
          <span className="row" style={{ gap: 8 }}>
            <button className="primary" onClick={() => respond(p.id, true)}>Accept</button>
            <button className="ghost" onClick={() => respond(p.id, false)}>Decline</button>
          </span>
        </li>
      ))}</ul>
    </div>
  );
}

function MyApplications({ user }) {
  const go = useContext(Nav);
  const list = usePostings();
  const [apps, setApps] = useState(null);
  useEffect(() => { api(`/api/me/applications?email=${encodeURIComponent(user.email)}`).then(setApps); }, [user.email]);
  const byId = Object.fromEntries((apps || []).map((a) => [a.posting_id, a]));
  const mine = list && apps ? apps.map((a) => list.find((p) => p.id === a.posting_id)).filter(Boolean) : null;
  return (
    <div className="page">
      <PageHeader title="My Applications" icon="apps" photo="/photos/operator.jpg" pos="85% 52%" left="58%" sub="Every role you applied to or were asked to join, and where each one stands." />
      {mine && mine.length > 0 && (
        <div className="stage-key">{["Sent", "Viewed", "Role Request", "Booked"].map((k) => (
          <span key={k} className={`badge st ${STAGE_CLASS[k]}`}>{k} <b>{(apps || []).filter((a) => appStage(a).label === k).length}</b></span>))}</div>
      )}
      <RoleRequests apps={apps} list={list} user={user} onAnswered={setApps} />
      <div className="card">
        <PostingList list={mine} user={user} statusOf={(p) => byId[p.id]}
          empty={<EmptyState icon="apps" title="No applications yet" text="Find a role that fits and apply in a minute." action="Find a Role" onAction={() => go("discover")} />} />
      </div>
    </div>
  );
}

// One crew call on its own page (linked from a conversation about it).
// Your own posting on its own page: the post, its applicants, and the model's suggested crew, each in its own section.
function ManagePosting({ posting: initial, user, siblings = [] }) {
  const go = useContext(Nav);
  const [posting, setPosting] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);   // bumped after an edit, so the top 10 is ranked again
  const startDM = useContext(DM);
  const [apps, setApps] = useState(null);
  const [top, setTop] = useState(null);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api(`/api/postings/${posting.id}/interest`).then(setApps);
    api(`/api/postings/${posting.id}/read`, { email: user.email }).catch(() => {});
    api(`/api/postings/${posting.id}/applicants/viewed`, { email: user.email }).catch(() => {});
    setTop(null);
    api(`/api/postings/${posting.id}/suggested`).then(setTop).catch((x) => setTop({ error: x.message }));
  }, [posting.id, version]);
  const pay = Number(posting.pay_per_day) ? `$${Number(posting.pay_per_day)}/day` : "Unpaid";
  async function remove() {
    try { await api(`/api/postings/${posting.id}/delete`, { email: user.email }); go("mine"); } catch (x) { setErr(x.message); }
  }
  const bookedList = (apps || []).filter((a) => a.status === "Booked");
  const tabKey = `roleTab:${posting.id}`;
  const [picked, setPicked] = useState(() => sessionStorage.getItem(tabKey));   // remembered for Back
  const pickView = (v) => { setPicked(v); sessionStorage.setItem(tabKey, v); };
  const applied = (apps || []).filter((a) => !a.requested && a.status !== "Booked");
  const requests = (apps || []).filter((a) => a.requested && a.status !== "Booked");
  const requestedSet = new Set((apps || []).filter((a) => a.requested).map((a) => a.email));
  const view = picked || (applied.length ? "applicants" : "suggested");
  const booked = (apps || []).filter((a) => a.status === "Booked").length;
  return (
    <>
      <div className="card">
        <div className="row" style={{ justifyContent: "flex-end", gap: 4, marginBottom: 4 }}>
          <button type="button" className="pp-edit" aria-label="Edit this posting" title="Edit" onClick={() => setEditing(true)}><PencilIcon /></button>
          <button type="button" className="pp-edit trash-btn" aria-label="Delete this posting" title="Delete" onClick={() => setAsking(true)}><TrashIcon /></button>
        </div>
        {siblings.length > 1 && (
          <div className="role-tabs sibling-roles" role="tablist" aria-label="Roles in this production">
            {siblings.map((r) => (
              <button key={r.id} type="button" role="tab" aria-selected={r.id === posting.id} className={r.id === posting.id ? "active" : ""}
                onClick={() => { if (r.id !== posting.id) { REPLACING = true; window.location.replace(`#/posting/${r.id}`); } }}>{r.role_text}</button>
            ))}
          </div>
        )}
        <h2 className="pd-title">{posting.role_text}{(posting.filled || bookedList.length > 0) && <> <span className="badge ok">Filled</span></>}</h2>
        <p className="pd-sub">{[posting.project_title, posting.project_text].filter(Boolean).join(" · ")}</p>
        {posting.logline && <p className="pd-desc">{posting.logline}</p>}
        <PostingFacts posting={posting} />
        {posting.details && <p style={{ marginTop: 12 }}>{posting.details}</p>}
      </div>

      <div className="find-tabs role-tabs-bar" role="tablist">
        {[["suggested", "Suggested Crew", null], ["applicants", "Applicants", applied.length], ["requests", "Requests", requests.length],
          ["booked", "Booked", bookedList.length]].map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "on" : ""} onClick={() => pickView(id)}>
            {label}{n != null && <span className="find-count">{apps ? n : "…"}</span>}</button>
        ))}
      </div>

      {view === "booked" && (
        <div id="sec-booked" className="card">
          <div className="pp-section-head"><h3>Booked Crew</h3></div>
          {!bookedList.length && <p className="stat">No one is booked yet. When someone accepts your request, they show up here.</p>}
          <ul className="person-list">{bookedList.map((i) => (
            <li key={i.email}>
              <button type="button" className="person" onClick={() => openPerson(go, i.email)}>
                <Avatar src={i.photo} size={48} />
                <span><b>{i.display_name}</b><span className="stat">{[i.grad_year && `Class of ${i.grad_year}`, i.roles_wanted].filter(Boolean).join(" · ")}</span></span>
              </button>
              <span className="badge ok">Booked</span>
              <button className="ghost" onClick={() => startDM({ email: i.email, name: i.display_name, photo: i.photo })}>Message</button>
            </li>
          ))}</ul>
        </div>
      )}

      {view === "requests" && (
        <div id="sec-requests" className="card">
          <div className="pp-section-head"><h3>Requests Sent</h3></div>
          <p className="stat" style={{ marginTop: 0 }}>{requests.length ? "People you asked to join this crew call." : "You haven't sent any role requests yet. Send one from Suggested Crew."}</p>
          <ul className="person-list">{requests.map((i) => (
            <li key={i.email}>
              <button type="button" className="person" onClick={() => openPerson(go, i.email)}>
                <Avatar src={i.photo} size={48} />
                <span><b>{i.display_name}</b><span className="stat">{[i.grad_year && `Class of ${i.grad_year}`, i.roles_wanted].filter(Boolean).join(" · ")}</span></span>
              </button>
              <span className={`badge ${i.status === "Booked" ? "ok" : ""}`}>{{ Requested: "Pending", Booked: "Accepted", Declined: "Declined" }[i.status] || i.status}</span>
              <button className="ghost" onClick={() => startDM({ email: i.email, name: i.display_name, photo: i.photo })}>Message</button>
            </li>
          ))}</ul>
        </div>
      )}
      {view === "applicants" && <div id="sec-applicants" className="card">
        <div className="pp-section-head"><h3>Applicants</h3></div>
        {apps && (applied.length ? (
          <ul className="person-list">{applied.map((i) => (
            <li key={i.email}>
              <button type="button" className="person" onClick={() => openPerson(go, i.email)}>
                <Avatar src={i.photo} size={48} />
                <span><b>{i.display_name}</b><span className="stat">{[i.grad_year && `Class of ${i.grad_year}`, i.roles_wanted].filter(Boolean).join(" · ")}</span>
                  {i.note && <span className="stat note">“{i.note}”</span>}</span>
              </button>
              <span className={`badge ${i.status === "Booked" ? "ok" : ""}`}>{i.requested ? requestLabel(i.status) : (i.status || "Applied")}</span>
              {!i.requested && (i.status === "Applied" || i.status === "Not Selected") && (
                <button className="ghost" title={i.status === "Not Selected" ? "Undo" : "Let them know the role went to someone else"}
                  onClick={async () => setApps(await api(`/api/postings/${posting.id}/applicants/status`,
                    { email: user.email, applicant: i.email, status: i.status === "Not Selected" ? "Applied" : "Not Selected" }))}>
                  {i.status === "Not Selected" ? "Undo" : "Not Selected"}</button>)}
              <button className="ghost" onClick={() => openPerson(go, i.email)}>Profile</button>
            </li>
          ))}</ul>
        ) : <p className="stat">No applications yet.</p>)}
      </div>}

      {view === "suggested" && <div id="sec-suggested" className="card">
        <div className="pp-section-head"><h3>Suggested Crew</h3></div>
        {!top ? <p className="stat">Finding the best matches…</p> : top.error ? <p className="error">{top.error}</p> : (<>
          <p className="stat" style={{ marginTop: 0 }}>Top {top.recommended_crew.length} of {top.eligible_count} eligible, ranked by the model.</p>
          <ol className="person-list ranked">{top.recommended_crew.map((c) => (
            <li key={c.crew_id}>
              <button type="button" className="person" onClick={() => openPerson(go, c.email || c.crew_id)}>
                <Avatar src={c.photo} size={40} />
                <span><b>{c.name}</b><span className="stat">{[c.grad_year ? `Class of ${c.grad_year}` : c.school_year, c.safety_status === "Completed" && "Safety trained",
                  c.portfolio_seen ? "Has a reel" : null, c.prior_set_experience ? "Set experience" : null].filter(Boolean).join(" · ")}</span></span>
              </button>
              <OnCrewCall c={c} />
              <span className="stat">{Number(c.predicted_score).toFixed(2)}</span>
              <span className="row top-actions"><MemberActions c={c} user={user} postingId={posting.id} requested={requestedSet} /></span>
            </li>
          ))}</ol>
          <AlsoOnCrewCall members={top.members_eligible} user={user} postingId={posting.id} requested={requestedSet} />
        </>)}
      </div>}

      {editing && <EditPostingModal posting={posting} user={user} onClose={() => setEditing(false)}
        onSaved={(p) => { setPosting(p); setEditing(false); setVersion(version + 1); }} />}
      {asking && (
        <div className="modal-bg" onClick={() => setAsking(false)}>
          <div className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title2" onClick={(e) => e.stopPropagation()}>
            <h2 id="del-title2" style={{ marginTop: 0 }}>Delete this posting?</h2>
            <p className="stat">Its applications and bookings are deleted too. This can't be undone.</p>
            {err && <p className="error">{err}</p>}
            <p className="row" style={{ marginTop: 16 }}>
              <button type="button" className="primary danger-fill" onClick={remove}>Delete</button>
              <button type="button" className="ghost" onClick={() => setAsking(false)}>Cancel</button>
            </p>
          </div>
        </div>
      )}
    </>
  );
}

// Edit a crew call you posted: same details as the Post a Role form; saving re-ranks the top 10.
function EditPostingModal({ posting, user, onClose, onSaved }) {
  const [f, setF] = useState({
    project_title: posting.project_title || "", logline: posting.logline || "", director_name: posting.director_name || "",
    start_date: posting.start_date || "", end_date: posting.end_date || "", location: posting.location || "",
    hours_per_day: Number(posting.hours_per_day) || 0, pay_per_day: Number(posting.pay_per_day) || 0,
    crew_size: Number(posting.crew_size) || 0, needs_license: !!posting.needs_license,
    details: posting.details || "", other_contact: posting.other_contact || "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setF({ ...f, [k]: v });
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  async function save(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try { onSaved(await api(`/api/postings/${posting.id}/edit`, { email: user.email, ...f })); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal edit-posting" role="dialog" aria-modal="true" aria-labelledby="edit-post-title" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="modal-head"><h2 id="edit-post-title">Edit {posting.role_text}</h2><button type="button" className="x-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="grid2">
          <label className="f">Project Title<input required value={f.project_title} onChange={(e) => set("project_title", e.target.value)} /></label>
          <label className="f">Director's Name<input value={f.director_name} onChange={(e) => set("director_name", e.target.value)} /></label>
        </div>
        <label className="f" style={{ marginTop: 12 }}>1-Sentence Logline<input value={f.logline} onChange={(e) => set("logline", e.target.value)} /></label>
        <div className="grid2" style={{ marginTop: 12 }}>
          <label className="f">Start Date<input type="date" required value={f.start_date} onChange={(e) => set("start_date", e.target.value)} /></label>
          <label className="f">End Date<input type="date" required value={f.end_date} onChange={(e) => set("end_date", e.target.value)} /></label>
          <label className="f">Location<input placeholder="e.g. Brooklyn, NY" value={f.location} onChange={(e) => set("location", e.target.value)} /></label>
          <label className="f">Hours Per Day<NumInput value={f.hours_per_day} onChange={(v) => set("hours_per_day", v)} /></label>
          <label className="f">Pay ($ per day, 0 = Unpaid)<NumInput value={f.pay_per_day} onChange={(v) => set("pay_per_day", v)} /></label>
          <label className="f">Crew Size<NumInput value={f.crew_size} onChange={(v) => set("crew_size", v)} /></label>
        </div>
        <label className="row check" style={{ marginTop: 12 }}><input type="checkbox" checked={f.needs_license} onChange={(e) => set("needs_license", e.target.checked)} /> Needs a driver's license</label>
        <label className="f" style={{ marginTop: 12 }}>Contact Information<input value={f.other_contact} onChange={(e) => set("other_contact", e.target.value)} /></label>
        <label className="f" style={{ marginTop: 12 }}>Additional Details<textarea value={f.details} onChange={(e) => set("details", e.target.value)} /></label>
        {err && <p className="error">{err}</p>}
        <p className="row" style={{ marginTop: 16 }}>
          <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save and Update Top 10"}</button>
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        </p>
      </form>
    </div>
  );
}

function PostingPage({ id, user }) {
  const list = usePostings();
  const go = useContext(Nav);
  const posting = list && list.find((p) => p.id === id);
  if (posting && user.email && posting.producer_email === user.email) {
    // Other roles posted together for the same production (same title and dates), so you can switch between them
    const siblings = list.filter((p) => p.producer_email === user.email && (p.project_title || "") === (posting.project_title || "")
      && p.start_date === posting.start_date && p.end_date === posting.end_date
      && Math.abs(new Date(p.created_at) - new Date(posting.created_at)) < 5000).sort((a, b) => a.id - b.id);
    return <ManagePosting key={posting.id} posting={posting} user={user} siblings={siblings} />;
  }
  return (
    <div className="card">
      {!list ? <p className="stat">Loading…</p>
        : posting ? <PostingDetail posting={posting} user={user} />
        : <><p className="stat">This crew call isn't open anymore.</p><button className="ghost" onClick={() => go("discover")}>Browse Open Crew Calls</button></>}
    </div>
  );
}

const dateShort = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function timeShort(iso) {
  if (!iso) return "";
  const d = new Date(iso), now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Messages({ user, target, onRead }) {
  const [convos, setConvos] = useState(null);
  const [active, setActive] = useState(target ? target.email : null);
  const [thread, setThread] = useState(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const endRef = useRef(null);
  const loadList = () => api(`/api/dms?email=${encodeURIComponent(user.email)}`).then((l) => { setConvos(l); onRead && onRead(l); });
  const loadThread = (other) => api(`/api/dms/thread?email=${encodeURIComponent(user.email)}&with=${encodeURIComponent(other)}`).then(setThread);
  useEffect(() => { loadList(); }, [user.email]);
  useEffect(() => { if (active) loadThread(active).then(loadList); }, [active]);
  useEffect(() => { endRef.current && endRef.current.scrollIntoView({ block: "end" }); }, [thread]);

  // A new conversation started from a crew call or profile shows up at the top before the first message.
  const list = convos ? [...convos] : [];
  if (target && !list.some((c) => c.email === target.email)) {
    const known = thread && thread.with && thread.with.email === target.email ? thread.with : null;
    list.unshift({ email: target.email, display_name: (known && known.display_name) || target.name || target.email,
      photo: (known && known.photo) || target.photo, last_text: "New conversation", unread: 0 });
  }
  const context = thread && [...thread.messages].reverse().find((m) => m.posting_id && m.role_text);
  const pendingPosting = target && target.email === active && target.posting;
  const go = useContext(Nav);
  const postingId = (context && context.posting_id) || (pendingPosting && pendingPosting.id);
  const ownPosting = (pendingPosting && pendingPosting.producer_email === user.email) || (context && context.producer_email === user.email);

  async function send() {
    setErr("");
    try {
      await api("/api/dms", { email: user.email, to: active, text, posting_id: (pendingPosting && pendingPosting.id) || (context && context.posting_id) });
      setText(""); await loadThread(active); loadList();
    } catch (e) { setErr(e.message); }
  }

  return (
    <>
    <PageHeader title="Messaging" icon="messages" photo="/photos/neon.jpg" left="50%" pos="center" sub="Talk with productions and crew about a role." />
    <div className="card dm">
      <aside className="dm-list">
        {convos && !list.length && <EmptyState icon="messages" title="No messages yet" text="Message a production from any role, or a person from their profile." />}
        {list.map((c) => (
          <button key={c.email} className={`dm-row ${active === c.email ? "on" : ""}`} onClick={() => setActive(c.email)}>
            <Avatar src={c.photo} size={44} />
            <span className="dm-row-text">
              <span className="dm-row-top"><b>{c.display_name}</b><span className="stat">{timeShort(c.last_at)}</span></span>
              <span className={`dm-snippet ${c.unread ? "unread" : ""}`}>{c.last_from_me ? "You: " : ""}{c.last_text}</span>
            </span>
            {c.unread > 0 && <span className="dot" />}
          </button>
        ))}
      </aside>
      <section className="dm-thread">
        {!active ? <p className="stat dm-empty">Pick a conversation.</p> : (
          <>
            <div className="dm-head">
              <Avatar src={thread && thread.with.photo} size={36} /><b>{thread ? thread.with.display_name : ""}</b>
              {thread && <button type="button" className="ghost" style={{ marginLeft: "auto" }} onClick={() => openPerson(go, active)}>View Profile</button>}
            </div>
            {(context || pendingPosting) && (() => {
              const c = context || { role_text: pendingPosting.role_text, project_title: pendingPosting.project_title, project_text: pendingPosting.project_text, start_date: pendingPosting.start_date, end_date: pendingPosting.end_date, location: pendingPosting.location };
              return (
                <div className="dm-context">
                  <span className="dm-context-text">
                    <b>{c.role_text}{c.project_title && ` · ${c.project_title}`}</b>
                    <span className="stat">{[c.project_text, c.start_date && dateRange(c.start_date, c.end_date), c.location].filter(Boolean).join(" · ")}</span>
                  </span>
                  {postingId && <button className="ghost" onClick={() => go(`posting/${postingId}`)}>
                    View Role</button>}
                </div>
              );
            })()}
            <div className="dm-msgs">
              {thread && thread.messages.map((m) => (
                <div key={m.id} className={`bubble-row ${m.sender === user.email ? "mine" : ""}`}>
                  <div className="bubble">{m.text}</div>
                  <span className="bubble-time">{timeShort(m.created_at)}</span>
                </div>
              ))}
              {thread && !thread.messages.length && <p className="stat">No messages yet. Write one below to start the conversation.</p>}
              <div ref={endRef} />
            </div>
            <div className="dm-input">
              <input placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) send(); }} />
              <button className="primary" disabled={!text.trim()} onClick={send}>Send</button>
            </div>
            {err && <p className="error">{err}</p>}
          </>
        )}
      </section>
    </div>
    </>
  );
}

// "Posted by" row on a crew call: the poster's photo and name, opening their profile.
function PosterRow({ email }) {
  const go = useContext(Nav);
  const [who, setWho] = useState(null);
  const [photo, setPhoto] = useState(null);
  useEffect(() => {
    api(`/api/me?email=${encodeURIComponent(email)}`).then(setWho).catch(() => setWho({}));
    api(`/api/profile?email=${encodeURIComponent(email)}`).then((pr) => setPhoto(pr.photo || null)).catch(() => {});
  }, [email]);
  const name = (who && who.display_name) || email;
  return (
    <button type="button" className="poster-row" onClick={() => openPerson(go, email)}>
      <Avatar src={photo} size={44} />
      <span><span className="stat">Posted by</span><b>{name}</b></span>
      <span className="link poster-link">View Profile</span>
    </button>
  );
}

function ApplyModal({ posting, user, onClose, onDone }) {
  const go = useContext(Nav);
  const [prof, setProf] = useState(null);
  const [note, setNote] = useState("");
  const [available, setAvailable] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api(`/api/profile?email=${encodeURIComponent(user.email)}`).then(setProf); }, [user.email]);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const dates = posting.start_date ? dateRange(posting.start_date, posting.end_date) : "";
  async function submit() {
    setErr("");
    if (dates && !available) { setErr("Please confirm you're available for the shoot dates."); return; }
    try { onDone(await api(`/api/postings/${posting.id}/interest`, { email: user.email, note })); }
    catch (e) { setErr(e.message); }
  }
  const exps = [...((prof && prof.experiences) || [])].sort(byRecent);
  const roles = ((prof && prof.roles_wanted) || "").split(", ").filter(Boolean);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal apply-modal" role="dialog" aria-modal="true" aria-labelledby="apply-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><h2 id="apply-title" style={{ margin: 0 }}>Apply to {posting.role_text}</h2>
            <p className="pd-sub" style={{ marginTop: 4 }}>{[posting.project_title, posting.project_text].filter(Boolean).join(" · ")}{dates && ` · ${dates}`}</p></div>
          <button type="button" className="x-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>

        <div className="apply-me">
          <Avatar src={(prof && prof.photo) || user.photo} size={52} />
          <span><b>{user.display_name}</b>
            <span className="stat">{[user.email, user.phone, user.grad_year && `Class of ${user.grad_year}`].filter(Boolean).join(" · ")}</span></span>
        </div>

        <div className="apply-block">
          <div className="apply-block-head"><h3>What the production sees</h3>
            <button type="button" className="link" onClick={() => { onClose(); go("account"); }}>View my full profile</button></div>
          {!prof ? <p className="stat">Loading…</p> : (<>
            <dl className="apply-dl">
              <div><dt>Roles</dt><dd>{roles.length ? <span className="chips">{roles.map((r) => <span key={r} className="chip on static">{r}</span>)}</span> : "None added"}</dd></div>
              <div><dt>Safety Training</dt><dd>{prof.safety_status || "Not given"}</dd></div>
              <div><dt>Recent Experience</dt><dd>{exps.length
                ? <ul className="apply-exp">{exps.slice(0, 3).map((x, k) => <li key={k}><b>{x.role}</b> · {x.project}{x.director && <span className="stat">, dir. {x.director}</span>}</li>)}</ul>
                : <span className="stat">No set experience on your profile yet.</span>}</dd></div>
            </dl>
          </>)}
        </div>

        <label className="f"><span>Note to the Production <span className="stat">(Optional)</span></span>
          <textarea placeholder="Why you're a fit, or anything they should know" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {dates && (
          <label className="avail-check">
            <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
            <span>I'm available for the shoot dates ({dates})<span className="req">*</span></span>
          </label>
        )}
        {err && <p className="error">{err}</p>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
          <button className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={dates && !available} onClick={submit}>Submit Application</button>
        </div>
      </div>
    </div>
  );
}

function PostingDetail({ posting, user, inList }) {
  const startDM = useContext(DM);
  const go = useContext(Nav);
  const [applying, setApplying] = useState(false);
  const [justApplied, setJustApplied] = useState(false);

  const [interested, setInterested] = useState([]);
  const mine = user.email && user.email === posting.producer_email;
  const myApp = interested.find((i) => i.email === user.email);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [answer, setAnswer] = useState("");
  useEffect(() => {
    api(`/api/postings/${posting.id}/interest`).then(setInterested);
    if (user.email) api(`/api/postings/${posting.id}/read`, { email: user.email });
  }, [posting.id]);
  async function respond(accept) {
    try {
      await api(`/api/postings/${posting.id}/respond`, { email: user.email, accept });
      setInterested(await api(`/api/postings/${posting.id}/interest`));
      setAnswer(accept ? "You're booked. The production will reach out with details." : "Request declined.");
    } catch (x) { alert(x.message); }
  }
  if (removed) return <div className="panel"><p className="success">Crew call removed. It will be gone from the list next time you open this page.</p></div>;

  return (
    <div className={inList ? "panel" : "posting-view"}>
      <h2 className="pd-title">{posting.role_text}</h2>
      <p className="pd-sub">{[posting.project_title, posting.project_text].filter(Boolean).join(" · ")}</p>
      {posting.logline ? <p className="pd-desc">{posting.logline}</p>
        : posting.description && !/^Shooting /.test(posting.description) && <p className="pd-desc">{posting.description}</p>}
      <PostingFacts posting={posting} />
      {posting.details && <p className="pd-desc">{posting.details}</p>}
      {mine ? (
        <>
          <h3 style={{ marginTop: 18 }}>Applicants ({interested.length})</h3>
          {interested.length ? (
            <table><tbody>{interested.map((i) => (
              <tr key={i.email}>
                <td><span className="who-cell"><Avatar src={i.photo} size={36} /><span><button type="button" className="link name-link" onClick={() => openPerson(go, i.email)}>{i.display_name}</button>
                  <div className="stat">Class of {i.grad_year}</div></span></span></td>
                <td>{i.roles_wanted}<div className="stat">Safety: {i.safety_status || "Not given"}</div></td>
                <td>{i.note || <span className="stat">No note</span>}
                  {i.portfolio_url && <div><a href={i.portfolio_url} target="_blank" rel="noreferrer">Portfolio</a></div>}</td>
                <td><span className={`badge ${i.status === "Booked" ? "ok" : ""}`}>{i.requested ? requestLabel(i.status) : (i.status || "Applied")}</span></td>
                <td><button className="ghost" onClick={() => openPerson(go, i.email)}>Profile</button></td>
              </tr>
            ))}</tbody></table>
          ) : <p className="stat">No applicants yet.</p>}
        </>
      ) : (
        <>
        <PosterRow email={posting.producer_email} />
        <div className="row" style={{ marginTop: 14, marginBottom: 18 }}>
          {myApp && myApp.status === "Requested" ? (
            <div className="request-box">
              <span><b>You've been asked to join this crew call.</b>{myApp.note && <span className="stat note"> “{myApp.note}”</span>}</span>
              <span className="row" style={{ gap: 8 }}>
                <button className="primary" onClick={() => respond(true)}>Accept</button>
                <button className="ghost" onClick={() => respond(false)}>Decline</button>
              </span>
            </div>)
            : myApp && !myApp.requested ? null
            : myApp ? <span className={`badge ${myApp.status === "Booked" ? "ok" : ""}`}>{myApp.status === "Booked" ? "Booked" : myApp.status === "Declined" ? "Declined" : "Applied"}</span>
            : <button className="primary" onClick={() => setApplying(true)}>Apply</button>}
          <button className="ghost" onClick={() => startDM({ email: posting.producer_email, name: posting.producer_email, posting })}>
            Message the Production</button>
        </div>
        </>
      )}
      {answer && <p className="success">{answer}</p>}
      {!mine && myApp && !myApp.requested && (
        <section className="my-app">
          <div className="my-app-head"><h3>Your Application</h3>
            <span className={`badge ${appStage(myApp).ok ? "ok" : ""}`}>{appStage(myApp).label}</span></div>
          {myApp.created_at && <p className="stat" style={{ margin: "0 0 10px" }}>Sent {dateShort(myApp.created_at)}</p>}
          <AppTracker app={myApp} />
          {myApp.note ? <blockquote className="my-app-note">{myApp.note}</blockquote> : <p className="stat">You didn't add a note.</p>}
          <p className="stat" style={{ marginBottom: 0 }}>The production also sees your profile.{" "}
            <button type="button" className="link" onClick={() => go("account")}>View your profile</button></p>
        </section>
      )}
      {applying && <ApplyModal posting={posting} user={user} onClose={() => setApplying(false)}
        onDone={(l) => { setInterested(l); setApplying(false); setJustApplied(true); }} />}
      {justApplied && (
        <div className="applied-note">
          <span><b>Application sent.</b> The production can see your profile and note. You'll find it anytime under My Applications in your profile menu.</span>
          <button className="primary" onClick={() => go("apps")}>View My Applications</button>
        </div>
      )}

      {mine && !inList && (<>
      <h3 style={{ marginTop: 18 }}>Remove This Crew Call</h3>
      <p className="hint">Takes down the call and its applicants.</p>
      <button className="ghost danger" onClick={async () => {
        if (!confirmRemove) { setConfirmRemove(true); return; }
        await api(`/api/postings/${posting.id}/delete`, { email: user.email }); setRemoved(true);
      }}>{confirmRemove ? "Click Again to Remove" : "Remove Crew Call"}</button>
      </>)}
    </div>
  );
}

// ---------------------------------------------------------------- 3: crew profile (interests & skills)

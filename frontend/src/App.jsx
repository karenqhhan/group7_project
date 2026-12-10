import { useEffect, useState } from "react";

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

const TIER_TEXT = {
  "Tier 1": "Easy to fill: everyone eligible, shown in a fair random order",
  "Tier 2": "Somewhat hard to fill: top 10 ranked by predicted performance",
  "Tier 3": "Hard to fill: top 10 ranked by predicted performance",
};
const PAGE = 20;
const yes = (v) => (v ? "Yes" : "No");

// ---------------------------------------------------------------- app shell
export default function App() {
  const [tab, setTab] = useState("home");
  const [presetRole, setPresetRole] = useState("");
  const [email, setEmail] = useState(localStorage.getItem("email") || "");
  const [user, setUser] = useState({});

  useEffect(() => {
    if (!email) return;
    api(`/api/me?email=${encodeURIComponent(email)}`).then(setUser).catch(() => setUser({}));
  }, [email]);

  function signedIn(u) {
    localStorage.setItem("email", u.email);
    setEmail(u.email);
    setUser(u);
  }

  const tabs = [
    ["home", "Home"],
    ["post", "Post a role"],
    ["postings", "Postings & chat"],
    ["profile", "My crew profile"],
    ["account", "Account"],
  ];

  return (
    <>
      <header>
        <span className="brand" onClick={() => setTab("home")}>CrewCall</span>
        <nav>
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        <span className="who">
          {user.email ? (
            <>
              {user.email}{" "}
              {user.email_verified && <span className="badge ok">NYU verified</span>}{" "}
              {user.producer_verified && <span className="badge ok">Verified producer</span>}
            </>
          ) : "Not signed in"}
        </span>
      </header>
      {tab === "home" && <Landing go={setTab} pickRole={(r) => { setPresetRole(r); setTab("post"); }} />}
      <main>
        {tab === "account" && <Account user={user} onUser={signedIn} />}
        {tab === "post" && <PostRole key={presetRole} presetRole={presetRole} user={user} goAccount={() => setTab("account")} />}
        {tab === "postings" && <Postings user={user} />}
        {tab === "profile" && <CrewProfile user={user} goAccount={() => setTab("account")} />}
      </main>
    </>
  );
}

// ---------------------------------------------------------------- landing page (index of the crew ecosystem)
function Landing({ go, pickRole }) {
  const [st, setSt] = useState(null);
  useEffect(() => { api("/api/stats").then(setSt).catch(() => setSt(null)); }, []);
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-inner">
          <p className="eyebrow">For NYU student productions</p>
          <h1>Fill the hard-to-fill crew calls.</h1>
          <p className="lede">Post a role and get eligible, safety-trained NYU crew in seconds: a fair rotation for easy roles, a ranked shortlist for the hard ones.</p>
          <div className="row">
            <button className="cta" onClick={() => go("post")}>Post a role</button>
            <button className="cta-quiet" onClick={() => go("profile")}>Join as crew</button>
          </div>
        </div>
      </section>

      <section className="index">
        <div className="stats">
          <div><b>{st ? st.people : "—"}</b><span>crew in the directory</span></div>
          <div><b>{st ? st.safety_trained : "—"}</b><span>safety-trained (FMTV-UT 101)</span></div>
          <div><b>{st ? st.with_portfolio : "—"}</b><span>with a portfolio or reel</span></div>
        </div>

        <h2 className="section-title">Most-wanted roles in the directory</h2>
        <div className="bento">
          {(st ? st.roles : []).map((r, i) => (
            <button key={r.role} className={`tile t${i % 4}`} onClick={() => pickRole(r.role)}>
              <span className="tile-role">{r.role}</span>
              <span className="tile-count">{r.people} people</span>
            </button>
          ))}
        </div>

        <h2 className="section-title">How it works</h2>
        <div className="trio">
          <div><span className="num">1</span><h3>Post the role</h3><p>Role, project, hours, pay. A quick check flags crew calls that tend to go unanswered.</p></div>
          <div><span className="num">2</span><h3>We judge the difficulty</h3><p>A decision tree trained on real student shoots predicts how hard the role is to fill.</p></div>
          <div><span className="num">3</span><h3>Get the right people</h3><p>Easy roles: everyone eligible, in a fair random order. Hard roles: a top 10 ranked by predicted performance.</p></div>
        </div>

        <blockquote className="quote">
          “Smaller crew positions such as truck drivers, boom operators, PAs, art assists… are definitely harder to fill and are usually left to the last minute.”
          <cite>NYU student producer, from our crewing survey</cite>
        </blockquote>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- 1 + 2: verification
function Account({ user, onUser }) {
  const [email, setEmail] = useState(user.email || "");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [prod, setProd] = useState({ production_name: "", course: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function run(fn) {
    setErr(""); setMsg("");
    try { await fn(); } catch (e) { setErr(e.message); }
  }

  return (
    <>
      <div className="card">
        <h2>1. Verify your NYU email</h2>
        <p className="hint">Only NYU students can use CrewCall. Demo: the code is shown here instead of emailed.</p>
        <div className="row">
          <input placeholder="netid@nyu.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="primary" onClick={() => run(async () => {
            const r = await api("/api/verify/start", { email });
            setDemoCode(r.demo_code); setMsg("Code sent.");
          })}>Send code</button>
        </div>
        {demoCode && (
          <div className="row" style={{ marginTop: 10 }}>
            <span className="stat">Demo code: <b>{demoCode}</b></span>
            <input placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="primary" onClick={() => run(async () => {
              onUser(await api("/api/verify/confirm", { email, code }));
              setDemoCode(""); setMsg("Email verified.");
            })}>Verify</button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>2. Producer verification</h2>
        <p className="hint">Producers confirm the production and course before posting roles. Demo: approved on submit; the real version checks the course roster.</p>
        {user.producer_verified ? (
          <p className="success">Verified producer for “{user.production_name}” ({user.course}).</p>
        ) : (
          <>
            <div className="grid2">
              <label className="f">Production name<input value={prod.production_name}
                onChange={(e) => setProd({ ...prod, production_name: e.target.value })} /></label>
              <label className="f">Course<input placeholder="e.g. Narrative Workshop (Semester)" value={prod.course}
                onChange={(e) => setProd({ ...prod, course: e.target.value })} /></label>
            </div>
            <p><button className="primary" disabled={!user.email_verified} onClick={() => run(async () => {
              onUser(await api("/api/producer/verify", { email: user.email, ...prod }));
            })}>Verify me as a producer</button></p>
          </>
        )}
      </div>
      {msg && <p className="success">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </>
  );
}

// ---------------------------------------------------------------- 4 + 5 + 6 + 9: post a role -> model
function PostRole({ user, goAccount, presetRole }) {
  const [options, setOptions] = useState({ role_suggestions: [], project_suggestions: [] });
  const [form, setForm] = useState({
    Role_Text: presetRole || "Director of Photography",
    Project_Text: "Advanced Production Workshop (Year-long)",
    Daily_Hours: 10, Days: 4, Crew_Size: 11, Pay_Per_Day: 100, Required_Hours: 0,
    Description: "Shooting a 4-day short Sat 3/14 to Tue 3/17 in Brooklyn. Looking for a DP with their own reel.",
  });
  const [posting, setPosting] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState([]);
  const [shown, setShown] = useState(PAGE);
  const [openCrew, setOpenCrew] = useState(null);
  const [booked, setBooked] = useState([]);

  useEffect(() => { api("/api/options").then(setOptions); }, []);
  const set = (k, v) => setForm({ ...form, [k]: v });

  async function submit(e) {
    e.preventDefault();
    setError(""); setChoices([]); setResult(null); setPosting(null); setBooked([]); setOpenCrew(null);
    try {
      const r = await api("/api/predict", form);   // v2 model (validates role + project first)
      const exact = { ...form, Project_Text: r.matched_role.Project_Label };  // show the full survey project
      setForm(exact);
      setPosting(await api("/api/postings", { email: user.email, ...exact }));
      setResult(r);
      setShown(PAGE);
    } catch (e2) {
      setError(e2.message);
      const d = e2.data || {};
      if (d.field === "Project_Text" && d.suggestions && d.suggestions.length <= 6) setChoices(d.suggestions);
    }
  }

  if (!user.producer_verified) {
    return (
      <div className="card">
        <h2>Post a role</h2>
        <p className="hint">Posting is for verified producers.</p>
        <button className="primary" onClick={goAccount}>Verify email & producer</button>
      </div>
    );
  }

  const crew = result ? result.recommended_crew.slice(0, shown) : [];
  const ranked = result && result.action === "ranked_top_10";

  return (
    <>
      <form className="card" onSubmit={submit}>
        <h2>Post a role</h2>
        <p className="hint">Type the role and project; suggestions appear as you type.</p>
        <div className="grid2">
          <label className="f">Role
            <input list="roles" value={form.Role_Text} onChange={(e) => set("Role_Text", e.target.value)} required
              placeholder="e.g. Gaffer, 1st AD, Boom Op" />
            <datalist id="roles">{options.role_suggestions.map((r) => <option key={r} value={r} />)}</datalist>
          </label>
          <label className="f">Project
            <input list="projects" value={form.Project_Text} onChange={(e) => set("Project_Text", e.target.value)} required
              placeholder="e.g. Sight & Sound, Narrative Workshop, Music Video" />
            <datalist id="projects">{options.project_suggestions.map((p) => <option key={p} value={p} />)}</datalist>
          </label>
        </div>
        <div className="grid3" style={{ marginTop: 12 }}>
          <label className="f">Shoot days<input type="number" min="1" value={form.Days} onChange={(e) => set("Days", Number(e.target.value))} /></label>
          <label className="f">Hours per shoot day<input type="number" min="1" max="24" value={form.Daily_Hours} onChange={(e) => set("Daily_Hours", Number(e.target.value))} /></label>
          <label className="f">Crew size<input type="number" min="1" value={form.Crew_Size} onChange={(e) => set("Crew_Size", Number(e.target.value))} /></label>
          <label className="f">Pay per day ($, 0 = unpaid)<input type="number" min="0" value={form.Pay_Per_Day} onChange={(e) => set("Pay_Per_Day", Number(e.target.value))} /></label>
          <label className="f">Required PA / set hours (optional)<input type="number" min="0" value={form.Required_Hours} onChange={(e) => set("Required_Hours", Number(e.target.value))} /></label>
        </div>
        <label className="f" style={{ marginTop: 12 }}>Crew call description
          <textarea value={form.Description} onChange={(e) => set("Description", e.target.value)} />
        </label>
        <p><button className="primary" type="submit">Post & find crew</button></p>
        {error && <p className="error">{error}</p>}
        {choices.length > 0 && (
          <div className="row">
            {choices.map((c) => (
              <button key={c} type="button" className="ghost" onClick={() => { set("Project_Text", c); setChoices([]); setError(""); }}>{c}</button>
            ))}
          </div>
        )}
      </form>

      {posting && (
        <div className="card">
          <h3>Posting #{posting.id} · crew-call check{" "}
            <span className={`badge ${posting.screening_status === "clear" ? "ok" : posting.screening_status === "review" ? "warn" : "bad"}`}>
              {posting.screening_status === "clear" ? "Looks good" : posting.screening_status === "review" ? "Suggestions" : "Needs changes"}
            </span>
          </h3>
          {posting.screening_flags && <ul className="flags">{posting.screening_flags.split("\n").map((f) => <li key={f}>{f}</li>)}</ul>}
          <p className="stat" style={{ marginTop: 10 }}>
            {form.Days} days × {form.Daily_Hours} h · {Number(posting.pay_per_day) ? `$${posting.pay_per_day}/day` : "Unpaid"}
            {Number(posting.required_hours) ? ` · counts for ${posting.required_hours} required set hours` : ""}
            {" · "}Last-minute cancellation fee (under 48 h): <b>${posting.cancellation_fee}</b>
          </p>
        </div>
      )}

      {result && (
        <div className="card">
          <h3><span className="badge tier">{result.predicted_tier}</span> {TIER_TEXT[result.predicted_tier]}</h3>
          <p className="hint">
            {result.eligible_count} people in the directory want this role and are eligible.
            {result.safety_filter_applied && " Only people who completed FMTV-UT 101 Production Safety & Set Protocol are shown (Tisch rule for this position on class projects)."}
          </p>
          <table>
            <thead><tr><th>#</th><th>Name</th><th>Year at sign-up</th><th>Safety training</th><th>Portfolio</th><th>Set experience</th>{ranked && <th>Predicted rating</th>}<th></th></tr></thead>
            <tbody>
              {crew.map((c, i) => (
                <tr key={c.crew_id}>
                  <td>{i + 1}</td><td>{c.name}</td><td>{c.year_in_school}</td><td>{c.safety_status}</td>
                  <td>{yes(c.portfolio_seen)}</td><td>{yes(c.prior_set_experience)}</td>
                  {ranked && <td>{c.score}</td>}
                  <td className="row">
                    <button className="ghost" onClick={() => setOpenCrew(openCrew === c.crew_id ? null : c.crew_id)}>Profile</button>
                    <button className="ghost" disabled={booked.includes(c.crew_id)} onClick={async () => {
                      await api(`/api/postings/${posting.id}/book`, { crew_id: c.crew_id });
                      setBooked([...booked, c.crew_id]);
                    }}>{booked.includes(c.crew_id) ? "Booked" : "Book"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ranked && shown < result.recommended_crew.length && (
            <p><button className="ghost" onClick={() => setShown(shown + PAGE)}>Show more</button></p>
          )}
          {openCrew && <CrewCard crewId={openCrew} reviewer={user.email} />}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- 8: profile + endorsements/reviews
function CrewCard({ crewId, reviewer }) {
  const [person, setPerson] = useState(null);
  const [rev, setRev] = useState({ reviews: [], average: null, count: 0 });
  const [form, setForm] = useState({ rating: 9, skill: "", comment: "" });
  const [err, setErr] = useState("");

  useEffect(() => {
    api(`/api/crew/${crewId}`).then(setPerson);
    api(`/api/crew/${crewId}/reviews`).then(setRev);
  }, [crewId]);

  if (!person) return null;
  return (
    <div className="panel">
      <h3>{person.name} <span className="stat">· {person.year_in_school} at sign-up · safety training: {person.safety_status}</span></h3>
      <p className="stat">Interested in: {person.positions.join(", ")}</p>
      <p className="stat">Endorsements & reviews: {rev.count ? `${rev.average}/10 from ${rev.count}` : "none yet"}</p>
      {rev.reviews.map((r, i) => (
        <p key={i} style={{ fontSize: 14, margin: "4px 0" }}>
          <b>{r.rating}/10</b>{r.skill && <> · <span className="badge">{r.skill}</span></>} {r.comment} <span className="stat">({r.reviewer})</span>
        </p>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <input type="number" min="1" max="10" style={{ width: 70 }} value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })} />
        <input placeholder="Endorse a skill (e.g. lighting)" value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value })} />
        <input placeholder="Short review" style={{ flex: 1 }} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} />
        <button className="ghost" onClick={async () => {
          setErr("");
          try {
            setRev(await api(`/api/crew/${crewId}/reviews`, { ...form, reviewer: reviewer || "producer" }));
            setForm({ rating: 9, skill: "", comment: "" });
          } catch (e) { setErr(e.message); }
        }}>Add</button>
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 7 + 9: postings, chat, cancellation
function Postings({ user }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  useEffect(() => { api("/api/postings").then(setList); }, []);

  return (
    <div className="card">
      <h2>Postings & chat</h2>
      <p className="hint">Every posted role has a project chat for the producer and crew.</p>
      {!list.length && <p className="stat">No postings yet. Post a role first.</p>}
      <table>
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td>#{p.id}</td><td><b>{p.role_text}</b></td><td>{p.project_text}</td>
              <td>{Number(p.pay_per_day) ? `$${p.pay_per_day}/day` : "Unpaid"}</td>
              <td><button className="ghost" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Close" : "Open"}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {open && <PostingDetail posting={list.find((p) => p.id === open)} user={user} />}
    </div>
  );
}

function PostingDetail({ posting, user }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [cancel, setCancel] = useState({ crew_id: "", hours_before_call: 24 });
  const [cancelOut, setCancelOut] = useState(null);

  useEffect(() => { api(`/api/postings/${posting.id}/messages`).then(setMsgs); }, [posting.id]);

  return (
    <div className="panel">
      <h3>Project chat · {posting.role_text}</h3>
      <div className="chat">
        {msgs.length ? msgs.map((m, i) => <p key={i}><b>{m.author}:</b> {m.text}</p>) : <p className="stat">No messages yet.</p>}
      </div>
      <div className="row">
        <input style={{ flex: 1 }} placeholder="Message the crew…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary" onClick={async () => {
          setMsgs(await api(`/api/postings/${posting.id}/messages`, { author: user.email || "guest", text }));
          setText("");
        }}>Send</button>
      </div>

      <h3 style={{ marginTop: 18 }}>Last-minute cancellation</h3>
      <p className="hint">Crew who cancel within 48 hours of call time pay ${posting.cancellation_fee} (25% of the posted pay, minimum $15).</p>
      <div className="row">
        <input placeholder="Crew ID (e.g. C0821)" value={cancel.crew_id} onChange={(e) => setCancel({ ...cancel, crew_id: e.target.value })} />
        <label className="stat">Hours before call <input type="number" style={{ width: 80 }} value={cancel.hours_before_call}
          onChange={(e) => setCancel({ ...cancel, hours_before_call: Number(e.target.value) })} /></label>
        <button className="ghost" onClick={async () => setCancelOut(await api(`/api/postings/${posting.id}/cancel`, cancel))}>Cancel booking</button>
      </div>
      {cancelOut && <p className={cancelOut.fee ? "error" : "success"}>{cancelOut.fee ? `Fee: $${cancelOut.fee}. ` : ""}{cancelOut.note}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 3: crew profile (interests & skills)
const EMPTY_PROFILE = { display_name: "", roles_wanted: "", skills: "", has_license: false, portfolio_url: "", min_rate: 0, availability: "" };

function CrewProfile({ user, goAccount }) {
  const [p, setP] = useState(EMPTY_PROFILE);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (user.email) {
      api(`/api/profile?email=${encodeURIComponent(user.email)}`)
        .then((r) => r.email && setP({ ...EMPTY_PROFILE, ...r, min_rate: Number(r.min_rate) }));
    }
  }, [user.email]);

  if (!user.email_verified) {
    return (
      <div className="card">
        <h2>My crew profile</h2>
        <p className="hint">Verify your NYU email to create a crew profile.</p>
        <button className="primary" onClick={goAccount}>Verify email</button>
      </div>
    );
  }
  const set = (k, v) => setP({ ...p, [k]: v });
  return (
    <div className="card">
      <h2>My crew profile</h2>
      <p className="hint">What you want to do on set and what you bring. Producers see this when they open your profile.</p>
      <div className="grid2">
        <label className="f">Name<input value={p.display_name} onChange={(e) => set("display_name", e.target.value)} /></label>
        <label className="f">Roles I want<input placeholder="e.g. Gaffer, Grip, PA" value={p.roles_wanted} onChange={(e) => set("roles_wanted", e.target.value)} /></label>
        <label className="f">Skills & gear<input placeholder="e.g. Aputure lights, focus pulling" value={p.skills} onChange={(e) => set("skills", e.target.value)} /></label>
        <label className="f">Portfolio / reel link<input value={p.portfolio_url} onChange={(e) => set("portfolio_url", e.target.value)} /></label>
        <label className="f">Minimum day rate ($, 0 = will work unpaid)<input type="number" min="0" value={p.min_rate} onChange={(e) => set("min_rate", Number(e.target.value))} /></label>
        <label className="f">Availability<input placeholder="e.g. weekends in March" value={p.availability} onChange={(e) => set("availability", e.target.value)} /></label>
      </div>
      <label className="row" style={{ marginTop: 12, fontSize: 14 }}>
        <input type="checkbox" checked={p.has_license} onChange={(e) => set("has_license", e.target.checked)} /> I have a driver's license and can drive a production van
      </label>
      <p><button className="primary" onClick={async () => {
        setErr(""); setMsg("");
        try { await api("/api/profile", { email: user.email, ...p }); setMsg("Profile saved."); } catch (e) { setErr(e.message); }
      }}>Save profile</button></p>
      {msg && <p className="success">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

import { useEffect, useState } from "react";

// Labels for the role values the decision tree knows (keys of ROLE_TO_POSITIONS).
const ROLE_LABELS = {
  AD: "Assistant Director (AD)",
  Camera_AC: "Camera Assistant (AC)",
  Post_Color: "Colorist",
  Art_Dept: "Art Department",
  BTS_Photo: "BTS Photographer",
  Grip_Electric: "Grip & Electric",
  Post_Audio_Music: "Post Sound / Music",
  Production_Sound: "Production Sound",
  DP: "Director of Photography (DP)",
  Driver: "Driver",
  Hair_Makeup: "Hair & Makeup",
  UPM: "UPM / Line Producer",
};

const PROJECT_LABELS = {
  Sophomore_SightSound: "Sight & Sound (Sophomore)",
  Junior_Intermediate: "Intermediate (Junior)",
  Senior_Workshop: "Advanced Production Workshop (Senior)",
  Senior_Narrative: "Narrative Workshop (Senior)",
  Senior_Experimental: "Experimental Workshop (Senior)",
  Independent: "Independent student film",
};

// Grip & Electric covers three directory positions; Gaffer and Key Grip need safety training.
const GRIP_POSITIONS = {
  "": "Any grip / electric",
  pos_gaffer: "Gaffer",
  pos_key_grip: "Key Grip",
  pos_grip: "Grip",
};

const TIER_TEXT = {
  "Tier 1": "Easy to fill: everyone eligible, shown in a fair random order",
  "Tier 2": "Somewhat hard to fill: top 10 ranked by predicted performance",
  "Tier 3": "Hard to fill: top 10 ranked by predicted performance",
};

const PAGE = 20;

export default function App() {
  const [options, setOptions] = useState({ roles: [], project_types: [] });
  const [form, setForm] = useState({
    Role_Hired: "DP",
    Position: "",
    Project_Type: "Senior_Workshop",
    Daily_Hours: 10,
    Crew_Size: 11,
  });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    fetch("/api/options")
      .then((res) => res.json())
      .then(setOptions);
  }, []);

  function update(key, value) {
    setForm({ ...form, [key]: value, ...(key === "Role_Hired" ? { Position: "" } : {}) });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const out = await res.json();
    if (!res.ok) {
      setError(out.error || "Something went wrong");
      setResult(null);
      return;
    }
    setResult(out);
    setShown(PAGE);
  }

  const crew = result ? result.recommended_crew.slice(0, shown) : [];
  const ranked = result && result.action === "ranked_top_10";

  return (
    <>
      <h2>Post a Role</h2>
      <form onSubmit={handleSubmit}>
        <label>
          Role{" "}
          <select value={form.Role_Hired} onChange={(e) => update("Role_Hired", e.target.value)}>
            {options.roles.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>
            ))}
          </select>
        </label>
        {form.Role_Hired === "Grip_Electric" && (
          <label>
            {" "}Position{" "}
            <select value={form.Position} onChange={(e) => update("Position", e.target.value)}>
              {Object.entries(GRIP_POSITIONS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
        )}
        <br />
        <label>
          Project{" "}
          <select value={form.Project_Type} onChange={(e) => update("Project_Type", e.target.value)}>
            {options.project_types.map((p) => (
              <option key={p} value={p}>{PROJECT_LABELS[p] || p}</option>
            ))}
          </select>
        </label>
        <br />
        <label>
          Hours per shoot day{" "}
          <input type="number" min="1" max="24" value={form.Daily_Hours}
            onChange={(e) => update("Daily_Hours", Number(e.target.value))} />
        </label>
        <br />
        <label>
          Crew size{" "}
          <input type="number" min="1" max="100" value={form.Crew_Size}
            onChange={(e) => update("Crew_Size", Number(e.target.value))} />
        </label>
        <br />
        <br />
        <button type="submit">Find Crew</button>
      </form>

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {result && (
        <>
          <hr />
          <h3>
            {result.predicted_tier}: {TIER_TEXT[result.predicted_tier]}
          </h3>
          <p>
            {result.eligible_count} people in the directory want this role and are eligible.
            {result.safety_filter_applied &&
              " Only people who completed FMTV-UT 101 Production Safety & Set Protocol are shown (Tisch rule for this position)."}
          </p>
          <table border="1" cellPadding="4">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Year</th>
                <th>Safety training</th>
                <th>Portfolio</th>
                <th>Set experience</th>
                {ranked && <th>Predicted rating (1-10)</th>}
              </tr>
            </thead>
            <tbody>
              {crew.map((c, i) => (
                <tr key={c.crew_id}>
                  <td>{i + 1}</td>
                  <td>{c.name}</td>
                  <td>{c.year_in_school}</td>
                  <td>{c.safety_status}</td>
                  <td>{c.portfolio_seen ? "Yes" : "No"}</td>
                  <td>{c.prior_set_experience ? "Yes" : "No"}</td>
                  {ranked && <td>{c.score}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {!ranked && shown < result.recommended_crew.length && (
            <p>
              <button onClick={() => setShown(shown + PAGE)}>Show more</button>
            </p>
          )}
        </>
      )}
    </>
  );
}

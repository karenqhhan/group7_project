import { useEffect, useState } from "react";

const ROLE_FIELDS = [
  { name: "Role_Hired", label: "Role", type: "text", defaultValue: "DP" },
  { name: "Project_Type", label: "Project type", type: "text", defaultValue: "Independent" },
  { name: "Days", label: "Days", type: "number", defaultValue: "4" },
  { name: "Daily_Hours", label: "Hours per day", type: "number", defaultValue: "10" },
  { name: "Total_Hours", label: "Total hours", type: "number", defaultValue: "40" },
  { name: "Crew_Size", label: "Crew size", type: "number", defaultValue: "11" },
  { name: "Grad_Year", label: "Grad year", type: "number", defaultValue: "2026" },
];

const NUMBER_FIELDS = ["Days", "Daily_Hours", "Total_Hours", "Crew_Size", "Grad_Year"];

function httpErrorMessage(res, text, data) {
  if (data && typeof data === "object") {
    const fromJson = data.message || data.error || data.description;
    if (fromJson) return String(fromJson);
  }
  const title = text && text.match(/<title>([^<]+)<\/title>/i);
  if (title) {
    const decoded = title[1]
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s*\/\/\s*Werkzeug Debugger\s*/i, "")
      .trim();
    if (decoded) return decoded;
  }
  const plain = (text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (plain && plain.length <= 300) return plain;
  return `${res.status} ${res.statusText}`.trim() || `HTTP ${res.status}`;
}

function yesNo(value) {
  if (value == null || value === "") return "";
  const text = String(value).trim().toLowerCase();
  if (text === "1" || text === "true" || text === "yes" || text === "y") return "Yes";
  if (text === "0" || text === "false" || text === "no" || text === "n") return "No";
  return String(value);
}

export default function App() {
  const [rows, setRows] = useState([]);
  const [routeResult, setRouteResult] = useState(null);
  const [routeError, setRouteError] = useState("");

  useEffect(() => {
    fetch("/api/data")
      .then((res) => res.json())
      .then(setRows)
      .catch(() => setRows([]));
  }, []);

  async function handleRouteSubmit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.target).entries());
    NUMBER_FIELDS.forEach((key) => {
      fields[key] = Number(fields[key]);
    });
    setRouteError("");
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok || !data || data.error) {
        throw new Error(httpErrorMessage(res, text, data));
      }
      setRouteResult(data);
    } catch (err) {
      setRouteResult(null);
      setRouteError(err.message || `HTTP ${err.status || ""}`.trim());
    }
  }

  const ranked = routeResult?.action === "ranked_top_10";
  const crew = routeResult?.recommended_crew || [];

  return (
    <main>
      <h3>Database Sample (role_hires)</h3>
      <table border="1">
        <thead>
          <tr>
            <th>role_hired</th>
            <th>would_hire_again</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.role_hired}</td>
              <td>{r.would_hire_again}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <hr />

      <h3>Route a posted role</h3>
      <form id="predict-form" onSubmit={handleRouteSubmit}>
        {ROLE_FIELDS.map((field) => (
          <span key={field.name}>
            <label>
              {field.label}{" "}
              <input
                name={field.name}
                type={field.type}
                defaultValue={field.defaultValue}
                required
              />
            </label>
            <br />
          </span>
        ))}
        <br />
        <button type="submit">Predict</button>
      </form>

      {routeError && <p>{routeError}</p>}
      {routeResult && (
        <div id="predict-result">
          <p>
            <strong>{routeResult.predicted_tier}</strong>
            {" — "}
            {routeResult.action}
          </p>
          <p>
            {routeResult.eligible_count} eligible
            {routeResult.safety_filter_applied
              ? " (safety training required for this class-project role)"
              : ""}
          </p>
          {(routeResult.segment || routeResult.recommendation) && (
            <p>
              {[routeResult.segment, routeResult.recommendation].filter(Boolean).join(" ")}
            </p>
          )}
          <table border="1">
            <thead>
              <tr>
                <th>Name</th>
                <th>Year</th>
                <th>Safety training</th>
                <th>Portfolio</th>
                <th>Set experience</th>
                {ranked && <th>Predicted rating</th>}
              </tr>
            </thead>
            <tbody>
              {crew.map((person, i) => (
                <tr key={`${person.crew_id ?? person.hire_id ?? "hire"}-${i}`}>
                  <td>{person.name || person.role_hired || ""}</td>
                  <td>{person.year_in_school || ""}</td>
                  <td>{person.safety_status || ""}</td>
                  <td>{yesNo(person.portfolio_seen)}</td>
                  <td>{yesNo(person.prior_set_experience)}</td>
                  {ranked && <td>{person.score == null ? "" : person.score}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

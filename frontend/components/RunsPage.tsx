"use client";
import { useState, useEffect } from "react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

import { getApiBase } from "../lib/api";

function ZoneBar({ zones }: { zones: any }) {
  if (!zones?.total) return null;
  const colors = ["var(--z1-color)", "var(--z2-color)", "var(--z3-color)", "var(--z4-color)", "var(--z5-color)"];
  return (
    <div className="zone-bar" style={{ height: 4, marginTop: 4, width: "120px" }}>
      {["z1","z2","z3","z4","z5"].map((k, i) => zones[k] > 0 && (
        <div key={k} style={{ flex: zones[k], background: colors[i] }} />
      ))}
    </div>
  );
}

function RunDetail({ run, onClose, maxHr }: { run: any; onClose: () => void; maxHr: number }) {
  const [detail, setDetail] = useState<any>(null);
  const is_strength = run.workout_type === "strength_training";

  useEffect(() => {
    fetch(`${getApiBase()}/runs/${run.id}`).then(r => r.json()).then(setDetail);
  }, [run.id]);

  const limitHr = maxHr || 190;

  const bands = [
    { y1: 0, y2: limitHr * 0.5, color: "rgba(255,255,255,0.01)" },
    { y1: limitHr * 0.5, y2: limitHr * 0.6, color: "rgba(34, 197, 94, 0.03)" },
    { y1: limitHr * 0.6, y2: limitHr * 0.7, color: "rgba(6, 182, 212, 0.03)" },
    { y1: limitHr * 0.7, y2: limitHr * 0.8, color: "rgba(245, 158, 11, 0.03)" },
    { y1: limitHr * 0.8, y2: limitHr * 0.9, color: "rgba(251, 191, 36, 0.03)" },
    { y1: limitHr * 0.9, y2: limitHr, color: "rgba(239, 68, 68, 0.03)" },
  ];

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(10,14,23,0.85)", zIndex: 100,
      display: "flex", alignItems: "flex-start", justifyContent: "flex-end",
      backdropFilter: "blur(8px)",
    }} onClick={onClose}>
      <div className="page-fade-in" style={{
        background: "var(--bg-surface)", width: 620, height: "100vh", overflowY: "auto",
        borderLeft: "1px solid var(--border)", padding: 32,
      }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 28 }}>
          <div>
            <h3 style={{ fontSize: 20, fontWeight: 700 }}>{run.name}</h3>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
              {new Date(run.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}
            </div>
          </div>
          <button className="btn btn-ghost" onClick={onClose}>✕ Close</button>
        </div>

        {/* Telemetry Stats Grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 28 }}>
          {[
            { label: "Distance", value: `${run.distance_km} km` },
            { label: "Duration", value: run.duration_formatted },
            { label: "Avg Pace", value: `${run.avg_pace_formatted}/km` },
            { label: "Avg Heart Rate", value: run.avg_heart_rate ? `${Math.round(run.avg_heart_rate)} bpm` : "--", color: "var(--danger)" },
            { label: "Max Heart Rate", value: run.max_heart_rate ? `${Math.round(run.max_heart_rate)} bpm` : "--", color: "var(--danger)" },
            { label: "Active Energy", value: run.calories ? `${Math.round(run.calories)} kcal` : "--" },
          ].map(s => (
            <div key={s.label} style={{ background: "var(--bg-input)", borderRadius: "var(--radius-input)", padding: "14px 16px", border: "1px solid var(--border)" }}>
              <div className="stat-label">{s.label}</div>
              <div style={{ fontSize: 18, fontWeight: 700, marginTop: 6, color: s.color || "var(--text-primary)" }}>{s.value}</div>
            </div>
          ))}
        </div>

        {/* Telemetry HR Area Chart */}
        {detail?.hr_stream?.length > 0 && (
          <div style={{ marginBottom: 28 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>Heart Rate Stream & Intensity Thresholds</div>
            <div style={{ height: 220, position: "relative" }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={detail.hr_stream} margin={{ top: 10, right: 0, bottom: 0, left: -25 }}>
                  <defs>
                    <linearGradient id="hrGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--danger)" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="var(--danger)" stopOpacity={0.0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    type="number"
                    dataKey={is_strength ? "time_offset" : "distance"}
                    domain={[0, "dataMax"]}
                    tick={{ fontSize: 9, fill: "var(--text-secondary)" }}
                    tickFormatter={is_strength
                      ? (v => `${Math.floor(Number(v)/60)}m`)
                      : (v => `${Number(v).toFixed(1)}k`)
                    }
                  />
                  <YAxis tick={{ fontSize: 9, fill: "var(--text-secondary)" }} domain={[limitHr * 0.4, limitHr]} />
                  <Tooltip
                    contentStyle={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 11 }}
                    formatter={(v: any) => [`${Math.round(v)} bpm`, "HR"]}
                    labelFormatter={is_strength
                      ? (v => v ? `Elapsed: ${Math.floor(Number(v)/60)}:${Math.round(Number(v)%60).toString().padStart(2,"0")}` : "Elapsed: 0:00")
                      : (v => v ? `Distance: ${v} km` : "Distance: 0 km")
                    }
                  />
                  {bands.map((b, idx) => (
                    <Area key={idx} type="monotone" dataKey={() => b.y2} stroke="none" fill={b.color} activeDot={false} />
                  ))}
                  <Area type="monotone" dataKey="hr" stroke="var(--danger)" strokeWidth={1.5} fill="url(#hrGrad)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
              <div style={{ position: "absolute", right: 8, top: 10, display: "flex", flexDirection: "column", gap: 10, fontSize: 9, color: "var(--text-secondary)", pointerEvents: "none" }}>
                <div>Z5 ({Math.round(limitHr * 0.9)}+)</div>
                <div>Z4 ({Math.round(limitHr * 0.8)}-{Math.round(limitHr * 0.9)})</div>
                <div>Z3 ({Math.round(limitHr * 0.7)}-{Math.round(limitHr * 0.8)})</div>
                <div>Z2 ({Math.round(limitHr * 0.6)}-{Math.round(limitHr * 0.7)})</div>
              </div>
            </div>
          </div>
        )}

        {/* HR Zone duration splits */}
        {run.zones?.total > 0 && (
          <div style={{ marginBottom: 28 }}>
            <div className="card-title" style={{ marginBottom: 12 }}>Time In Zone</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {["z1","z2","z3","z4","z5"].map((k, i) => {
                const sec = run.zones[k] || 0;
                const pct = run.zones.total > 0 ? Math.round((sec / run.zones.total) * 100) : 0;
                const colors = ["var(--success)", "var(--secondary-accent)", "var(--warning)", "var(--primary-accent)", "var(--danger)"];
                const names = ["Zone 1: Recovery","Zone 2: Aerobic / Base","Zone 3: Aerobic Threshold / Tempo","Zone 4: Anaerobic Threshold","Zone 5: Maximum Effort"];
                if (!sec) return null;
                return (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 6, height: 6, borderRadius: "50%", background: colors[i], flexShrink: 0 }} />
                    <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)", width: 220 }}>{names[i]}</div>
                    <div style={{ flex: 1, height: 4, background: "var(--bg-input)", borderRadius: 2, overflow: "hidden" }}>
                      <div style={{ width: `${pct}%`, height: "100%", background: colors[i] }} />
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-primary)", width: 44, textAlign: "right", fontWeight: 600 }}>{pct}%</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Lap splits table */}
        {detail?.laps?.length > 0 && (
          <div>
            <div className="card-title" style={{ marginBottom: 12 }}>Lap Splits</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                  {["Lap","Distance","Split Pace","Avg HR","Cadence"].map(h => (
                    <th key={h} style={{ padding: "8px 4px", color: "var(--text-secondary)", fontWeight: 700, fontSize: 9, textTransform: "uppercase" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.laps.map((lap: any) => (
                  <tr key={lap.index} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "10px 4px", color: "var(--text-secondary)" }}>{lap.index + 1}</td>
                    <td style={{ padding: "10px 4px", color: "var(--text-primary)" }}>{lap.distance_km} km</td>
                    <td style={{ padding: "10px 4px", color: "var(--primary-accent)", fontWeight: 700 }}>{lap.pace_formatted}</td>
                    <td style={{ padding: "10px 4px", color: "var(--danger)" }}>{lap.avg_hr ? `${Math.round(lap.avg_hr)}` : "--"}</td>
                    <td style={{ padding: "10px 4px", color: "var(--text-secondary)" }}>{lap.cadence ? `${Math.round(lap.cadence)}` : "--"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RunsPage() {
  const [runs, setRuns] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const LIMIT = 20;

  useEffect(() => {
    fetch(`${getApiBase()}/profile`).then(r => r.json()).then(setProfile).catch(() => {});
  }, []);

  const loadRuns = (off: number) => {
    setLoading(true);
    fetch(`${getApiBase()}/runs?limit=${LIMIT}&offset=${off}`)
      .then(r => r.json())
      .then(data => {
        setRuns(data.runs || []);
        setTotal(data.total || 0);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => { loadRuns(0); }, []);

  const totalKm = runs.reduce((s, r) => s + (r.distance_km || 0), 0);

  return (
    <div className="page-fade-in">
      <div className="page-header">
        <h2>Workouts</h2>
        <p>{total} workouts logged • Select a workout row to load detail panel</p>
      </div>

      <div className="grid-3" style={{ marginBottom: 32 }}>
        <div className="stat-card">
          <span className="stat-label">Total Workouts</span>
          <span className="stat-value">{total}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Page Volume</span>
          <span className="stat-value">{totalKm.toFixed(1)} <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>km</span></span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Avg Pace (page)</span>
          <span className="stat-value">
            {(() => {
              const valid = runs.filter(r => r.avg_pace_sec_km);
              if (!valid.length) return "--:--";
              const avg = valid.reduce((s, r) => s + r.avg_pace_sec_km, 0) / valid.length;
              return `${Math.floor(avg/60)}:${Math.round(avg%60).toString().padStart(2,"0")}`;
            })()}
          </span>
        </div>
      </div>

      {loading ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {[...Array(6)].map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 74, borderRadius: 20 }} />
          ))}
        </div>
      ) : runs.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">🏃</div>
            <h3>No workouts loaded</h3>
            <p style={{ marginTop: 8 }}>Record a workout or import historical data to activate telemetry.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Run History Table */}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: "0 8px" }}>
              <thead>
                <tr style={{ textAlign: "left" }}>
                  {["Workout", "Distance", "Duration", "Avg Pace", "Avg Heart Rate"].map(h => (
                    <th key={h} className="run-stat-label" style={{ padding: "12px 16px" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {runs.map(run => {
                  const is_strength = run.workout_type === "strength_training";
                  return (
                    <tr key={run.id} className="run-table-row" onClick={() => setSelected(run)} style={{ cursor: "pointer" }}>
                      <td style={{ padding: "16px", borderRadius: "20px 0 0 20px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <div className="run-item-icon">{is_strength ? "🏋️" : "🏃"}</div>
                          <div>
                            <div className="run-item-name">{run.name}</div>
                            <div className="run-item-date">{new Date(run.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "16px", fontWeight: 700 }}>
                        {is_strength ? "--" : `${run.distance_km} km`}
                      </td>
                      <td style={{ padding: "16px", color: "var(--text-secondary)" }}>{run.duration_formatted}</td>
                      <td style={{ padding: "16px", color: "var(--secondary-accent)", fontWeight: 700 }}>
                        {is_strength ? "--:--" : run.avg_pace_formatted}
                      </td>
                      <td style={{ padding: "16px", color: "var(--danger)", fontWeight: 700, borderRadius: "0 20px 20px 0" }}>
                        {run.avg_heart_rate ? `${Math.round(run.avg_heart_rate)} bpm` : "--"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 24 }}>
            <button className="btn btn-ghost" disabled={offset === 0}
              onClick={() => { const o = Math.max(0, offset - LIMIT); setOffset(o); loadRuns(o); }}>
              ← Prev
            </button>
            <span style={{ fontSize: 12, color: "var(--text-secondary)", alignSelf: "center", fontFamily: "JetBrains Mono" }}>
              {offset + 1}–{Math.min(offset + LIMIT, total)} of {total}
            </span>
            <button className="btn btn-ghost" disabled={offset + LIMIT >= total}
              onClick={() => { const o = offset + LIMIT; setOffset(o); loadRuns(o); }}>
              Next →
            </button>
          </div>
        </>
      )}

      {selected && <RunDetail run={selected} onClose={() => setSelected(null)} maxHr={profile?.max_hr || 190} />}
    </div>
  );
}

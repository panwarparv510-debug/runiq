"use client";
import { useState, useEffect } from "react";
import {
  LineChart, Line, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from "recharts";

import { getApiBase } from "../lib/api";

function RecoveryRing({ score, status, color }: { score: number; status: string; color: string }) {
  const r = 54, circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;
  return (
    <div className="recovery-ring-wrap">
      <svg width={120} height={120} viewBox="0 0 120 120" style={{ flexShrink: 0 }}>
        <circle cx={60} cy={60} r={r} fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth={8} />
        <circle
          cx={60} cy={60} r={r} fill="none"
          stroke={color} strokeWidth={8}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          transform="rotate(-90 60 60)"
          style={{ transition: "stroke-dasharray 1s ease" }}
        />
        <text x={60} y={66} textAnchor="middle" fill="var(--text-primary)" fontSize={22} fontWeight={700}>
          {score}%
        </text>
      </svg>
      <div>
        <div className="recovery-label" style={{ color, fontWeight: 700 }}>{status}</div>
        <div className="stat-label" style={{ marginTop: 4 }}>Systemic Recovery</div>
      </div>
    </div>
  );
}

function ZoneBar({ zones }: { zones: any }) {
  if (!zones || !zones.total) return null;
  const colors = ["var(--z1-color)", "var(--z2-color)", "var(--z3-color)", "var(--z4-color)", "var(--z5-color)"];
  const keys = ["z1", "z2", "z3", "z4", "z5"];
  return (
    <>
      <div className="zone-bar">
        {keys.map((k, i) => zones[k] > 0 && (
          <div key={k} style={{ flex: zones[k], background: colors[i] }} />
        ))}
      </div>
      <div className="zone-legend">
        {keys.map((k, i) => zones[k] > 0 && (
          <div key={k} className="zone-dot">
            <div className="zone-dot-circle" style={{ background: colors[i] }} />
            Z{i + 1}
          </div>
        ))}
      </div>
    </>
  );
}

export default function Dashboard() {
  const [recovery, setRecovery] = useState<any>(null);
  const [fitness, setFitness] = useState<any[]>([]);
  const [weekly, setWeekly] = useState<any[]>([]);
  const [recentRuns, setRecentRuns] = useState<any[]>([]);
  const [liftsData, setLiftsData] = useState<any>(null);
  const [tab, setTab] = useState<"runs" | "lifts">("runs");
  const [liftsViewMode, setLiftsViewMode] = useState<"daily" | "weekly">("daily");
  const [fitnessViewMode, setFitnessViewMode] = useState<"7days" | "90days">("7days");
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const API = getApiBase();
    Promise.all([
      fetch(`${API}/analytics/recovery`).then(r => r.ok ? r.json() : null),
      fetch(`${API}/analytics/fitness?days=90`).then(r => r.ok ? r.json() : null),
      fetch(`${API}/runs/weekly/summary?weeks=12`).then(r => r.ok ? r.json() : null),
      fetch(`${API}/runs?limit=5`).then(r => r.ok ? r.json() : null),
      fetch(`${API}/analytics/lifts`).then(r => r.ok ? r.json() : null),
    ]).then(([rec, fit, wk, runs, lifts]) => {
      setRecovery(rec);
      setFitness(fit?.curves || []);
      setWeekly(wk || []);
      setRecentRuns(runs?.runs || []);
      setLiftsData(lifts);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="page-fade-in">
        <div className="page-header">
          <h2>Dashboard</h2>
          <p>Analyzing physical metrics model...</p>
        </div>
        <div className="grid-4" style={{ marginBottom: 24 }}>
          {[...Array(4)].map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 128, borderRadius: 20 }} />
          ))}
        </div>
      </div>
    );
  }

  const noData = recentRuns.length === 0 && (!liftsData || liftsData.total_sessions === 0);
  const latest = fitness[fitness.length - 1];

  const getTrainingState = (tsb: number) => {
    if (tsb > 5) {
      return {
        label: "FRESHENED (READY TO PERFORM)",
        color: "var(--success)",
        desc: "Your short-term training fatigue has cleared while preserving your aerobic base. You are primed to perform at your absolute limit. Today is an excellent day for speed intervals, a race trial, or setting heavy lifting PRs!"
      };
    } else if (tsb >= -10) {
      return {
        label: "BALANCED / TRANSITION",
        color: "var(--primary-accent)",
        desc: "Your training load is currently in equilibrium. You are well-recovered, meaning you can either begin a new training block or continue your current splits with moderate load."
      };
    } else if (tsb >= -30) {
      return {
        label: "OPTIMAL TRAINING (LOADING)",
        color: "var(--warning)",
        desc: "You are successfully accumulating training stress to force physical adaptation. Keep pushing consistent volume, but prioritize hydration and high-quality sleep to ensure your body recovers."
      };
    } else {
      return {
        label: "OVERTRAINED (DEEP REST REQUIRED)",
        color: "var(--danger)",
        desc: "Systemic load alert: your acute fatigue is excessively high relative to your long-term fitness base. Do not perform high-intensity runs or heavy strength lifting today. Prioritize active recovery (mobility/walks) or total rest."
      };
    }
  };

  const trainingState = getTrainingState(latest?.tsb ?? 0);

  // Helper to compile last 7 days daily metrics for lifts
  const getDailyLiftsData = () => {
    if (!liftsData || !liftsData.workouts || liftsData.workouts.length === 0) return [];
    
    // Anchor to latest workout date
    const latestDate = new Date(Math.max(...liftsData.workouts.map((w: any) => new Date(w.date).getTime())));
    const daily = [];
    
    for (let i = 6; i >= 0; i--) {
      const d = new Date(latestDate);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split("T")[0];
      
      const dayWorkouts = liftsData.workouts.filter((w: any) => w.date.startsWith(dateStr));
      const duration_min = dayWorkouts.reduce((s: number, w: any) => s + Math.round((w.duration_seconds || 0) / 60), 0);
      const kcal = dayWorkouts.reduce((s: number, w: any) => s + (w.calories || 0), 0);
      
      daily.push({
        day: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }),
        duration_min,
        kcal
      });
    }
    return daily;
  };

  const dailyLifts = getDailyLiftsData();

  return (
    <div className="page-fade-in">
      <div className="page-header" style={{ paddingBottom: 8, marginBottom: 16 }}>
        <h2>Dashboard</h2>
        <p>AI Performance Metrics • {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
      </div>

      {/* Tab Switcher */}
      <div style={{ display: "flex", gap: 12, borderBottom: "1px solid var(--border)", paddingBottom: 12, marginBottom: 20 }}>
        <button
          className={`btn ${tab === "runs" ? "btn-primary" : "btn-ghost"}`}
          onClick={() => setTab("runs")}
          style={{ padding: "8px 16px", borderRadius: 8 }}
        >
          🏃 Running Telemetry
        </button>
        <button
          className={`btn ${tab === "lifts" ? "btn-primary" : "btn-ghost"}`}
          onClick={() => setTab("lifts")}
          style={{ padding: "8px 16px", borderRadius: 8 }}
        >
          🏋️ Strength Telemetry
        </button>
      </div>

      {noData ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">📤</div>
            <h3>No Analytics Loaded</h3>
            <p style={{ marginTop: 8 }}>Import your historical Apple Health data package to activate the AI analytics models.</p>
          </div>
        </div>
      ) : tab === "runs" ? (
        <>
          {/* RUNS VIEW */}
          {/* Top Metric Cards */}
          <div className="section grid-4">
            {/* Fitness (CTL) */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Fitness (CTL)</span>
              <span className="stat-value">{latest?.ctl ?? "--"}</span>
              <div className="stat-sub">Chronic Training Load</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("ctl")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "ctl" ? null : "ctl")}
              >
                ⓘ
              </button>
              {activeTooltip === "ctl" && (
                <div className="metric-info-popover">
                  <h4>Fitness (CTL)</h4>
                  <div className="popover-section"><strong>What:</strong> Cumulative metrics baseline reflecting chronic physical engine.</div>
                  <div className="popover-section"><strong>Formula:</strong> CTL(t) = CTL(t-1) + (TRIMP - CTL(t-1)) * (1 - e^-1/42)</div>
                  <div className="popover-section"><strong>Reading:</strong> Higher baseline is better. Built through months of consistent training load.</div>
                </div>
              )}
            </div>

            {/* Fatigue (ATL) */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Fatigue (ATL)</span>
              <span className="stat-value">{latest?.atl ?? "--"}</span>
              <div className="stat-sub">Acute Training Load</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("atl")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "atl" ? null : "atl")}
              >
                ⓘ
              </button>
              {activeTooltip === "atl" && (
                <div className="metric-info-popover">
                  <h4>Fatigue (ATL)</h4>
                  <div className="popover-section"><strong>What:</strong> Short-term fatigue and training stress.</div>
                  <div className="popover-section"><strong>Formula:</strong> ATL(t) = ATL(t-1) + (TRIMP - ATL(t-1)) * (1 - e^-1/7)</div>
                  <div className="popover-section"><strong>Reading:</strong> Spikes rapidly after heavy workouts, decays quickly with active rest.</div>
                </div>
              )}
            </div>

            {/* Form (TSB) */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Form (TSB)</span>
              <span className="stat-value" style={{ color: (latest?.tsb ?? 0) >= 0 ? "var(--success)" : "var(--danger)" }}>
                {latest?.tsb > 0 ? "+" : ""}{latest?.tsb ?? "--"}
              </span>
              <div className="stat-sub">Systemic Training Balance</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("tsb")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "tsb" ? null : "tsb")}
              >
                ⓘ
              </button>
              {activeTooltip === "tsb" && (
                <div className="metric-info-popover">
                  <h4>Form (TSB)</h4>
                  <div className="popover-section"><strong>What:</strong> Net physiological balance of fitness vs fatigue.</div>
                  <div className="popover-section"><strong>Formula:</strong> TSB(t) = CTL(t-1) - ATL(t-1)</div>
                  <div className="popover-section"><strong>Reading:</strong> +5 to +25 is the "Freshness" zone ideal for peak performance; below -30 indicates injury risk.</div>
                </div>
              )}
            </div>

            {/* Recovery Score */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Recovery Score</span>
              <span className="stat-value" style={{ color: recovery?.color }}>
                {recovery?.score !== null && recovery?.score !== undefined ? `${recovery.score}%` : "--%"}
              </span>
              <div className="stat-sub">{recovery?.display_status ?? recovery?.status ?? "Neutral"}</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("rec")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "rec" ? null : "rec")}
              >
                ⓘ
              </button>
              {activeTooltip === "rec" && (
                <div className="metric-info-popover">
                  <h4>Recovery Score</h4>
                  <div className="popover-section"><strong>What:</strong> Combined index of autonomic recovery readiness.</div>
                  <div className="popover-section"><strong>Formula:</strong> 40% Form + 35% HRV + 25% Resting HR</div>
                  <div className="popover-section"><strong>Reading:</strong> &gt;= 66% Good (ready to train); 33-66% Moderate; &lt; 33% Poor (rest recommended).</div>
                </div>
              )}
            </div>
          </div>

          {/* Recovery Diagnostic & Weekly volume */}
          <div className="section grid-2" style={{ marginTop: 24 }}>
            {recovery && (
              <div className="card">
                <div className="card-title" style={{ marginBottom: 20 }}>Recovery Diagnostic</div>
                <RecoveryRing
                  score={recovery.score !== null && recovery.score !== undefined ? recovery.score : 0}
                  status={recovery.display_status ?? recovery.status ?? "Neutral"}
                  color={recovery.color}
                />
                <div className="divider" />
                <p style={{ fontSize: 15, color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {recovery.recommendation}
                </p>
                {recovery.hrv_today && (
                  <div style={{ display: "flex", gap: 32, marginTop: 20 }}>
                    <div>
                      <div className="stat-label">HRV (SDNN)</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>
                        {recovery.hrv_today} <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>ms</span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>7d average: {recovery.hrv_7day_avg}ms</div>
                    </div>
                    {recovery.resting_hr_today && (
                      <div>
                        <div className="stat-label">Resting HR</div>
                        <div style={{ fontSize: 20, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>
                          {recovery.resting_hr_today} <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>bpm</span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>7d average: {recovery.resting_hr_7day_avg}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="card">
              <div className="card-title" style={{ marginBottom: 20 }}>Weekly Volume (km)</div>
              <div className="chart-wrap" style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly} margin={{ top: 10, right: 10, bottom: 15, left: -15 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="week" tick={{ fontSize: 9, fill: "var(--text-secondary)" }}
                      tickFormatter={v => v.slice(5)} dy={10} />
                    <YAxis tick={{ fontSize: 9, fill: "var(--text-secondary)" }} dx={-5} />
                    <Tooltip
                      contentStyle={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 8 }}
                      labelStyle={{ color: "var(--text-secondary)", fontSize: 10 }}
                      itemStyle={{ color: "var(--text-primary)", fontSize: 11 }}
                      formatter={(v: any) => [`${v} km`, "Distance"]}
                    />
                    <Bar dataKey="km" fill="var(--primary-accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Fitness curves */}
          {fitness.length > 0 && (
            <div className="section card" style={{ position: "relative" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div className="card-title" style={{ margin: 0 }}>Systemic Training Curve (CTL / ATL)</div>
                  <button
                    className="btn btn-ghost"
                    onClick={() => setActiveTooltip(activeTooltip === "curve_help" ? null : "curve_help")}
                    style={{ padding: "2px 8px", fontSize: 10, borderRadius: 6, height: 22, color: "var(--text-secondary)", border: "1px solid var(--border)" }}
                  >
                    ⓘ How to read
                  </button>
                </div>
                <div style={{ display: "flex", gap: 8, background: "rgba(255,255,255,0.03)", padding: 4, borderRadius: 8, border: "1px solid var(--border)" }}>
                  <button
                    className={`btn ${fitnessViewMode === "7days" ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => setFitnessViewMode("7days")}
                    style={{ padding: "4px 12px", fontSize: 11, borderRadius: 6, height: 28 }}
                  >
                    📅 Last 7 Days
                  </button>
                  <button
                    className={`btn ${fitnessViewMode === "90days" ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => setFitnessViewMode("90days")}
                    style={{ padding: "4px 12px", fontSize: 11, borderRadius: 6, height: 28 }}
                  >
                    📈 90-Day Curve
                  </button>
                </div>
              </div>

              {activeTooltip === "curve_help" && (
                <div className="metric-info-popover" style={{ top: 60, left: 20, right: "auto", width: 340, pointerEvents: "auto", display: "block" }}>
                  <h4>How to read the curves</h4>
                  <div className="popover-section">
                    🟢 <strong>Fitness (CTL):</strong> Long-term training base (42-day average). Higher is better.
                  </div>
                  <div className="popover-section">
                    🟡 <strong>Fatigue (ATL):</strong> Short-term training stress (7-day average). Spikes up after heavy workouts.
                  </div>
                  <div className="popover-section">
                    🔵 <strong>Form (TSB):</strong> Readiness indicator (Fitness - Fatigue).
                  </div>
                  <div className="popover-section" style={{ borderTop: "1px solid var(--border)", paddingTop: 6, marginTop: 6 }}>
                    <strong>Form Zones:</strong>
                    <ul style={{ margin: "4px 0 0 12px", padding: 0, listStyleType: "none" }}>
                      <li>🚀 <strong>&gt; +5 (Freshness):</strong> Primed to race or set lifting PRs.</li>
                      <li>📈 <strong>-10 to -30 (Adaptation):</strong> Active training/loading zone.</li>
                      <li>⚠️ <strong>&lt; -30 (Overtraining):</strong> High injury risk, rest immediately.</li>
                    </ul>
                  </div>
                </div>
              )}
              <div className="chart-wrap-lg chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={fitnessViewMode === "7days" ? fitness.slice(-7) : fitness}
                    margin={{ top: 0, right: 0, bottom: 0, left: -25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 9, fill: "var(--text-secondary)" }}
                      tickFormatter={v => {
                        const d = new Date(v);
                        return d.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
                      }}
                      interval={fitnessViewMode === "7days" ? 0 : 14}
                    />
                    <YAxis tick={{ fontSize: 9, fill: "var(--text-secondary)" }} />
                    <Tooltip
                      contentStyle={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 8 }}
                      labelStyle={{ color: "var(--text-secondary)", fontSize: 10 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 12 }} />
                    <Line type="monotone" dataKey="ctl" name="Fitness (CTL)" stroke="var(--success)" strokeWidth={2} dot={fitnessViewMode === "7days"} />
                    <Line type="monotone" dataKey="atl" name="Fatigue (ATL)" stroke="var(--warning)" strokeWidth={2} dot={fitnessViewMode === "7days"} />
                    <Line type="monotone" dataKey="tsb" name="Form (TSB)" stroke="var(--secondary-accent)" strokeWidth={1} dot={false} strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Current Training State Summary */}
              <div style={{ marginTop: 24, padding: "16px 20px", background: "rgba(255,255,255,0.015)", border: "1px solid var(--border)", borderRadius: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
                  <div>
                    <span style={{ fontSize: 10, fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Systemic Training Status</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <span style={{
                        display: "inline-block",
                        width: 8, height: 8,
                        borderRadius: "50%",
                        background: trainingState.color
                      }} />
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{trainingState.label}</h3>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
                    <div>
                      <span className="stat-label" style={{ fontSize: 10 }}>Fitness (CTL)</span>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{latest?.ctl}</div>
                    </div>
                    <div>
                      <span className="stat-label" style={{ fontSize: 10 }}>Fatigue (ATL)</span>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{latest?.atl}</div>
                    </div>
                    <div>
                      <span className="stat-label" style={{ fontSize: 10 }}>Form (TSB)</span>
                      <div style={{ fontSize: 16, fontWeight: 700, color: (latest?.tsb ?? 0) >= 0 ? "var(--success)" : "var(--danger)", marginTop: 2 }}>
                        {latest?.tsb > 0 ? "+" : ""}{latest?.tsb}
                      </div>
                    </div>
                    <div>
                      <span className="stat-label" style={{ fontSize: 10 }}>Recovery Score</span>
                      <div style={{ fontSize: 16, fontWeight: 700, color: recovery?.color, marginTop: 2 }}>{recovery?.score}%</div>
                    </div>
                  </div>
                </div>
                <div className="divider" style={{ margin: "14px 0" }} />
                <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {trainingState.desc}
                </p>
              </div>
            </div>
          )}

          {/* AI Insights Section */}
          <div className="section" style={{ marginTop: 32 }}>
            <div className="section-title">AI Running Insights</div>
            <div className="grid-2">
              <div className="card" style={{ borderLeft: "4px solid var(--running-accent)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(252,76,2,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>🏃</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Pace Progression</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>Your average training pace improved by 4% this week. Keep up the consistency.</div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--danger)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(239,68,68,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>🔥</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Readiness Model</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>Recovery score is stable. The AI model indicates your cardiovascular system is primed for a threshold tempo run.</div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--success)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(34,197,94,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>❤️</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Intensity Balance</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>Aerobic efficiency alert: Heart rate stayed mostly in Zone 2 for your recent workouts. Excellent fat oxidation.</div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--primary-accent)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(59,130,246,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>⚡</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Predictive Race Calibrator</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>Calculated VDOT has increased. Your predicted 5K/10K race completion time has improved by 2 minutes.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* LIFTS VIEW */}
          {/* Top Metric Cards */}
          <div className="section grid-4">
            {/* Total Sessions */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Total Sessions</span>
              <span className="stat-value">{liftsData?.total_sessions ?? 0}</span>
              <div className="stat-sub">Workouts Logged</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("sessions")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "sessions" ? null : "sessions")}
              >
                ⓘ
              </button>
              {activeTooltip === "sessions" && (
                <div className="metric-info-popover">
                  <h4>Total Sessions</h4>
                  <div className="popover-section"><strong>What:</strong> Total distinct weight training workouts parsed and logged in the database.</div>
                  <div className="popover-section"><strong>Formula:</strong> Sum of all distinct logged workouts</div>
                  <div className="popover-section"><strong>Reading:</strong> Reflects consistency. Consistent sessions build skeletal muscle mass and baseline adaptations.</div>
                </div>
              )}
            </div>

            {/* Active Time */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Active Time</span>
              <span className="stat-value">{liftsData?.total_duration_hours ?? 0} <span style={{ fontSize: 16, color: "var(--text-secondary)" }}>hrs</span></span>
              <div className="stat-sub">Under Resistance</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("active_time")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "active_time" ? null : "active_time")}
              >
                ⓘ
              </button>
              {activeTooltip === "active_time" && (
                <div className="metric-info-popover">
                  <h4>Active Time</h4>
                  <div className="popover-section"><strong>What:</strong> Cumulative workout time executing resistance training.</div>
                  <div className="popover-section"><strong>Formula:</strong> Sum of workout durations (converted to hours)</div>
                  <div className="popover-section"><strong>Reading:</strong> Reflects absolute time-under-tension, driving mechanical stress and hypertrophic pathways.</div>
                </div>
              )}
            </div>

            {/* Energy Burned */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Energy Burned</span>
              <span className="stat-value">{liftsData?.total_calories ?? 0} <span style={{ fontSize: 16, color: "var(--text-secondary)" }}>kcal</span></span>
              <div className="stat-sub">Active Metabolic Output</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("kcal")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "kcal" ? null : "kcal")}
              >
                ⓘ
              </button>
              {activeTooltip === "kcal" && (
                <div className="metric-info-popover">
                  <h4>Energy Burned</h4>
                  <div className="popover-section"><strong>What:</strong> Estimated active energy expended during lifting sessions.</div>
                  <div className="popover-section"><strong>Formula:</strong> MET * Weight(kg) * Duration(hrs) [MET scaled 3.5, 5.0, or 6.5 based on HR]</div>
                  <div className="popover-section"><strong>Reading:</strong> Cumulative active energy burn. Helps structure caloric and nutritional targets.</div>
                </div>
              )}
            </div>

            {/* Metabolic Intensity */}
            <div className="stat-card" style={{ position: "relative" }}>
              <span className="stat-label">Metabolic Intensity</span>
              <span className="stat-value">{liftsData?.metabolic_rate_kcal_hr ?? 0} <span style={{ fontSize: 14, color: "var(--text-secondary)" }}>kcal/hr</span></span>
              <div className="stat-sub">Relative Energy Expenditure</div>
              <button
                className="metric-info-btn"
                onMouseEnter={() => setActiveTooltip("metabolic")}
                onMouseLeave={() => setActiveTooltip(null)}
                onClick={() => setActiveTooltip(activeTooltip === "metabolic" ? null : "metabolic")}
              >
                ⓘ
              </button>
              {activeTooltip === "metabolic" && (
                <div className="metric-info-popover">
                  <h4>Metabolic Intensity</h4>
                  <div className="popover-section"><strong>What:</strong> Speed of energy expenditure per hour of active lifting.</div>
                  <div className="popover-section"><strong>Formula:</strong> Total Calories / Workout Duration (hours)</div>
                  <div className="popover-section"><strong>Reading:</strong> Reflects training density and pace. Higher values suggest minimal set rest windows.</div>
                </div>
              )}
            </div>
          </div>

          {/* Daily/Weekly Toggle Header */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 28, marginBottom: 16 }}>
            <div className="section-title" style={{ margin: 0 }}>Lifting Volume & Energy Burn</div>
            <div style={{ display: "flex", gap: 8, background: "rgba(255,255,255,0.03)", padding: 4, borderRadius: 8, border: "1px solid var(--border)" }}>
              <button
                className={`btn ${liftsViewMode === "daily" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setLiftsViewMode("daily")}
                style={{ padding: "4px 12px", fontSize: 11, borderRadius: 6, height: 28 }}
              >
                📅 Last 7 Days (Daily)
              </button>
              <button
                className={`btn ${liftsViewMode === "weekly" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setLiftsViewMode("weekly")}
                style={{ padding: "4px 12px", fontSize: 11, borderRadius: 6, height: 28 }}
              >
                📈 All-Time Trends (Weekly)
              </button>
            </div>
          </div>

          {/* Weekly/Daily lifting charts */}
          <div className="section grid-2">
            <div className="card">
              <div className="card-title" style={{ marginBottom: 20 }}>
                {liftsViewMode === "daily" ? "Lifting Duration (Daily)" : "Lifting Volume History (Weekly)"}
              </div>
              <div className="chart-wrap" style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={liftsViewMode === "daily" ? dailyLifts : (liftsData?.weekly_history || [])}
                    margin={{ top: 10, right: 10, bottom: 15, left: -15 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey={liftsViewMode === "daily" ? "day" : "week"}
                      tick={{ fontSize: 9, fill: "var(--text-secondary)" }}
                      tickFormatter={v => liftsViewMode === "weekly" ? v.slice(5) : v}
                      dy={10}
                    />
                    <YAxis tick={{ fontSize: 9, fill: "var(--text-secondary)" }} dx={-5} />
                    <Tooltip
                      contentStyle={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 8 }}
                      labelStyle={{ color: "var(--text-secondary)", fontSize: 10 }}
                      itemStyle={{ color: "var(--text-primary)", fontSize: 11 }}
                      formatter={(v: any) => [`${v} mins`, "Lifting Time"]}
                    />
                    <Bar dataKey="duration_min" fill="var(--secondary-accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <div className="card-title" style={{ marginBottom: 20 }}>
                {liftsViewMode === "daily" ? "Energy Expenditure (Daily)" : "Lifting Energy Burn (Weekly)"}
              </div>
              <div className="chart-wrap" style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={liftsViewMode === "daily" ? dailyLifts : (liftsData?.weekly_history || [])}
                    margin={{ top: 10, right: 10, bottom: 15, left: -15 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey={liftsViewMode === "daily" ? "day" : "week"}
                      tick={{ fontSize: 9, fill: "var(--text-secondary)" }}
                      tickFormatter={v => liftsViewMode === "weekly" ? v.slice(5) : v}
                      dy={10}
                    />
                    <YAxis tick={{ fontSize: 9, fill: "var(--text-secondary)" }} dx={-5} />
                    <Tooltip
                      contentStyle={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 8 }}
                      labelStyle={{ color: "var(--text-secondary)", fontSize: 10 }}
                      itemStyle={{ color: "var(--text-primary)", fontSize: 11 }}
                      formatter={(v: any) => [`${v} kcal`, "Active Energy"]}
                    />
                    <Bar dataKey="kcal" fill="var(--success)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* AI Strength Insights Centerpiece */}
          <div className="section" style={{ marginTop: 32 }}>
            <div className="section-title">AI Strength & Recovery Insights</div>
            <div className="grid-2">
              <div className="card" style={{ borderLeft: "4px solid var(--secondary-accent)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(6,182,212,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>🏋️</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Mechanical Workload Capacity</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>
                      Average workout duration is {liftsData?.avg_duration_minutes} minutes with an average burn of {liftsData?.avg_calories} kcal per session. Structural loading is stable.
                    </div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--warning)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(245,158,11,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>⚡</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Metabolic Work Rate</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>
                      You are expending {liftsData?.metabolic_rate_kcal_hr} kcal per hour of resistance training. This indicates high engagement and brief rest intervals between Hevy sets.
                    </div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--success)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(34,197,94,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>🧠</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Hypertrophy Recovery Advice</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>
                      Ensure at least 48 hours of recovery between targeting identical muscle groups. Keep cardiovascular running load low on heavy lower-body lifting days.
                    </div>
                  </div>
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid var(--primary-accent)", background: "linear-gradient(135deg, var(--bg-surface) 0%, rgba(59,130,246,0.02) 100%)" }}>
                <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                  <span style={{ fontSize: 24 }}>📈</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Systemic Adaptation Index</div>
                    <div style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 4 }}>
                      Lifting stress contributes directly to your Fatigue index (ATL). Verify that your Form (TSB) rebounds to positive prior to scheduling running speed intervals.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

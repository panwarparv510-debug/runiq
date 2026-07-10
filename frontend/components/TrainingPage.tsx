"use client";
import { useState, useEffect } from "react";

import { getApiBase } from "../lib/api";

const ZONE_ORDER = ["easy", "long", "marathon", "tempo", "interval", "repetition"];

export default function TrainingPage() {
  const [zones, setZones] = useState<any>(null);
  const [hrZones, setHrZones] = useState<any>(null);
  const [recovery, setRecovery] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [maxHr, setMaxHr] = useState(190);
  const [restHr, setRestHr] = useState(55);

  const loadData = (mhr = maxHr, rhr = restHr) => {
    setLoading(true);
    Promise.all([
      fetch(`${getApiBase()}/analytics/pace-zones`).then(r => r.ok ? r.json() : null),
      fetch(`${getApiBase()}/analytics/hr-zones?max_hr=${mhr}&resting_hr=${rhr}`).then(r => r.ok ? r.json() : null),
      fetch(`${getApiBase()}/analytics/recovery`).then(r => r.ok ? r.json() : null),
    ]).then(([pz, hz, rec]) => {
      setZones(pz);
      setHrZones(hz);
      setRecovery(rec);
      if (hz) {
        setMaxHr(hz.max_hr);
        setRestHr(hz.resting_hr);
      }
      setLoading(false);
    }).catch(() => setLoading(false));
  };

  useEffect(() => { loadData(); }, []);

  return (
    <div className="page-fade-in">
      <div className="page-header">
        <h2>Training Plan</h2>
        <p>Personalised pace targets and prescriptions calibrated to your performance</p>
      </div>

      {/* Recovery Diagnostic banner */}
      {recovery && (
        <div className="section card" style={{
          borderColor: recovery.color,
          background: `linear-gradient(135deg, var(--bg-surface) 60%, ${recovery.color}0a)`,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16 }}>
            <div>
              <div className="card-title">Training Status</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: recovery.color, marginBottom: 8 }}>
                {recovery.status === "Ready" ? "💪 Ready for Intensity" :
                 recovery.status === "Good" ? "✅ Perform Well" :
                 recovery.status === "Moderate" ? "🟡 Baseline Work Only" :
                 recovery.status === "Low" ? "⚠️ Active Recovery" : "🛌 Hard Rest Required"}
              </div>
              <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>{recovery.recommendation}</p>
            </div>
            <div style={{ background: "var(--bg-input)", border: "1px solid var(--border)", borderRadius: 12, padding: "12px 20px", textAlign: "center", flexShrink: 0 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: recovery.color }}>{recovery.score}%</div>
              <div style={{ fontSize: 9, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 700 }}>Recovery</div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {[...Array(4)].map((_, i) => <div key={i} className="skeleton" style={{ height: 80, borderRadius: 18 }} />)}
        </div>
      ) : !zones ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">🎯</div>
            <h3>No runs synced</h3>
            <p style={{ marginTop: 8 }}>Pace targets are computed from your runs. Sync or import files to calibrate.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Calibration anchor banner */}
          {zones.source && !zones.source.custom && (
            <div style={{ marginBottom: 20, padding: "12px 16px", background: "var(--bg-surface)", borderRadius: "var(--radius-card)", border: "1px solid var(--border)", fontSize: 13, color: "var(--text-secondary)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>
                🎯 Pace calibration anchor: <strong style={{ color: "var(--text-primary)" }}>{zones.source.name}</strong> ({zones.source.distance_m ? `${(zones.source.distance_m/1000).toFixed(2)}km` : ""})
              </span>
              <span>
                Threshold Anchor: <strong style={{ color: "var(--primary-accent)", fontWeight: 600 }}>{zones.threshold_pace_formatted}/km</strong>
              </span>
            </div>
          )}

          {/* Pace prescriptions */}
          <div className="section">
            <div className="card-title" style={{ marginBottom: 12 }}>Prescribed Pace Zones</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {ZONE_ORDER.map(key => {
                const z = zones.zones?.[key];
                if (!z) return null;
                const zoneColors: Record<string, string> = {
                  easy: "var(--success)",
                  long: "var(--secondary-accent)",
                  marathon: "var(--secondary-accent)",
                  tempo: "var(--warning)",
                  interval: "var(--primary-accent)",
                  repetition: "var(--danger)",
                };
                return (
                  <div key={key} className="pace-zone-card" style={{ "--zone-color": zoneColors[key] } as any}>
                    <div style={{ flex: 1 }}>
                      <div className="pace-zone-name" style={{ color: zoneColors[key] }}>{z.name}</div>
                      <div className="pace-zone-desc">{z.description}</div>
                    </div>
                    <div className="pace-zone-value">{z.display}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Heart rate zones */}
          <div className="section">
            <div className="card-title" style={{ marginBottom: 12 }}>Prescribed Heart Rate Zones</div>
            
            {/* Input calibration block */}
            <div style={{ marginBottom: 20, display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div>
                <label style={{ fontSize: 9, color: "var(--text-secondary)", display: "block", marginBottom: 6, fontWeight: 700 }}>CALIBRATED MAX HR (bpm)</label>
                <input
                  type="number"
                  value={maxHr}
                  onChange={e => setMaxHr(Number(e.target.value))}
                  style={{ width: 120 }}
                />
              </div>
              <button className="btn btn-primary" onClick={() => loadData(maxHr, restHr)}>Recalculate Zones</button>
            </div>

            {hrZones && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {Object.entries(hrZones.zones).map(([key, z]: [string, any]) => (
                  <div key={key} style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: "20px", borderRadius: "var(--radius-card)", border: "1px solid var(--border)", background: "var(--bg-surface)" }}>
                    <div style={{ width: 3, height: 50, borderRadius: 1.5, background: z.color, flexShrink: 0, marginTop: 2 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>{z.name}</span>
                        <span style={{ fontSize: 16, fontWeight: 700, color: z.color }}>
                          {z.min}–{z.max} <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>bpm</span>
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 4 }}>
                        <strong>Effort:</strong> {z.effort}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.4 }}>
                        <strong>Purpose:</strong> {z.description}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Coaching manual tips */}
          <div className="section card">
            <div className="card-title" style={{ marginBottom: 16 }}>COACH'S GUIDE</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 16 }}>
              {[
                { title: "Z2 Active Baseline", desc: "Spend 80% of weekly training volume inside Zone 2. This increases mitochondrial density and fat-burning efficiency without accumulating muscle tissue damage." },
                { title: "Lactate Clearance (Tempo)", desc: "Perform 1 session per week at your Tempo zone (Z4/Threshold). Keep the duration at 20-30 minutes to increase the speed at which your body can process lactic acid." },
                { title: "VO2max Intervals", desc: "Perform hard reps of 800m to 1km at your Interval pace, keeping heart rate inside Zone 5. Take full recovery (2-3 min) between reps to maximize cardiac stroke volume." },
                { title: "Supercompensation (Rest)", desc: "When recovery is suppressed (< 50), do not force hard workouts. Recovery is when muscles adapt and strengthen. Rest is active training." },
              ].map(tip => (
                <div key={tip.title} style={{ padding: "16px", background: "var(--bg-input)", borderRadius: "var(--radius-input)", border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>{tip.title}</div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>{tip.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

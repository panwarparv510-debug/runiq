"use client";
import { useState, useEffect } from "react";
import Dashboard from "@/components/Dashboard";
import RunsPage from "@/components/RunsPage";
import UploadPage from "@/components/UploadPage";
import TrainingPage from "@/components/TrainingPage";

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: "⚡" },
  { id: "runs", label: "Workouts", icon: "🏃" },
  { id: "training", label: "Training Plan", icon: "🎯" },
  { id: "upload", label: "Import Data", icon: "📤" },
];

export default function Home() {
  const [page, setPage] = useState("dashboard");
  const [status, setStatus] = useState<any>(null);

  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/status`)
      .then(r => r.json())
      .then(setStatus)
      .catch(() => {});
  }, []);

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <h1>🏃 RunIQ</h1>
          <p>Personal Running Analytics</p>
        </div>

        <nav>
          {NAV.map(item => (
            <button
              key={item.id}
              className={`nav-item ${page === item.id ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              <span style={{ fontSize: 18 }}>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        {status && (
          <div style={{ marginTop: "auto", padding: "16px 20px", borderTop: "1px solid var(--border)" }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 6 }}>DATA SOURCE</div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.4 }}>
              <span style={{ color: "var(--success)" }}>●</span>{" "}
              {status.total_workouts} workouts synced
              <div style={{ fontSize: 11, color: "var(--text-secondary)", marginLeft: 12, marginTop: 2 }}>
                🏃 {status.run_count} runs
              </div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)", marginLeft: 12 }}>
                🏋️ {status.strength_count} lifts
              </div>
            </div>
            {status.latest_run && (
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                Last: {new Date(status.latest_run).toLocaleDateString()}
              </div>
            )}
            <div style={{ fontSize: 11, color: status.watcher?.running ? "var(--green)" : "var(--text-muted)", marginTop: 6 }}>
              {status.watcher?.running ? "● Auto-sync active" : "○ Watching for files…"}
            </div>
          </div>
        )}
      </aside>

      {/* Main */}
      <main className="main-content">
        {page === "dashboard" && <Dashboard />}
        {page === "runs" && <RunsPage />}
        {page === "training" && <TrainingPage />}
        {page === "upload" && <UploadPage />}
      </main>
    </div>
  );
}

"use client";
import { useState, useRef } from "react";

import { getApiBase } from "../lib/api";

export default function UploadPage() {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"apple" | "json" | "hevy">("apple");
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setUploading(true);
    setResult(null);
    setError("");

    const form = new FormData();
    form.append("file", file);

    try {
      const endpoint = tab === "apple"
        ? "/health/upload/apple"
        : tab === "json"
          ? "/health/upload/json"
          : "/health/upload/hevy";
      const res = await fetch(`${getApiBase()}${endpoint}`, { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      setResult(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) upload(file);
  };

  return (
    <div>
      <div className="page-header">
        <h2>Import Data</h2>
        <p>Incorporate bulk historical metrics packages or manual export JSON payloads</p>
      </div>

      {/* Tab toggle */}
      <div style={{ display: "flex", gap: 10, marginBottom: 24 }}>
        {(["apple", "json", "hevy"] as const).map(t => (
          <button key={t} className={`btn ${tab === t ? "btn-primary" : "btn-ghost"}`} onClick={() => setTab(t)}>
            {t === "apple" ? "📱 Apple Health Export (.zip)" : t === "json" ? "📄 Health Auto Export (.json)" : "🏋️ Hevy CSV Export (.csv)"}
          </button>
        ))}
      </div>

      {/* Structured Instructions */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-title" style={{ marginBottom: 12 }}>
          {tab === "apple" ? "BULK EXPORT TELEMETRY FLOW" : tab === "json" ? "MANUAL EXPORT LOAD INSTRUCTIONS" : "HEVY APP EXPORT INSTRUCTIONS"}
        </div>
        {tab === "apple" ? (
          <ol style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 2, paddingLeft: 16 }}>
            <li>Launch native <strong style={{ color: "var(--text-primary)" }}>Health</strong> app on iOS</li>
            <li>Select <strong style={{ color: "var(--text-primary)" }}>Profile Picture</strong> (top right corner)</li>
            <li>Scroll to bottom and select <strong style={{ color: "var(--text-primary)" }}>"Export All Health Data"</strong></li>
            <li>Wait for package extraction (1-2 mins)</li>
            <li><strong style={{ color: "var(--text-primary)" }}>AirDrop</strong> the generated zip file to this Mac</li>
            <li>Drop the zip file into the area below</li>
          </ol>
        ) : tab === "json" ? (
          <ol style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 2, paddingLeft: 16 }}>
            <li>Launch <strong style={{ color: "var(--text-primary)" }}>Health Auto Export</strong> app on iOS</li>
            <li>Select manual export format and configure to <strong style={{ color: "var(--text-primary)" }}>JSON</strong></li>
            <li>AirDrop or save the file to this Mac</li>
            <li>Drop the file into the area below</li>
          </ol>
        ) : (
          <ol style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 2, paddingLeft: 16 }}>
            <li>Launch <strong style={{ color: "var(--text-primary)" }}>Hevy</strong> app on iOS</li>
            <li>Go to <strong style={{ color: "var(--text-primary)" }}>Profile</strong> tab</li>
            <li>Tap the <strong style={{ color: "var(--text-primary)" }}>Settings (Gear)</strong> icon in the top right</li>
            <li>Select <strong style={{ color: "var(--text-primary)" }}>"Export Data"</strong> to generate a CSV file</li>
            <li>AirDrop the exported CSV file to this Mac</li>
            <li>Drop the CSV file into the area below</li>
          </ol>
        )}
      </div>

      {/* Drop zone */}
      <div
        className={`upload-zone ${dragging ? "dragover" : ""}`}
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => fileRef.current?.click()}
      >
        <input
          ref={fileRef}
          type="file"
          accept={tab === "apple" ? ".zip" : tab === "json" ? ".json" : ".csv"}
          style={{ display: "none" }}
          onChange={e => e.target.files?.[0] && upload(e.target.files[0])}
        />
        {uploading ? (
          <>
            <div className="upload-icon">⏳</div>
            <div className="upload-title">Ingesting Metrics...</div>
            <div className="upload-sub">Parsing database models. Do not close browser window.</div>
            <div style={{ marginTop: 24 }}>
              <div className="progress-bar" style={{ width: 240, margin: "0 auto" }}>
                <div className="progress-fill" style={{ width: "65%", animation: "shimmer 1.5s infinite" }} />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="upload-icon">{tab === "apple" ? "📦" : tab === "json" ? "📄" : "🏋️"}</div>
            <div className="upload-title" style={{ color: "var(--text-primary)" }}>
              {dragging ? "Release file to begin ingest" : `Drop ${tab === "apple" ? ".zip" : tab === "json" ? ".json" : ".csv"} file package`}
            </div>
            <div className="upload-sub">or click to browse local files</div>
            <div style={{ marginTop: 20 }}>
              <span className="btn btn-primary" style={{ pointerEvents: "none" }}>
                Select File
              </span>
            </div>
          </>
        )}
      </div>

      {/* Ingestion results */}
      {result && (
        <div style={{ marginTop: 24, padding: 24, borderRadius: "var(--radius)", border: "1px solid var(--z2-color)", background: "rgba(0, 230, 118, 0.03)" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--z2-color)", marginBottom: 12, fontFamily: "Space Grotesk" }}>
            ✓ Data Ingestion Completed
          </div>
          <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 16 }}>{result.message}</p>
          <div style={{ display: "flex", gap: 32 }}>
            {[
              { label: "Runs Logged", value: result.imported?.runs ?? 0 },
              { label: "HR Streams Map", value: result.imported?.hr_samples ?? 0 },
              { label: "Deduplicated", value: result.imported?.skipped ?? 0 },
            ].map(s => (
              <div key={s.label}>
                <div style={{ fontSize: 24, fontWeight: 700, color: "var(--text-primary)", fontFamily: "JetBrains Mono" }}>{s.value}</div>
                <div className="stat-label" style={{ marginTop: 2 }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 24, padding: 16, borderRadius: "var(--radius)", border: "1px solid var(--z5-color)", background: "rgba(213, 0, 0, 0.03)", fontSize: 13, color: "var(--z5-color)" }}>
          ❌ Ingestion Error: {error}
        </div>
      )}

      {/* Auto-sync telemetry explanation card */}
      <div className="card" style={{ marginTop: 32 }}>
        <div className="card-title" style={{ marginBottom: 12 }}>Active Telemetry Sync (Google Drive / iCloud)</div>
        <p style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.7 }}>
          Your Mac's background service is currently listening to your shared sync folder.
          When you finish a workout, your iOS Shortcut exports the file, and your phone pushes it over cloud sync. It will appear on your dashboard within seconds.
        </p>
        <div style={{ marginTop: 14, padding: "12px", background: "var(--bg-elevated)", borderRadius: 6, fontSize: 11, color: "var(--text-muted)", fontFamily: "JetBrains Mono" }}>
          Active Directory: ~/Library/Mobile Documents/com~apple~CloudDocs/HealthExports
        </div>
      </div>
    </div>
  );
}

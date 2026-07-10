# RunIQ — Personal Running Dashboard

A science-backed local running dashboard that reads your Apple Health data and gives you real training insights.

## What It Does
- Imports all your runs from Apple Health (zip export or JSON)
- Auto-syncs new runs via Google Drive folder watch
- Shows: fitness curves (CTL/ATL/TSB), recovery score, HR zones, pace prescriptions
- Calculates your exact easy/tempo/interval paces from your real run data

---

## Quick Start

### 1. Start the Backend
```bash
cd backend
source venv/bin/activate
python main.py
```
Backend runs at **http://localhost:8000**

### 2. Start the Frontend
```bash
cd frontend
npm run dev
```
Dashboard opens at **http://localhost:3000**

### 3. Import Your Data
- Go to **http://localhost:3000** → **Import Data**
- Upload your Apple Health `.zip` export

---

## Setup (First Time)

### Backend
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install fastapi uvicorn sqlalchemy requests python-dotenv python-multipart aiofiles httpx
python main.py
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## iPhone Auto-Sync Setup

1. Buy **Health Auto Export Basic** ($2.99) from App Store
2. Configure: Metrics → Workouts (with HR, GPS), HRV, Resting HR
3. Set export format → JSON
4. Install **Google Drive** app on iPhone, sign in to same Google account as your Mac
5. Install **Google Drive desktop** on Mac — it creates `~/Google Drive/` folder
6. Create folder: `Google Drive / My Drive / HealthExports`
7. Set up iOS Shortcut:
   - Trigger: **Workout Ends**
   - Action 1: **Health Auto Export** → Export Health Data → JSON → last 24h
   - Action 2: **Save File** → Google Drive → HealthExports folder
8. Done — backend auto-detects and imports files every 30 seconds

---

## Data & Privacy
- Everything runs locally on your Mac
- No data sent to any server
- SQLite database at `backend/fitness.db`
- Google Drive used only as local sync relay

# Running Dashboard — Build Guide

Stack assumed (change if you prefer something else): **Next.js (React) app, Supabase for Postgres + auth, deployed on Vercel.** This keeps frontend + backend in one repo, which coding agents handle well.

---

## Before you start — what to gather

| Item | Where to get it | Why |
|---|---|---|
| Strava Client ID + Client Secret | strava.com/settings/api → create an app | OAuth to pull your run data |
| Your Strava athlete ID | Shown after you create the app | Identifies your account |
| Supabase project URL + anon/service keys | supabase.com → new project | Database + auth |
| Your max heart rate (or age, if unknown) | Known value, or age for `220 - age` estimate | HR zone calculation |
| Your resting heart rate | From Apple Watch/Health app, "Resting Heart Rate" | HR zone calculation (Karvonen method) |
| One recent race or hard time-trial result (distance + time) | e.g. "5K in 24:30" | Pace zone calculation |
| Vercel account (or wherever you'll deploy) | vercel.com | Hosting |

**Never paste your Strava Client Secret or Supabase service key directly into chat with a coding agent that isn't running locally in your own environment** — store these in a `.env.local` file and tell the agent to read from environment variables. If using Claude Code or similar, that's exactly the right pattern.

---

## The formulas (for reference — the agent will implement these)

**Heart rate zones — Karvonen method (uses your resting HR, more accurate than plain % of max):**
```
Heart Rate Reserve (HRR) = Max HR − Resting HR
Zone target = (HRR × %intensity) + Resting HR
```
| Zone | % HRR | Purpose |
|---|---|---|
| Z1 | 50–60% | Recovery |
| Z2 | 60–70% | Easy / aerobic base |
| Z3 | 70–80% | Moderate / tempo |
| Z4 | 80–90% | Threshold / intervals |
| Z5 | 90–100% | VO2max / max effort |

**Pace zones — from a recent race time:**

1. Predict-equivalent performance using the Riegel formula:
```
T2 = T1 × (D2 / D1)^1.06
```
2. Treat your race pace (roughly) as **threshold pace**, then derive training paces as offsets from it — this is the practical approximation most run-coaching apps use:

| Run type | Pace relative to threshold pace |
|---|---|
| Easy run | Threshold pace + 60–90 sec/km |
| Long run | Threshold pace + 75–105 sec/km |
| Tempo run | Threshold pace to threshold pace + 15 sec/km |
| Interval (e.g. 400m–1km reps) | Threshold pace − 15 to 30 sec/km |

These are approximations, not lab-tested values — good enough to train by, and they auto-update as your race times improve.

---

## Phase 1 — Strava OAuth + data pull

Copy this into your coding agent:

```
Set up a Next.js app with Strava OAuth login. Requirements:
- Use environment variables STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REDIRECT_URI
- Implement the OAuth flow: a "Connect Strava" button that redirects to Strava's authorize URL, 
  then a callback route that exchanges the code for an access token + refresh token
- Store the tokens in Supabase (table: strava_tokens) with automatic refresh when expired
- Add a function to fetch the athlete's recent activities from Strava's 
  GET /athlete/activities endpoint, filtered to type "Run"
- Add a function to fetch detailed "streams" for a specific activity 
  (GET /activities/{id}/streams) with types: time, heartrate, distance, velocity_smooth
- Log the fetched data to console for now so I can verify it's working before we build the UI
```

---

## Phase 2 — Database schema

```
Create a Supabase schema for storing running data:
- Table `runs`: strava_activity_id (unique), date, name, distance_meters, 
  moving_time_seconds, average_heartrate, max_heartrate, average_pace, 
  elevation_gain, raw_data (jsonb, store the full Strava response)
- Table `run_streams`: run_id (foreign key to runs), time_offset_seconds, 
  heartrate, distance_meters, pace
- Table `user_profile`: max_hr, resting_hr, recent_race_distance_meters, 
  recent_race_time_seconds
- Write a sync function that pulls new activities from Strava and upserts them 
  into these tables, plus pulls and stores the HR stream for each run
```

---

## Phase 3 — Runs tab UI

```
Build the "Runs" tab of the dashboard:
- A left sidebar or dropdown listing all synced runs (date, name, distance, pace), 
  sorted newest first, clickable to select one
- When a run is selected, show:
  - A line chart of heart rate over the duration of that run (x-axis: time, y-axis: bpm), 
    using the run_streams data
  - Shade the chart background by HR zone (use the zone calculation from user_profile's 
    max_hr and resting_hr — Karvonen method, 5 zones)
  - Summary stats above the chart: distance, duration, average pace, average HR, 
    max HR, time spent in each zone (as a small horizontal bar breakdown)
- Use Recharts for the charts. Keep the layout clean — this is a personal training 
  dashboard, not a marketing page.
```

---

## Phase 4 — Pace zone / training pace recommendations

```
Add a "Training paces" panel to the Runs tab:
- Take user_profile.recent_race_distance_meters and recent_race_time_seconds
- Calculate threshold pace using the Riegel formula to normalize to a 1-hour-effort 
  equivalent pace if the race distance is short
- Display four target pace ranges: Easy, Long run, Tempo, and Interval, using these offsets 
  from threshold pace: Easy = +60 to +90 sec/km, Long run = +75 to +105 sec/km, 
  Tempo = +0 to +15 sec/km, Interval = −15 to −30 sec/km
- Add a small form letting the user update their race time and resting/max HR, 
  which recalculates everything
- Also compute each individual run's average pace and flag which "type" it most closely 
  matches (easy/tempo/interval) based on where its average pace falls
```

---

## Later — Phase 5 (weight training tab)

We'll come back to this once the runs tab works end-to-end. Weight training data isn't in Strava's API in the same structured way, so this will likely pull from Apple Health (via the Health Auto Export bridge) instead — different data source, different phase.

---

### Notes for using these with a coding agent
- Run these one at a time, in order — let Phase 1 fully work before moving to Phase 2.
- After each phase, actually test it (log in with Strava, check the Supabase table has real rows) before prompting the next phase.
- If you're using Claude Code specifically, these prompts work as-is in the terminal or IDE.

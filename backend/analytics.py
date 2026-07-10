"""
Analytics engine — the brain of the running dashboard.
Computes: TRIMP, CTL/ATL/TSB, Karvonen HR zones, VDOT, pace prescriptions, recovery score.
All science-backed formulas used by real coaches and platforms like TrainingPeaks.
"""
import math
from datetime import datetime, timedelta
from typing import Optional
from sqlalchemy.orm import Session
from sqlalchemy import func
from database import Run, DailyMetric, AthleteProfile


# ─────────────────────────────────────────────────────────────────────────────
# TRIMP — Training Impulse (load per run)
# ─────────────────────────────────────────────────────────────────────────────

def compute_trimp(duration_sec: float, avg_hr: float, max_hr: float, resting_hr: float = 50) -> float:
    """
    TRIMP (Bannister model):
        TRIMP = duration_min × HRr × 0.64 × e^(1.92 × HRr)
        HRr = (avg_HR - resting_HR) / (max_HR - resting_HR)
    """
    if not avg_hr or not max_hr or max_hr <= resting_hr:
        # Fallback: estimate from pace if no HR data
        return 0.0
    hr_reserve = (avg_hr - resting_hr) / (max_hr - resting_hr)
    hr_reserve = max(0.0, min(1.0, hr_reserve))
    duration_min = duration_sec / 60.0
    return round(duration_min * hr_reserve * 0.64 * math.exp(1.92 * hr_reserve), 2)


def compute_trimp_from_pace(duration_sec: float, avg_pace_sec_per_km: Optional[float]) -> float:
    """
    Fallback TRIMP estimate when no HR data is available.
    Uses pace relative to typical easy pace as a proxy for effort.
    Easy pace ~6:30/km → HRr ~0.65 → TRIMP ~0.9 × duration_min
    """
    if not avg_pace_sec_per_km or avg_pace_sec_per_km <= 0:
        return 0.0
    # Rough effort estimate: faster pace = higher effort
    # 4:00/km → high effort (~0.85 HRr), 7:30/km → low effort (~0.55 HRr)
    pace_km = avg_pace_sec_per_km
    hr_reserve_estimate = max(0.3, min(0.95, 2.5 - (pace_km / 180)))
    duration_min = duration_sec / 60.0
    return round(duration_min * hr_reserve_estimate * 0.64 * math.exp(1.92 * hr_reserve_estimate), 2)


# ─────────────────────────────────────────────────────────────────────────────
# CTL / ATL / TSB — Fitness, Fatigue, Form
# ─────────────────────────────────────────────────────────────────────────────

CTL_TAU = 42  # days — chronic training load time constant
ATL_TAU = 7   # days — acute training load time constant


def compute_fitness_curves(db: Session) -> list[dict]:
    """
    Compute CTL, ATL, TSB for every day from first run to today.
    Returns list of dicts sorted by date ascending.

    CTL_t = CTL_(t-1) + (TRIMP_t - CTL_(t-1)) × (1 - e^(-1/42))
    ATL_t = ATL_(t-1) + (TRIMP_t - ATL_(t-1)) × (1 - e^(-1/7))
    TSB_t = CTL_(t-1) - ATL_(t-1)  (yesterday's fitness - yesterday's fatigue)
    """
    ctl_k = 1 - math.exp(-1 / CTL_TAU)
    atl_k = 1 - math.exp(-1 / ATL_TAU)

    # Get all runs ordered by date
    runs = db.query(Run).order_by(Run.date).all()
    if not runs:
        return []

    # Build a dict of date → daily TRIMP
    daily_trimp: dict[str, float] = {}
    for run in runs:
        day = run.date.strftime("%Y-%m-%d")
        trimp = run.training_load or 0.0
        if trimp == 0 and run.avg_heart_rate and run.max_heart_rate:
            trimp = compute_trimp(run.duration_seconds or 0, run.avg_heart_rate, run.max_heart_rate)
        elif trimp == 0 and getattr(run, "workout_type", "running") != "strength_training":
            trimp = compute_trimp_from_pace(run.duration_seconds or 0, run.avg_pace_sec_per_km)
        daily_trimp[day] = daily_trimp.get(day, 0) + trimp

    # Iterate day by day
    start_date = runs[0].date.date()
    end_date = datetime.utcnow().date()
    current = start_date

    ctl = 0.0
    atl = 0.0
    results = []

    while current <= end_date:
        day_str = current.strftime("%Y-%m-%d")
        trimp = daily_trimp.get(day_str, 0.0)

        tsb = round(ctl - atl, 1)          # form = yesterday's fitness - yesterday's fatigue
        ctl = round(ctl + (trimp - ctl) * ctl_k, 1)
        atl = round(atl + (trimp - atl) * atl_k, 1)

        results.append({
            "date": day_str,
            "ctl": ctl,
            "atl": atl,
            "tsb": tsb,
            "trimp": round(trimp, 1),
        })

        # Persist to DB
        _upsert_daily_fitness(db, current, ctl, atl, tsb)
        current += timedelta(days=1)

    db.commit()
    return results


def _upsert_daily_fitness(db: Session, date, ctl: float, atl: float, tsb: float):
    dt = datetime.combine(date, datetime.min.time())
    metric = db.query(DailyMetric).filter_by(date=dt).first()
    if not metric:
        metric = DailyMetric(date=dt)
        db.add(metric)
    metric.ctl = ctl
    metric.atl = atl
    metric.tsb = tsb
    db.flush()


# ─────────────────────────────────────────────────────────────────────────────
# HR Zones (% of HRmax)
# ─────────────────────────────────────────────────────────────────────────────

def compute_hr_zones(max_hr: int, resting_hr: int = 0) -> dict:
    """
    HR zones calculated as pure percentage of HRmax.
    """
    zones = {
        "z1": {
            "name": "Zone 1: Recovery",
            "color": "#4ade80",
            "min": round(max_hr * 0.50),
            "max": round(max_hr * 0.60),
            "effort": "Very light; you can easily sing or hold long conversations.",
            "description": "Used for warm-ups, cool-downs, and active recovery to help flush out muscle soreness after a hard workout.",
        },
        "z2": {
            "name": "Zone 2: Aerobic / Base",
            "color": "#86efac",
            "min": round(max_hr * 0.60),
            "max": round(max_hr * 0.70),
            "effort": "Light; conversational pace where you can comfortably speak, though you need to catch your breath.",
            "description": "The 'Goldilocks' zone. Building your aerobic base in Zone 2 trains your body to burn fat for fuel, increases capillary density, and improves overall endurance while keeping the risk of injury very low. The bulk of a runner's weekly training (often 80%) should happen here.",
        },
        "z3": {
            "name": "Zone 3: Aerobic Threshold / Tempo",
            "color": "#fbbf24",
            "min": round(max_hr * 0.70),
            "max": round(max_hr * 0.80),
            "effort": "Moderate; chatter is at a minimum and full sentences become slightly difficult.",
            "description": "Improves cardiovascular fitness, overall running economy, and muscular strength. It teaches your body to sustain a faster pace over a longer period.",
        },
        "z4": {
            "name": "Zone 4: Anaerobic Threshold",
            "color": "#f97316",
            "min": round(max_hr * 0.80),
            "max": round(max_hr * 0.90),
            "effort": "Hard; talking takes heavy effort and you are approaching a redline.",
            "description": "Increases your lactate threshold—the point at which lactic acid rapidly builds in your blood. Training here allows you to push harder for longer periods during races before your muscles fatigue.",
        },
        "z5": {
            "name": "Zone 5: Maximum Effort",
            "color": "#ef4444",
            "min": round(max_hr * 0.90),
            "max": max_hr,
            "effort": "All-out; you can barely breathe, let alone speak.",
            "description": "Improves your VO2 Max and strengthens your heart's peak capacity. These are typically short bursts or sprint intervals that cannot be sustained for more than a few minutes.",
        },
    }
    return zones


def classify_hr_zone(hr: float, zones: dict) -> str:
    """Return the zone key (z1–z5) for a given heart rate."""
    for zone_key in ("z5", "z4", "z3", "z2", "z1"):
        if hr >= zones[zone_key]["min"]:
            return zone_key
    return "z1"


# ─────────────────────────────────────────────────────────────────────────────
# VDOT & Pace Prescriptions
# ─────────────────────────────────────────────────────────────────────────────

def riegel_predict(known_dist_m: float, known_time_sec: float, target_dist_m: float) -> float:
    """
    Riegel formula: T2 = T1 × (D2/D1)^1.06
    Predicts time for target distance from a known race result.
    """
    return known_time_sec * ((target_dist_m / known_dist_m) ** 1.06)


def compute_vdot(race_dist_m: float, race_time_sec: float) -> float:
    """
    Estimate VDOT from a race result using Daniels' formula approximation.
    VDOT ≈ (velocity in m/min × fractional O2 cost) / (fractional VO2max at that duration)
    Simplified approximation good to within ~2 VDOT units.
    """
    # Predict 5K equivalent time using Riegel
    time_5k = riegel_predict(race_dist_m, race_time_sec, 5000)
    speed_m_per_min = 5000 / (time_5k / 60)

    # VO2 at race pace (ml/kg/min) — polynomial from Daniels
    vo2_at_pace = -4.60 + 0.182258 * speed_m_per_min + 0.000104 * speed_m_per_min ** 2

    # % VO2max at 5K effort (~97.5% from tables)
    pct_vo2max = 0.8 + 0.1894393 * math.exp(-0.012778 * (time_5k / 60)) + \
                 0.2989558 * math.exp(-0.1932605 * (time_5k / 60))

    vdot = vo2_at_pace / pct_vo2max
    return round(max(20.0, min(85.0, vdot)), 1)


def compute_pace_zones(race_dist_m: float, race_time_sec: float) -> dict:
    """
    Compute training pace prescriptions from a recent race result.
    Uses threshold pace as anchor, then applies standard offsets.
    Returns all paces in seconds/km and formatted mm:ss/km strings.
    """
    # Predict threshold pace: ~60-min race equivalent (e.g. 15km for good runners, 10km for most)
    # We use 10K as the threshold benchmark (roughly 1-hour effort for most runners)
    time_10k = riegel_predict(race_dist_m, race_time_sec, 10000)
    threshold_pace = time_10k / 10  # sec/km

    # Pace zones as offsets from threshold
    zones = {
        "easy": {
            "name": "Easy Run",
            "description": "Conversational pace. Most of your weekly mileage.",
            "color": "#4ade80",
            "min_sec_km": threshold_pace + 75,
            "max_sec_km": threshold_pace + 105,
        },
        "long": {
            "name": "Long Run",
            "description": "Slower than easy. Build time on feet and fat burning.",
            "color": "#86efac",
            "min_sec_km": threshold_pace + 60,
            "max_sec_km": threshold_pace + 90,
        },
        "marathon": {
            "name": "Marathon Pace",
            "description": "Controlled, sustainable effort for 3–4+ hours.",
            "color": "#fbbf24",
            "min_sec_km": threshold_pace + 20,
            "max_sec_km": threshold_pace + 40,
        },
        "tempo": {
            "name": "Tempo Run",
            "description": "Comfortably hard. 20–40 min sustained. Builds lactate threshold.",
            "color": "#f97316",
            "min_sec_km": threshold_pace - 5,
            "max_sec_km": threshold_pace + 15,
        },
        "interval": {
            "name": "Interval / VO2max",
            "description": "Hard reps of 400m–1km. 3–5 min recovery between. Raises VO2max.",
            "color": "#ef4444",
            "min_sec_km": threshold_pace - 30,
            "max_sec_km": threshold_pace - 15,
        },
        "repetition": {
            "name": "Repetitions / Speed",
            "description": "Short fast reps of 200–400m. Full recovery. Improves form and speed.",
            "color": "#a855f7",
            "min_sec_km": threshold_pace - 55,
            "max_sec_km": threshold_pace - 40,
        },
    }

    # Add formatted strings
    for key, zone in zones.items():
        zone["min_formatted"] = _format_pace(zone["min_sec_km"])
        zone["max_formatted"] = _format_pace(zone["max_sec_km"])
        zone["display"] = f"{zone['min_formatted']} – {zone['max_formatted']} /km"

    return {
        "threshold_pace_sec_km": round(threshold_pace, 1),
        "threshold_pace_formatted": _format_pace(threshold_pace),
        "zones": zones,
    }


def _format_pace(sec_per_km: float) -> str:
    """Convert seconds/km to 'M:SS' string."""
    if not sec_per_km or sec_per_km <= 0:
        return "--:--"
    total = int(round(sec_per_km))
    return f"{total // 60}:{total % 60:02d}"


# ─────────────────────────────────────────────────────────────────────────────
# Recovery Score
# ─────────────────────────────────────────────────────────────────────────────

def compute_recovery_score(db: Session) -> dict:
    """
    Compute today's recovery score (0–100) based on:
    - Today's Form (TSB)
    - HRV log-transformed Z-score over the trailing 7 days
    - Resting HR Z-score over the trailing 7 days
    """
    import math
    
    # Anchor today to the latest daily metric in DB
    latest = db.query(DailyMetric).order_by(DailyMetric.date.desc()).first()
    if not latest:
        return {
            "recovery": None,
            "status": "insufficient_training_history",
            "components": {
                "hrv": { "score": None, "value_today": None, "baseline_mean": None },
                "rhr": { "score": None, "value_today": None, "baseline_mean": None },
                "form": { "score": None, "tsb_today": None }
            },
            "days_of_hrv_data": 0,
            "days_of_rhr_data": 0
        }

    # Fetch the latest 7 non-null HRV entries overall from history
    hrv_metrics = db.query(DailyMetric).filter(DailyMetric.hrv.isnot(None)).order_by(DailyMetric.date.desc()).limit(7).all()
    hrv_count = len(hrv_metrics)
    hrv_metrics.reverse()
    hrv_list = [m.hrv for m in hrv_metrics]
    today_hrv = hrv_list[-1] if hrv_count > 0 else None

    # Fetch the latest 7 non-null Resting HR entries overall from history
    rhr_metrics = db.query(DailyMetric).filter(DailyMetric.resting_hr.isnot(None)).order_by(DailyMetric.date.desc()).limit(7).all()
    rhr_count = len(rhr_metrics)
    rhr_metrics.reverse()
    rhr_list = [m.resting_hr for m in rhr_metrics]
    today_rhr = rhr_list[-1] if rhr_count > 0 else None

    tsb = latest.tsb
    
    # 1. HRV Component Score
    score_hrv = None
    if hrv_count >= 7:
        try:
            ln_hrv = [math.log(v) for v in hrv_list]
            mean_ln = sum(ln_hrv) / 7
            sd_ln = math.sqrt(sum((x - mean_ln) ** 2 for x in ln_hrv) / 7)
            if sd_ln == 0:
                score_hrv = 50.0
            else:
                z = (ln_hrv[-1] - mean_ln) / sd_ln
                score_hrv = max(0.0, min(100.0, 50.0 + z * 15.0))
        except (ValueError, ZeroDivisionError):
            score_hrv = 50.0
            
    # 2. RHR Component Score
    score_rhr = None
    if rhr_count >= 7:
        mean_rhr = sum(rhr_list) / 7
        sd_rhr = math.sqrt(sum((x - mean_rhr) ** 2 for x in rhr_list) / 7)
        if sd_rhr == 0:
            score_rhr = 50.0
        else:
            z = (mean_rhr - rhr_list[-1]) / sd_rhr  # Inverted: lower RHR is better
            score_rhr = max(0.0, min(100.0, 50.0 + z * 15.0))

    # 3. Form Component Score
    score_form = None
    if tsb is not None:
        score_form = max(0.0, min(100.0, 50.0 + (tsb * 2.0)))

    # Determine status & composite score
    recovery = None
    if tsb is None:
        status = "insufficient_training_history"
    elif hrv_count < 7:
        status = "insufficient_hrv_data"
    elif rhr_count < 7:
        status = "insufficient_rhr_data"
    else:
        status = "ok"
        composite = 0.35 * score_hrv + 0.25 * score_rhr + 0.40 * score_form
        recovery = round(composite)
        
    # Legacy compatibility fields
    color = "#718096"
    recommendation = "Building baseline metrics... Please sync at least 7 days of HRV and resting heart rate data."
    display_status = status
    
    if recovery is not None:
        if recovery >= 80:
            recommendation = "Great day for a hard workout — intervals or tempo run."
            display_status = "Ready"
            color = "#4ade80"
        elif recovery >= 65:
            recommendation = "Good to train. Moderate effort — aerobic run or tempo."
            display_status = "Good"
            color = "#86efac"
        elif recovery >= 50:
            recommendation = "Train easy today. Z1–Z2 only. Don't push it."
            display_status = "Moderate"
            color = "#fbbf24"
        elif recovery >= 35:
            recommendation = "Low recovery. Consider a rest day or very light walk/jog."
            display_status = "Low"
            color = "#f97316"
        else:
            recommendation = "Rest day. Your body is asking for it."
            display_status = "Poor"
            color = "#ef4444"
    else:
        if status == "insufficient_hrv_data":
            recommendation = f"HRV baseline building: {hrv_count}/7 days synced. Complete the baseline for full readiness score."
            display_status = "Building HRV"
        elif status == "insufficient_rhr_data":
            recommendation = f"Resting HR baseline building: {rhr_count}/7 days synced. Complete the baseline for full readiness score."
            display_status = "Building RHR"
        elif status == "insufficient_training_history":
            recommendation = "Systemic training balance curves missing. Calculate curves to activate training readiness metrics."
            display_status = "No History"

    avg_hrv = round(sum(v for v in hrv_list if v is not None) / hrv_count, 1) if hrv_count > 0 else None
    avg_rhr = round(sum(v for v in rhr_list if v is not None) / rhr_count, 1) if rhr_count > 0 else None

    return {
        "recovery": recovery,
        "score": recovery,  # backwards-compatible alias
        "status": status,   # raw prompt status values ('ok', etc.)
        "display_status": display_status,
        "color": color,
        "recommendation": recommendation,
        "hrv_today": round(today_hrv, 1) if today_hrv is not None else None,
        "hrv_7day_avg": avg_hrv,
        "resting_hr_today": round(today_rhr, 1) if today_rhr is not None else None,
        "resting_hr_7day_avg": avg_rhr,
        "components": {
            "hrv": {
                "score": round(score_hrv) if score_hrv is not None else None,
                "value_today": round(today_hrv, 1) if today_hrv is not None else None,
                "baseline_mean": avg_hrv
            },
            "rhr": {
                "score": round(score_rhr) if score_rhr is not None else None,
                "value_today": round(today_rhr, 1) if today_rhr is not None else None,
                "baseline_mean": avg_rhr
            },
            "form": {
                "score": round(score_form) if score_form is not None else None,
                "tsb_today": round(tsb, 1) if tsb is not None else None
            }
        },
        "days_of_hrv_data": hrv_count,
        "days_of_rhr_data": rhr_count
    }


# ─────────────────────────────────────────────────────────────────────────────
# Auto-detect best race result for VDOT calculation
# ─────────────────────────────────────────────────────────────────────────────

def get_best_recent_effort(db: Session, days: int = 90) -> Optional[dict]:
    """
    Find the best recent run to use for VDOT/pace zone calculation.
    Prioritizes runs > 1km, picks the one with best pace.
    """
    cutoff = datetime.utcnow() - timedelta(days=days)
    runs = db.query(Run).filter(
        Run.date >= cutoff,
        Run.distance_meters >= 1000,
        Run.avg_pace_sec_per_km.isnot(None),
        Run.workout_type == "running",
    ).order_by(Run.avg_pace_sec_per_km.asc()).all()

    if not runs:
        # Try all-time
        runs = db.query(Run).filter(
            Run.distance_meters >= 1000,
            Run.avg_pace_sec_per_km.isnot(None),
            Run.workout_type == "running",
        ).order_by(Run.avg_pace_sec_per_km.asc()).all()

    if not runs:
        return None

    best = runs[0]
    duration = best.duration_seconds or (best.avg_pace_sec_per_km * best.distance_meters / 1000)
    return {
        "run_id": best.id,
        "name": best.name,
        "date": best.date.isoformat(),
        "distance_m": best.distance_meters,
        "duration_sec": duration,
        "avg_pace_sec_km": best.avg_pace_sec_per_km,
    }

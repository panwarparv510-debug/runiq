"""
FastAPI backend — main entrypoint.
All API routes for the running dashboard.
"""
import os
import shutil
import tempfile
import logging
from pathlib import Path
from datetime import datetime, timedelta
from typing import Optional

from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session
from dotenv import load_dotenv

from database import init_db, get_db, Run, Lap, HeartRateSample, DailyMetric, AthleteProfile
from health_parser import parse_apple_health_zip, parse_health_auto_export_json, parse_hevy_csv
from analytics import (
    compute_fitness_curves,
    compute_hr_zones,
    compute_pace_zones,
    compute_recovery_score,
    compute_trimp,
    get_best_recent_effort,
)
from folder_watcher import watcher

load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("main")

app = FastAPI(title="Running Dashboard API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────────────────────────────────────────────────────────
# Startup
# ─────────────────────────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup():
    init_db()
    watcher.start()
    logger.info("Database initialized. Folder watcher started.")


@app.on_event("shutdown")
async def shutdown():
    watcher.stop()


# ─────────────────────────────────────────────────────────────────────────────
# Health / status
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/")
def root():
    return {"status": "ok", "message": "Running Dashboard API", "watcher": watcher.status}


@app.get("/status")
def status(db: Session = Depends(get_db)):
    total_workouts = db.query(Run).count()
    run_count = db.query(Run).filter(Run.workout_type == "running").count()
    strength_count = db.query(Run).filter(Run.workout_type == "strength_training").count()
    latest_run = db.query(Run).order_by(Run.date.desc()).first()
    return {
        "total_workouts": total_workouts,
        "run_count": run_count,
        "strength_count": strength_count,
        "latest_run": latest_run.date.isoformat() if latest_run else None,
        "watcher": watcher.status,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Data upload endpoints
# ─────────────────────────────────────────────────────────────────────────────

@app.post("/health/upload/apple")
async def upload_apple_health(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload Apple Health export.zip file for bulk historical import."""
    if not file.filename.endswith(".zip"):
        raise HTTPException(status_code=400, detail="Please upload the Apple Health export .zip file.")

    # Save to temp file
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, file.filename)

    try:
        with open(tmp_path, "wb") as f:
            content = await file.read()
            f.write(content)

        summary = parse_apple_health_zip(tmp_path, db)
        # Recompute fitness curves after import
        background_tasks.add_task(compute_fitness_curves, db)

        return {
            "success": True,
            "imported": summary,
            "message": f"Successfully imported {summary['runs']} runs and {summary['hr_samples']} HR samples.",
        }
    except Exception as e:
        logger.error(f"Apple Health import error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/health/upload/json")
async def upload_health_json(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload a Health Auto Export JSON file manually."""
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, file.filename)

    try:
        with open(tmp_path, "wb") as f:
            content = await file.read()
            f.write(content)

        summary = parse_health_auto_export_json(tmp_path, db)
        compute_fitness_curves(db)

        return {
            "success": True,
            "imported": summary,
            "message": f"Imported {summary['runs']} new workouts.",
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/health/upload/hevy")
async def upload_hevy_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload a Hevy CSV file manually."""
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, file.filename)

    try:
        with open(tmp_path, "wb") as f:
            content = await file.read()
            f.write(content)

        summary = parse_hevy_csv(tmp_path, db)
        compute_fitness_curves(db)

        return {
            "success": True,
            "imported": summary,
            "message": f"Imported {summary['workouts']} strength workouts from Hevy.",
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.post("/health/webhook")
async def health_webhook(request_body: dict, db: Session = Depends(get_db)):
    """
    Receive health data directly via HTTP POST from iOS Shortcut.
    Fallback if Google Drive sync isn't set up.
    """
    try:
        tmp_dir = tempfile.mkdtemp()
        tmp_path = os.path.join(tmp_dir, f"webhook_{datetime.utcnow().timestamp()}.json")
        import json
        with open(tmp_path, "w") as f:
            json.dump(request_body, f)

        summary = parse_health_auto_export_json(tmp_path, db)
        compute_fitness_curves(db)

        return {"success": True, "imported": summary}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ─────────────────────────────────────────────────────────────────────────────
# Runs
# ─────────────────────────────────────────────────────────────────────────────

def _format_pace(sec_per_km: Optional[float]) -> str:
    if not sec_per_km or sec_per_km <= 0:
        return "--:--"
    total = int(round(sec_per_km))
    return f"{total // 60}:{total % 60:02d}"


def _run_to_dict(run: Run) -> dict:
    total_zone_sec = (run.zone1_seconds or 0) + (run.zone2_seconds or 0) + \
                     (run.zone3_seconds or 0) + (run.zone4_seconds or 0) + (run.zone5_seconds or 0)
    return {
        "id": run.id,
        "name": run.name,
        "workout_type": getattr(run, "workout_type", "running"),
        "date": run.date.isoformat(),
        "source": run.source,
        "distance_km": round((run.distance_meters or 0) / 1000, 2),
        "distance_meters": run.distance_meters,
        "duration_seconds": run.duration_seconds,
        "duration_formatted": _format_duration(run.duration_seconds),
        "avg_pace_sec_km": run.avg_pace_sec_per_km,
        "avg_pace_formatted": _format_pace(run.avg_pace_sec_per_km),
        "avg_heart_rate": run.avg_heart_rate,
        "max_heart_rate": run.max_heart_rate,
        "avg_cadence": run.avg_cadence,
        "elevation_gain": run.total_elevation_gain,
        "calories": run.calories,
        "training_load": run.training_load,
        "zones": {
            "z1": run.zone1_seconds or 0,
            "z2": run.zone2_seconds or 0,
            "z3": run.zone3_seconds or 0,
            "z4": run.zone4_seconds or 0,
            "z5": run.zone5_seconds or 0,
            "total": total_zone_sec,
        },
    }


def _format_duration(seconds: Optional[int]) -> str:
    if not seconds:
        return "--"
    h = seconds // 3600
    m = (seconds % 3600) // 60
    s = seconds % 60
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


@app.get("/runs")
def list_runs(
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
):
    """List all runs, newest first."""
    runs = db.query(Run).order_by(Run.date.desc()).offset(offset).limit(limit).all()
    total = db.query(Run).count()
    return {
        "runs": [_run_to_dict(r) for r in runs],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.get("/runs/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db)):
    """Get full detail for a single run including laps and HR stream."""
    run = db.query(Run).filter_by(id=run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    laps = db.query(Lap).filter_by(run_id=run_id).order_by(Lap.lap_index).all()
    hr_samples = db.query(HeartRateSample).filter_by(run_id=run_id).order_by(
        HeartRateSample.timestamp
    ).all()

    result = _run_to_dict(run)
    result["laps"] = [
        {
            "index": lap.lap_index,
            "distance_km": round((lap.distance_meters or 0) / 1000, 2),
            "duration_seconds": lap.duration_seconds,
            "pace_formatted": _format_pace(lap.avg_pace_sec_per_km),
            "avg_hr": lap.avg_heart_rate,
            "max_hr": lap.max_heart_rate,
            "cadence": lap.avg_cadence,
        }
        for lap in laps
    ]
    result["hr_stream"] = []
    for sample in hr_samples:
        offset = (sample.timestamp - run.date).total_seconds()
        
        # Estimate cumulative distance (in km) based on time progress for runs
        if run.workout_type == "running" and run.duration_seconds and run.distance_meters:
            pct = min(1.0, max(0.0, offset / run.duration_seconds))
            dist_km = (pct * run.distance_meters) / 1000
        else:
            dist_km = 0.0

        result["hr_stream"].append({
            "time": sample.timestamp.isoformat(),
            "time_offset": offset,
            "hr": sample.heart_rate,
            "pace": sample.pace_sec_per_km,
            "distance": round(dist_km, 2),
        })
    return result


@app.get("/runs/weekly/summary")
def weekly_summary(weeks: int = 12, db: Session = Depends(get_db)):
    """Weekly training volume summary for the last N weeks."""
    cutoff = datetime.utcnow() - timedelta(weeks=weeks)
    runs = db.query(Run).filter(Run.date >= cutoff, Run.workout_type == "running").order_by(Run.date).all()

    weeks_data: dict[str, dict] = {}
    for run in runs:
        # ISO week key
        week_start = run.date - timedelta(days=run.date.weekday())
        week_key = week_start.strftime("%Y-%m-%d")
        if week_key not in weeks_data:
            weeks_data[week_key] = {"week": week_key, "km": 0.0, "runs": 0, "minutes": 0}
        weeks_data[week_key]["km"] += (run.distance_meters or 0) / 1000
        weeks_data[week_key]["runs"] += 1
        weeks_data[week_key]["minutes"] += (run.duration_seconds or 0) / 60

    result = sorted(weeks_data.values(), key=lambda x: x["week"])
    for w in result:
        w["km"] = round(w["km"], 1)
        w["minutes"] = round(w["minutes"])
    return result


# ─────────────────────────────────────────────────────────────────────────────
# Analytics
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/analytics/fitness")
def fitness_curves(days: int = 90, db: Session = Depends(get_db)):
    """Return CTL/ATL/TSB curves for the last N days."""
    all_curves = compute_fitness_curves(db)
    # Filter to requested window
    cutoff = (datetime.utcnow() - timedelta(days=days)).strftime("%Y-%m-%d")
    filtered = [d for d in all_curves if d["date"] >= cutoff]
    return {"curves": filtered}


@app.get("/analytics/recovery")
def recovery(db: Session = Depends(get_db)):
    """Today's recovery score and breakdown."""
    return compute_recovery_score(db)


@app.get("/analytics/pace-zones")
def pace_zones(
    race_distance_m: Optional[float] = None,
    race_time_sec: Optional[float] = None,
    db: Session = Depends(get_db),
):
    """
    Return pace zone prescriptions.
    If no race data provided, auto-detects best recent effort from DB.
    """
    if not race_distance_m or not race_time_sec:
        best = get_best_recent_effort(db)
        if not best:
            raise HTTPException(
                status_code=404,
                detail="No runs found. Import your Apple Health data first.",
            )
        race_distance_m = best["distance_m"]
        race_time_sec = best["duration_sec"]
        source = best

    else:
        source = {"custom": True}

    zones = compute_pace_zones(race_distance_m, race_time_sec)
    zones["source"] = source
    return zones


@app.get("/analytics/hr-zones")
def hr_zones(
    max_hr: int = 190,
    resting_hr: int = 55,
    db: Session = Depends(get_db),
):
    """Return Karvonen HR zones. Auto-reads resting HR from DB if available."""
    # Try to get resting HR from recent data
    latest = db.query(DailyMetric).filter(
        DailyMetric.resting_hr.isnot(None)
    ).order_by(DailyMetric.date.desc()).first()

    if latest and latest.resting_hr:
        resting_hr = int(latest.resting_hr)

    return {
        "max_hr": max_hr,
        "resting_hr": resting_hr,
        "zones": compute_hr_zones(max_hr, resting_hr),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Athlete profile
# ─────────────────────────────────────────────────────────────────────────────

class ProfileUpdate(BaseModel):
    max_hr: Optional[int] = None
    resting_hr: Optional[int] = None
    age: Optional[int] = None
    weight_kg: Optional[float] = None
    race_distance_m: Optional[float] = None
    race_time_sec: Optional[float] = None


@app.get("/profile")
def get_profile(db: Session = Depends(get_db)):
    profile = db.query(AthleteProfile).first()
    if not profile:
        return {"configured": False}
    return {
        "configured": True,
        "name": profile.name,
        "age": profile.age,
        "weight_kg": profile.weight_kg,
        "max_hr": profile.max_heart_rate,
        "resting_hr": profile.resting_heart_rate,
        "estimated_vdot": profile.estimated_vdot,
    }


@app.post("/profile")
def update_profile(data: ProfileUpdate, db: Session = Depends(get_db)):
    profile = db.query(AthleteProfile).first()
    if not profile:
        profile = AthleteProfile(source_id="local")
        db.add(profile)

    if data.max_hr:
        profile.max_heart_rate = data.max_hr
    if data.resting_hr:
        profile.resting_heart_rate = data.resting_hr
    if data.age:
        profile.age = data.age
    if data.weight_kg:
        profile.weight_kg = data.weight_kg
    profile.updated_at = datetime.utcnow()

    db.commit()
    return {"success": True}


@app.get("/analytics/lifts")
def get_lifts_analytics(db: Session = Depends(get_db)):
    """Fetch analytics for strength training workouts."""
    lifts = db.query(Run).filter(Run.workout_type == "strength_training").order_by(Run.date.desc()).all()
    
    total_count = len(lifts)
    total_sec = sum(l.duration_seconds or 0 for l in lifts)
    total_cals = sum(l.calories or 0 for l in lifts)
    
    # Calculate weekly history for chart
    weekly_data: dict[str, dict] = {}
    for l in lifts:
        week_start = l.date - timedelta(days=l.date.weekday())
        week_key = week_start.strftime("%Y-%m-%d")
        if week_key not in weekly_data:
            weekly_data[week_key] = {"week": week_key, "duration_min": 0, "sessions": 0, "kcal": 0}
        weekly_data[week_key]["duration_min"] += round((l.duration_seconds or 0) / 60)
        weekly_data[week_key]["sessions"] += 1
        weekly_data[week_key]["kcal"] += round(l.calories or 0)

    # Sort history chronologically
    history = sorted(weekly_data.values(), key=lambda x: x["week"])[-12:]
    
    # Custom insights calculations
    avg_duration_min = round((total_sec / 60) / total_count) if total_count > 0 else 0
    avg_cals = round(total_cals / total_count) if total_count > 0 else 0
    
    # Metabolic efficiency (kcal per hour)
    metabolic_rate = round(total_cals / (total_sec / 3600)) if total_sec > 0 else 0

    return {
        "total_sessions": total_count,
        "total_duration_hours": round(total_sec / 3600, 1),
        "total_calories": round(total_cals),
        "avg_duration_minutes": avg_duration_min,
        "avg_calories": avg_cals,
        "metabolic_rate_kcal_hr": metabolic_rate,
        "weekly_history": history,
        "workouts": [_run_to_dict(l) for l in lifts]
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

"""
Health data parser.
Handles two formats:
  1. Apple Health XML export (.zip containing export.xml) — for historical bulk import
  2. Health Auto Export JSON — for ongoing auto-sync via Google Drive / direct upload
"""
import os
import json
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Optional
from sqlalchemy.orm import Session
from database import Run, Lap, HeartRateSample, DailyMetric


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _parse_date(date_str: str) -> Optional[datetime]:
    for fmt in (
        "%Y-%m-%d %H:%M:%S %z", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%dT%H:%M:%S%z",
        "%d %b %Y, %H:%M", "%d %b %Y, %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"
    ):
        try:
            return datetime.strptime(date_str.strip(), fmt).replace(tzinfo=None)
        except (ValueError, AttributeError):
            continue
    return None


def _try_float(obj: dict, keys: tuple) -> Optional[float]:
    for key in keys:
        val = obj.get(key)
        if val is not None:
            if isinstance(val, dict):
                val = val.get("qty") or val.get("qty") or val.get("value")
            try:
                return float(val)
            except (ValueError, TypeError):
                pass
    return None


def _upsert_daily(db: Session, date: datetime, resting_hr: float = None, hrv: float = None):
    d = date.replace(hour=0, minute=0, second=0, microsecond=0)
    m = db.query(DailyMetric).filter_by(date=d).first()
    if not m:
        m = DailyMetric(date=d)
        db.add(m)
    if resting_hr is not None:
        m.resting_hr = resting_hr
    if hrv is not None:
        m.hrv = hrv
    db.flush()


# ─────────────────────────────────────────────────────────────────────────────
# Apple Health XML Export
# ─────────────────────────────────────────────────────────────────────────────

RUNNING_TYPES = {"HKWorkoutActivityTypeRunning", "HKWorkoutActivityTypeTrailRunning"}
STRENGTH_TYPES = {"HKWorkoutActivityTypeTraditionalStrengthTraining", "HKWorkoutActivityTypeFunctionalStrengthTraining", "HKWorkoutActivityTypeCoreTraining"}
ALL_WORKOUT_TYPES = RUNNING_TYPES.union(STRENGTH_TYPES)
HR_TYPE = "HKQuantityTypeIdentifierHeartRate"
HRV_TYPE = "HKQuantityTypeIdentifierHeartRateVariabilitySDNN"
RESTING_HR_TYPE = "HKQuantityTypeIdentifierRestingHeartRate"


def parse_apple_health_zip(zip_path: str, db: Session) -> dict:
    summary = {"runs": 0, "hr_samples": 0, "skipped": 0}

    with zipfile.ZipFile(zip_path, "r") as zf:
        xml_files = [f for f in zf.namelist() if f.endswith("export.xml")]
        if not xml_files:
            raise ValueError("No export.xml found in the zip file.")

        # Pass 1: collect all HR + HRV + resting HR records
        hr_records: dict[str, float] = {}
        with zf.open(xml_files[0]) as f:
            for event, elem in ET.iterparse(f, events=("start",)):
                if elem.tag != "Record":
                    continue
                rtype = elem.get("type", "")
                val = elem.get("value", "")
                start = elem.get("startDate", "")

                if rtype == HR_TYPE:
                    try:
                        hr_records[start] = float(val)
                    except (ValueError, TypeError):
                        pass
                elif rtype == HRV_TYPE:
                    dt = _parse_date(start)
                    if dt:
                        try:
                            _upsert_daily(db, dt, hrv=float(val))
                        except (ValueError, TypeError):
                            pass
                elif rtype == RESTING_HR_TYPE:
                    dt = _parse_date(start)
                    if dt:
                        try:
                            _upsert_daily(db, dt, resting_hr=float(val))
                        except (ValueError, TypeError):
                            pass
                elem.clear()

        # Pass 2: parse workouts
        with zf.open(xml_files[0]) as f:
            for event, elem in ET.iterparse(f, events=("start", "end")):
                if event == "start" and elem.tag == "Workout":
                    atype = elem.get("workoutActivityType", "")
                    if atype not in ALL_WORKOUT_TYPES:
                        continue

                    start_dt = _parse_date(elem.get("startDate", ""))
                    end_dt = _parse_date(elem.get("endDate", ""))
                    if not start_dt or not end_dt:
                        continue

                    if db.query(Run).filter_by(date=start_dt, source="apple_health").first():
                        summary["skipped"] += 1
                        continue

                    duration = int((end_dt - start_dt).total_seconds())
                    dist_m = 0.0
                    avg_hr = None
                    max_hr = None

                    for stat in elem.findall("WorkoutStatistics"):
                        stype = stat.get("type", "")
                        if "Distance" in stype:
                            try:
                                v = float(stat.get("sum", "0"))
                                u = stat.get("unit", "m")
                                dist_m = v * 1000 if u == "km" else v
                            except (ValueError, TypeError):
                                pass
                        elif stype == HR_TYPE:
                            try:
                                avg_hr = float(stat.get("average", "0")) or None
                                max_hr = float(stat.get("maximum", "0")) or None
                            except (ValueError, TypeError):
                                pass

                    is_strength = atype in STRENGTH_TYPES
                    w_type = "strength_training" if is_strength else "running"
                    name_prefix = "Strength Training" if is_strength else "Run"

                    avg_pace = (duration / dist_m * 1000) if (dist_m > 0 and not is_strength) else None
                    run = Run(
                        source="apple_health",
                        workout_type=w_type,
                        name=f"{name_prefix} — {start_dt.strftime('%b %d, %Y')}",
                        date=start_dt,
                        distance_meters=0.0 if is_strength else dist_m,
                        duration_seconds=duration,
                        avg_pace_sec_per_km=avg_pace,
                        avg_heart_rate=avg_hr,
                        max_heart_rate=max_hr,
                    )
                    db.add(run)
                    db.flush()

                    # Attach HR samples from global records within this workout's window
                    count = _attach_hr(db, run, start_dt, end_dt, hr_records)
                    summary["hr_samples"] += count
                    summary["runs"] += 1

                elif event == "end" and elem.tag == "Workout":
                    elem.clear()

        db.commit()
    return summary


def _attach_hr(db, run, start, end, hr_records):
    samples = [
        (_parse_date(k), v)
        for k, v in hr_records.items()
        if (dt := _parse_date(k)) and start <= dt <= end
    ]
    samples.sort(key=lambda x: x[0])
    step = max(1, len(samples) // 200)
    for i in range(0, len(samples), step):
        dt, hr = samples[i]
        db.add(HeartRateSample(run_id=run.id, timestamp=dt, heart_rate=hr))
    return len(samples)


# ─────────────────────────────────────────────────────────────────────────────
# Health Auto Export JSON (Google Drive sync)
# ─────────────────────────────────────────────────────────────────────────────

def parse_health_auto_export_json(json_path: str, db: Session) -> dict:
    summary = {"runs": 0, "hr_samples": 0, "skipped": 0}

    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    # Parse daily metrics (HRV / Resting HR) if present in the export
    metrics = data.get("metrics") or data.get("data", {}).get("metrics") or []
    for m in metrics:
        name = m.get("name", "").lower()
        mdata = m.get("data", [])
        if "heart_rate_variability" in name or "hrv" in name:
            for d in mdata:
                date_dt = _parse_date(d.get("date"))
                qty = d.get("qty")
                if date_dt and qty:
                    _upsert_daily(db, date_dt, hrv=float(qty))
        elif "resting_heart_rate" in name or "resting_hr" in name or "resting_heart" in name:
            for d in mdata:
                date_dt = _parse_date(d.get("date"))
                qty = d.get("qty")
                if date_dt and qty:
                    _upsert_daily(db, date_dt, resting_hr=float(qty))

    workouts = (data.get("workouts") or data.get("Workouts") or
                data.get("data", {}).get("workouts") or [])
    hr_data = (data.get("heartRate") or data.get("heart_rate") or
               data.get("data", {}).get("heartRate") or [])

    hr_by_time: dict[str, float] = {}
    for rec in hr_data:
        ts = rec.get("date") or rec.get("startDate") or rec.get("timestamp")
        val = rec.get("value") or rec.get("qty")
        if ts and val:
            try:
                hr_by_time[ts] = float(val)
            except (ValueError, TypeError):
                pass

    for w in workouts:
        wtype = (w.get("workoutActivityType") or w.get("type") or w.get("name") or "").lower()
        
        is_run = "run" in wtype
        is_strength = any(s in wtype for s in ("strength", "weight", "lifting", "core", "traditionalstrengthtraining", "functionalstrengthtraining", "other"))
        
        # If it is 'other', ensure it doesn't have a valid running distance
        if wtype == "other" and w.get("distance"):
            is_strength = False

        if not is_run and not is_strength:
            continue

        start_str = w.get("startDate") or w.get("start")
        end_str = w.get("endDate") or w.get("end")
        start_dt = _parse_date(start_str) if start_str else None
        end_dt = _parse_date(end_str) if end_str else None

        if not start_dt:
            continue
        if db.query(Run).filter_by(date=start_dt, source="apple_health").first():
            summary["skipped"] += 1
            continue

        duration = int((end_dt - start_dt).total_seconds()) if end_dt else int(_try_float(w, ("duration",)) or 0)

        dist_m = 0.0
        if not is_strength:
            for key in ("totalDistance", "distance", "distanceWalkingRunning"):
                raw = w.get(key)
                if raw:
                    try:
                        v = float(raw)
                        u = (w.get("totalDistanceUnit") or w.get("distanceUnit") or "m").lower()
                        dist_m = v * 1000 if u == "km" else v
                        break
                    except (ValueError, TypeError):
                        pass

        avg_pace = (duration / dist_m * 1000) if (dist_m > 0 and duration > 0 and not is_strength) else None
        avg_hr = _try_float(w, ("averageHeartRate", "avgHeartRate", "avg_heart_rate"))
        max_hr = _try_float(w, ("maxHeartRate", "max_heart_rate"))
        cadence = _try_float(w, ("averageCadence", "cadence", "stepCadence"))
        
        # Read calories and handle kJ to kcal conversion
        cals_val = w.get("activeEnergyBurned") or w.get("calories") or w.get("totalEnergyBurned")
        calories = None
        if cals_val:
            val = cals_val.get("qty") if isinstance(cals_val, dict) else cals_val
            unit = (cals_val.get("units") if isinstance(cals_val, dict) else "kcal").lower()
            try:
                calories = float(val)
                if "kj" in unit:
                    calories = calories * 0.239006
            except (ValueError, TypeError):
                pass

        w_type = "strength_training" if is_strength else "running"
        name_prefix = "Strength Training" if is_strength else "Run"

        run = Run(
            source="apple_health",
            workout_type=w_type,
            name=f"{name_prefix} — {start_dt.strftime('%b %d, %Y')}",
            date=start_dt,
            distance_meters=0.0 if is_strength else dist_m,
            duration_seconds=duration,
            avg_pace_sec_per_km=avg_pace,
            avg_heart_rate=avg_hr,
            max_heart_rate=max_hr,
            avg_cadence=cadence,
            calories=calories,
        )
        db.add(run)
        db.flush()

        # Inline HR samples
        inline = w.get("heartRateData") or w.get("heartRate") or []
        if inline:
            step = max(1, len(inline) // 200)
            for i in range(0, len(inline), step):
                e = inline[i]
                ts_str = e.get("date") or e.get("timestamp")
                hr_val = e.get("value") or e.get("bpm") or e.get("qty")
                if hr_val:
                    try:
                        ts = _parse_date(ts_str) if ts_str else start_dt
                        db.add(HeartRateSample(run_id=run.id, timestamp=ts or start_dt, heart_rate=float(hr_val)))
                        summary["hr_samples"] += 1
                    except (ValueError, TypeError):
                        pass
        elif hr_by_time and end_dt:
            count = _attach_hr(db, run, start_dt, end_dt, hr_by_time)
            summary["hr_samples"] += count

        # Laps
        for i, lap in enumerate(w.get("laps") or []):
            lap_dist = _try_float(lap, ("distance", "totalDistance")) or 0
            lap_dur = _try_float(lap, ("duration", "elapsed_time")) or 0
            lap_pace = (lap_dur / lap_dist * 1000) if lap_dist > 0 and lap_dur > 0 else None
            db.add(Lap(
                run_id=run.id, lap_index=i,
                distance_meters=lap_dist, duration_seconds=lap_dur,
                avg_pace_sec_per_km=lap_pace,
                avg_heart_rate=_try_float(lap, ("averageHeartRate", "heartRate")),
                max_heart_rate=_try_float(lap, ("maxHeartRate",)),
                avg_cadence=_try_float(lap, ("cadence", "averageCadence")),
            ))

        summary["runs"] += 1

    db.commit()
    return summary


def parse_hevy_csv(file_path: str, db: Session) -> dict:
    import csv
    summary = {"workouts": 0, "skipped": 0}
    
    with open(file_path, mode="r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        # Normalize header names (lowercase, stripped)
        headers = {h.strip().lower(): h for h in reader.fieldnames or []}
        
        title_key = next((headers[k] for k in ("title", "workout name", "workout_name") if k in headers), None)
        start_key = next((headers[k] for k in ("start_time", "start time", "date", "created_at") if k in headers), None)
        end_key = next((headers[k] for k in ("end_time", "end time") if k in headers), None)
        duration_key = next((headers[k] for k in ("duration_seconds", "workout duration", "workout_duration", "duration", "seconds") if k in headers), None)

        if not start_key:
            raise ValueError("CSV missing required timestamp column (e.g. 'start_time' or 'date')")

        # Group rows by workout session (grouping by date string)
        workout_sessions: dict[str, list[dict]] = {}
        for row in reader:
            s_val = row.get(start_key)
            if not s_val:
                continue
            workout_sessions.setdefault(s_val, []).append(row)

        from database import AthleteProfile
        p = db.query(AthleteProfile).first()
        weight = p.weight_kg if (p and p.weight_kg) else 70.0

        for start_str, rows in workout_sessions.items():
            first_row = rows[0]
            start_dt = _parse_date(start_str)
            if not start_dt:
                continue

            # Check if this workout already exists
            if db.query(Run).filter_by(date=start_dt).first():
                summary["skipped"] += 1
                continue

            # Calculate duration
            duration = 0
            if duration_key:
                raw_dur = first_row.get(duration_key)
                if raw_dur:
                    try:
                        if ":" in str(raw_dur):
                            parts = [int(p) for p in str(raw_dur).split(":")]
                            if len(parts) == 2:
                                duration = parts[0] * 60 + parts[1]
                            elif len(parts) == 3:
                                duration = parts[0] * 3600 + parts[1] * 60 + parts[2]
                        else:
                            duration = int(float(raw_dur))
                    except (ValueError, TypeError):
                        pass

            if duration <= 0 and end_key:
                e_val = first_row.get(end_key)
                end_dt = _parse_date(e_val) if e_val else None
                if end_dt:
                    duration = int((end_dt - start_dt).total_seconds())

            # Fallback (default 45 minutes)
            if duration <= 0:
                duration = 2700

            title = first_row.get(title_key) or "Strength Workout"
            
            # Default MET 4.0 for generic strength training calories
            calories = round(4.0 * weight * (duration / 3600))
            trimp = round(30.0 * (duration / 3600))  # approx 30 TRIMP load per hour

            workout = Run(
                source="hevy_csv",
                workout_type="strength_training",
                name=f"{title} — {start_dt.strftime('%b %d, %Y')}",
                date=start_dt,
                distance_meters=0.0,
                duration_seconds=duration,
                avg_pace_sec_per_km=None,
                avg_heart_rate=None,
                max_heart_rate=None,
                calories=calories,
                training_load=trimp,
            )
            db.add(workout)
            summary["workouts"] += 1
        
        db.commit()
    return summary

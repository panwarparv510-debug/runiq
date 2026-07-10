"""
Database models and setup for the Running Dashboard.
Uses SQLite via SQLAlchemy for local storage.
"""
from sqlalchemy import create_engine, Column, Integer, Float, String, DateTime, Boolean, Text, ForeignKey
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker, relationship
from datetime import datetime
import os
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./fitness.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class Run(Base):
    __tablename__ = "runs"
    id = Column(Integer, primary_key=True)
    strava_id = Column(String, unique=True, nullable=True)
    source = Column(String, default="apple_health")  # "strava" or "apple_health"
    workout_type = Column(String, default="running")  # "running" or "strength_training"
    name = Column(String)
    date = Column(DateTime, nullable=False)
    distance_meters = Column(Float)
    duration_seconds = Column(Integer)
    avg_pace_sec_per_km = Column(Float)
    avg_heart_rate = Column(Float)
    max_heart_rate = Column(Float)
    avg_cadence = Column(Float)
    total_elevation_gain = Column(Float)
    calories = Column(Float)
    suffer_score = Column(Integer)
    # HR zone times in seconds
    zone1_seconds = Column(Float, default=0)
    zone2_seconds = Column(Float, default=0)
    zone3_seconds = Column(Float, default=0)
    zone4_seconds = Column(Float, default=0)
    zone5_seconds = Column(Float, default=0)
    # Calculated
    training_load = Column(Float)   # TRIMP
    start_lat = Column(Float)
    start_lng = Column(Float)

    laps = relationship("Lap", back_populates="run", cascade="all, delete-orphan")
    hr_samples = relationship("HeartRateSample", back_populates="run", cascade="all, delete-orphan")


class Lap(Base):
    __tablename__ = "laps"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), nullable=False)
    lap_index = Column(Integer)
    distance_meters = Column(Float)
    duration_seconds = Column(Float)
    avg_pace_sec_per_km = Column(Float)
    avg_heart_rate = Column(Float)
    max_heart_rate = Column(Float)
    avg_cadence = Column(Float)

    run = relationship("Run", back_populates="laps")


class HeartRateSample(Base):
    __tablename__ = "hr_samples"
    id = Column(Integer, primary_key=True)
    run_id = Column(Integer, ForeignKey("runs.id"), nullable=False)
    timestamp = Column(DateTime, nullable=False)
    heart_rate = Column(Float)
    pace_sec_per_km = Column(Float)
    distance_meters = Column(Float)

    run = relationship("Run", back_populates="hr_samples")


class AthleteProfile(Base):
    __tablename__ = "athlete_profiles"
    id = Column(Integer, primary_key=True)
    source_id = Column(String, unique=True)
    name = Column(String)
    age = Column(Integer)
    weight_kg = Column(Float)
    max_heart_rate = Column(Integer)
    resting_heart_rate = Column(Integer)
    estimated_vdot = Column(Float)
    estimated_vo2max = Column(Float)
    updated_at = Column(DateTime, default=datetime.utcnow)


class DailyMetric(Base):
    __tablename__ = "daily_metrics"
    id = Column(Integer, primary_key=True)
    date = Column(DateTime, unique=True, nullable=False)
    ctl = Column(Float)
    atl = Column(Float)
    tsb = Column(Float)
    resting_hr = Column(Float)
    hrv = Column(Float)
    sleep_hours = Column(Float)
    recovery_score = Column(Float)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    Base.metadata.create_all(bind=engine)
    # Simple migration logic for existing databases
    from sqlalchemy import text
    with engine.connect() as conn:
        try:
            conn.execute(text("ALTER TABLE runs ADD COLUMN workout_type VARCHAR DEFAULT 'running'"))
            conn.commit()
        except Exception:
            # Column already exists or error
            pass

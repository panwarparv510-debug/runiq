"""
Google Drive folder watcher.
Watches ~/Google Drive/HealthExports/ for new JSON files exported by Health Auto Export.
Auto-ingests them into the database when detected.
"""
import os
import time
import json
import shutil
import threading
import logging
from pathlib import Path
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from database import SessionLocal, Run
from health_parser import parse_health_auto_export_json

logger = logging.getLogger("folder_watcher")

# Common cloud sync paths on macOS (iCloud and Google Drive)
SYNC_PATHS = [
    os.path.expanduser("~/Library/Mobile Documents/com~apple~CloudDocs/HealthExports"),
    os.path.expanduser("~/Google Drive/My Drive/HealthExports"),
    os.path.expanduser("~/Google Drive/HealthExports"),
    os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/My Drive/HealthExports"),
]

WATCH_INTERVAL_SECONDS = 30


def find_watch_folder() -> Path | None:
    """Locate either the iCloud Drive or Google Drive HealthExports folder on this Mac."""
    import glob

    for pattern in SYNC_PATHS:
        matches = glob.glob(pattern)
        if matches:
            path = Path(matches[0])
            if path.exists():
                return path

    # Try to find any Google Drive root as fallback
    cloud_storage = Path(os.path.expanduser("~/Library/CloudStorage"))
    if cloud_storage.exists():
        for entry in cloud_storage.iterdir():
            if "GoogleDrive" in entry.name:
                my_drive = entry / "My Drive" / "HealthExports"
                my_drive.mkdir(parents=True, exist_ok=True)
                return my_drive

    return None


class FolderWatcher:
    """
    Watches a folder for new JSON files and ingests them into the database.
    Runs in a background thread.
    """

    def __init__(self, watch_folder: Path = None):
        self.watch_folder = watch_folder or find_watch_folder()
        self.processed_folder = None
        self.running = False
        self._thread = None
        self._seen_files: set[str] = set()

        if self.watch_folder:
            self.processed_folder = self.watch_folder / "processed"
            self.processed_folder.mkdir(parents=True, exist_ok=True)
            # Seed seen files with already-processed ones
            self._seed_seen_files()
            logger.info(f"[watcher] Watching: {self.watch_folder}")
        else:
            logger.warning("[watcher] Google Drive folder not found. Watcher disabled.")

    def _seed_seen_files(self):
        """Mark already-processed files so we don't re-ingest them."""
        if self.processed_folder and self.processed_folder.exists():
            for f in self.processed_folder.glob("*.json"):
                self._seen_files.add(f.name)

    def start(self):
        """Start the background watcher thread."""
        if not self.watch_folder:
            return
        self.running = True
        self._thread = threading.Thread(target=self._watch_loop, daemon=True)
        self._thread.start()
        logger.info("[watcher] Started background watcher thread.")

    def stop(self):
        """Stop the watcher."""
        self.running = False

    def _watch_loop(self):
        while self.running:
            try:
                self._check_for_new_files()
            except Exception as e:
                logger.error(f"[watcher] Error during check: {e}")
            time.sleep(WATCH_INTERVAL_SECONDS)

    def _check_for_new_files(self):
        """Check for new JSON files in the watch folder and ingest them."""
        if not self.watch_folder or not self.watch_folder.exists():
            return

        new_files = [
            f for f in self.watch_folder.glob("*.json")
            if f.name not in self._seen_files
        ]

        for json_file in new_files:
            logger.info(f"[watcher] New file detected: {json_file.name}")
            try:
                db: Session = SessionLocal()
                summary = parse_health_auto_export_json(str(json_file), db)
                db.close()
                logger.info(
                    f"[watcher] Ingested {json_file.name}: "
                    f"{summary['runs']} runs, {summary['hr_samples']} HR samples, "
                    f"{summary['skipped']} skipped"
                )
                # Move to processed folder
                dest = self.processed_folder / json_file.name
                shutil.move(str(json_file), str(dest))
                self._seen_files.add(json_file.name)

            except Exception as e:
                logger.error(f"[watcher] Failed to ingest {json_file.name}: {e}")

    def ingest_now(self, json_path: str) -> dict:
        """Manually ingest a specific file (used by the API upload endpoint)."""
        db: Session = SessionLocal()
        try:
            summary = parse_health_auto_export_json(json_path, db)
            return summary
        finally:
            db.close()

    @property
    def status(self) -> dict:
        return {
            "watching": self.watch_folder is not None,
            "folder": str(self.watch_folder) if self.watch_folder else None,
            "running": self.running,
            "processed_count": len(self._seen_files),
        }


# Global watcher instance (started when backend starts)
watcher = FolderWatcher()

use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepSnapshotFile {
    pub date: Option<String>,
    #[serde(alias = "steps")]
    pub total_steps: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepDeltaPayload {
    pub delta_steps: u32,
    pub total_steps: u32,
    pub source: &'static str,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepBridgeStatus {
    pub enabled: bool,
    pub source_path: Option<String>,
    pub today_steps: u32,
    pub last_sync_date: String,
}

#[derive(Debug)]
struct StepBridgeInner {
    enabled: bool,
    source_path: Option<PathBuf>,
    last_known_steps: u32,
    last_sync_date: String,
}

#[derive(Clone)]
pub struct StepBridgeState {
    inner: Arc<Mutex<StepBridgeInner>>,
}

impl StepBridgeState {
    pub fn new() -> Self {
        let default_path = dirs::data_local_dir().map(|dir| {
            dir.join("pixel-journey-desktop")
                .join("health_steps_snapshot.json")
        });
        Self {
            inner: Arc::new(Mutex::new(StepBridgeInner {
                enabled: false,
                source_path: default_path,
                last_known_steps: 0,
                last_sync_date: today_str(),
            })),
        }
    }

    pub fn status(&self) -> StepBridgeStatus {
        let guard = self.inner.lock().unwrap();
        StepBridgeStatus {
            enabled: guard.enabled,
            source_path: guard
                .source_path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string()),
            today_steps: guard.last_known_steps,
            last_sync_date: guard.last_sync_date.clone(),
        }
    }

    pub fn set_enabled(&self, enabled: bool) -> StepBridgeStatus {
        {
            let mut guard = self.inner.lock().unwrap();
            guard.enabled = enabled;
        }
        self.status()
    }

    pub fn set_source_path(&self, path: String) -> StepBridgeStatus {
        {
            let mut guard = self.inner.lock().unwrap();
            guard.source_path = if path.trim().is_empty() {
                None
            } else {
                Some(PathBuf::from(path.trim()))
            };
        }
        self.status()
    }

    /// Hidden debug injection: immediately adds `delta_steps` and emits `step-delta`.
    pub fn inject_steps(&self, app: &AppHandle, delta_steps: u32) -> StepDeltaPayload {
        let today = today_str();
        let total_steps = {
            let mut guard = self.inner.lock().unwrap();
            if guard.last_sync_date != today {
                guard.last_sync_date = today;
                guard.last_known_steps = 0;
            }
            guard.last_known_steps = guard.last_known_steps.saturating_add(delta_steps);
            guard.last_known_steps
        };

        let payload = StepDeltaPayload {
            delta_steps,
            total_steps,
            source: "steps",
            timestamp_ms: now_ms(),
        };
        let _ = app.emit("step-delta", payload.clone());
        payload
    }

    /// Reads the configured JSON snapshot (e.g. Apple Health export) and emits only the new delta.
    pub fn poll_snapshot_once(&self, app: &AppHandle) -> Option<StepDeltaPayload> {
        let (enabled, path) = {
            let guard = self.inner.lock().unwrap();
            (guard.enabled, guard.source_path.clone())
        };

        if !enabled {
            return None;
        }
        let path = path?;
        let raw = fs::read_to_string(path).ok()?;
        let snapshot: StepSnapshotFile = serde_json::from_str(&raw).ok()?;

        let today = today_str();
        if let Some(ref file_date) = snapshot.date {
            if file_date != &today {
                return None;
            }
        }

        let delta = {
            let mut guard = self.inner.lock().unwrap();
            if guard.last_sync_date != today {
                guard.last_sync_date = today;
                guard.last_known_steps = 0;
            }
            if snapshot.total_steps > guard.last_known_steps {
                let diff = snapshot.total_steps - guard.last_known_steps;
                guard.last_known_steps = snapshot.total_steps;
                diff
            } else {
                0
            }
        };

        if delta == 0 {
            return None;
        }

        let payload = StepDeltaPayload {
            delta_steps: delta,
            total_steps: snapshot.total_steps,
            source: "steps",
            timestamp_ms: now_ms(),
        };
        let _ = app.emit("step-delta", payload.clone());
        Some(payload)
    }

    pub fn spawn_background_watcher(&self, app: AppHandle) {
        let state = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                state.poll_snapshot_once(&app);
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
        });
    }
}

fn today_str() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

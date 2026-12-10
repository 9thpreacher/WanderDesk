use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::menu::CheckMenuItem;
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, Wry};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorSize {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub index: usize,
    pub name: String,
    pub is_primary: bool,
    pub position: MonitorPosition,
    pub size: MonitorSize,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct MonitorPreference {
    preferred_index: usize,
    preferred_name: Option<String>,
}

#[derive(Clone, Default)]
pub struct MonitorManagerState {
    inner: Arc<Mutex<MonitorInner>>,
}

#[derive(Default)]
struct MonitorInner {
    active_index: usize,
    tray_items: Vec<(usize, CheckMenuItem<Wry>)>,
}

impl MonitorManagerState {
    pub fn set_tray_items(&self, items: Vec<(usize, CheckMenuItem<Wry>)>) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.tray_items = items;
        }
    }

    pub fn active_index(&self) -> usize {
        self.inner.lock().map(|g| g.active_index).unwrap_or(0)
    }

    pub fn update_active_index(&self, index: usize) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.active_index = index;
            for (item_idx, item) in &guard.tray_items {
                let _ = item.set_checked(*item_idx == index);
            }
        }
    }
}

fn prefs_file_path() -> Option<PathBuf> {
    dirs::data_local_dir().map(|base| base.join("pixel-journey-desktop").join("monitor_prefs.json"))
}

fn load_preference() -> Option<MonitorPreference> {
    let path = prefs_file_path()?;
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<MonitorPreference>(&raw).ok()
}

fn save_preference(index: usize, name: &str) {
    let Some(path) = prefs_file_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let pref = MonitorPreference {
        preferred_index: index,
        preferred_name: Some(name.to_string()),
    };
    if let Ok(json) = serde_json::to_string_pretty(&pref) {
        let _ = fs::write(path, json);
    }
}

fn is_same_monitor(a: &Monitor, b: &Monitor) -> bool {
    a.position().x == b.position().x
        && a.position().y == b.position().y
        && a.size().width == b.size().width
        && a.size().height == b.size().height
}

pub fn list_monitors(app: &AppHandle) -> Vec<MonitorInfo> {
    let Some(window) = app.get_webview_window("desktop-canvas") else {
        return Vec::new();
    };
    let primary = window.primary_monitor().ok().flatten();
    let monitors = window.available_monitors().unwrap_or_default();

    monitors
        .iter()
        .enumerate()
        .map(|(index, m)| {
            let is_primary = primary
                .as_ref()
                .map(|p| is_same_monitor(p, m))
                .unwrap_or(index == 0);
            let raw_name = m
                .name()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Display {}", index + 1));
            MonitorInfo {
                index,
                name: raw_name,
                is_primary,
                position: MonitorPosition {
                    x: m.position().x,
                    y: m.position().y,
                },
                size: MonitorSize {
                    width: m.size().width,
                    height: m.size().height,
                },
                scale_factor: m.scale_factor(),
            }
        })
        .collect()
}

pub fn find_primary_index(monitors: &[MonitorInfo]) -> usize {
    monitors
        .iter()
        .find(|m| m.is_primary)
        .map(|m| m.index)
        .unwrap_or(0)
}

pub fn move_desktop_window_to_monitor(
    app: &AppHandle,
    state: &MonitorManagerState,
    index: usize,
    save_pref: bool,
) -> Result<MonitorInfo, String> {
    let window = app
        .get_webview_window("desktop-canvas")
        .ok_or_else(|| "desktop-canvas window not found".to_string())?;

    let monitors = list_monitors(app);
    if monitors.is_empty() {
        return Err("No monitors detected".to_string());
    }

    let target = monitors
        .get(index)
        .cloned()
        .ok_or_else(|| format!("Monitor index {} out of range (count: {})", index, monitors.len()))?;

    window
        .set_position(PhysicalPosition::new(target.position.x, target.position.y))
        .map_err(|e| format!("Failed to set window position: {e}"))?;
    window
        .set_size(PhysicalSize::new(target.size.width, target.size.height))
        .map_err(|e| format!("Failed to set window size: {e}"))?;

    state.update_active_index(target.index);
    if save_pref {
        save_preference(target.index, &target.name);
    }

    let _ = app.emit("monitor-changed", &target);
    Ok(target)
}

pub fn restore_preferred_monitor(app: &AppHandle, state: &MonitorManagerState) {
    let monitors = list_monitors(app);
    if monitors.is_empty() {
        return;
    }

    let primary_idx = find_primary_index(&monitors);
    let target_idx = if let Some(pref) = load_preference() {
        if let Some(ref saved_name) = pref.preferred_name {
            monitors
                .iter()
                .find(|m| m.name == *saved_name && m.index == pref.preferred_index)
                .or_else(|| monitors.iter().find(|m| m.name == *saved_name))
                .map(|m| m.index)
                .unwrap_or(primary_idx)
        } else if pref.preferred_index < monitors.len() {
            pref.preferred_index
        } else {
            primary_idx
        }
    } else {
        primary_idx
    };

    let _ = move_desktop_window_to_monitor(app, state, target_idx, false);
}

#[tauri::command]
pub fn get_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    list_monitors(&app)
}

#[tauri::command]
pub fn move_to_monitor(
    app: AppHandle,
    state: tauri::State<'_, MonitorManagerState>,
    index: usize,
) -> Result<MonitorInfo, String> {
    move_desktop_window_to_monitor(&app, state.inner(), index, true)
}

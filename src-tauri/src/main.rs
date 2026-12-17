#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod input_monitor;
mod license_verifier;
mod monitor_manager;
mod step_bridge;
mod weather_bridge;

use license_verifier::{ActivationResult, LicenseVerifierState};
use monitor_manager::MonitorManagerState;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use step_bridge::{StepBridgeState, StepBridgeStatus, StepDeltaPayload};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewWindow};
use weather_bridge::{WeatherBridgeState, WeatherSnapshot};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitRegionsPayload {
    pub traveler: Option<HitRect>,
    pub thermometer: Option<HitRect>,
    pub bubble: Option<HitRect>,
}

#[derive(Clone)]
struct HitRegionState {
    regions: Arc<Mutex<HitRegionsPayload>>,
    drag_active: Arc<AtomicBool>,
    immersive_fullscreen: Arc<AtomicBool>,
}

impl Default for HitRegionState {
    fn default() -> Self {
        Self {
            regions: Arc::new(Mutex::new(HitRegionsPayload::default())),
            drag_active: Arc::new(AtomicBool::new(false)),
            immersive_fullscreen: Arc::new(AtomicBool::new(true)),
        }
    }
}

/// Strictly above macOS Wallpaper (-2147483624) and strictly below Finder desktop icons (-2147483603),
/// so desktop icons across the whole screen remain completely visible and natively clickable.
#[cfg(target_os = "macos")]
const DESKTOP_PASSIVE_LEVEL: isize = -2147483604;

/// Temporarily elevated below normal app windows (0) ONLY when hovering/dragging interactive HUD
/// or interacting with the traveler / bubble.
#[cfg(target_os = "macos")]
const DESKTOP_INTERACTIVE_LEVEL: isize = -1;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveredPack {
    id: String,
    kind: String,
    manifest: serde_json::Value,
    data: serde_json::Value,
}

#[tauri::command]
fn update_hit_regions(state: State<'_, HitRegionState>, regions: HitRegionsPayload) {
    if let Ok(mut guard) = state.regions.lock() {
        *guard = regions;
    }
}

#[tauri::command]
fn set_pointer_drag_active(app: AppHandle, state: State<'_, HitRegionState>, active: bool) {
    state.drag_active.store(active, Ordering::Relaxed);
    let interactive = if active {
        true
    } else if let Some(window) = app.get_webview_window("desktop-canvas") {
        query_pointer_in_hit_regions(&window, &state)
    } else {
        false
    };
    apply_canvas_interactivity(&app, interactive);
}

#[tauri::command]
fn set_immersive_fullscreen(app: AppHandle, state: State<'_, HitRegionState>, enabled: bool) {
    apply_window_mode(&app, &state, enabled);
}

#[tauri::command]
fn emit_simulated_typing(app: AppHandle, delta_chars: u32) {
    input_monitor::emit_typing_delta(&app, delta_chars);
}

#[tauri::command]
fn get_step_status(state: State<'_, StepBridgeState>) -> StepBridgeStatus {
    state.status()
}

#[tauri::command]
fn set_step_sync_enabled(state: State<'_, StepBridgeState>, enabled: bool) -> StepBridgeStatus {
    state.set_enabled(enabled)
}

#[tauri::command]
fn set_step_source_path(state: State<'_, StepBridgeState>, path: String) -> StepBridgeStatus {
    state.set_source_path(path)
}

#[tauri::command]
fn sync_steps_now(app: AppHandle, state: State<'_, StepBridgeState>) -> Option<StepDeltaPayload> {
    state.poll_snapshot_once(&app)
}

#[tauri::command]
fn inject_debug_steps(
    app: AppHandle,
    state: State<'_, StepBridgeState>,
    delta_steps: u32,
) -> StepDeltaPayload {
    state.inject_steps(&app, delta_steps)
}

#[tauri::command]
async fn fetch_weather_now(
    app: AppHandle,
    state: State<'_, WeatherBridgeState>,
) -> Result<WeatherSnapshot, String> {
    Ok(state.fetch_and_emit(&app).await)
}

#[tauri::command]
async fn set_weather_location(
    app: AppHandle,
    state: State<'_, WeatherBridgeState>,
    latitude: f64,
    longitude: f64,
    city_name: String,
) -> Result<WeatherSnapshot, String> {
    state.set_location(latitude, longitude, city_name);
    Ok(state.fetch_and_emit(&app).await)
}

#[tauri::command]
fn get_cached_weather(state: State<'_, WeatherBridgeState>) -> WeatherSnapshot {
    state.get_cached()
}

#[tauri::command]
fn verify_activation_code(
    app: AppHandle,
    state: State<'_, LicenseVerifierState>,
    code: String,
) -> ActivationResult {
    let result = state.verify_and_unlock(&code);
    if result.valid {
        let _ = app.emit("entitlements-updated", result.unlocked_packs.clone());
    }
    result
}

#[tauri::command]
fn list_unlocked_entitlements(state: State<'_, LicenseVerifierState>) -> Vec<String> {
    state.list_unlocked()
}

#[tauri::command]
fn hide_tray_popover(app: AppHandle) {
    if let Some(popover) = app.get_webview_window("tray-popover") {
        let _ = popover.hide();
    }
}

/// Relays control commands from the MenuBarPopover window to the desktop-canvas window.
#[tauri::command]
fn dispatch_popover_command(app: AppHandle, command: serde_json::Value) {
    let _ = app.emit("popover-command", command);
}

/// Broadcasts live journey telemetry from desktop-canvas to tray-popover.
#[tauri::command]
fn publish_journey_state(app: AppHandle, snapshot: serde_json::Value) {
    let _ = app.emit("journey-state-sync", snapshot);
}

/// Scans external `packs/maps/*` and `packs/mounts/*` directories for hot-pluggable asset packs.
#[tauri::command]
fn scan_external_packs(app: AppHandle) -> Vec<DiscoveredPack> {
    let mut results = Vec::new();
    let candidate_roots = collect_pack_roots(&app);

    let mut seen_ids = std::collections::HashSet::new();

    for root in candidate_roots {
        scan_pack_kind(&root.join("maps"), "map", "route.json", &mut seen_ids, &mut results);
        scan_pack_kind(&root.join("mounts"), "mount", "mount.json", &mut seen_ids, &mut results);
    }

    results
}

fn collect_pack_roots(app: &AppHandle) -> Vec<PathBuf> {
    let mut candidate_roots: Vec<PathBuf> = Vec::new();

    if let Ok(cwd) = std::env::current_dir() {
        candidate_roots.push(cwd.join("packs"));
        if let Some(parent) = cwd.parent() {
            candidate_roots.push(parent.join("packs"));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidate_roots.push(res_dir.join("packs"));
    }
    if let Some(data_dir) = dirs::data_local_dir() {
        candidate_roots.push(data_dir.join("pixel-journey-desktop").join("packs"));
    }

    candidate_roots
}

/// Reads an optional PNG/WebP/JPG image inside `packs/<kind>/<pack_id>/<relative_path>`
/// and returns a base64 `data:` URL, or `None` silently when absent.
#[tauri::command]
fn read_pack_asset_data_url(
    app: AppHandle,
    kind: String,
    pack_id: String,
    relative_path: String,
) -> Option<String> {
    if kind != "maps" && kind != "mounts" {
        return None;
    }
    if pack_id.is_empty()
        || pack_id.contains("..")
        || pack_id.contains('/')
        || pack_id.contains('\\')
    {
        return None;
    }

    let clean_rel = relative_path.trim().trim_start_matches("./");
    if clean_rel.is_empty()
        || clean_rel.starts_with('/')
        || clean_rel.starts_with('\\')
        || clean_rel.contains("..")
        || std::path::Path::new(clean_rel).is_absolute()
    {
        return None;
    }

    let ext = std::path::Path::new(clean_rel)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())?;

    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        _ => return None,
    };

    for root in collect_pack_roots(&app) {
        let candidate = root.join(&kind).join(&pack_id).join(clean_rel);
        if candidate.is_file() {
            if let Ok(bytes) = fs::read(&candidate) {
                return Some(format!("data:{};base64,{}", mime, encode_base64(&bytes)));
            }
        }
    }

    None
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() {
            bytes[i + 1] as u32
        } else {
            0
        };
        let b2 = if i + 2 < bytes.len() {
            bytes[i + 2] as u32
        } else {
            0
        };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn scan_pack_kind(
    dir: &PathBuf,
    kind: &str,
    data_filename: &str,
    seen_ids: &mut std::collections::HashSet<String>,
    out: &mut Vec<DiscoveredPack>,
) {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("manifest.json");
        let data_path = path.join(data_filename);
        let (Ok(manifest_raw), Ok(data_raw)) = (fs::read_to_string(manifest_path), fs::read_to_string(data_path)) else {
            continue;
        };
        let (Ok(manifest), Ok(data)) = (
            serde_json::from_str::<serde_json::Value>(&manifest_raw),
            serde_json::from_str::<serde_json::Value>(&data_raw),
        ) else {
            continue;
        };

        let id = manifest
            .get("id")
            .and_then(|v| v.as_str())
            .map(String::from)
            .unwrap_or_else(|| entry.file_name().to_string_lossy().to_string());

        let unique_key = format!("{}:{}", kind, id);
        if seen_ids.insert(unique_key) {
            out.push(DiscoveredPack {
                id,
                kind: kind.to_string(),
                manifest,
                data,
            });
        }
    }
}

fn configure_desktop_background_window(window: &WebviewWindow) {
    // Enable click-through by default so desktop icons and apps remain unaffected.
    let _ = window.set_ignore_cursor_events(true);

    #[cfg(target_os = "macos")]
    {
        use objc2::runtime::AnyObject;
        use objc2_app_kit::{NSScreen, NSWindow, NSWindowCollectionBehavior};
        use objc2_foundation::MainThreadMarker;

        if let Ok(ns_window_ptr) = window.ns_window() {
            unsafe {
                let ns_window = &*(ns_window_ptr as *const AnyObject as *const NSWindow);
                // Place window strictly below Finder's desktop icon layer and above macOS Wallpaper.
                ns_window.setLevel(DESKTOP_PASSIVE_LEVEL);
                ns_window.setOpaque(false);
                ns_window.setHasShadow(false);
                ns_window.setCollectionBehavior(
                    NSWindowCollectionBehavior::CanJoinAllSpaces
                        | NSWindowCollectionBehavior::Stationary
                        | NSWindowCollectionBehavior::IgnoresCycle,
                );

                if let Some(screen) = NSScreen::mainScreen(MainThreadMarker::new_unchecked()) {
                    let frame = screen.visibleFrame();
                    ns_window.setFrame_display(frame, true);
                }

                // Explicitly order the window onto the screen at its passive desktop level without stealing focus.
                ns_window.orderFrontRegardless();
            }
        }
        let _ = window.show();
    }

    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_BOTTOM,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
        };

        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                let raw_hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
                let ex_style = GetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE);
                let next_style = (ex_style | WS_EX_TOOLWINDOW as isize) & !(WS_EX_APPWINDOW as isize);
                SetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE, next_style);
                SetWindowPos(
                    raw_hwnd,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        }
        let _ = window.show();
    }
}

fn apply_window_mode(app: &AppHandle, hit_state: &HitRegionState, fullscreen: bool) {
    hit_state
        .immersive_fullscreen
        .store(fullscreen, Ordering::Relaxed);
    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = app_handle.get_webview_window("desktop-canvas") else {
            return;
        };
        let _ = window.set_ignore_cursor_events(!fullscreen);

        #[cfg(target_os = "macos")]
        {
            use objc2::runtime::AnyObject;
            use objc2_app_kit::{NSScreen, NSWindow};
            use objc2_foundation::MainThreadMarker;

            if let Ok(ns_window_ptr) = window.ns_window() {
                unsafe {
                    let ns_window = &*(ns_window_ptr as *const AnyObject as *const NSWindow);
                    if fullscreen {
                        ns_window.setLevel(0);
                        if let Some(screen) = NSScreen::mainScreen(MainThreadMarker::new_unchecked()) {
                            let target_frame = ns_window.screen().map(|s| s.frame()).unwrap_or_else(|| screen.frame());
                            ns_window.setFrame_display(target_frame, true);
                        }
                        ns_window.orderFrontRegardless();
                        let _ = window.set_focus();
                    } else {
                        ns_window.setLevel(DESKTOP_PASSIVE_LEVEL);
                        if let Some(screen) = NSScreen::mainScreen(MainThreadMarker::new_unchecked()) {
                            let target_frame = ns_window
                                .screen()
                                .map(|s| s.visibleFrame())
                                .unwrap_or_else(|| screen.visibleFrame());
                            ns_window.setFrame_display(target_frame, true);
                        }
                        ns_window.orderFrontRegardless();
                    }
                }
            }
        }

        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, HWND_BOTTOM, HWND_NOTOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            };

            if let Ok(Some(mon)) = window.current_monitor() {
                let _ = window.set_position(*mon.position());
                let _ = window.set_size(*mon.size());
            }
            if let Ok(hwnd) = window.hwnd() {
                unsafe {
                    let raw_hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
                    if fullscreen {
                        SetWindowPos(
                            raw_hwnd,
                            HWND_NOTOPMOST,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE,
                        );
                        let _ = window.set_focus();
                    } else {
                        SetWindowPos(
                            raw_hwnd,
                            HWND_BOTTOM,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                }
            }
        }
    });
}

fn apply_canvas_interactivity(app: &AppHandle, interactive: bool) {
    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = app_handle.get_webview_window("desktop-canvas") else {
            return;
        };
        let _ = window.set_ignore_cursor_events(!interactive);

        #[cfg(target_os = "macos")]
        {
            use objc2::runtime::AnyObject;
            use objc2_app_kit::NSWindow;

            if let Ok(ns_window_ptr) = window.ns_window() {
                unsafe {
                    let ns_window = &*(ns_window_ptr as *const AnyObject as *const NSWindow);
                    let level = if interactive {
                        DESKTOP_INTERACTIVE_LEVEL
                    } else {
                        DESKTOP_PASSIVE_LEVEL
                    };
                    ns_window.setLevel(level);
                    if interactive {
                        ns_window.orderFrontRegardless();
                    }
                }
            }
        }

        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, HWND_BOTTOM, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            };

            if let Ok(hwnd) = window.hwnd() {
                unsafe {
                    let raw_hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
                    let z_order = if interactive { HWND_TOP } else { HWND_BOTTOM };
                    SetWindowPos(
                        raw_hwnd,
                        z_order,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
        }
    });
}

/// Polls global pointer position at 25Hz and toggles click-through ONLY when cursor
/// hovers over or drags the traveler hitbox, thermometer HUD hitbox, or open traveler bubble.
fn spawn_hit_test_poller(app: AppHandle, hit_state: HitRegionState) {
    std::thread::spawn(move || {
        let mut last_interactive = false;

        loop {
            std::thread::sleep(Duration::from_millis(40));

            let Some(window) = app.get_webview_window("desktop-canvas") else {
                continue;
            };

            if hit_state.immersive_fullscreen.load(Ordering::Relaxed) {
                last_interactive = true;
                continue;
            }

            let hit = hit_state.drag_active.load(Ordering::Relaxed)
                || query_pointer_in_hit_regions(&window, &hit_state);
            if hit != last_interactive {
                apply_canvas_interactivity(&app, hit);
                last_interactive = hit;
            }
        }
    });
}

fn query_pointer_in_hit_regions(window: &WebviewWindow, hit_state: &HitRegionState) -> bool {
    let Ok(cursor) = window.cursor_position() else {
        return false;
    };
    let Ok(win_pos) = window.outer_position() else {
        return false;
    };
    let scale = window.scale_factor().unwrap_or(1.0);

    let local_x = (cursor.x - win_pos.x as f64) / scale;
    let local_y = (cursor.y - win_pos.y as f64) / scale;

    let Ok(regions) = hit_state.regions.lock() else {
        return false;
    };

    let point_in_rect = |rect: Option<HitRect>| -> bool {
        if let Some(r) = rect {
            local_x >= r.x
                && local_x <= r.x + r.width
                && local_y >= r.y
                && local_y <= r.y + r.height
        } else {
            false
        }
    };

    point_in_rect(regions.traveler)
        || point_in_rect(regions.thermometer)
        || point_in_rect(regions.bubble)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryHistoryEntry {
    pub id: String,
    pub act: u32,
    pub trigger_tu: f64,
    pub timestamp_ms: u64,
}

fn story_history_path() -> Option<PathBuf> {
    dirs::data_local_dir().map(|base| base.join("pixel-journey-desktop").join("story_history.json"))
}

#[tauri::command]
fn load_story_history() -> Vec<StoryHistoryEntry> {
    let Some(path) = story_history_path() else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<StoryHistoryEntry>>(&raw).unwrap_or_default()
}

#[tauri::command]
fn append_story_history(entry: StoryHistoryEntry) -> Vec<StoryHistoryEntry> {
    let mut entries = load_story_history();
    if let Some(existing) = entries.iter_mut().find(|item| item.id == entry.id) {
        existing.timestamp_ms = entry.timestamp_ms;
    } else {
        entries.push(entry);
    }
    if let Some(path) = story_history_path() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(&entries) {
            let _ = fs::write(path, json);
        }
    }
    entries
}

fn setup_system_tray(app: &tauri::App, monitor_state: &MonitorManagerState) -> tauri::Result<()> {
    let tray_icon = app.default_window_icon().cloned();
    let app_handle = app.handle();
    let monitors = monitor_manager::list_monitors(app_handle);
    let active_idx = monitor_state.active_index();

    let display_submenu = Submenu::new(app_handle, "Display / 显示屏幕", true)?;
    let mut check_items: Vec<(usize, CheckMenuItem<tauri::Wry>)> = Vec::new();
    for m in &monitors {
        let tag = if m.is_primary { "Primary · 主屏" } else { "Secondary · 副屏" };
        let label = format!(
            "[{}] {} ({}x{})",
            tag, m.name, m.size.width, m.size.height
        );
        let item_id = format!("monitor_{}", m.index);
        let item = CheckMenuItem::with_id(
            app_handle,
            item_id,
            label,
            true,
            m.index == active_idx,
            None::<&str>,
        )?;
        display_submenu.append(&item)?;
        check_items.push((m.index, item));
    }
    monitor_state.set_tray_items(check_items);

    let open_panel_item =
        MenuItem::with_id(app_handle, "open_panel", "Open Panel / 打开控制面板", true, None::<&str>)?;
    let toggle_fullscreen_item = MenuItem::with_id(
        app_handle,
        "toggle_fullscreen",
        "Fullscreen / Desktop · 切换全屏/桌面",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app_handle)?;
    let quit_item = MenuItem::with_id(app_handle, "quit_app", "Quit / 退出", true, None::<&str>)?;

    let menu = Menu::with_items(
        app_handle,
        &[
            &display_submenu,
            &open_panel_item,
            &toggle_fullscreen_item,
            &separator,
            &quit_item,
        ],
    )?;

    let monitor_state_for_menu = monitor_state.clone();
    let mut builder = TrayIconBuilder::with_id("pixel-journey-tray")
        .tooltip("WanderDesk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            if let Some(raw_idx) = id.strip_prefix("monitor_") {
                if let Ok(index) = raw_idx.parse::<usize>() {
                    let _ = monitor_manager::move_desktop_window_to_monitor(
                        app,
                        &monitor_state_for_menu,
                        index,
                        true,
                    );
                }
            } else if id == "open_panel" {
                if let Some(popover) = app.get_webview_window("tray-popover") {
                    let _ = popover.show();
                    let _ = popover.set_focus();
                }
            } else if id == "toggle_fullscreen" {
                let hit = app.state::<HitRegionState>();
                let next = !hit.immersive_fullscreen.load(Ordering::Relaxed);
                apply_window_mode(app, hit.inner(), next);
                let _ = app.emit(
                    "popover-command",
                    serde_json::json!({ "type": "toggle_immersive_fullscreen", "enabled": next }),
                );
            } else if id == "quit_app" {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(popover) = app.get_webview_window("tray-popover") {
                    let is_visible = popover.is_visible().unwrap_or(false);
                    if is_visible {
                        let _ = popover.hide();
                    } else {
                        let scale = popover.scale_factor().unwrap_or(1.0);
                        let pop_w = (384.0 * scale) as i32;
                        let pop_h = (580.0 * scale) as i32;
                        let mut target_x = (position.x as i32).saturating_sub(pop_w / 2);
                        // Open below menu bar on macOS (top) and above taskbar on Windows (bottom)
                        let mut target_y = if position.y > 420.0 {
                            (position.y as i32).saturating_sub(pop_h + (14.0 * scale) as i32)
                        } else {
                            (position.y as i32).saturating_add((12.0 * scale) as i32)
                        };
                        if target_x < 12 {
                            target_x = 12;
                        }
                        if target_y < 12 {
                            target_y = 12;
                        }
                        let _ = popover.set_position(PhysicalPosition::new(target_x, target_y));
                        let _ = popover.show();
                        let _ = popover.set_focus();
                    }
                }
            }
        });

    if let Some(icon) = tray_icon {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

fn main() {
    let hit_state = HitRegionState::default();
    let step_state = StepBridgeState::new();
    let weather_state = WeatherBridgeState::new();
    let license_state = LicenseVerifierState::new();
    let monitor_state = MonitorManagerState::default();

    tauri::Builder::default()
        .manage(hit_state.clone())
        .manage(step_state.clone())
        .manage(weather_state.clone())
        .manage(license_state)
        .manage(monitor_state.clone())
        .setup(move |app| {
            // Keep app out of macOS Dock so it behaves as a background desktop companion + menu bar app.
            #[cfg(target_os = "macos")]
            {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            if let Some(canvas_window) = app.get_webview_window("desktop-canvas") {
                configure_desktop_background_window(&canvas_window);
            }

            let handle = app.handle().clone();
            monitor_manager::restore_preferred_monitor(&handle, &monitor_state);
            apply_window_mode(&handle, &hit_state, true);
            setup_system_tray(app, &monitor_state)?;

            input_monitor::start_global_input_monitor(handle.clone());
            step_state.spawn_background_watcher(handle.clone());
            weather_state.spawn_periodic_refresh(handle.clone());
            spawn_hit_test_poller(handle, hit_state.clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            update_hit_regions,
            set_pointer_drag_active,
            set_immersive_fullscreen,
            emit_simulated_typing,
            get_step_status,
            set_step_sync_enabled,
            set_step_source_path,
            sync_steps_now,
            inject_debug_steps,
            fetch_weather_now,
            set_weather_location,
            get_cached_weather,
            verify_activation_code,
            list_unlocked_entitlements,
            hide_tray_popover,
            dispatch_popover_command,
            publish_journey_state,
            scan_external_packs,
            read_pack_asset_data_url,
            monitor_manager::get_monitors,
            monitor_manager::move_to_monitor,
            load_story_history,
            append_story_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running WanderDesk");
}

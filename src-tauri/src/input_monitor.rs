use serde::Serialize;
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Anti-paste parameters mirrored from `config/balance.json`.
pub const BURST_WINDOW_MS: u64 = 80;
pub const MAX_BURST_CHARS: usize = 15;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypingDeltaPayload {
    pub delta_chars: u32,
    pub timestamp_ms: u64,
    pub source: &'static str,
}

/// Pure numeric anti-paste filter. Never stores or inspects character text.
#[derive(Debug)]
pub struct AntiPasteFilter {
    recent_events: VecDeque<Instant>,
    burst_window: Duration,
    max_burst_chars: usize,
    pending_count: u32,
    last_flush: Instant,
}

impl AntiPasteFilter {
    pub fn new(burst_window_ms: u64, max_burst_chars: usize) -> Self {
        let now = Instant::now();
        Self {
            recent_events: VecDeque::with_capacity(max_burst_chars + 4),
            burst_window: Duration::from_millis(burst_window_ms),
            max_burst_chars,
            pending_count: 0,
            last_flush: now,
        }
    }

    /// Records a single non-paste keystroke.
    /// Returns `Some(delta)` when a safe batch is ready, or `None` if dropped/buffered.
    pub fn record_keystroke(&mut self, is_paste_shortcut: bool) -> Option<u32> {
        let now = Instant::now();

        // Strictly reject Cmd+V / Ctrl+V or modifier shortcuts.
        if is_paste_shortcut {
            self.recent_events.clear();
            self.pending_count = 0;
            return None;
        }

        // Prune timestamps outside the 80ms burst window.
        while let Some(&front) = self.recent_events.front() {
            if now.duration_since(front) > self.burst_window {
                self.recent_events.pop_front();
            } else {
                break;
            }
        }

        self.recent_events.push_back(now);

        // If > 15 characters arrive within < 80ms, discard entire burst as bulk paste.
        if self.recent_events.len() > self.max_burst_chars {
            self.pending_count = 0;
            return None;
        }

        self.pending_count += 1;

        // Flush either immediately after short debounce or when small batch builds up.
        if now.duration_since(self.last_flush) >= Duration::from_millis(90)
            || self.pending_count >= 5
        {
            let delta = self.pending_count;
            self.pending_count = 0;
            self.last_flush = now;
            return Some(delta);
        }

        None
    }

    /// Flushes any remaining buffered safe keystrokes if the burst window has elapsed.
    pub fn flush_if_ready(&mut self) -> Option<u32> {
        if self.pending_count == 0 {
            return None;
        }
        let now = Instant::now();
        if now.duration_since(self.last_flush) >= self.burst_window {
            let delta = self.pending_count;
            self.pending_count = 0;
            self.last_flush = now;
            return Some(delta);
        }
        None
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn emit_typing_delta(app: &AppHandle, delta_chars: u32) {
    if delta_chars == 0 {
        return;
    }
    let payload = TypingDeltaPayload {
        delta_chars,
        timestamp_ms: now_ms(),
        source: "typing",
    };
    let _ = app.emit("typing-delta", payload);
}

/// Starts the global keyboard listener.
/// On macOS, uses a listen-only CoreGraphics CGEventTap for KeyDown events
/// (requires Accessibility permission; fails gracefully without crashing if denied).
pub fn start_global_input_monitor(app: AppHandle) {
    let filter = Arc::new(Mutex::new(AntiPasteFilter::new(
        BURST_WINDOW_MS,
        MAX_BURST_CHARS,
    )));

    // Periodic flusher so trailing single keystrokes are never stuck in buffer.
    let flusher_filter = Arc::clone(&filter);
    let flusher_app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(95));
        let flushed = {
            if let Ok(mut guard) = flusher_filter.lock() {
                guard.flush_if_ready()
            } else {
                None
            }
        };
        if let Some(delta) = flushed {
            emit_typing_delta(&flusher_app, delta);
        }
    });

    #[cfg(target_os = "macos")]
    {
        let tap_filter = Arc::clone(&filter);
        std::thread::spawn(move || {
            macos_tap::run_event_tap(app, tap_filter);
        });
    }

    #[cfg(target_os = "windows")]
    {
        let hook_filter = Arc::clone(&filter);
        std::thread::spawn(move || {
            windows_hook::run_keyboard_hook(app, hook_filter);
        });
    }
}

#[cfg(target_os = "macos")]
mod macos_tap {
    use super::{emit_typing_delta, AntiPasteFilter};
    use core_foundation::base::TCFType;
    use core_foundation::mach_port::CFMachPortRef;
    use core_foundation::runloop::{kCFRunLoopCommonModes, CFRunLoop};
    use core_graphics::event::{
        CGEventFlags, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement,
        CGEventType,
    };
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use tauri::AppHandle;

    extern "C" {
        fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
    }

    pub fn run_event_tap(app: AppHandle, filter: Arc<Mutex<AntiPasteFilter>>) {
        let tap_port_ptr = Arc::new(AtomicUsize::new(0));
        let tap_port_for_cb = Arc::clone(&tap_port_ptr);

        let tap_result = CGEventTap::new(
            CGEventTapLocation::HID,
            CGEventTapPlacement::HeadInsertEventTap,
            CGEventTapOptions::ListenOnly,
            vec![CGEventType::KeyDown],
            move |_proxy, event_type, event| {
                // Automatically re-enable event tap if macOS disables it after sleep/wake or timeout
                if matches!(
                    event_type,
                    CGEventType::TapDisabledByTimeout | CGEventType::TapDisabledByUserInput
                ) {
                    let raw = tap_port_for_cb.load(Ordering::Acquire);
                    if raw != 0 {
                        unsafe {
                            CGEventTapEnable(raw as CFMachPortRef, true);
                        }
                    }
                    return None;
                }

                if !matches!(event_type, CGEventType::KeyDown) {
                    return None;
                }

                let flags = event.get_flags();
                let has_cmd = flags.contains(CGEventFlags::CGEventFlagCommand);
                let has_ctrl = flags.contains(CGEventFlags::CGEventFlagControl);
                // Ignore any Cmd/Ctrl shortcut (including Cmd+V / Ctrl+V paste).
                let is_paste_or_shortcut = has_cmd || has_ctrl;

                let emitted = {
                    if let Ok(mut guard) = filter.lock() {
                        guard.record_keystroke(is_paste_or_shortcut)
                    } else {
                        None
                    }
                };

                if let Some(delta) = emitted {
                    emit_typing_delta(&app, delta);
                }

                None
            },
        );

        match tap_result {
            Ok(tap) => unsafe {
                tap_port_ptr.store(
                    tap.mach_port.as_concrete_TypeRef() as usize,
                    Ordering::Release,
                );
                let loop_source = match tap.mach_port.create_runloop_source(0) {
                    Ok(src) => src,
                    Err(_) => return,
                };
                let run_loop = CFRunLoop::get_current();
                run_loop.add_source(&loop_source, kCFRunLoopCommonModes);
                tap.enable();
                CFRunLoop::run_current();
            },
            Err(_) => {
                eprintln!(
                    "[input_monitor] Accessibility permission not granted; global typing tap inactive (use System Settings > Privacy & Security > Accessibility)."
                );
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod windows_hook {
    use super::{emit_typing_delta, AntiPasteFilter};
    use std::ptr::null_mut;
    use std::sync::{Arc, Mutex, OnceLock};
    use tauri::AppHandle;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_RWIN,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
        UnhookWindowsHookEx, HC_ACTION, MSG, WH_KEYBOARD_LL, WM_KEYDOWN, WM_SYSKEYDOWN,
    };

    struct WinHookContext {
        app: AppHandle,
        filter: Arc<Mutex<AntiPasteFilter>>,
    }

    static WIN_HOOK_CTX: OnceLock<WinHookContext> = OnceLock::new();

    unsafe extern "system" fn low_level_keyboard_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code == HC_ACTION as i32
            && (wparam == WM_KEYDOWN as WPARAM || wparam == WM_SYSKEYDOWN as WPARAM)
        {
            if let Some(ctx) = WIN_HOOK_CTX.get() {
                // Only inspect modifier state to ignore Ctrl/Win shortcuts (e.g., Ctrl+V paste).
                // Never inspect, log, or store typed character keys.
                let ctrl_down = GetAsyncKeyState(VK_CONTROL as i32) < 0;
                let win_down = GetAsyncKeyState(VK_LWIN as i32) < 0
                    || GetAsyncKeyState(VK_RWIN as i32) < 0;
                let is_paste_or_shortcut = ctrl_down || win_down;

                let emitted = {
                    if let Ok(mut guard) = ctx.filter.lock() {
                        guard.record_keystroke(is_paste_or_shortcut)
                    } else {
                        None
                    }
                };
                if let Some(delta) = emitted {
                    emit_typing_delta(&ctx.app, delta);
                }
            }
        }
        CallNextHookEx(null_mut(), code, wparam, lparam)
    }

    pub fn run_keyboard_hook(app: AppHandle, filter: Arc<Mutex<AntiPasteFilter>>) {
        let _ = WIN_HOOK_CTX.set(WinHookContext { app, filter });
        unsafe {
            let hook = SetWindowsHookExW(
                WH_KEYBOARD_LL,
                Some(low_level_keyboard_proc),
                null_mut(),
                0,
            );
            if hook.is_null() {
                eprintln!("[input_monitor] Failed to install Windows low-level keyboard hook.");
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(hook);
        }
    }
}

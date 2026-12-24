use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, Size, State,
    WebviewWindow,
};

#[derive(Clone, Serialize, Deserialize)]
pub struct WidgetPosition {
    pub x: i32,
    pub y: i32,
    #[serde(default)]
    pub size_preset: Option<String>,
}

pub fn widget_dimensions_for_preset(preset: &str) -> (&'static str, f64, f64) {
    match preset {
        "sm" | "compact" => ("sm", 280.0, 304.0),
        "lg" | "large" => ("lg", 432.0, 464.0),
        _ => ("md", 356.0, 384.0),
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub display_server: String,
    pub desktop_environment: Option<String>,
    pub supports_desktop_pin: bool,
    pub supports_widget_position: bool,
    pub is_app_image: bool,
}

pub struct WidgetRuntimeConfig {
    pub mode: String,
    pub locked: bool,
    pub size_preset: String,
}

impl Default for WidgetRuntimeConfig {
    fn default() -> Self {
        Self {
            mode: "desktop".to_string(),
            locked: false,
            size_preset: "md".to_string(),
        }
    }
}

pub struct WidgetState {
    pub config: Mutex<WidgetRuntimeConfig>,
}

impl Default for WidgetState {
    fn default() -> Self {
        Self {
            config: Mutex::new(WidgetRuntimeConfig::default()),
        }
    }
}

impl WidgetState {
    pub fn is_locked(&self) -> bool {
        self.config.lock().map(|g| g.locked).unwrap_or(false)
    }

    pub fn current_mode(&self) -> String {
        self.config
            .lock()
            .map(|g| g.mode.clone())
            .unwrap_or_else(|_| "desktop".to_string())
    }

    #[allow(dead_code)]
    pub fn current_size_preset(&self) -> String {
        self.config
            .lock()
            .map(|g| g.size_preset.clone())
            .unwrap_or_else(|_| "md".to_string())
    }

    pub fn toggle_locked(&self) -> bool {
        if let Ok(mut guard) = self.config.lock() {
            guard.locked = !guard.locked;
            return guard.locked;
        }
        false
    }
}

static LAST_POS_WRITE: Mutex<Option<(i32, i32, Instant)>> = Mutex::new(None);

/// Pure classifier for Linux display server capabilities (Wayland vs XWayland vs X11).
/// Compiled on all targets so unit tests validate every Ubuntu session matrix on CI.
#[allow(dead_code)]
fn classify_linux_platform_info(
    xdg_session_type: Option<&str>,
    wayland_display: Option<&str>,
    gdk_backend: Option<&str>,
    xdg_current_desktop: Option<&str>,
    is_app_image: bool,
) -> PlatformInfo {
    let session = xdg_session_type
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let has_wayland = wayland_display.map(|s| !s.trim().is_empty()).unwrap_or(false);
    let backend = gdk_backend
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let desktop = xdg_current_desktop
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let forced_x11 = backend
        .split(',')
        .next()
        .map(|first| first.trim() == "x11")
        .unwrap_or(false);

    let (display_server, supports_desktop_pin, supports_widget_position) = if forced_x11 {
        if session == "wayland" || has_wayland {
            ("xwayland".to_string(), true, true)
        } else {
            ("x11".to_string(), true, true)
        }
    } else if session == "wayland" || (has_wayland && session != "x11") {
        // Under native Wayland (default on Ubuntu 22.04/24.04+ GNOME Mutter),
        // client apps cannot set global screen coordinates or pin to the desktop layer.
        ("wayland".to_string(), false, false)
    } else {
        ("x11".to_string(), true, true)
    };

    PlatformInfo {
        os: "linux".to_string(),
        display_server,
        desktop_environment: desktop,
        supports_desktop_pin,
        supports_widget_position,
        is_app_image,
    }
}

/// Escapes an executable path per the FreeDesktop Desktop Entry `Exec` specification
/// and appends `--background`.
#[allow(dead_code)]
fn format_xdg_exec_line(exec_path: &str) -> String {
    let mut escaped = String::with_capacity(exec_path.len() + 8);
    for ch in exec_path.chars() {
        match ch {
            '\\' | '"' | '$' | '`' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            '%' => escaped.push_str("%%"),
            _ => escaped.push(ch),
        }
    }
    format!("\"{escaped}\" --background")
}

/// Generates a FreeDesktop XDG autostart `.desktop` entry for Ubuntu/Linux.
#[allow(dead_code)]
fn render_xdg_autostart_entry(exec_path: &str) -> String {
    let exec_line = format_xdg_exec_line(exec_path);
    format!(
        "[Desktop Entry]\n\
Type=Application\n\
Version=1.0\n\
Name=Keepframe\n\
GenericName=Locket Desktop Client\n\
Comment=Keepframe Desktop Client & Widget (background mode)\n\
Exec={exec_line}\n\
Icon=keepframe-desktop\n\
Terminal=false\n\
Categories=Network;InstantMessaging;\n\
StartupNotify=false\n\
X-GNOME-Autostart-enabled=true\n"
    )
}

#[allow(dead_code)]
fn is_xdg_autostart_active(content: &str) -> bool {
    let mut hidden = false;
    let mut gnome_enabled = true;
    let mut has_exec = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("Hidden=") {
            hidden = val.trim().eq_ignore_ascii_case("true");
        } else if let Some(val) = trimmed.strip_prefix("X-GNOME-Autostart-enabled=") {
            gnome_enabled = !val.trim().eq_ignore_ascii_case("false");
        } else if let Some(val) = trimmed.strip_prefix("Exec=") {
            has_exec = !val.trim().is_empty();
        }
    }
    has_exec && !hidden && gnome_enabled
}

pub fn detect_platform_info() -> PlatformInfo {
    #[cfg(target_os = "windows")]
    {
        PlatformInfo {
            os: "windows".to_string(),
            display_server: "win32".to_string(),
            desktop_environment: Some("Windows".to_string()),
            supports_desktop_pin: true,
            supports_widget_position: true,
            is_app_image: false,
        }
    }
    #[cfg(target_os = "linux")]
    {
        let session = std::env::var("XDG_SESSION_TYPE").ok();
        let wayland = std::env::var("WAYLAND_DISPLAY").ok();
        let gdk_backend = std::env::var("GDK_BACKEND").ok();
        let desktop = std::env::var("XDG_CURRENT_DESKTOP").ok();
        let is_app_image = std::env::var_os("APPIMAGE")
            .map(|v| !v.is_empty())
            .unwrap_or(false);
        classify_linux_platform_info(
            session.as_deref(),
            wayland.as_deref(),
            gdk_backend.as_deref(),
            desktop.as_deref(),
            is_app_image,
        )
    }
    #[cfg(target_os = "macos")]
    {
        PlatformInfo {
            os: "macos".to_string(),
            display_server: "cocoa".to_string(),
            desktop_environment: Some("macOS".to_string()),
            supports_desktop_pin: false,
            supports_widget_position: true,
            is_app_image: false,
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        PlatformInfo {
            os: std::env::consts::OS.to_string(),
            display_server: "unknown".to_string(),
            desktop_environment: None,
            supports_desktop_pin: false,
            supports_widget_position: false,
            is_app_image: false,
        }
    }
}

fn widget_pos_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed resolving app_data_dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating app_data_dir: {e}"))?;
    Ok(dir.join("widget-pos.json"))
}

pub fn save_widget_position(app: &AppHandle, x: i32, y: i32) {
    if !detect_platform_info().supports_widget_position {
        return;
    }
    // Ignore Windows minimized / off-screen sentinel coordinates
    if x <= -10000 || y <= -10000 {
        return;
    }
    // Throttle synchronous disk writes while dragging to prevent UI jank
    if let Ok(mut guard) = LAST_POS_WRITE.lock() {
        let now = Instant::now();
        if let Some((lx, ly, last_at)) = *guard {
            if (lx == x && ly == y) || now.duration_since(last_at) < Duration::from_millis(220) {
                return;
            }
        }
        *guard = Some((x, y, now));
    }
    if let Ok(path) = widget_pos_path(app) {
        let existing_preset = std::fs::read_to_string(&path)
            .ok()
            .and_then(|r| serde_json::from_str::<WidgetPosition>(&r).ok())
            .and_then(|p| p.size_preset);
        if let Ok(json) = serde_json::to_string(&WidgetPosition {
            x,
            y,
            size_preset: existing_preset,
        }) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }
}

pub fn flush_widget_position(app: &AppHandle, win: &WebviewWindow) {
    if !detect_platform_info().supports_widget_position {
        return;
    }
    if let Ok(pos) = win.outer_position() {
        if pos.x <= -10000 || pos.y <= -10000 {
            return;
        }
        if let Ok(mut guard) = LAST_POS_WRITE.lock() {
            *guard = Some((pos.x, pos.y, Instant::now()));
        }
        if let Ok(path) = widget_pos_path(app) {
            let existing_preset = std::fs::read_to_string(&path)
                .ok()
                .and_then(|r| serde_json::from_str::<WidgetPosition>(&r).ok())
                .and_then(|p| p.size_preset);
            if let Ok(json) = serde_json::to_string(&WidgetPosition {
                x: pos.x,
                y: pos.y,
                size_preset: existing_preset,
            }) {
                let tmp = path.with_extension("json.tmp");
                if std::fs::write(&tmp, json).is_ok() {
                    let _ = std::fs::rename(&tmp, &path);
                }
            }
        }
    }
}

fn place_widget_default_corner(win: &WebviewWindow) {
    if let Ok(Some(primary)) = win.primary_monitor() {
        let ppos = primary.position();
        let psize = primary.size();
        let fallback_x = ppos.x + (psize.width as i32).saturating_sub(400);
        let fallback_y = ppos.y + 44;
        let _ = win.set_position(Position::Physical(PhysicalPosition {
            x: fallback_x,
            y: fallback_y,
        }));
    }
}

pub fn restore_widget_position(app: &AppHandle, win: &WebviewWindow) {
    if !detect_platform_info().supports_widget_position {
        return;
    }
    let Ok(path) = widget_pos_path(app) else {
        return;
    };
    let Ok(raw) = std::fs::read_to_string(&path) else {
        place_widget_default_corner(win);
        return;
    };
    let Ok(pos) = serde_json::from_str::<WidgetPosition>(&raw) else {
        place_widget_default_corner(win);
        return;
    };

    if let Ok(monitors) = win.available_monitors() {
        let mut inside_any = false;
        for m in &monitors {
            let mpos = m.position();
            let msize = m.size();
            let right = mpos.x + (msize.width as i32);
            let bottom = mpos.y + (msize.height as i32);
            if pos.x >= mpos.x - 100
                && pos.x <= right - 60
                && pos.y >= mpos.y - 40
                && pos.y <= bottom - 60
            {
                inside_any = true;
                break;
            }
        }
        if !inside_any {
            place_widget_default_corner(win);
            return;
        }
    }

    let _ = win.set_position(Position::Physical(PhysicalPosition { x: pos.x, y: pos.y }));
}

#[cfg(target_os = "windows")]
mod win32_desktop {
    use super::*;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM, LRESULT,
        WAIT_OBJECT_0, WPARAM,
    };
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE,
    };
    use windows_sys::Win32::System::Threading::{
        CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetWindowLongPtrW, SetWindowLongPtrW,
        SetWindowPos, GWLP_HWNDPARENT, GWL_EXSTYLE, HWND_BOTTOM, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, WINDOWPOS, WM_WINDOWPOSCHANGING, WS_EX_TOOLWINDOW,
    };

    static DESKTOP_PIN_ACTIVE: AtomicBool = AtomicBool::new(true);
    static SUBCLASS_INSTALLED: AtomicBool = AtomicBool::new(false);
    static FOCUS_EVENT_HANDLE: Mutex<Option<usize>> = Mutex::new(None);

    const DWMWCP_DONOTROUND_VAL: u32 = 1;
    const DWMWA_COLOR_NONE_VAL: u32 = 0xFFFFFFFE;

    fn wide_str(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Acquires a per-user named mutex so double-clicking LocketDesk while it is
    /// minimized in the System Tray signals the running instance via a Win32 Named Event
    /// (guaranteeing React receives `app:main-visibility` without fragile window-title matching).
    pub fn acquire_single_instance_or_focus(focus_existing: bool) -> bool {
        unsafe {
            let mutex_name = wide_str("Local\\LocketDesk_SingleInstance_v1");
            let event_name = wide_str("Local\\LocketDesk_FocusEvent_v1");
            let handle = CreateMutexW(std::ptr::null(), 0, mutex_name.as_ptr());
            if !handle.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
                if focus_existing {
                    let ev = CreateEventW(std::ptr::null(), 0, 0, event_name.as_ptr());
                    if !ev.is_null() {
                        let _ = SetEvent(ev);
                        let _ = CloseHandle(ev);
                    }
                }
                let _ = CloseHandle(handle);
                return false;
            }
            let ev = CreateEventW(std::ptr::null(), 0, 0, event_name.as_ptr());
            if !ev.is_null() {
                if let Ok(mut guard) = FOCUS_EVENT_HANDLE.lock() {
                    *guard = Some(ev as usize);
                }
            }
            // Keep mutex handle open for process lifetime so OS releases it cleanly on exit
            let _ = handle;
            true
        }
    }

    pub fn start_single_instance_listener(app: AppHandle) {
        let ev_raw = FOCUS_EVENT_HANDLE.lock().ok().and_then(|mut g| g.take());
        let Some(ev_addr) = ev_raw else {
            return;
        };
        std::thread::spawn(move || {
            let ev = ev_addr as HANDLE;
            loop {
                let wait_res = unsafe { WaitForSingleObject(ev, INFINITE) };
                if wait_res != WAIT_OBJECT_0 {
                    break;
                }
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                    let _ = app.emit_to("main", "app:main-visibility", true);
                }
            }
        });
    }

    unsafe extern "system" fn enum_worker_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let defview_cls = wide_str("SHELLDLL_DefView");
        let child = FindWindowExW(
            hwnd,
            std::ptr::null_mut(),
            defview_cls.as_ptr(),
            std::ptr::null(),
        );
        if !child.is_null() {
            let out_ptr = lparam as *mut HWND;
            if !out_ptr.is_null() {
                *out_ptr = hwnd;
            }
            return 0;
        }
        1
    }

    fn find_desktop_owner_hwnd() -> HWND {
        unsafe {
            let progman_cls = wide_str("Progman");
            let progman = FindWindowW(progman_cls.as_ptr(), std::ptr::null());
            if !progman.is_null() {
                let defview_cls = wide_str("SHELLDLL_DefView");
                let direct = FindWindowExW(
                    progman,
                    std::ptr::null_mut(),
                    defview_cls.as_ptr(),
                    std::ptr::null(),
                );
                if !direct.is_null() {
                    return progman;
                }
            }

            let mut host: HWND = std::ptr::null_mut();
            let host_ptr: *mut HWND = &mut host;
            EnumWindows(Some(enum_worker_proc), host_ptr as LPARAM);
            if !host.is_null() {
                return host;
            }
            progman
        }
    }

    unsafe extern "system" fn widget_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        if msg == WM_WINDOWPOSCHANGING && DESKTOP_PIN_ACTIVE.load(Ordering::Relaxed) && lparam != 0
        {
            let wp = &mut *(lparam as *mut WINDOWPOS);
            wp.hwndInsertAfter = HWND_BOTTOM;
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn apply_clean_transparent_frame(win: &WebviewWindow) {
        let Ok(raw_hwnd) = win.hwnd() else {
            return;
        };
        let hwnd = raw_hwnd.0 as HWND;
        unsafe {
            let corner_pref = DWMWCP_DONOTROUND_VAL;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                (&corner_pref as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );

            let border_none = DWMWA_COLOR_NONE_VAL;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR as u32,
                (&border_none as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );

            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | (WS_EX_TOOLWINDOW as isize));
        }
    }

    pub fn apply_widget_mode_internal(win: &WebviewWindow, mode: &str) {
        apply_clean_transparent_frame(win);
        let Ok(raw_hwnd) = win.hwnd() else {
            return;
        };
        let hwnd = raw_hwnd.0 as HWND;

        if mode == "desktop" {
            let _ = win.set_always_on_top(false);
            let owner = find_desktop_owner_hwnd();
            unsafe {
                if !owner.is_null() {
                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner as isize);
                }
                DESKTOP_PIN_ACTIVE.store(true, Ordering::Relaxed);
                if !SUBCLASS_INSTALLED.swap(true, Ordering::SeqCst) {
                    let _ = SetWindowSubclass(hwnd, Some(widget_subclass_proc), 1, 0);
                }
                let _ = SetWindowPos(
                    hwnd,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        } else {
            DESKTOP_PIN_ACTIVE.store(false, Ordering::Relaxed);
            unsafe {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
            }
            let _ = win.set_always_on_top(true);
        }
    }
}

#[cfg(target_os = "linux")]
mod linux_desktop {
    use super::*;
    use std::io::{Read, Write};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::{UnixListener, UnixStream};

    static INSTANCE_LISTENER: Mutex<Option<UnixListener>> = Mutex::new(None);

    fn single_instance_socket_path() -> PathBuf {
        let base_dir = if let Ok(runtime_dir) = std::env::var("XDG_RUNTIME_DIR") {
            let trimmed = runtime_dir.trim();
            if !trimmed.is_empty() {
                PathBuf::from(trimmed).join("com.keepframe.desktop")
            } else {
                fallback_runtime_dir()
            }
        } else {
            fallback_runtime_dir()
        };
        let _ = std::fs::create_dir_all(&base_dir);
        let _ = std::fs::set_permissions(&base_dir, std::fs::Permissions::from_mode(0o700));
        base_dir.join("instance.sock")
    }

    fn fallback_runtime_dir() -> PathBuf {
        let user: String = std::env::var("USER")
            .or_else(|_| std::env::var("LOGNAME"))
            .unwrap_or_else(|_| "user".to_string())
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let safe_user = if user.is_empty() { "user" } else { &user };
        std::env::temp_dir().join(format!("com.keepframe.desktop-{safe_user}"))
    }

    fn notify_running_instance(sock_path: &PathBuf, focus_existing: bool) -> bool {
        let Ok(mut stream) = UnixStream::connect(sock_path) else {
            return false;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
        let cmd = if focus_existing {
            b"FOCUS\n".as_slice()
        } else {
            b"PING\n".as_slice()
        };
        let _ = stream.write_all(cmd);
        let _ = stream.flush();
        true
    }

    /// Per-user Unix domain socket lock (in `$XDG_RUNTIME_DIR`, mode 0700/0600)
    /// ensuring only one Keepframe process runs per Ubuntu desktop session.
    pub fn acquire_single_instance_or_focus(focus_existing: bool) -> bool {
        let sock_path = single_instance_socket_path();

        if notify_running_instance(&sock_path, focus_existing) {
            return false;
        }

        // Previous socket file (if any) is stale; remove before rebinding.
        if sock_path.exists() {
            let _ = std::fs::remove_file(&sock_path);
        }

        match UnixListener::bind(&sock_path) {
            Ok(listener) => {
                let _ = std::fs::set_permissions(&sock_path, std::fs::Permissions::from_mode(0o600));
                if let Ok(mut guard) = INSTANCE_LISTENER.lock() {
                    *guard = Some(listener);
                }
                true
            }
            Err(err) if err.kind() == std::io::ErrorKind::AddrInUse => {
                // Race with another simultaneous launch: signal the winner and exit.
                let _ = notify_running_instance(&sock_path, focus_existing);
                false
            }
            Err(_) => {
                // Non-fatal fallback: do not block startup if runtime dir is read-only.
                true
            }
        }
    }

    pub fn start_single_instance_listener(app: AppHandle) {
        let listener = INSTANCE_LISTENER.lock().ok().and_then(|mut g| g.take());
        let Some(listener) = listener else {
            return;
        };
        std::thread::spawn(move || {
            for incoming in listener.incoming() {
                let Ok(mut stream) = incoming else {
                    continue;
                };
                let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                let mut buf = [0u8; 32];
                if let Ok(n) = stream.read(&mut buf) {
                    let msg = String::from_utf8_lossy(&buf[..n]);
                    if msg.trim() == "FOCUS" {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                            let _ = app.emit_to("main", "app:main-visibility", true);
                        }
                    }
                }
            }
        });
    }

    pub fn apply_widget_mode_internal(win: &WebviewWindow, mode: &str) {
        let _ = win.set_decorations(false);
        let _ = win.set_skip_taskbar(true);
        let _ = win.set_visible_on_all_workspaces(true);

        if mode == "floating" {
            let _ = win.set_always_on_bottom(false);
            let _ = win.set_always_on_top(true);
        } else {
            // Under X11 / XWayland / KDE / XFCE, Tauri dispatches `gtk_window_set_keep_below(true)`
            // and `gtk_window_stick()` cleanly on the GTK main thread.
            let _ = win.set_always_on_top(false);
            let _ = win.set_always_on_bottom(true);
        }
    }

    fn xdg_autostart_path() -> Result<PathBuf, String> {
        let config_dir = if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
            let trimmed = xdg.trim();
            if !trimmed.is_empty() {
                PathBuf::from(trimmed)
            } else {
                home_config_dir()?
            }
        } else {
            home_config_dir()?
        };
        Ok(config_dir.join("autostart").join("keepframe.desktop"))
    }

    fn home_config_dir() -> Result<PathBuf, String> {
        let home = std::env::var("HOME")
            .map_err(|_| "Không tìm thấy biến môi trường HOME trên hệ thống Linux.".to_string())?;
        Ok(PathBuf::from(home).join(".config"))
    }

    fn resolve_linux_exec_path() -> Result<String, String> {
        // Inside an AppImage, `current_exe()` points to a temporary `/tmp/.mount_...` path
        // that disappears after reboot. Always prefer the persistent `$APPIMAGE` path.
        if let Ok(appimage) = std::env::var("APPIMAGE") {
            let trimmed = appimage.trim();
            if !trimmed.is_empty() {
                return Ok(trimmed.to_string());
            }
        }
        let exe = std::env::current_exe()
            .map_err(|e| format!("Không thể xác định đường dẫn ứng dụng: {e}"))?;
        Ok(exe.to_string_lossy().to_string())
    }

    pub fn get_autostart_enabled() -> Result<bool, String> {
        let path = xdg_autostart_path()?;
        if !path.exists() {
            return Ok(false);
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return Ok(false);
        };
        Ok(is_xdg_autostart_active(&raw))
    }

    pub fn set_autostart_enabled(enabled: bool) -> Result<(), String> {
        let path = xdg_autostart_path()?;
        if enabled {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Không thể tạo thư mục ~/.config/autostart: {e}"))?;
            }
            let exec_path = resolve_linux_exec_path()?;
            let entry = render_xdg_autostart_entry(&exec_path);
            let tmp = path.with_extension("desktop.tmp");
            std::fs::write(&tmp, entry)
                .map_err(|e| format!("Không thể ghi file autostart .desktop: {e}"))?;
            std::fs::rename(&tmp, &path)
                .map_err(|e| format!("Không thể lưu file autostart .desktop: {e}"))?;
        } else if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Không thể xóa file autostart .desktop: {e}"))?;
        }
        Ok(())
    }
}

pub fn ensure_single_instance(focus_existing: bool) -> bool {
    #[cfg(target_os = "windows")]
    {
        win32_desktop::acquire_single_instance_or_focus(focus_existing)
    }
    #[cfg(target_os = "linux")]
    {
        linux_desktop::acquire_single_instance_or_focus(focus_existing)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = focus_existing;
        true
    }
}

pub fn start_single_instance_listener(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win32_desktop::start_single_instance_listener(app);
    }
    #[cfg(target_os = "linux")]
    {
        linux_desktop::start_single_instance_listener(app);
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = app;
    }
}

pub fn apply_widget_mode_for_window(win: &WebviewWindow, mode: &str) {
    #[cfg(target_os = "windows")]
    win32_desktop::apply_widget_mode_internal(win, mode);
    #[cfg(target_os = "linux")]
    linux_desktop::apply_widget_mode_internal(win, mode);
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = win.set_always_on_top(mode == "floating");
    }
}

pub fn init_widget_window(app: &AppHandle, state: &WidgetState) {
    if let Some(win) = app.get_webview_window("widget") {
        if let Ok(path) = widget_pos_path(app) {
            if let Ok(raw) = std::fs::read_to_string(&path) {
                if let Ok(saved) = serde_json::from_str::<WidgetPosition>(&raw) {
                    if let Some(preset) = saved.size_preset {
                        let (norm, w, h) = widget_dimensions_for_preset(&preset);
                        if let Ok(mut guard) = state.config.lock() {
                            guard.size_preset = norm.to_string();
                        }
                        let _ = win.set_size(Size::Logical(LogicalSize {
                            width: w,
                            height: h,
                        }));
                    }
                }
            }
        }
        restore_widget_position(app, &win);
        let mode = state.current_mode();
        apply_widget_mode_for_window(&win, &mode);
    }
}

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    detect_platform_info()
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.show().map_err(|e| e.to_string())?;
        win.unminimize().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
        let _ = app.emit_to("main", "app:main-visibility", true);
    }
    Ok(())
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.hide().map_err(|e| e.to_string())?;
        let _ = app.emit_to("main", "app:main-visibility", false);
    }
    Ok(())
}

#[tauri::command]
pub fn toggle_widget_window(
    app: AppHandle,
    state: State<'_, WidgetState>,
    visible: Option<bool>,
) -> Result<bool, String> {
    let win = app
        .get_webview_window("widget")
        .ok_or_else(|| "Widget window is not registered".to_string())?;

    let target = match visible {
        Some(v) => v,
        None => !win.is_visible().unwrap_or(false),
    };

    if target {
        restore_widget_position(&app, &win);
        win.show().map_err(|e| e.to_string())?;
        let mode = state.current_mode();
        apply_widget_mode_for_window(&win, &mode);
    } else {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(target)
}

#[tauri::command]
pub fn set_widget_mode(
    app: AppHandle,
    state: State<'_, WidgetState>,
    mode: String,
) -> Result<(), String> {
    let normalized = if mode == "floating" {
        "floating".to_string()
    } else {
        "desktop".to_string()
    };
    if let Ok(mut guard) = state.config.lock() {
        guard.mode = normalized.clone();
    }
    let win = app
        .get_webview_window("widget")
        .ok_or_else(|| "Widget window is not registered".to_string())?;

    apply_widget_mode_for_window(&win, &normalized);
    Ok(())
}

#[tauri::command]
pub fn set_widget_locked(state: State<'_, WidgetState>, locked: bool) -> Result<(), String> {
    if let Ok(mut guard) = state.config.lock() {
        guard.locked = locked;
    }
    Ok(())
}

#[tauri::command]
pub fn set_widget_size(
    app: AppHandle,
    state: State<'_, WidgetState>,
    preset: String,
) -> Result<String, String> {
    let (norm, width, height) = widget_dimensions_for_preset(&preset);
    if let Ok(mut guard) = state.config.lock() {
        guard.size_preset = norm.to_string();
    }
    let win = app
        .get_webview_window("widget")
        .ok_or_else(|| "Widget window is not registered".to_string())?;

    win.set_size(Size::Logical(LogicalSize { width, height }))
        .map_err(|e| format!("Không thể thay đổi kích thước Widget: {e}"))?;

    // Persist size preset alongside coordinates and re-clamp to monitor bounds
    if let Ok(path) = widget_pos_path(&app) {
        let mut record = std::fs::read_to_string(&path)
            .ok()
            .and_then(|r| serde_json::from_str::<WidgetPosition>(&r).ok())
            .unwrap_or(WidgetPosition {
                x: 0,
                y: 0,
                size_preset: None,
            });
        if detect_platform_info().supports_widget_position {
            if let Ok(pos) = win.outer_position() {
                if pos.x > -10000 && pos.y > -10000 {
                    record.x = pos.x;
                    record.y = pos.y;
                }
            }
        }
        record.size_preset = Some(norm.to_string());
        if let Ok(json) = serde_json::to_string(&record) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }

    let mode = state.current_mode();
    apply_widget_mode_for_window(&win, &mode);
    Ok(norm.to_string())
}

#[tauri::command]
pub fn set_widget_always_on_top(
    app: AppHandle,
    state: State<'_, WidgetState>,
    always_on_top: bool,
) -> Result<(), String> {
    let mode = if always_on_top {
        "floating".to_string()
    } else {
        "desktop".to_string()
    };
    set_widget_mode(app, state, mode)
}

#[tauri::command]
pub fn get_autostart_enabled() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(key) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run") else {
            return Ok(false);
        };
        let val: Result<String, _> = key.get_value("Keepframe");
        return Ok(val.is_ok());
    }
    #[cfg(target_os = "linux")]
    {
        linux_desktop::get_autostart_enabled()
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(false)
    }
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_WRITE};
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey_with_flags(
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                KEY_WRITE,
            )
            .map_err(|e| format!("Không thể mở Windows Run registry: {e}"))?;

        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Không thể lấy đường dẫn exe: {e}"))?;
            let cmd = format!("\"{}\" --background", exe.to_string_lossy());
            key.set_value("Keepframe", &cmd)
                .map_err(|e| format!("Không thể lưu autostart: {e}"))?;
        } else {
            let _ = key.delete_value("Keepframe");
        }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        linux_desktop::set_autostart_enabled(enabled)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = enabled;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_ubuntu_gnome_wayland_as_restricted_widget_session() {
        let info = classify_linux_platform_info(
            Some("wayland"),
            Some("wayland-0"),
            None,
            Some("ubuntu:GNOME"),
            false,
        );
        assert_eq!(info.os, "linux");
        assert_eq!(info.display_server, "wayland");
        assert_eq!(info.desktop_environment.as_deref(), Some("ubuntu:GNOME"));
        assert!(!info.supports_desktop_pin);
        assert!(!info.supports_widget_position);
        assert!(!info.is_app_image);
    }

    #[test]
    fn classifies_ubuntu_x11_and_xwayland_as_full_widget_sessions() {
        let x11 = classify_linux_platform_info(Some("x11"), None, None, Some("XFCE"), false);
        assert_eq!(x11.display_server, "x11");
        assert!(x11.supports_desktop_pin);
        assert!(x11.supports_widget_position);

        let xwayland = classify_linux_platform_info(
            Some("wayland"),
            Some("wayland-0"),
            Some("x11"),
            Some("ubuntu:GNOME"),
            true,
        );
        assert_eq!(xwayland.display_server, "xwayland");
        assert!(xwayland.supports_desktop_pin);
        assert!(xwayland.supports_widget_position);
        assert!(xwayland.is_app_image);
    }

    #[test]
    fn renders_and_validates_xdg_autostart_desktop_entry() {
        let entry = render_xdg_autostart_entry("/home/alice/Apps/Keepframe 1.0%20.AppImage");
        assert!(entry.contains("[Desktop Entry]"));
        assert!(entry.contains("Exec=\"/home/alice/Apps/Keepframe 1.0%%20.AppImage\" --background"));
        assert!(entry.contains("X-GNOME-Autostart-enabled=true"));
        assert!(is_xdg_autostart_active(&entry));

        let disabled = format!("{entry}Hidden=true\n");
        assert!(!is_xdg_autostart_active(&disabled));
    }

    #[test]
    fn maps_widget_size_presets_with_safe_fallback() {
        assert_eq!(widget_dimensions_for_preset("sm"), ("sm", 280.0, 304.0));
        assert_eq!(widget_dimensions_for_preset("md"), ("md", 356.0, 384.0));
        assert_eq!(widget_dimensions_for_preset("lg"), ("lg", 432.0, 464.0));
        assert_eq!(widget_dimensions_for_preset("unknown"), ("md", 356.0, 384.0));
    }
}

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
fn configure_linux_webkit_env() {
    // Allow power users on Wayland to opt into XWayland (e.g. for X11 widget pinning).
    if std::env::var("KEEPFRAME_FORCE_X11").as_deref() == Ok("1")
        && std::env::var_os("GDK_BACKEND").is_none()
    {
        std::env::set_var("GDK_BACKEND", "x11");
    }

    // WebKitGTK 2.42+ DMA-BUF renderer frequently causes blank/transparent widget artifacts
    // or Wayland protocol Error 71 crashes on Ubuntu 24.04+ and NVIDIA/hybrid GPUs.
    // Respect explicit user overrides (`WEBKIT_DISABLE_DMABUF_RENDERER` or `KEEPFRAME_ENABLE_DMABUF=1`).
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        && std::env::var("KEEPFRAME_ENABLE_DMABUF").as_deref() != Ok("1")
    {
        let is_wayland = std::env::var("XDG_SESSION_TYPE")
            .map(|v| v.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false)
            || std::env::var_os("WAYLAND_DISPLAY").is_some();
        let has_nvidia = std::path::Path::new("/proc/driver/nvidia/version").exists()
            || std::path::Path::new("/dev/nvidia0").exists();
        if is_wayland || has_nvidia {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_webkit_env();

    keepframe_desktop_lib::run();
}

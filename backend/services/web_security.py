"""Navigation and origin policy for the WebView2 window.

pywebview injects its Python bridge after every completed navigation, so the
window must never be allowed to navigate away from the application's own pages.
Keeping the policy here makes it testable without starting a GUI.
"""
from __future__ import annotations

import sys
import urllib.parse
from pathlib import Path


def local_file_path(uri):
    """Return a normalized local path from a file: URI, or None."""
    try:
        parsed = urllib.parse.urlsplit(str(uri or ""))
        if parsed.scheme.lower() != "file" or parsed.netloc.lower() not in ("", "localhost"):
            return None
        if not parsed.path or parsed.query or parsed.fragment:
            return None
        decoded = urllib.parse.unquote(parsed.path).replace("\\", "/")
        if decoded.startswith("//") or ".." in decoded.split("/") or "\x00" in decoded:
            return None
        path = decoded
        # WebView2 emits file:///C:/... on Windows; Path on Windows understands
        # the drive-root form after the leading slash is removed.
        if sys.platform == "win32" and len(path) >= 3 and path[0] == "/" and path[2] == ":":
            path = path[1:]
        return Path(path).resolve()
    except Exception:
        return None


def is_app_page(uri, web_root):
    """Only the compiled entry document may host the bridge."""
    candidate = local_file_path(uri)
    if candidate is None:
        return False
    try:
        root = Path(web_root).resolve()
    except Exception:
        return False
    return candidate == root / "index.html"


def is_app_origin_request(origin, current_source, web_root):
    """Match WebView2's file:/// security origin to the app's actual local page."""
    origin = str(origin or "").strip().lower().rstrip("/")
    if not is_app_page(current_source, web_root):
        return False
    return is_app_page(origin, web_root) or origin == "file:"


def navigation_allowed(uri, web_root):
    """Every document navigation must stay inside the application pages."""
    return is_app_page(uri, web_root)


def protect_window(window, api, web_root):
    """Attach the guards before a privileged window can start the agent."""
    api._code_origin_trusted = False
    WEB_ROOT = web_root
    _mic_hooked = False
    _navigation_hooked = False



    def _log_denied(kind, uri, reason):
        try:
            from backend import core
            core.log_error("разрешение WebView2 отклонено", RuntimeError(f"{kind} / {uri!r}: {reason}"))
        except Exception:
            pass


    def restrict_permissions():
        """Allow only the app's microphone request after explicit in-app consent."""
        nonlocal _mic_hooked
        if _mic_hooked:
            return
        try:
            from System import Action
            from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind, CoreWebView2PermissionState

            # pywebview exposes the actual WebView2 control as native.webview.
            # Going through internal browser wrappers can produce COM interface
            # casts to a controller type that this runtime does not expose.
            webview2 = window.native.webview

            def on_permission(sender, args):
                try:
                    if args.PermissionKind != CoreWebView2PermissionKind.Microphone:
                        args.State = CoreWebView2PermissionState.Deny
                        _log_denied(str(args.PermissionKind), args.Uri, "разрешение не требуется приложению")
                        return
                    uri = args.Uri
                    if not is_app_origin_request(uri, sender.Source, WEB_ROOT):
                        args.State = CoreWebView2PermissionState.Deny
                        _log_denied("microphone", uri, "запрос не от локальной страницы приложения")
                    elif api.settings.get("mic_consent") is not True:
                        args.State = CoreWebView2PermissionState.Deny
                        _log_denied("microphone", uri, "нет согласия пользователя")
                    else:
                        args.State = CoreWebView2PermissionState.Allow
                except Exception as exc:
                    try:
                        args.State = CoreWebView2PermissionState.Deny
                    except Exception:
                        pass
                    try:
                        from backend import core
                        core.log_error("обработка разрешения WebView2", exc)
                    except Exception:
                        pass

            def attach():
                webview2.CoreWebView2.PermissionRequested += on_permission

            window.native.Invoke(Action(attach))
            _mic_hooked = True
        except Exception as exc:
            # Do not silently pretend that the permission guard was installed.
            try:
                from backend import core
                core.log_error("установка ограничений разрешений WebView2", exc)
            except Exception:
                pass


    def restrict_navigation():
        """Keep the privileged JavaScript bridge on the bundled local application only."""
        nonlocal _navigation_hooked
        if _navigation_hooked:
            return
        try:
            from System import Action
            webview2 = window.native.webview

            def on_navigation(sender, args):
                try:
                    if not is_app_page(args.Uri, WEB_ROOT):
                        args.Cancel = True
                        _log_denied("navigation", args.Uri, "переход за пределы локальной страницы запрещён")
                except Exception as exc:
                    try:
                        args.Cancel = True
                    except Exception:
                        pass
                    _log_denied("navigation", getattr(args, "Uri", "?"), str(exc))

            def on_new_window(sender, args):
                args.Handled = True

            def attach():
                if not is_app_page(webview2.CoreWebView2.Source, WEB_ROOT):
                    raise PermissionError("Не удалось подтвердить адрес приложения.")
                webview2.CoreWebView2.NewWindowRequested += on_new_window
                webview2.CoreWebView2.NavigationStarting += on_navigation

            window.native.Invoke(Action(attach))
            _navigation_hooked = True
            api._code_origin_trusted = True
            window.evaluate_js("window.dispatchEvent(new Event('code-window-ready'))")
        except Exception as exc:
            api._code_origin_trusted = False
            try:
                from backend import core
                core.log_error("установка ограничений навигации WebView2", exc)
            except Exception:
                pass
            # This window exposes a privileged Python bridge; do not keep it alive if
            # the origin guard could not be attached.
            try:
                window.destroy()
            except Exception:
                pass


    window.events.loaded += restrict_permissions
    window.events.loaded += restrict_navigation

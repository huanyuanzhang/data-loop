"""浏览器管理：独立自动化 Chrome 实例（真实 Chrome 内核 + 独立 profile + 调试端口）。

BOSS 直聘通过 CDP Runtime.enable 域检测自动化（Playwright/Puppeteer 默认启用，
会被置空页/崩溃）。DrissionPage 主连接不启用该域，可正常访问。
Chrome 136+ 禁止默认 profile 开调试端口，故使用独立 profile 目录；
登录态保存在该目录中，首次扫码后长期有效。与用户日常 Chrome 互不干扰。
"""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from DrissionPage import Chromium, ChromiumOptions

DEBUG_PORT = 9222
if sys.platform == "win32":
    _CHROME_CANDIDATES = [
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
    ]
    CHROME_PATH = next((p for p in _CHROME_CANDIDATES if Path(p).exists()),
                       _CHROME_CANDIDATES[0])
else:
    CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PROFILE_DIR = Path(__file__).parent / "data" / "chrome_profile"
HOME = "https://www.zhipin.com/"
LOGIN_URL = "https://www.zhipin.com/web/user/"
JOB_URL = "https://www.zhipin.com/web/geek/job"

CAPTCHA_URL_MARKS = ("security-check", "captcha", "verify")
CAPTCHA_JS = (
    "!!document.querySelector('.geetest_holder, .geetest_panel, [class*=\"geetest\"],"
    "[class*=\"captcha\"], .slide-verify, #nc_1_wrapper')"
)
PAGE_FEATURE_JS = (
    "!!document.querySelector('.qr-code-box, li.job-card-box, .job-card-wrapper')"
)


def _port_alive() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", DEBUG_PORT), timeout=2):
            return True
    except OSError:
        return False


def _devtools_ready() -> bool:
    """TCP 端口监听可能早于 DevTools HTTP 接口就绪，须以 /json/version 为准。"""
    try:
        with urllib.request.urlopen(
                f"http://127.0.0.1:{DEBUG_PORT}/json/version", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def ensure_chrome() -> None:
    """DevTools 就绪则直接返回；否则以脱离进程组的方式拉起真实 Chrome，
    脚本退出后 Chrome 仍常驻（无需手动启动命令）。"""
    if _devtools_ready():
        return
    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    log = open(PROFILE_DIR.parent / "chrome.log", "ab")
    # 脱离脚本进程组，脚本退出后 Chrome 仍常驻；两平台 API 不同
    detach = ({"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS}
              if sys.platform == "win32" else {"start_new_session": True})
    subprocess.Popen(
        [CHROME_PATH,
         f"--remote-debugging-port={DEBUG_PORT}",
         f"--user-data-dir={PROFILE_DIR}",
         "--no-first-run", "--no-default-browser-check"],
        stdout=log, stderr=log, **detach,
    )
    for _ in range(60):
        if _devtools_ready():
            return
        time.sleep(0.5)
    raise RuntimeError("Chrome 启动失败，请检查 data/chrome.log")


def _ensure_page_target() -> None:
    """Chrome 可能一个标签页都不剩（窗口被关/异常退出清空），此时
    DrissionPage test_connect 因 /json 无 page 目标而必然失败。
    通过 DevTools HTTP 接口主动补一个空白标签页（新版 Chrome 须用 PUT）。"""
    try:
        with urllib.request.urlopen(
                f"http://127.0.0.1:{DEBUG_PORT}/json/list", timeout=2) as r:
            tabs = json.loads(r.read())
        if any(t.get("type") in ("page", "webview") for t in tabs):
            return
        req = urllib.request.Request(
            f"http://127.0.0.1:{DEBUG_PORT}/json/new?about:blank", method="PUT")
        urllib.request.urlopen(req, timeout=5).close()
    except Exception:
        pass


def connect() -> Chromium:
    """连接自动化实例；不存在则自动拉起（常驻，不随脚本退出）。"""
    ensure_chrome()
    _ensure_page_target()
    co = ChromiumOptions()
    co.set_local_port(DEBUG_PORT)
    co.set_user_data_path(str(PROFILE_DIR))
    co.set_browser_path(CHROME_PATH)
    co.set_timeouts(base=10, page_load=30)
    for attempt in range(3):
        try:
            return Chromium(co)
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)
            ensure_chrome()
            _ensure_page_target()


def fresh_tab(b):
    """新建标签页并关闭其余旧标签。

    复用 profile 启动时会恢复上次会话的标签（可能含已崩溃的 BOSS 页），
    直接连接 latest_tab 会命中死标签导致 PageDisconnectedError。
    """
    tab = b.new_tab()
    for tid in list(b.tab_ids):
        if tid != tab.tab_id:
            try:
                b.get_tab(tid).close()
            except Exception:
                pass
    return tab


def wait_js(tab, expr: str, timeout: float = 15, interval: float = 0.5) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if tab.run_js(expr, as_expr=True):
                return True
        except Exception:
            pass
        time.sleep(interval)
    return False


def has_captcha(tab) -> bool:
    if any(m in tab.url.lower() for m in CAPTCHA_URL_MARKS):
        return True
    try:
        return bool(tab.run_js(CAPTCHA_JS, as_expr=True))
    except Exception:
        return False


def wait_human_captcha(tab, timeout_sec: int = 300) -> bool:
    """检测到验证码时暂停，等待用户在 Chrome 窗口中手动完成。"""
    if not has_captcha(tab):
        return True
    print("\n" + "=" * 60)
    print("⚠️  检测到安全验证/滑块！请在 Chrome 窗口中手动完成验证。")
    print(f"    脚本将等待最多 {timeout_sec} 秒，完成后自动继续……")
    print("=" * 60 + "\n")
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        time.sleep(3)
        if not has_captcha(tab):
            print("✅ 验证已通过，继续执行。")
            return True
    print("❌ 等待验证超时。")
    return False


def is_logged_in(tab) -> bool:
    """访问求职页；登录重定向为客户端延迟行为，需等页面特征出现后判定。"""
    tab.get(JOB_URL)
    wait_human_captcha(tab)
    if not wait_js(tab, PAGE_FEATURE_JS, timeout=15):
        return False
    return (
        not tab.run_js("!!document.querySelector('.qr-code-box')", as_expr=True)
        and "/web/user/" not in tab.url
        and "security-check" not in tab.url
    )


def do_login(tab, timeout_sec: int = 300) -> bool:
    print("请在弹出的自动化 Chrome 窗口中扫码登录 BOSS 直聘（登录态长期保存，后续无需重复扫码）。")
    tab.get(LOGIN_URL)
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        time.sleep(3)
        wait_human_captcha(tab)
        if "/web/user/" not in tab.url and "security-check" not in tab.url:
            if is_logged_in(tab):
                print("✅ 登录成功。")
                return True
    print("❌ 登录等待超时。")
    return False

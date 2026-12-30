"""沟通链路（选择器均经真实 DOM 取证）：

新岗位：详情页点 a.btn-startchat → 同页弹可编辑打招呼弹窗
  div.dialog-container（textarea.input-area + div.send-message + a.close）。
  部分岗位点击后平台直接自动发送默认招呼语，弹 div.greet-boss-pop
  「已向BOSS发送消息」确认框（留在此页/继续沟通），此时不可再重复发送。
已沟通过：详情页按钮为「继续沟通」，点击跳转 /web/geek/chat 并打开对应会话。
发附件简历：聊天页打开会话 → toolbar「发简历」→ choose-resume-dialog
  选 li.list-item → button.btn-confirm 发送。

平台规则（实测取证）：
  - 「发简历」按钮仅在对方已回复且未发过附件简历时可用（class 不含 unable）。
  - 对方未回复 → 只能先发打招呼语，PDF 需等回复后补发（followup）。
  - 已发过附件简历的会话按钮亦为 unable。
账号无附件简历时：头部简历菜单 hover → a.header-resume-upload →
  upload-select-dialog 选「上传简历」→ upload-resume-dialog 内 a.btn-file
  注入 PDF → upload-preview-dialog「确定添加」。

点击走 CDP Input 事件（isTrusted=true）。失败保存快照到 data/debug/。
"""
import json
import time
from datetime import datetime
from pathlib import Path

from browser import wait_human_captcha, wait_js

DEBUG_DIR = Path(__file__).parent / "data" / "debug"
CHAT_URL = "https://www.zhipin.com/web/geek/chat"

# fixed 定位弹窗 offsetParent 为 null，必须用计算样式判断可见性
_VISIBLE_JS = """
(e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect();
  return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; }
"""

# 会话状态一次性取证：是否已发过附件简历 / 发简历按钮状态
# （注意：平台自动推送的「竞争者PK」卡片也是 item-friend，不能据此判断对方已回复；
#  按钮是否可用才是权威信号）
_CONV_STATE_JS = """(() => {
  const msgs = Array.from(document.querySelectorAll('.message-item'));
  const text = msgs.map(m => m.textContent).join(' ');
  const btn = Array.from(document.querySelectorAll('.toolbar-btn'))
    .find(e => e.textContent.includes('发简历'));
  return JSON.stringify({
    alreadySent: text.includes('附件简历请求已发送') || text.includes('已发送给Boss'),
    btnCls: btn ? btn.className : null
  });
})()"""


class DailyLimitReached(Exception):
    """今日沟通次数已达上限，当日应停止。"""


class RateLimited(Exception):
    """操作过于频繁，应停止或长休息。"""


class ResumeIncomplete(Exception):
    """平台要求先完善在线简历。"""


class AwaitingReply(Exception):
    """对方尚未回复，平台禁止发送附件简历，需待回复后补发。"""


class ChatFailed(Exception):
    """链路中某一步定位/操作失败。"""


def _dump(tab, tag: str) -> None:
    DEBUG_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%H%M%S")
    try:
        (DEBUG_DIR / f"{tag}_{ts}.html").write_text(tab.html, encoding="utf-8")
        tab.get_screenshot(path=str(DEBUG_DIR / f"{tag}_{ts}.png"))
        print(f"  已保存失败现场快照: data/debug/{tag}_{ts}.html/.png")
    except Exception:
        pass


def _visible_text(tab, selectors: str) -> str:
    """只收集可见弹窗/toast 的文本，避免隐藏 DOM 误报。"""
    js = (
        "JSON.stringify(Array.from(document.querySelectorAll("
        f"{selectors!r})).filter({_VISIBLE_JS}).map(e => e.textContent))"
    )
    try:
        return " ".join(json.loads(tab.run_js(js, as_expr=True) or "[]"))
    except Exception:
        return ""


def _check_blockers(tab) -> None:
    text = _visible_text(tab, ".dialog-wrap, .dialog-container, .boss-popup__wrapper, [class*='toast']")
    for kw in ("已达上限", "沟通次数已用完", "今日沟通"):
        if kw in text:
            raise DailyLimitReached(kw)
    for kw in ("操作过于频繁", "操作频繁", "休息一会"):
        if kw in text:
            raise RateLimited(kw)
    for kw in ("请先完善简历", "完善在线简历后", "填写在线简历后"):
        if kw in text:
            raise ResumeIncomplete(kw)


def _ele_by_text(tab, css: str, keyword: str, timeout: float = 3):
    """CSS 候选 + Python 侧文本包含匹配（页面文本常含空白，精确匹配不可靠）。"""
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            for e in tab.eles(f"css:{css}"):
                if keyword in e.text and e.states.is_displayed:
                    return e
        except Exception:
            pass
        time.sleep(0.4)
    return None


def _wait_visible(tab, css: str, timeout: float = 10):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            e = tab.ele(f"css:{css}", timeout=0.5)
            if e and e.states.is_displayed:
                return e
        except Exception:
            pass
        time.sleep(0.4)
    return None


def _resume_toolbar_btn(tab, timeout: float = 5):
    return _ele_by_text(tab, ".toolbar-btn", "发简历", timeout)


def _conv_state(tab) -> dict:
    try:
        return json.loads(tab.run_js(_CONV_STATE_JS, as_expr=True))
    except Exception:
        return {"alreadySent": False, "btnCls": None}


def open_chat(tab, job: dict):
    """详情页点「立即沟通/继续沟通」。返回 (tab, mode)，mode='dialog'|'chat'。"""
    tab.get(job["url"])
    wait_human_captcha(tab)
    _check_blockers(tab)
    btn = tab.ele("css:.btn-startchat", timeout=5)
    if not btn or not btn.states.is_displayed:
        btn = _ele_by_text(tab, "a, button", "立即沟通", timeout=2) or \
              _ele_by_text(tab, "a, button", "继续沟通", timeout=2)
    if btn is None:
        _dump(tab, "detail_chat_btn")
        raise ChatFailed("详情页未找到「立即沟通/继续沟通」按钮")
    btn.click()

    # 新岗位：同页弹打招呼 dialog；已沟通过：跳转聊天页
    deadline = time.time() + 15
    while time.time() < deadline:
        wait_human_captcha(tab)
        pop = tab.ele("css:.greet-boss-pop", timeout=0.5)
        if pop and pop.states.is_displayed:
            # 平台已自动发送默认招呼语，关掉确认框即可，不能再发一遍
            _check_blockers(tab)
            stay = pop.ele("css:.btn-cancel", timeout=1)
            if stay:
                stay.click()
                tab.wait(0.5)
            return tab, "auto"
        dlg = tab.ele("css:.dialog-container textarea.input-area", timeout=0.5)
        if dlg and dlg.states.is_displayed:
            _check_blockers(tab)
            return tab, "dialog"
        if "/web/geek/chat" in tab.url and wait_js(
                tab, "!!document.querySelector('#chat-input')", timeout=1):
            _check_blockers(tab)
            return tab, "chat"
        time.sleep(0.5)
    _dump(tab, "open_chat")
    raise ChatFailed("点击沟通后未出现打招呼弹窗或聊天页")


def send_greeting(tab, text: str, mode: str, job: dict) -> None:
    if mode == "auto":
        print("  平台已自动发送默认招呼语，跳过重复发送")
        return
    if mode == "dialog":
        inp = tab.ele("css:.dialog-container textarea.input-area", timeout=5)
        if not inp:
            _dump(tab, "greeting_input")
            raise ChatFailed("未找到打招呼弹窗输入框")
        inp.click()
        inp.input(text, clear=True)
        send = None
        deadline = time.time() + 5
        while time.time() < deadline:
            send = tab.ele("css:.dialog-container .send-message", timeout=0.5)
            if send and "disable" not in (send.attr("class") or ""):
                break
            time.sleep(0.3)
        if send is None or "disable" in (send.attr("class") or ""):
            _dump(tab, "greeting_send")
            raise ChatFailed("打招呼弹窗发送按钮未启用")
        send.click()
        tab.wait(1.2)
        _check_blockers(tab)
        close = tab.ele("css:.dialog-container a.close", timeout=2)
        if close:
            close.click()
            tab.wait(0.8)
    else:
        _open_target_conversation(tab, job)
        last = tab.run_js(
            "(() => { const m = document.querySelectorAll('.message-item.item-myself');"
            " return m.length ? m[m.length-1].textContent : ''; })()", as_expr=True)
        if text in (last or ""):
            print("  打招呼语已发过，跳过重复发送")
            return
        inp = tab.ele("#chat-input", timeout=5)
        if not inp:
            _dump(tab, "greeting_input")
            raise ChatFailed("未找到聊天输入框")
        inp.click()
        inp.input(text, clear=True)
        btn = _ele_by_text(tab, "button.btn-send, .chat-conversation button", "发送", timeout=3)
        if btn is None:
            _dump(tab, "greeting_send")
            raise ChatFailed("未找到发送按钮")
        btn.click()
        tab.wait(1.2)
        _check_blockers(tab)


def _open_target_conversation(tab, job: dict) -> None:
    """打开目标岗位的会话。默认打招呼语含岗位名，据此在列表中匹配；
    点击后以「右栏我方消息含岗位名」为切换完成判据（#chat-input 常驻可见，
    不能作为切换信号，否则有竞态误判）。"""
    if "/web/geek/chat" not in tab.url:
        tab.get(CHAT_URL)
        wait_human_captcha(tab)
    if not wait_js(tab, "!!document.querySelector('.user-list li')", timeout=15):
        _dump(tab, "conv_list")
        raise ChatFailed("聊天会话列表未加载")
    key = job["job_name"][:8]
    matched = [li for li in tab.eles("css:.user-list li") if key in li.text]
    candidates = matched or tab.eles("css:.user-list li[role=listitem]")[:1]
    for li in candidates:
        li.click()
        if wait_js(
                tab,
                "Array.from(document.querySelectorAll('.message-item.item-myself'))"
                f".some(m => m.textContent.includes({key!r}))",
                timeout=6):
            return
    _dump(tab, "conv_mismatch")
    raise ChatFailed(f"未能打开目标岗位会话（{job['job_name']}），已中止发送")


def _upload_attachment(tab, pdf_path: str) -> None:
    """账号无附件简历时，通过头部简历菜单上传一次 PDF。"""
    nav = tab.ele("css:.header-resume-new", timeout=5)
    if nav:
        nav.hover()
        tab.wait(1.2)
    up = tab.ele("css:a.header-resume-upload", timeout=5)
    if not up or not up.states.is_displayed:
        _dump(tab, "upload_entry")
        raise ChatFailed("未找到头部「附件上传」入口")
    up.click()

    sel = _wait_visible(tab, ".upload-select-dialog .select-one", timeout=8)
    if sel is None:
        _dump(tab, "upload_select")
        raise ChatFailed("未出现「上传简历/作品集」选择弹窗")
    sel.click()  # 第一个选项=上传简历

    dlg = _wait_visible(tab, ".upload-resume-dialog", timeout=8)
    if dlg is None:
        _dump(tab, "upload_dialog")
        raise ChatFailed("未出现附件上传弹窗")
    tab.set.upload_files(pdf_path)
    file_btn = _ele_by_text(tab, ".upload-resume-dialog a.btn-file", "上传附件简历", timeout=5)
    if file_btn is None:
        _dump(tab, "upload_file_btn")
        raise ChatFailed("未找到「上传附件简历」按钮")
    file_btn.click()
    tab.wait.upload_paths_inputted()

    confirm = _ele_by_text(tab, ".upload-preview-dialog button, .upload-preview-dialog a",
                           "确定添加", timeout=15)
    if confirm is None:
        _dump(tab, "upload_confirm")
        raise ChatFailed("未出现附件确认弹窗「确定添加」")
    confirm.click()
    tab.wait(3)


def _send_via_panel(tab, pdf_path: str) -> None:
    """当前会话已打开且「发简历」可用：选择最新附件简历并发送。"""
    btn = _resume_toolbar_btn(tab)
    if btn is None or "unable" in (btn.attr("class") or ""):
        _dump(tab, "resume_btn_unable")
        raise ChatFailed("「发简历」按钮不可用")
    btn.click()

    panel = _wait_visible(tab, ".choose-resume-dialog", timeout=8)
    if panel is None:
        # 部分会话（如猎头职位）跳过选择面板，直接弹「确定向 Boss 发送简历吗？」
        pop = _wait_visible(tab, ".panel-resume", timeout=3)
        if pop is None:
            _dump(tab, "resume_panel")
            raise ChatFailed("未出现「请选择要发送的简历」面板")
        sure = pop.ele("css:.btn-sure-v2", timeout=2)
        if sure is None:
            _dump(tab, "resume_confirm")
            raise ChatFailed("发简历确认弹窗未找到「确定」按钮")
        sure.click()
    else:
        item = tab.ele("css:.choose-resume-dialog .resume-list li.list-item", timeout=3)
        if not item:
            # 账号尚无附件简历：上传后重试一次
            close = tab.ele("css:.dialog-wrap.active .boss-popup__close", timeout=2)
            if close:
                close.click()
            _upload_attachment(tab, pdf_path)
            tab.wait(2)
            btn = _resume_toolbar_btn(tab)
            if btn is None or "unable" in (btn.attr("class") or ""):
                _dump(tab, "resume_btn_after_upload")
                raise ChatFailed("上传后「发简历」按钮仍不可用")
            btn.click()
            panel = _wait_visible(tab, ".choose-resume-dialog", timeout=8)
            item = tab.ele("css:.choose-resume-dialog .resume-list li.list-item", timeout=5)
            if not item:
                _dump(tab, "resume_item")
                raise ChatFailed("简历选择面板中无已上传附件")
        item.click()  # 第一项=最新上传

        send = None
        deadline = time.time() + 5
        while time.time() < deadline:
            send = tab.ele("css:.choose-resume-dialog button.btn-confirm", timeout=0.5)
            if send and send.attr("disabled") is None and "disabled" not in (send.attr("class") or ""):
                break
            time.sleep(0.3)
        if send is None or send.attr("disabled") is not None:
            _dump(tab, "resume_send")
            raise ChatFailed("简历面板「发送」按钮未启用")
        send.click()
    tab.wait(2)
    _check_blockers(tab)
    # 成功判据：选择面板已关闭 + 右栏尾部出现简历消息。
    # 简历发出后平台生成 item-system 系统消息（「附件简历请求已发送」+PDF卡片），
    # 并非 item-myself，须一并检查；只查右栏尾部，避免左侧历史会话预览误报。
    ok = wait_js(tab, """(() => {
      const vis = e => { const s = getComputedStyle(e); const r = e.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const dlg = document.querySelector('.choose-resume-dialog');
      if (dlg && vis(dlg)) return false;
      const msgs = Array.from(document.querySelectorAll('.message-item'));
      const tail = msgs.slice(-4).map(m => m.textContent).join(' ');
      if (tail.includes('附件简历请求已发送') || tail.includes('点击预览附件简历')) return true;
      const my = msgs.filter(m => m.classList.contains('item-myself'));
      const last = my[my.length - 1];
      return !!last && last.textContent.includes('简历');
    })()""", timeout=10)
    if not ok:
        _dump(tab, "resume_sent_check")
        raise ChatFailed("发送后未确认到附件简历消息")


def send_attachment(tab, pdf_path: str, job: dict) -> str:
    """返回 'sent'（本次发出）或 'already'（此前已发过）。
    对方未回复时抛 AwaitingReply，由上层标记待补发。"""
    _open_target_conversation(tab, job)
    state = _conv_state(tab)
    if state["alreadySent"]:
        return "already"
    btn = _resume_toolbar_btn(tab)
    if btn is None:
        _dump(tab, "resume_btn")
        raise ChatFailed("未找到工具栏「发简历」按钮")
    if "unable" in (btn.attr("class") or ""):
        raise AwaitingReply("「发简历」暂不可用（平台要求对方真实回复），待 followup 补发")
    _send_via_panel(tab, pdf_path)
    return "sent"


def followup_resumes(tab, pdf_path: str, limit: int, delay_range: tuple):
    """遍历会话列表，对「已回复且未发过附件简历」的会话补发 PDF。
    返回 (sent, skipped, failed) 计数。"""
    import random
    if "/web/geek/chat" not in tab.url:
        tab.get(CHAT_URL)
        wait_human_captcha(tab)
    if not wait_js(tab, "!!document.querySelector('.user-list li')", timeout=15):
        raise ChatFailed("聊天会话列表未加载")
    sent = skipped = failed = 0
    seen = set()
    for li in tab.eles("css:.user-list li"):
        if sent >= limit:
            break
        name_ele = li.ele("css:.name-text", timeout=0.5)
        name = (name_ele.text if name_ele else li.text.strip().split("\n")[0])[:30]
        if not name or name in seen:
            continue
        seen.add(name)
        try:
            li.click()
            tab.wait(2.5)
            state = _conv_state(tab)
            if state["alreadySent"]:
                skipped += 1
                continue
            if state["btnCls"] is None or "unable" in state["btnCls"]:
                skipped += 1
                continue
            print(f"  ▶ 补发附件简历: {name}")
            _send_via_panel(tab, pdf_path)
            sent += 1
            print(f"    ✅ 已发送（{sent}/{limit}）")
            _check_blockers(tab)
        except (DailyLimitReached, RateLimited):
            raise
        except Exception as e:
            failed += 1
            print(f"    ❌ 失败: {e}")
        if sent < limit:
            time.sleep(random.uniform(*delay_range))
    return sent, skipped, failed
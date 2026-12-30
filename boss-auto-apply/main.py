"""BOSS 直聘半自动投递（人机协同模式，DrissionPage + 独立自动化 Chrome）。

脚本自动启动/连接一个独立 profile 的真实 Chrome（与日常 Chrome 互不干扰）。

用法：
  python main.py login     首次扫码登录（登录态长期保存在独立 profile 中）
  python main.py list      只搜索+过滤，预览将投递的岗位（不沟通）
  python main.py verify    对 1 个岗位完整走通「沟通→发PDF」，人工确认
  python main.py run [--limit N]   批量投递（每日限量+随机限速）
  python main.py followup [--limit N]  对已回复的会话补发附件简历
  python main.py status    查看今日投递量与最近日志
"""
import argparse
import faulthandler
import json
import random
import signal
import sys
import time
from pathlib import Path
from urllib.parse import quote

import browser
import chat
import jobs
import store

BASE_DIR = Path(__file__).parent
CONFIG_PATH = BASE_DIR / "config.json"


def load_cfg() -> dict:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    pdf = Path(cfg["resume_pdf"])
    if not pdf.exists():
        sys.exit(f"❌ 简历文件不存在: {pdf}")
    return cfg


def cfg_queries(cfg: dict) -> list[str]:
    s = cfg["search"]
    return s["queries"] if "queries" in s else [s["query"]]


def search_url(cfg: dict, page_no: int, query: str) -> str:
    code = jobs.CITY_CODES.get(cfg["search"]["city"], cfg["search"]["city"])
    return f"https://www.zhipin.com/web/geek/job?query={quote(query)}&city={code}&page={page_no}"


def prepare_tab(b):
    tab = browser.fresh_tab(b)
    if not browser.is_logged_in(tab):
        print("登录态失效，请重新扫码。")
        if not browser.do_login(tab):
            sys.exit("❌ 未登录，退出。")
    return tab


def apply_one(list_tab, job: dict, cfg: dict) -> str:
    """完整投递一个岗位：沟通 → 打招呼 → 发 PDF（同一标签页内完成）。
    返回 'success'（PDF 已发/此前已发）或 'greeted'（已打招呼，待对方回复后补发）。"""
    chat_tab, mode = chat.open_chat(list_tab, job)
    chat.send_greeting(chat_tab, cfg["greeting"], mode, job)
    try:
        chat.send_attachment(chat_tab, cfg["resume_pdf"], job)
    except chat.AwaitingReply:
        return "greeted"
    except chat.ChatFailed as e:
        # 招呼语已发出即算一次沟通，须计入每日上限；简历留待 followup 补发
        print(f"  ⚠️ 招呼语已发，简历步骤失败（{e}），按待回复记录")
        return "greeted"
    return "success"


def restore_list(list_tab, cfg: dict, page_no: int, query: str) -> None:
    """同页跳转沟通后回到搜索列表，保证下一个岗位可定位。"""
    list_tab.get(search_url(cfg, page_no, query))
    browser.wait_human_captcha(list_tab)
    if not browser.wait_js(list_tab, f"!!document.querySelector('{jobs.CARD_SEL}')", timeout=15):
        raise RuntimeError("搜索列表未恢复")


def cmd_login(_args) -> None:
    b = browser.connect()
    tab = browser.fresh_tab(b)
    if browser.is_logged_in(tab):
        print("✅ 已处于登录状态，无需重复登录。")
    else:
        browser.do_login(tab)


def cmd_list(_args) -> None:
    cfg = load_cfg()
    b = browser.connect()
    tab = prepare_tab(b)
    raw = jobs.fetch_jobs(tab, cfg_queries(cfg), cfg["search"]["city"],
                          cfg["search"].get("pages", 1))
    filtered = jobs.filter_jobs(raw, cfg)
    pending = [j for j in filtered if not store.is_applied(j["job_id"])]
    print(f"\n抓取 {len(raw)} 个 → 过滤后 {len(filtered)} 个 → 未投递 {len(pending)} 个：\n")
    for j in pending:
        print(f"  [{j['salary'] or '面议'}] {j['job_name']} @ {j['company']} ({j['area']})")


def cmd_verify(args) -> None:
    cfg = load_cfg()
    b = browser.connect()
    tab = prepare_tab(b)
    if args.url:
        job_id = args.url.rstrip("/").split("/")[-1].replace(".html", "")
        job = store.get_job(job_id)
        if not job:
            sys.exit(f"去重库中无此岗位记录: {job_id}（--url 仅支持已抓取过的岗位）")
    else:
        raw = jobs.fetch_jobs(tab, cfg_queries(cfg), cfg["search"]["city"], 1)
        pending = [j for j in jobs.filter_jobs(raw, cfg) if not store.is_applied(j["job_id"])]
        if args.match:
            pending = [j for j in pending if args.match in j["job_name"] or args.match in j["company"]]
        if not pending:
            sys.exit("没有可投递的岗位，请调整 config.json 的搜索条件或 --match。")
        job = pending[0]
    print(f"\n▶ 链路验证岗位: {job['job_name']} @ {job['company']} [{job['salary']}]")
    try:
        status = apply_one(tab, job, cfg)
        store.mark(job, status, "verify")
        if status == "success":
            print("✅ 脚本已执行：打招呼 + 发送 PDF 附件简历。")
        else:
            print("✅ 打招呼语已发出。对方尚未回复，平台暂不允许发附件简历；"
                  "待对方回复后运行 followup 补发。")
    except (chat.ChatFailed, chat.ResumeIncomplete) as e:
        store.mark(job, "failed", str(e))
        print(f"❌ 链路失败: {e}（现场快照见 data/debug/）")
    if sys.stdin.isatty():
        input("\n请在 Chrome 中确认聊天窗口已发出打招呼语和 PDF 简历，确认后按回车结束（不会关闭你的 Chrome）……")
    else:
        print("\n非交互模式：请自行在 Chrome 聊天窗口确认打招呼语与 PDF 简历已发出。")


def cmd_run(args) -> None:
    cfg = load_cfg()
    daily_limit = args.limit or cfg["limits"]["daily_limit"]
    done_today = store.today_contact_count()
    if done_today >= daily_limit:
        sys.exit(f"今日已沟通 {done_today} 个，达到上限 {daily_limit}，明天再来。")

    b = browser.connect()
    tab = prepare_tab(b)
    success = greeted = failed = 0
    stop = False
    pages = cfg["search"].get("pages", 1)
    for query in cfg_queries(cfg):
        if stop:
            break
        for page_no in range(1, pages + 1):
            if stop:
                break
            raw = jobs.fetch_jobs_one_page(tab, query, cfg["search"]["city"], page_no)
            for job in jobs.filter_jobs(raw, cfg):
                if store.is_applied(job["job_id"]):
                    continue
                if done_today + success + greeted >= daily_limit:
                    print(f"达到本次上限 {daily_limit}，停止。")
                    stop = True
                    break
                print(f"\n▶ 投递: {job['job_name']} @ {job['company']} [{job['salary']}]")
                try:
                    status = apply_one(tab, job, cfg)
                    store.mark(job, status)
                    if status == "success":
                        success += 1
                        print(f"  ✅ 成功（今日累计 {done_today + success + greeted}）")
                    else:
                        greeted += 1
                        print(f"  ✅ 已打招呼，待对方回复后 followup 补发简历"
                              f"（今日累计 {done_today + success + greeted}）")
                except chat.DailyLimitReached as e:
                    store.mark(job, "blocked", str(e))
                    print(f"  🛑 平台沟通上限（{e}），今日停止。")
                    stop = True
                    break
                except chat.RateLimited as e:
                    store.mark(job, "blocked", str(e))
                    print(f"  🛑 平台限流（{e}），停止。")
                    stop = True
                    break
                except chat.ResumeIncomplete as e:
                    store.mark(job, "skipped", str(e))
                    print(f"  ⚠️ 需要先完善在线简历（{e}），请手动完善后重试。终止。")
                    stop = True
                    break
                except chat.ChatFailed as e:
                    store.mark(job, "failed", str(e))
                    failed += 1
                    print(f"  ❌ 失败: {e}")
                except Exception as e:
                    store.mark(job, "failed", repr(e))
                    failed += 1
                    print(f"  ❌ 异常: {e!r}")

                if stop:
                    break
                try:
                    restore_list(tab, cfg, page_no, query)
                except Exception as e:
                    print(f"  ⚠️ 返回列表页失败: {e!r}，终止。")
                    stop = True
                    break
                delay = random.uniform(cfg["limits"]["delay_min_sec"], cfg["limits"]["delay_max_sec"])
                print(f"  ⏳ 等待 {delay:.0f}s 后继续……")
                time.sleep(delay)

    print(f"\n===== 本次运行结束：发简历 {success}，待回复 {greeted}，失败 {failed}，"
          f"今日累计沟通 {done_today + success + greeted} =====")
    print(f"日志: {store.CSV_PATH}")


def cmd_followup(args) -> None:
    cfg = load_cfg()
    b = browser.connect()
    tab = prepare_tab(b)
    limit = args.limit or 10
    print(f"遍历会话，对已回复且未发过附件简历的会话补发 PDF（上限 {limit}）……")
    try:
        sent, skipped, failed = chat.followup_resumes(
            tab, cfg["resume_pdf"], limit,
            (cfg["limits"]["delay_min_sec"], cfg["limits"]["delay_max_sec"]))
    except chat.DailyLimitReached as e:
        sys.exit(f"🛑 平台沟通上限（{e}），今日停止。")
    except chat.RateLimited as e:
        sys.exit(f"🛑 平台限流（{e}），停止。")
    print(f"\n===== 补发结束：发送 {sent}，跳过 {skipped}，失败 {failed} =====")


def cmd_status(_args) -> None:
    print(f"今日成功投递: {store.today_success_count()} 个")
    print(f"今日已沟通（含待回复）: {store.today_contact_count()} 个")
    rows = store.recent_logs(10)
    if rows:
        print("最近 10 条记录：")
        for r in rows:
            print(f"  {r['ts']} [{r['status']}] {r['job_name']} @ {r['company']} {r['detail']}")


def main() -> None:
    parser = argparse.ArgumentParser(description="BOSS 直聘半自动投递")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("login", help="扫码登录")
    sub.add_parser("list", help="预览筛选后的岗位（不投递）")
    verify_p = sub.add_parser("verify", help="单岗位链路验证")
    verify_p.add_argument("--match", default="", help="按岗位名/公司名子串指定验证岗位")
    verify_p.add_argument("--url", default="", help="直接指定岗位详情页 URL 或 job_id（跳过搜索）")
    run_p = sub.add_parser("run", help="批量投递")
    run_p.add_argument("--limit", type=int, default=0, help="本次运行上限（覆盖每日上限）")
    fu_p = sub.add_parser("followup", help="对已回复的会话补发附件简历")
    fu_p.add_argument("--limit", type=int, default=0, help="本次补发上限（默认 10）")
    sub.add_parser("status", help="查看投递统计")
    args = parser.parse_args()
    {"login": cmd_login, "list": cmd_list, "verify": cmd_verify,
     "run": cmd_run, "followup": cmd_followup, "status": cmd_status}[args.cmd](args)


if __name__ == "__main__":
    # 调试钩子：kill -USR1 <pid> 可打印全部线程 Python 栈，定位卡点（Windows 无此信号）
    faulthandler.enable()
    if hasattr(signal, "SIGUSR1"):
        faulthandler.register(signal.SIGUSR1, all_threads=True)
    main()

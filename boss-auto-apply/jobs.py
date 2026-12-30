"""岗位搜索列表抓取与规则过滤。"""
import re
import time
from urllib.parse import quote

from browser import wait_human_captcha, wait_js

CITY_CODES = {
    "北京": "101010100", "上海": "101020100", "广州": "101280100",
    "深圳": "101280600", "杭州": "101210100", "成都": "101270100",
    "武汉": "101200100", "南京": "101190100", "西安": "101110100",
    "苏州": "101190400", "天津": "101030100", "重庆": "101040100",
    "长沙": "101250100", "郑州": "101180100", "合肥": "101220100",
    "厦门": "101230200", "青岛": "101120200", "济南": "101120100",
    "大连": "101070200", "沈阳": "101070100", "宁波": "101210400",
    "无锡": "101190200", "佛山": "101280800", "东莞": "101281600",
    "珠海": "101280700", "福州": "101230100", "昆明": "101290100",
    "南昌": "101240100", "石家庄": "101090100", "哈尔滨": "101050100",
    "长春": "101060101", "贵阳": "101260100", "南宁": "101300100",
    "太原": "101100100", "兰州": "101160100", "海口": "101310100",
}

CARD_SEL = "li.job-card-box, .job-card-wrapper"

# 在页面内一次性提取所有卡片信息，避免逐个定位的网络往返。
# 选择器依据真实 DOM 取证：职位名 a.job-name、薪资 .job-salary（数字为字体反爬）、
# 公司名 .boss-name、地区 .company-location。
_EXTRACT_JS = """
() => {
  const cards = document.querySelectorAll('li.job-card-box, .job-card-wrapper');
  return Array.from(cards).map((card, i) => {
    const text = (sel) => {
      const el = card.querySelector(sel);
      return el ? el.textContent.trim() : '';
    };
    const a = card.querySelector('a.job-name') || card.querySelector('a[href*="/job_detail/"]');
    const href = a ? a.getAttribute('href') : '';
    const tags = Array.from(card.querySelectorAll('.tag-list li'))
      .map(t => t.textContent.trim());
    return {
      index: i,
      job_name: text('.job-name') || text('.job-title'),
      salary: text('.job-salary') || text('.salary'),
      company: text('.boss-name') || text('.company-name'),
      area: text('.company-location') || text('.job-area'),
      tags: tags,
      href: href,
    };
  });
}
"""


def parse_salary_min_k(salary: str) -> float | None:
    """'15-25K·14薪' -> 15.0；非 K 薪（如元/天）返回 None。"""
    m = re.search(r"(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)K", salary, re.I)
    return float(m.group(1)) if m else None


def fetch_jobs_one_page(tab, query: str, city: str, page_no: int) -> list[dict]:
    city_code = CITY_CODES.get(city, city)  # 也允许直接传城市编码
    url = f"https://www.zhipin.com/web/geek/job?query={quote(query)}&city={city_code}&page={page_no}"
    tab.get(url)
    wait_human_captcha(tab)
    if not wait_js(tab, f"!!document.querySelector('{CARD_SEL}')", timeout=15):
        print(f"  第 {page_no} 页未加载出岗位卡片（可能无结果或需验证）。")
        return []
    tab.wait(1.5)  # 等待懒加载内容稳定
    raw = tab.run_js(f"({_EXTRACT_JS})()", as_expr=True)
    out = []
    for r in raw:
        m = re.search(r"/job_detail/([^.]+)\.html", r["href"] or "")
        if not m:
            continue
        r["job_id"] = m.group(1)
        r["url"] = "https://www.zhipin.com" + r["href"] if r["href"].startswith("/") else r["href"]
        r["page_no"] = page_no
        out.append(r)
    print(f"  第 {page_no} 页抓取到 {len(out)} 个岗位")
    return out


def fetch_jobs(tab, query, city: str, pages: int = 1) -> list[dict]:
    """query 可为单个搜索词或搜索词列表；跨词/跨页按 job_id 去重。"""
    queries = [query] if isinstance(query, str) else list(query)
    jobs: list[dict] = []
    seen = set()
    for q in queries:
        for p in range(1, pages + 1):
            batch = fetch_jobs_one_page(tab, q, city, p)
            if not batch:
                break
            for j in batch:
                if j["job_id"] not in seen:
                    seen.add(j["job_id"])
                    jobs.append(j)
        time.sleep(2)  # 搜索词之间稍作停顿，降低风控压力
    return jobs


def filter_jobs(jobs: list[dict], cfg: dict) -> list[dict]:
    s = cfg["search"]
    min_k = s.get("salary_min_k", 0)
    excl_comp = s.get("exclude_companies", [])
    excl_kw = s.get("exclude_title_keywords", [])
    out, seen = [], set()
    for j in jobs:
        if j["job_id"] in seen:
            continue
        seen.add(j["job_id"])
        if min_k > 0:
            k = parse_salary_min_k(j["salary"])
            if k is None or k < min_k:
                continue
        if any(c in j["company"] for c in excl_comp):
            continue
        if any(kw in j["job_name"] for kw in excl_kw):
            continue
        out.append(j)
    return out

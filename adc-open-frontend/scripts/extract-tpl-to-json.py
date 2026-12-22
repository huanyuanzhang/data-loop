#!/usr/bin/env python3
"""
从 npm tarball 中提取所有 .tpl 文件内容，保存为 JSON 文件。
preload 脚本从 JSON 读取正确的内容，避免 .tpl 文件的透明编码问题。

用法: python3 scripts/extract-tpl-to-json.py
"""
import tarfile
import os
import json

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARBALL_DIR = "/tmp/umi-tpl-fix"
OUTPUT_FILE = os.path.join(PROJECT_ROOT, "scripts", "tpl-templates.json")

PACKAGES = [
    {
        "tarball": os.path.join(TARBALL_DIR, "plugins.tgz"),
        "name": "@umijs/plugins",
    },
    {
        "tarball": os.path.join(TARBALL_DIR, "preset-umi.tgz"),
        "name": "@umijs/preset-umi",
    },
]


def extract_tpl_files():
    """从 tarball 中提取所有 .tpl 文件，以 {filename: content_base64} 形式返回"""
    templates = {}

    for pkg in PACKAGES:
        if not os.path.exists(pkg["tarball"]):
            print(f"跳过: {pkg['tarball']} 不存在")
            continue

        with tarfile.open(pkg["tarball"], "r:gz") as tar:
            for member in tar.getmembers():
                if not member.name.endswith(".tpl"):
                    continue
                if not member.isfile():
                    continue

                f = tar.extractfile(member)
                if f is None:
                    continue
                content = f.read()

                # 获取相对路径 (去掉 package/ 前缀)
                rel_path = member.name
                if rel_path.startswith("package/"):
                    rel_path = rel_path[8:]

                # 用包名 + 相对路径作为 key
                key = f"{pkg['name']}/{rel_path}"
                templates[key] = content.decode("utf-8")
                print(f"  提取: {key} ({len(content)} bytes)")

    return templates


def main():
    print("从 tarball 提取 .tpl 模板内容到 JSON...")
    templates = extract_tpl_files()
    print(f"\n共提取 {len(templates)} 个模板")

    # 写入 JSON 文件
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(templates, f, ensure_ascii=False, indent=2)

    # 验证
    with open(OUTPUT_FILE, "r", encoding="utf-8") as f:
        verify = json.load(f)
        if len(verify) == len(templates):
            print(f"\n完成! JSON 文件: {OUTPUT_FILE}")
            print(f"包含 {len(verify)} 个模板")
        else:
            print(f"\n验证失败! 期望 {len(templates)} 个，实际 {len(verify)} 个")


if __name__ == "__main__":
    main()

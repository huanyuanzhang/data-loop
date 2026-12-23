#!/usr/bin/env python3
"""刷写管线第一性原理重构后的单元测试，覆盖复核清单 6 项问题与向量/互斥契约。"""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import caption_front_wide
import ingest_clip_behavior
import ingest_clip_csv
import ingest_front_wide_day
import mining_pipeline as mp


class TestMiningPipeline(unittest.TestCase):
    # 问题 1：片段 scene 逐键抢救 + 落库门禁拒写空 {}
    def test_clip_scene_salvage_without_weather_key(self):
        broken = (
            '{"caption_zh":"白天城市道路直行跟车。","前方白色轿车匀速行驶。",'
            '"tags":["直行跟车","城市道路"],'
            '"lighting":"白天","road_type":"城市主干道","ego_behavior":"直行跟车"}'
        )
        parsed = ingest_clip_behavior.parse_clip_caption(broken)
        self.assertEqual(parsed["caption_zh"], "白天城市道路直行跟车。前方白色轿车匀速行驶。")
        self.assertEqual(parsed["scene"]["lighting"], "白天")
        self.assertEqual(parsed["scene"]["road_type"], "城市主干道")
        self.assertEqual(parsed["scene"]["ego_behavior"], "直行跟车")
        self.assertNotIn("weather", parsed["scene"])

    def test_clip_scene_salvage_detached_object(self):
        broken = (
            '{"caption_zh":"雨天高速直行。","tags":["雨天","高速"]},'
            '{"weather":"雨","lighting":"白天","road_type":"高速","ego_behavior":"直行跟车"}'
        )
        parsed = ingest_clip_behavior.parse_clip_caption(broken)
        self.assertEqual(parsed["caption_zh"], "雨天高速直行。")
        self.assertEqual(parsed["scene"]["weather"], "雨")
        self.assertEqual(parsed["scene"]["road_type"], "高速")

    def test_clip_scene_empty_rejected_by_gate(self):
        raw = json.dumps({"caption_zh": "晴天城市道路直行。", "tags": ["晴天"], "scene": {}}, ensure_ascii=False)
        with self.assertRaises(ValueError):
            ingest_clip_behavior.parse_clip_caption(raw)

    # 问题 2：统一兼容 60 字符标准编号与 66 字符 _label 编号
    def test_parse_clip_standard_and_label(self):
        v1, s1, e1 = mp.parse_clip("clip_E2507_2808_20260731_20260731203752018_20260731203822018")
        v2, s2, e2 = mp.parse_clip("clip_E2507_2808_20260709_20260709153903000_20260709153933000_label")
        self.assertEqual(v1, "E2507_2808")
        self.assertEqual(v2, "E2507_2808")
        self.assertLess(s1, e1)
        self.assertLess(s2, e2)

    # 问题 3：坏行筛子覆盖双引号与方括号，门禁拦截 JSON 残渣
    def test_bad_caption_sql_covers_quote_and_bracket(self):
        self.assertIn('LIKE \'%%"%%\'', mp.BAD_FRAME_CAPTION_SQL)
        self.assertIn("LIKE '%%[%%'", mp.BAD_FRAME_CAPTION_SQL)
        self.assertEqual(caption_front_wide.BAD_CAPTION, mp.BAD_FRAME_CAPTION_SQL)

    def test_json_residue_blocked_by_gate(self):
        with self.assertRaises(ValueError):
            mp.validate_caption_output('","道路为城市主干道。', [], {}, require_scene=False)
        with self.assertRaises(ValueError):
            mp.validate_caption_output('晴朗路面干燥。["公路","直路"]', [], {}, require_scene=False)

    # 问题 4：帧级标签统一过滤否定词（不再保留「无前车」「无路沿石」「无车道线」）
    def test_frame_tags_filter_negation_consistently(self):
        raw = json.dumps(
            {
                "caption_zh": "阴天城市道路，自车直行。",
                "tags": ["阴天", "无前车", "无路沿石", "无车道线", "没有行人", "未发现施工", "无人机", "无信号灯路口"],
            },
            ensure_ascii=False,
        )
        parsed = caption_front_wide.parse_caption(raw)
        self.assertEqual(parsed["tags"], ["阴天", "无人机", "无信号灯路口"])

    # 问题 5：白名单保护「无人机」「无信号灯」「无保护左转」「无云」，同时仍去掉真正否定分句
    def test_drop_negative_clauses_preserves_safe_terms(self):
        text = (
            "天空晴朗无云，路面干燥，无积水。"
            "前方为无信号灯路口，自车正在进行无保护左转。"
            "右侧上空有一架无人机低空飞行。"
            "前方未发现行人横穿，无施工占道。"
        )
        cleaned = mp.drop_negative_clauses(text)
        self.assertIn("天空晴朗无云", cleaned)
        self.assertIn("路面干燥", cleaned)
        self.assertNotIn("无积水", cleaned)
        self.assertIn("无信号灯路口", cleaned)
        self.assertIn("无保护左转", cleaned)
        self.assertIn("无人机低空飞行", cleaned)
        self.assertNotIn("未发现", cleaned)
        self.assertNotIn("无施工", cleaned)

    # 问题 6：完整 SQL 转义反斜杠与单引号
    def test_sql_quote_escapes_backslash_and_single_quote(self):
        self.assertEqual(mp.sql_quote(r"a\b'c"), r"'a\\b''c'")
        self.assertEqual(mp.sql_array([r"x\y", "a'b"]), r"['x\\y','a''b']")

    # 向量契约：帧文本引导语与后端注册值逐字一致
    def test_frame_text_instruction_matches_backend(self):
        expected = "Retrieve front wide driving camera frames matching this scene description."
        self.assertEqual(mp.FRAME_TEXT_INSTRUCTION, expected)
        self.assertEqual(ingest_front_wide_day.FRAME_TEXT_INSTRUCTION, expected)
        self.assertEqual(caption_front_wide.FRAME_TEXT_INSTRUCTION, expected)

    # 进程互斥锁：同一锁文件不可重入双写
    def test_write_lock_prevents_concurrent_writers(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock_file = Path(tmp) / "test.lock"
            with mp.acquire_write_lock(lock_file):
                with self.assertRaises(RuntimeError):
                    with mp.acquire_write_lock(lock_file):
                        pass

    # 导入兼容性：所有脚本入口都能无错导入
    def test_entrypoints_imported(self):
        self.assertTrue(callable(ingest_clip_csv.main))
        self.assertTrue(callable(ingest_front_wide_day.process_clip))
        self.assertTrue(callable(ingest_clip_behavior.process_clip))
        self.assertTrue(callable(caption_front_wide.rewrite_row))


if __name__ == "__main__":
    unittest.main()

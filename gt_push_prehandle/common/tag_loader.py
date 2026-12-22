"""标签加载器 - 根据 clip_name 匹配标签并生成 tags.json

标签文件格式 (JSON):
{
  "tag": [
    {
      "clip_name": "...",
      "supplier": "...",
      "gt_path": "/mnt/data/bos/bucket/path/...",  # 本地路径, 需转换为 bos:/bucket/path
      ...
    },
    ...
  ]
}

生成的 tags.json 格式与单个 tag 条目相同, 但 gt_path 转换为 BOS 地址。
"""

import json
import logging
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)


def _convert_gt_path_to_bos(gt_path: str) -> str:
    """将本地 gt_path 转换为 BOS 地址
    
    /mnt/data/bos/bucket/path/... -> bos:/bucket/path/...
    """
    if not gt_path:
        return gt_path
    # 移除 /mnt/data/bos/ 前缀
    if gt_path.startswith("/mnt/data/bos/"):
        return "bos:/" + gt_path[len("/mnt/data/bos/"):]
    # 如果已经是 bos:/ 开头, 直接返回
    if gt_path.startswith("bos:/"):
        return gt_path
    # 其他情况, 尝试转换为 bos:/ 格式 (假设路径第一级是 bucket)
    parts = gt_path.strip("/").split("/", 1)
    if len(parts) == 2:
        return f"bos:/{parts[0]}/{parts[1]}"
    return gt_path


class TagLoader:
    """标签加载器 - 加载标签文件并根据 clip_name 查询"""
    
    def __init__(self, tag_file: str):
        """初始化标签加载器
        
        :param tag_file: 标签 JSON 文件路径 (本地路径)
        """
        self.tag_file = tag_file
        self._tags_by_name: dict = {}
        self._load()
    
    def _load(self):
        """加载标签文件, 构建 clip_name -> tag 映射"""
        if not self.tag_file or not Path(self.tag_file).exists():
            logger.warning("标签文件不存在: %s", self.tag_file)
            return
        
        try:
            with open(self.tag_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            
            tags = data.get("tag", [])
            for tag in tags:
                clip_name = tag.get("clip_name", "")
                if clip_name:
                    self._tags_by_name[clip_name] = tag
            
            logger.info("加载标签文件: %s (共 %d 个 clip)", 
                       self.tag_file, len(self._tags_by_name))
        except Exception as e:
            logger.error("加载标签文件失败: %s - %s", self.tag_file, e)
    
    def get_tag(self, clip_name: str) -> Optional[dict]:
        """根据 clip_name 获取标签
        
        :param clip_name: clip 名称
        :return: 标签 dict, 未找到返回 None
        """
        return self._tags_by_name.get(clip_name)
    
    def generate_tags_json(self, clip_name: str, clip_dir: str) -> Optional[str]:
        """为指定 clip 生成 tags.json 文件
        
        :param clip_name: clip 名称
        :param clip_dir: clip 本地目录 (tags.json 写入此目录)
        :return: tags.json 文件路径, 未找到标签返回 None
        """
        tag = self.get_tag(clip_name)
        if not tag:
            logger.warning("[%s] 未找到标签信息", clip_name)
            return None
        
        # 复制标签并转换 gt_path
        tag_copy = tag.copy()
        if "gt_path" in tag_copy:
            tag_copy["gt_path"] = _convert_gt_path_to_bos(tag_copy["gt_path"])
        
        # 写入 tags.json
        tags_file = Path(clip_dir) / "tags.json"
        try:
            with open(tags_file, "w", encoding="utf-8") as f:
                json.dump(tag_copy, f, ensure_ascii=False, indent=2)
            logger.info("[%s] 生成 tags.json: %s", clip_name, tags_file)
            return str(tags_file)
        except Exception as e:
            logger.error("[%s] 生成 tags.json 失败: %s", clip_name, e)
            return None

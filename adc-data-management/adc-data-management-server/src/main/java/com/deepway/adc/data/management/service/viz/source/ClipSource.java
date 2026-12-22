package com.deepway.adc.data.management.service.viz.source;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFrameVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicInfoVO;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.List;

/**
 * Clip 数据源接口
 *
 * <p>两种实现：LocalClipSource（clipRoot 为本地绝对路径）、BosClipSource（bos:/bucket/key）。
 * 向上层提供同一套"逻辑数据集视图"。</p>
 *
 * <p>上层契约：version 一律是版本目录名（不含 clip_standardization/ 前缀）；
 * tarRelPath 默认是相对 version 目录的 payload.tar 路径；若以 viewer/ 开头（存在 viewer 数据集时
 * 相机图片引用），则为相对 clip_root 的 data.tar 路径（不含版本）。frameId 与 index.parquet 的
 * frame_id 列一一对应（即 aligned/index.json 中 channel 的 frame_id）。</p>
 */
public interface ClipSource {

    /** 列出 clip_standardization 下所有版本（latest 置顶由上层排序） */
    List<VersionInfo> listVersions(String clipRoot);

    /** 列出某版本的对齐 profile，含 primary */
    ProfilesResult listProfiles(String clipRoot, String version);

    /**
     * 读取完整数据集索引（标定 + 对齐帧索引，member 引用为精确句柄）；
     * topicChannels 指定需在 frames[].topics 携带句柄的 topic 通道，null = 不收集；
     * overrideCalib 自定义标定（已归一化为标准结构），null = 读 clip 自带标定
     */
    DatasetIndexVO readIndex(String clipRoot, String version, String profile, List<String> topicChannels,
                             JsonNode overrideCalib);

    /** 读取单个 TAR 成员字节（用 frame_id 精确查 offset 后读取） */
    MemberBytes readMemberBytes(String clipRoot, String version, String tarRelPath, String frameId);

    /**
     * 批量读取多个 TAR 成员字节（与 refs 同序，失败项为 null；
     * BOS 实现按 tar 分组 + 分段归并拉取，本地实现逐个读取）
     */
    List<MemberBytes> readMembers(String clipRoot, String version, List<MemberRef> refs);

    /**
     * 列出 clip 所有 topic（parsed/topics/ 下含 data.parquet 的叶子目录）
     *
     * <p>用于快速标注画布资源面板的 Topic Tab 列表。
     * channel 为相对 topics 目录的路径（如 perception/em/obstacles），
     * messageType 取自 parquet 首行的 message_type 字段。
     */
    List<TopicInfoVO> listTopics(String clipRoot, String version);

    /**
     * 按 frameId 读取单帧 topic 的 payload_json
     *
     * <p>从 parsed/topics/{topicPath}/data.parquet 按 frame_id 列查询；
     * 精确匹配优先，找不到时取最近邻行。用于快速标注画布逐帧渲染。
     * 返回 null 表示 topic 不存在或 parquet 为空。
     */
    TopicFrameVO readTopicFrame(String clipRoot, String version, String topicPath, String frameId);
}

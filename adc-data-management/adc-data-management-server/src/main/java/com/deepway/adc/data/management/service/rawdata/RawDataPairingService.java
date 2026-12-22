package com.deepway.adc.data.management.service.rawdata;

import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;

import java.util.List;

/**
 * 主从原始数据配对 Service
 * <p>
 * 负责 bag 类型 master/slave 原始数据的配对、Redis 待配对队列管理、
 * 以及完全配对后触发 clip 切分流水线。
 */
public interface RawDataPairingService {

    /**
     * DB 兜底扫描：扫描未完成配对的 master，回填到 Redis 待配对队列。
     * 仅扫描创建时间在 15 天内的记录，超过的直接丢弃。
     * 使用游标分页处理全部符合条件的记录。
     *
     * @return 回填到 Redis 的 master 数量
     */
    int pairUnpairedMasters();

    /**
     * 主流程：从 Redis 待配对分组中随机抽取分组进行配对。
     * 完全覆盖的 master 从 Redis 移除并触发 clip 流水线，未匹配到 slave 的保留至下轮重试。
     *
     * @param maxGroups 单次最多处理的分组数量
     * @return 完全配对成功的 master 数量
     */
    int pairMastersFromRedis(int maxGroups);

    /**
     * bag master 入库后加入待配对队列（供 RawDataService 调用）。
     *
     * @param master 入库的 master 记录
     */
    void addMasterToPendingPair(RawDataDO master);

    /**
     * bag slave 入库后主动触发同车同日分组的配对检查（供 RawDataService 调用），减少配对延迟。
     * 异步执行，不阻塞入库主流程；若 Redis 中无对应分组则直接跳过。
     *
     * @param vehicleId   车辆ID
     * @param collectDate 采集日期
     */
    void pairGroupOnSlaveArrived(String vehicleId, String collectDate);

    /**
     * 扫描创建时间超过半小时的 ebag master，直接触发 clip 切分流水线（input_path 仅含 master 路径）。
     * 使用游标分页处理全部符合条件的记录。
     *
     * @return 成功触发的数量
     */
    int triggerEbagClip();

    /**
     * 人工重试切clip（页面勾选触发）：仅 clip_failed 状态的 master 允许重试，
     * ebag 直接用 master 路径，bag 按 paired_raw_data_ids 重建 master+slave 输入路径；
     * 触发前 CAS 占位为 clip_triggered 防并发重复触发，触发失败回退为 clip_failed。
     *
     * @param rawDataNos 原始数据编号列表（上限 100）
     * @return 逐条处理明细
     */
    ClipRetryResultRespVO retryClipPipeline(List<String> rawDataNos);
}

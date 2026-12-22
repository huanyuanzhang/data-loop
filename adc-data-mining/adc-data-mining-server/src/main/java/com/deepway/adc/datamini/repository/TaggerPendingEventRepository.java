package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerPendingEventDO;
import com.deepway.adc.datamini.dal.mapper.TaggerPendingEventMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Tagger 待处理事件 Repository（PostgreSQL tagger_pending_event），
 * 未完成本地事件的可靠保存与租约认领，集中封装事件落库、租约认领与状态流转
 * （WAITING / PROCESSING / DONE / QUARANTINED）。
 */
@Repository
public class TaggerPendingEventRepository {

    @Resource
    private TaggerPendingEventMapper taggerPendingEventMapper;

    /**
     * 可靠落库（(topic, consumer_group, message_id) 冲突时幂等忽略）
     */
    public int insertIgnore(TaggerPendingEventDO event) {
        return taggerPendingEventMapper.insertIgnore(event);
    }

    /**
     * 拉取可重处理事件（WAITING 已到重试时间 / PROCESSING 租约过期）
     */
    public List<TaggerPendingEventDO> selectReady(int limit) {
        return taggerPendingEventMapper.selectReady(limit);
    }

    /**
     * 租约认领（CAS：仅可认领态返回 1，0 表示已被并发抢走或状态已流转）
     */
    public int claim(Long id, int leaseSeconds) {
        return taggerPendingEventMapper.claim(id, leaseSeconds);
    }

    /**
     * 标记完成（仅 PROCESSING 可标记）
     */
    public int markDone(Long id) {
        return taggerPendingEventMapper.markDone(id);
    }

    /**
     * 释放回 WAITING：累加重试计数、记录错误并设置下次重试时间（仅 PROCESSING 可释放）
     */
    public int release(Long id, String error, int retryDelaySeconds) {
        return taggerPendingEventMapper.release(id, error, retryDelaySeconds);
    }

    /**
     * 隔离（仅 PROCESSING 可隔离，等待人工研判）
     */
    public int quarantine(Long id, String error) {
        return taggerPendingEventMapper.quarantine(id, error);
    }

    /**
     * 查询被隔离（QUARANTINED）、需人工研判的待处理事件（管理端展示）。
     */
    public List<TaggerPendingEventDO> selectQuarantined(int limit) {
        return taggerPendingEventMapper.selectQuarantined(limit);
    }

    /**
     * 按主键查询（授权重放前读取事件类型以决定窗口刷新语义）
     */
    public TaggerPendingEventDO selectById(Long id) {
        return taggerPendingEventMapper.selectById(id);
    }

    /**
     * 授权重放：将隔离事件重置为 WAITING，交由重处理调度器再次驱动。
     * refreshWindow = false 时不刷新等待窗口起点（重放后即刻满足过期判定）。
     */
    public int replay(Long id, boolean refreshWindow) {
        return taggerPendingEventMapper.replay(id, refreshWindow);
    }
}

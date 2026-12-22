package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerPendingEventDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/** 未完成本地事件的可靠保存与租约认领。 */
@Mapper
public interface TaggerPendingEventMapper {

    int insertIgnore(TaggerPendingEventDO event);

    List<TaggerPendingEventDO> selectReady(@Param("limit") int limit);

    int claim(@Param("id") Long id, @Param("leaseSeconds") int leaseSeconds);

    int markDone(@Param("id") Long id);

    int release(@Param("id") Long id, @Param("error") String error,
                @Param("retryDelaySeconds") int retryDelaySeconds);

    int quarantine(@Param("id") Long id, @Param("error") String error);

    /** 查询被隔离（QUARANTINED）、需人工研判的待处理事件（管理端展示）。 */
    List<TaggerPendingEventDO> selectQuarantined(@Param("limit") int limit);

    TaggerPendingEventDO selectById(@Param("id") Long id);

    /**
     * 授权重放：将隔离事件重置为 WAITING，交由重处理调度器再次驱动。
     * refreshWindow 控制是否刷新等待窗口起点（first_received_at = NOW()）。
     */
    int replay(@Param("id") Long id, @Param("refreshWindow") boolean refreshWindow);
}

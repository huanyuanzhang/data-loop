package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerCoverageStatDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 覆盖率快照 Mapper（PostgreSQL tagger_coverage_stat，设计文档 §4.4 / §4.8，D-02）
 * <p>
 * T+1 完整快照仅供展示，不参与在线发起判定；仅消费已完整发布的不可变批次（complete_flag）。
 * 统计单位为 (clip_no, tagger_id) 需求，缺口 G = M + S = N − C，不取当前应用 gap 数。
 */
@Mapper
public interface TaggerCoverageStatMapper {

    /**
     * 快照导入：UK(snapshot_id, tagger_id, source_type, target_version) 冲突则覆盖同口径指标
     * （同快照可重复导入幂等，D-02 / §4.8）。
     */
    int upsert(TaggerCoverageStatDO stat);

    /**
     * 某 Tagger 最新一批已完整发布快照（供展示，按 generated_at 倒序）
     */
    List<TaggerCoverageStatDO> selectLatestByTaggerId(@Param("taggerId") Long taggerId);

    /**
     * 按快照标识取整批快照（同口径可比对）
     */
    List<TaggerCoverageStatDO> selectBySnapshotId(@Param("snapshotId") String snapshotId);
}

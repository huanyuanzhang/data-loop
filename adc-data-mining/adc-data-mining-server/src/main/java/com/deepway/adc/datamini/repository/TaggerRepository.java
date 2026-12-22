package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.mapper.TaggerMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collections;
import java.util.List;

/**
 * Tagger 注册表 Repository（PostgreSQL tagger，设计文档 §4.2），
 * 集中封装 Tagger 基础信息写入、状态机切换、生效版本联动、流水线绑定与分页查询。
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET updated_at = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP）。
 */
@Repository
public class TaggerRepository {

    @Resource
    private TaggerMapper taggerMapper;

    /**
     * 插入 tagger（status=OFFLINE 由 service 置好）
     */
    public int insert(TaggerDO tagger) {
        return taggerMapper.insert(tagger);
    }

    /**
     * 按主键查询
     */
    public TaggerDO selectById(Long id) {
        return taggerMapper.selectById(id);
    }

    /**
     * 按主键批量查询
     */
    public List<TaggerDO> selectByIds(List<Long> ids) {
        return taggerMapper.selectByIds(ids);
    }

    /**
     * 按业务唯一码查询（tagger_code 唯一性校验）
     */
    public TaggerDO selectByCode(String taggerCode) {
        return taggerMapper.selectByCode(taggerCode);
    }

    /**
     * 按业务唯一码批量查询（回调到达记录按 tagger_code 批量定位，避免逐条查库）
     */
    public List<TaggerDO> selectByCodes(List<String> taggerCodes) {
        return taggerMapper.selectByCodes(taggerCodes);
    }

    /**
     * 更新基础信息（taggerName / owner / description）
     */
    public int updateBase(Long id, String taggerName, String owner, String description, String updatedBy) {
        return taggerMapper.updateBase(id, taggerName, owner, description, updatedBy);
    }

    /**
     * 上线 / 下线状态切换（OFFLINE ⇄ ONLINE）
     */
    public int updateStatus(Long id, String status, String updatedBy) {
        return taggerMapper.updateStatus(id, status, updatedBy);
    }

    /**
     * 版本激活联动：更新当前生效版本（version_id / version_no）
     */
    public int updateActiveVersion(Long id, Long versionId, String versionNo, String updatedBy) {
        return taggerMapper.updateActiveVersion(id, versionId, versionNo, updatedBy);
    }

    /**
     * 绑定/改绑/解绑流水线（pipelineId 传 null 表示解绑）
     */
    public int updatePipeline(Long id, String pipelineId, String updatedBy) {
        return taggerMapper.updatePipeline(id, pipelineId, updatedBy);
    }

    /**
     * 按状态查询（Requirement 判定引擎取 ONLINE tagger，§3.6 Step 1）
     */
    public List<TaggerDO> selectByStatus(String status) {
        return taggerMapper.selectByStatus(status);
    }

    /**
     * 分页列表（G1 Tagger 列表页）
     *
     * @param taggerCodes 标签反查命中的 tagger_code 白名单；null 表示不按标签过滤，
     *                    空列表表示「命中 0 家」，直接返回空页不发起查询
     */
    public List<TaggerDO> selectPage(String keyword, List<String> statuses, List<String> taggerCodes, int limit, int offset) {
        if (taggerCodes != null && taggerCodes.isEmpty()) {
            return Collections.emptyList();
        }
        return taggerMapper.selectPage(keyword, statuses, taggerCodes, limit, offset);
    }

    /**
     * 分页总数（G1），过滤口径与 {@link #selectPage} 完全一致
     */
    public long selectPageCount(String keyword, List<String> statuses, List<String> taggerCodes) {
        if (taggerCodes != null && taggerCodes.isEmpty()) {
            return 0L;
        }
        return taggerMapper.selectPageCount(keyword, statuses, taggerCodes);
    }
}

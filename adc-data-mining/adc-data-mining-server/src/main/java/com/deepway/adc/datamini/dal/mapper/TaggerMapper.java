package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * Tagger 注册表 Mapper（PostgreSQL tagger，设计文档 §4.2）
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET updated_at = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP）。
 */
@Mapper
public interface TaggerMapper {

    /**
     * 插入 tagger（status=OFFLINE 由 service 置好）
     */
    int insert(TaggerDO tagger);

    /**
     * 按主键查询
     */
    TaggerDO selectById(@Param("id") Long id);

    /**
     * 按主键批量查询
     */
    List<TaggerDO> selectByIds(@Param("ids") List<Long> ids);

    /**
     * 按业务唯一码查询（tagger_code 唯一性校验）
     */
    TaggerDO selectByCode(@Param("taggerCode") String taggerCode);

    /**
     * 按业务唯一码批量查询（回调到达记录按 tagger_code 批量定位，避免逐条查库）
     */
    List<TaggerDO> selectByCodes(@Param("taggerCodes") List<String> taggerCodes);

    /**
     * 更新基础信息（taggerName / owner / description）
     */
    int updateBase(@Param("id") Long id,
                   @Param("taggerName") String taggerName,
                   @Param("owner") String owner,
                   @Param("description") String description,
                   @Param("updatedBy") String updatedBy);

    /**
     * 上线 / 下线状态切换（OFFLINE ⇄ ONLINE）
     */
    int updateStatus(@Param("id") Long id,
                     @Param("status") String status,
                     @Param("updatedBy") String updatedBy);

    /**
     * 版本激活联动：更新当前生效版本（version_id / version_no）
     */
    int updateActiveVersion(@Param("id") Long id,
                            @Param("versionId") Long versionId,
                            @Param("versionNo") String versionNo,
                            @Param("updatedBy") String updatedBy);

    /**
     * 绑定/改绑/解绑流水线（pipelineId 传 null 表示解绑）
     */
    int updatePipeline(@Param("id") Long id,
                       @Param("pipelineId") String pipelineId,
                       @Param("updatedBy") String updatedBy);

    /**
     * 按状态查询（Requirement 判定引擎取 ONLINE tagger，§3.6 Step 1）
     */
    List<TaggerDO> selectByStatus(@Param("status") String status);

    /**
     * 分页列表（G1 Tagger 列表页）
     *
     * @param taggerCodes 标签反查命中的 tagger_code 白名单；null 表示不按标签过滤，
     *                    空列表由 Repository 直接短路为「命中 0 家」，不会进 SQL 拼成 IN ()
     */
    List<TaggerDO> selectPage(@Param("keyword") String keyword,
                              @Param("statuses") List<String> statuses,
                              @Param("taggerCodes") List<String> taggerCodes,
                              @Param("limit") int limit,
                              @Param("offset") int offset);

    /**
     * 分页总数（G1）
     */
    long selectPageCount(@Param("keyword") String keyword,
                         @Param("statuses") List<String> statuses,
                         @Param("taggerCodes") List<String> taggerCodes);
}

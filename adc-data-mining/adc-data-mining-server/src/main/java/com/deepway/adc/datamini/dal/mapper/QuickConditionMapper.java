package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.QuickConditionDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 快捷查询条件表 Mapper（PostgreSQL mining_quick_condition）
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET update_time = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP）。
 */
@Mapper
public interface QuickConditionMapper {

    /**
     * 插入快捷条件，回填自增主键
     */
    int insert(QuickConditionDO condition);

    /**
     * 列表查询：当前用户的全部 + 所有人共享的，按更新时间倒序（id 兜底同秒排序）
     */
    List<QuickConditionDO> selectVisible(@Param("userId") Long userId);

    /**
     * 按主键查询（仅未删除行）
     */
    QuickConditionDO selectById(@Param("id") Long id);

    /**
     * 软删除：置 deleted=1 并记录操作人；影响行数 0 表示已被并发删除
     */
    int logicalDeleteById(@Param("id") Long id, @Param("updaterUserId") Long updaterUserId);
}
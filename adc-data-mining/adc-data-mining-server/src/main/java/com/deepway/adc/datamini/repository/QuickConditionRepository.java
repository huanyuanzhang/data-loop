package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.QuickConditionDO;
import com.deepway.adc.datamini.dal.mapper.QuickConditionMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 快捷查询条件 Repository。
 * <p>
 * PostgreSQL 无 ON UPDATE CURRENT_TIMESTAMP，所有更新语句在 XML 中显式 SET update_time = NOW()。
 */
@Repository
public class QuickConditionRepository {

    @Resource
    private QuickConditionMapper quickConditionMapper;

    /** 新建快捷条件，回填自增主键。 */
    public int insert(QuickConditionDO condition) {
        return quickConditionMapper.insert(condition);
    }

    /** 列表查询：当前用户的全部 + 所有人共享的，按更新时间倒序。 */
    public List<QuickConditionDO> selectVisible(Long userId) {
        return quickConditionMapper.selectVisible(userId);
    }

    /** 按主键查询（仅未删除行）。 */
    public QuickConditionDO selectById(Long id) {
        return quickConditionMapper.selectById(id);
    }

    /** 软删除并记录操作人；影响行数 0 表示已被并发删除。 */
    public int logicalDeleteById(Long id, Long updaterUserId) {
        return quickConditionMapper.logicalDeleteById(id, updaterUserId);
    }
}
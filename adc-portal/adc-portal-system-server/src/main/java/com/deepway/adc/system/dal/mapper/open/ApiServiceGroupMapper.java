package com.deepway.adc.system.dal.mapper.open;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.system.dal.dataobject.open.ApiServiceGroupDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ApiServiceGroupMapper extends BaseMapper<ApiServiceGroupDO> {

    /***
     * @param updater 更新人，手写 SQL 绕过框架自动填充，须由调用方传入；为 null 时不更新该列
     * @return 影响行数，0 表示无历史关联，需要新增
     */
    int revive(@Param("apiId") Long apiId, @Param("groupId") Long groupId,
               @Param("updater") String updater);

}

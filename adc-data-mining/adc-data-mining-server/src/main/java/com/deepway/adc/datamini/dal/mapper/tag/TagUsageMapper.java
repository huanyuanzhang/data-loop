package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.tag.TagUsageDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 标签使用登记 Mapper，SQL 见 mapper/pg/TagUsageMapper.xml。
 */
@Mapper
public interface TagUsageMapper extends BaseMapper<TagUsageDO> {

    /** 幂等登记一批使用行，命中唯一键的直接跳过。 */
    int upsertBatch(@Param("tagUsageList") List<TagUsageDO> tagUsageList);

    /** 返回入参里确实产生过打标结果的标签编码，标签级和目录级校验共用。 */
    List<String> selectUsedTagCodeList(@Param("tagCodeList") List<String> tagCodeList);

    /** 返回入参里确实被打过标的选项值，值级校验用。 */
    List<String> selectUsedTagValueList(@Param("tagCode") String tagCode, @Param("tagValueList") List<String> tagValueList);

    /** 全量加载登记行，供内存名单在启动时重建。 */
    List<TagUsageDO> selectAllUsage();
}

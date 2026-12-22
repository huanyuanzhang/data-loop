package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 当前发布标签目录 Mapper。
 */
@Mapper
public interface TagCategoryMapper extends BaseMapper<TagCategoryDO> {

    /** 按业务编码物理删除不再属于当前上线版本的目录，SQL 见 mapper/pg/TagCategoryMapper.xml。 */
    int deleteByCodeListPhysically(@Param("tagCategoryCodeList") List<String> tagCategoryCodeList);
}

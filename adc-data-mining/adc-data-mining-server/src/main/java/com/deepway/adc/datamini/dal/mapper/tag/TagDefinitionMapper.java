package com.deepway.adc.datamini.dal.mapper.tag;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 当前发布标签定义 Mapper。
 */
@Mapper
public interface TagDefinitionMapper extends BaseMapper<TagDefinitionDO> {

    /** 按业务编码物理删除不再属于当前上线版本的标签，SQL 见 mapper/pg/TagDefinitionMapper.xml。 */
    int deleteByCodeListPhysically(@Param("tagDefinitionCodeList") List<String> tagDefinitionCodeList);

    /**
     * 按目录物化路径展开该目录及其全部子孙目录下的标签编码，SQL 见 mapper/pg/TagDefinitionMapper.xml。
     *
     * <p>复用标签结果分页里已上线的 category_path 前缀匹配口径，供跨服务按目录筛选打标记录使用。</p>
     */
    List<String> selectTagCodesByCategoryPath(@Param("categoryPath") String categoryPath);
}

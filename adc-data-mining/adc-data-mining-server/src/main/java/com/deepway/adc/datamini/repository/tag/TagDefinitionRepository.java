package com.deepway.adc.datamini.repository.tag;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagDefinitionMapper;
import com.deepway.adc.datamini.repository.query.tag.TagDefinitionPageQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * 当前发布标签定义 Repository，集中封装标签查询条件和持久化操作。
 */
@Repository
public class TagDefinitionRepository {

    private static final int PHYSICAL_DELETE_BATCH_SIZE = 500;
    private static final int QUERY_BATCH_SIZE = 500;

    @Resource
    private TagDefinitionMapper tagDefinitionMapper;

    /** 按稳定业务编码查询当前发布标签，草稿标签不能通过本方法用于打标。 */
    public TagDefinitionDO selectByCode(String tagDefinitionCode) {
        LambdaQueryWrapper<TagDefinitionDO> tagDefinitionQueryWrapper = new LambdaQueryWrapperX<TagDefinitionDO>()
                .eq(TagDefinitionDO::getTagCode, tagDefinitionCode);
        return tagDefinitionMapper.selectOne(tagDefinitionQueryWrapper);
    }

    /** 批量查询当前发布标签定义，用于分页结果补充标签展示属性。 */
    public List<TagDefinitionDO> selectByTagDefinitionCodes(Collection<String> tagDefinitionCodeCollection) {
        if (tagDefinitionCodeCollection == null || tagDefinitionCodeCollection.isEmpty()) {
            return List.of();
        }
        List<String> tagDefinitionCodeList = tagDefinitionCodeCollection.stream().distinct().toList();
        List<TagDefinitionDO> tagDefinitionList = new ArrayList<>();
        for (int startIndex = 0; startIndex < tagDefinitionCodeList.size(); startIndex += QUERY_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + QUERY_BATCH_SIZE, tagDefinitionCodeList.size());
            LambdaQueryWrapper<TagDefinitionDO> tagDefinitionQueryWrapper = new LambdaQueryWrapperX<TagDefinitionDO>()
                    .in(TagDefinitionDO::getTagCode, tagDefinitionCodeList.subList(startIndex, endIndex));
            tagDefinitionList.addAll(tagDefinitionMapper.selectList(tagDefinitionQueryWrapper));
        }
        return tagDefinitionList;
    }

    /** 加载完整发布标签，仅在从发布表构建版本基线时使用。 */
    public List<TagDefinitionDO> selectAll() {
        LambdaQueryWrapper<TagDefinitionDO> tagDefinitionQueryWrapper = new LambdaQueryWrapperX<TagDefinitionDO>()
                .orderByAsc(TagDefinitionDO::getId);
        return tagDefinitionMapper.selectList(tagDefinitionQueryWrapper);
    }

    /**
     * 按目录物化路径展开该目录及全部子孙目录下的标签编码，供跨服务按目录筛选打标记录使用。
     *
     * <p>路径为空直接返回空集合，不发起无意义查询。</p>
     */
    public List<String> selectTagCodesByCategoryPath(String categoryPath) {
        if (categoryPath == null || categoryPath.isBlank()) {
            return List.of();
        }
        return tagDefinitionMapper.selectTagCodesByCategoryPath(categoryPath);
    }

    /** 分页查询一个发布目录直接挂载的标签，关键字同时匹配编码和名称。 */
    public PageResult<TagDefinitionDO> selectPage(TagDefinitionPageQuery tagDefinitionPageQuery) {
        Page<TagDefinitionDO> tagDefinitionPage = MyBatisUtils.buildPage(tagDefinitionPageQuery);
        tagDefinitionMapper.selectPage(tagDefinitionPage, tagDefinitionPageQuery.toWrapper());
        return new PageResult<>(tagDefinitionPage.getRecords(), tagDefinitionPage.getTotal());
    }

    /** 发布时写入当前上线标签投影。 */
    public void insert(TagDefinitionDO tagDefinition) {
        tagDefinitionMapper.insert(tagDefinition);
    }

    /** 批量写入新增上线标签，首次发布也复用本方法。 */
    public void insertBatch(List<TagDefinitionDO> tagDefinitionList) {
        if (!tagDefinitionList.isEmpty()) {
            tagDefinitionMapper.insert(tagDefinitionList);
        }
    }

    /** 按稳定业务编码更新标签并返回实际影响行数。 */
    public int updateByCode(TagDefinitionDO tagDefinition) {
        LambdaQueryWrapper<TagDefinitionDO> tagDefinitionQueryWrapper = new LambdaQueryWrapperX<TagDefinitionDO>()
                .eq(TagDefinitionDO::getTagCode, tagDefinition.getTagCode());
        return tagDefinitionMapper.update(tagDefinition, tagDefinitionQueryWrapper);
    }

    /** 分批物理删除标签，避免大型版本差异生成过长的 IN 条件。 */
    public int deleteByCodesPhysically(List<String> tagDefinitionCodeList) {
        int deletedTagDefinitionCount = 0;
        for (int startIndex = 0; startIndex < tagDefinitionCodeList.size();
             startIndex += PHYSICAL_DELETE_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + PHYSICAL_DELETE_BATCH_SIZE, tagDefinitionCodeList.size());
            deletedTagDefinitionCount += tagDefinitionMapper.deleteByCodeListPhysically(
                    tagDefinitionCodeList.subList(startIndex, endIndex));
        }
        return deletedTagDefinitionCount;
    }

}

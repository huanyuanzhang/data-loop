package com.deepway.adc.datamini.repository.tag;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagCategoryMapper;
import com.deepway.adc.datamini.repository.query.tag.TagCategoryPageQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * 当前发布标签目录 Repository，集中封装目录查询条件和持久化操作。
 */
@Repository
public class TagCategoryRepository {

    private static final int PHYSICAL_DELETE_BATCH_SIZE = 500;
    private static final int QUERY_BATCH_SIZE = 500;

    @Resource
    private TagCategoryMapper tagCategoryMapper;

    /** 按稳定业务编码查询当前发布目录。 */
    public TagCategoryDO selectByCode(String tagCategoryCode) {
        LambdaQueryWrapper<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<TagCategoryDO>()
                .eq(TagCategoryDO::getCategoryCode, tagCategoryCode);
        return tagCategoryMapper.selectOne(tagCategoryQueryWrapper);
    }

    /** 批量按稳定业务编码查询当前发布目录，用于标签路径回填目录名称。 */
    public List<TagCategoryDO> selectByCategoryCodes(Collection<String> tagCategoryCodeCollection) {
        if (tagCategoryCodeCollection == null || tagCategoryCodeCollection.isEmpty()) {
            return List.of();
        }
        List<String> tagCategoryCodeList = tagCategoryCodeCollection.stream().distinct().toList();
        List<TagCategoryDO> tagCategoryList = new ArrayList<>();
        for (int startIndex = 0; startIndex < tagCategoryCodeList.size(); startIndex += QUERY_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + QUERY_BATCH_SIZE, tagCategoryCodeList.size());
            LambdaQueryWrapper<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<TagCategoryDO>()
                    .in(TagCategoryDO::getCategoryCode, tagCategoryCodeList.subList(startIndex, endIndex));
            tagCategoryList.addAll(tagCategoryMapper.selectList(tagCategoryQueryWrapper));
        }
        return tagCategoryList;
    }

    /** 加载完整发布目录，仅在构建版本基线时使用。 */
    public List<TagCategoryDO> selectAll() {
        LambdaQueryWrapper<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<TagCategoryDO>()
                .orderByAsc(TagCategoryDO::getLevel)
                .orderByAsc(TagCategoryDO::getSortOrder)
                .orderByAsc(TagCategoryDO::getId);
        return tagCategoryMapper.selectList(tagCategoryQueryWrapper);
    }

    /**
     * 分页加载直接子目录；传关键字时改为全树匹配目录编码或名称，供目录搜索使用。
     */
    public PageResult<TagCategoryDO> selectPage(TagCategoryPageQuery tagCategoryPageQuery) {
        Page<TagCategoryDO> tagCategoryPage = MyBatisUtils.buildPage(tagCategoryPageQuery);
        tagCategoryMapper.selectPage(tagCategoryPage, tagCategoryPageQuery.toWrapper());
        return new PageResult<>(tagCategoryPage.getRecords(), tagCategoryPage.getTotal());
    }

    /**
     * 只聚合存在子目录的父编号，用于计算 hasChildren，不读取无须返回的子目录实体。
     */
    public List<String> selectExistingParentCodeList(List<String> parentTagCategoryCodeList) {
        if (parentTagCategoryCodeList.isEmpty()) {
            return List.of();
        }
        LambdaQueryWrapper<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<TagCategoryDO>()
                .select(TagCategoryDO::getParentCategoryCode)
                .in(TagCategoryDO::getParentCategoryCode, parentTagCategoryCodeList)
                .groupBy(TagCategoryDO::getParentCategoryCode);
        return tagCategoryMapper.selectObjs(tagCategoryQueryWrapper).stream()
                .map(String::valueOf).toList();
    }

    /** 发布时写入当前上线目录投影。 */
    public void insert(TagCategoryDO tagCategory) {
        tagCategoryMapper.insert(tagCategory);
    }

    /** 按稳定业务编码更新目录并返回实际影响行数。 */
    public int updateByCode(TagCategoryDO tagCategory) {
        LambdaQueryWrapper<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<TagCategoryDO>()
                .eq(TagCategoryDO::getCategoryCode, tagCategory.getCategoryCode());
        return tagCategoryMapper.update(tagCategory, tagCategoryQueryWrapper);
    }

    /** 分批物理删除目录，避免大型版本差异生成过长的 IN 条件。 */
    public int deleteByCodesPhysically(List<String> tagCategoryCodeList) {
        int deletedTagCategoryCount = 0;
        for (int startIndex = 0; startIndex < tagCategoryCodeList.size();
             startIndex += PHYSICAL_DELETE_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + PHYSICAL_DELETE_BATCH_SIZE, tagCategoryCodeList.size());
            deletedTagCategoryCount += tagCategoryMapper.deleteByCodeListPhysically(
                    tagCategoryCodeList.subList(startIndex, endIndex));
        }
        return deletedTagCategoryCount;
    }

}

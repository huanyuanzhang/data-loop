package com.deepway.adc.datamini.repository.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.framework.util.SqlRenderer;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import jakarta.annotation.Resource;
import org.apache.ibatis.binding.MapperMethod;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Repository;

import java.util.LinkedHashMap;
import java.util.List;

/** 标签检索 Repository，分别提供 FRAME 与 COMBINE 视图的执行入口。 */
@Repository
public class TagSearchRepository {

    private static final String STATEMENT_PREFIX = TagSearchMapper.class.getName() + ".";

    @Resource
    private TagSearchMapper tagSearchMapper;
    @Resource(name = "selectDBSqlSessionFactory")
    private SqlSessionFactory selectDbSqlSessionFactory;

    /** 统一宽表检索，单次查询满足 EGO / TARGET / FRAME 三种范围。 */
    public List<TagClipRow> tagSearchClipUnified(TagSearchQuery tagSearchQuery) {
        return tagSearchMapper.tagSearchClipUnified(tagSearchQuery);
    }

    /** 统一宽表计数，与 tagSearchClipUnified 同条件但不含游标与分页。 */
    public long tagSearchCountUnified(TagSearchQuery tagSearchQuery) {
        return tagSearchMapper.tagSearchCountUnified(tagSearchQuery);
    }

    public List<TagClipRow> tagSearchClipCombine(TagSearchQuery tagSearchQuery) {
        return tagSearchMapper.tagSearchClipCombine(tagSearchQuery);
    }

    public long tagSearchCountCombine(TagSearchQuery tagSearchQuery) {
        return tagSearchMapper.tagSearchCountCombine(tagSearchQuery);
    }

    /** COMBINE 命中首尾帧聚合：本页 clipIds 一次批量查询，按 clip_id + target_id 聚合行返回。 */
    public List<LinkedHashMap<String, Object>> tagFrameRangeCombine(TagFrameRangeQuery query) {
        return tagSearchMapper.tagFrameRangeCombine(query);
    }

    /** 渲染 tagSearchClipUnified 实际执行的 SQL（参数已内联，仅供展示） */
    public String renderTagSearchClipUnifiedSql(TagSearchQuery tagSearchQuery) {
        return renderSql("tagSearchClipUnified", tagSearchQuery);
    }

    /** 渲染 tagSearchClipCombine 实际执行的 SQL（参数已内联，仅供展示） */
    public String renderTagSearchClipCombineSql(TagSearchQuery tagSearchQuery) {
        return renderSql("tagSearchClipCombine", tagSearchQuery);
    }

    /** 参数对象与 Mapper 方法 {@code @Param("query")} 调用时 MyBatis 构造的 ParamMap 保持一致 */
    private String renderSql(String methodName, TagSearchQuery tagSearchQuery) {
        MapperMethod.ParamMap<Object> param = new MapperMethod.ParamMap<>();
        param.put("query", tagSearchQuery);
        param.put("param1", tagSearchQuery);
        return SqlRenderer.render(selectDbSqlSessionFactory.getConfiguration(), STATEMENT_PREFIX + methodName, param);
    }

}

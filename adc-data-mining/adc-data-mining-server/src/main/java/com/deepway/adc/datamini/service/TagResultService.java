package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.tag.TagResultPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSourceSimpleRespVO;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 实体标签结果 Service。
 *
 * <p>创建和修改结果时，仅允许使用当前发布且启用的标签定义。</p>
 */
public interface TagResultService {

    /** 批量创建实体标签结果。 */
    void createResults(List<TagResultSaveReqVO> tagResultSaveReqVOList);

    /**
     * 按实体身份删除指定来源的标签结果，返回删除行数。
     * 用于 CLIP 重新匹配「先删该 CLIP 旧 DC_MANUAL 结果再写」，以 entity_type + entity_id + source 限定责任边界。
     */
    int deleteByEntity(String entityType, String entityId, String source);

    /** 按实体身份和创建时间分区范围查询标签结果；resultSources 非空时只返回这些结果来源的行。 */
    List<TagResultRespVO> listByEntity(String entityType, String entityId, String source,
                                       List<String> resultSources,
                                       LocalDateTime createTimeStart, LocalDateTime createTimeEnd);

    /** 游标翻页查询实体标签结果，只返回上一页/下一页所需的数据与游标，不返回总数。 */
    TagResultPageRespVO getResultPage(TagResultPageReqVO tagResultPageReqVO);

    /** 列出全部合法的标签结果来源，供前端渲染结果检索的来源下拉条件。 */
    List<TagResultSourceSimpleRespVO> listResultSources();
}

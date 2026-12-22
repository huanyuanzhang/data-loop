package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.tag.TagDefinitionSaveReqVO;

/**
 * 标签定义 Service。
 *
 * <p>标签定义的新增、修改和删除均作用于标签树草稿快照。</p>
 */
public interface TagDefinitionService {

    /** 新增或修改草稿中的标签定义。 */
    String saveDefinition(TagDefinitionSaveReqVO tagDefinitionSaveReqVO);

    /** 从草稿中删除标签。 */
    void deleteDefinition(String tagDefinitionCode);

}

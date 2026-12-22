package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.tag.TagCategorySaveReqVO;

/**
 * 标签目录 Service。
 *
 * <p>写操作只修改标签树草稿快照，不直接写入当前发布目录表。</p>
 */
public interface TagCategoryService {

    /** 新增或修改草稿中的目录。 */
    String saveCategory(TagCategorySaveReqVO tagCategorySaveReqVO);

    /** 修改草稿目录的启用状态。 */
    void changeStatus(String tagCategoryCode, Integer tagCategoryStatus);

    /** 删除草稿中的空目录。 */
    void deleteCategory(String tagCategoryCode);

}

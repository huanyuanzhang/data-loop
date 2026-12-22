package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;

/**
 * 版本表 {@code diff_data} 的持久化结构。
 */
@Data
public class TagTreeDraftDiffDTO {

    /** 草稿相对自身基线快照的净变更，仅供服务端物化草稿。 */
    private TagTreeWorkingPatchDTO workingPatch;
    /** 当前版本相对当前上线版本的冻结差异，供审核展示和增量发布共同使用。 */
    private TagTreePublishedDiffDTO publishedDiff;
}

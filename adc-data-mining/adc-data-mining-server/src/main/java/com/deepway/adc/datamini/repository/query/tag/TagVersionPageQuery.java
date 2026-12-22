package com.deepway.adc.datamini.repository.query.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层标签树版本分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagVersionPageQuery extends PageParam {

    private String tagTreeVersionCode;
    private String tagTreeVersionName;
    private Integer tagTreeVersionStatus;
    private Integer tagTreeVersionActiveStatus;

    /** 版本分页条件：编码和名称模糊匹配，状态与上线标识精确匹配。 */
    public LambdaQueryWrapperX<TagTreeVersionDO> toWrapper() {
        LambdaQueryWrapperX<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<>();
        tagTreeVersionQueryWrapper.likeIfPresent(TagTreeVersionDO::getVersionCode, tagTreeVersionCode);
        tagTreeVersionQueryWrapper.likeIfPresent(TagTreeVersionDO::getVersionName, tagTreeVersionName);
        tagTreeVersionQueryWrapper.eqIfPresent(TagTreeVersionDO::getStatus, tagTreeVersionStatus);
        tagTreeVersionQueryWrapper.eqIfPresent(TagTreeVersionDO::getIsActive, tagTreeVersionActiveStatus);
        tagTreeVersionQueryWrapper.orderByDesc(TagTreeVersionDO::getId);
        return tagTreeVersionQueryWrapper;
    }
}

package com.deepway.adc.data.collection.repository.query.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 人员访问码分页查询条件：打标人员模糊、状态精确。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagAccessCodeQuery extends PageParam {

    /** 打标人员姓名，模糊。 */
    private String tagger;
    /** 码状态，精确。 */
    private Integer codeStatus;

    public LambdaQueryWrapperX<TagAccessCodeDO> toWrapper() {
        LambdaQueryWrapperX<TagAccessCodeDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.likeIfPresent(TagAccessCodeDO::getTagger, tagger);
        wrapper.eqIfPresent(TagAccessCodeDO::getCodeStatus, codeStatus);
        wrapper.orderByDesc(TagAccessCodeDO::getId);
        return wrapper;
    }
}

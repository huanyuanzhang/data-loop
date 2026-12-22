package com.deepway.adc.datamini.service.dto.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import lombok.Data;

import java.util.List;

/**
 * Tagger 详情聚合对象（G2 详情页：基础信息（含绑定流水线）+ 版本历史 + 适用范围）
 */
@Data
public class TaggerDetailBO {

    /** tagger 基础信息 */
    private TaggerDO tagger;

    /** 版本历史（登记时间倒序） */
    private List<TaggerVersionDO> versions;

    /** 适用范围规则 */
    private List<TaggerScopeDO> scopes;
}

package com.deepway.adc.data.collection.service.dto.tagging;

import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 写入 infra_tag_result.source_ext 的匹配溯源结构（技术方案 3.3 / 5.9）。
 *
 * <p>一行结果 = 一个合并后的覆盖段。这里记录段边界、覆盖时长、覆盖率、主贡献记录与
 * 全部贡献记录，让下游能还原「这条 CLIP 标签是怎么算出来的」。序列化后作为 JSON 文本落库。</p>
 */
@Data
public class TagResultSourceExtDTO implements Serializable {

    /** 主贡献记录ID：段内重叠最长者，并列取 id 最小；同时作为 infra_tag_result.source_id。 */
    private Long primaryRecordId;
    /** 结果段开始毫秒（左闭）。 */
    private Long resultStartTime;
    /** 结果段结束毫秒（右开）。 */
    private Long resultEndTime;
    /** 结果段覆盖毫秒数 = resultEndTime - resultStartTime，段内已合并去重不重复计。 */
    private Long totalOverlapMs;
    /** 覆盖率 = totalOverlapMs / CLIP 时长，保留 4 位小数。 */
    private Double coverageRatio;
    /** 匹配触发类型，见 TagMatchTriggerEnum。 */
    private String matchTrigger;
    /** 人工重匹配原因，仅 MANUAL_REMATCH 触发时写入。 */
    private String rematchReason;
    /** 段内全部贡献记录，按开始时间升序。 */
    private List<TagResultSourceRecordDTO> records;
}

package com.deepway.adc.data.collection.dal.dataobject.tagging;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.time.LocalDate;

/**
 * CLIP 台账 DO，对应 {@code dc_tag_clip}。
 *
 * <p>消息订阅落库，只存元数据不存录像本体；clip_id 唯一索引即消费幂等键，
 * 同时作为 infra_tag_result.entity_id。</p>
 */
@TableName(value = "dc_tag_clip", autoResultMap = true)
@KeySequence("dc_tag_clip_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagClipDO extends BaseDO {

    /** 台账ID，由 dc_tag_clip_seq 生成。 */
    @TableId
    private Long id;
    /** CLIP 唯一标识，即消息 item_key（CLIP 全名），兼作消费幂等键与 infra_tag_result.entity_id。 */
    private String clipId;
    /** 车编号，比对查询的等值条件。 */
    private String vehicleNo;
    /** 业务日期，等于 start_time 在 Asia/Shanghai 的自然日。 */
    private LocalDate bizDate;
    /** CLIP 开始时间，毫秒时间戳。 */
    private Long startTime;
    /** CLIP 结束时间，毫秒时间戳，左闭右开。 */
    private Long endTime;
    /** CLIP 时长毫秒数，实测通常为 30000。 */
    private Long durationMs;
    /** CLIP 来源标识，取自消息 pipeline_name。 */
    private String clipSource;
    /** 消息业务ID，取自消息 instance_code，用于链路追踪。 */
    private String msgId;
    /** 精简后的消息体 JSON（剔除 artifacts 等大块字段），用于对账与回溯，不参与业务逻辑。 */
    private String msgBody;
    /** 平台接收时刻，毫秒时间戳，用于计算接入延迟。 */
    private Long receiveTime;
    /** 匹配状态：1待匹配，2已匹配有结果，3已匹配无命中，4匹配失败。见 TagClipMatchStatusEnum。 */
    private Integer matchStatus;
    /** 最近一次匹配完成时刻，毫秒时间戳。 */
    private Long matchTime;
    /** 最近一次匹配命中的标签结果行数。 */
    private Integer matchTagCount;
    /** 最近一次匹配失败原因，成功时为空字符串。 */
    private String matchError;
}

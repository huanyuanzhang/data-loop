package com.deepway.adc.data.collection.service.dto.tagging;

import lombok.Data;

import java.io.Serializable;
import java.time.LocalDate;

/**
 * 打标台会话 DTO，存于 Redis（key 为 stationToken），不进数据库。
 *
 * <p>open-task 时签发，panel / 打点 / 记录列表 / 提交 / 登出全部按 token 认作业，
 * 不再按 taskId 直接传参，避免外网越权指定他人作业。</p>
 */
@Data
public class TagStationSessionDTO implements Serializable {

    /** 会话令牌，32 位随机串，Redis key 的一部分。 */
    private String stationToken;
    /** 当前作业ID。 */
    private Long taskId;
    /** 所属计划ID。 */
    private Long planId;
    /** 计划号，便于回显。 */
    private String planNo;
    /** 车编号。 */
    private String vehicleNo;
    /** 业务日期。 */
    private LocalDate bizDate;
    /** 打标人员。 */
    private String tagger;
    /** 归属访问码ID。 */
    private Long accessCodeId;
}

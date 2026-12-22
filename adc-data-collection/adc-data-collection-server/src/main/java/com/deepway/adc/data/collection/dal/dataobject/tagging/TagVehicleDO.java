package com.deepway.adc.data.collection.dal.dataobject.tagging;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 车辆候选 DO，对应 {@code dc_tag_vehicle}。
 *
 * <p>运营创建计划时可选的车辆池，不是权威主数据。</p>
 */
@TableName(value = "dc_tag_vehicle", autoResultMap = true)
@KeySequence("dc_tag_vehicle_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagVehicleDO extends BaseDO {

    /** 车辆ID，由 dc_tag_vehicle_seq 生成。 */
    @TableId
    private Long id;
    /** 车编号，如 E2521_2286，全表唯一。 */
    private String vehicleNo;
    /** 备注，可填车型、所属区域等。 */
    private String remark;
}

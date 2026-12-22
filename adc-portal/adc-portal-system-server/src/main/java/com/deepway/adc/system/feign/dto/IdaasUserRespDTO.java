package com.deepway.adc.system.feign.dto;

import lombok.Data;

import java.util.List;
import java.util.Map;

/**
 * IDaaS 用户信息 Response DTO
 *
 * @author deepway
 */
@Data
public class IdaasUserRespDTO {

    private String status;
    private String code;
    private String message;
    private Object tips;
    private Object extra;
    private Object params;
    private IdaasUserDataDTO data;
    private List<Object> list;
    private Map<String, Object> map;
    private String track;
    private String time;

    @Data
    public static class IdaasUserDataDTO {
        private Long id;
        private Long userId;
        private String avatar;
        private String name;
        private String username;
        private String nickName;
        private Integer gender;
        private String genderDesc;
        private Integer age;
        private String birthdate;
        private String mobile;
        private String email;
        private String profile;
        private String address;
        private String company;
        private String city;
        private String province;
        private String area;
        private String provinceCode;
        private String cityCode;
        private String areaCode;
        private String streetAddress;
        private String externalId;
        private String postalCode;
        private Boolean cancellationApplying;
        private Long createTime;
        private List<IdaasStayInUnitDTO> stayInUnits;
        private List<IdaasRoleDTO> roleList;
        private IdaasTenantDTO tenant;
    }

    @Data
    public static class IdaasStayInUnitDTO {
        private String poolCode;
        private String orgCode;
        private String unitCode;
        private String unitName;
        private String unitDesc;
        private String codePath;
        private String namePath;
        private List<Object> children;
    }

    @Data
    public static class IdaasRoleDTO {
        private Long creator;
        private String creatorName;
        private String appCode;
        private String appName;
        private Long id;
        private String poolCode;
        private String roleCode;
        private String roleCodeName;
        private String roleName;
        private String roleDesc;
        private Integer roleType;
        private Integer active;
        private Long createTime;
        private Integer memberCount;
    }

    @Data
    public static class IdaasTenantDTO {
        private Long poolId;
        private String poolCode;
        private String poolName;
        private String appCode;
        private String appName;
        private String extra;
        private Long tenantId;
        private String tenantName;
    }
}

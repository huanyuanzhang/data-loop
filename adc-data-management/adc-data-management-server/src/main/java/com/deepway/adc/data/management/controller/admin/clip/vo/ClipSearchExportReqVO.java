package com.deepway.adc.data.management.controller.admin.clip.vo;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.List;

/**
 * 数据挖掘页面查询条件导出 Clip 清单 Request VO
 * <p>
 * 形态对齐挖掘页 /admin-api/mining/clips/query 的 ClipQueryRequest，但只覆盖非标签查询条件；
 * 标签检索（tagFilter）由挖掘服务的查询引擎实现，本接口不支持。
 * 数据集版本范围支持版本增量（仅本版新增）与 clip/GT 预热状态过滤（dm_dataset_item.preheat_status/
 * gt_preheat_status），勾选导出通过 metadataFilter.clipNos 传入。
 */
@Schema(description = "数据挖掘页面查询条件导出 Clip 清单 Request VO：接受与挖掘页 /query 同构的报文，"
        + "tagFilter/page/sort 接收后忽略；仅非标签条件生效")
@JsonIgnoreProperties(ignoreUnknown = true)
@Data
public class ClipSearchExportReqVO {

    @Schema(description = "采集时间范围（Clip 采集开始时间）")
    private TimeRange collectTime;

    @Schema(description = "数据集范围")
    private DatasetScope dataset;

    @Schema(description = "元数据过滤条件")
    private MetadataFilter metadataFilter;

    @Schema(description = "游标分批导出参数：不传时按默认批次返回第一批")
    private Cursor cursor;

    @Schema(description = "游标分批参数")
    @Data
    public static class Cursor {

        @Schema(description = "上一批扫描到的最后一个 clip id（首批不传或传 0，从表头开始）", example = "128456")
        private Long lastClipId;

        @Schema(description = "每批条数（默认 5000，上限 20000）", example = "5000")
        private Integer limit;
    }

    @Schema(description = "时间范围")
    @Data
    public static class TimeRange {

        private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
        private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd");

        @Schema(description = "开始时间（yyyy-MM-dd HH:mm:ss 或 yyyy-MM-dd）", example = "2026-01-01 00:00:00")
        private String start;

        @Schema(description = "结束时间（yyyy-MM-dd HH:mm:ss 或 yyyy-MM-dd）", example = "2026-08-01 23:59:59")
        private String end;

        /** 开始时间解析：date-only 按当天 00:00:00，非法格式抛 IllegalArgumentException */
        public LocalDateTime startDateTime() {
            return parse(start, false);
        }

        /** 结束时间解析：date-only 按当天 23:59:59.999999999 */
        public LocalDateTime endDateTime() {
            return parse(end, true);
        }

        private LocalDateTime parse(String text, boolean endOfDay) {
            if (text == null || text.isBlank()) {
                return null;
            }
            String t = text.trim();
            try {
                if (t.length() <= 10) {
                    LocalDate date = LocalDate.parse(t, DATE);
                    return endOfDay ? date.atTime(LocalTime.MAX) : date.atStartOfDay();
                }
                return LocalDateTime.parse(t, DATE_TIME);
            } catch (DateTimeParseException e) {
                throw new IllegalArgumentException("collectTime 时间格式非法（应为 yyyy-MM-dd HH:mm:ss 或 yyyy-MM-dd）: " + text, e);
            }
        }
    }

    @Schema(description = "数据集范围")
    @Data
    public static class DatasetScope {

        @Schema(description = "数据集 ID：传入且未传 versionId 时按数据集最新版本过滤", example = "16")
        private Long datasetId;

        @Schema(description = "数据集版本 ID：传入则只导出该版本下的条目 clip（优先于 datasetId）", example = "25")
        private Long versionId;

        @Schema(description = "是否仅导出本版新增：true 时按 versionReleaseTime 过滤增量"
                + "（条目 create_time 晚于该基准时间视为本版新增）", example = "true")
        private Boolean onlyVersionIncrement;

        @Schema(description = "增量基准时间（上一个已发布版本的发布时间），格式 yyyy-MM-dd HH:mm:ss；"
                + "仅 onlyVersionIncrement=true 时生效", example = "2026-10-01 12:00:00")
        private String versionReleaseTime;

        @Schema(description = "Clip 预热状态多选（dm_dataset_item.preheat_status，条目命中任一即可）："
                + "NONE/PENDING/RUNNING/READY/FAILED", example = "[\"READY\"]")
        private List<String> clipPreheatStatusList;

        @Schema(description = "GT 预热状态过滤（按标注项目）：条目 gt_preheat_status 中该项目的预热状态命中任一即可，"
                + "多个项目之间 AND")
        private List<GtPreheatFilter> gtPreheatStatusList;
    }

    @Schema(description = "GT 预热状态过滤条件")
    @Data
    public static class GtPreheatFilter {

        @Schema(description = "标注项目编码（gt_preheat_status 的 jsonb key）", example = "3d_fusion")
        private String labelType;

        @Schema(description = "该标注项目的预热状态多选（命中任一即可）", example = "[\"READY\"]")
        private List<String> statuses;
    }

    @Schema(description = "元数据过滤条件")
    @Data
    public static class MetadataFilter {

        @Schema(description = "Clip 编号（模糊匹配）", example = "clip_E2520_0038")
        private String clipNo;

        @Schema(description = "车辆 ID 列表（多选，精确匹配）", example = "[\"E2520_0038\"]")
        private List<String> vehicleIds;

        @Schema(description = "业务来源列表（多选）：COLLECTION/TRIGGER/PINGCODE/MANUAL/MINING", example = "[\"PINGCODE\"]")
        private List<String> sourceTypes;

        @Schema(description = "业务来源 ID 列表（多选，精确匹配）", example = "[\"L4-1334\",\"L4-1335\"]")
        private List<String> sourceRefIds;

        @Schema(description = "PingCode 编号列表（批量查询，精确匹配 source_ref_id）", example = "[\"L4-1334\"]")
        private List<String> pingcodes;

        @Schema(description = "Clip 编号列表（勾选导出：精确匹配 clip_no，与其余条件 AND 组合）",
                example = "[\"clip_E2520_0038\"]")
        private List<String> clipNos;

        @Schema(description = "质量状态：UNKNOWN/PASS/WARNING/FAIL", example = "PASS")
        private String qualityStatus;

        @Schema(description = "标准化状态：SEGMENTED/STANDARDIZING/STANDARDIZED/STANDARDIZE_FAILED/FAILED", example = "STANDARDIZED")
        private String standardizationStatus;

        @Schema(description = "产物类型列表（多选，存在任一可用产物即命中）", example = "[\"clip.mcap\"]")
        private List<String> artifactTypes;

        @Schema(description = "数据来源类型：RAW_DATA/SLICE_DATA", example = "RAW_DATA")
        private String cutSourceType;

        @Schema(description = "数据来源 ID 列表（多选，精确匹配）", example = "[\"raw_20260101_E2520_001\"]")
        private List<String> cutSourceIds;

        @Schema(description = "生命周期：ACTIVE/ARCHIVED/DEPRECATED", example = "ACTIVE")
        private String lifecycleStatus;

        @Schema(description = "送标状态：true=已送标（label_status 非空），false=未送标（label_status 为空对象）", example = "true")
        private Boolean labelingStatus;

        @Schema(description = "数据集收录状态：true=已收录任一数据集版本，false=未收录", example = "true")
        private Boolean datasetStatus;

        @Schema(description = "标注项目（标注任务类型）列表（多选，OR 关系）：传 no_label 查未送标，传具体任务类型查该类型已送标",
                example = "[\"3d_fusion\"]")
        private List<String> taskTypeList;
    }
}

package com.deepway.adc.data.management.service.datajob.model;

import cn.hutool.core.bean.BeanUtil;
import cn.hutool.core.bean.copier.CopyOptions;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.entity.DataSceneIndexDO;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportSceneResultPayload;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

/**
 * 作业场景结果 BO
 */
@AllArgsConstructor
@NoArgsConstructor
@Data
public class DataSceneResultBO {

    private DataJobDO dataJobDO;

    private DataJobReqDO dataJobReqDO;

    private Integer sceneStatus;

    private List<ReportSceneResultPayload.SceneData> sceneDataList;

    /** 作业失败时的错误原因（Agent 上报） */
    private String errorMessage;

    /**
     * 将 Agent 上报的 SceneData 转换为 DataSceneIndexDO
     *
     * @param sceneData Agent 上报的场景数据
     * @param dataStatus 场景索引状态 (0:已生成 1:可下载)
     * @return DataSceneIndexDO
     */
    public DataSceneIndexDO initDataSceneIndexDO(ReportSceneResultPayload.SceneData sceneData, Integer dataStatus) {
        DataJobDO job = this.dataJobDO;
        DataSceneIndexDO index = DataSceneIndexDO.builder()
                .jobId(job.getId())
                .reqJobRowId(job.getReqJobRowId())
                .reqJobId(job.getReqJobId())
                .jobType(job.getJobType())
                .sceneType(job.getSceneType())
                .locationType(job.getLocationType())
                .locationAgent(job.getLocationAgent())
                .location(job.getLocation())
                .rawStartTime(job.getRawStartTime())
                .rawEndTime(job.getRawEndTime())
                .carId(job.getRawDataCarId())
                .carIdType(job.getRawDataCarType())
                .dataDay(toLocalDate(job.getRawStartTime()))
                .status(dataStatus)
                .build();
        // 复制 sceneData 中的字段（忽略 null 值）
        BeanUtil.copyProperties(sceneData, index, CopyOptions.create().setIgnoreNullValue(true));
        index.setId(null);
        return index;
    }

    private LocalDate toLocalDate(java.util.Date date) {
        if (date == null) {
            return null;
        }
        return date.toInstant().atZone(ZoneId.systemDefault()).toLocalDate();
    }
}

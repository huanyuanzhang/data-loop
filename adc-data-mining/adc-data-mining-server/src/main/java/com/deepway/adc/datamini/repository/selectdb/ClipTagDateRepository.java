package com.deepway.adc.datamini.repository.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.ClipTagDateMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.ClipTagDateDO;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Clip 标签生成日期汇总 Repository（SelectDB），供标签汇总链路收敛 create_time 分区窗口。
 */
@Repository
public class ClipTagDateRepository {

    @Resource
    private ClipTagDateMapper clipTagDateMapper;

    /** 按 clip_no 取标签生成日期汇总串（详见 {@link ClipTagDateMapper#selectTagDateByClipNo}）。 */
    public String selectTagDateByClipNo(String clipNo) {
        return clipTagDateMapper.selectTagDateByClipNo(clipNo);
    }

    /** 按 clip_no 集合批量取标签生成日期汇总行（详见 {@link ClipTagDateMapper#selectTagDateByClipNos}）。 */
    public List<ClipTagDateDO> selectTagDateByClipNos(List<String> clipNos) {
        return clipTagDateMapper.selectTagDateByClipNos(clipNos);
    }
}
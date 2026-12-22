package com.deepway.adc.datamini.repository.tag;

import com.deepway.adc.datamini.dal.mapper.tag.TagSegmentMapper;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentFullGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TargetRow;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

/**
 * 标签汇总段 Repository（PostgreSQL {@code infra_tag_result}）。
 */
@Repository
public class TagSegmentRepository {

    @Resource
    private TagSegmentMapper tagSegmentMapper;

    /** 按 clipNo 点查标签段（详见 {@link TagSegmentMapper#selectTagSegments}）。 */
    public List<TagSegmentRow> selectTagSegments(String clipNo, Collection<String> valuelessTagCodes,
                                                 Collection<String> includedTagCodes,
                                                 List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagSegments(clipNo, valuelessTagCodes, includedTagCodes, timeWindows);
    }

    /** 按 clipNo + valueless 清单 + create_time 分区窗口点查完整分组键标签段（详见 {@link TagSegmentMapper#selectTagSegmentsByFullGroupKey}）。 */
    public List<TagSegmentFullGroupRow> selectTagSegmentsByFullGroupKey(String clipNo,
                                                                        Collection<String> valuelessTagCodes,
                                                                        List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagSegmentsByFullGroupKey(clipNo, valuelessTagCodes, timeWindows);
    }

    /** 按 clipNo 集合批量查标签段（详见 {@link TagSegmentMapper#selectTagSegmentsByClipNos}）。 */
    public List<TagSegmentRow> selectTagSegmentsByClipNos(List<String> clipNos, Collection<String> valuelessTagCodes,
                                                          List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagSegmentsByClipNos(clipNos, valuelessTagCodes, timeWindows);
    }

    /** 按 clipNo + 标签分组点查帧级命中帧原始 start_time（详见 {@link TagSegmentMapper#selectTagFrames}）。 */
    public List<Long> selectTagFrames(String clipNo, String tagCode, String tagValue, String resultSource,
                                      List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagFrames(clipNo, tagCode, tagValue, resultSource, timeWindows);
    }

    /** 按 clipNo + 标签分组点查 clip 级明细区间（详见 {@link TagSegmentMapper#selectTagClipIntervals}）。 */
    public List<TagSegmentRow> selectTagClipIntervals(String clipNo, String tagCode, String tagValue,
                                                      String resultSource, List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagClipIntervals(clipNo, tagCode, tagValue, resultSource, timeWindows);
    }

    /** 按 clipNo 点查目标物标签明细行（详见 {@link TagSegmentMapper#selectTargetRows}）。 */
    public List<TargetRow> selectTargetRows(String clipNo, List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTargetRows(clipNo, timeWindows);
    }

    /** 按 clipNo + targetId 点查单个目标物标签明细行（详见 {@link TagSegmentMapper#selectTargetRowsByTargetId}）。 */
    public List<TargetRow> selectTargetRowsByTargetId(String clipNo, String targetId,
                                                      List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTargetRowsByTargetId(clipNo, targetId, timeWindows);
    }

    /** 按 clipNo 集合 + tagCode/tagValue 组合列表批量查标签结果明细行（详见 {@link TagSegmentMapper#selectTagResultRowsByClipNos}）。 */
    public List<TargetRow> selectTagResultRowsByClipNos(List<String> clipNos, List<TagCodeValue> tagCodeValues,
                                                        List<CreateTimeWindow> timeWindows) {
        return tagSegmentMapper.selectTagResultRowsByClipNos(clipNos, tagCodeValues, timeWindows);
    }

}

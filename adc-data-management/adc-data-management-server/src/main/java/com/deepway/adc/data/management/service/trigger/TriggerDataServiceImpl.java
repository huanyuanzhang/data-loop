package com.deepway.adc.data.management.service.trigger;

import cn.hutool.core.bean.BeanUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataRespVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.VizDataRespVO;
import com.deepway.adc.data.management.convert.TriggerDataConvert;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.dal.mysql.trigger.TriggerDataMapper;
import com.deepway.adc.data.management.enums.slice.SliceFileTypeEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.service.viz.VizDataService;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * trigger数据文件 Service 实现类
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class TriggerDataServiceImpl implements TriggerDataService {

    private final TriggerDataMapper triggerDataMapper;
    private final BosUtil bosUtil;
    private final VizDataService vizDataService;
    private final DataBizProperties dataBizProperties;
    private final PingCodeProperties pingCodeProperties;

    @Override
    public TriggerDataDO createData(TriggerDataDO data) {
        triggerDataMapper.insert(data);
        return data;
    }

    @Override
    public TriggerDataDO getByEventIdAndDataTypeIgnoreDelete(String eventId, String dataType) {
        // 使用忽略逻辑删除的查询，可以查到deleted=1的ebag占位记录
        return triggerDataMapper.selectByEventIdAndDataTypeIgnoreDelete(eventId, dataType);
    }

    @Override
    public void updateByIdIgnoreDelete(TriggerDataDO data) {
        triggerDataMapper.updateByIdIgnoreDelete(data);
    }

    @Override
    public TriggerDataDO getDataByDataNo(String triggerDataNo) {
        return triggerDataMapper.selectOne(new LambdaQueryWrapper<TriggerDataDO>()
                .eq(TriggerDataDO::getTriggerDataNo, triggerDataNo)
                .last("limit 1"));
    }

    @Override
    public void deleteById(Long id) {
        triggerDataMapper.deleteById(id);
    }

    @Override
    public PageResult<TriggerDataRespVO> getTriggerDataPage(TriggerDataPageReqVO reqVO) {
        PageResult<TriggerDataDO> pageResult = triggerDataMapper.selectPage(reqVO);
        List<TriggerDataRespVO> respVOList = TriggerDataConvert.INSTANCE.convertToRespVOList(pageResult.getList());
        fillComputedFields(respVOList);
        return new PageResult<>(respVOList, pageResult.getTotal());
    }

    /**
     * 填充非持久化计算字段：downloadUrlList、vizDataList
     */
    private void fillComputedFields(List<TriggerDataRespVO> respVOList) {
        // 1. 批量查询可视化数据
        List<String> triggerDataNos = respVOList.stream()
                .map(TriggerDataRespVO::getTriggerDataNo)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
        Map<String, List<VizDataDO>> vizDataMap = triggerDataNos.isEmpty()
                ? Collections.emptyMap()
                : vizDataService.getBySourceIds(triggerDataNos);

        for (TriggerDataRespVO respVO : respVOList) {
            // 填充PingCode链接
            if (respVO.getPingCodeId() != null && respVO.getPingCodeNo() != null) {
                respVO.setPingCodeUrl(
                        pingCodeProperties.getUrlPattern()
                                .replace("{id}", respVO.getPingCodeId())
                                .replace("{identifier}", respVO.getPingCodeNo()));
            }

            // 填充下载链接
            String ossPath = respVO.getOssPath();
            if (ossPath != null && ossPath.startsWith("bos:/")) {
                if (SliceFileTypeEnum.DIR.getFileType().equals(respVO.getFileType())) {
                    // 目录类型，列出目录下所有文件生成下载链接
                    respVO.setDownloadUrlList(bosUtil.generatePresignedDownloadUrlsForDir(ossPath, bosUtil.getDefaultExpireSeconds()));
                } else {
                    // 非目录类型，直接生成单个文件下载链接
                    respVO.setDownloadUrlList(Collections.singletonList(bosUtil.generatePresignedDownloadUrl(ossPath, bosUtil.getDefaultExpireSeconds())));
                }
            }

            // 填充可视化数据列表
            List<VizDataDO> vizDataList = vizDataMap.get(respVO.getTriggerDataNo());
            if (vizDataList != null && !vizDataList.isEmpty()) {
                respVO.setVizDataList(convertToVizDataRespVOList(vizDataList));
            }
        }
    }

    private List<VizDataRespVO> convertToVizDataRespVOList(List<VizDataDO> list) {
        return list.stream().map(source -> {
            VizDataRespVO target = BeanUtil.copyProperties(source, VizDataRespVO.class);
            // 拼接 Foxglove 访问地址
            if (source.getVizDataPath() != null && source.getVizDataPath().startsWith("bos:/")) {
                String presignedUrl = bosUtil.generatePresignedDownloadUrl(source.getVizDataPath(), bosUtil.getDefaultExpireSeconds());
                target.setFoxgloveUrl(dataBizProperties.getFoxgloveUrlPrefix() + presignedUrl);
            }
            return target;
        }).collect(Collectors.toList());
    }

}

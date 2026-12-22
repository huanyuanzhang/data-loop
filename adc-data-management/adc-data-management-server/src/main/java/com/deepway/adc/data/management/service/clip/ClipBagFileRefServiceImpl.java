package com.deepway.adc.data.management.service.clip;

import cn.hutool.core.collection.CollUtil;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipBagFileRefDO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.BagFileDO;
import com.deepway.adc.data.management.dal.mysql.clip.ClipBagFileRefMapper;
import com.deepway.adc.data.management.dal.mysql.rawdata.BagFileMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Clip 与 Bag 文件关联 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class ClipBagFileRefServiceImpl implements ClipBagFileRefService {

    private final ClipBagFileRefMapper clipBagFileRefMapper;
    private final BagFileMapper bagFileMapper;

    @Override
    public List<ClipBagFileRefDO> listByClipId(Long clipId) {
        List<ClipBagFileRefDO> refs = clipBagFileRefMapper.selectByClipId(clipId);
        if (CollUtil.isEmpty(refs)) {
            return refs;
        }
        // 批量查询关联的 BagFile，填充 seqIndex 和 fileUri
        Set<Long> bagFileIds = refs.stream()
                .map(ClipBagFileRefDO::getBagFileId)
                .collect(Collectors.toSet());
        List<BagFileDO> bagFiles = bagFileMapper.selectByIds(bagFileIds);
        Map<Long, BagFileDO> bagFileMap = bagFiles.stream()
                .collect(Collectors.toMap(BagFileDO::getId, Function.identity()));
        for (ClipBagFileRefDO ref : refs) {
            BagFileDO bagFile = bagFileMap.get(ref.getBagFileId());
            if (bagFile != null) {
                ref.setSeqIndex(bagFile.getSeqIndex());
                ref.setFileUri(bagFile.getFileUri());
            }
        }
        return refs;
    }

    @Override
    public void saveBatchIfNotExist(List<ClipBagFileRefDO> refs) {
        if (CollUtil.isEmpty(refs)) {
            return;
        }
        for (ClipBagFileRefDO ref : refs) {
            try {
                clipBagFileRefMapper.insert(ref);
            } catch (DuplicateKeyException e) {
                log.warn("ClipBagFileRef已存在，跳过 clipId={}, bagFileId={}", ref.getClipId(), ref.getBagFileId());
            }
        }
    }

}

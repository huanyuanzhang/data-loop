package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerVersionRespVO;
import com.deepway.adc.datamini.enums.TaggerVersionStatusEnum;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Tagger 版本服务（设计文档 §8.1、§6）
 * <p>
 * 单向变更流：平台侧先发版，再在本系统登记版本（默认 DEPRECATED）→ 显式激活（同一 tagger 至多一个 ACTIVE）。
 * 激活联动更新 tagger 表的当前生效版本（version_id / version_no），发起时取该版本拼入请求。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerVersionService {

    private final TaggerVersionRepository taggerVersionRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerAuditService taggerAuditService;

    /**
     * 登记新版本（默认 DEPRECATED；同一 tagger 下版本号重复拒绝）
     *
     * @return 版本行 ID
     */
    @Transactional(rollbackFor = Exception.class)
    public Long register(Long taggerId, String version, String releaseNote) {
        if (version == null || version.isBlank()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "version 不能为空");
        }
        requireTaggerExists(taggerId);
        if (taggerVersionRepository.selectByTaggerIdAndVersion(taggerId, version) != null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_VERSION_DUPLICATED,
                    "版本重复登记: taggerId=" + taggerId + ", version=" + version);
        }
        TaggerVersionDO versionDO = new TaggerVersionDO();
        versionDO.setTaggerId(taggerId);
        versionDO.setVersion(version);
        versionDO.setStatus(TaggerVersionStatusEnum.DEPRECATED.name());
        versionDO.setReleaseNote(releaseNote);
        taggerVersionRepository.insert(versionDO);

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("after", versionDO);
        taggerAuditService.record(TaggerAuditService.ACTION_REGISTER_VERSION,
                TaggerAuditService.TARGET_TAGGER_VERSION, String.valueOf(versionDO.getId()), detail);
        log.info("[TaggerVersionService] 登记版本, taggerId={}, version={}, id={}", taggerId, version,
                versionDO.getId());
        return versionDO.getId();
    }

    /**
     * 激活版本（同事务：旧 ACTIVE 全部废弃 → 本版本 ACTIVE → 联动 tagger 当前生效版本 → 审计）
     * <p>
     * 全程版本行级联在一个事务里，激活是"配置生效点"：此后新发起的任务都带新版本（存量不受影响，§6）。
     */
    @Transactional(rollbackFor = Exception.class)
    public void activate(Long versionId) {
        TaggerVersionDO versionDO = taggerVersionRepository.selectById(versionId);
        if (versionDO == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_VERSION_NOT_FOUND,
                    "版本不存在: " + versionId);
        }
        String activatedBy = taggerAuditService.currentOperator();
        taggerVersionRepository.deactivateAllByTaggerId(versionDO.getTaggerId());
        taggerVersionRepository.activate(versionId, versionDO.getTaggerId(), activatedBy);
        // 联动 tagger 当前生效版本（发起时读取，避免每次 join）
        taggerRepository.updateActiveVersion(versionDO.getTaggerId(), versionId, versionDO.getVersion(), activatedBy);

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("before", versionDO.getStatus());
        detail.put("after", TaggerVersionStatusEnum.ACTIVE.name());
        detail.put("version", versionDO.getVersion());
        detail.put("taggerId", versionDO.getTaggerId());
        taggerAuditService.record(TaggerAuditService.ACTION_ACTIVATE_VERSION,
                TaggerAuditService.TARGET_TAGGER_VERSION, String.valueOf(versionId), detail);
        log.info("[TaggerVersionService] 激活版本, id={}, taggerId={}, version={}", versionId,
                versionDO.getTaggerId(), versionDO.getVersion());
    }

    /**
     * 版本历史（登记时间倒序）
     */
    public List<TaggerVersionRespVO> listByTaggerId(Long taggerId) {
        return taggerVersionRepository.selectByTaggerId(taggerId).stream()
                .map(this::convertToRespVO).collect(Collectors.toList());
    }

    /**
     * 当前 ACTIVE 版本（可能为 NULL：未激活任何版本）
     */
    public TaggerVersionRespVO getActiveVersion(Long taggerId) {
        TaggerVersionDO versionDO = taggerVersionRepository.selectActiveByTaggerId(taggerId);
        return versionDO == null ? null : convertToRespVO(versionDO);
    }

    private void requireTaggerExists(Long taggerId) {
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        if (tagger == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + taggerId);
        }
    }

    // ==================== DO → VO 转换 ====================

    private TaggerVersionRespVO convertToRespVO(TaggerVersionDO source) {
        TaggerVersionRespVO target = new TaggerVersionRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }
}

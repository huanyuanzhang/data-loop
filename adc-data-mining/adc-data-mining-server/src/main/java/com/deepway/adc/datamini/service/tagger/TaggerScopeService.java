package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerScopeRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.enums.ClipSourceTypeEnum;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerScopeRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Tagger 适用范围服务（设计文档 §3.5、§8.1）
 * <p>
 * 按 (tagger, source_type) 一条规则；界定"管哪类来源、哪段时间产生的 clip"。
 * source_type 支持通配 {@link TaggerScopeDO#SOURCE_TYPE_ALL}（适用全部来源，新增来源类型零配置自动覆盖）。
 * 时间窗判定语义：effective_from ≤ clip_created_at ≤ effective_to（NULL 表示不限）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerScopeService {

    private final TaggerScopeRepository taggerScopeRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerAuditService taggerAuditService;

    /**
     * 保存适用规则（upsert 语义）：带 id 更新；否则按 (taggerId, sourceType) 定位，存在则更新、不存在插入
     */
    @Transactional(rollbackFor = Exception.class)
    public Long save(Long id, Long taggerId, String sourceType, Boolean enabled,
                     LocalDateTime effectiveFrom, LocalDateTime effectiveTo) {
        if (effectiveFrom != null && effectiveTo != null && effectiveFrom.isAfter(effectiveTo)) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID,
                    "effectiveFrom 不能晚于 effectiveTo");
        }
        TaggerScopeDO target;
        if (id != null) {
            target = taggerScopeRepository.selectById(id);
            if (target == null) {
                throw new ServiceException(TaggerErrorCodes.SCOPE_NOT_FOUND, "适用规则不存在: " + id);
            }
            // 更新既有行：NULL 表示清空对应限制（不限来源时窗）
            taggerScopeRepository.update(target.getId(), enabled, effectiveFrom, effectiveTo);
        } else {
            if (taggerId == null || sourceType == null || sourceType.isBlank()) {
                throw new ServiceException(TaggerErrorCodes.PARAM_INVALID,
                        "新增适用规则必须指定 taggerId 与 sourceType");
            }
            requireValidSourceType(sourceType);
            requireTaggerExists(taggerId);
            target = taggerScopeRepository.selectByTaggerIdAndSourceType(taggerId, sourceType);
            if (target != null) {
                taggerScopeRepository.update(target.getId(), enabled, effectiveFrom, effectiveTo);
            } else {
                TaggerScopeDO scope = new TaggerScopeDO();
                scope.setTaggerId(taggerId);
                scope.setSourceType(sourceType);
                scope.setEnabled(enabled != null && enabled);
                scope.setEffectiveFrom(effectiveFrom);
                scope.setEffectiveTo(effectiveTo);
                taggerScopeRepository.insert(scope);
                target = scope;
                // 并发下同 (tagger, source_type) 重复插入由 uk_tagger_scope_tagger 唯一约束兜底
            }
        }
        auditScopeChange(target.getId(), "保存适用规则", target);
        return target.getId();
    }

    /**
     * 删除适用规则
     */
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        TaggerScopeDO scope = taggerScopeRepository.selectById(id);
        if (scope == null) {
            throw new ServiceException(TaggerErrorCodes.SCOPE_NOT_FOUND, "适用规则不存在: " + id);
        }
        taggerScopeRepository.deleteById(id);
        auditScopeChange(id, "删除适用规则", scope);
        log.info("[TaggerScopeService] 删除适用规则, id={}, taggerId={}, sourceType={}", id, scope.getTaggerId(),
                scope.getSourceType());
    }

    /**
     * 某 tagger 的全部适用规则（G2 详情页）
     */
    public List<TaggerScopeRespVO> listByTaggerId(Long taggerId) {
        return taggerScopeRepository.selectByTaggerId(taggerId).stream()
                .map(this::convertToRespVO).collect(Collectors.toList());
    }

    private void auditScopeChange(Long scopeId, String actionDesc, TaggerScopeDO scope) {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("desc", actionDesc);
        detail.put("taggerId", scope.getTaggerId());
        detail.put("sourceType", scope.getSourceType());
        taggerAuditService.record(TaggerAuditService.ACTION_SCOPE_CHANGE, TaggerAuditService.TARGET_TAGGER_SCOPE,
                String.valueOf(scopeId), detail);
    }

    private void requireValidSourceType(String sourceType) {
        if (TaggerScopeDO.SOURCE_TYPE_ALL.equals(sourceType)) {
            return;
        }
        try {
            ClipSourceTypeEnum.valueOf(sourceType);
        } catch (IllegalArgumentException e) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID,
                    "未知 sourceType: " + sourceType + "（仅支持枚举值或通配 "
                            + TaggerScopeDO.SOURCE_TYPE_ALL + "）");
        }
    }

    private void requireTaggerExists(Long taggerId) {
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        if (tagger == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + taggerId);
        }
    }

    // ==================== DO → VO 转换 ====================

    private TaggerScopeRespVO convertToRespVO(TaggerScopeDO source) {
        TaggerScopeRespVO target = new TaggerScopeRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }
}

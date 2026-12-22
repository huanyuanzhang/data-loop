package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerScopeRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagSaveRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerVersionRespVO;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFullCreateReqVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.repository.TaggerScopeRepository;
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
 * Tagger 注册表服务（设计文档 §8.1、§6）
 * <p>
 * 上下线状态机：OFFLINE ⇄ ONLINE。
 * 上线是配置把关点（§6）：必须存在 ACTIVE 版本 + 已绑定流水线（tagger.pipeline_id 非空），
 * 不满足拒绝上线（fail-closed）——避免"看似已接入、实际无法发起"的哑配置。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerService {

    /** 分页每页条数下限 */
    private static final int MIN_PAGE_SIZE = 1;

    /** 分页每页条数上限，防止一次拉全表 */
    private static final int MAX_PAGE_SIZE = 100;

    /** 首页页码（pageNo 小于它时按首页处理） */
    private static final int FIRST_PAGE_NO = 1;

    private final TaggerRepository taggerRepository;
    private final TaggerVersionRepository taggerVersionRepository;
    private final TaggerScopeRepository taggerScopeRepository;
    private final TaggerAuditService taggerAuditService;
    private final TaggerVersionService taggerVersionService;
    private final TaggerScopeService taggerScopeService;
    private final TaggerTagService taggerTagService;
    private final TaggerProperties taggerProperties;

    /**
     * 注册 tagger（初始 OFFLINE，可先完成版本登记与绑定，再上线）
     * <p>
     * taggerCode 一律 trim 后入库：标签清单（tagger_tag）也以 trim 后的 code 写入，
     * 两边口径必须一致，否则带空格的 code 会让清单挂到一个不存在的 tagger 上。
     */
    @Transactional(rollbackFor = Exception.class)
    public Long create(String taggerCode, String taggerName, String owner, String description) {
        if (taggerCode == null || taggerCode.isBlank()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "taggerCode 不能为空");
        }
        String resolvedTaggerCode = taggerCode.trim();
        if (taggerRepository.selectByCode(resolvedTaggerCode) != null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_CODE_DUPLICATED,
                    "taggerCode 已存在: " + resolvedTaggerCode);
        }
        TaggerDO tagger = new TaggerDO();
        tagger.setTaggerCode(resolvedTaggerCode);
        tagger.setTaggerName(taggerName);
        tagger.setStatus(TaggerStatusEnum.OFFLINE.name());
        tagger.setOwner(owner);
        tagger.setDescription(description);
        tagger.setCreatedBy(taggerAuditService.currentOperator());
        tagger.setUpdatedBy(taggerAuditService.currentOperator());
        taggerRepository.insert(tagger);

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("after", tagger);
        taggerAuditService.record(TaggerAuditService.ACTION_CREATE, TaggerAuditService.TARGET_TAGGER,
                String.valueOf(tagger.getId()), detail);
        log.info("[TaggerService] 注册 tagger 成功, id={}, code={}", tagger.getId(), resolvedTaggerCode);
        return tagger.getId();
    }

    /**
     * 一站式创建（G1 新建表单）：基础信息 + 版本登记（可激活）+ 流水线绑定 + 适用范围 + 初始标签清单，单事务完成。
     * <p>
     * 仅作为初始建档的聚合入口，内部复用 create / register / activate / bindPipeline / save / batchSave
     * 各单项逻辑与审计；创建后的部分新增/调整仍走各自单项接口。
     * tags 缺省即不写标签清单，与既有行为一致；一旦传入则与建档同事务，校验不过整单回滚。
     *
     * @return 创建完成后的聚合详情（基础信息（含绑定流水线）+ 版本历史 + 适用范围 + 标签关联）
     */
    @Transactional(rollbackFor = Exception.class)
    public TaggerDetailRespVO createFull(TaggerFullCreateReqVO request) {
        Long taggerId = create(request.getTaggerCode(), request.getTaggerName(), request.getOwner(),
                request.getDescription());

        TaggerFullCreateReqVO.VersionItem versionItem = request.getVersion();
        Long versionId = null;
        if (versionItem != null) {
            versionId = taggerVersionService.register(taggerId, versionItem.getVersion(),
                    versionItem.getReleaseNote());
            boolean activate = versionItem.getActivate() == null || versionItem.getActivate();
            if (activate) {
                taggerVersionService.activate(versionId);
            }
        }

        if (request.getPipelineId() != null && !request.getPipelineId().isBlank()) {
            bindPipeline(taggerId, request.getPipelineId());
        }

        if (request.getScopes() != null) {
            for (TaggerFullCreateReqVO.ScopeItem scopeItem : request.getScopes()) {
                taggerScopeService.save(null, taggerId, scopeItem.getSourceType(), scopeItem.getEnabled(),
                        scopeItem.getEffectiveFrom(), scopeItem.getEffectiveTo());
            }
        }

        TaggerTagSaveRespVO tagSaveResult = null;
        if (request.getTags() != null && !request.getTags().isEmpty()) {
            tagSaveResult = taggerTagService.batchSave(request.getTaggerCode(), request.getTags());
        }

        log.info("[TaggerService] 一站式创建 tagger 完成, id={}, code={}, versionId={}, pipelineId={}, scopes={} 条, tags 新增={} 条",
                taggerId, request.getTaggerCode(), versionId, request.getPipelineId(),
                request.getScopes() == null ? 0 : request.getScopes().size(),
                tagSaveResult == null ? 0 : tagSaveResult.getAdded());
        return detail(taggerId);
    }

    /**
     * 更新基础信息（显示名 / 责任人 / 说明），不影响状态与版本
     */
    @Transactional(rollbackFor = Exception.class)
    public void updateBase(Long id, String taggerName, String owner, String description) {
        TaggerDO before = requireTagger(id);
        taggerRepository.updateBase(id, taggerName, owner, description, taggerAuditService.currentOperator());

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("before", before);
        TaggerDO after = taggerRepository.selectById(id);
        detail.put("after", after);
        taggerAuditService.record(TaggerAuditService.ACTION_UPDATE, TaggerAuditService.TARGET_TAGGER,
                String.valueOf(id), detail);
    }

    /**
     * 绑定/改绑/解绑流水线（绑定落 tagger.pipeline_id，独立绑定表已取消）；
     * pipelineId 为空表示解绑。建议下线后操作：改绑后旧流水线的回调将被
     * pipeline 匹配校验拦截（P1 告警），新发起走新流水线。
     */
    @Transactional(rollbackFor = Exception.class)
    public void bindPipeline(Long id, String pipelineId) {
        TaggerDO before = requireTagger(id);
        String normalized = (pipelineId == null || pipelineId.isBlank()) ? null : pipelineId.trim();
        taggerRepository.updatePipeline(id, normalized, taggerAuditService.currentOperator());

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("before", before.getPipelineId());
        detail.put("after", normalized);
        taggerAuditService.record(TaggerAuditService.ACTION_BINDING_CHANGE, TaggerAuditService.TARGET_TAGGER,
                String.valueOf(id), detail);
        log.info("[TaggerService] tagger 流水线绑定变更, id={}, code={}, {} → {}", id, before.getTaggerCode(),
                before.getPipelineId(), normalized);
    }

    /**
     * 上线（OFFLINE → ONLINE）：配置把关 §6
     * 校验不通过抛 ONLINE_CHECK_FAILED，拒绝上线
     */
    @Transactional(rollbackFor = Exception.class)
    public void online(Long id) {
        TaggerDO tagger = requireTagger(id);
        if (TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_STATE_INVALID, "tagger 已处于 ONLINE 状态");
        }
        // 把关 1：存在 ACTIVE 版本（发起时需要声明版本，§6 防线①②）
        TaggerVersionDO activeVersion = taggerVersionRepository.selectActiveByTaggerId(id);
        if (activeVersion == null) {
            throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED,
                    "上线校验失败：无 ACTIVE 版本，请先登记并激活版本");
        }
        // 把关 2：已绑定流水线（发起与回调路由依赖 tagger.pipeline_id，§6）
        if (tagger.getPipelineId() == null) {
            throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED,
                    "上线校验失败：未绑定流水线，请先绑定宿主流水线");
        }
        taggerRepository.updateStatus(id, TaggerStatusEnum.ONLINE.name(), taggerAuditService.currentOperator());

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("before", tagger.getStatus());
        detail.put("after", TaggerStatusEnum.ONLINE.name());
        detail.put("activeVersion", activeVersion.getVersion());
        taggerAuditService.record(TaggerAuditService.ACTION_ONLINE, TaggerAuditService.TARGET_TAGGER,
                String.valueOf(id), detail);
        log.info("[TaggerService] tagger 上线, id={}, code={}, version={}", id, tagger.getTaggerCode(),
                activeVersion.getVersion());
    }

    /**
     * 下线（ONLINE → OFFLINE）：随时允许；已产生的缺口不再派生新任务，历史账本不受影响
     */
    @Transactional(rollbackFor = Exception.class)
    public void offline(Long id) {
        TaggerDO tagger = requireTagger(id);
        if (TaggerStatusEnum.OFFLINE.name().equals(tagger.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_STATE_INVALID, "tagger 已处于 OFFLINE 状态");
        }
        taggerRepository.updateStatus(id, TaggerStatusEnum.OFFLINE.name(), taggerAuditService.currentOperator());

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("before", tagger.getStatus());
        detail.put("after", TaggerStatusEnum.OFFLINE.name());
        taggerAuditService.record(TaggerAuditService.ACTION_OFFLINE, TaggerAuditService.TARGET_TAGGER,
                String.valueOf(id), detail);
        log.info("[TaggerService] tagger 下线, id={}, code={}", id, tagger.getTaggerCode());
    }

    /**
     * 按主键查询（不存在抛 TAGGER_NOT_FOUND）
     */
    public TaggerRespVO get(Long id) {
        return convertToRespVO(requireTagger(id));
    }

    /**
     * 详情聚合（G2：基础信息（含绑定流水线）+ 版本历史 + 适用范围 + 标签关联）
     */
    public TaggerDetailRespVO detail(Long id) {
        TaggerDO tagger = requireTagger(id);
        TaggerDetailRespVO detail = new TaggerDetailRespVO();
        detail.setTagger(convertToRespVO(tagger));
        detail.setVersions(taggerVersionRepository.selectByTaggerId(id).stream()
                .map(this::convertVersionToRespVO).collect(Collectors.toList()));
        detail.setScopes(taggerScopeRepository.selectByTaggerId(id).stream()
                .map(this::convertScopeToRespVO).collect(Collectors.toList()));
        detail.setTagCodes(taggerTagService.list(tagger.getTaggerCode()));
        return detail;
    }

    /**
     * 分页列表（G1 列表页）：keyword 模糊匹配 tagger_code / tagger_name / owner，statuses 精确过滤，
     * 另支持按标签反查（tagCode，可再叠加 tagValue 收窄到具体取值）。
     * <p>
     * 反查走 tagger_tag 的 tag_code 部分索引，一次 GROUP BY 取回命中的 tagger_code 白名单，
     * 再作为 IN 条件参与分页与计数，保证 total 与 rows 出自同一份命中集合；命中为空直接返回空页，不查主表。
     * 「标签个数」按当页 tagger_code 集合再做一次 GROUP BY 批量补齐，避免逐行查询。
     *
     * @param tagValue 仅在 tagCode 非空时生效；单传 tagValue 属于参数非法（31012）
     */
    public TaggerPageRespVO pageQuery(String keyword, List<String> statuses, String tagCode, String tagValue,
                                      int pageNo, int pageSize) {
        boolean tagCodePresent = tagCode != null && !tagCode.isBlank();
        boolean tagValuePresent = tagValue != null && !tagValue.isBlank();
        if (tagValuePresent && !tagCodePresent) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "tagValue 必须与 tagCode 一起传");
        }
        int size = Math.min(Math.max(pageSize, MIN_PAGE_SIZE), MAX_PAGE_SIZE);
        int offset = Math.max(pageNo - FIRST_PAGE_NO, 0) * size;

        List<String> hitTaggerCodes = null;
        if (tagCodePresent) {
            hitTaggerCodes = taggerTagService.listTaggerCodesByTag(tagCode, tagValue);
            if (hitTaggerCodes.isEmpty()) {
                return emptyPage();
            }
        }

        long total = taggerRepository.selectPageCount(keyword, statuses, hitTaggerCodes);
        if (total == 0) {
            return emptyPage();
        }
        List<TaggerDO> rows = taggerRepository.selectPage(keyword, statuses, hitTaggerCodes, size, offset);
        Map<String, Integer> tagCntMap = taggerTagService.countTagCntByTaggerCodes(
                rows.stream().map(TaggerDO::getTaggerCode).collect(Collectors.toList()));

        TaggerPageRespVO result = new TaggerPageRespVO();
        result.setTotal(total);
        result.setRows(rows.stream().map(row -> {
            TaggerRespVO respVO = convertToRespVO(row);
            respVO.setTagCnt(tagCntMap.getOrDefault(row.getTaggerCode(), 0));
            return respVO;
        }).collect(Collectors.toList()));
        return result;
    }

    private TaggerPageRespVO emptyPage() {
        TaggerPageRespVO result = new TaggerPageRespVO();
        result.setTotal(0L);
        result.setRows(List.of());
        return result;
    }

    /**
     * 上线前置校验复用点：供判定引擎 / 发起校验按需引用（当前 P0 内部使用）
     */
    public TaggerDO requireOnlineTagger(Long id) {
        TaggerDO tagger = requireTagger(id);
        if (!TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_STATE_INVALID,
                    "tagger 未上线: " + tagger.getTaggerCode());
        }
        return tagger;
    }

    private TaggerDO requireTagger(Long id) {
        TaggerDO tagger = taggerRepository.selectById(id);
        if (tagger == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + id);
        }
        return tagger;
    }

    // ==================== DO → VO 转换 ====================

    private TaggerRespVO convertToRespVO(TaggerDO source) {
        TaggerRespVO target = new TaggerRespVO();
        BeanUtils.copyProperties(source, target);
        target.setPipelineName(resolvePipelineName(target.getPipelineId()));
        return target;
    }

    /**
     * 按 pipelineId 从 known-pipelines 匹配名称，未命中返回 null
     */
    private String resolvePipelineName(String pipelineId) {
        if (pipelineId == null || pipelineId.isBlank()) {
            return null;
        }
        return taggerProperties.getPlatform().getKnownPipelines().stream()
                .filter(p -> pipelineId.equals(p.getPipelineId()))
                .findFirst()
                .map(TaggerProperties.KnownPipeline::getPipelineName)
                .orElse(null);
    }

    private TaggerVersionRespVO convertVersionToRespVO(TaggerVersionDO source) {
        TaggerVersionRespVO target = new TaggerVersionRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }

    private TaggerScopeRespVO convertScopeToRespVO(TaggerScopeDO source) {
        TaggerScopeRespVO target = new TaggerScopeRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }
}

package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.TaggerCoverageStatDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.mapper.TaggerCoverageStatMapper;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/**
 * 覆盖率快照服务（D-02 / §4.4 / §4.8）。
 * <p>
 * 数仓 T+1 完整发布覆盖率快照，本系统只导入与展示，不参与在线发起判定。核心口径不变量：
 * <ul>
 *   <li>只消费已完整发布的不可变批次（{@code complete_flag=TRUE}）；半成品批次不覆盖最近成功快照。</li>
 *   <li>统计单位为 (clip_no, tagger_id) 需求；缺口 G = M + S = N − C，取自同一快照，不读当前应用 gap 数。</li>
 *   <li>覆盖率 = C / N；N = 0 显示「—（无适用数据）」而非 100%；无完整快照显示「待统计」。</li>
 *   <li>快照 target_version 与当前 ACTIVE 不一致时标「旧配置统计」，不拿旧比例冒充新版本覆盖率。</li>
 *   <li>跨来源 / 跨版本汇总按 sum(C)/sum(N) 的需求数口径，不直接平均各分片百分比。</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerCoverageService {

    /** N = 0 时的覆盖率展示（不是 100%，D-02） */
    private static final String NO_DATA_DISPLAY = "—（无适用数据）";
    /** 无完整快照时的展示 */
    private static final String PENDING_DISPLAY = "待统计";

    private final TaggerCoverageStatMapper coverageStatMapper;
    private final TaggerRepository taggerRepository;
    private final TaggerVersionRepository taggerVersionRepository;

    // ============ 导入（数仓 T+1 完整发布） ============

    /**
     * 导入一批覆盖率快照（D-02 / §4.8）：按 UK(snapshot_id, tagger_id, source_type, target_version) 幂等 upsert；
     * 同一快照重复导入不重复累计。{@code completeFlag} 为发布完整性标记——仅 TRUE 的批次会被展示消费，
     * 半成品（FALSE）先落库但不覆盖最近成功快照的展示结果（{@link #getCoverage} 只取 complete_flag=TRUE）。
     *
     * @return 处理行数
     */
    public int importSnapshot(TaggerCoverageImportReqVO request) {
        if (request == null || request.getSnapshotId() == null || request.getSnapshotId().isBlank()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "快照标识 snapshotId 不能为空");
        }
        List<TaggerCoverageImportReqVO.Row> rows = request.getRows();
        if (rows == null || rows.isEmpty()) {
            return 0;
        }
        boolean completeFlag = request.getCompleteFlag() != null && request.getCompleteFlag();
        int count = 0;
        for (TaggerCoverageImportReqVO.Row row : rows) {
            if (row.getTaggerId() == null) {
                throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "快照行缺少 taggerId");
            }
            TaggerCoverageStatDO stat = new TaggerCoverageStatDO();
            stat.setSnapshotId(request.getSnapshotId());
            stat.setTaggerId(row.getTaggerId());
            stat.setSourceType(row.getSourceType());
            stat.setClipTimeFrom(row.getClipTimeFrom());
            stat.setClipTimeTo(row.getClipTimeTo());
            stat.setTargetVersion(row.getTargetVersion());
            stat.setRequiredN(nvl(row.getRequiredN()));
            stat.setAchievedC(nvl(row.getAchievedC()));
            stat.setMissingM(nvl(row.getMissingM()));
            stat.setStaleS(nvl(row.getStaleS()));
            stat.setStatTime(row.getStatTime());
            stat.setFactWatermark(row.getFactWatermark());
            stat.setGeneratedAt(row.getGeneratedAt());
            stat.setCompleteFlag(completeFlag);
            coverageStatMapper.upsert(stat);
            count++;
        }
        log.info("[TaggerCoverageService] 导入覆盖率快照, snapshotId={}, rows={}, completeFlag={}",
                request.getSnapshotId(), count, completeFlag);
        return count;
    }

    // ============ 展示口径 ============

    /**
     * 某 tagger 覆盖率展示（G 页面）：取最新一批已完整发布快照，逐分片计算 C/N，与当前 ACTIVE 比对标旧配置；
     * 无完整快照返回「待统计」。汇总按 sum(C)/sum(N) 的需求数口径。
     */
    public TaggerCoverageRespVO getCoverage(Long taggerId) {
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        if (tagger == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + taggerId);
        }
        TaggerVersionDO active = taggerVersionRepository.selectActiveByTaggerId(taggerId);
        String activeVersion = active != null ? active.getVersion() : null;

        TaggerCoverageRespVO vo = new TaggerCoverageRespVO();
        vo.setTaggerId(taggerId);
        vo.setTaggerCode(tagger.getTaggerCode());
        vo.setCurrentActiveVersion(activeVersion);

        List<TaggerCoverageStatDO> stats = coverageStatMapper.selectLatestByTaggerId(taggerId);
        if (stats == null || stats.isEmpty()) {
            // 无完整快照：待统计（禁止因应用 gap 为空显示 100%，D-02）
            vo.setHasCompleteSnapshot(false);
            vo.setOverallCoverageDisplay(PENDING_DISPLAY);
            vo.setItems(List.of());
            return vo;
        }
        vo.setHasCompleteSnapshot(true);
        TaggerCoverageStatDO head = stats.get(0);
        vo.setSnapshotId(head.getSnapshotId());
        vo.setGeneratedAt(head.getGeneratedAt());
        vo.setStatTime(head.getStatTime());
        vo.setFactWatermark(head.getFactWatermark());

        List<TaggerCoverageRespVO.Item> items = new ArrayList<>(stats.size());
        long sumN = 0;
        long sumC = 0;
        boolean anyCurrentConfig = false;
        for (TaggerCoverageStatDO stat : stats) {
            long n = nvl(stat.getRequiredN());
            long c = nvl(stat.getAchievedC());
            long m = nvl(stat.getMissingM());
            long s = nvl(stat.getStaleS());
            boolean staleConfig = activeVersion != null && stat.getTargetVersion() != null
                    && !activeVersion.equals(stat.getTargetVersion());

            TaggerCoverageRespVO.Item item = new TaggerCoverageRespVO.Item();
            item.setSourceType(stat.getSourceType());
            item.setTargetVersion(stat.getTargetVersion());
            item.setRequiredN(n);
            item.setAchievedC(c);
            item.setMissingM(m);
            item.setStaleS(s);
            item.setGapG(m + s);
            item.setStaleConfig(staleConfig);
            item.setStatLabel(staleConfig ? "旧配置统计" : "当前口径");
            item.setCoverageRate(rate(c, n));
            item.setCoverageRateDisplay(rateDisplay(c, n));
            items.add(item);

            // 汇总只累计当前口径分片；旧配置分片不并入当前版本覆盖率（D-02）
            if (!staleConfig) {
                sumN += n;
                sumC += c;
                anyCurrentConfig = true;
            }
        }
        vo.setItems(items);
        if (!anyCurrentConfig) {
            // 全部分片均为旧配置：当前口径待统计
            vo.setOverallCoverageDisplay(PENDING_DISPLAY);
        } else {
            vo.setOverallRequiredN(sumN);
            vo.setOverallAchievedC(sumC);
            vo.setOverallCoverageRate(rate(sumC, sumN));
            vo.setOverallCoverageDisplay(rateDisplay(sumC, sumN));
        }
        return vo;
    }

    /** 覆盖率数值：N=0 返回 null（无适用数据），否则 C/N（0~1，四位小数） */
    private static Double rate(long c, long n) {
        if (n <= 0) {
            return null;
        }
        return BigDecimal.valueOf(c).divide(BigDecimal.valueOf(n), 4, RoundingMode.HALF_UP).doubleValue();
    }

    /** 覆盖率展示：N=0 返回「—（无适用数据）」，否则百分比两位小数 */
    private static String rateDisplay(long c, long n) {
        if (n <= 0) {
            return NO_DATA_DISPLAY;
        }
        BigDecimal pct = BigDecimal.valueOf(c).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(n), 2, RoundingMode.HALF_UP);
        return pct.toPlainString() + "%";
    }

    private static long nvl(Long v) {
        return v != null ? v : 0L;
    }
}

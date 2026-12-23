package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.SearchApplicationService;
import com.deepway.mining.application.SearchApplicationService.ClipSearchItem;
import com.deepway.mining.application.SearchApplicationService.ClipSearchRequest;
import com.deepway.mining.application.SearchApplicationService.ClipSearchResponse;
import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.deepway.mining.common.ApiTypes.PageResult;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.FrameDocument;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import com.deepway.mining.domain.MiningDomain.SearchHistoryRecord;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 面向数据闭环门户（数据挖掘后端内网调用）的语义召回与检索历史接口。
 * 与本地调试用的 /api/search/** 分开：这里固定 clip 维度出参、按调用方用户隔离历史，不暴露策略参数。
 *
 * 第一阶段召回仅支持文本查询（整段驾驶行为检索）：契约里的 imageBase64/imageUrl 为预留字段，
 * 传图不生效 —— clip 表没有图片向量列（image_vec），以图搜 clip 物理上走不通，需另开帧召回链路。
 */
@RestController
@RequestMapping("/api/internal/semantic")
public class InternalSemanticController {
    private static final String ANONYMOUS = "anonymous";
    /** 与 mining_search_history.user_id VARCHAR(64) 对齐：超长会被列宽拒绝，历史静默丢失。 */
    private static final int MAX_USER_ID_LEN = 64;

    private final SearchApplicationService search;
    private final String clipIndexCode;
    private final String frameIndexCode;
    private final int maxTopK;

    public InternalSemanticController(
            SearchApplicationService search,
            @Value("${mining.internal.clip-index-code:selectdb-front-wide-clip-qwen3}") String clipIndexCode,
            @Value("${mining.internal.frame-index-code:selectdb-front-wide-qwen3}") String frameIndexCode,
            @Value("${mining.search.max-top-k:500}") int maxTopK
    ) {
        this.search = search;
        this.clipIndexCode = clipIndexCode;
        this.frameIndexCode = frameIndexCode;
        this.maxTopK = maxTopK;
    }

    @PostMapping("/recall")
    public ApiResponse<RecallResponse> recall(
            @RequestHeader(value = "X-Mining-User-Id", required = false) String headerUserId,
            @RequestBody(required = false) RecallRequest req
    ) {
        if (req == null) {
            throw new DomainException("INVALID_ARGUMENT", "请求体不能为空");
        }
        if (req.clipStartTime() == null || req.clipStartTime().isBlank()) {
            throw new DomainException("INVALID_ARGUMENT", "clipStartTime 必填（片段起始时间窗，用于分区裁剪）");
        }
        boolean hasText = req.queryText() != null && !req.queryText().isBlank();
        boolean hasImage = isNotBlank(req.imageBase64()) || isNotBlank(req.imageUrl());
        if (!hasText) {
            throw new DomainException("INVALID_ARGUMENT", hasImage
                    ? "对内召回第一阶段只支持文本查询（整段行为检索），imageBase64/imageUrl 为预留字段"
                    : "queryText 必填");
        }

        String[] window = ClipTimeWindow.window(req.clipStartTime(), req.clipEndTime());

        ScalarFilter filter = new ScalarFilter(
                null, null, blankToNull(req.clipId()), null, null, null, null, null, null, null, null, null,
                null, null, null, Map.of(), window[0], window[1]
        );

        String caller = validatedUserId(headerUserId) != null ? validatedUserId(headerUserId) : ANONYMOUS;
        ClipSearchResponse resp = search.searchClips(new ClipSearchRequest(
                clipIndexCode, frameIndexCode, null, null, req.queryText().trim(), null, filter, req.topK(), caller
        ));

        List<String> warnings = new ArrayList<>(resp.warnings());
        // 生效上限与 SearchApplicationService.clampTopK 同口径（构造时 Math.max(10, ...)），
        // 否则调用方传 1000 只拿到 500 还以为是数据不够
        int effectiveMaxTopK = Math.max(10, maxTopK);
        if (req.topK() != null && req.topK() > effectiveMaxTopK) {
            warnings.add("请求 topK=" + req.topK() + " 超过上限 " + effectiveMaxTopK
                    + "，已按 " + effectiveMaxTopK + " 召回（可用 MINING_SEARCH_MAX_TOP_K 调整）");
        }
        if (hasImage) {
            warnings.add("已忽略图片入参：对内召回第一阶段只走整段行为文本检索");
        }
        if (!resp.items().isEmpty()) {
            warnings.add("命中帧列表为所属 clip 的时序补齐帧，帧级 score 沿用该 clip 的融合分（物理表无帧级召回得分）");
        }

        List<RecallClip> items = resp.items().stream().map(InternalSemanticController::toRecallClip).toList();
        return ApiResponse.ok(new RecallResponse(items, resp.latency().totalMs(), warnings));
    }

    @GetMapping("/history")
    public ApiResponse<PageResult<SearchHistoryRecord>> history(
            @RequestHeader(value = "X-Mining-User-Id", required = false) String headerUserId,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize,
            @RequestParam(value = "userId", required = false) String userId
    ) {
        return ApiResponse.ok(search.listHistory(page, pageSize, requireUserId(userId, headerUserId)));
    }

    @GetMapping("/history/{id}")
    public ApiResponse<SearchHistoryRecord> historyDetail(
            @RequestHeader(value = "X-Mining-User-Id", required = false) String headerUserId,
            @RequestParam(value = "userId", required = false) String userId,
            @PathVariable Long id
    ) {
        String target = requireUserId(userId, headerUserId);
        SearchHistoryRecord record = search.requireHistory(id);
        if (!target.equals(record.userId())) {
            // 与「不存在」回同一个码，避免调用方用 403/404 差异探测别人的记录在不在
            throw new DomainException("HISTORY_NOT_FOUND", "检索历史不存在：" + id);
        }
        return ApiResponse.ok(record);
    }

    /** 对内历史一律按人隔离：userId 必填（参数优先，其次请求头），且不得长过列宽。 */
    private static String requireUserId(String paramUserId, String headerUserId) {
        String target = validatedUserId(paramUserId) != null ? validatedUserId(paramUserId)
                : validatedUserId(headerUserId);
        if (target == null) {
            throw new DomainException("INVALID_ARGUMENT",
                    "对内历史查询必须指定 userId（或用 X-Mining-User-Id 请求头），避免跨用户串看检索记录");
        }
        return target;
    }

    private static String validatedUserId(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (value.length() > MAX_USER_ID_LEN) {
            throw new DomainException("INVALID_ARGUMENT",
                    "用户标识需在 " + MAX_USER_ID_LEN + " 字符内，当前 " + value.length() + " 字符");
        }
        return value;
    }

    private static RecallClip toRecallClip(ClipSearchItem item) {
        FrameDocument clip = item.clip();
        List<RecallFrame> frames = item.frames().stream()
                .map(f -> new RecallFrame(
                        f.frameTs(), f.frameOffsetMs(), f.cameraView(), f.frameUri(),
                        item.finalScore(), f.captionZh()
                ))
                .toList();
        return new RecallClip(
                clip.clipId(),
                firstNonBlank(clip.clipStartTs(), clip.frameTs()),
                clip.clipEndTs(),
                item.finalScore(),
                frames.size(),
                frames
        );
    }

    private static boolean isNotBlank(String s) {
        return s != null && !s.isBlank();
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String firstNonBlank(String a, String b) {
        return isNotBlank(a) ? a : b;
    }

    // ==================== 对内契约 DTO ====================

    public record RecallRequest(
            String queryText,
            // 以下两个图片字段为契约预留，第一阶段不生效（见类注释）；只给图不给文本回 400
            String imageBase64,
            String imageUrl,
            String clipStartTime,
            String clipEndTime,
            String clipId,
            Integer topK
    ) {}

    public record RecallFrame(
            String frameTs,
            Integer frameOffsetMs,
            String cameraView,
            String frameUri,
            double score,
            String captionZh
    ) {}

    public record RecallClip(
            String clipId,
            String clipStartTime,
            String clipEndTime,
            double score,
            int frameCount,
            List<RecallFrame> frames
    ) {}

    public record RecallResponse(
            List<RecallClip> items,
            long latencyMs,
            List<String> warnings
    ) {}
}

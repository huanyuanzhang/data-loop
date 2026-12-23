package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.SearchApplicationService;
import com.deepway.mining.application.SearchApplicationService.*;
import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.deepway.mining.common.ApiTypes.PageResult;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import com.deepway.mining.domain.MiningDomain.SearchHistoryRecord;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.Base64;

/**
 * 多模态检索与 A/B 效果对比 REST Controller。
 */
@RestController
@RequestMapping("/api/search")
public class SearchController {
    private final SearchApplicationService search;
    private final ObjectMapper json;

    public SearchController(SearchApplicationService search, ObjectMapper json) {
        this.search = search;
        this.json = json;
    }

    @PostMapping("/text")
    public ApiResponse<SearchResponse> searchByText(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestBody TextSearchRequest request) {
        return ApiResponse.ok(search.searchByText(request, RequestIdentities.validatedUserId(headerUserId)));
    }

    @PostMapping("/clip")
    public ApiResponse<ClipSearchResponse> searchClips(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestBody ClipSearchRequest request) {
        // 身份以 token 过滤器注入的真实值为准；鉴权关闭的本地调试台才允许退回 body 自声明
        String caller = RequestIdentities.validatedUserId(headerUserId);
        if (caller == null) {
            caller = RequestIdentities.validatedUserId(request.userId());
        }
        return ApiResponse.ok(search.searchClips(new ClipSearchRequest(
                request.indexCode(), request.frameIndexCode(), request.strategyCode(), request.strategyOverride(),
                request.queryText(), request.instruction(), request.filter(), request.topK(), caller)));
    }

    @PostMapping("/image")
    public ApiResponse<SearchResponse> searchByImage(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestBody ImageSearchRequest request) {
        return ApiResponse.ok(search.searchByImage(request, RequestIdentities.validatedUserId(headerUserId)));
    }

    @PostMapping(value = "/image/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<SearchResponse> searchByUploadedImage(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestParam(value = "indexCode", required = false) String indexCode,
            @RequestPart("file") MultipartFile file,
            @RequestParam(value = "queryText", required = false) String queryText,
            @RequestParam(value = "instruction", required = false) String instruction,
            @RequestParam(value = "filterJson", required = false) String filterJson,
            @RequestParam(value = "topK", required = false) Integer topK
    ) {
        if (file == null || file.isEmpty()) {
            throw new DomainException("INVALID_QUERY", "上传图片不能为空");
        }
        try {
            String contentType = file.getContentType();
            if (contentType == null || !contentType.startsWith("image/")) {
                contentType = "image/jpeg";
            }
            String dataUri = "data:" + contentType + ";base64," + Base64.getEncoder().encodeToString(file.getBytes());
            ScalarFilter filter = (filterJson == null || filterJson.isBlank())
                    ? null
                    : json.readValue(filterJson, ScalarFilter.class);
            return ApiResponse.ok(search.searchByImage(new ImageSearchRequest(
                    indexCode, dataUri, null, null, queryText, instruction, filter, topK
            ), RequestIdentities.validatedUserId(headerUserId)));
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("INVALID_QUERY", "读取上传图片失败：" + ex.getMessage());
        }
    }

    @PostMapping("/compare")
    public ApiResponse<CompareResponse> compare(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestBody CompareRequest request) {
        return ApiResponse.ok(search.compare(request, RequestIdentities.validatedUserId(headerUserId)));
    }

    @GetMapping("/history")
    public ApiResponse<PageResult<SearchHistoryRecord>> history(
            @RequestHeader(value = PortalTokenAuthFilter.USER_ID_HEADER, required = false) String headerUserId,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize
    ) {
        // 门户直连时过滤器已注入真实身份，历史按用户隔离；
        // 鉴权关闭的本地调试台不带该头，维持全员可见的调试口径
        return ApiResponse.ok(search.listHistory(page, pageSize, RequestIdentities.validatedUserId(headerUserId)));
    }
}

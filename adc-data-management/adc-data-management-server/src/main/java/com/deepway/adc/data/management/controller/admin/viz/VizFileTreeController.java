package com.deepway.adc.data.management.controller.admin.viz;

import com.deepway.adc.data.management.controller.admin.viz.vo.TreeNodeVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.VizArchiveSyncReqVO;
import com.deepway.adc.data.management.service.viz.VizFileTreeService;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 物理文件树控制器（无登录态）
 *
 * <p>仅浏览物理文件（json/csv/parquet/tar/db3 等），不展开 payload.tar 内部成员；
 * 图片/点云成员由 clips/member 系列接口负责。本地实现用 resolve + 前缀校验防止目录穿越；
 * BOS 仅拼接对象 key，不落地磁盘。</p>
 */
@Tag(name = "可视化 - 物理文件树")
@RestController
@RequestMapping("/data/viz/clips")
@PermitAll
@RequiredArgsConstructor
public class VizFileTreeController {

    private final VizFileTreeService vizFileTreeService;

    @GetMapping("/tree")
    @Operation(summary = "返回 clipRoot 下的物理文件树（本地递归 / BOS 对象列表）")
    public CommonResult<List<TreeNodeVO>> getTree(@RequestParam("clipRoot") String clipRoot) {
        return success(vizFileTreeService.getTree(clipRoot));
    }

    @GetMapping("/list")
    @Operation(summary = "列举 clip 目录下指定前缀的全部对象 key（BOS，返回相对 clipRoot 的 key）")
    public CommonResult<List<String>> listKeys(@RequestParam("clipRoot") String clipRoot,
                                               @RequestParam("prefix") String prefix) {
        return success(vizFileTreeService.listKeys(clipRoot, prefix));
    }

    @PostMapping("/archive/sync")
    @Operation(summary = "归档目录同步：按期望集批量删除孤儿对象（BOS，后端全权限代办列举+删除）")
    public CommonResult<List<String>> syncArchive(@RequestBody VizArchiveSyncReqVO req) {
        return success(vizFileTreeService
                .syncArchive(req.clipRoot(), req.prefix(), req.expectedKeys()).deletedKeys());
    }

    @PostMapping("/download-zip")
    @Operation(summary = "批量打包下载（目录自动展开；流式 zip，内存占用与总量无关）")
    public void downloadZip(@RequestParam("clipRoot") String clipRoot,
                            @RequestParam("paths") List<String> paths,
                            HttpServletResponse response) throws IOException {
        // 表单（form-encoded）提交：前端隐藏表单 + 同名 paths 字段提交多个路径，
        // Spring 自动聚合为 List。先在写响应前完成全部校验（参数/穿越/存在性/规模上限），
        // 失败走全局异常处理返回 JSON；校验通过后才设置下载头并开始流式输出
        VizFileTreeService.ZipPlan plan = vizFileTreeService.planZipDownload(clipRoot, paths);

        String root = clipRoot.trim().replaceAll("/+$", "");
        String zipName = root.contains("/") ? root.substring(root.lastIndexOf('/') + 1) : "files";
        response.setStatus(HttpServletResponse.SC_OK);
        response.setContentType("application/zip");
        // 流式传输：无法预知压缩后总长，不设 Content-Length（浏览器下载栏按未知长度处理）
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(zipName + ".zip", StandardCharsets.UTF_8).build().toString());

        vizFileTreeService.writeZip(root, plan, response.getOutputStream());
    }

    @GetMapping("/file")
    @Operation(summary = "读取/下载单个物理文件（本地直读 / BOS 对象直读；download=1 触发浏览器下载）")
    public ResponseEntity<?> getFile(@RequestParam("clipRoot") String clipRoot,
                                     @RequestParam("path") String path,
                                     @RequestParam(value = "download", required = false) String download) {
        VizFileTreeService.VizFile file = vizFileTreeService.getFile(clipRoot, path);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(file.contentType()));
        if (file.size() > 0) {
            headers.setContentLength(file.size());
        }
        if ("1".equals(download)) {
            String name = path.contains("/") ? path.substring(path.lastIndexOf('/') + 1) : path;
            headers.setContentDisposition(ContentDisposition.attachment()
                    .filename(name, StandardCharsets.UTF_8)
                    .build());
        }

        if (file.isLocal()) {
            return ResponseEntity.ok().headers(headers)
                    .body(new FileSystemResource(file.localPath()));
        }
        return ResponseEntity.ok().headers(headers)
                .body(new InputStreamResource(new java.io.ByteArrayInputStream(file.bytes())));
    }
}

package com.deepway.adc.data.management.service.viz;

import com.baidubce.services.bos.model.BosObject;
import com.baidubce.services.bos.model.BosObjectSummary;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.deepway.adc.data.management.controller.admin.viz.vo.TreeNodeVO;
import com.deepway.adc.data.management.framework.viz.bos.VizBosIo;
import com.deepway.adc.data.management.service.viz.source.ClipSourceFactory;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * 物理文件树服务
 *
 * <p>GET /admin-api/data/viz/clips/tree → 返回 clipRoot 下的物理文件树（本地递归 / BOS 对象列表）</p>
 * <p>GET /admin-api/data/viz/clips/file → 读取/下载单个物理文件（本地直读 / BOS 对象直读）</p>
 *
 * <p>数据范围：与 clip-viewer 的「资源文件」目录树一致，仅浏览物理文件（json/csv/parquet/tar/db3 等），
 * 不展开 payload.tar 内部成员；图片/点云成员由 clips/member 系列接口负责。</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class VizFileTreeService {

    /** 本地目录树递归深度上限，避免异常深目录拖垮请求 */
    private static final int MAX_DEPTH = 12;

    /** 批量打包单次请求文件数上限（防误选整个桶级目录 / 恶意请求拖垮服务） */
    private static final int ZIP_MAX_FILES = 500;

    /** 批量打包单次请求总字节上限（20GB；仅约束单请求规模，内存占用与此无关——全程流式） */
    private static final long ZIP_MAX_TOTAL_BYTES = 20L * 1024 * 1024 * 1024;

    /** zip 流式拷贝缓冲（固定 64KB：内存占用与文件总量无关） */
    private static final int ZIP_COPY_BUFFER = 64 * 1024;

    /** 归档同步删除白名单：仅允许删除 GT 快速标注归档目录下的对象（前端期望前缀以此为根） */
    private static final String DELETE_ALLOWED_PREFIX = "gt/fz_quick_label/";

    /** 常见扩展名 → Content-Type 映射（文件预览/下载用） */
    private static final Map<String, String> MIME = buildMime();

    /** 文件读取结果：local 为本地路径（流式输出），bos 为全量字节 */
    public record VizFile(Path localPath, byte[] bytes, String contentType, long size) {

        public boolean isLocal() {
            return localPath != null;
        }
    }

    private final VizBosIo bos;

    /** 返回 clipRoot 下的物理文件树 */
    public List<TreeNodeVO> getTree(String clipRoot) {
        if (clipRoot == null || clipRoot.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 clipRoot 参数");
        }
        String root = clipRoot.trim().replaceAll("/+$", "");
        return ClipSourceFactory.isBosPath(root) ? buildBosTreeFor(root) : buildLocalTree(Paths.get(root));
    }

    /**
     * 列举 clip 目录下指定相对前缀的全部对象（仅支持 BOS）
     *
     * <p>GT 归档全量重建专用：前端 STS 凭证只有对象级权限（无桶级 LIST），
     * 由后端全权限凭证代为列举，避免给前端下发桶级列表权限。
     *
     * @param clipRoot  clip 根路径（bos:/bucket/clips/.../clip_xxx）
     * @param relPrefix 相对 clipRoot 的前缀（如 gt/fz_quick_label/v1/）
     * @return 相对 clipRoot 的对象 key 列表（如 gt/fz_quick_label/v1/xxx.json）
     */
    public List<String> listKeys(String clipRoot, String relPrefix) {
        if (clipRoot == null || clipRoot.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 clipRoot 参数");
        }
        if (relPrefix == null || relPrefix.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 prefix 参数");
        }
        String root = clipRoot.trim().replaceAll("/+$", "");
        if (!ClipSourceFactory.isBosPath(root)) {
            throw new ServiceException(400, "clipRoot 需为 BOS 路径（bos:/bucket/key）");
        }
        // 防目录穿越：前缀不允许 ..
        String rel = relPrefix.trim().replaceAll("^/+", "");
        if (rel.contains("..")) {
            throw new ServiceException(400, "prefix 不允许包含 ..");
        }
        String[] bk = VizBosIo.parseBosUri(root);
        String prefix = bk[1] + "/" + rel;
        List<VizBosIo.BosObjectLite> objects = bos.listObjects(bk[0], prefix);
        String clipPrefix = bk[1] + "/";
        List<String> keys = new ArrayList<>();
        for (VizBosIo.BosObjectLite o : objects) {
            if (o.key().startsWith(clipPrefix)) {
                keys.add(o.key().substring(clipPrefix.length()));
            }
        }
        return keys;
    }

    /** 归档目录同步结果：实际删除的孤儿对象 key（相对 clipRoot） */
    public record ArchiveSyncResult(List<String> deletedKeys) {
    }

    /**
     * 归档目录同步：按「期望集」清理孤儿对象（仅支持 BOS）
     *
     * <p>GT 归档全量重建的删除环节：前端算出主文件内容对应的期望文件集，
     * 由后端列举实际文件、取差集（孤儿 = 实际 − 期望）后批量删除。
     * 前端直连 DELETE 受桶 CORS 限制（未放行 DELETE 方法），且无桶级权限，
     * 故列举与删除统一由后端全权限凭证代办。
     *
     * @param clipRoot     clip 根路径（bos:/bucket/clips/.../clip_xxx）
     * @param relPrefix    相对 clipRoot 的归档前缀（如 gt/fz_quick_label/v1/）
     * @param expectedKeys 期望保留的对象 key（相对 clipRoot，如 gt/fz_quick_label/v1/xxx.json）
     * @return 实际删除的孤儿对象 key（相对 clipRoot）
     */
    public ArchiveSyncResult syncArchive(String clipRoot, String relPrefix, List<String> expectedKeys) {
        if (clipRoot == null || clipRoot.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 clipRoot 参数");
        }
        if (relPrefix == null || relPrefix.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 prefix 参数");
        }
        String root = clipRoot.trim().replaceAll("/+$", "");
        if (!ClipSourceFactory.isBosPath(root)) {
            throw new ServiceException(400, "clipRoot 需为 BOS 路径（bos:/bucket/key）");
        }
        // 防目录穿越：前缀与期望 key 均不允许 ..；期望 key 必须落在前缀内
        String rel = relPrefix.trim().replaceAll("^/+", "");
        if (rel.contains("..")) {
            throw new ServiceException(400, "prefix 不允许包含 ..");
        }
        // 删除范围白名单：仅允许删除 GT 快速标注归档目录（防止误传空 prefix / rawdata 等清掉整个桶）
        if (!rel.startsWith(DELETE_ALLOWED_PREFIX)) {
            throw new ServiceException(400, "仅允许删除归档目录 " + DELETE_ALLOWED_PREFIX + " 下的对象，收到: " + rel);
        }
        // clipRoot 深度约束：桶内 key 至少 2 级（如 clips/xxx），防止传顶层路径放大删除范围
        String[] rootParts = VizBosIo.parseBosUri(root);
        long depth = java.util.Arrays.stream(rootParts[1].split("/")).filter(s -> !s.isEmpty()).count();
        if (depth < 2) {
            throw new ServiceException(400, "clipRoot 桶内路径深度不足（至少 2 级），收到: " + root);
        }
        List<String> expected = expectedKeys == null ? List.of() : expectedKeys;
        for (String key : expected) {
            if (key == null || key.contains("..") || !key.startsWith(rel)) {
                throw new ServiceException(400, "expectedKeys 非法（须在 prefix 内且不含 ..）: " + key);
            }
        }

        // 实际 − 期望 = 孤儿（全部物理删除；期望集为空 = 清空整个归档前缀）
        List<String> existingKeys = listKeys(root, rel);
        List<String> orphans = new ArrayList<>(existingKeys);
        orphans.removeAll(new java.util.HashSet<>(expected));

        if (orphans.isEmpty()) {
            return new ArchiveSyncResult(List.of());
        }
        // listKeys 返回的是相对 clipRoot 的 key，删除需拼回桶内完整 key（clipRootKey + 相对 key）
        String[] bk = VizBosIo.parseBosUri(root);
        String clipKeyPrefix = bk[1].isEmpty() ? "" : bk[1] + "/";
        List<String> fullKeys = orphans.stream().map(k -> clipKeyPrefix + k).toList();
        VizBosIo.DeleteResult result = bos.deleteObjects(bk[0], fullKeys);
        if (!result.failures().isEmpty()) {
            // 透出 BOS 真实错误码（AccessDenied = AK 无 DeleteObject 权限等），便于定位
            log.warn("[syncArchive][部分孤儿删除失败 clipRoot={} failures={}]", root, result.failures());
            VizBosIo.DeleteFailure first = result.failures().get(0);
            throw new ServiceException(500, String.format(
                    "归档文件删除失败（%d/%d 个），BOS 错误码: %s，示例: %s",
                    result.failures().size(), orphans.size(), first.code(), first.message()));
        }
        log.info("[syncArchive][归档同步完成 clipRoot={} 删除孤儿 {} 个]", root, result.deletedKeys().size());
        return new ArchiveSyncResult(result.deletedKeys());
    }

    /** 读取单个物理文件（支持 download=1；本地/BOS） */
    public VizFile getFile(String clipRoot, String rel) {
        if (clipRoot == null || clipRoot.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 clipRoot 参数");
        }
        if (rel == null || rel.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 path 参数");
        }
        String root = clipRoot.trim().replaceAll("/+$", "");

        if (ClipSourceFactory.isBosPath(root)) {
            return serveBosFile(root, rel);
        }
        return serveLocalFile(root, rel);
    }

    // ==================== 批量打包下载（流式 zip） ====================

    /**
     * 打包计划：展开后的文件相对路径集合 + 总字节数
     *
     * <p>在写响应之前完成全部校验（参数/穿越/存在性/规模上限），
     * 校验失败可正常返回 JSON 错误，不会污染已开始的 zip 流。
     */
    public record ZipPlan(List<String> rels, long totalBytes) {
    }

    /**
     * 打包规划：参数校验 + 目录递归展开 + 文件数/总大小上限校验（均在写响应前完成）
     *
     * <p>目录入参自动展开为其下全部文件；文件与目录可混传，重复合并去重。
     *
     * @param clipRoot  clip 根路径（本地绝对路径 或 bos:/bucket/key）
     * @param relPaths  相对 clipRoot 的文件/目录路径列表
     * @return 展开后的文件清单（相对路径，保持请求顺序）与总字节数
     */
    public ZipPlan planZipDownload(String clipRoot, List<String> relPaths) {
        if (clipRoot == null || clipRoot.trim().isEmpty()) {
            throw new ServiceException(400, "缺少 clipRoot 参数");
        }
        if (relPaths == null || relPaths.isEmpty()) {
            throw new ServiceException(400, "缺少 paths 参数");
        }
        String root = clipRoot.trim().replaceAll("/+$", "");
        boolean isBos = ClipSourceFactory.isBosPath(root);

        // 累加器：收集文件清单与总大小，每次加入即校验上限（超限时列举过程中立即短路，
        // 避免先完整列举巨大目录才拒绝）；LinkedHashSet 按请求顺序去重
        ZipAccumulator acc = new ZipAccumulator();

        if (isBos) {
            String[] bk = VizBosIo.parseBosUri(root);
            // 精确列举：只列举用户所选路径（文件走 HEAD、目录按前缀分页列举），
            // 不拉取整个 clip 的全量对象清单，内存与耗时仅与用户选择规模相关
            for (String raw : relPaths) {
                String rel = sanitizeRel(raw);
                // 先按文件处理：HEAD 是 O(1)，存在即文件
                Long fileSize = headSizeOrNull(bk[0], VizBosIo.joinKey(bk[1], rel));
                if (fileSize != null) {
                    acc.add(rel, fileSize);
                    continue;
                }
                // 再按目录处理：以 "rel/" 为前缀分页精确列举（末尾斜杠防止误含同名前缀的兄弟文件）
                String dirPrefix = VizBosIo.joinKey(bk[1], rel) + "/";
                boolean any = false;
                String marker = null;
                do {
                    ListObjectsResponse page = bos.listObjectsPage(bk[0], dirPrefix, marker);
                    for (BosObjectSummary o : page.getContents()) {
                        if (o.getKey().endsWith("/")) {
                            continue; // 跳过目录占位符对象
                        }
                        any = true;
                        // 相对路径 = 去掉 "clipKey/" 前缀
                        acc.add(o.getKey().substring(bk[1].length() + 1), o.getSize());
                    }
                    marker = page.isTruncated() ? page.getNextMarker() : null;
                } while (marker != null);
                if (!any) {
                    throw new ServiceException(404, "路径不存在: " + rel);
                }
            }
        } else {
            Path absRoot = Paths.get(root).toAbsolutePath().normalize();
            if (!Files.isDirectory(absRoot)) {
                throw new ServiceException(404, "clipRoot 目录不存在");
            }
            for (String raw : relPaths) {
                String rel = sanitizeRel(raw);
                Path abs = absRoot.resolve(rel).normalize();
                // 防目录穿越 + 存在性校验（与单文件下载同规则）
                if (!abs.startsWith(absRoot) || !Files.exists(abs)) {
                    throw new ServiceException(404, "路径不存在: " + rel);
                }
                if (Files.isDirectory(abs)) {
                    walkLocalFiles(abs, rel, acc, 0);
                } else {
                    acc.add(rel, fileSizeOf(abs, rel));
                }
            }
        }

        if (acc.rels.isEmpty()) {
            throw new ServiceException(400, "无可下载文件");
        }
        return new ZipPlan(new ArrayList<>(acc.rels), acc.totalBytes);
    }

    /** HEAD 取对象大小；对象不存在返回 null（用于判断路径是文件还是目录） */
    private Long headSizeOrNull(String bucket, String key) {
        try {
            return bos.headSize(bucket, key);
        } catch (ServiceException e) {
            if (e.getCode() != null && e.getCode() == 404) {
                return null;
            }
            throw e;
        }
    }

    /** 本地文件大小（读取失败抛 500） */
    private static long fileSizeOf(Path abs, String rel) {
        try {
            return Files.size(abs);
        } catch (IOException e) {
            throw new ServiceException(500, "文件大小读取失败: " + rel);
        }
    }

    /**
     * 流式写出 zip（字节直通：源流 → ZipOutputStream → 响应流，全程固定 64KB 缓冲）
     *
     * <p>内存模型：任何时刻堆内只有一个拷贝缓冲，占用与文件数量/总大小<b>无关</b>，无 OOM 风险。
     * <ul>
     *     <li>本地文件：{@link Files#newInputStream} 流式读</li>
     *     <li>BOS 对象：{@link VizBosIo#getObjectStream} 流式读（响应流用后即关，不泄漏连接）</li>
     *     <li>单文件读失败：跳过该条目继续（尽力完成打包，日志记录）</li>
     *     <li>响应写失败（客户端断开）：立即中止，不做无谓传输</li>
     * </ul>
     *
     * @param clipRoot     clip 根路径（与规划时一致）
     * @param plan         {@link #planZipDownload} 产出的打包计划
     * @param responseOut  响应输出流（本方法不关闭，由 servlet 容器管理）
     */
    public void writeZip(String clipRoot, ZipPlan plan, OutputStream responseOut) {
        String root = clipRoot.trim().replaceAll("/+$", "");
        boolean isBos = ClipSourceFactory.isBosPath(root);
        String[] bk = isBos ? VizBosIo.parseBosUri(root) : null;
        Path absRoot = isBos ? null : Paths.get(root).toAbsolutePath().normalize();

        WriteFailureTracker tracker = new WriteFailureTracker(responseOut);
        ZipOutputStream zipOut = new ZipOutputStream(tracker);
        // 点云/parquet/tar 等本身已是压缩格式，再压缩徒耗 CPU：level 0 直拷，吞吐最大化
        zipOut.setLevel(Deflater.NO_COMPRESSION);
        byte[] buf = new byte[ZIP_COPY_BUFFER];
        int ok = 0;
        int failed = 0;
        boolean clientGone = false;
        try {
            for (String rel : plan.rels()) {
                try {
                    zipOut.putNextEntry(new ZipEntry(rel));
                    if (isBos) {
                        BosObject obj = bos.getObjectStream(bk[0], VizBosIo.joinKey(bk[1], rel));
                        // 响应流用后必须关闭（释放底层 HTTP 连接），异常路径由 try-with-resources 兜底
                        try (InputStream in = obj.getObjectContent()) {
                            copyStream(in, zipOut, buf);
                        }
                    } else {
                        Path absFile = absRoot.resolve(rel).normalize();
                        if (!absFile.startsWith(absRoot) || !Files.isRegularFile(absFile)) {
                            throw new IOException("文件缺失或越界: " + rel);
                        }
                        try (InputStream in = Files.newInputStream(absFile)) {
                            copyStream(in, zipOut, buf);
                        }
                    }
                    zipOut.closeEntry();
                    ok++;
                } catch (Exception e) {
                    if (tracker.isWriteFailed()) {
                        // 响应写失败 = 客户端已断开：中止打包，避免继续无谓拉取 BOS/磁盘数据
                        clientGone = true;
                        log.info("[writeZip][客户端断开，中止打包 clipRoot={} 已完成={}/{}]",
                                root, ok, plan.rels().size());
                        break;
                    }
                    // 单文件读失败：收尾当前条目后跳过，继续打包其余文件
                    failed++;
                    log.warn("[writeZip][单文件打包失败已跳过 clipRoot={} rel={} err={}]",
                            root, rel, e.getMessage());
                    try {
                        zipOut.closeEntry();
                    } catch (IOException ignored) {
                        // 条目尚未打开或输出异常：忽略，下轮循环的写失败检测会兜底中止
                    }
                }
            }
        } finally {
            try {
                zipOut.finish();
            } catch (IOException ignored) {
                // 客户端断开/输出流已关闭：finish 失败无副作用
            }
            // 不 close responseOut：响应流由 servlet 容器关闭
        }
        if (!clientGone) {
            log.info("[writeZip][打包完成 clipRoot={} 总数={} 成功={} 失败={} 总字节={}]",
                    root, plan.rels().size(), ok, failed, plan.totalBytes());
        }
    }

    /** 相对路径清洗：去前导斜杠、统一分隔符、拒绝 .. 与空路径 */
    private static String sanitizeRel(String raw) {
        if (raw == null) {
            throw new ServiceException(400, "paths 含空路径");
        }
        String rel = raw.trim().replace('\\', '/').replaceAll("^/+", "");
        if (rel.isEmpty() || rel.contains("..")) {
            throw new ServiceException(400, "非法路径: " + raw);
        }
        return rel;
    }

    /**
     * 打包规划累加器：收集文件清单与累计总大小，每次加入即校验上限。
     *
     * <p>在列举/递归过程中实时短路：超限立即抛出，避免先把巨大目录完整展开/列举后才拒绝。
     */
    private static final class ZipAccumulator {
        final LinkedHashSet<String> rels = new LinkedHashSet<>();
        long totalBytes = 0;

        /** 加入一个文件（重复路径去重且不重复计数） */
        void add(String rel, long size) {
            if (!rels.add(rel)) {
                return; // 已存在（如文件与其所属目录同时传入）：不重复打包、不重复计数
            }
            totalBytes += size;
            if (rels.size() > ZIP_MAX_FILES) {
                throw new ServiceException(400, String.format(
                        "文件数超限：已超过单次上限 %d 个，请减少选择", ZIP_MAX_FILES));
            }
            if (totalBytes > ZIP_MAX_TOTAL_BYTES) {
                throw new ServiceException(400, String.format(
                        "总大小超限：已超过单次上限 %d GB，请减少选择",
                        ZIP_MAX_TOTAL_BYTES / (1024L * 1024 * 1024)));
            }
        }
    }

    /** 递归收集本地目录下全部文件（相对路径；深度受 MAX_DEPTH 约束） */
    private void walkLocalFiles(Path absDir, String relDir, ZipAccumulator acc, int depth) {
        if (depth > MAX_DEPTH) {
            return;
        }
        List<Path> entries;
        try (var stream = Files.list(absDir)) {
            entries = stream.toList();
        } catch (IOException e) {
            throw new ServiceException(500, "目录列举失败: " + relDir);
        }
        for (Path p : entries) {
            String name = p.getFileName().toString();
            if (name.equals(".DS_Store")) {
                continue;
            }
            String rel = relDir.isEmpty() ? name : relDir + "/" + name;
            if (Files.isDirectory(p)) {
                walkLocalFiles(p, rel, acc, depth + 1);
            } else if (Files.isRegularFile(p)) {
                acc.add(rel, fileSizeOf(p, rel));
            }
        }
    }

    /** 固定缓冲流拷贝（读错误抛 IOException，由调用方区分处理） */
    private static void copyStream(InputStream in, OutputStream out, byte[] buf) throws IOException {
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
        }
    }

    /**
     * 响应流写失败标记：区分「源读失败（可跳过该文件）」与「响应写失败（客户端断开，须中止）」
     */
    private static final class WriteFailureTracker extends java.io.FilterOutputStream {
        private boolean writeFailed = false;

        WriteFailureTracker(OutputStream out) {
            super(out);
        }

        boolean isWriteFailed() {
            return writeFailed;
        }

        @Override
        public void write(int b) throws IOException {
            try {
                out.write(b);
            } catch (IOException e) {
                writeFailed = true;
                throw e;
            }
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            try {
                out.write(b, off, len);
            } catch (IOException e) {
                writeFailed = true;
                throw e;
            }
        }

        @Override
        public void flush() throws IOException {
            try {
                out.flush();
            } catch (IOException e) {
                writeFailed = true;
                throw e;
            }
        }
    }

    // ==================== 本地文件树 / 文件 ====================

    private List<TreeNodeVO> buildLocalTree(Path absRoot) {
        return walkLocal(absRoot, "", 0);
    }

    private List<TreeNodeVO> walkLocal(Path absDir, String relDir, int depth) {
        if (depth > MAX_DEPTH) {
            return List.of();
        }
        List<Path> entries;
        try (var stream = Files.list(absDir)) {
            entries = stream.toList();
        } catch (IOException e) {
            throw new ServiceException(404, "clipRoot 目录不存在");
        }

        List<Path> sorted = new ArrayList<>(entries);
        sorted.sort(Comparator
                .comparing((Path p) -> Files.isDirectory(p) ? 0 : 1)
                .thenComparing(p -> p.getFileName().toString()));

        List<TreeNodeVO> nodes = new ArrayList<>();
        for (Path p : sorted) {
            String name = p.getFileName().toString();
            if (name.equals(".DS_Store")) {
                continue;
            }
            String rel = relDir.isEmpty() ? name : relDir + "/" + name;
            if (Files.isDirectory(p)) {
                nodes.add(TreeNodeVO.dir(name, rel, walkLocal(p, rel, depth + 1)));
            } else if (Files.isRegularFile(p)) {
                long size = 0;
                try {
                    size = Files.size(p);
                } catch (IOException ignored) {
                }
                nodes.add(TreeNodeVO.file(name, rel, size));
            }
        }
        return nodes;
    }

    private VizFile serveLocalFile(String clipRoot, String rel) {
        Path absRoot = Paths.get(clipRoot).toAbsolutePath().normalize();
        Path absFile = absRoot.resolve(rel).normalize();
        // 防目录穿越：必须在 clipRoot 之内
        if (!absFile.equals(absRoot) && !absFile.startsWith(absRoot)) {
            throw new ServiceException(404, "文件不存在");
        }
        if (!Files.isRegularFile(absFile)) {
            throw new ServiceException(404, "文件不存在");
        }
        long size;
        try {
            size = Files.size(absFile);
        } catch (IOException e) {
            throw new ServiceException(500, "文件大小读取失败: " + rel);
        }
        return new VizFile(absFile, null, extContentType(rel), size);
    }

    // ==================== BOS 文件树 / 文件 ====================

    private List<TreeNodeVO> buildBosTreeFor(String clipRoot) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        List<VizBosIo.BosObjectLite> objects = bos.listObjects(bk[0], bk[1]);
        return buildBosTree(bk[1], objects);
    }

    /** 由 BOS 对象列表构建树（剔除 clipRoot 前缀，目录与文件分离、各自排序） */
    private static List<TreeNodeVO> buildBosTree(String prefix, List<VizBosIo.BosObjectLite> objects) {
        Dir root = new Dir();
        for (VizBosIo.BosObjectLite o : objects) {
            String rel = o.key().length() > prefix.length()
                    ? o.key().substring(prefix.length()).replaceAll("^/+", "") : "";
            if (rel.isEmpty()) {
                continue;
            }
            String[] segs = rel.split("/");
            Dir cur = root;
            for (int i = 0; i < segs.length - 1; i++) {
                cur = cur.children.computeIfAbsent(segs[i], k -> new Dir());
            }
            cur.files.put(segs[segs.length - 1], o.size());
        }
        return toNodes(root, "");
    }

    private static List<TreeNodeVO> toNodes(Dir dir, String relDir) {
        List<TreeNodeVO> nodes = new ArrayList<>();
        List<String> dirNames = new ArrayList<>(dir.children.keySet());
        dirNames.sort(String::compareTo);
        for (String name : dirNames) {
            String rel = relDir.isEmpty() ? name : relDir + "/" + name;
            nodes.add(TreeNodeVO.dir(name, rel, toNodes(dir.children.get(name), rel)));
        }
        List<String> fileNames = new ArrayList<>(dir.files.keySet());
        fileNames.sort(String::compareTo);
        for (String name : fileNames) {
            String rel = relDir.isEmpty() ? name : relDir + "/" + name;
            nodes.add(TreeNodeVO.file(name, rel, dir.files.get(name)));
        }
        return nodes;
    }

    private VizFile serveBosFile(String clipRoot, String rel) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String objKey = VizBosIo.joinKey(bk[1], rel);
        long size = bos.headSize(bk[0], objKey);
        byte[] bytes = bos.getObject(bk[0], objKey);
        return new VizFile(null, bytes, extContentType(rel), size);
    }

    // ==================== 私有 ====================

    /** 按扩展名取 Content-Type，未知回退二进制流 */
    static String extContentType(String filePath) {
        String name = filePath.toLowerCase();
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot) : "";
        return MIME.getOrDefault(ext, "application/octet-stream");
    }

    private static Map<String, String> buildMime() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put(".json", "application/json");
        m.put(".jsonl", "application/x-ndjson");
        m.put(".csv", "text/csv");
        m.put(".txt", "text/plain");
        m.put(".md", "text/markdown");
        m.put(".markdown", "text/markdown");
        m.put(".yaml", "text/yaml");
        m.put(".yml", "text/yaml");
        m.put(".log", "text/plain");
        m.put(".xml", "application/xml");
        m.put(".conf", "text/plain");
        m.put(".ini", "text/plain");
        m.put(".jpg", "image/jpeg");
        m.put(".jpeg", "image/jpeg");
        m.put(".png", "image/png");
        m.put(".webp", "image/webp");
        m.put(".gif", "image/gif");
        m.put(".bmp", "image/bmp");
        m.put(".tar", "application/x-tar");
        m.put(".parquet", "application/octet-stream");
        m.put(".db3", "application/octet-stream");
        m.put(".pcd", "application/octet-stream");
        return Map.copyOf(m);
    }

    /** 树构建中间结构 */
    private static class Dir {
        final Map<String, Dir> children = new LinkedHashMap<>();
        final Map<String, Long> files = new LinkedHashMap<>();
    }
}

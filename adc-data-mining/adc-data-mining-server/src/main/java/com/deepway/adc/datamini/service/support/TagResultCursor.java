package com.deepway.adc.datamini.service.support;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Base64;

/**
 * 标签结果游标编解码。
 *
 * <p>游标由排序键 {@code (create_time, id)} 编码而成，对外是不透明字符串，前端原样回传不解析。
 * 编码保留 {@link LocalDateTime} 的全精度（含纳秒），避免用响应里的毫秒字段回传时
 * 在同一毫秒多行间错位、漏行或重复。</p>
 */
public final class TagResultCursor {

    private static final String CURSOR_FIELD_SEPARATOR = "|";
    private static final Base64.Encoder CURSOR_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder CURSOR_DECODER = Base64.getUrlDecoder();

    private TagResultCursor() {
    }

    /** 游标解码结果：翻页定位用的创建时间与主键。 */
    public record CursorPosition(LocalDateTime createTime, Long id) {
    }

    /** 把排序键编码成不透明游标字符串。 */
    public static String encode(LocalDateTime createTime, Long id) {
        if (createTime == null || id == null) {
            return null;
        }
        String rawCursor = createTime + CURSOR_FIELD_SEPARATOR + id;
        return CURSOR_ENCODER.encodeToString(rawCursor.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * 解析游标字符串；为空或格式非法时返回 {@code null}，由调用方按首页处理，
     * 避免客户端传入损坏游标导致请求异常。
     */
    public static CursorPosition decode(String cursor) {
        if (cursor == null || cursor.isBlank()) {
            return null;
        }
        try {
            String rawCursor = new String(CURSOR_DECODER.decode(cursor), StandardCharsets.UTF_8);
            int separatorIndex = rawCursor.lastIndexOf(CURSOR_FIELD_SEPARATOR);
            if (separatorIndex <= 0 || separatorIndex == rawCursor.length() - 1) {
                return null;
            }
            LocalDateTime createTime = LocalDateTime.parse(rawCursor.substring(0, separatorIndex));
            Long id = Long.valueOf(rawCursor.substring(separatorIndex + 1));
            return new CursorPosition(createTime, id);
        } catch (RuntimeException malformedCursor) {
            return null;
        }
    }
}

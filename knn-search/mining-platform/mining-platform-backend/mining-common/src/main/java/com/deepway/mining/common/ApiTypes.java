package com.deepway.mining.common;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ApiTypes {
    private ApiTypes() {}

    public record ApiResponse<T>(
            boolean success,
            String code,
            String message,
            T data,
            Instant timestamp,
            String requestId
    ) {
        public static <T> ApiResponse<T> ok(T data) {
            return new ApiResponse<>(true, "SUCCESS", "OK", data, Instant.now(), UUID.randomUUID().toString());
        }

        public static ApiResponse<Void> error(String code, String message, String requestId) {
            return error(code, message, null, requestId);
        }

        public static <T> ApiResponse<T> error(String code, String message, T data, String requestId) {
            return new ApiResponse<>(false, code, message, data, Instant.now(), requestId);
        }
    }

    public record PageResult<T>(List<T> records, long total, long totalPages, int page, int pageSize) {
        public PageResult {
            records = List.copyOf(records);
        }
    }

    public static int normalizePage(int page) {
        return Math.max(1, page);
    }

    public static int normalizePageSize(int pageSize) {
        for (int allowed : new int[]{10, 20, 50, 100}) {
            if (pageSize <= allowed) return allowed;
        }
        return 100;
    }
}

package com.deepway.mining.interfaces.rest;

import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.deepway.mining.domain.MiningDomain.DomainException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.UUID;

@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(DomainException.class)
    public ResponseEntity<ApiResponse<?>> domain(DomainException ex, HttpServletRequest request) {
        HttpStatus status = switch (ex.code()) {
            case "STORAGE_NOT_FOUND", "DATASOURCE_NOT_FOUND", "EMBEDDING_MODEL_NOT_FOUND",
                    "RERANKER_MODEL_NOT_FOUND", "INDEX_NOT_FOUND", "STRATEGY_NOT_FOUND",
                    "MEDIA_NOT_FOUND", "HISTORY_NOT_FOUND" -> HttpStatus.NOT_FOUND;
            case "EMBEDDING_MODEL_LOADING", "SECRET_KEY_UNSET" -> HttpStatus.SERVICE_UNAVAILABLE;
            case "VECTOR_ENGINE_ERROR", "EMBEDDING_API_ERROR", "RERANKER_API_ERROR",
                    "MEDIA_READ_ERROR" -> HttpStatus.BAD_GATEWAY;
            case "INVALID_ARGUMENT", "INVALID_STRATEGY", "INVALID_QUERY", "INVALID_IDENTIFIER",
                    "INVALID_VECTOR", "INVALID_MEDIA_URI", "INVALID_EMBEDDING_REQUEST",
                    "STORAGE_CODE_EXISTS", "DATASOURCE_CODE_EXISTS", "EMBEDDING_MODEL_CODE_EXISTS",
                    "RERANKER_MODEL_CODE_EXISTS", "INDEX_CODE_EXISTS", "STRATEGY_CODE_EXISTS",
                    "INDEX_DISABLED", "DATASOURCE_DISABLED", "STORAGE_NOT_BOUND",
                    "EMBEDDING_DIM_MISMATCH", "UNSUPPORTED_VECTOR_ENGINE",
                    "UNSUPPORTED_EMBEDDING_PROVIDER" -> HttpStatus.BAD_REQUEST;
            default -> HttpStatus.CONFLICT;
        };
        return ResponseEntity.status(status)
                .body(ApiResponse.error(ex.code(), ex.getMessage(), ex.details(), requestId(request)));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> validation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        String message = ex.getBindingResult().getFieldErrors().stream().findFirst()
                .map(e -> e.getField() + " " + e.getDefaultMessage()).orElse("请求参数校验失败");
        return ResponseEntity.badRequest().body(ApiResponse.error("VALIDATION_ERROR", message, requestId(request)));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> unexpected(Exception ex, HttpServletRequest request) {
        String reqId = requestId(request);
        log.error("Unhandled exception [{}]", reqId, ex);
        String msg = ex.getMessage() == null || ex.getMessage().isBlank() ? "服务器内部异常" : ex.getMessage();
        return ResponseEntity.internalServerError().body(ApiResponse.error("INTERNAL_ERROR", msg, reqId));
    }

    private String requestId(HttpServletRequest request) {
        String id = request.getHeader("X-Request-Id");
        return id == null || id.isBlank() ? UUID.randomUUID().toString() : id;
    }
}

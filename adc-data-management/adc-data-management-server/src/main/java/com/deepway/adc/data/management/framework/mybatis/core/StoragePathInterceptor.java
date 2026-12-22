package com.deepway.adc.data.management.framework.mybatis.core;

import com.deepway.adc.data.management.util.StoragePathUtil;
import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.SqlCommandType;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Signature;
import org.springframework.stereotype.Component;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * MyBatis 拦截器：在 insert/update 执行前，将 DO 中标记了 {@link NormalizeStoragePath} 的 String 字段
 * 规范化存储路径：统一 scheme 前缀（bos 系列 bos:/、oss 系列 oss://、s3 系列 s3://），
 * 目录路径强制以单个 "/" 结尾。
 */
@Slf4j
@Component
@Intercepts({
        @Signature(type = Executor.class, method = "update",
                args = {MappedStatement.class, Object.class})
})
public class StoragePathInterceptor implements Interceptor {

    /**
     * 待处理字段及其目录判定方式。
     */
    private record StoragePathField(Field field, NormalizeStoragePath.Kind kind) {
    }

    /**
     * 每个 Class 缓存需要处理的字段列表，避免每次反射扫描。
     */
    private final Map<Class<?>, List<StoragePathField>> storagePathFieldCache = new ConcurrentHashMap<>();

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        MappedStatement ms = (MappedStatement) invocation.getArgs()[0];
        SqlCommandType sqlCommandType = ms.getSqlCommandType();
        // 仅处理 insert 和 update
        if (sqlCommandType == SqlCommandType.INSERT || sqlCommandType == SqlCommandType.UPDATE) {
            Object parameter = invocation.getArgs()[1];
            normalizeParameter(parameter);
        }
        return invocation.proceed();
    }

    private void normalizeParameter(Object parameter) {
        if (parameter == null) {
            return;
        }
        // MyBatis 传入的可能是 Map（如 @Param 注解或多个参数的情况）
        if (parameter instanceof Map) {
            Map<?, ?> map = (Map<?, ?>) parameter;
            for (Object value : map.values()) {
                if (value != null) {
                    normalizeParameter(value);
                }
            }
            return;
        }
        // 批量写入（<foreach> 的 List 参数）逐条处理，否则其中的 DO 字段不会被规范化
        if (parameter instanceof Collection) {
            for (Object value : (Collection<?>) parameter) {
                if (value != null) {
                    normalizeParameter(value);
                }
            }
            return;
        }
        // 处理单个 DO 对象
        normalizeStoragePathFields(parameter);
    }

    private void normalizeStoragePathFields(Object entity) {
        List<StoragePathField> fields = storagePathFieldCache.computeIfAbsent(entity.getClass(), this::findStoragePathFields);
        for (StoragePathField storagePathField : fields) {
            Field field = storagePathField.field();
            try {
                Object value = field.get(entity);
                if (value instanceof String) {
                    String str = (String) value;
                    String normalized = normalizeValue(str, storagePathField.kind());
                    if (!normalized.equals(str)) {
                        field.set(entity, normalized);
                    }
                }
            } catch (IllegalAccessException e) {
                log.warn("[StoragePathInterceptor] 处理字段 {} 失败: {}", field.getName(), e.getMessage());
            }
        }
    }

    /**
     * 规范化存储路径：统一 scheme 前缀 + 目录补单个尾斜杠；与 {@link StoragePathUtil} 共用同一口径。
     */
    private static String normalizeValue(String str, NormalizeStoragePath.Kind kind) {
        return kind == NormalizeStoragePath.Kind.DIRECTORY
                ? StoragePathUtil.normalizeDirectory(str)
                : StoragePathUtil.normalize(str);
    }

    private List<StoragePathField> findStoragePathFields(Class<?> clazz) {
        List<StoragePathField> result = new ArrayList<>();
        Class<?> current = clazz;
        while (current != null && current != Object.class) {
            for (Field field : current.getDeclaredFields()) {
                NormalizeStoragePath annotation = field.getAnnotation(NormalizeStoragePath.class);
                if (annotation != null && field.getType() == String.class) {
                    field.setAccessible(true);
                    result.add(new StoragePathField(field, annotation.kind()));
                }
            }
            current = current.getSuperclass();
        }
        return result;
    }
}

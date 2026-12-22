package com.deepway.adc.data.management.service.pipeline;

import cn.hutool.core.util.ReflectUtil;
import cn.hutool.core.util.StrUtil;
import lombok.Data;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 流水线调用通用基类请求
 * 所有流水线参数继承此类，默认自动通过反射将子类字段转成下划线格式的参数Map，无需手动写转换逻辑
 * 特殊场景可覆盖toParameters()方法自定义转换
 */
@Data
public abstract class BasePipelineRequest {

    /**
     * 基类字段集合，反射时直接排除，不会出现在业务参数中
     */
    private static final Set<String> BASE_FIELD_NAMES = Set.of("pipelineId", "operator", "source");

    /**
     * 流水线ID，子类必须实现返回固定值，强制必填
     */
    public abstract String getPipelineId();

    /**
     * 操作人/调用方标识，默认值：adc-data-management，可通过setter修改
     */
    private String operator = "adc-data-management";

    /**
     * 来源系统标识，默认值：adc-data-management-system，可通过setter修改
     */
    private String source = "adc-data-management-system";

    /**
     * 参数校验钩子，子类可覆盖实现自定义校验逻辑，默认不校验
     */
    protected void validate() {
    }

    /**
     * 默认通用参数转换：反射获取子类所有字段（排除父类字段），自动驼峰转下划线，跳过null值，递归处理嵌套对象/List
     * 特殊场景可覆盖此方法自定义转换逻辑
     */
    public Map<String, Object> toParameters() {
        // 先执行校验
        validate();
        return objectToMap(this);
    }

    /**
     * 对象递归转Map，自动驼峰转下划线，仅转换子类自己的字段，排除基类字段
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> objectToMap(Object obj) {
        Map<String, Object> params = new HashMap<>();
        Class<?> currentClass = obj.getClass();
        // 循环遍历类层级，直到父类为BasePipelineRequest/Object时停止
        while (currentClass != null && currentClass != BasePipelineRequest.class && currentClass != Object.class) {
            Field[] fields = currentClass.getDeclaredFields();
            for (Field field : fields) {
                String fieldName = field.getName();
                // 跳过静态字段、合成字段、serialVersionUID、基类公共字段
                if (Modifier.isStatic(field.getModifiers())
                        || field.isSynthetic()
                        || StrUtil.equals(fieldName, "serialVersionUID")
                        || BASE_FIELD_NAMES.contains(fieldName)) {
                    continue;
                }
                Object value = ReflectUtil.getFieldValue(obj, field);
                // 跳过null值
                if (value == null) {
                    continue;
                }
                // 自动驼峰转下划线
                String paramName = StrUtil.toUnderlineCase(fieldName);
                // 递归处理嵌套对象（非基本类型、非String、非集合、非Map的自定义对象）
                if (isCustomObject(value)) {
                    value = objectToMap(value);
                }
                // 递归处理List集合
                else if (value instanceof List<?> list) {
                    value = list.stream().map(item -> {
                        if (isCustomObject(item)) {
                            return objectToMap(item);
                        }
                        return item;
                    }).toList();
                }
                params.put(paramName, value);
            }
            // 向上遍历父类，直到遇到BasePipelineRequest停止
            currentClass = currentClass.getSuperclass();
        }
        return params;
    }

    /**
     * 判断是否是需要递归转换的自定义对象
     */
    private boolean isCustomObject(Object obj) {
        if (obj == null) return false;
        Class<?> clazz = obj.getClass();
        return !clazz.isPrimitive()
                && !clazz.isEnum()
                && !(obj instanceof Number)
                && !(obj instanceof Boolean)
                && !(obj instanceof Character)
                && !(obj instanceof String)
                && !(obj instanceof java.util.Collection)
                && !(obj instanceof Map);
    }
}

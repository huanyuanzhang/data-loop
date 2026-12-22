package com.deepway.adc.datamini.framework.validation;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import java.util.List;

/**
 * 条件组嵌套深度校验器 — 支持单个 {@link ConditionGroupReqVO} 或 {@code List<ConditionGroupReqVO>}（分组列表）
 */
public class ConditionGroupDepthValidator implements ConstraintValidator<MaxConditionDepth, Object> {

    private int maxDepth;

    @Override
    public void initialize(MaxConditionDepth annotation) {
        this.maxDepth = annotation.value();
    }

    @Override
    public boolean isValid(Object value, ConstraintValidatorContext context) {
        if (value == null) {
            return true;
        }
        if (value instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof ConditionGroupReqVO group && measureDepth(group) > maxDepth) {
                    return false;
                }
            }
            return true;
        }
        if (value instanceof ConditionGroupReqVO group) {
            return measureDepth(group) <= maxDepth;
        }
        return true;
    }

    private int measureDepth(ConditionGroupReqVO group) {
        if (group.getChildren() == null || group.getChildren().isEmpty()) {
            return 1;
        }
        int max = 1;
        for (ConditionGroupReqVO child : group.getChildren()) {
            int d = 1 + measureDepth(child);
            if (d > max) {
                max = d;
            }
        }
        return max;
    }
}

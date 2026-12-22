package com.deepway.adc.datamini.framework.validation;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

import java.lang.annotation.*;

/**
 * 条件组深度校验注解 — 限制最大嵌套层级
 */
@Documented
@Constraint(validatedBy = ConditionGroupDepthValidator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
public @interface MaxConditionDepth {
    String message() default "条件组嵌套层级不能超过 {value}";

    int value() default 5;

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}

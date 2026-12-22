package com.deepway.adc.system.framework.web.core.handler;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.system.controller.open.ApiController;
import com.deepway.adc.system.controller.open.AppController;
import com.deepway.adc.system.controller.open.AuthorizationController;
import com.deepway.adc.system.controller.open.ServiceGroupController;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_DATA_DUPLICATE;

/**
 * 开放平台管控面的唯一索引冲突兜底。
 *
 * <p>框架的 GlobalExceptionHandler 没有 DuplicateKeyException 分支，并发写入撞唯一键时会落到
 * defaultExceptionHandler 返回 500，丢失「数据已存在，请刷新后重试」的提示。
 * 业务层已预检 app_code、api_code、path+method 重复，此处只覆盖并发窗口。</p>
 *
 * <p>用 assignableTypes 限定作用域，避免影响 system 模块其他域的既有行为。</p>
 */
@Slf4j
@RestControllerAdvice(assignableTypes = {AppController.class, ApiController.class,
        ServiceGroupController.class, AuthorizationController.class})
@Order(0) // 框架的 GlobalExceptionHandler 未声明 @Order，取 LOWEST_PRECEDENCE，此处必须先于它被选中
public class OpenDuplicateKeyExceptionHandler {

    @ExceptionHandler(DuplicateKeyException.class)
    public CommonResult<Boolean> duplicateKeyExceptionHandler(DuplicateKeyException ex) {
        log.warn("[duplicateKeyExceptionHandler] 开放平台管控面唯一索引冲突", ex);
        return CommonResult.error(OPEN_DATA_DUPLICATE);
    }

}

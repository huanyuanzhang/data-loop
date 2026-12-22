package com.deepway.adc.system.migration;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.common.biz.infra.logger.dto.ApiAccessLogCreateReqDTO;
import com.deepway.adc.framework.common.biz.infra.logger.dto.ApiErrorLogCreateReqDTO;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.system.api.logger.ApiAccessLogApiImpl;
import com.deepway.adc.system.api.logger.ApiErrorLogApiImpl;
import com.deepway.adc.system.dal.dataobject.config.ConfigDO;
import com.deepway.adc.system.dal.dataobject.logger.ApiAccessLogDO;
import com.deepway.adc.system.dal.dataobject.logger.ApiErrorLogDO;
import com.deepway.adc.system.dal.mysql.logger.ApiAccessLogMapper;
import com.deepway.adc.system.dal.mysql.logger.ApiErrorLogMapper;
import com.deepway.adc.system.enums.config.ConfigTypeEnum;
import com.deepway.adc.system.enums.logger.ApiErrorLogProcessStatusEnum;
import com.deepway.adc.system.job.logger.AccessLogCleanJob;
import com.deepway.adc.system.job.logger.ErrorLogCleanJob;
import com.deepway.adc.system.service.logger.ApiAccessLogServiceImpl;
import com.deepway.adc.system.service.logger.ApiErrorLogServiceImpl;
import com.xxl.job.core.handler.annotation.XxlJob;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Param;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Method;
import java.time.LocalDateTime;

import static com.deepway.adc.system.enums.ErrorCodeConstants.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class InfraLogMigrationTest {

    private ApiAccessLogMapper accessMapper;
    private ApiErrorLogMapper errorMapper;
    private ApiAccessLogServiceImpl accessService;
    private ApiErrorLogServiceImpl errorService;
    private ApiAccessLogApiImpl accessApi;
    private ApiErrorLogApiImpl errorApi;
    private Long previousTenant;
    private boolean previousIgnore;

    @BeforeEach
    void wireRealLogApisAndServicesWithIsolatedMappers() {
        previousTenant = TenantContextHolder.getTenantId();
        previousIgnore = TenantContextHolder.isIgnore();
        TenantContextHolder.clear();
        accessMapper = mock(ApiAccessLogMapper.class);
        errorMapper = mock(ApiErrorLogMapper.class);
        accessService = new ApiAccessLogServiceImpl();
        errorService = new ApiErrorLogServiceImpl();
        ReflectionTestUtils.setField(accessService, "apiAccessLogMapper", accessMapper);
        ReflectionTestUtils.setField(errorService, "apiErrorLogMapper", errorMapper);
        accessApi = new ApiAccessLogApiImpl();
        errorApi = new ApiErrorLogApiImpl();
        ReflectionTestUtils.setField(accessApi, "apiAccessLogService", accessService);
        ReflectionTestUtils.setField(errorApi, "apiErrorLogService", errorService);
    }

    @AfterEach
    void restoreTenantContext() {
        TenantContextHolder.clear();
        if (previousTenant != null) {
            TenantContextHolder.setTenantId(previousTenant);
        }
        if (previousIgnore) {
            TenantContextHolder.setIgnore(true);
        }
    }

    @Test
    void tableSequencesAndCleanupSqlStillTargetInfraStorage() throws Exception {
        assertStorage(ConfigDO.class, "infra_config");
        assertStorage(ApiAccessLogDO.class, "infra_api_access_log");
        assertStorage(ApiErrorLogDO.class, "infra_api_error_log");
        assertDeleteSql(ApiAccessLogMapper.class, "infra_api_access_log");
        assertDeleteSql(ApiErrorLogMapper.class, "infra_api_error_log");
        assertThat(ConfigDO.class.isAnnotationPresent(TenantIgnore.class)).isTrue();
    }

    @Test
    void persistedEnumsAndErrorCodesKeepOriginalNumericValues() {
        assertThat(ConfigTypeEnum.SYSTEM.getType()).isEqualTo(1);
        assertThat(ConfigTypeEnum.CUSTOM.getType()).isEqualTo(2);
        assertThat(ApiErrorLogProcessStatusEnum.INIT.getStatus()).isZero();
        assertThat(ApiErrorLogProcessStatusEnum.DONE.getStatus()).isEqualTo(1);
        assertThat(ApiErrorLogProcessStatusEnum.IGNORE.getStatus()).isEqualTo(2);
        assertThat(CONFIG_NOT_EXISTS.getCode()).isEqualTo(1_001_000_001);
        assertThat(CONFIG_KEY_DUPLICATE.getCode()).isEqualTo(1_001_000_002);
        assertThat(CONFIG_CAN_NOT_DELETE_SYSTEM_TYPE.getCode()).isEqualTo(1_001_000_003);
        assertThat(CONFIG_GET_VALUE_ERROR_IF_VISIBLE.getCode()).isEqualTo(1_001_000_004);
        assertThat(API_ERROR_LOG_NOT_FOUND.getCode()).isEqualTo(1_001_002_000);
        assertThat(API_ERROR_LOG_PROCESSED.getCode()).isEqualTo(1_001_002_001);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void accessRpcUsesRealServiceAndPreservesTruncationWithOrWithoutTenant(boolean withTenant) {
        if (withTenant) {
            TenantContextHolder.setTenantId(9L);
        }
        when(accessMapper.insert(any(ApiAccessLogDO.class))).thenAnswer(invocation -> {
            assertThat(TenantContextHolder.isIgnore()).isEqualTo(!withTenant);
            return 1;
        });
        LocalDateTime begin = LocalDateTime.of(2026, 9, 21, 10, 0);
        ApiAccessLogCreateReqDTO dto = new ApiAccessLogCreateReqDTO().setTraceId("access-trace").setUserId(7L).setUserType(2).setApplicationName("adc-portal").setRequestMethod("GET").setRequestUrl("/admin-api/infra/config/get").setRequestParams("p".repeat(8001)).setResponseBody("{\"code\":0}").setBeginTime(begin).setEndTime(begin.plusSeconds(1)).setDuration(1000).setResultCode(0).setResultMsg("m".repeat(513));

        var result = accessApi.createApiAccessLog(dto);
        assertThat(result.getCode()).isZero();
        assertThat(result.getData()).isTrue();
        ArgumentCaptor<ApiAccessLogDO> saved = ArgumentCaptor.forClass(ApiAccessLogDO.class);
        verify(accessMapper).insert(saved.capture());
        assertThat(saved.getValue()).usingRecursiveComparison().comparingOnlyFields("traceId", "userId", "userType", "applicationName", "requestMethod", "requestUrl", "responseBody", "beginTime", "endTime", "duration", "resultCode").isEqualTo(dto);
        assertThat(saved.getValue().getRequestParams()).isEqualTo("p".repeat(7997) + "...");
        assertThat(saved.getValue().getResultMsg()).isEqualTo("m".repeat(509) + "...");
        assertThat(dto.getRequestParams()).hasSize(8001);
        assertThat(dto.getResultMsg()).hasSize(513);
        assertThat(TenantContextHolder.getTenantId()).isEqualTo(withTenant ? 9L : null);
        assertThat(TenantContextHolder.isIgnore()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void errorRpcUsesRealServiceTruncatesParamsAndInitializesProcessingState(boolean withTenant) {
        if (withTenant) {
            TenantContextHolder.setTenantId(9L);
        }
        when(errorMapper.insert(any(ApiErrorLogDO.class))).thenAnswer(invocation -> {
            assertThat(TenantContextHolder.isIgnore()).isEqualTo(!withTenant);
            return 1;
        });
        ApiErrorLogCreateReqDTO dto = new ApiErrorLogCreateReqDTO().setTraceId("error-trace").setUserId(7L).setUserType(2).setApplicationName("adc-portal").setRequestMethod("POST").setRequestUrl("/rpc-api/infra/config/get-value-by-key").setRequestParams("e".repeat(8001)).setExceptionTime(LocalDateTime.of(2026, 9, 21, 10, 0)).setExceptionName("java.lang.IllegalStateException").setExceptionMessage("original message").setExceptionStackTrace("original stack");

        var result = errorApi.createApiErrorLog(dto);
        assertThat(result.getCode()).isZero();
        assertThat(result.getData()).isTrue();
        ArgumentCaptor<ApiErrorLogDO> saved = ArgumentCaptor.forClass(ApiErrorLogDO.class);
        verify(errorMapper).insert(saved.capture());
        assertThat(saved.getValue()).usingRecursiveComparison().comparingOnlyFields("traceId", "userId", "userType", "applicationName", "requestMethod", "requestUrl", "exceptionTime", "exceptionName", "exceptionMessage", "exceptionStackTrace").isEqualTo(dto);
        assertThat(saved.getValue().getRequestParams()).isEqualTo("e".repeat(7997) + "...");
        assertThat(saved.getValue().getProcessStatus()).isZero();
        assertThat(saved.getValue().getProcessTime()).isNull();
        assertThat(saved.getValue().getProcessUserId()).isNull();
        assertThat(dto.getRequestParams()).hasSize(8001);
        assertThat(TenantContextHolder.getTenantId()).isEqualTo(withTenant ? 9L : null);
        assertThat(TenantContextHolder.isIgnore()).isFalse();
    }

    @Test
    void errorProcessingRejectsMissingOrAlreadyProcessedLogWithOriginalCodes() {
        assertThat(assertThrows(ServiceException.class, () -> errorService.updateApiErrorLogProcess(7L, 1, 9L)).getCode()).isEqualTo(1_001_002_000);
        when(errorMapper.selectById(7L)).thenReturn(ApiErrorLogDO.builder().id(7L).processStatus(2).build());
        assertThat(assertThrows(ServiceException.class, () -> errorService.updateApiErrorLogProcess(7L, 1, 9L)).getCode()).isEqualTo(1_001_002_001);
        verify(errorMapper, never()).updateById(any(ApiErrorLogDO.class));
    }

    @Test
    void xxlHandlersKeepNamesAndCleanFourteenDayOldLogsInHundredRowBatches() throws Exception {
        assertHandler(AccessLogCleanJob.class, "accessLogCleanJob");
        assertHandler(ErrorLogCleanJob.class, "errorLogCleanJob");
        when(accessMapper.deleteByCreateTimeLt(any(LocalDateTime.class), eq(100))).thenReturn(100, 3);
        when(errorMapper.deleteByCreateTimeLt(any(LocalDateTime.class), eq(100))).thenReturn(100, 5);
        AccessLogCleanJob accessJob = new AccessLogCleanJob();
        ErrorLogCleanJob errorJob = new ErrorLogCleanJob();
        ReflectionTestUtils.setField(accessJob, "apiAccessLogService", accessService);
        ReflectionTestUtils.setField(errorJob, "apiErrorLogService", errorService);
        LocalDateTime earliest = LocalDateTime.now().minusDays(14);
        accessJob.execute();
        errorJob.execute();
        LocalDateTime latest = LocalDateTime.now().minusDays(14);
        ArgumentCaptor<LocalDateTime> accessCutoffs = ArgumentCaptor.forClass(LocalDateTime.class);
        ArgumentCaptor<LocalDateTime> errorCutoffs = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(accessMapper, times(2)).deleteByCreateTimeLt(accessCutoffs.capture(), eq(100));
        verify(errorMapper, times(2)).deleteByCreateTimeLt(errorCutoffs.capture(), eq(100));
        assertThat(accessCutoffs.getAllValues()).allSatisfy(cutoff -> assertThat(cutoff).isBetween(earliest, latest));
        assertThat(errorCutoffs.getAllValues()).allSatisfy(cutoff -> assertThat(cutoff).isBetween(earliest, latest));
        verifyNoMoreInteractions(accessMapper, errorMapper);
    }

    private void assertStorage(Class<?> type, String table) {
        assertThat(type.getAnnotation(TableName.class).value()).isEqualTo(table);
        assertThat(type.getAnnotation(KeySequence.class).value()).isEqualTo(table + "_seq");
    }

    private void assertDeleteSql(Class<?> mapper, String table) throws Exception {
        Method method = mapper.getMethod("deleteByCreateTimeLt", LocalDateTime.class, Integer.class);
        assertThat(method.getAnnotation(Delete.class).value()).containsExactly("DELETE FROM " + table + " WHERE create_time < #{createTime} LIMIT #{limit}");
        assertThat(method.getParameters()[0].getAnnotation(Param.class).value()).isEqualTo("createTime");
        assertThat(method.getParameters()[1].getAnnotation(Param.class).value()).isEqualTo("limit");
    }

    private void assertHandler(Class<?> job, String name) throws Exception {
        Method method = job.getMethod("execute");
        assertThat(method.getAnnotation(XxlJob.class).value()).isEqualTo(name);
        assertThat(method.isAnnotationPresent(TenantIgnore.class)).isTrue();
    }
}

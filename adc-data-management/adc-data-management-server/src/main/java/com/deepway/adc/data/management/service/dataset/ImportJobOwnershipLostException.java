package com.deepway.adc.data.management.service.dataset;

/**
 * 导入任务所有权丢失异常：进度写入的 fencing（status=RUNNING 且 start_time 未变）未命中，
 * 说明本线程已被僵尸恢复重置或任务已被其他线程重新抢占，
 * 调用方应静默退出（不 markFailed、不触发排队任务，由新执行者负责收尾）
 */
public class ImportJobOwnershipLostException extends RuntimeException {

    public ImportJobOwnershipLostException(Long jobId) {
        super("import job ownership lost, jobId=" + jobId);
    }
}

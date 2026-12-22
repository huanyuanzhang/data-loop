package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.mining.MiningTaskClipPageRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskCreateReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskDetailRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskLatestRoundRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskListRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskRespVO;
import com.deepway.adc.datamini.service.MiningTaskService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 挖掘任务控制器（统一前缀 /admin-api/mining/miningTask，六章接口设计）
 * <p>
 * 业务失败由 Service 抛 ServiceException，框架 GlobalExceptionHandler 统一转 HTTP 200 + CommonResult.error(code, msg)。
 */
@RestController
@RequestMapping("/miningTask")
public class MiningTaskController {

    @Resource
    private MiningTaskService miningTaskService;

    /**
     * 6.1 创建挖掘任务（含 C4 确定性预检：结构 + dt + 形态拒绝；total_rounds=1、status=PENDING）
     */
    @Operation(summary = "创建挖掘任务")
    @PostMapping("/create")
    public CommonResult<MiningTaskDetailRespVO> createTask(@Valid @RequestBody MiningTaskCreateReqVO request) {
        return CommonResult.success(miningTaskService.createTask(request));
    }

    /**
     * 6.4 任务详情（含条件快照回显 + 最近 N 轮历史）
     * GET /admin-api/mining/miningTask/get/detail?id=1
     */
    @Operation(summary = "获取挖掘任务详情")
    @GetMapping("/get/detail")
    public CommonResult<MiningTaskDetailRespVO> getTaskDetail(@Parameter(description = "任务 ID") @RequestParam("id") Long id) {
        return CommonResult.success(miningTaskService.getTaskDetail(id));
    }

    /**
     * 6.5 任务分页列表（支持按运行状态、任务名称/编号模糊搜索）
     */
    @Operation(summary = "挖掘任务分页列表")
    @GetMapping("/page")
    public CommonResult<MiningTaskListRespVO> pageTasks(@RequestParam(value = "status", required = false) String status, @RequestParam(value = "keyword", required = false) String keyword, @RequestParam(value = "creator", required = false) String creator, @RequestParam(value = "pageNum", defaultValue = "1") int pageNum, @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        return CommonResult.success(miningTaskService.pageTasks(status, keyword, creator, pageNum, pageSize));
    }

    /**
     * 6.2 重跑（CAS：SUCCESS/FAILED → PENDING，轮次 +1；排队中/执行中返回 30001）
     * POST /admin-api/mining/miningTask/rerun?id=1
     */
    @Operation(summary = "重跑挖掘任务")
    @PostMapping("/rerun")
    public CommonResult<MiningTaskRespVO> rerun(@Parameter(description = "任务 ID") @RequestParam("id") Long id) {
        return CommonResult.success(miningTaskService.rerun(id));
    }

    /**
     * 6.3 轮次信息（roundNo 可选：不传查最新轮次，传则查指定轮次；超范围 30005）
     * GET /admin-api/mining/miningTask/get/latestRound?id=1&roundNo=2
     */
    @Operation(summary = "获取挖掘任务轮次信息")
    @GetMapping("/get/latestRound")
    public CommonResult<MiningTaskLatestRoundRespVO> getLatestRound(@Parameter(description = "任务 ID") @RequestParam("id") Long id, @Parameter(description = "轮次编号，不传默认最新轮次") @RequestParam(value = "roundNo", required = false) Integer roundNo) {
        return CommonResult.success(miningTaskService.getLatestRound(id, roundNo));
    }

    /**
     * 6.6 任务结果 clipNo 分页（roundNo 可选：不传查任务全量去重并集；
     * 传则查「截止该轮次的累计去重全量」，超范围 30005）
     * GET /admin-api/mining/miningTask/get/clips?id=1&roundNo=3&pageNum=1&pageSize=20
     */
    @Operation(summary = "挖掘任务结果 clipNo 分页")
    @GetMapping("/get/clips")
    public CommonResult<MiningTaskClipPageRespVO> pageClips(@RequestParam("id") Long id, @Parameter(description = "轮次编号：传则返回截止该轮次的累计去重全量，不传返回任务全量去重并集") @RequestParam(value = "roundNo", required = false) Integer roundNo, @RequestParam(value = "pageNum", defaultValue = "1") int pageNum, @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        return CommonResult.success(miningTaskService.pageClips(id, roundNo, pageNum, pageSize));
    }

}

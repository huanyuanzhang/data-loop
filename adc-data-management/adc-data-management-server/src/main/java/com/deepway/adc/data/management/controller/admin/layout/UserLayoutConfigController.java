package com.deepway.adc.data.management.controller.admin.layout;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.deepway.adc.data.management.controller.admin.layout.vo.LayoutConfigVO;
import com.deepway.adc.data.management.controller.admin.layout.vo.LayoutQueryVO;
import com.deepway.adc.data.management.controller.admin.layout.vo.SaveLayoutConfigVO;
import com.deepway.adc.data.management.service.layout.UserLayoutConfigService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import jakarta.annotation.Resource;
import jakarta.annotation.security.PermitAll;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;

@RestController
@RequestMapping("/data/visual/layout")
public class UserLayoutConfigController {

    @Resource
    private UserLayoutConfigService userLayoutConfigService;

    @PostMapping("/save")
    public CommonResult<Long> saveConfig(@RequestBody @Valid SaveLayoutConfigVO dto) {
        dto.setUserId(String.valueOf(getLoginUserId()));
        return success(userLayoutConfigService.saveConfig(dto));
    }

    @PostMapping("/update")
    public CommonResult<String> updateConfig(@RequestBody SaveLayoutConfigVO dto) {
        dto.setUserId(String.valueOf(getLoginUserId()));
        userLayoutConfigService.updateConfig(dto);
        return success("操作成功");
    }

    @PostMapping("/list")
    @PermitAll
    @TenantIgnore
    public CommonResult<IPage<LayoutConfigVO>> listConfigs(@RequestBody @Valid LayoutQueryVO dto) {
        dto.setUserId(String.valueOf(getLoginUserId()));
        return success(userLayoutConfigService.listConfigs(dto));
    }

    @PostMapping("/delete")
    public CommonResult<String> deleteConfig(@RequestBody SaveLayoutConfigVO dto) {
        dto.setUserId(String.valueOf(getLoginUserId()));
        userLayoutConfigService.deleteConfig(dto.getId(), dto.getUserId());
        return success("操作成功");
    }
}

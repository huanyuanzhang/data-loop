package com.deepway.adc.data.management.controller.rpc.clip;

import com.deepway.adc.data.management.api.clip.ClipApi;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipBySourceRefRespVO;
import com.deepway.adc.data.management.convert.ClipDataConvert;
import com.deepway.adc.data.management.dto.ClipDTO;
import com.deepway.adc.data.management.dto.ClipListByPingCodeReqDTO;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * RPC 服务 - Clip：供其它微服务通过 Feign 调用（路径前缀 /rpc-api，安全配置已放行）
 */
@RestController
@Validated
@RequiredArgsConstructor
public class ClipRpcController implements ClipApi {

    private final ClipService clipService;

    @Override
    @TenantIgnore
    public CommonResult<List<ClipDTO>> getClipListByPingCodeNos(ClipListByPingCodeReqDTO reqDTO) {
        List<ClipBySourceRefRespVO> voList = clipService.getClipListByPingCodeNos(reqDTO.getPingCodeNoList());
        return success(ClipDataConvert.INSTANCE.convertToDTOList(voList));
    }

}

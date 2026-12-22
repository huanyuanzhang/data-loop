package com.deepway.adc.system.api.dept;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.system.api.dept.dto.PostRespDTO;
import com.deepway.adc.system.dal.dataobject.dept.PostDO;
import com.deepway.adc.system.service.dept.PostService;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import jakarta.annotation.Resource;
import java.util.Collection;
import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

@RestController // 提供 RESTful API 接口，给 Feign 调用
@Validated
public class PostApiImpl implements PostApi {

    @Resource
    private PostService postService;

    @Override
    public CommonResult<Boolean> validPostList(Collection<Long> ids) {
        postService.validatePostList(ids);
        return success(true);
    }

    @Override
    public CommonResult<List<PostRespDTO>> getPostList(Collection<Long> ids) {
        List<PostDO> list = postService.getPostList(ids);
        return success(BeanUtils.toBean(list, PostRespDTO.class));
    }

}

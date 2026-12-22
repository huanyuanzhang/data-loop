package com.deepway.adc.data.collection.repository.tagging;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagAccessCodeMapper;
import com.deepway.adc.data.collection.repository.query.tagging.TagAccessCodeQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

/**
 * 人员访问码 Repository。
 */
@Repository
@Slf4j
public class TagAccessCodeRepository {

    @Resource
    private TagAccessCodeMapper tagAccessCodeMapper;

    public void insert(TagAccessCodeDO accessCode) {
        tagAccessCodeMapper.insert(accessCode);
    }

    public TagAccessCodeDO selectById(Long id) {
        return tagAccessCodeMapper.selectById(id);
    }

    /** 按访问码明文查询有效码，登录校验用。 */
    public TagAccessCodeDO selectByAccessCode(String accessCode) {
        LambdaQueryWrapperX<TagAccessCodeDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagAccessCodeDO::getAccessCode, accessCode);
        return tagAccessCodeMapper.selectOne(wrapper);
    }

    public void update(TagAccessCodeDO accessCode) {
        tagAccessCodeMapper.updateById(accessCode);
    }

    public PageResult<TagAccessCodeDO> selectPage(TagAccessCodeQuery query) {
        Page<TagAccessCodeDO> page = MyBatisUtils.buildPage(query);
        tagAccessCodeMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }
}

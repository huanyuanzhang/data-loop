package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagProgressRow;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

@Mapper
public interface TagProgressMapper {

    List<TagProgressRow> selectLatestTagProgress();
}

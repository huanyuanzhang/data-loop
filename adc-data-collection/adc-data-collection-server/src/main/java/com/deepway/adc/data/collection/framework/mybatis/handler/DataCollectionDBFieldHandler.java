package com.deepway.adc.data.collection.framework.mybatis.handler;

import com.deepway.adc.framework.mybatis.core.handler.DefaultDBFieldHandler;
import org.apache.ibatis.reflection.MetaObject;

import java.time.LocalDateTime;
import java.util.Objects;

/**
 * 时间字段自动填充处理器
 *
 * 框架默认的 {@link DefaultDBFieldHandler} 仅对继承 BaseDO 的实体生效，
 * 本项目 DO 均为独立 POJO，因此按字段名兜底填充 createTime / updateTime。
 *
 * 与框架默认实现的差异：updateFill 强制刷新 updateTime。
 * 框架实现仅在 updateTime 为 null 时填充，而项目中普遍先 selectById 再 updateById，
 * 此时实体的 updateTime 已带有库中旧值，会导致更新时间无法刷新。
 */
public class DataCollectionDBFieldHandler extends DefaultDBFieldHandler {

    private static final String FIELD_CREATE_TIME = "createTime";
    private static final String FIELD_UPDATE_TIME = "updateTime";

    @Override
    public void insertFill(MetaObject metaObject) {
        // 保留框架对 BaseDO 子类的 creator / updater 填充能力
        super.insertFill(metaObject);
        LocalDateTime now = LocalDateTime.now();
        fillTimeIfNull(metaObject, FIELD_CREATE_TIME, now);
        fillTimeIfNull(metaObject, FIELD_UPDATE_TIME, now);
    }

    @Override
    public void updateFill(MetaObject metaObject) {
        super.updateFill(metaObject);
        // 强制覆盖，确保每次更新都刷新为当前时间
        if (metaObject.hasSetter(FIELD_UPDATE_TIME)) {
            setFieldValByName(FIELD_UPDATE_TIME, LocalDateTime.now(), metaObject);
        }
    }

    private void fillTimeIfNull(MetaObject metaObject, String fieldName, LocalDateTime value) {
        if (metaObject.hasSetter(fieldName) && Objects.isNull(getFieldValByName(fieldName, metaObject))) {
            setFieldValByName(fieldName, value, metaObject);
        }
    }

}

package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerDefReqVO;
import com.fasterxml.jackson.databind.JsonNode;
import com.networknt.schema.JsonSchema;
import com.networknt.schema.JsonSchemaFactory;
import com.networknt.schema.SpecVersion;
import com.networknt.schema.ValidationMessage;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;

/**
 * Trigger 定义 JSON Schema 校验器。
 * <p>
 * 在触发器定义创建/更新入口，按车端协议的 trigger 条目结构
 * （classpath:schema/trigger-def.schema.json，draft-07）校验
 * conditions / data_collection / upload_policy，从数据源头拦截不合规结构。
 * <p>
 * schema 在 Bean 初始化时加载一次，后续校验复用同一 {@link JsonSchema} 实例，线程安全。
 */
@Slf4j
@Component
public class TriggerDefSchemaValidator {

    private static final String SCHEMA_LOCATION = "schema/trigger-def.schema.json";

    private final JsonSchema schema;

    public TriggerDefSchemaValidator() {
        JsonSchemaFactory factory = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V7);
        try (InputStream in = new ClassPathResource(SCHEMA_LOCATION).getInputStream()) {
            this.schema = factory.getSchema(in);
        } catch (Exception e) {
            throw new IllegalStateException("加载 trigger-def schema 失败: " + SCHEMA_LOCATION, e);
        }
    }

    /**
     * 校验触发器定义结构。
     * <p>
     * trigger_id 单独传入：创建场景取入参值，更新场景入参不携带 triggerId，需传库内既有值。
     *
     * @param reqVO     触发器定义请求
     * @param triggerId 触发器 ID（创建=入参，更新=库内现值）
     */
    public void validate(TriggerDefReqVO reqVO, String triggerId) {
        JsonNode triggerNode = OBJECT_MAPPER.valueToTree(toTriggerJson(reqVO, triggerId));
        Set<ValidationMessage> errors = schema.validate(triggerNode);
        if (!errors.isEmpty()) {
            String detail = errors.stream()
                    .map(ValidationMessage::getMessage)
                    .collect(Collectors.joining("; "));
            log.warn("TriggerDefSchemaValidator,trigger 结构不符合协议,triggerId={},errors={}", triggerId, detail);
            throw invalidParamException("Trigger 结构不符合协议: {}", detail);
        }
    }

    /**
     * 组装为协议 trigger 条目结构。仅写入非空字段：
     * 必填空值交由 schema 的 required 拦截，可填空不写入以免误报类型错误。
     */
    private Map<String, Object> toTriggerJson(TriggerDefReqVO reqVO, String triggerId) {
        Map<String, Object> trigger = new LinkedHashMap<>();
        putIfNotNull(trigger, "trigger_id", triggerId);
        putIfNotNull(trigger, "type", reqVO.getTriggerType());
        putIfNotNull(trigger, "name", reqVO.getName());
        putIfNotNull(trigger, "description", reqVO.getDescription());
        putIfNotNull(trigger, "priority", reqVO.getPriority() != null ? reqVO.getPriority().getCode() : null);
        putIfNotNull(trigger, "enabled", reqVO.getEnabled());
        return trigger;
    }

    private static void putIfNotNull(Map<String, Object> map, String key, Object value) {
        if (value != null) {
            map.put(key, value);
        }
    }
}

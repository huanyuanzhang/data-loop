# adc-data-collection

adc 数据采集服务。

## 模块

- `adc-data-collection-api`：对外 API 依赖模块
- `adc-data-collection-server`：服务启动模块

## 本地编译

```bash
mvn -pl adc-data-collection-server -am compile
```

项目使用 Java 17。

## 基础接口

```http
GET /data/collection/health
```

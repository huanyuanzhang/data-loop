## Hard Constraints
- 【提交/本地切换开关·每次必查】定时任务与RocketMQ消费者：本地测试时注释禁用，提交生产时恢复。禁用=注释全部9处`@EnableScheduling`+2处`@RocketMQMessageListener`；恢复=去掉注释。提交代码前必须确认这11处注解均为未注释状态；本地跑服务前必须确认这11处均为注释状态。二者方向相反，勿混。
- 定时任务需通过注释所有`@EnableScheduling`注解（共9处：主类+8个job类）来禁用，而非注释多个`@Scheduled`方法
- RocketMQ消费者需通过注释`@RocketMQMessageListener`注解（共2处）来禁用
- 项目依赖中需排除`hbase-protocol-shaded`、`javax.annotation-api:1.2`和`org.apache.tomcat:annotations-api:6.0.53`以解决与Spring 6的`javax.annotation.Resource`冲突
- 本地启动 Spring Boot 服务时禁止修改 yaml 文件覆盖日志路径，必须通过启动命令行参数 `--logging.file.name` 动态指定可写日志目录

## Engineering Conventions
- 定时任务由`@EnableScheduling`（主类及8个job类，含`DatasetPreheatStatusSyncJob`）和`@Scheduled`方法共同控制
- RocketMQ消费者通过`@RocketMQMessageListener`注解注册，而非仅依赖`RocketMQListener`接口

## Lessons Learned
- 仅注释主类的`@EnableScheduling`无法完全禁用定时任务，需处理所有job类上的`@EnableScheduling`注解
- 新增viewer目录探测逻辑时，优先使用`viewer_manifest.json`作为哨兵文件判断是否存在viewer数据集，避免遍历一级目录引入噪音
- clip可视化成员批量接口(`/members`)的OOM根因是「压缩解码」而非「原图读取」：前端播放默认`raw=false`走WebP压缩，旧代码(无viewer路由)拿`clip_standardization`高清原图(3840x2160,~970KB/帧JPEG)经scrimage解码成~31.6MB/帧位图，`vizImageExecutor`(8线程)并发≈253MB峰值打爆堆。viewer预览图(640x360,`scale_divisor=6`)解码仅~0.9MB/帧，是治愈手段。
- viewer目录与`label_10hz`/`annotation_10hz`两个对齐profile的相机`frame_id`完全一致(9相机0缺失)，切换viewer路由后播放不会缺帧/回退原图。`viewer_manifest.json`中`alignment.profile`虽声明为`annotation_10hz`，但实测两profile的相机frame_id相同。
- 本地 macOS 环境没有生产容器的 `/app/logs` 目录，直接启动 Spring Boot 服务时 Logback 会因无法创建日志目录抛出 FileNotFoundException 导致启动失败，必须通过 `--logging.file.name=/tmp/adc-data-management.log` 启动参数覆盖日志路径才能正常启动
- BOS AK/SK 凭证由 Spring 配置项 `adc.bos.access-key-id` 和 `adc.bos.secret-access-key` 注入，裸环境变量 `AK`/`SK` 不会被自动识别；本地未配置该配置项时 BosClientConfig 会返回 null，导致 BOS 查询不生效
- TreeMap 不接受 null 作为查询键，在 TopicFrameCache.getPayload 中必须在调用 TreeMap.get 之前先判断目标 Long 变量是否为 null，否则会触发 NullPointerException
- LocalClipSource 的 tarIndexCache 是无界 ConcurrentHashMap，定义的 MAX_INDEX_CACHE=64 未生效，存在本地模式长跑内存泄漏风险，必须补 LRU 驱逐逻辑
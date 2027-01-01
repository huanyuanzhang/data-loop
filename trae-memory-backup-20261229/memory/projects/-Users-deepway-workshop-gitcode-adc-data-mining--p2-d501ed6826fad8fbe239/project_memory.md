## Hard Constraints
- 本地默认 local profile 下 Nacos 配置中心已关闭，无法自动拉取数据源配置，必须手动补充 spring.datasource 和 spring.selectdb 配置才能启动
- dev 和 ali-adc-test profile 依赖阿里云 MSE Nacos 配置中心拉取数据源配置，本地无需修改 yaml 即可连接环境数据库

## Lessons Learned
- BeanCreationNotAllowedException 是 Spring 上下文启动失败后清理阶段抛出的次生异常，不能作为根因定位依据，必须向上追溯第一条真实启动失败异常
apiVersion: apps/v1
kind: Deployment
metadata:
  #命名规范:应用名称-版本
  name: ${appName}-deploy
  namespace: fe-${NameSpace}
  labels:
    app: ${appName}
    ${profilesActive}-deployOrderId: '${deployOrderId}'
    ${profilesActive}-watch-app: devops-watch
spec:
  #保留历史版本数量
  revisionHistoryLimit: 3
  replicas: ${replicasNum}
  selector:
    matchLabels:
      app: ${appName}
      version: v2
#  minReadySeconds: 60       #滚动升级时60s后认为该pod就绪
  strategy:
    rollingUpdate:  ##由于replicas为3,则整个升级,pod个数在2-4个之间
      maxSurge: 2      #滚动升级时会先启动1个pod
      maxUnavailable: 0 #滚动升级时允许的最大Unavailable的pod个数
  template:
    metadata:
      labels:
        app: ${appName}
        version: v2
        ${profilesActive}-deployOrderId: '${deployOrderId}'
        ${profilesActive}-watch-app: devops-watch
      annotations:
        #enable istio sidecar injection
        sidecar.istio.io/inject: "true"
    spec:
      terminationGracePeriodSeconds: 90 ##k8s将会给应用发送SIGTERM信号，可以用来正确、优雅地关闭应用,默认为30秒
      imagePullSecrets:
      - name: registrykey-ent
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            - labelSelector:
                matchExpressions:
                  - key: "app"
                    operator: In
                    values:
                    - ${appName}
              topologyKey: "kubernetes.io/hostname"
      dnsConfig:
        nameservers:
        - 169.254.20.10
        options:
        - name: ndots
          value: "5"
        - name: attempts
          value: "2"
        - name: timeout
          value: "1"
        searches:
        - ${NameSpace}.svc.cluster.local
        - svc.cluster.local
        - cluster.local
      dnsPolicy: None
      priorityClassName: priority-${priority}
      containers:
      - name: ${appName}
        #image: registry.cn-beijing.aliyuncs.com/example/example_web:${BUILD_NUMBER}
        image: ${image}
        imagePullPolicy: Always
        #livenessProbe: #kubernetes认为该pod是存活的,不存活则需要重启
        #  httpGet:
        #    path: /
        #    port: 8080
        #    scheme: HTTP
        #  initialDelaySeconds: 60 ## equals to the maximum startup time of the application + couple of seconds
        #  timeoutSeconds: 5
        #  successThreshold: 1
        #  failureThreshold: 5
        #readinessProbe: #kubernetes认为该pod是启动成功的
        #  httpGet:
        #    path: /
        #    port: 8080
        #    scheme: HTTP
        #  initialDelaySeconds: 30 ## equals to minimum startup time of the application
        #  timeoutSeconds: 5
        #  successThreshold: 1
        #  failureThreshold: 5
        readinessProbe:
          tcpSocket:
            port: 80
          initialDelaySeconds: 20
          periodSeconds: 10
        livenessProbe:
          tcpSocket:
            port: 80
          initialDelaySeconds: 10
          periodSeconds: 20
        resources:
          # keep request = limit to keep this container in guaranteed class
          requests:
            cpu: ${cpuValue}
            memory: ${memoryValue}
          limits:
            cpu: ${cpuLimit}
            memory: ${memoryLimit}
        env:
          - name: MICRO_EXT_EXPORTER_PORT
            value: "${env}"
        #日志采集
          #- name: aliyun_logs_liveops-k8s-access-serverlog
          #  value: "stdout"
          #- name: aliyun_logs_liveops-k8s-access-serverlog
          #  value: "/var/log/*.log"
        ports:
          - name: tcp
            containerPort: 80
          #- name: metrics
          #  containerPort: 55135


sh '''
    #!/bin/bash
    set -e
    # 检查是否存在自定义构建脚本，若存在，则调用，否则，执行默认构建脚本
    if [ -e ".APP_META/build.sh" ]
    then
      echo "run custom build script"
      sh .APP_META/build.sh
      exit $?
    fi
    echo "run default build script"
    echo "应用名为：${appName}"
    #代码规范检查

    #启用nvm多版本
    
    export NVM_DIR="$HOME/.nvm"
    [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
    #export NODE_OPTIONS="--max_old_space_size=2000"
    
    # nvm use 16
    # nvm alias default 16


    #npm编译
    echo "环境变量：${env}"
    
    
    if [ "${appName}" = "fe-crm" ]; 
    then
       nvm use v22.22
       npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
       pnpm install
   elif [ "${appName}" = "fe-crm-intl" ]; 
    then
       nvm use v14.18
       npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
       npm install
    elif [ "${appName}" = "fe-crm-intl-1290" ]; 
    then
       nvm use v14.18
       npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
       npm install
    elif [ "${appName}" = "fe-crm-intl-1291" ]; 
    then
       nvm use v14.18
       npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
       npm install
    elif [ "${appName}" = "fe-crm-intl-1292" ]; 
    then
       nvm use v14.18
       npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
       npm install
    elif [ "${appName}" = "fe-hr-st" ]; 
    then
        nvm use v14.18
        nvm alias default v14.18
        npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
        # npm cache clean --force  # 强制清除缓存
        # rm -rf node_modules     # 删除 node_modules
        # rm package-lock.json    # 删除 lock 文件（如果有 yarn.lock 也删除）
        npm install             # 重新安装依赖
    elif [ "${env}" = "ali-adc-online" ] || [ "${env}" = "ali-adc-test" ] || [ "${env}" = "logsim-platform-frontend "]  || [ "${env}" = "ali-wlcb-adc-online" ] ; 
    then
       nvm use v22.22
       corepack enable
       pnpm install
    else

    #npm编译
    echo "环境变量：${env}"
    nvm use v18.20
    nvm alias default v18.20
    npm config set registry http://nexus.deepway-inc.com/repository/npm-group/
    rm -rf node_modules package-lock.json


    npm install --legacy-peer-deps
    
    fi


    if  [ ${env} = "dev01" ]
    then
       npm run build:dev
       echo "npm run  build:dev"
    elif  [ ${env} = "test02" ]
    then
       npm run build:test02
       echo "npm run build:test02"
    elif  [ ${env} = "online01" ]
    then
       npm run build:prod
       echo "npm run build:prod"
    elif  [ ${env} = "ali-sg-online01" ]
    then
       npm run build:prod-sg
       echo "npm run build:prod-sg"
    elif  [ ${env} = "ali-uae-online" ]
    then
       npm run build:prod-ae
       echo "npm run build:prod-ae"
    elif  [ ${env} = "ali-sv-online" ]
    then
       npm run build:prod-us
       echo "npm run build:prod-us"
    elif  [ ${env} = "ali-adc-online" ] || [${env} = "ali-wlcb-adc-online" ]
    then
       npm run build:prod
       echo "npm run build:prod"
    elif  [ ${env} = "ali-adc-test" ]
    then
       npm run build:test
       echo "npm run build:test"
    else
       npm run build:test
       echo "npm run build:test"
    fi

     #npm run build:prod
    
    #dist目标文件安全扫描
    
    #dependency-check --failOnCVSS 11 -s dist/
      '''
    echo '编译成功 '
echo "应用名为：${appName}"
echo "环境变量：${env}"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use v22.22
corepack enable
pnpm install
pnpm config set registry http://nexus.deepway-inc.com/repository/npm-group/
cd studio/cloud_viewer
pnpm install

pnpm run build:prod_s
cd ../../
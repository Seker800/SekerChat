# Environment Model

SekerChat 现在采用单一环境口径：

- 生产是两台主机：应用层在 2080 NAS，数据层在群晖 DS920+（下文 `.89`）
- 本机是纯开发
- 生产数据只允许单向复制到本机做测试

## Production

生产环境由两台固定主机组成：

| 主机 | SSH 别名 | 角色 | 运行内容 |
| --- | --- | --- | --- |
| 2080 NAS（Ubuntu 24.04） | `2080nas` | 应用层 | `frontend`、`backend`，以及发布时的一次性 `migrate` job |
| 群晖 DS920+（DSM 7） | `nas` | 数据层 | `postgres`（`:5433`）、`minio`（`:9000`），以及应用冷备容器 |

职责边界：

- 只有 2080 跑应用容器；群晖上的 frontend/backend 是冷备，不接收公网流量
- 两台主机都不负责构建应用镜像，镜像只在本机构建
- 正式数据（PostgreSQL 数据目录、MinIO 对象）只留在群晖数据面
- 应用经内网访问数据面：`.env` 里 `DATABASE_URL` 指向群晖 `:5433`，`S3_ENDPOINT` 指向群晖 `:9000`
- 公网入口由路由器 nginx 终结 TLS 后回源 2080 的 `:8080`

发布方式：

1. 在本机构建 `linux/amd64` 镜像
2. 导出为 tar.gz
3. 上传到 2080 应用主机
4. 2080 执行 `docker load`
5. 2080 执行 app-only release 脚本：触发数据面主机备份、显式 migration job（写群晖的库）、
   backend readiness、frontend

禁止在群晖上执行应用发布或 `up -d frontend backend`；唯一例外是灾备回切，且必须显式设置
`SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1`。

生产目录约定（2080 应用主机）：

```text
~/sekerchat/
  docker-compose.yml
  release.sh
  rollback-app.sh
  verify-app-compose.sh
  app-release-lib.sh
  .env               # DATABASE_URL / S3_ENDPOINT 指向数据主机
  backup.sh          # 转发到数据主机执行 pg_dump 的薄封装
  images/
  monitoring/
```

生产目录约定（群晖数据主机）：

```text
/volume1/docker/sekerchat/
  docker-compose.yml # 冷备用，正常发布不引用
  .env               # 数据面配置
  backup.sh          # 真正的 pg_dump 备份脚本
  maintenance/       # postgres/minio 维护定义
  data/
    postgres/
    minio/
  images/
  backups/
    postgres/
```

正式生产入口：

- `APP/deploy/synology/docker-compose.yml`
- `APP/docs/synology-deployment.md`

`APP/deploy/synology/docker-compose.yml` 只包含应用服务和显式 migration profile；
PostgreSQL/MinIO 定义位于 `maintenance/`，正常发布命令永远不引用它。

## Development

开发环境固定在本机。

代码运行方式：

- 前端本机裸跑：`npm run dev:frontend`
- 后端本机裸跑：`npm run dev:backend`

数据面运行方式：

- PostgreSQL 通过 `APP/deploy/local-dev/docker-compose.yml` 运行
- MinIO 通过 `APP/deploy/local-dev/docker-compose.yml` 运行

本机目录建议：

```text
~/sekerchat-dev/
  compose/
  runtime/
  imports/
```

如果直接复用仓库内模板，至少要保持这三类职责：

- `compose/`：本机开发数据面的 compose
- `runtime/`：本机开发数据
- `imports/`：从生产导入的快照或对象样本

开发硬规则：

- 本机开发环境绝不直连群晖生产数据面（PostgreSQL / MinIO）
- 本机迁移、测试、脚本不得直接打生产数据面

## Production Data Copy

允许的数据路径只有一条：

1. 在数据主机（群晖）导出 PostgreSQL dump
2. 复制 dump 到本机 `imports/`
3. 恢复到本机开发库
4. 必要时脱敏
5. 本机前后端只连接本机恢复后的数据

如需对象存储样本，也只允许：

1. 从生产导出少量测试对象
2. 复制到本机
3. 导入本机 MinIO

禁止事项：

- 本机代码直接连接群晖生产 PostgreSQL
- 本机代码直接连接群晖生产 MinIO
- 开发脚本、迁移、测试直接操作生产数据

## Release Model

每个可发布版本必须绑定三样东西：

- `APP/package.json` 的 `version`
- Docker image tag
- Git tag

示例：

- package version: `0.4.0`
- frontend image: `sekerchat-frontend:v0.4.0`
- backend image: `sekerchat-backend:v0.4.0`
- git tag: `v0.4.0`

推荐顺序：

1. 本机完成开发
2. 本机验证通过
3. 把根包和所有 workspace 更新为同一个、从未使用过的新版本号并提交
4. 使用完全一致的 `v<version>` 构建并导出镜像；构建脚本会拒绝版本不一致或带临时后缀的 tag
5. 部署到 2080 应用主机（数据面在群晖，不参与应用发布）
6. 生产验证通过后，在同一个发布提交上打 annotated Git tag

不要复用已经构建过的镜像 tag，也不要在生产验证前提前打正式 Git tag。

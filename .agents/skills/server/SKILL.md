---
name: server
description: 查阅或连接 FEEI.CN 公网服务器和局域网 Mac mini，检查运行状态。适用于本项目的服务器、feei.cn、wufeifei.com、Nginx、证书、线上部署、照片视频处理，以及 macmini.local 的负载和 macnimi 自托管 Runner 排查。纯本地开发及其他主机不适用。
---

# 服务器运维

## 选择主机

| 主机 | 地址与网络 | SSH 账号 | 端口 | 系统与配置 | 用途与监控 |
|---|---|---|---|---|---|
| [FEEI.CN](references/feei.md) | 公网 `feei.cn`（`110.42.44.188`） | `root` | `10022` | CentOS Stream 9，8 vCPU，约 7.5 GiB 内存 | Nginx 站点、发布构建、照片和视频处理，`feei-health` 监控 |
| [Mac mini](references/macmini.md) | 局域网 `macmini.local`（`192.168.1.111`） | `feei` | `22` | macOS 27.0.1，10 个逻辑核心，16 GiB 内存 | GitHub Actions 自托管 Runner、自动化和数据同步，Netdata 监控 |

地址和配置于 2027-01-01 核对。优先使用域名，IP 仅供核对。只查登录方式或已记录的情况时无需联网。

- 按用户指明的主机和当前对话选择目标。没有其他上下文时，本项目的“看看服务器”“线上部署”“刚上传的照片没处理”指向 FEEI.CN。旧域名 `wufeifei.com` 也由该机处理。
- “看看 macmini”、局域网连接、唤醒后负载和 `macnimi` 数据同步任务指向 Mac mini。区分站点发布和自托管 Runner 的任务。用户要求检查两台时分别报告，目标仍不明确时先确认。

## 登录与巡检

需要交互登录时，只执行目标主机对应的一行。沿用本机已有的 SSH 授权。

```sh
ssh -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ForwardAgent=no -o ClearAllForwardings=yes -p 10022 root@feei.cn
ssh -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ForwardAgent=no -o ClearAllForwardings=yes -p 22 feei@macmini.local
```

查当前状态时，从项目根目录运行对应的只读脚本。脚本会先核对远端主机名和账号。其他非交互查询沿用脚本中的 SSH 选项和身份检查。主机密钥未知、变更或身份不符时停止并核对，不关闭校验。

| 目标 | 巡检命令 | 按需查阅 |
|---|---|---|
| FEEI.CN | `sh .agents/skills/server/scripts/feei-status.sh` | [源站与公网、证书、部署、媒体队列和磁盘](references/feei.md) |
| Mac mini | `sh .agents/skills/server/scripts/macmini-status.sh` | [局域网连通性、系统负载、唤醒和 Runner](references/macmini.md) |

报告检查时间、实测结果和未能验证的部分。监控数据要核对采样时间，历史记录不能代替现状。只要求检查时保持只读，变更按本次请求和仓库 `AGENTS.md` 执行。登录成功和以往的确认不授权新的变更。

本技能随仓库公开。只记录必要的连接信息、运维方法和核对日期。日志和媒体排查优先返回统计，不展示私人文件名、完整命令行、配置或未脱敏的请求。不要索取或保存密码、私钥、恢复密钥、令牌和会话信息。

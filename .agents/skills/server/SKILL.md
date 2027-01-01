---
name: server
description: 查阅、巡检和比较 FEEI.CN 公网服务器、局域网 Mac mini 和本地服务器 MacBook Pro。适用于服务器配置、登录、负载、磁盘、整机文件备份与恢复检查，feei.cn、wufeifei.com 的 Nginx、证书、线上部署与照片视频处理，以及 macmini.local 的 macnimi 自托管 Runner 排查。普通本地代码开发及其他主机不适用。
---

# 服务器运维

## 选择主机

| 主机 | 地址与网络 | 账号 | 访问方式 | 用途与监控 |
|---|---|---|---|---|
| [FEEI.CN](references/feei.md) | 公网 `feei.cn`（`110.42.44.188`） | `root` | SSH `10022` | Nginx 站点、发布构建、照片和视频处理，`feei-health` 监控 |
| [Mac mini](references/macmini.md) | 局域网 `macmini.local`（`192.168.1.111`） | `feei` | SSH `22` | GitHub Actions 自托管 Runner、自动化、数据同步、外置盘加密备份，Netdata 监控 |
| [MacBook Pro](references/macbook.md) | 本机 `MacBook-Pro.local`（`192.168.1.86`） | `feei` | 本机终端，远程登录已关闭 | 项目开发、本地构建、通过 SSH 管理另两台服务器 |

| 配置 | FEEI.CN | Mac mini | MacBook Pro |
|---|---|---|---|
| 系统 | CentOS Stream 9，x86_64，VMware | macOS 27.0.1，arm64 | macOS 26.6.1，arm64 |
| CPU | Xeon E5-2682 v4，8 vCPU | Apple M4，4 性能核 + 6 能效核 | Apple M1 Max，8 性能核 + 2 能效核 |
| GPU | VMware 虚拟显卡 | 10 核 | 32 核 |
| 内存 | 系统可见约 7.5 GiB | 16 GiB | 64 GiB |
| 磁盘 | 虚拟盘 60 GiB + 100 GiB（`/data`） | 251 GB 内置 SSD，另接 8 TB USB 盘 | 2 TB 内置 SSD |

地址和配置于 2027-01-01 核对。远程连接优先使用域名，IP 仅供核对。只查登录方式或已记录的配置时无需联网。比较当前余量时重新采样，外接盘单列并确认是否挂载。

- 按用户指明的主机和当前对话选择目标。没有其他上下文时，本项目的“看看服务器”“线上部署”“刚上传的照片没处理”指向 FEEI.CN。旧域名 `wufeifei.com` 也由该机处理。
- “看看 macmini”、Mac mini 唤醒后负载和 `macnimi` 数据同步任务指向 Mac mini。区分站点发布和自托管 Runner 的任务。
- “备份成功了吗”“能恢复吗”先查 [Mac mini 的备份记录](references/macmini.md#异机备份)，看最近成功时间和恢复验证。源端采集出错再查 FEEI.CN。
- “本地服务器”“本机 MacBook Pro”指向清单中的 MacBook Pro。在其他机器打开仓库时，不能把当前机器当成这台 MacBook Pro。
- “三台”“全部服务器”覆盖清单中的三台机器。“这两台”按上下文选择，目标仍不明确时先确认。逐台报告结果，某台无法核验时标明缺失。

## 登录与巡检

MacBook Pro 直接使用本机终端。交互登录远程主机时，只执行目标主机对应的一行，沿用本机已有的 SSH 授权。

```sh
ssh -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ForwardAgent=no -o ClearAllForwardings=yes -p 10022 root@feei.cn
ssh -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ForwardAgent=no -o ClearAllForwardings=yes -p 22 feei@macmini.local
```

查当前状态时，从项目根目录运行对应的只读脚本。脚本先核对主机名和账号，本机还核对系统和机型。其他远程非交互查询沿用脚本中的 SSH 选项和身份检查。主机密钥未知、变更或身份不符时停止并核对，不关闭校验。

| 目标 | 巡检命令 | 按需查阅 |
|---|---|---|
| FEEI.CN | `sh .agents/skills/server/scripts/feei-status.sh` | [源站与公网、证书、部署、媒体队列和磁盘](references/feei.md) |
| Mac mini | `sh .agents/skills/server/scripts/macmini-status.sh` | [局域网连通性、系统负载、唤醒、Runner 与备份](references/macmini.md) |
| MacBook Pro | `sh .agents/skills/server/scripts/macbook-status.sh` | [本机身份、负载、磁盘与远程登录状态](references/macbook.md) |

报告检查时间、实测结果和未能验证的部分。监控数据要核对采样时间，历史记录不能代替现状。只要求检查时保持只读，变更按本次请求和仓库 `AGENTS.md` 执行。登录成功和以往的确认不授权新的变更。

本技能随仓库公开。只记录必要的连接信息、运维方法和核对日期。日志和媒体排查优先返回统计，不展示私人文件名、完整命令行、配置或未脱敏的请求。不要索取或保存密码、私钥、恢复密钥、令牌和会话信息。

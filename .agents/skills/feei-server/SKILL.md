---
name: feei-server
description: 在 FEEI.CN 项目或明确指向 feei.cn、wufeifei.com 时，查找服务器登录方式和线上环境，处理 SSH、Nginx、域名证书、GitHub Actions 发布、线上故障、磁盘及照片视频上传问题。项目内仅说“服务器”“线上部署”或“刚上传的照片没处理”也适用。纯本地开发和其他主机不适用。
---

# FEEI.CN 服务器

本技能公开记录连接方式和运维流程，登录仍需本机已有的 SSH 授权。用户已指明 FEEI.CN 生产环境时直接使用下面的入口，不需要再问主机、端口或账号。若问题只涉及记录里的信息，可以直接查阅，不必联网。

- 交互登录用 `ssh -p 10022 root@feei.cn`。主机名应为 `wff`，公网入口是 `10022`，机器内部 sshd 监听 `22`。
- 用户要检查服务器现状时，可运行本技能的 [scripts/status.sh](scripts/status.sh)。它只查询状态，显示当前版本、站点响应、服务、证书、磁盘和媒体队列摘要。其他只读查询可按以下格式单独执行。

```sh
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
  -o ConnectTimeout=8 -o ForwardAgent=no -o ClearAllForwardings=yes \
  -p 10022 root@feei.cn 'hostname; date -Is'
```

遇到主机密钥变更或主机身份不符时，暂停并核对。认证失败先区分网络、主机校验和本机 SSH 身份问题，保留密钥校验，不索取或记录密码、私钥、验证码和会话数据。

## 按任务查阅

[服务器记录](references/operations.md) 按站点与证书、发布、照片视频和系统维护分节。服务是否运行、证书期限、已发布版本和剩余空间以当次实测为准。长期入口或目录有变化时，更新项目内的记录并注明核对日期。提交前检查说明、脚本和参考资料，排除认证凭证、带签名的链接、原始日志和个人数据。

按当前请求和仓库 `AGENTS.md` 判断操作范围。登录信息及此前的变更确认不构成新的生产变更授权。用户只要求检查时只读，检查日志或媒体时优先返回统计，不展示私人文件名、原片、完整配置和未脱敏的请求路径。

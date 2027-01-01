---
name: macmini-server
description: 连接和排查本项目的局域网 Mac mini（macmini.local）。适用于“看看 macmini”、SSH 连通性、负载、唤醒后服务状态和 macnimi 自托管 Runner 排查。FEEI.CN 公网站点和当前开发机不适用。
---

# Mac mini 服务器

## 连接与身份

用户指定 Mac mini 时，使用局域网主机 `macmini.local`、账号 `feei`、SSH 端口 `22` 和本机已有授权。需要交互登录时在本机执行以下命令。

```sh
ssh -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ForwardAgent=no \
  -o ClearAllForwardings=yes -p 22 feei@macmini.local
```

登录后用 `scutil --get LocalHostName` 和 `id -un` 核对 `macmini` 和 `feei`。主机密钥未知、变更或身份不符时停下核对，不跳过校验。不要索取或保存密码、私钥、恢复密钥或会话信息。

- 只问能否访问时，在发起连接的 Mac 上依次检查 `dscacheutil -q host -a name macmini.local`、`ping -c 3 macmini.local` 和 `nc -G 3 -vz macmini.local 22`。分别报告解析、网络和端口结果，端口通不代表已登录。
- 域名可解析却立即报 `No route to host` 时，检查是否在同一局域网，再查发起连接的应用在「系统设置 → 隐私与安全性 → 本地网络」中的权限。此前 Orca 曾被系统拒绝访问局域网，诊断结果为 `Local network prohibited`。
- 2027-01-01 核对时，IPv4 为 `192.168.1.111`，机型标识为 `Mac16,10`，10 个逻辑核心、16 GiB 内存，运行 macOS 27.0.1。地址可能变化，以当次解析和 SSH 主机校验为准。

## 状态与负载

查当前状态时，从项目根目录运行[只读巡检脚本](scripts/status.sh)。

```sh
sh .agents/skills/macmini-server/scripts/status.sh
```

按检查时间报告负载趋势、CPU 空闲率、交换空间、磁盘余量和相关服务。只问历史记录或登录方式时可直接查本文件。检查时不更改休眠、FileVault 或服务配置，不输出完整命令行、私人路径或原始日志。

- **负载偏高**时，在远端用 `iostat -w 2 -c 6` 查看后五次采样，配合 `ps -Acr -o pid,%cpu,time,comm | head -12` 区分持续占用与短时启动。Netdata 的历史负载可在 Mac mini 本机查询 `curl --noproxy '*' -fsS --max-time 5 'http://127.0.0.1:19999/api/v1/data?chart=system.load&after=-900&points=30&format=json'`。按返回的时间和字段名读数，缺失的数据不能按零处理。
- **刚唤醒或解锁**时，对照 `sysctl kern.waketime`、服务启动时间与事件附近的系统日志。2027-01-01 解锁 FileVault 后，内核记录了 `userspace reboot`，随后桌面、Spotlight 索引和 Biome 同步进程集中启动，负载在几分钟内回落。再次遇到高负载要重新取证，不能仅凭 `uptime` 推断后台服务连续在线。
- **数据同步异常**时，核对 `.github/workflows/macnimi-data-sync.yml` 的 `sync` 作业。Runner 标签确实拼作 `macnimi`，SSH 主机名仍为 `macmini.local`。`Runner.Listener` 是监听进程，空闲时可以没有 `Runner.Worker`。结合 GitHub 上的 Runner 在线状态、作业排队与运行结果判断同步是否成功。

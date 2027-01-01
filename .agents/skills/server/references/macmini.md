# 局域网 Mac mini

2027-01-01 核对时机型标识为 `Mac16,10`。地址与登录命令见[服务器清单](../SKILL.md)。登录后用 `scutil --get LocalHostName` 和 `id -un` 核对主机名 `macmini` 和账号 `feei`。

## 局域网连接

- 只问能否访问时，在发起连接的 Mac 上依次检查 `dscacheutil -q host -a name macmini.local`、`ping -c 3 macmini.local` 和 `nc -G 3 -vz macmini.local 22`。分别报告解析、网络和端口结果，端口通不代表已登录。
- 域名可解析却立即报 `No route to host` 时，检查是否在同一局域网，再查发起连接的应用在「系统设置 → 隐私与安全性 → 本地网络」中的权限。此前 Orca 曾被系统拒绝访问局域网，诊断结果为 `Local network prohibited`。

## 状态与负载

[只读巡检脚本](../scripts/macmini-status.sh)检查唤醒时间、负载、CPU 空闲率、交换空间、磁盘余量、桌面和后台进程启动时间，并在远端访问 Netdata。检查时保留休眠、FileVault 和服务配置。

- **负载偏高**时，在远端用 `iostat -w 2 -c 6` 查看后五次采样，配合 `ps -Acr -o pid,%cpu,time,comm | head -12` 区分持续占用与短时启动。Netdata 的历史负载可在 Mac mini 本机查询 `curl --noproxy '*' -fsS --max-time 5 'http://127.0.0.1:19999/api/v1/data?chart=system.load&after=-900&points=30&format=json'`。按返回的时间和字段名读数，缺失的数据不能按零处理。
- **刚唤醒或解锁**时，对照 `sysctl kern.waketime`、服务启动时间与事件附近的系统日志。2027-01-01 解锁 FileVault 后，内核记录了 `userspace reboot`，随后桌面、Spotlight 索引和 Biome 同步进程集中启动，负载在几分钟内回落。再次遇到高负载要重新取证，不能仅凭 `uptime` 推断后台服务连续在线。
- **数据同步异常**时，核对 `.github/workflows/macnimi-data-sync.yml` 的 `sync` 作业。Runner 标签确实拼作 `macnimi`，SSH 主机名仍为 `macmini.local`。`Runner.Listener` 是监听进程，空闲时可以没有 `Runner.Worker`。结合 GitHub 上的 Runner 在线状态、作业排队与运行结果判断同步是否成功。

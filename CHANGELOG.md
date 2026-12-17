# 变更记录

## v1.2.0 — 2026-12-17

### 外观：编入 Vantage 主题 + 仪表盘

- 上游 `anothaDev/luci-theme-vantage`（GPL-3.0，约 990 star）不在任何官方 feed 里，因此在 CI 里单独挂一条 feed：
  `src-git vantage https://github.com/anothaDev/luci-theme-vantage.git;main`
- 钉版本：`git -C feeds/vantage checkout 5d1c3fe18518`（2026-12-15，主题/仪表盘 `1.3.8`）。
  升级时改这一行 sha；删掉这段就跟随 main 最新。钉版本失败不中断编译，打印告警后走 main HEAD。
- `config.seed` 新增：`luci-theme-vantage`、`luci-app-vantage`，以及仪表盘用到的 `rpcd-mod-iwinfo`、
  `rpcd-mod-ucode`、`ucode-mod-rtnl`、`ucode-mod-nl80211`（全部 `=y`，避免被 `make defconfig` 优化掉）。
- 主题包自带 `uci-defaults/30_luci-theme-vantage`：全新安装（本固件刷机即全新）会自动把
  `luci.main.mediaurlbase` 指向 `/luci-static/vantage`，**刷完就是 Vantage，不用手动切**；
  升级或重装不会覆盖用户已选主题。
- CI 增加校验：两个包任一没进 `.config` 即 fail，不会静默出一个 bootstrap 界面的固件。
- 兼容性：该版本明确面向 OpenWrt 25.12（apk），与本固件基座一致；占用约 0.8 MB，rootfs 167 MB 无压力。

## v1.1.0 — 2026-12-17

### 存储扩容（方案 A：启用闲置的 app2_data 分区）

- 新增 `patches/1-mx4300-app2data-writable.patch`
  只删掉 `ipq8174-mx4300.dts` 中 `app2_data` 节点的 `read-only;`，起始 `0x20c00000`、大小 `0x16180000` 保持不变；
  `kernel` / `rootfs` / `alt_kernel` / `alt_rootfs` / `app2` 布局一个字节都没动，官方镜像仍可直接 `sysupgrade` 刷回。
- 新增 `files/etc/init.d/app2data`
  首次开机检测分区首 4 字节是否 `UBI#`，不是才 `ubiformat` 一次，随后 `ubiattach` → `ubimkvol -m` → 挂载到 `/mnt/app2_data`（约 350 MB）；`AUTOFORMAT=0` 可关闭自动格式化。
- `config.seed` 增加 `CONFIG_PACKAGE_ubi-utils=y`
  内核侧 `CONFIG_MTD_UBI` / `CONFIG_UBIFS_FS` 在 qualcommax 目标里本来就是 `y`，无需额外 kmod。
- CI 增加硬校验：补丁未生效（`app2_data` 仍只读）、`ubi-utils` 未选中、目标内核缺 UBI/UBIFS，任一条成立即 fail。

### 其它

- 提交作者邮箱统一为 `ywgf88@users.noreply.github.com`
- 远端改为 `ssh://git@ssh.github.com:443`（本机 22 端口被阻断）

## v1.0.0 — 2026-12-17

初始版本。

- 基座：`LiBwrt/LibWrt` 分支 `25.12-nss`，target `qualcommax/ipq807x`，满血 NSS
- 设备：Linksys MX4300（LN1301），IPQ8174 / 2GB RAM / 1GB NAND，双分区，单槽 rootfs 167 MB
- 代理：Passwall2 + sing-box 单核心，不装 xray-core，保留 v2ray-geoip / v2ray-geosite
- 插件：ttyd / commands / sftp / curl / htop / mtr / tcpdump / ethtool / iperf3；sqm / ddns / wol / watchcat / wifischedule / irqbalance / statistics / nlbwmon / temp-status；block-mount / usb-storage / ext4 / exfat / diskman / samba4 / wireguard / acme
- 明确不装：AdGuardHome、adblock、https-dns-proxy、smartdns、iStore、Python/Node/Java、Docker、OpenClash
- GitHub Actions 自包含编译流水线（release 磁盘、ccache、feeds、配置合并与校验、产物收集与 Release）
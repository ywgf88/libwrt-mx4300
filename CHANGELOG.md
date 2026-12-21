## v1.4.6（未发布）

- **homewrk 支持 ImageBuilder 快路径**：
  - tag 名含 `homewrk`（如 `v1.4.6-homewrk`）时全量构建用 `homewrk` profile，其余 tag 仍用 `mx4300`；
  - 快路径按 profile 自动挑对应的 Release（homewrk 只认 tag 含 `homewrk` 的，mx4300 避开），
    并在解包后先校 `ipq-wifi-linksys_homewrk`/`dockerd`（homewrk）或 `ipq-wifi-linksys_mx4200`（mx4300）是否在 ImageBuilder 的 `packages/` 里，
    避免 mx4300 产的 IB 跑 homewrk 时到 apk 阶段才报缺包（`ipq-wifi-linksys_homewrk (no such package)`）；
  - Release 清理改为每个 profile 各保留最近 3 个；快路径 artifact 名改为 `<profile>-ib-<run>`。
- **移除 `usteer` + `luci-app-usteer`**：多节点 OpenWrt Mesh 组网下，usteer 会误判弱信号并
  频繁踢客户端（日志 `deauthenticated due to local deauth request`），表现为无线设备
  连不上或连上几秒即掉线。`config.seed` / `config.seed.homewrk` 不再选中这两个包，
  CI 增加反向校验（usteer 回到配置即构建失败）。如需 band steering 可自行安装并调阈值。

- **借鉴卖家实机（Kwrt / linksys_homewrk profile）的四个改进**：
  1. uci-defaults 增加 `firewall.@defaults[0].flow_offloading_hw='1'`（ECM 硬件 offload 显式开启）
  2. 新增 `config.seed.homewrk`：linksys_homewrk profile，475MB UBI rootfs，预装 dockerd/dockerman/docker-compose，
     CI 支持 `profile` 输入选择两种构建；tag 构建仍固定 mx4300
  3. CI 删除 `ECM_INTERFACE_RAWIP_ENABLE`（照抄 Kwrt diy.sh，rawip 接口接管与常规拨号冲突）
  4. 出厂默认 LAN IP 改为 192.168.8.1（v1.4.5 已含）
- **修复：出厂默认 LAN 掩码变成 /32，LAN 侧完全不发 DHCP**（v1.4.4 起一直存在）。
  `90-mx4300-defaults` 写的是裸 IP `uci set network.lan.ipaddr='192.168.8.1'`，而上游
  25.12 的默认 network 已改成 CIDR 写法（`list ipaddr '192.168.1.1/24'`，不再有独立的
  `option netmask`）。这条 `uci set` 把 list 项替换成无前缀地址，netifd 按 `/32` 处理，
  dnsmasq 启动时报 `unable to set dhcp-range for dhcp uci config section 'lan' on
  interface 'br-lan'` 后跳过下发，有线和无线客户端全部退回 169.254，只能手动配静态
  IP 才能打开 LuCI。现在 ipaddr 带前缀并显式写 `netmask='255.255.255.0'` 兜底，
  默认网段同时从 192.168.8.x 移到 192.168.9.x（8.x 已被 AX5 旁路由占用，两个设备同段互撞）。
- 背景：卖家预刷的 Kwrt 25.12-SNAPSHOT 实测同为 LiBwrt 25.12-nss 基座（见 diy.sh），
  devinfo 确认本机为 MX4300（US），两种 profile 均可启动
- **修复 homewrk profile 构建在「校验产物」失败**：homewrk 是 475MB 单 UBI 卷布局，
  产物是 `squashfs-factory.ubi` 而不是 `squashfs-factory.bin`，校验脚本只认 `.bin`，
  于是把一次完整成功的构建判成失败。全量与 ImageBuilder 快路径都改成
  `factory.bin / factory.ubi` 任取其一（≥20MB）即通过，收集产物也一并收 `.ubi`。

# 变更记录

## 未发布 — 构建加速

### 修复

- **第三方 feed 钉版本失败不再静默跟随 main**：`git checkout <sha>` 失败原来只打一行
  `!! ...` 就继续跑，出来的是 main HEAD 的包，同一个 tag 能复现出不同固件。
  现在改为硬失败并校验 `rev-parse HEAD` 是否等于钉的 sha，上游 force-push 后立刻可见。
- **`app2_data` 出厂默认不再自动格式化**：原来脚本里写死 `AUTOFORMAT=1`，首次开机
  静默 `ubiformat` 抹掉原厂分区。改为 UCI 开关 `app2data.main.autoformat`（新增
  `files/etc/config/app2data`），默认 `0` 只打日志；确认数据不要了再
  `uci set app2data.main.autoformat='1'` 显式打开。`ubimkvol` 建卷失败也会记日志，
  不再静默 `|| true`。
- **恢复 IPv6 的说明写错服务名**：注释里的 `/etc/init.d/dhcpd reload` 改成
  `odhcpd`（本固件的 odhcpd 是 `odhcpd-ipv6only`，dnsmasq 单独 reload），并补上
  `uci set dhcp.odhcpd.enabled='1'`——原来只说启用 odhcpd 服务，漏了这条开关。
- **ImageBuilder 快路径的产物校验补齐到与全量一致**：除 sysupgrade 外也检查
  `factory.bin` 是否存在且 ≥20MB，并用 ImageBuilder 自带 `sha256sums` 做
  `sha256sum -c --ignore-missing`，再生成统一 `SHA256SUMS.txt` 并自校一遍。
- **README 补充两条限制说明**（代码未改）：`bcp38` 一次只生效一个 section、只绑单网卡，
  mwan3 切到 USB 备用出口后那条链路不过滤；Vantage 与 `luci-mod-dashboard` 都声明
  `admin/dashboard`，`zz-` 前缀让 Vantage 赢，dashboard 退到「状态」下，两个入口并存。

- **全量构建复制 `build-info` 不再静默失败**：`cp build-info/* out/ || true` 改成
  明确复制 `config.final` 与 `nss-symbols.txt`，缺文件直接失败——否则产物里没有
  可复查的最终配置，也没人知道。

- **快路径包列表过滤掉非包名条目（实测首跑必挂）**：`config.seed` 里
  `luci-app-passwall2_Basic_Core_SingBox`、`luci-app-passwall2_Nftables_Transparent_Proxy`
  是包内 Kconfig 子选项，`mtr` 是被 defconfig 展开掉的虚拟名，直接丢给 ImageBuilder
  会报 `Unknown package`。现在按 ImageBuilder 自带的 `packages/*.apk` 文件名逐个核对，
  只留真包（v1.4.4 的 IB 上 74 项 → 70 项），跳过的条目写进 step summary；真需要的
  会由 apk 依赖自动装上。

- **快路径产物收集的目录深度写错（实测首跑必挂）**：镜像在
  `bin/targets/<目标>/<子目标>/`，从 `bin/targets` 数已经是第 3 层，原来的
  `-maxdepth 2` 一个文件都找不到，会直接报「没产出 sysupgrade 镜像」。改成只按文件名匹配。

- **快路径加了「包真的装进去了吗」校验**：体积够大也可能是空壳，现在把
  `*.manifest` 一起收进产物，并核对 `luci-app-passwall2`、`sing-box`、`chinadns-ng`、
  `dnsmasq-full`、`luci-app-nss-load`、`luci-app-mwan3`、`luci-app-vantage`、
  `luci-theme-vantage`、`kmod-qca-nss-drv` 是否都在镜像清单里，缺任何一个直接失败。

### 新增

- **ImageBuilder 快路径**：`workflow_dispatch` 新增 `mode` 输入，选 `imagebuilder`
  时不再跑全量 `make world`，而是下载最近一个带 ImageBuilder 的 Release 资产，
  用 `make image PROFILE=linksys_mx4300` 重新装包压镜像，6–12 分钟出固件
  （全量约 4 小时）。包列表直接从 `config.seed` 的 `CONFIG_PACKAGE_*=y` 生成，
  `files/` 覆盖照旧生效。

  能做：加减软件包、改 `files/` 里的 sysctl / uci-defaults、更新纯脚本包。
  不能做：内核、kmod、NSS 驱动、切换源码分支 —— 这些仍然只能走全量。
  快路径**不发布 Release**（只留 14 天 artifact），否则会把"保留最近 3 个"的正式版本挤掉。

## v1.4.4 — 2026-12-18

### 修复

- **`luci-app-nss-load` 依赖包名写错，导致构建在 `package/install` 阶段失败**：
  `LUCI_DEPENDS` 里写的是 `+qca-nss-drv`，但这棵 LibWrt 树里 NSS 驱动包的实名是
  `kmod-qca-nss-drv`。apk 解析不到该包，直接报

  ```
  ERROR: unable to select packages:
    qca-nss-drv (no such package):
      required by: luci-app-nss-load-1.0.0-r1[qca-nss-drv]
  ```

  注意它不是在编译某个包时挂的，而是**全部编完之后往 rootfs 装包时**才失败，
  所以 v1.4.2 / v1.4.3 两轮各跑了 3 小时 40 分却没有任何产物。
  已改为 `+kmod-qca-nss-drv`，`PKG_RELEASE` 提到 2。

### 说明

- v1.4.3 的 2GB 内存调优本身没问题：sysctl 与 dnsmasq 缓存的校验步骤都通过了，
  失败点与会话记忆无关

## v1.4.3 — 2026-12-18

### 新增

- **2GB 内存调优**（`files/etc/sysctl.d/30-mx4300-tune.conf`）：
  - 单流缓冲拉到 16MB（`rmem_max`/`wmem_max`/`tcp_rmem`/`tcp_wmem`）。BBR 要跑满高 RTT 链路，
    窗口必须够大——RTT 200ms 跑 100Mbps 需要 2.5MB 窗口，而默认 `rmem_max` 只有 200KB 左右，
    不给缓冲 BBR 也提不上去
  - `tcp_mtu_probing=1`：路径丢 ICMP 分片不可达时自动降 MSS，治 MTU 黑洞
  - `nf_conntrack_max=262144`（默认 16384 在多设备 + BT 场景容易 table full，最坏约 90MB）
  - `nf_conntrack_tcp_timeout_established=1800`：已建立连接从 5 天缩到 30 分钟，防僵尸连接占表
- **dnsmasq 缓存 1 万条**（`90-mx4300-defaults` 里设 `cachesize=10000`，约 10–15MB）

### 说明

- 转发路径走 NSS/ECM 硬件加速，不经过这些缓冲，调大不会拖慢转发，也不多占 NSS 保留内存
- `nf_conntrack_buckets` 是模块参数，运行时改不了，内核会按 `max/4` 自动给到 65536，所以没写
- 有意不做：zram/swap（2GB 不紧张，A53 拿 CPU 换内存不划算）、swap 到 U 盘（磨损）

## v1.4.2 — 2026-12-18

### 新增

- **NSS 负载页升级为独立包 `luci-app-nss-load`**：从 `files/` 裸铺文件改成标准 LuCI 包，
  放在本仓库的 `feed/luci-app-nss-load/`，CI 用 `src-link` 挂成本地 feed。
  好处：有包名和版本号，能单独 `apk add`，别人也能装；`luci.mk` 负责把 `htdocs/` 铺到 /www、
  `root/` 铺到 /，不用自己写 install 段。
  页面路径、ACL 名都没变，仍是「状态 → NSS 负载」。

### CI

- 断言改到包路径，并额外校验：包必须被 `defconfig` 认下、`files/` 里不能残留旧副本、
  `Makefile` 必须 `include $(TOPDIR)/feeds/luci/luci.mk`。

## v1.4.1 — 2026-12-18

### 新增

- **BBR 拥塞控制**：只加 `kmod-tcp-bbr`。LibWrt 的 `target/linux/generic/config-6.12` 里
  `CONFIG_TCP_CONG_BBR` 默认是关的，此前固件只有 cubic；该 kmod 会 select 内核符号。
  算法不用自己设——这个包的 install 段自带 `/etc/sysctl.d/12-tcp-bbr.conf`，
  内容正是 `net.ipv4.tcp_congestion_control=bbr`（开机 `boot`(10) 先 modprobe、`sysctl`(11) 后读，
  顺序没问题）。不设 `net.core.default_qdisc=fq`：SQM 会在 wan/lan 挂 `nss-zk.qos`，
  默认 fq 只是多一层空队列，且 4.13 之后 BBR 用内核内置 pacing，不依赖 fq。
  最初写的 `kmod-tcp-bbr-ipv6` 是错的：本树里没有这个包，`tcp_bbr.ko` 对 v4/v6 一体生效。
- CI 增加 BBR 断言：`kmod-tcp-bbr` 必须选中，且包自带的 `sysctl-tcp-bbr.conf` 里必须有 `=bbr` 那行。
- **出厂关闭 IPv6（只跑 IPv4）**：`90-mx4300-defaults` 里停掉 LAN 的 RA 与 DHCPv6、关掉 `wan6`、
  摘掉 `odhcpd` 的开机启动。原因是 passwall2 的 `ipv6_tproxy` 默认 0，v6 流量不进代理，
  双栈站点优先 AAAA 时会绕过 sing-box（表现为“代理通、个别站打不开”）。恢复方法写在脚本注释里。
  CI 对这三处都加了断言，缺一处就构建失败。

### 说明

- 作用面仅限**本机发起的 TCP**，也就是 sing-box 连机场服务器那条，上传方向收益明显；
  下载方向由服务器端拥塞控制决定，本地开 BBR 帮不上忙。
- 想确认生效：`sysctl net.ipv4.tcp_congestion_control` 应返回 `bbr`，
  `sysctl net.ipv4.tcp_available_congestion_control` 里应出现 `bbr`。

## v1.4.0 — 2026-12-17

从三个参考项目里挑出真正能用的，其余（PPE qdisc、nss-wifi-drv、签名 OTA、IKEv2、LTO/MOLD）都不适配或已否决。

### 新增

- **NSS 负载页**（「状态 → NSS 负载」）：裸 LuCI 文件下发，含 view / menu.d / acl.d / debugfs 挂载 init 四份。
  读 `qca-nss-drv` 的 `/sys/kernel/debug/qca-nss-drv/stats/cpu_load_ubi`（每核 1 秒平均占用）与
  `/proc/sys/dev/nss/clock/current_freq`（NSS 频率），用来确认流量真的走了加速路径。
  没有照搬 `luci-app-mx4300-nss`：它读 `nss-wifi-drv` 的 sysfs，我们不跑那套驱动。
- **`luci-mod-dashboard`**：官方新仪表盘，实时流量 / LAN 设备 / 无线客户端。
- **`bcp38` + `luci-app-bcp38`**：WAN 侧反源地址伪造，默认绑 `wan` 并启用。

### 修正

- **出厂默认值不再覆盖用户设置**：`90-mx4300-defaults` 加 `system.@system[0].mx4300_defaults` 幂等标记。
  这个文件随镜像下发，保留配置的 sysupgrade 会把它带回来再跑一遍，之前会把用户改过的
  hostname / 时区 / flow_offloading 静默改回去。

### 查过但没改

- `CONFIG_OPENSSL_OPTIMIZE_SPEED` 已是 `default y`；`-mcpu=cortex-a53` 已由 `include/target.mk` 默认设置。

## v1.3.9 — 2026-12-17

### 参考 ln1301-nss / mx4300-openwrt-nss 落地的三项

- **ImageBuilder**：`CONFIG_IB=y` + `CONFIG_IB_STANDALONE=y`。`target/imagebuilder/Config.in` 里
  `default BUILDBOT`（正常为 n），不显式打开根本不会产出。产物随 tag 进 Release、不进 artifact
  （它有几百 MB，artifact 会吃配额）。以后只改插件时用它十分钟重打包，不必再等两小时全量编译。
- **构建信息写进固件**：`/etc/mx4300-firmware/build-info`，记录 tag、run、源 commit、三条 feed 钉版本、
  `config.final` 的 sha256、Go 版本。之前只有 Release 旁的 `BUILD-INFO.txt`，刷到设备上就查不到是哪版。
- **产物校验补齐 factory.bin**：`factory.bin` 其实一直在发（`*squashfs*` 通配顺带收进来的），
  但没有任何断言保护，改动通配就会静默丢失；现在显式校验存在且 ≥20MB，README 也写清了原厂后台直刷的路径。

## v1.3.8 — 2026-12-17

### 参考 yahuisme/mx4200-immortalwrt 落地的两项工程改进

- **Go 外部引导**：CI 预装官方 Go 1.27.5（sha256 校验）到 `/usr/lib/go`，
  `CONFIG_GOLANG_EXTERNAL_BOOTSTRAP_ROOT` 指向它并关掉 `CONFIG_GOLANG_BUILD_BOOTSTRAP`，
  跳过“先用 go1.24.13 源码编一套 bootstrap Go”的纯自举步骤，省 8–12 分钟。
  CI 会回读这两个符号——写错名字会被 `defconfig` 静默丢掉。
- **产物校验 + 发布保留**：新增 `BUILD-INFO.txt`（源 commit、三条插件 feed 钉版本、config sha256、Go 版本）、
  `SHA256SUMS.txt` 覆盖全部产物；新增“校验产物”步骤（镜像存在且 ≥20MB、校验和自洽、
  关键包在 `config.final` 里）；Release 发布后只保留最近 3 个。
- README 补「仓库结构」「编译加速」「发布与产物校验」「参考与致谢」四节。

## v1.3.7 — 2026-12-17

### 插件调整

- **移除 `irqbalance`**：NSS 侧中断本来就固定绑核，irqbalance 在 ipq807x 的 NSS 构建里
  反而可能把中断都归到 class 0 扰乱调度，社区普遍不装。CI 加“irqbalance 不许回来”的反向校验。
- **新增 `usteer` + `luci-app-usteer`**：band steering 与弱信号踢客户端，解决单机三频最常见的
  “手机死守 2.4G 慢段”。走 hostapd 的 ubus 接口，依赖的 802.11k/v 由默认的 `wpad-openssl` 提供。
- **新增 `tailscale` + `luci-app-tailscale-community`**：零配置点对点组网，出门直连家里不用做
  端口映射或 DDNS，与已有 wireguard 共存。代价是引入 `golang1.27` host 工具链，首次编译会变慢。

## v1.3.6 — 2026-12-17

### 第二轮复核发现的“会静默失效”问题

- **NSS qdisc 模块没有 AUTOLOAD**：`qca-nss-clients` 里 `qca-nss-drv-qdisc` / `-igs` 两个 KernelPackage 都没写
  `AUTOLOAD`，开机不会自动加载，SQM 选 `nss-zk.qos` 会直接报 `Unknown qdisc nsstbl`。
  新增 `files/etc/modules.d/60-nss-qdisc`（`ifb` → `qca_nss_qdisc` → `act_nssmirred`），CI 加对应校验。
- **iPhone USB 共享缺驱动**：原来只有 `kmod-usb-net-rndis`（Android），补 `kmod-usb-net-ipheth` + `usbmuxd`，
  备用 WAN 不再只认安卓机。
- 上一轮 v1.3.5 的配置校验已通过：ksmbd 选中、samba4 消失、NSS 固件锁 11.4、passwall2 两条 feed 钉版本都正常。

## v1.3.5 — 2026-12-17

### 按复核结论落地的三项

- **共享服务 samba4 → ksmbd**：换 `luci-app-ksmbd`（依赖 `ksmbd-server` + `kmod-fs-ksmbd`），
  内核态 SMB，省掉 smbd 用户态与 samba 一堆库；CI 加“samba4 不许回来”的反向校验。
  Time Machine 要用 `vfs objects = fruit streams_xattr`，实测不稳再回退 samba4。
- **passwall2 两条 feed 钉 commit**：`openwrt-passwall2@16297c037ff3`、
  `openwrt-passwall-packages@aa4d4d7cc8b3`（2026-12-16），和 Vantage 一样加了 unshallow + checkout 的写法，
  失败时打印提示但不中断（跟随 main HEAD）。
- **NSS 固件版本锁 11.4**：`NSS_FIRMWARE_VERSION_11_4` 本是 nss-packages 的默认档，写死防止上游改默认，
  也是 WDS/MESH 的前提；CI 加对应校验。

## v1.3.4 — 2026-12-17

### 全量复核后补的漏项

- **apk**：`config/Config-build.in` 里 `USE_APK` 默认 `y`，固件是 apk 世界。补 `luci-app-package-manager`，
  README 的安装命令改成 `apk add`（并保留 opkg 的回退说明）。
- **`luci-app-temp-status` 不存在**：immortalwrt 25.12 的 luci feed 里没有这个包，之前那行是被 defconfig
  静默丢弃的，温度面板根本没编进去。改用 `collectd-mod-thermal`，走“统计 → 图表”。
- **双分区切换**：补 `luci-app-advanced-reboot`，它自带 `linksys-mx4300.json`，LuCI 里可切 `boot_part`，
  正好配方案 A 的回滚。
- **USB 侧缺口**：补 `kmod-usb-net-rtl8152`（2.5G 网卡）、`kmod-fs-ntfs3`（NTFS）、`usbutils`（lsusb）、
  `kmod-tun`。
- **ccache 之前是白挂的**：`CCACHE` 藏在 `DEVEL` 菜单下，不开 `DEVEL` 时 `CONFIG_CCACHE` 会被丢掉。
  现在显式 `DEVEL=y` + `CCACHE=y` + `CCACHE_DIR=/home/runner/.ccache`，并关掉随之默认打开的
  `AUTOREBUILD`（否则每次 make 都重扫）。
- **dl 源码包缓存**：新增 `actions/cache` 缓存 `libwrt/dl`，命中后省 20–40 分钟下载；放在 clone 之后，
  避免目录预创建导致 `git clone` 失败。
- **uci-defaults**：新增 `90-mx4300-defaults`，设主机名、`Asia/Shanghai`、并显式关闭软件 flow offload
  （NSS/ECM 是硬件路径，软件 offload 会让 SQM 和 conntrack 统计失效）。
- **CI 可追溯**：job summary 与 artifact 里多出 `config.final`、`nss-symbols.txt`，NSS 符号不用再靠本地
  menuconfig 核对；artifact 名带上 tag。
- **workflow 权限/并发**：显式 `permissions: contents: write`（gh-release 要写 Release）、
  `concurrency` 按 ref 取消重复运行。

## v1.3.3 — 2026-12-17

### SQM 接到 NSS 上（nss-zk.qos）

- 之前只有 `luci-app-sqm` + `sqm-scripts`：整形跑在 4×A53 上，千兆线靠 CPU 扛 cake。
- 补 `sqm-scripts-nss`（只提供 `nss-zk.qos`，`PKGARCH:=all`，几 KB），把 shaper 交给 NSS。
- 同时显式打开依赖：`kmod-qca-nss-drv-qdisc`、`kmod-qca-nss-drv-igs`（本来就在 libwrt 的
  `DEFAULT_PACKAGES` 里）以及背后的 `NSS_DRV_SHAPER_ENABLE`、`NSS_DRV_IGS_ENABLE`
  （`qca-nss-drv/Config.in` 里默认 n，不显式打开这两个 kmod 会被静默丢掉）。
- CI 新增校验：`sqm-scripts-nss` 必须在，四个依赖符号缺一即 fail，并打印实际取值。
- 口径提醒：NSS SQM 只有 `nssfq_codel` + `nsstbl`，没有 cake 的 diffserv 分类；且只作用于
  NSS 加速路径，代理流量（tproxy 注入）不保证吃到整形。

## v1.3.2 — 2026-12-17

### 文件管理器：QuickFile 换成官方 filemanager

- v1.3.0 / v1.3.1 两轮都失败在"预编译 Rust 工具链"（一两分钟即退出，`.../rust/compile` 与
  `.../rust/host/compile` 两种写法都试过；Actions 日志需 admin 权限，未能取到真实报错）。
- 决策：放弃 QuickFile，改用 immortalwrt 自带的 `luci-app-filemanager`（约 100KB，仅依赖 luci-base）。
- 连带清理：移除 `quickfile`、`luci-app-quickfile`、`luci-nginx` 三个包、CI 里的 QuickFile 克隆步骤
  与 Rust 预编译步骤，web 栈保持 uhttpd（不再被 nginx 顶掉）。
- CI 校验改为：`luci-app-filemanager` 必须在，`quickfile` / `luci-nginx` 若回来即 fail。

## v1.3.0 — 2026-12-17

### 补齐 Passwall2（重要修复）

- 之前的 seed 写了 `luci-app-passwall2=y`，但 immortalwrt 的 luci feed 里根本没有这个包，`make defconfig` 会静默删掉这一行，出来的固件没有代理面板。
- 新增两条 feed：`Openwrt-Passwall/openwrt-passwall2` 与 `openwrt-passwall-packages`（项目已从个人号迁到组织，2026-12 仍活跃）。
- passwall2 的 "Basic Core" 是 choice，aarch64 默认 `All`（select 同时拉 xray-core 与 sing-box）；seed 里改成显式 `Basic_Core_SingBox=y`，All / Xray 都 `is not set`，透明代理走 nftables。
- CI 加三道校验：passwall2 未选中、内核未锁 SingBox、xray-core 被带回，任一成立即 fail。

### 文件管理器：QuickFile

- 第三方 `sbwml/luci-app-quickfile`（Rust/Axum + Vue3，内置终端、代码编辑器、压缩解包、多媒体预览），按官方方式克隆到 `package/quickfile`，钉 commit `ef2ca5d1`（2026-10-25）。
- 它硬依赖 `luci-nginx`：刷完后 LuCI 由 nginx + uwsgi 提供，`uhttpd` 在首次开机被 `60_nginx-luci-support` 自动停用（包仍保留，可手动改回）。
- 连带需要 OpenWrt 的 `rust/host`：CI 增加"预编译 Rust 工具链"步骤（`-j2`），否则会和主编译抢内存被 OOM。

### 备用 WAN

- `kmod-usb-net-rndis` + `mwan3` + `luci-app-mwan3`：手机 USB 共享网络当第二出口，主线路断掉时自动切。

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
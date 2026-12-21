# MX4300 固件构建说明

基座：`LiBwrt/LibWrt` 分支 `25.12-nss`（IPQ807X 满血 NSS，LuCI/包来自 ImmortalWrt）
设备：Linksys MX4300（LN1301），IPQ8174 / 2GB RAM / 1GB NAND

## 编译

```sh
git clone -b 25.12-nss --depth 1 https://github.com/LiBwrt/LibWrt.git libwrt
cd libwrt
./scripts/feeds update -a && ./scripts/feeds install -a

cp /path/to/config.seed .config
cat /path/to/config.seed >> .config     # 与默认配置合并
make defconfig
make download -j$(nproc)
make -j1 V=s
```

首次编译后务必执行 `grep -i nss .config`，确认 NSS 相关符号真的打开了，再 `make menuconfig` 把 NSS 块的内容补回 `config.seed`。
CI 会把这个 dump 存成 artifact 里的 `nss-symbols.txt`，并写进 job summary，不用本地跑 menuconfig 也能核对。

## 仓库结构

```text
config.seed                       配置种子（设备 + 插件 + 编译开关）
.github/workflows/build.yml       CI：拉源 → 钉插件版本 → 打补丁 → 校验配置 → 编译 → 校验产物 → 发布
patches/1-mx4300-app2data-writable.patch   方案 A 的分区补丁（只删 read-only，边界不动）
feed/luci-app-nss-load/           自建 LuCI 包（NSS 负载监控），CI 用 src-link 挂成本地 feed
files/                            覆盖进固件的文件（init.d / uci-defaults / modules.d）
CHANGELOG.md                      每次改动的原因与结论
```

## 双 profile（v1.4.6 起）

同一套基座支持两种设备 profile，手动触发时用 `profile` 参数选择：

| profile | 种子文件 | 特点 |
|---|---|---|
| `mx4300`（默认） | `config.seed` | 官方 MX4300 分区布局；app2_data 扩容方案 A；不带 Docker。tag 名不含 `homewrk` 时固定用它 |
| `homewrk` | `config.seed.homewrk` | HomeWRK profile：rootfs 为 475MB 单 UBI 卷，overlay ~280MB，**预装 docker + dockerman**；跳过 app2_data 补丁。tag 名含 `homewrk`（如 `v1.4.6-homewrk`）时用它 |

实测两台 profile 在同一块 MX4300 硬件上都能正常启动（devinfo 里 `model_name=MX4300`；
卖家预刷的 Kwrt 即 linksys_homewrk profile，NSS 11.4 全家桶工作正常）。
要跑 Docker / 不想动分区 → 选 homewrk；要保守、按官方布局 → 选 mx4300。

CI 的 17 个步骤里，`合并配置并校验` 和 `校验产物` 是两道闸门：前者确认配置真的被 kconfig 认下来（写错名字会被 `defconfig` 静默丢掉），后者确认产物不是空壳、校验和自洽、关键包确实在最终 `config.final` 里。

## 编译加速

三层缓存，缺一层就慢一倍：

| 层 | 做法 | 省掉什么 |
|---|---|---|
| `actions/cache` 存 `libwrt/dl` | 缓存源码包 | 每次 20–40 分钟 `make download` |
| `actions/cache` 存 `~/.ccache` + `CONFIG_DEVEL/CCACHE` | 编译器缓存 | 重复编译同一批目标文件 |
| **Go 外部引导** | CI 预装官方 Go 到 `/usr/lib/go`，`CONFIG_GOLANG_EXTERNAL_BOOTSTRAP_ROOT` 指过去 | 8–12 分钟 bootstrap Go 自举 |

第三层是最近加的：tailscale 会拉 `golang1.27`，而 OpenWrt 默认先用 `go1.24.13` 源码现编一套 bootstrap Go，再用它编 host Go——这一层纯粹是自举，产物不进固件。把 `CONFIG_GOLANG_BUILD_BOOTSTRAP` 关掉、指向现成 Go，这步就没了。CI 里用官方 tarball + 官方 sha256 校验，版本写在 workflow 的 `GO_VERSION`。

## 发布与产物校验

打 tag 推送即出正式版，产物包含：

| 文件 | 用途 |
|---|---|
| `*linksys_mx4300*squashfs-sysupgrade.bin` | 日常升级（LuCI 或 `sysupgrade`） |
| `*linksys_mx4300*squashfs-factory.bin` | **原厂后台直刷**（`fwupdate.html`），不必先装官方 OpenWrt |
| `*initramfs-uImage.itb` | 救砖用临时系统（内存盘，不写闪存） |
| `*imagebuilder*.tar.zst` | 只随 tag 发布，用于本地快速重打包（见下节） |
| `SHA256SUMS.txt` | 全部产物的校验和，刷机前 `sha256sum -c` 自查 |
| `BUILD-INFO.txt` | 源 commit、三条插件 feed 的钉版本、`config.final` 的 sha256、Go 版本 |
| `config.final` / `nss-symbols.txt` | 最终配置与 NSS 符号，用于复查“配了不生效” |

发布后会自动**每个 profile 只保留最近 3 个 Release**（tag 含 `homewrk` 的是一组，其余为 mx4300 一组；artifact 另算，保留 14 天）。老版本靠 git tag 仍可完整复现，不会丢。

固件本体里也写了一份构建信息，刷完可以直接在设备上查：

```sh
cat /etc/mx4300-firmware/build-info
```

## 用 ImageBuilder 快速重打包

只改插件（加个包、删个包）时，不要重跑两小时的全量编译——用 Release 里的 ImageBuilder，十分钟出镜像。

**CI 已经内置这条路**：Actions 页面手动触发 `Build LibWrt MX4300`，`mode` 选 `imagebuilder`、`profile` 选 `mx4300` 或 `homewrk`，
它会自动挑最近一个带 ImageBuilder 的 Release、下载解包、从对应 seed（`config.seed` / `config.seed.homewrk`）的
`CONFIG_PACKAGE_*=y` 还原包列表、带上 `files/` 覆盖重打包，产物走普通 artifact（14 天，名字形如 `homewrk-ib-<run>`）。
`base_tag` 留空即自动选；想指定就填某个 tag。快路径刻意不发 Release，避免把正式版本挤出保留窗口。

> **homewrk 的 ImageBuilder 从哪来？** ImageBuilder 的 `packages/` 只包含那次全量构建实际编出来的包：
mx4300 全量构建不会编 `ipq-wifi-linksys_homewrk`、`dockerd` 等 homewrk 专属包，拿它跑 `profile=homewrk` 必然缺包。
> 所以需要一次 **homewrk 的全量 tag 构建**：tag 名带 `homewrk`（如 `v1.4.6-homewrk`），全量完成后发布 Release，
> 里面附带的 ImageBuilder 就带有 homewrk 的全套包。此后 `mode=imagebuilder profile=homewrk` 会自动挑带 `homewrk` 的 tag；
mx4300 快路径则自动避开带 `homewrk` 的 tag。

本地手工打包：

```sh
tar --zstd -xf libwrt-imagebuilder-qualcommax-ipq807x.Linux-x86_64.tar.zst
cd libwrt-imagebuilder-*/
make image PROFILE=linksys_mx4300 \
  PACKAGES="luci-app-passwall2 sing-box"
# 产物在 bin/targets/qualcommax/ipq807x/
```

`CONFIG_IB_STANDALONE=y`，所以 ImageBuilder 里自带本次构建的包仓库（含 passwall2 / vantage 这些第三方 feed 的包），断网也能打包。

**限制**：ImageBuilder 只能增删包，**改不了内核、驱动、DTS 和分区补丁**。要动这些仍然得走全量编译。

## 包管理器与常用命令

25.12 的 `config/Config-build.in` 里 `USE_APK` 默认是 `y`，所以固件里是 **apk** 而不是 opkg：

```sh
apk update
apk add luci-app-xxx
apk info -e luci-app-passwall2
```

LuCI 里对应的软件包页面由 `luci-app-package-manager` 提供（已编入）。
若在设备上提示 `apk: not found`，说明该版本仍走 opkg，命令换成 `opkg update && opkg install ...` 即可。

## 关键取舍

- **只装 sing-box，不装 xray-core**：省约 35MB，REALITY 由 sing-box 承担
- **保留 v2ray-geoip / v2ray-geosite**：sing-box 分支做国内外分流同样读这两份数据
- **不装 AdGuardHome / adblock**：与 chinadns-ng 抢 DNS
- **不装 docker**：存储与散热都不合适
- **界面用 Vantage 主题**：第三方 `anothaDev/luci-theme-vantage`，不在官方 feed，CI 里单独挂 feed 并钉 commit；
  主题包自带 uci-defaults，全新刷机会自动选中，装完约 0.8MB（含首页仪表盘）
- **文件管理用官方 `luci-app-filemanager`**：约 100KB，只要 luci-base，web 栈仍是 uhttpd。
  曾试过 QuickFile（Rust + Vue，带终端和编辑器），但它硬依赖 `luci-nginx`，且 CI 里 Rust 工具链
  两次都建不起来，已放弃；真需要时等固件跑稳再单独装
- **代理走 Passwall2 单 sing-box**：passwall2 不在 immortalwrt feed，需单独挂 `Openwrt-Passwall/*` 两条 feed，
  CI 里钉到 2026-12-16 验证过的 commit（`openwrt-passwall2@16297c037ff3`、`openwrt-passwall-packages@aa4d4d7cc8b3`）
- **共享用 ksmbd 不用 samba4**：`ksmbd-server` 是内核态 SMB，省掉 smbd 用户态和一串 samba 库；
  Time Machine 需要 `vfs objects = fruit streams_xattr`，若实测不稳再换回 samba4
- **SQM 用 `nss-zk.qos` 而不是 cake**：`sqm-scripts-nss` 只提供这一个脚本，配合
  `kmod-qca-nss-drv-qdisc` / `-igs`（`NSS_DRV_SHAPER_ENABLE` / `NSS_DRV_IGS_ENABLE` 必须显式打开）
  由 NSS 做整形，千兆线不占 CPU；代价是没有 cake 的 diffserv 分类，且只对加速路径生效
- **双分区切换用 `luci-app-advanced-reboot`**：它自带 `linksys-mx4300.json`，LuCI 里能直接切
  `boot_part` 重启到另一套系统，配方案 A 回滚不用再敲 `fw_setenv`
- **温度看 collectd 的 thermal 插件**：`luci-app-temp-status` 在 immortalwrt 25.12 的 luci feed 里
  不存在（写了会被 defconfig 静默丢掉），改用 `collectd-mod-thermal` 在“统计 → 图表”里看曲线
- **USB 侧补齐**：`kmod-usb-net-rtl8152`（2.5G 网卡）、`kmod-fs-ntfs3`（NTFS 盘）、`usbutils`（lsusb）、
  `kmod-tun`（TUN 方案备用）、`kmod-usb-net-ipheth` + `usbmuxd`（iPhone USB 共享），都是几十 KB
- **NSS shaper 模块开机手动加载**：`qca-nss-drv-qdisc` / `-igs` 在 nss-packages 里没写 `AUTOLOAD`，
  靠 `files/etc/modules.d/60-nss-qdisc` 显式 modprobe，否则 SQM 的 `nss-zk.qos` 起不来
- **软件 flow offload 关、硬件 flow offload 开**：NSS/ECM 是硬件加速路径，软件 offload 会让 SQM 失效；
  `flow_offloading_hw=1` 显式把 nftables 硬件 offload 打开（借鉴卖家实机 Kwrt 的做法），流量走 ECM 卸载
- **不装 irqbalance**：NSS 侧中断本就固定绑核，irqbalance 反而可能把中断都归到 class 0 扰乱调度；
  CI 里有反向校验，它一旦回到配置里就构建失败
- **不装 usteer**：在多节点 OpenWrt Mesh 组网下，usteer 容易误判弱信号并频繁踢客户端
  （`deauthenticated due to local deauth request`），导致无线设备连不上或连上即掉；
  同时旧的 `wifi reload` 也可能只重载配置而不重新发射 beacon，需要 `wifi down; wifi up` 或重启。
  本固件默认不安装 usteer，CI 里有反向校验，它一旦回到配置里就构建失败。
  如需 band steering 可自行 `opkg install usteer luci-app-usteer` 并在 LuCI 里调阈值
- **保留 `luci-mod-dashboard`**：官方新仪表盘（实时流量 / LAN 设备 / 无线客户端），和
  `luci-app-statistics` 的 RRD 曲线互补，只有几百 KB。装了 Vantage 后它退到「状态 → Dashboard」，
  与 Vantage 首页并存（见下方「状态首页两个入口」）
- **装 `bcp38` 反源地址伪造**：WAN 侧丢掉源地址不属于本网段的包，几十 KB；`90-mx4300-defaults`
  里默认把它的 section 绑到 `wan` 并启用
  - **限制：只覆盖主 WAN**。`bcp38` 的 `run.sh` 是 `config_foreach` + 结尾 `exit 0`，
    一次只认一个 section 的一个 `interface`（而且这里填的是 `oifname` 网卡名，不是逻辑接口名）。
    所以 mwan3 切到手机 USB 共享的备用出口后，那条链路**没有** BCP38 过滤。
    家用场景影响很小；真要覆盖多出口得自己写 nft 规则或 fork `run.sh`
- **状态首页两个入口**：`luci-app-vantage` 声明 `admin/dashboard`（`zz-` 前缀加载在最后，所以它赢，
  指向 `vantage/overview`），同时它也把 `luci-mod-dashboard` 挂到「状态 → Dashboard」；
  两个入口共存，功能都不缺。嫌菜单重复就把 `CONFIG_PACKAGE_luci-mod-dashboard` 关掉
- **出厂默认值只跑一次**：`90-mx4300-defaults` 用 `system.@system[0].mx4300_defaults` 打标记，
  避免 sysupgrade 保留配置时把用户手改的 hostname / 时区 / flow_offloading 再改回去
- **BBR 只对本机发起的 TCP 有用**：只加 `kmod-tcp-bbr`。LibWrt 内核 `config-6.12` 里 BBR 默认关，
  不写这个 kmod 就只剩 cubic；算法切换由该包自带的 `/etc/sysctl.d/12-tcp-bbr.conf` 完成，
  不需要再放一份自定义 sysctl。它也没有单独的 `-ipv6` 变体，`tcp_bbr.ko` 对 v4/v6 一体生效。
  实际作用面是 sing-box 连机场服务器那条连接（上传方向）；下载方向由服务器端决定，本地开 BBR 没意义。
  SQM 用的是 `nss-zk.qos` 而非 `fq`，缺少 pacing 队列，BBR 到不了设计上限，但不会更差
- **2GB 内存往网络缓冲上花**：`30-mx4300-tune.conf` 把单流缓冲拉到 16MB（高 RTT 下 BBR 才跑得满）、
  `nf_conntrack_max` 提到 262144、已建立连接保活从 5 天缩到 30 分钟；dnsmasq 缓存 1 万条。
  转发走 NSS 硬件加速，这些缓冲只服务本机发起的连接，不拖慢转发
- **出厂只跑 IPv4，IPv6 全关**：内核里 `CONFIG_IPV6=y`、`odhcpd-ipv6only` 也编进去了，但
  `90-mx4300-defaults` 会停掉 LAN 的 RA / DHCPv6、关掉 `wan6`、摘掉 `odhcpd` 开机启动。
  原因：Passwall2 的 `ipv6_tproxy` 默认 0，v6 不进 sing-box，双栈站点优先 AAAA 就绕过了代理
  （“代理是通的但个别站打不开”这类玄学都出自这里）。想恢复双栈，按脚本注释里的四行 uci 改回去即可

## NSS 负载页

「状态 → NSS 负载」，数据直接取自 `qca-nss-drv` 的 debugfs 统计：

```sh
cat /sys/kernel/debug/qca-nss-drv/stats/cpu_load_ubi   # 每核 1 秒平均占用率
cat /proc/sys/dev/nss/clock/current_freq               # NSS 当前频率，随负载自动升降
```

这两项能直接回答“NSS 到底有没有在干活”：转发大流量时 Core 0 占用会明显上去，时钟也会从
空闲档升到高频档；如果一直是 0，说明流量没走加速路径。

页面在 `files/` 里以**裸 LuCI 文件**形式下发（不是独立包），共四份：

| 文件 | 作用 |
|---|---|
| `files/www/luci-static/resources/view/status/nss-load.js` | 页面本体，3 秒轮询 |
| `files/usr/share/luci/menu.d/luci-app-nss-load.json` | 菜单项（`admin/status/nss-load`） |
| `files/usr/share/rpcd/acl.d/luci-app-nss-load.json` | 授权读那两个路径（否则 rpcd 拒绝访问） |
| `files/etc/init.d/nss-debugfs` | 开机挂 debugfs，OpenWrt 默认不挂 |

没抄 IcySakura 的 `luci-app-mx4300-nss` 是有原因的：它读的是 `nss-wifi-drv` 的 sysfs
（`/sys/bus/platform/drivers/nss-wifi-drv/*/load`），那套驱动我们没用，路径根本不存在。
- **tailscale 做点对点组网**：出门直连家里不用端口映射/DDNS，与已有的 wireguard 服务端可共存；
  它会拉 Go 工具链，靠上面的“Go 外部引导”把成本压回去

## 参考与致谢

- [LiBwrt/LibWrt](https://github.com/LiBwrt/LibWrt) `25.12-nss` — 基座，融合 qosmio 与 JiaY-shi 的 NSS 支持
- [yahuisme/mx4200-immortalwrt](https://github.com/yahuisme/mx4200-immortalwrt) — 参考了它的 Go 外部引导做法、
  产物校验/发布保留策略与刷机文档的组织方式（它走官方 snapshot、无 NSS，形态与我们不同）
- [Openwrt-Passwall](https://github.com/Openwrt-Passwall) — passwall2 与二进制依赖
- [anothaDev/luci-theme-vantage](https://github.com/anothaDev/luci-theme-vantage) — 主题
- [JuliusBairaktaris/Qualcommax_NSS_Builder](https://github.com/JuliusBairaktaris/Qualcommax_NSS_Builder) — 出厂默认值打标记、BCP38 默认启用
- [IcySakura/linksys-mx4300-openwrt-nss](https://github.com/IcySakura/linksys-mx4300-openwrt-nss) — 状态页展示 NSS 负载的思路（实现方式换成了 qca-nss-drv 的 debugfs）

### 看着值得抄、查完发现已经是默认

记下来免得下次再折腾一遍：

- `CONFIG_OPENSSL_OPTIMIZE_SPEED` — `package/libs/openssl/Config.in` 里 **default y**，不用写
- `-mcpu=cortex-a53` — `include/target.mk` 的 `CPU_CFLAGS_cortex-a53` 已经把目标优化默认设成这个，
  只有 `+crc` 是额外收益，为了这点去覆盖 `CONFIG_TARGET_OPTIMIZATION` 不值
- `kmod-ramoops` — 装了也抓不到崩溃，DTS 里得先给 pstore 预留内存段

## 刷机注意

- **首次从原厂固件刷入**：登录 `192.168.1.1`（密码在机身贴纸）→ 点底部 `CA` → Connectivity → 选 `squashfs-factory.bin`；找不到上传口就访问 `https://192.168.1.1/fwupdate.html`
- 已经是 OpenWrt（官方的或本项目的）：LuCI「系统 → 备份/升级」刷 `squashfs-sysupgrade.bin`，跨树升级**不要保留配置**
- 每套固件槽的 `IMAGE_SIZE` 为 167MB，双分区各一套，当前配置约 60MB，剩余约 100MB
- 保留分区：`art`、`devinfo`、`u_env`、`s_env` 绝不能擦
- 回退：另一分区保持旧固件，`fw_setenv boot_part` 切换即可

## 存储扩容（方案 A：用闲置的 app2_data）

MX4300 的 1GB NAND 里，除了两套 `kernel + rootfs`（各 175MB + 167MB），还有原厂没用上的只读分区：

| 分区 | 起始 | 大小 | 本方案 |
|---|---|---|---|
| `app2_data` | 0x20c00000 | 353 MB | **改为可写，做成 UBI 卷 → `/mnt/app2_data`** |
| `app2` | 0x36d80000 | 153 MB | 不动（原厂第二套固件本体） |

**关键点：分区起止地址和大小一个都没变**，只是把 `app2_data` 的 `read-only` 去掉。所以 `kernel`、`rootfs`、`alt_kernel`、`alt_rootfs`、`boot_part` 切换机制全部维持原样，官方镜像、别人的镜像、以后的新版本都能直接 `sysupgrade` 刷回来。这跟"改 DTS 把 app2_data 并进 rootfs"是两码事——那个会让官方镜像刷不回去。

### 涉及的文件

- `patches/1-mx4300-app2data-writable.patch` — 删掉 `ipq8174-mx4300.dts` 里 `app2_data` 节点的 `read-only;`
- `files/etc/init.d/app2data` — 首次启动 `ubiformat` 该分区、建 UBI 卷 `app2data`、挂到 `/mnt/app2_data`
- `files/etc/config/app2data` — 自动格式化开关 `autoformat`，**出厂默认 0（不动原厂数据）**
- `config.seed` — 加了 `CONFIG_PACKAGE_ubi-utils=y`（内核侧 `MTD_UBI` / `UBIFS_FS` 在 qualcommax 目标里本来就是 `y`）

### 行为说明

- 首次开机：检测分区首 4 字节，不是 `UBI#` 时**默认什么都不做**，只在 `logread` 里留一条提示
- 确认那份原厂数据不要了，再显式开格式化（以前是写死 `AUTOFORMAT=1`，开机静默清分区，太危险）：
  ```sh
  uci set app2data.main.autoformat='1' && uci commit app2data
  /etc/init.d/app2data restart
  ```
  之后才会 `ubiformat` → `ubiattach` → `ubimkvol -m` → 挂载
- 之后每次开机：直接 attach + mount，不再格式化
- 用满约 350 MB；如果以后要 ext4 语义（Docker 之类），`CONFIG_MTD_UBI_BLOCK=y` 已开，挂 `/dev/ubiblockX_Y` 即可

### 回滚

`sysupgrade` 任何官方镜像即可，分区表随之恢复原样，`app2_data` 里那点 ubifs 数据变成无人读的垃圾。不用碰 U-Boot，不用 TTL。

唯一原则：`art`、`devinfo`、`u_env`、`s_env` 这四个分区永远不要动。
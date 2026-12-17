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
patches/1-mx4300-app2data-writable.patch   方案 A 的分区补丁（只删 read-only）
files/                            覆盖进固件的文件（init.d / uci-defaults / modules.d）
CHANGELOG.md                      每次改动的原因与结论
```

CI 的 14 个步骤里，`合并配置并校验` 和 `校验产物` 是两道闸门：前者确认配置真的被 kconfig 认下来（写错名字会被 `defconfig` 静默丢掉），后者确认产物不是空壳、校验和自洽、关键包确实在最终 `config.final` 里。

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

发布后会自动**只保留最近 3 个 Release**（artifact 另算，保留 14 天）。老版本靠 git tag 仍可完整复现，不会丢。

固件本体里也写了一份构建信息，刷完可以直接在设备上查：

```sh
cat /etc/mx4300-firmware/build-info
```

## 用 ImageBuilder 快速重打包

只改插件（加个包、删个包）时，不要重跑两小时的全量编译——用 Release 里的 ImageBuilder，十分钟出镜像：

```sh
tar --zstd -xf libwrt-imagebuilder-qualcommax-ipq807x.Linux-x86_64.tar.zst
cd libwrt-imagebuilder-*/
make image PROFILE=linksys_mx4300 \
  PACKAGES="luci-app-passwall2 sing-box -luci-app-usteer"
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
- **软件 flow offload 在 uci-defaults 里显式关掉**：NSS/ECM 是硬件加速路径，软件 offload 会让 SQM 失效
- **不装 irqbalance**：NSS 侧中断本就固定绑核，irqbalance 反而可能把中断都归到 class 0 扰乱调度；
  CI 里有反向校验，它一旦回到配置里就构建失败
- **usteer 做 band steering**：MX4300 单机三频最容易出现“手机死守 2.4G 慢段”，usteer 走 hostapd 的
  ubus 接口把客户端往 5G 推；依赖的 802.11k/v 由 qualcommax 默认的 `wpad-openssl`（full 版）提供
- **tailscale 做点对点组网**：出门直连家里不用端口映射/DDNS，与已有的 wireguard 服务端可共存；
  它会拉 Go 工具链，靠上面的“Go 外部引导”把成本压回去

## 参考与致谢

- [LiBwrt/LibWrt](https://github.com/LiBwrt/LibWrt) `25.12-nss` — 基座，融合 qosmio 与 JiaY-shi 的 NSS 支持
- [yahuisme/mx4200-immortalwrt](https://github.com/yahuisme/mx4200-immortalwrt) — 参考了它的 Go 外部引导做法、
  产物校验/发布保留策略与刷机文档的组织方式（它走官方 snapshot、无 NSS，形态与我们不同）
- [Openwrt-Passwall](https://github.com/Openwrt-Passwall) — passwall2 与二进制依赖
- [anothaDev/luci-theme-vantage](https://github.com/anothaDev/luci-theme-vantage) — 主题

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
- `config.seed` — 加了 `CONFIG_PACKAGE_ubi-utils=y`（内核侧 `MTD_UBI` / `UBIFS_FS` 在 qualcommax 目标里本来就是 `y`）

### 行为说明

- 首次开机：检测分区首 4 字节，不是 `UBI#` 就 `ubiformat` 一次（会清掉该分区原有内容，OpenWrt 不用这份数据），然后 `ubiattach` → `ubimkvol -m` → 挂载
- 之后每次开机：直接 attach + mount，不再格式化
- 想先保留原厂数据就先改 `AUTOFORMAT=0`，开机只打日志，自己手动处理
- 用满约 350 MB；如果以后要 ext4 语义（Docker 之类），`CONFIG_MTD_UBI_BLOCK=y` 已开，挂 `/dev/ubiblockX_Y` 即可

### 回滚

`sysupgrade` 任何官方镜像即可，分区表随之恢复原样，`app2_data` 里那点 ubifs 数据变成无人读的垃圾。不用碰 U-Boot，不用 TTL。

唯一原则：`art`、`devinfo`、`u_env`、`s_env` 这四个分区永远不要动。
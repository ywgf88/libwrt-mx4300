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

## 关键取舍

- **只装 sing-box，不装 xray-core**：省约 35MB，REALITY 由 sing-box 承担
- **保留 v2ray-geoip / v2ray-geosite**：sing-box 分支做国内外分流同样读这两份数据
- **不装 AdGuardHome / adblock**：与 chinadns-ng 抢 DNS
- **不装 docker**：存储与散热都不合适

## 刷机注意

- 每套固件槽的 `IMAGE_SIZE` 为 167MB，双分区各一套，当前配置约 60MB，剩余约 100MB
- 从官方 OpenWrt 或 ImmortalWrt 切到本项目属于跨树升级，**sysupgrade 不要保留配置**
- 保留分区：`art`、`devinfo`、`u_env`、`s_env` 绝不能擦
- 回退：另一分区保持旧固件，`fw_setenv boot_part` 切换即可
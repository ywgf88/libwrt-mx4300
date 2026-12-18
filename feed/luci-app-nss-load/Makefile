#
# luci-app-nss-load —— Qualcomm NSS 负载监控（状态 → NSS 负载）
#
# 数据来自 qca-nss-drv 的 debugfs：
#   /sys/kernel/debug/qca-nss-drv/stats/cpu_load_ubi   每核 Min/Avg/Max 占用
#   /proc/sys/dev/nss/clock/current_freq               NSS 当前频率
#
# 本包不含任何编译产物（纯脚本 + JS + JSON），PKGARCH=all，几 KB。
# luci.mk 负责把 htdocs/ 铺到 /www、root/ 铺到 /，无需自己写 install 段。
#
include $(TOPDIR)/rules.mk

PKG_VERSION:=1.0.0
PKG_RELEASE:=2
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=ywgf88 <ywgf88@users.noreply.github.com>

LUCI_TITLE:=NSS core load monitor
LUCI_DESCRIPTION:=Show Qualcomm NSS core load and clock, read from qca-nss-drv debugfs.
# 依赖必须写 kmod-qca-nss-drv：这棵树里 NSS 驱动包的实名带 kmod- 前缀。
# 写成 qca-nss-drv 时 apk 解析不到，会在 package/install 阶段报
# "qca-nss-drv (no such package)" 直接失败（v1.4.2 的坑，v1.4.4 修正）。
LUCI_DEPENDS:=+luci-base +kmod-qca-nss-drv
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
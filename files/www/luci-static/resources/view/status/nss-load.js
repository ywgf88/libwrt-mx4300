'use strict';
'require view';
'require fs';
'require poll';
'require ui';

/*
 * NSS 负载页
 *
 * 数据来源是 qca-nss-drv 自己的 debugfs 节点（不是 nss-wifi-drv 的那套 sysfs）：
 *   /sys/kernel/debug/qca-nss-drv/stats/cpu_load_ubi
 * 格式：
 *   CPU Utilization:
 *   Note: Averaged over 1 second
 *   Core 0:
 *   Min     Avg     Max
 *   3%      3%      52%
 * 时钟来自 /proc/sys/dev/nss/clock/current_freq（NSS 会随负载自动升降频）。
 */

var LOAD_PATH = '/sys/kernel/debug/qca-nss-drv/stats/cpu_load_ubi';
var CLOCK_PATH = '/proc/sys/dev/nss/clock/current_freq';

function parseCpuLoad(text) {
	var cores = [];

	if (!text)
		return cores;

	var re = /Core\s+(\d+):\s*\n\s*Min\s+Avg\s+Max\s*\n([^\n]+)/g;
	var m;

	while ((m = re.exec(text)) !== null) {
		var vals = m[2].trim().split(/\s+/).map(function(v) { return parseInt(v, 10); });

		if (vals.length >= 3 && vals.slice(0, 3).every(function(v) { return !isNaN(v); }))
			cores.push({ core: Number(m[1]), min: vals[0], avg: vals[1], max: vals[2] });
	}

	return cores;
}

function progressBar(percent) {
	var pc = Math.max(0, Math.min(100, percent || 0));

	return E('div', { 'class': 'cbi-progressbar', 'title': '%d%%'.format(pc) }, [
		E('div', { 'style': 'width:%.2f%%'.format(pc) })
	]);
}

return view.extend({
	pollInterval: 3,

	load: function() {
		return this.readAll();
	},

	readAll: function() {
		return Promise.all([
			L.resolveDefault(fs.read(LOAD_PATH), null),
			L.resolveDefault(fs.trimmed(CLOCK_PATH), null)
		]);
	},

	render: function(data) {
		this.clockNode = E('span', { 'class': 'label' }, [ _('读取中…') ]);
		this.tableNode = E('tbody', {}, []);
		this.emptyNode = E('p', { 'class': 'cbi-section-descr' }, [ _('读取中…') ]);

		var clock = E('div', { 'class': 'cbi-value' }, [
			E('label', { 'class': 'cbi-value-title' }, [ _('NSS 时钟') ]),
			E('div', { 'class': 'cbi-value-field' }, [ this.clockNode ])
		]);

		var page = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, [ _('NSS 负载') ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('数据直接取自 qca-nss-drv 的 debugfs 统计，NSS 核心在干活时这里才会动。'),
				' ',
				_('负载为 1 秒平均，百分比是该核心的占用率。')
			]),
			E('div', { 'class': 'cbi-section' }, [
				clock,
				E('table', { 'class': 'table' }, [
					E('thead', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, [ _('核心') ]),
						E('th', { 'class': 'th', 'width': '45%' }, [ _('平均负载') ]),
						E('th', { 'class': 'th' }, [ _('最小 / 最大') ])
					]),
					this.tableNode
				]),
				this.emptyNode
			])
		]);

		this.update(data);

		poll.add(L.bind(function() {
			return this.readAll().then(L.bind(this.update, this));
		}, this), this.pollInterval);

		return page;
	},

	update: function(data) {
		var cores = parseCpuLoad(data[0]);
		var clock = data[1];
		var rows = [];

		if (clock && !isNaN(Number(clock))) {
			this.clockNode.textContent = '%.0f MHz'.format(Number(clock) / 1e6);
		}
		else {
			this.clockNode.textContent = _('不可用');
		}

		if (cores.length === 0) {
			this.tableNode.replaceChildren();
			this.emptyNode.style.display = '';
			this.emptyNode.replaceChildren(E('span', {}, [
				_('读不到 NSS 统计。依次检查：'),
				E('code', {}, [' mount | grep debugfs ']),
				_('、'),
				E('code', {}, [' ls ' + LOAD_PATH + ' ']),
				_('，以及 qca-nss-drv 是否已加载（'),
				E('code', {}, [' lsmod | grep nss ']),
				_('）。')
			]));
			return;
		}

		this.emptyNode.style.display = 'none';

		for (var i = 0; i < cores.length; i++) {
			var c = cores[i];

			rows.push(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, [ 'Core %d'.format(c.core) ]),
				E('td', { 'class': 'td' }, [ progressBar(c.avg) ]),
				E('td', { 'class': 'td' }, [ '%d%% / %d%%'.format(c.min, c.max) ])
			]));
		}

		this.tableNode.replaceChildren.apply(this.tableNode, rows);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
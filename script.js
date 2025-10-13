const dataset = {
  week: {
    updated: 'Updated 15 minutes ago',
    metrics: {
      revenue: {
        value: 58200,
        delta: 6.8,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#4a6bff',
        sparkline: [12100, 13800, 14600, 15200, 16100, 17900, 18400],
      },
      customers: {
        value: 820,
        delta: 4.4,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#3ddc97',
        sparkline: [380, 426, 444, 471, 498, 512, 525],
      },
      conversion: {
        value: 5.4,
        delta: 0.6,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#f59e0b',
        sparkline: [4.1, 4.4, 4.6, 4.9, 5.1, 5.3, 5.4],
      },
      churn: {
        value: 1.7,
        delta: -0.3,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#ff7b72',
        sparkline: [2.3, 2.2, 2.1, 1.9, 1.8, 1.7, 1.7],
      },
    },
    revenue: {
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      series: {
        net: { color: '#4a6bff', points: [68000, 72000, 78000, 83000, 87000, 91000, 96000] },
        new: { color: '#38bdf8', points: [24000, 26000, 27000, 29000, 30000, 31000, 33000] },
        expansion: { color: '#22c55e', points: [13000, 14000, 16000, 17000, 19000, 20000, 22000] },
      },
      stats: {
        total: 58200,
        average: 8800,
        winRate: 0.42,
      },
    },
    activity: [
      {
        title: 'Priority account expansion',
        meta: 'Acme Industries upgraded to Scale • 6m ARR',
        tone: 'positive',
        time: '9:24',
        timestamp: '2025-09-16T09:24:00',
      },
      {
        title: 'New executive stakeholder',
        meta: 'Halcyon Corp invited CTO to workspace',
        tone: 'neutral',
        time: '8:51',
        timestamp: '2025-09-16T08:51:00',
      },
      {
        title: 'Churn risk flagged',
        meta: 'Northwind license usage dipped below 45%',
        tone: 'warning',
        time: '8:12',
        timestamp: '2025-09-16T08:12:00',
      },
    ],
  },
  month: {
    updated: 'Updated 42 minutes ago',
    metrics: {
      revenue: {
        value: 128400,
        delta: 8.4,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#4a6bff',
        sparkline: [92000, 94000, 102000, 108000, 112000, 120000, 128400],
      },
      customers: {
        value: 2380,
        delta: 5.6,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#3ddc97',
        sparkline: [1420, 1504, 1620, 1788, 1930, 2144, 2380],
      },
      conversion: {
        value: 5.9,
        delta: 0.8,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#f59e0b',
        sparkline: [4.5, 4.8, 5.1, 5.4, 5.6, 5.8, 5.9],
      },
      churn: {
        value: 2.1,
        delta: -0.4,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#ff7b72',
        sparkline: [2.9, 2.7, 2.6, 2.4, 2.3, 2.2, 2.1],
      },
    },
    revenue: {
      labels: ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'],
      series: {
        net: { color: '#4a6bff', points: [84000, 92000, 106000, 118000, 127000, 138000] },
        new: { color: '#38bdf8', points: [34000, 38000, 45000, 49000, 55000, 61000] },
        expansion: { color: '#22c55e', points: [18000, 21000, 25000, 28000, 31000, 35000] },
      },
      stats: {
        total: 768000,
        average: 9600,
        winRate: 0.48,
      },
    },
    activity: [
      {
        title: 'Product adoption milestone',
        meta: 'NovaHQ hit 70% weekly active seats',
        tone: 'positive',
        time: 'Mon',
        timestamp: '2025-09-08',
      },
      {
        title: 'Regional pipeline surge',
        meta: 'NA enterprise created 14 new opportunities',
        tone: 'neutral',
        time: 'Wed',
        timestamp: '2025-09-10',
      },
      {
        title: 'Escalation cleared',
        meta: 'Support backlog resolved within SLA',
        tone: 'positive',
        time: 'Fri',
        timestamp: '2025-09-12',
      },
    ],
  },
  quarter: {
    updated: 'Updated 1 hour ago',
    metrics: {
      revenue: {
        value: 392400,
        delta: 11.3,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#4a6bff',
        sparkline: [108000, 122000, 136000, 158000, 198000, 276000, 392400],
      },
      customers: {
        value: 6420,
        delta: 9.1,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#3ddc97',
        sparkline: [3410, 3780, 4260, 4880, 5380, 6020, 6420],
      },
      conversion: {
        value: 6.4,
        delta: 1.1,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#f59e0b',
        sparkline: [4.9, 5.2, 5.6, 5.9, 6.1, 6.3, 6.4],
      },
      churn: {
        value: 2.3,
        delta: -0.7,
        deltaUnit: 'percent',
        isPositive: true,
        color: '#ff7b72',
        sparkline: [3.8, 3.4, 3.1, 2.9, 2.7, 2.5, 2.3],
      },
    },
    revenue: {
      labels: ['Q2 FY24', 'Q3 FY24', 'Q4 FY24', 'Q1 FY25', 'Q2 FY25', 'Q3 FY25'],
      series: {
        net: { color: '#4a6bff', points: [210000, 248000, 276000, 318000, 356000, 392000] },
        new: { color: '#38bdf8', points: [94000, 108000, 118000, 134000, 152000, 169000] },
        expansion: { color: '#22c55e', points: [48000, 58000, 66000, 79000, 91000, 108000] },
      },
      stats: {
        total: 2190000,
        average: 12100,
        winRate: 0.52,
      },
    },
    activity: [
      {
        title: 'Strategic win: Helios Cloud',
        meta: 'Closed 3-year multi-product agreement',
        tone: 'positive',
        time: 'Week 3',
        timestamp: '2025-08-18',
      },
      {
        title: 'Data migration complete',
        meta: 'Legacy cohorts fully moved to new stack',
        tone: 'neutral',
        time: 'Week 6',
        timestamp: '2025-09-08',
      },
      {
        title: 'At-risk renewal stabilized',
        meta: 'Omega Labs renewed at 1.2x ACV',
        tone: 'positive',
        time: 'Week 10',
        timestamp: '2025-10-06',
      },
    ],
  },
};

const regionScaling = {
  all: 1,
  na: 0.6,
  eu: 0.26,
  apac: 0.14,
};

const metricMeta = {
  revenue: { type: 'currency', decimals: 0, compact: true, deltaDecimals: 1 },
  customers: { type: 'number', decimals: 0, deltaDecimals: 1 },
  conversion: { type: 'percent', decimals: 1, deltaDecimals: 1 },
  churn: { type: 'percent', decimals: 1, deltaDecimals: 1 },
};

const timeframeControl = document.querySelector('[data-timeframe]');
const regionControl = document.querySelector('[data-region]');
const sidebar = document.querySelector('[data-sidebar]');
const scrim = document.querySelector('[data-scrim]');
const menuButton = document.querySelector('.topbar__menu');
const themeButton = document.querySelector('[data-theme-toggle]');
const metricCards = document.querySelectorAll('[data-metric]');
const lastUpdated = document.querySelector('[data-last-updated]');
const revenueChartContainer = document.querySelector('[data-chart="revenue"]');
const revenueStatTotal = document.querySelector('[data-revenue-total]');
const revenueStatAverage = document.querySelector('[data-revenue-average]');
const revenueStatWin = document.querySelector('[data-revenue-win]');
const revenueSeriesButtons = document.querySelectorAll('[data-series]');
const activityList = document.querySelector('[data-activity]');
const contentSubtitle = document.querySelector('.content__subtitle');

let currentTimeframe = timeframeControl?.value ?? 'month';
let currentRegion = regionControl?.value ?? 'all';
let currentSeries = 'net';
let resizeTimeout;
let sparklineId = 0;

const numberFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const compactCurrencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const percentFormatter = (decimals = 1) =>
  new Intl.NumberFormat('en-US', {
    style: 'percent',
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  });

function formatValue(value, meta, { useCompact = false } = {}) {
  if (!meta) return String(value);

  switch (meta.type) {
    case 'currency':
      return useCompact
        ? compactCurrencyFormatter.format(value)
        : currencyFormatter.format(value);
    case 'number':
      return numberFormatter.format(value);
    case 'percent': {
      const percent = value / 100;
      return percentFormatter(meta.decimals ?? 1).format(percent);
    }
    default:
      return String(value);
  }
}

function formatDelta(value, unit, decimals = 1) {
  const absolute = Math.abs(value);
  let suffix = '';

  if (unit === 'currency') {
    suffix = currencyFormatter.format(absolute);
  } else if (unit === 'number') {
    suffix = numberFormatter.format(absolute);
  } else {
    const formatter = percentFormatter(decimals);
    suffix = formatter.format(absolute / 100);
  }

  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${suffix}`;
}

function scaleDataPoint(value, meta) {
  if (!meta) return value;
  if (meta.type === 'currency' || meta.type === 'number') {
    return value * (regionScaling[currentRegion] ?? 1);
  }
  return value;
}

function renderSparkline(container, data, color) {
  if (!container) return;
  const ns = 'http://www.w3.org/2000/svg';
  const width = container.clientWidth || 180;
  const height = container.clientHeight || 64;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const id = `spark-${++sparklineId}`;

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(ns, 'defs');
  const gradient = document.createElementNS(ns, 'linearGradient');
  gradient.setAttribute('id', `${id}-fill`);
  gradient.setAttribute('x1', '0%');
  gradient.setAttribute('y1', '0%');
  gradient.setAttribute('x2', '0%');
  gradient.setAttribute('y2', '100%');

  const stopTop = document.createElementNS(ns, 'stop');
  stopTop.setAttribute('offset', '0%');
  stopTop.setAttribute('stop-color', color);
  stopTop.setAttribute('stop-opacity', '0.35');
  const stopBottom = document.createElementNS(ns, 'stop');
  stopBottom.setAttribute('offset', '100%');
  stopBottom.setAttribute('stop-color', color);
  stopBottom.setAttribute('stop-opacity', '0');

  gradient.append(stopTop, stopBottom);
  defs.appendChild(gradient);
  svg.appendChild(defs);

  const points = data.map((value, index) => {
    const x = data.length === 1 ? width / 2 : (index / (data.length - 1)) * width;
    const y = height - ((value - min) / range) * (height - 6) - 3;
    return { x, y };
  });

  const pathData = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');

  const areaPath = document.createElementNS(ns, 'path');
  const lastPoint = points[points.length - 1];
  areaPath.setAttribute(
    'd',
    `${pathData} L ${lastPoint.x.toFixed(2)} ${height} L ${points[0].x.toFixed(2)} ${height} Z`,
  );
  areaPath.setAttribute('fill', `url(#${id}-fill)`);
  areaPath.setAttribute('stroke', 'none');

  const linePath = document.createElementNS(ns, 'path');
  linePath.setAttribute('d', pathData);
  linePath.setAttribute('fill', 'none');
  linePath.setAttribute('stroke', color);
  linePath.setAttribute('stroke-width', '2.6');
  linePath.setAttribute('stroke-linecap', 'round');
  linePath.setAttribute('stroke-linejoin', 'round');

  const marker = document.createElementNS(ns, 'circle');
  marker.setAttribute('cx', lastPoint.x.toFixed(2));
  marker.setAttribute('cy', lastPoint.y.toFixed(2));
  marker.setAttribute('r', '4');
  marker.setAttribute('fill', color);
  marker.setAttribute('stroke', '#fff');
  marker.setAttribute('stroke-width', '2');
  marker.setAttribute('opacity', '0.9');

  svg.append(areaPath, linePath, marker);
  container.innerHTML = '';
  container.appendChild(svg);
}

function renderAreaChart(container, series, labels, options = {}) {
  if (!container) return;
  const ns = 'http://www.w3.org/2000/svg';
  const width = container.clientWidth || 640;
  const height = container.clientHeight || 260;
  const padding = { top: 28, right: 24, bottom: 36, left: 60 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const min = Math.min(...series.points);
  const max = Math.max(...series.points);
  const range = max - min || 1;
  const steps = options.steps ?? 4;
  const gradientId = `area-${++sparklineId}`;

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(ns, 'defs');
  const gradient = document.createElementNS(ns, 'linearGradient');
  gradient.setAttribute('id', `${gradientId}-fill`);
  gradient.setAttribute('x1', '0%');
  gradient.setAttribute('y1', '0%');
  gradient.setAttribute('x2', '0%');
  gradient.setAttribute('y2', '100%');

  const top = document.createElementNS(ns, 'stop');
  top.setAttribute('offset', '0%');
  top.setAttribute('stop-color', series.color);
  top.setAttribute('stop-opacity', '0.32');
  const bottom = document.createElementNS(ns, 'stop');
  bottom.setAttribute('offset', '100%');
  bottom.setAttribute('stop-color', series.color);
  bottom.setAttribute('stop-opacity', '0');

  gradient.append(top, bottom);
  defs.appendChild(gradient);
  svg.appendChild(defs);

  for (let i = 0; i <= steps; i += 1) {
    const y = padding.top + (innerHeight * i) / steps;
    const gridLine = document.createElementNS(ns, 'line');
    gridLine.setAttribute('x1', padding.left);
    gridLine.setAttribute('x2', padding.left + innerWidth);
    gridLine.setAttribute('y1', y);
    gridLine.setAttribute('y2', y);
    gridLine.style.stroke = 'var(--chart-grid)';
    gridLine.style.strokeWidth = i === 0 ? '1.6' : '1';
    gridLine.style.strokeDasharray = i === 0 ? '0' : '6 6';
    svg.appendChild(gridLine);

    const labelValue = max - (range * i) / steps;
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', padding.left - 12);
    label.setAttribute('y', y + 4);
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('class', 'chart__label');
    label.textContent = options.formatYAxis
      ? options.formatYAxis(labelValue)
      : formatValue(labelValue, { type: 'currency', decimals: 0 }, { useCompact: true });
    svg.appendChild(label);
  }

  const denominator = Math.max(series.points.length - 1, 1);
  const points = series.points.map((value, index) => {
    let x = padding.left + (innerWidth * index) / denominator;
    if (series.points.length === 1) {
      x = padding.left + innerWidth / 2;
    }
    const y = padding.top + innerHeight - ((value - min) / range) * innerHeight;
    return { x, y };
  });

  const pathData = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');

  const areaPath = document.createElementNS(ns, 'path');
  areaPath.setAttribute(
    'd',
    `${pathData} L ${points[points.length - 1].x.toFixed(2)} ${padding.top + innerHeight} L ${points[0].x.toFixed(
      2,
    )} ${padding.top + innerHeight} Z`,
  );
  areaPath.setAttribute('fill', `url(#${gradientId}-fill)`);
  areaPath.setAttribute('stroke', 'none');

  const linePath = document.createElementNS(ns, 'path');
  linePath.setAttribute('d', pathData);
  linePath.setAttribute('fill', 'none');
  linePath.setAttribute('stroke', series.color);
  linePath.setAttribute('stroke-width', '3');
  linePath.setAttribute('stroke-linejoin', 'round');
  linePath.setAttribute('stroke-linecap', 'round');

  const endpoint = points[points.length - 1];
  const marker = document.createElementNS(ns, 'circle');
  marker.setAttribute('cx', endpoint.x.toFixed(2));
  marker.setAttribute('cy', endpoint.y.toFixed(2));
  marker.setAttribute('r', '5');
  marker.setAttribute('fill', series.color);
  marker.setAttribute('stroke', '#fff');
  marker.setAttribute('stroke-width', '2.2');

  svg.append(areaPath, linePath, marker);
  container.innerHTML = '';
  container.appendChild(svg);

  if (labels?.length) {
    const axis = document.createElement('div');
    axis.className = 'chart__axis';
    axis.dataset.count = String(labels.length);
    axis.style.setProperty('--count', String(labels.length));
    labels.forEach((label, index) => {
      const span = document.createElement('span');
      span.textContent = label;
      if (index === 0) span.style.textAlign = 'left';
      axis.appendChild(span);
    });
    container.appendChild(axis);
  }
}

function updateMetrics() {
  const data = dataset[currentTimeframe];
  if (!data) return;

  metricCards.forEach((card) => {
    const key = card.dataset.metric;
    const metric = data.metrics[key];
    const meta = metricMeta[key];
    if (!metric || !meta) return;

    const valueEl = card.querySelector('[data-metric-value]');
    const chipEl = card.querySelector('[data-metric-delta]');
    const chartEl = card.querySelector('[data-sparkline]');

    const scaledValue = scaleDataPoint(metric.value, meta);
    if (valueEl) {
      valueEl.textContent = formatValue(scaledValue, meta);
    }

    if (chipEl) {
      const deltaPrecision = meta.deltaDecimals ?? meta.decimals ?? 1;
      chipEl.textContent = formatDelta(metric.delta, metric.deltaUnit, deltaPrecision);
      chipEl.classList.remove('is-positive', 'is-negative');
      chipEl.classList.add(metric.isPositive ? 'is-positive' : 'is-negative');
    }

    if (chartEl) {
      const scaledSeries = metric.sparkline.map((point) => scaleDataPoint(point, meta));
      renderSparkline(chartEl, scaledSeries, metric.color);
    }
  });
}

function updateRevenue() {
  const data = dataset[currentTimeframe];
  if (!data) return;
  const series = data.revenue.series[currentSeries] ?? data.revenue.series.net;
  const meta = metricMeta.revenue;

  const scaledPoints = series.points.map((point) => scaleDataPoint(point, meta));
  const scaledSeries = { ...series, points: scaledPoints };

  renderAreaChart(revenueChartContainer, scaledSeries, data.revenue.labels, {
    formatYAxis: (value) => formatValue(value, meta, { useCompact: true }),
  });

  if (revenueStatTotal) {
    const total = scaleDataPoint(data.revenue.stats.total, meta);
    revenueStatTotal.textContent = `Total ${formatValue(total, meta, { useCompact: true })}`;
  }
  if (revenueStatAverage) {
    const average = scaleDataPoint(data.revenue.stats.average, meta);
    revenueStatAverage.textContent = `Avg ${formatValue(average, meta, { useCompact: true })}`;
  }
  if (revenueStatWin) {
    const winRate = data.revenue.stats.winRate * 100;
    revenueStatWin.textContent = `Win ${formatValue(winRate, metricMeta.conversion)}`;
  }
}

function updateActivity() {
  const data = dataset[currentTimeframe];
  if (!data || !activityList) return;

  activityList.innerHTML = '';
  data.activity.forEach((item) => {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = `timeline__dot timeline__dot--${item.tone}`;
    const textWrapper = document.createElement('div');
    const title = document.createElement('p');
    title.className = 'timeline__title';
    title.textContent = item.title;
    const meta = document.createElement('p');
    meta.className = 'timeline__meta';
    meta.textContent = item.meta;
    const time = document.createElement('time');
    time.dateTime = item.timestamp ?? item.time;
    time.textContent = item.time;

    textWrapper.append(title, meta);
    li.append(dot, textWrapper, time);
    activityList.appendChild(li);
  });
}

function updateCopy() {
  if (!contentSubtitle) return;
  const regionCopy = {
    all: 'Real-time insights across revenue, product, and customer teams to help you move faster.',
    na: 'North America command center with real-time revenue and customer health coverage.',
    eu: 'European portfolio view tuned for hybrid GTM and localized adoption.',
    apac: 'APAC momentum highlights with activation, retention, and pipeline detail.',
  };
  contentSubtitle.textContent = regionCopy[currentRegion] ?? regionCopy.all;
}

function updateLastUpdated() {
  const data = dataset[currentTimeframe];
  if (!data || !lastUpdated) return;
  lastUpdated.textContent = `${data.updated} · ${regionControl?.selectedOptions?.[0]?.text ?? 'All regions'}`;
}

function updateView() {
  updateMetrics();
  updateRevenue();
  updateActivity();
  updateCopy();
  updateLastUpdated();
}

function toggleSidebar(forceState) {
  if (!sidebar) return;
  const shouldOpen = forceState ?? !sidebar.classList.contains('is-open');
  sidebar.classList.toggle('is-open', shouldOpen);
  scrim?.classList.toggle('is-visible', shouldOpen);
  document.body.style.overflow = shouldOpen ? 'hidden' : '';
  menuButton?.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
}

function applyPreferredTheme() {
  const stored = localStorage.getItem('dashboard:theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = stored || (prefersDark ? 'dark' : 'light');
  document.querySelector('.app')?.setAttribute('data-theme', theme);
}

function toggleTheme() {
  const root = document.querySelector('.app');
  if (!root) return;
  const nextTheme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', nextTheme);
  localStorage.setItem('dashboard:theme', nextTheme);
}

function handleResize() {
  clearTimeout(resizeTimeout);
  resizeTimeout = setTimeout(() => {
    if (window.innerWidth > 1024 && sidebar?.classList.contains('is-open')) {
      toggleSidebar(false);
    }
    updateMetrics();
    updateRevenue();
  }, 150);
}

applyPreferredTheme();
updateView();

if (timeframeControl) {
  timeframeControl.addEventListener('change', (event) => {
    currentTimeframe = event.target.value;
    updateView();
  });
}

if (regionControl) {
  regionControl.addEventListener('change', (event) => {
    currentRegion = event.target.value;
    updateView();
  });
}

revenueSeriesButtons.forEach((button) => {
  button.addEventListener('click', () => {
    currentSeries = button.dataset.series;
    revenueSeriesButtons.forEach((btn) => btn.classList.toggle('pill--active', btn === button));
    updateRevenue();
  });
});

if (menuButton) {
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.addEventListener('click', () => toggleSidebar());
}

if (scrim) {
  scrim.addEventListener('click', () => toggleSidebar(false));
}

if (themeButton) {
  themeButton.addEventListener('click', toggleTheme);
}

window.addEventListener('resize', handleResize);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    toggleSidebar(false);
  }
});

if (typeof window.matchMedia === 'function') {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', () => {
      if (!localStorage.getItem('dashboard:theme')) {
        applyPreferredTheme();
      }
    });
  }
}

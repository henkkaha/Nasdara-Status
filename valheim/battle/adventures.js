'use strict';

const realmZone = 'Europe/Helsinki';
const realmDay = new Intl.DateTimeFormat('sv-SE', { timeZone: realmZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const longDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: realmZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
let archiveSignature = '';
let currentView = 'days';

function sumKnown(values) {
  const reported = values.filter(isnum);
  return reported.length ? reported.reduce((sum, n) => sum + n, 0) : null;
}

// Companion 0.1 marks a participant as reported even when only a remote
// attacker was observed. A partial encounter full of default zeroes cannot
// establish that this player's health was sampled. Never use today's heartbeat
// to interpret older encounters.
const healthKeys = ['deaths', 'taken', 'healing_received'];
function encounterPlayers(fight) {
  return (fight.players || []).map(p => {
    if (p.reported !== true || fight.coverage === 'observed_all_peers' ||
        healthKeys.some(k => isnum(p[k]) && p[k] > 0)) return p;
    return { ...p, deaths: null, taken: null, healing_received: null };
  });
}

function summarizePlayers(fights) {
  const players = fights.flatMap(encounterPlayers).filter(p => p.reported === true);
  return names.map(name => {
    const rows = players.filter(p => p.name === name);
    const player = {name, rows};
    for (const key of ['damage', 'kills', ...healthKeys]) player[key] = sumKnown(rows.map(p => p[key]));
    return player;
  });
}

function healthTotal(player, key) {
  if (!isnum(player[key])) return '—';
  return fmt(player[key]) + (player.rows.some(p => !isnum(p[key])) ? '*' : '');
}

function sharedSeconds(spans) {
  let total = 0, last = -Infinity;
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, last));
    last = Math.max(last, end);
  }
  return total / 1000;
}

function buildDays(records, playDays) {
  const days = new Map();
  function getDay(key) {
    if (!days.has(key)) days.set(key, { key, date: new Date(key + 'T12:00:00Z'), fights: [], spans: [], time: playDays[key] });
    return days.get(key);
  }
  for (const key of Object.keys(playDays)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(Date.parse(key + 'T12:00:00Z'))) getDay(key);
  }
  for (const fight of records) {
    const end = Date.parse(fight.time);
    if (!Number.isFinite(end) || (fight.kind !== 'boss' && fight.kind !== 'hunt')) continue;
    getDay(realmDay.format(end)).fights.push(fight);
    // Older snapshots contain only encounter intervals. Split their minimum time at local midnight.
    if (!isnum(fight.seconds) || fight.seconds > 7 * 86400) continue;
    let start = end - fight.seconds * 1000;
    while (start < end) {
      const key = realmDay.format(start);
      let stop = end;
      if (key !== realmDay.format(end - 1)) {
        // Find the next midnight in the realm timezone, including DST changes.
        let low = Math.floor(start), high = Math.ceil(end);
        while (high - low > 1) {
          const mid = Math.floor((low + high) / 2);
          if (realmDay.format(mid) === key) low = mid;
          else high = mid;
        }
        stop = high;
      }
      getDay(key).spans.push([start, stop]);
      start = stop;
    }
  }
  for (const day of days.values()) {
    day.fights.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    day.party = summarizePlayers(day.fights);
    day.damage = sumKnown(day.party.map(p => p.damage));
    day.deaths = sumKnown(day.party.map(p => p.deaths));
    const incomplete = day.fights.some(f => f.coverage !== 'observed_all_peers' ||
      (f.players || []).some(p => p.reported !== true || !isnum(p.deaths)));
    day.deathLabel = isnum(day.deaths) && incomplete ? (day.deaths ? fmt(day.deaths) + '*' : '—') : fmt(day.deaths);
    const minimum = sharedSeconds(day.spans);
    const saved = day.time;
    day.seconds = Math.max(minimum, isnum(saved?.seconds) ? saved.seconds : 0);
    day.estimate = saved?.basis === 'estimate' && saved.seconds >= Math.floor(minimum);
  }
  return [...days.values()].sort((a, b) => b.key.localeCompare(a.key));
}

function playtime(day) {
  if (!day.seconds) return '—';
  const seconds = Math.floor(day.seconds);
  const minutes = Math.floor(seconds / 60);
  const label = minutes >= 60 ? Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm' : minutes ? minutes + 'm' : seconds ? seconds + 's' : '<1s';
  return (day.estimate ? '≈ ' : '≥ ') + label;
}

function timeWindow(f) {
  const end = Date.parse(f.time);
  if (!Number.isFinite(end)) return 'Time unavailable';
  if (!isnum(f.seconds)) return 'Ending ' + clock.format(end);
  const start = end - 1000 * f.seconds;
  const crossed = realmDay.format(start) !== realmDay.format(end);
  function point(t) {
    return (crossed ? shortDate.format(new Date(realmDay.format(t) + 'T12:00:00Z')) + ' ' : '') + clock.format(t);
  }
  return point(start) === point(end) ? point(end) : point(start) + '–' + point(end);
}

function reportTable(headers, rows) {
  const table = el('table', null, 'compare');
  const head = table.createTHead().insertRow();
  for (const title of headers) {
    const th = el('th', title); th.scope = 'col'; head.append(th);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const tr = body.insertRow();
    const label = el('th', cells[0]); label.scope = 'row'; tr.append(label);
    for (const value of cells.slice(1)) tr.append(el('td', value));
  }
  return table;
}

const encounterMetrics = [
  ['Damage', 'damage', 1], ['Boss damage', 'boss_damage', 1], ['DPS', 'dps', 1],
  ['Damage taken', 'taken', 1], ['Biggest hit', 'max_hit', 1], ['Credited kills', 'kills', 0],
  ['Deaths', 'deaths', 0], ['Summon / pet damage', 'pet_damage', 1], ['Healing received', 'healing_received', 1],
  ['Damage over time', 'dot', 1], ['Direct hits', 'hits', 0], ['Effect ticks', 'ticks', 0]
];

function encounterReport(f) {
  const body = el('div', null, 'report');
  const players = encounterPlayers(f), reported = players.filter(p => p.reported === true);
  const total = isnum(f.damage) ? f.damage : sumKnown(reported.map(p => p.damage));
  const meta = el('div', null, 'reportmeta');
  meta.append(el('span', 'All observed damage · ' + fmt(total)), el('span', 'Duration · ' + duration(f.seconds)));
  if (isnum(f.enemy_deaths)) meta.append(el('span', 'Enemy deaths · ' + fmt(f.enemy_deaths)));
  if (f.uncredited_kills > 0) meta.append(el('span', 'Uncredited kills · ' + fmt(f.uncredited_kills)));
  if (f.other_damage > 0) meta.append(el('span', 'Other damage · ' + fmt(f.other_damage)));
  body.append(meta);
  for (const p of reported) {
    const pct = total > 0 && isnum(p.damage) ? Math.min(100, 100 * p.damage / total) : 0;
    const label = el('div', null, 'damage-label'), bar = el('div', null, 'bar');
    label.append(el('strong', p.name), el('span', fmt(p.damage) + (total > 0 ? ' · ' + fmt(pct, 1) + '%' : '')));
    const fill = el('i', null, p.name === names[1] ? 'witch' : '');
    fill.style.width = pct + '%'; bar.append(fill); body.append(label, bar);
  }
  const headers = ['Metric', ...players.map(p => p.name)];
  body.append(reportTable(headers, encounterMetrics.map(([title, key, digits]) =>
    [title, ...players.map(p => p.reported === true ? fmt(p[key], digits) : '—')])));
  if (reported.some(p => healthKeys.some(k => !isnum(p[k]))))
    body.append(el('p', '— Health data unavailable for this encounter.', 'health-note'));
  const types = [...new Set(reported.flatMap(p => Object.keys(p.damage_types || {})))]
    .filter(key => reported.some(p => p.damage_types?.[key] > 0));
  if (types.length) {
    const details = el('details', null, 'damage-types');
    details.dataset.key = 'types-' + f.id;
    details.append(el('summary', 'Damage types'), reportTable(['Type', ...reported.map(p => p.name)],
      types.map(key => [key, ...reported.map(p => fmt(p.damage_types?.[key], 1))])));
    body.append(details);
  }
  return body;
}

function lazyDetails(key, summary, renderBody, cls, opened) {
  const details = el('details', null, cls);
  details.dataset.key = key;
  details.append(summary);
  const fill = () => { if (details.open && details.children.length === 1) details.append(renderBody()); };
  details.addEventListener('toggle', fill);
  if (opened.has(key)) { details.open = true; fill(); }
  return details;
}

function encounter(f, bossTab, opened) {
  const summary = el('summary'), label = el('div');
  const boss = f.kind === 'boss';
  const outcome = f.killed === true ? 'Defeated' : f.result === 'Wipe' ? 'Wipe' : f.result === 'Disengaged' ? 'Disengaged' : 'Incomplete attempt';
  const windowLabel = timeWindow(f);
  label.append(el('strong', boss ? f.title : windowLabel));
  if (boss) {
    const stamp = bossTab ? longDate.format(new Date(realmDay.format(Date.parse(f.time)) + 'T12:00:00Z')) + ' · ' : '';
    label.append(el('div', stamp + windowLabel + ' · ' + outcome, 'outcome ' + (f.killed ? 'good' : 'bad')));
  }
  const deaths = (f.players || []).filter(p => p.reported && p.deaths > 0);
  for (const p of deaths) label.append(el('div', p.name + ' · ' + fmt(p.deaths) + (p.deaths === 1 ? ' death' : ' deaths'), 'death-note'));
  summary.append(label);
  return lazyDetails('enc-' + f.id, summary, () => encounterReport(f), 'fight encounter', opened);
}

function dayReport(day, opened) {
  const body = el('div', null, 'report day-report');
  const reported = day.party.filter(p => p.rows.length);
  if (reported.length) body.append(reportTable(['Metric', ...reported.map(p => p.name)], [
    ['Damage dealt', ...reported.map(p => fmt(p.damage))],
    ['Credited kills', ...reported.map(p => fmt(p.kills))],
    ['Deaths', ...reported.map(p => healthTotal(p, 'deaths'))],
    ['Damage taken', ...reported.map(p => healthTotal(p, 'taken'))],
    ['Healing received', ...reported.map(p => healthTotal(p, 'healing_received'))]
  ]));
  if (day.fights.length) {
    body.append(el('h3', 'Encounters'), el('p', 'Helsinki time. Each range covers one encounter.', 'fine'));
    const list = el('div', null, 'timeline');
    for (const fight of day.fights) list.append(encounter(fight, false, opened));
    body.append(list);
  } else body.append(el('p', 'Realm activity was recorded. No completed combat report for this date.', 'fine'));
  const note = day.estimate ? 'Playtime is estimated from nearby activity and server player counts.' :
    day.seconds ? 'Playtime shows the minimum covered by recorded encounters.' : 'The available observations do not establish a playtime.';
  body.append(el('p', note, 'fine'));
  return body;
}

function dayCard(day, opened) {
  const summary = el('summary'), content = el('div', null, 'day-content');
  const date = el('time', longDate.format(day.date), 'day-title'); date.dateTime = day.key;
  const stats = el('dl', null, 'day-stats');
  for (const [label, value] of [['Playtime', playtime(day)], ['Deaths', day.deathLabel], ['Total damage', fmt(day.damage)]]) {
    const metric = el('div'); metric.append(el('dt', label), el('dd', value)); stats.append(metric);
  }
  content.append(date, stats); summary.append(content);
  const details = lazyDetails('day-' + day.key, summary, () => dayReport(day, opened), 'fight adventure-day', opened);
  details.id = 'day-' + day.key;
  return details;
}

function damageChart(days) {
  const figure = el('figure', null, 'daily-chart'), caption = el('figcaption');
  caption.append(el('h3', 'Daily damage'));
  const legend = el('div', null, 'chart-legend');
  for (const [i, name] of names.entries()) legend.append(el('span', name, i ? 'legend-witch' : 'legend-viking'));
  const showDeaths = days.some(day => day.deaths > 0);
  if (showDeaths) legend.append(el('span', 'Deaths', 'legend-deaths'));
  caption.append(legend); figure.append(caption);
  const max = Math.max(1, ...days.map(d => d.damage || 0));
  const scroller = el('div', null, 'chart-scroll'), grid = el('div', null, 'chart-grid');
  for (const day of [...days].reverse()) {
    const label = longDate.format(day.date) + ' · Damage ' + fmt(day.damage) + ' · Deaths ' + day.deathLabel;
    const button = el('button', null, 'chart-day'); button.type = 'button'; button.title = label;
    button.setAttribute('aria-label', 'Open ' + label); button.setAttribute('aria-controls', 'day-' + day.key);
    const plot = el('span', null, 'plot');
    const stack = el('span', null, 'damage-stack');
    plot.style.setProperty('--height', (day.damage || 0) / max * 100 + '%');
    stack.style.height = 'var(--height)';
    for (const [i, p] of day.party.entries()) {
      if (!(p.damage > 0)) continue;
      const segment = el('span', null, i ? 'segment-witch' : 'segment-viking');
      segment.style.flexGrow = String(p.damage); stack.append(segment);
    }
    const value = el('span', fmt(day.damage), 'plot-value');
    plot.append(stack, value);
    button.append(plot, el('span', shortDate.format(day.date), 'plot-date'));
    if (showDeaths) button.append(el('span', day.deaths > 0 ? '† ' + day.deathLabel : '', 'plot-deaths'));
    button.addEventListener('click', () => {
      const card = document.getElementById('day-' + day.key);
      card.open = true; card.querySelector('summary').focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    });
    grid.append(button);
  }
  scroller.append(grid); figure.append(scroller);
  return figure;
}

function renderArchive() {
  const records = data?.records || [], playDays = data?.play_days || {};
  const signature = JSON.stringify([records, playDays, currentView, Boolean(data)]);
  if (signature === archiveSignature) return;
  archiveSignature = signature;
  const root = $('archive'), opened = new Set([...root.querySelectorAll('details[open]')].map(n => n.dataset.key));
  const focused = document.activeElement?.closest('details')?.dataset.key;
  const oldScroll = root.querySelector('.chart-scroll');
  const distanceFromEnd = oldScroll ? oldScroll.scrollWidth - oldScroll.clientWidth - oldScroll.scrollLeft : 0;
  const bosses = records.filter(f => f.kind === 'boss' && Number.isFinite(Date.parse(f.time))).sort((a,b) => Date.parse(b.time) - Date.parse(a.time));
  for (const b of document.querySelectorAll('[data-filter]')) {
    b.setAttribute('aria-pressed', String(b.dataset.filter === currentView));
    if (b.dataset.filter === 'boss') b.textContent = 'Bosses (' + bosses.length + ')';
  }
  root.replaceChildren();
  if (currentView === 'boss' && bosses.length) {
    for (const f of bosses) root.append(encounter(f, true, opened));
  } else if (currentView === 'days') {
    const days = buildDays(records, playDays);
    if (days.length) {
      if (days.some(d => isnum(d.damage))) root.append(damageChart(days));
      for (const day of days) root.append(dayCard(day, opened));
    }
  }
  if (!root.childElementCount) {
    const empty = el('div', null, 'empty');
    empty.append(el('strong', !data ? 'Waiting for the archive' : currentView === 'boss' ? 'No boss encounters recorded yet' : 'No adventure days recorded yet'));
    root.append(empty);
  }
  for (const detail of root.querySelectorAll('details')) {
    if (opened.has(detail.dataset.key)) detail.open = true;
    if (focused && detail.dataset.key === focused) detail.querySelector('summary')?.focus({ preventScroll: true });
  }
  const scroller = root.querySelector('.chart-scroll');
  if (scroller) scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth - distanceFromEnd;
}

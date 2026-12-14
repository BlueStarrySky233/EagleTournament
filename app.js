const page = document.body.dataset.page;
const app = document.getElementById('app');

// data.json 中每名选手 id 之后的三个数字，依次为击杀、死亡、助攻
const STATS = ['K', 'D', 'A'];

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const when = s => new Date(s).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

// 比赛与赛事状态统一成 finished / upcoming / playing，兼容旧数据里的写法
const statusOf = raw => {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['finished', '已结束', '结束', 'done'].includes(s)) return 'finished';
  if (['playing', 'live', '进行中'].includes(s)) return 'playing';
  if (['upcoming', '即将开始', '未开始', 'scheduled'].includes(s)) return 'upcoming';
  return s;
};

document.querySelector('nav').innerHTML = [
  ['index', '首页', 'home'],
  ['tournaments', '赛事'],
  ['matches', '比赛'],
  ['teams', '战队'],
  ['players', '选手'],
]
  .map(([f, label, key = f]) => {
    const current = key === ({ match: 'matches', player: 'players', team: 'teams' }[page] || page);
    return `<a href="${f}.html" ${current ? 'aria-current="page"' : ''}>${label}</a>`;
  })
  .join('');

fetch('data.json')
  .then(r => {
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  })
  .then(render)
  .catch(e => {
    app.innerHTML = `<div class="panel">加载 data.json 失败（${esc(e.message)}）。请在本目录运行 <code>python -m http.server</code>，然后打开 http://localhost:8000。</div>`;
  });

function render({ tournaments, history, teams, players: profiles = [] }) {
  history.forEach(m => {
    m.status = statusOf(m.status) || 'finished';
    m.scores ||= [0, 0];
  });

  // 选手身份一律用数字 id 辨认，昵称会改、可以重名，id 不变。
  // 老数据里如果行首写的还是昵称，这里一并换算成 id。
  const byId = new Map(profiles.map(p => [p.id, p]));
  const byNick = new Map(profiles.map(p => [p.nickname, p]));
  const pid = ref => {
    if (byId.has(ref)) return ref;
    if (typeof ref === 'string' && /^\d+$/.test(ref)) return Number(ref);
    const hit = byNick.get(ref);
    return hit ? hit.id : ref;
  };
  const nickOf = ref => byId.get(pid(ref))?.nickname || String(ref);
  // 选手位置只显示当前现役队伍的队标，不回退到历史队伍；缺少队标时显示队名首字，无现役队伍显示占位符
  const badgeOf = ref => {
    const id = pid(ref);
    const own = teams.find(t => membersOf(t).includes(id));
    return { logo: own?.logo || '', name: own?.name || '' };
  };
  const initialOf = name => [...String(name || '').trim()][0] || '?';
  const badge = ref => {
    const b = badgeOf(ref);
    return `<div class="photo"><span class="badge-fallback" aria-hidden="true">${esc(initialOf(b.name))}</span>${b.logo
      ? `<img src="${esc(b.logo)}" alt="" onerror="this.remove()">`
      : ''}</div>`;
  };
  // 一场比赛的选手行：[选手 id, K, D, A]，第 5 项是当时用的名字，用来还原更名前的比赛
  const nameOf = row => (row?.[4] ? String(row[4]) : nickOf(row?.[0]));
  const link = id => `player.html?p=${encodeURIComponent(id)}`;
  // 队伍启用了（enabled 不为 false）才把名册上的选手算作现役队员
  const isEnabled = t => t?.enabled !== false;
  const membersOf = t => (isEnabled(t) ? (t?.teammates || []).map(pid) : []);

  // 历史比赛里的队伍取自比赛自身携带的快照，不再回查当前战队表：
  // 队伍改名、解散，或选手事后换队，都不会改写当时的对阵与统计。
  // m.teams[i] 既可以是队 id，也可以是 { id, name, logo, teammates } 形式的快照。
  const sideRef = (m, i) => {
    const ref = m.teams?.[i];
    const id = ref && typeof ref === 'object' ? ref.id : ref;
    const known = teams.find(t => t.id === id);
    const mates = (ref && typeof ref === 'object' ? ref.teammates ?? known?.teammates : known?.teammates) || [];
    const base = { teammates: mates.map(pid) };
    if (ref && typeof ref === 'object') return { id, name: '未知战队', logo: '', ...ref, ...base };
    return known ? { ...known, ...base } : { id, name: '未知战队', logo: '', ...base };
  };
  const sideId = (m, i) => {
    const ref = m.teams?.[i];
    return ref && typeof ref === 'object' ? ref.id : ref;
  };
  const sideAt = (m, id) => (m.teams ? m.teams.findIndex((_, i) => sideId(m, i) === id) : -1);

  const shown = (m, i) => m.status === 'upcoming' ? '–' : m.scores[i];
  const tone = (m, i) => m.status !== 'finished' ? '' : m.scores[i] > m.scores[1 - i] ? 'win' : 'lose';

  const row = m => {
    const side = i => {
      const t = sideRef(m, i);
      return `<span class="side ${tone(m, i) === 'win' ? 'won' : ''}">${i ? logo(t) : ''}<span>${esc(t.name)}</span>${i ? '' : logo(t)}</span>`;
    };
    return `<a class="row" href="match.html?id=${m.id}">${side(0)}<span><b class="${tone(m, 0)}">${shown(m, 0)}</b> - <b class="${tone(m, 1)}">${shown(m, 1)}</b></span>${side(1)}
      <span class="muted">${esc(tour(m.tournamentId))}</span><span class="muted">${m.status === 'playing' ? '<span class="live">LIVE</span>' : when(m.time)}</span><span class="muted">BO${m.bestOf || 1}</span></a>`;
  };

  const logo = t => `<span class="logo">${t.logo
    ? `<img src="${esc(t.logo)}" alt="" onerror="this.replaceWith('${esc([...t.name][0])}')">`
    : esc([...t.name][0])}</span>`;

  // 队伍背后一层淡化的队标，图片缺失时用队名首字代替
  const backdrop = t => `<div class="backdrop" aria-hidden="true">${t.logo
    ? `<img src="${t.logo}" alt="" onerror="this.replaceWith('${esc([...t.name][0])}')">`
    : esc([...t.name][0])}</div>`;

  // 队员的队标横排，每个队标链到对应选手页面
  const lineupOf = team => {
    const ids = team.teammates || [];
    return `<div class="lineup">${ids.map(id => `<figure><a href="${link(id)}" title="${esc(nickOf(id))}" aria-label="${esc(nickOf(id))}">${badge(id)}</a></figure>`).join('')}</div>`;
  };

  const score = m => `<div class="score">${[0, 'mid', 1].map(i => i === 'mid'
    ? `<div class="num">${m.scores[0]} : ${m.scores[1]}</div>`
    : `<div>${logo(sideRef(m, i))}<h2>${esc(sideRef(m, i).name)}</h2></div>`).join('')}</div>`;

  const kd = (k, d) => (k / Math.max(d, 1)).toFixed(2);

  // 评分 = 1 + 该选手的得分 - 本场所有人得分的平均值
  const total = x => x ? x[0] + x[1] : 0;

  // bo1 的比分本身就是回合数；多局系列赛要按各图比分累加
  const rounds = m => m.maps?.length
    ? m.maps.reduce((n, x) => n + total(x.scores), 0)
    : (m.bestOf || 1) === 1 ? total(m.scores) : 0;

  const points = ([, k, d, a], r) => (k + 0.4 * a - 0.7 * d) / r;

  const rate = (row, r, detail) => {
    if (!row || !r) return null;
    const all = detail.flat();
    return (1 + points(row, r) - all.reduce((n, x) => n + points(x, r), 0) / all.length).toFixed(2);
  };

  const sorted = [...history].sort((a, b) => new Date(b.time) - new Date(a.time));

  const tour = id => tournaments.find(t => t.id === id)?.name || '';

  // 按队伍在历史上的出场记录统计战绩，队伍解散后这些数字仍然成立
  const record = id => {
    const played = history.filter(m => m.status === 'finished' && sideAt(m, id) >= 0);
    const wins = played.filter(m => {
      const i = sideAt(m, id);
      return m.scores[i] > m.scores[1 - i];
    }).length;
    return `${wins} 胜 ${played.length - wins} 负`;
  };

  // 赛事 hero 卡片的辅助逻辑，赛事页与赛事详情页共用
  const teamById = id => {
    const known = teams.find(t => t.id === id);
    if (known) return known;
    // 队伍已经解散时，从历史比赛快照里取当时的队名与队标
    for (const m of history) {
      const i = sideAt(m, id);
      if (i >= 0) return sideRef(m, i);
    }
    return null;
  };
  // 队伍的阵容：先从这届比赛的明细里找当时上场的人，找不到再退回当前名册
  const rosterOf = (team, tid) => {
    const ids = new Set();
    history.filter(m => m.tournamentId === tid).forEach(m => {
      const i = sideAt(m, team.id);
      if (i >= 0) (m.detail?.[i] || []).forEach(row => ids.add(pid(row[0])));
    });
    if (ids.size) return [...ids];
    return membersOf(team);
  };
  const day = d => d.toLocaleDateString('zh-CN', { dateStyle: 'medium' });
  const clock = d => d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  // 同一天结束的赛程只写一次日期
  const span = t => {
    if (!t.startDate) return '–';
    const a = new Date(t.startDate), b = t.endDate ? new Date(t.endDate) : null;
    if (!b) return when(t.startDate);
    return day(a) === day(b) ? `${day(a)} ${clock(a)} – ${clock(b)}` : `${when(t.startDate)} – ${when(t.endDate)}`;
  };
  // 奖金可写金额，也可直接写文本
  const prize = t => t.prize == null || t.prize === ''
    ? ''
    : `<span>奖金 ${typeof t.prize === 'number' ? '¥' + t.prize.toLocaleString('zh-CN') : esc(t.prize)}</span>`;
  const STATUS_LABEL = { finished: '已结束', playing: '进行中', upcoming: '即将开始' };

  // 一张赛事 hero 卡片；detail 为 true 时底栏换成返回赛事列表（用于赛事详情页）
  const tournamentHero = (t, detail) => {
    const st = statusOf(t.status);
    const champion = st === 'finished' && t.winningTeam ? teamById(t.winningTeam) : null;
    // 有背景图就铺图并压一层暗色，没有就用 .event-body 自带的渐变
    const bg = String(t.background || '').trim();
    const bgStyle = bg
      ? ` style="background-image:linear-gradient(rgba(9,14,24,.3),rgba(9,14,24,.52)),url('${esc(bg)}');background-size:cover;background-position:center"`
      : '';
    const centre = champion
      ? `<div class="champion"><div class="champ-inner"><span class="label" style="font-size: 20px;">冠军</span><div class="team">${backdrop(champion)}<h2 style="top: -100px">${esc(champion.name)}</h2></div></div></div>`
      : `<div class="champion"><div class="champ-inner"><span class="label" style="font-size: 20px;">状态</span><h2 style="font-size: 50px;">${esc(STATUS_LABEL[st] || st || '待定')}</h2></div></div>`;
    const href = `matches.html?tournament=${t.id}`;
    const body = `<h1 style="font-size: 60px;">${esc(t.name)}</h1><p style="font-size: 20px;">${esc(span(t))}</p>${centre}`;
    // 赛事列表页整块 event-body 都可点击进入详情；详情页自身保持非链接容器
    const eventBody = detail
      ? `<div class="event-body"${bgStyle}>${body}</div>`
      : `<a class="event-body" href="${href}"${bgStyle}>${body}</a>`;
    return `<section class="hero event">
      ${eventBody}
      <div class="herometa">${prize(t)}${detail
        ? '<a href="tournaments.html">返回赛事列表</a>'
        : `<a href="${href}">查看比赛</a>`}</div></section>`;
  };

  if (page === 'home') {
    const of = st => sorted.filter(m => m.status === st);
    const live = of('playing'), upcoming = of('upcoming').reverse(), done = of('finished');
    const m = live[0] || upcoming[0] || done[0];

    const list = (title, items) => `<h2>${title}</h2>`
      + (items.slice(0, 5).map(row).join('') || '<p class="muted">暂无比赛。</p>');

    let hero = '';
    if (m) {
      // 阵容：有比赛明细就用当时的名单；没有才退回当前名册
      const lineup = i => {
        const side = sideRef(m, i);
        const fromDetail = (m.detail?.[i] || []).map(row => pid(row[0]));
        const ids = fromDetail.length ? fromDetail : membersOf(side);
        return lineupOf({ teammates: ids });
      };

      // 系列赛每张地图一行：回合比分，以及胜方（或当前领先方）的圆点
      const maps = i => `<ul class="maps">${Array.from({ length: m.bestOf || 1 }, (_, n) => {
        const r = m.maps?.[n]?.scores || ((m.bestOf || 1) === 1 && m.status !== 'upcoming' ? m.scores : null);
        return `<li><i class="${r && r[i] > r[1 - i] ? 'on' : ''}"></i><b>${r ? r[i] : ''}</b></li>`;
      }).join('')}</ul>`;

      // 单图比赛把回合数存在 scores 里：结束后记 1:0，进行中显示当前比分
      const series = i => (m.bestOf || 1) === 1 && m.status === 'finished'
        ? +(m.scores[i] > m.scores[1 - i])
        : (m.bestOf || 1) === 1 ? (m.status === 'upcoming' ? 0 : m.scores[i]) : m.scores[i];

      hero = `<section class="hero"><h1>${esc(tour(m.tournamentId))}</h1><p>${esc(m.stage || '')}</p>
        <div class="versus">${[0, 1].map(i => `<div class="team t${i}">${backdrop(sideRef(m, i))}<h2>${esc(sideRef(m, i).name)}</h2></div>`).join('')}
        <a class="centre" href="match.html?id=${m.id}">${maps(0)}<div><span class="${m.status === 'playing' ? 'live' : ''}">${{ playing: 'LIVE', upcoming: '即将开始', finished: '已结束' }[m.status]}</span>
        <div class="num">${m.status === 'upcoming' ? 'vs' : series(0) + ':' + series(1)}</div><small>${when(m.time)}</small></div>${maps(1)}</a></div>
        <div class="herotabs"><a href="tournaments.html">概览</a><a href="matches.html">比赛</a><a href="matches.html?status=finished">赛果</a><a href="players.html?view=stats">数据</a></div></section>`;
    }

    app.innerHTML = hero
      + (live.length > 1 ? list('同时进行', live.slice(1)) : '')
      + list('即将开始', upcoming)
      + list('最近结束', done);

    if (live.length) setTimeout(() => location.reload(), 30000);
  } else if (page === 'teams' || page === 'team') {
    const banner = t => `<div class="backdrop" aria-hidden="true">${t.logo
      ? `<img src="${t.logo}" alt="" onerror="this.replaceWith('${esc([...t.name][0])}')">`
      : esc([...t.name][0])}</div>
      <h2>${esc(t.name)}</h2><p>${record(t.id)}</p><div class="lineup${page === 'team' ? ' lineup_team' : ''}">${membersOf(t).map(id => `<figure style="opacity:0">${badge(id)}</figure>`).join('')}</div>`;

    if (page === 'teams') {
      app.innerHTML = '<h1>战队</h1><div class="teamgrid">'
        + teams.filter(isEnabled).map((t, i) => `<a class="teamcard c${i % 2}" href="team.html?id=${t.id}">${banner(t)}</a>`).join('')
        + '</div>';
      return;
    }

    const t = teams.find(t => t.id === +new URLSearchParams(location.search).get('id'));
    if (!t) {
      app.innerHTML = '<p>找不到该战队。<a href="teams.html">返回战队列表</a></p>';
      return;
    }

    const games = sorted.filter(m => sideAt(m, t.id) >= 0);
    // 未开赛的比赛还没有数据，不参与统计
    const rows = games.filter(m => m.status !== 'upcoming').flatMap(m => {
      const i = sideAt(m, t.id);
      return i < 0 ? [] : (m.detail?.[i] || []).map(row => [m, row]);
    });

    // 战队里每个人（含只在比赛中出现过的替补）的累计数据与按回合数加权的评分
    const stats = [...new Set([...membersOf(t), ...rows.map(x => pid(x[1][0]))])].map(id => {
      const own = rows.filter(x => pid(x[1][0]) === id), sum = j => own.reduce((a, x) => a + x[1][j], 0);
      const counted = own.filter(x => rounds(x[0])), weight = counted.reduce((a, x) => a + rounds(x[0]), 0);
      const rating = weight
        ? (counted.reduce((a, [m, row]) => a + rate(row, rounds(m), m.detail) * rounds(m), 0) / weight).toFixed(2)
        : '–';
      return { id, name: nickOf(id), k: sum(1), d: sum(2), a: sum(3), rating };
    });

    app.innerHTML = `<p><a href="teams.html">返回战队列表</a></p><section class="teamcard c${teams.indexOf(t) % 2}">${banner(t)}</section>
      <h2>队员</h2><div class="cards">${membersOf(t).map(id => `<a class="card" href="${link(id)}"><div><h2>${esc(nickOf(id))}</h2><p>${esc(byId.get(id)?.name || '')}</p></div>${badge(id)}</a>`).join('')}</div>
      <h2>战队数据</h2><div class="panel"><table><tr><th>选手</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>Rating</th></tr>
      ${stats.map(p => `<tr><td><a href="${link(p.id)}">${esc(p.name)}</a></td><td>${p.k}</td><td>${p.d}</td><td>${p.a}</td><td>${kd(p.k, p.d)}</td><td>${p.rating}</td></tr>`).join('')}</table></div>
      <h2>比赛</h2>${games.map(row).join('') || '<p class="muted">暂无比赛。</p>'}`;
  } else if (page === 'tournaments') {
    // 赛事页：每个赛事一张 hero 卡片
    const list = [...tournaments].sort((a, b) => new Date(b.startDate || 0) - new Date(a.startDate || 0));
    app.innerHTML = '<h1>赛事</h1>' + (list.map(t => tournamentHero(t)).join('') || '<p class="muted">暂无赛事。</p>');
  } else if (page === 'matches') {
    const params = new URLSearchParams(location.search);
    const only = params.get('status');
    const scope = tournaments.find(t => String(t.id) === params.get('tournament'));
    const list = sorted.filter(m => (!only || m.status === only) && (!scope || m.tournamentId === scope.id));
    const rows = list.map(row).join('') || '<p class="muted">暂无比赛。</p>';
    // 从赛事点进来的：顶部渲染同一张赛事 hero，下面列出这一届的比赛
    app.innerHTML = scope
      ? tournamentHero(scope, true) + '<h2>比赛</h2>' + rows
      : `<h1>${only === 'finished' ? '赛果' : '比赛'}</h1>` + rows;
  } else if (page === 'match') {
    const m = history.find(m => m.id === +new URLSearchParams(location.search).get('id'));
    if (!m) {
      app.innerHTML = '<p>找不到该场比赛。<a href="matches.html">返回比赛列表</a></p>';
      return;
    }

    const at = new Date(m.time);
    const block = i => {
      const t = sideRef(m, i);
      return `<div>${logo(t)}<h2>${esc(t.name)}</h2><div class="num ${tone(m, i)}">${shown(m, i)}</div></div>`;
    };

    app.innerHTML = `<p><a href="matches.html">返回比赛列表</a></p>
      <div class="panel score">${block(0)}<div><div class="num">${at.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
      <div>${at.toLocaleDateString('zh-CN', { dateStyle: 'long' })}</div><div>${esc(tour(m.tournamentId))}</div><strong>${{ playing: 'LIVE', upcoming: '即将开始', finished: '比赛结束' }[m.status]}</strong></div>${block(1)}</div>
      <h2>比赛数据</h2><div class="tabs"></div><div id="stats"></div>`;

    // 可选的 m.maps: [{ name, detail }]，其中 detail 与整场 detail 结构相同
    const views = [{ name: m.maps?.length ? '全部地图' : '单场', detail: m.detail }, ...(m.maps || [])];
    const tabs = app.querySelector('.tabs');
    // 未开赛的比赛还没有数据，只按名单列出选手，各项数值一律留空
    const pending = m.status === 'upcoming';
    const blanks = '<td>–</td><td>–</td><td>–</td><td>–</td><td>–</td>';

    const show = n => {
      tabs.innerHTML = views.map((v, i) => `<button data-i="${i}" aria-pressed="${i === n}">${esc(v.name)}</button>`).join('');
      document.getElementById('stats').innerHTML = (m.teams || []).map((_, i) => {
        const t = sideRef(m, i);
        // 选手行格式：[id, K, D, A, 当时使用的名字?]
        const r = n ? total(m.maps[n - 1].scores) : rounds(m);
        const detail = views[n].detail?.[i] || [];
        const rows = pending
          ? (detail.length ? detail : membersOf(t).map(id => [id]))
          : [...detail].sort((a, b) => rate(b, r, views[n].detail) - rate(a, r, views[n].detail));
        return `<div class="panel"><table class="stats"><tr><th>${logo(t)} ${esc(t.name)}</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>Rating</th></tr>
          ${rows.map(row => {
            const [p, k, d, a] = row;
            const name = `<a href="${link(pid(p))}">${esc(nameOf(row))}</a>`;
            if (pending) return `<tr><td>${name}</td>${blanks}</tr>`;
            const ratio = kd(k, d), rating = rate([p, k, d, a], r, views[n].detail);
            return `<tr><td>${name}</td><td>${k}</td><td>${d}</td><td>${a}</td>
              <td><b class="${ratio > 1 ? 'win' : ratio < 1 ? 'lose' : ''}">${ratio}</b></td><td><b class="${rating >= 1.05 ? 'win' : rating < 0.95 ? 'lose' : ''}">${rating ?? '–'}</b></td></tr>`;
          }).join('') || `<tr><td class="muted" colspan="6">–</td></tr>`}</table></div>`;
      }).join('');
    };

    tabs.onclick = e => { if (e.target.dataset.i) show(+e.target.dataset.i); };
    show(0);
  } else if (page === 'player') {
    const raw = new URLSearchParams(location.search).get('p');
    // ?p= 里既可以是 id，也兼容以前按昵称写的链接
    const found = byId.get(raw) || (raw != null && /^\d+$/.test(raw) ? byId.get(Number(raw)) : null) || byNick.get(raw) || null;
    const id = found ? found.id : pid(raw);
    const p = found || {};
    const own = teams.find(t => membersOf(t).includes(id));

    // 该选手出场的每场比赛：[比赛, 队伍序号, 选手行]
    // 队伍序号取自比赛记录本身，换队后旧比赛仍然归在当时那支队名下
    const mine = sorted.flatMap(m => {
      let i = m.detail?.findIndex(rows => rows.some(r => pid(r[0]) === id)) ?? -1;
      if (i < 0) i = (m.lineups || []).findIndex(list => Array.isArray(list) && list.map(pid).includes(id));
      if (i < 0 && own) i = sideAt(m, own.id);
      if (i < 0) return [];
      return [[m, i, m.detail?.[i]?.find(r => pid(r[0]) === id)]];
    });

    if (!own && !p.id && !mine.length) {
      app.innerHTML = '<p>找不到该选手。<a href="players.html">返回选手列表</a></p>';
      return;
    }

    const played = mine.filter(x => x[2] && x[0].status !== 'upcoming');
    const sum = j => played.reduce((a, x) => a + x[2][j], 0);
    const avg = j => played.length ? (sum(j) / played.length).toFixed(1) : '–';

    // 总评分：每场评分按出场回合数加权
    const counted = played.filter(x => rounds(x[0]));
    const weight = counted.reduce((a, x) => a + rounds(x[0]), 0);
    const rating = weight
      ? (counted.reduce((a, [m, , row]) => a + rate(row, rounds(m), m.detail) * rounds(m), 0) / weight).toFixed(2)
      : '–';

    const age = p.birthDate ? Math.floor((Date.now() - new Date(p.birthDate)) / 31557600000) : null;
    const code = /^[a-z]{2}$/i.test(p.country) ? p.country.toLowerCase() : '';
    const line = (k, v) => `<div class="line"><b>${k}</b><span>${esc(v)}</span></div>`;
    const nick = nickOf(id);

    // 全体选手的每回合数据与 Rating，用来在轴上标出平均值位置
    const totals = {};
    history.filter(m => m.status !== 'upcoming').forEach(m => {
      const r = rounds(m);
      if (!r) return;
      m.detail?.forEach(rows => rows.forEach(row => {
        const id = pid(row[0]);
        const s = totals[id] ||= { k: 0, d: 0, a: 0, rounds: 0, rated: 0 };
        s.k += row[1]; s.d += row[2]; s.a += row[3]; s.rounds += r;
        s.rated += +rate(row, r, m.detail) * r;
      }));
    });
    const totalIds = Object.keys(totals).filter(id => totals[id].rounds);
    const meanOf = pick => totalIds.length
      ? totalIds.reduce((n, id) => n + pick(totals[id]), 0) / totalIds.length
      : null;
    const avgDpr = meanOf(s => s.d / s.rounds);
    const avgKpr = meanOf(s => s.k / s.rounds);
    const avgApr = meanOf(s => s.a / s.rounds);
    const avgRating = meanOf(s => s.rated / s.rounds);
    const avgKd = meanOf(s => s.d ? s.k / s.d : s.k);

    // 每回合数据：DPR / KPR / APR，与总 Rating 一起做成评分面板
    const per = j => weight ? counted.reduce((a, x) => a + x[2][j], 0) / weight : null;
    const kpr = per(1), dpr = per(2), apr = per(3);
    const kdVal = played.length ? sum(1) / Math.max(sum(2), 1) : null;
    // 等级不写死阈值，而是拿选手的值和全体平均值比：±5% 以内算「良」
    const gradeOf = (v, avg, lower = false) => {
      if (avg == null || !isFinite(avg) || avg === 0) return ['良', 'okay'];
      const ratio = v / avg;
      const good = lower ? ratio <= 0.95 : ratio >= 1.05;
      const okay = lower ? ratio <= 1.05 : ratio >= 0.95;
      return good ? ['优', 'good'] : okay ? ['良', 'okay'] : ['差', 'poor'];
    };
    const metric = (label, v, max, average, lower) => {
      const avgMark = average == null ? ''
        : `<i class="avg-mark" style="--avg:${Math.max(0, Math.min(100, average / max * 100)).toFixed(1)}%" title="平均 ${average.toFixed(2)}"></i>`;
      const avgText = average == null ? '' : `<em class="avg-text">平均 ${average.toFixed(2)}</em>`;
      if (v == null) return `<div class="metric"><b>–</b><span>${label}</span><div class="bar">${avgMark}</div><small>–</small>${avgText}</div>`;
      const [tag, cls] = gradeOf(v, average, lower);
      const pct = Math.max(0, Math.min(100, v / max * 100));
      return `<div class="metric ${cls}"><b>${v.toFixed(2)}</b><span>${label}</span><div class="bar" style="--v:${pct.toFixed(1)}%">${avgMark}</div><small>${tag}</small>${avgText}</div>`;
    };
    const ratingNum = rating === '–' ? null : +rating;
    const [rTag, rCls] = ratingNum == null || avgRating == null ? ['–', ''] : gradeOf(ratingNum, avgRating);
    const arc = ratingNum == null ? 0 : Math.max(0, Math.min(1, ratingNum / 2));
    const C = Math.PI * 100;
    // 平均值在 Rating 弧上的位置
    const avgArc = avgRating == null ? '' : (() => {
      const p = Math.max(0, Math.min(1, avgRating / 2));
      const x = 120 - 100 * Math.cos(Math.PI * p), y = 120 - 100 * Math.sin(Math.PI * p);
      return `<circle class="gauge-avg" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"><title>平均 ${avgRating.toFixed(2)}</title></circle>`;
    })();
    const ratingPanel = `<section class="panel rating-panel">
      <label class="avg-toggle"><input type="checkbox" class="avg-check">显示平均值</label>
      <div class="rating-gauge">
        <svg viewBox="0 0 240 136" aria-hidden="true">
          <path class="gauge-track" d="M 20 120 A 100 100 0 0 1 220 120"/>
          <path class="gauge-fill ${rCls}" d="M 20 120 A 100 100 0 0 1 220 120" stroke-dasharray="${(C * arc).toFixed(1)} ${C.toFixed(1)}"/>
          ${avgArc}
        </svg>
        <div class="gauge-value"><small>RATING</small><b>${ratingNum == null ? '–' : ratingNum.toFixed(2)}</b><span class="${rCls}">${rTag}</span></div>
      </div>
      <div class="rating-metrics">
        ${metric('DPR', dpr, 1, avgDpr, true)}
        ${metric('KPR', kpr, 1, avgKpr)}
        ${metric('APR', apr, 0.5, avgApr)}
        ${metric('K/D', kdVal, 2, avgKd)}
      </div>
    </section>`;

    const matches = mine.map(([m, i, row]) => {
      const played = m.status === 'upcoming' ? when(m.time) : m.scores[i] + ' : ' + m.scores[1 - i];
      return `<a class="vs ${m.status === 'finished' ? (m.scores[i] > m.scores[1 - i] ? 'w' : 'l') : ''}" href="match.html?id=${m.id}">
      <span><b>对阵 ${esc(sideRef(m, 1 - i).name)}</b><br><small class="muted">${esc(tour(m.tournamentId))}${row ? ' · ' + esc(nameOf(row)) : ''}</small></span>
      <b>${played}</b></a>`;
    }).join('') || '<p class="muted">暂无比赛。</p>';

    // 荣誉按当时所在的队伍认定：换队后旧队赢下的冠军仍然算这名选手的
    const won = tournaments.filter(t => mine.some(([m, i]) => m.tournamentId === t.id && sideId(m, i) === t.winningTeam));

    // 所属战队只认启用中的队伍名册；不在任何现役队伍就是暂无战队
    const teamName = own?.name || '暂无战队';

    // Rating 走势图：每场一个点，按时间先后连线
    const chartPoints = played
      .filter(x => rounds(x[0]))
      .map(([m, , row]) => ({ t: new Date(m.time), v: +rate(row, rounds(m), m.detail) }))
      .sort((a, b) => a.t - b.t);
    const chartPanel = (() => {
      if (!chartPoints.length) return '';
      const W = 720, H = 240, L = 44, R = 12, T = 14, B = 30;
      const xs = chartPoints.map(p => p.t.getTime());
      const x0 = Math.min(...xs), x1 = Math.max(...xs);
      const vs = chartPoints.map(p => p.v);
      let lo = Math.floor((Math.min(...vs) - 0.06) * 10) / 10;
      let hi = Math.ceil((Math.max(...vs) + 0.06) * 10) / 10;
      if (hi - lo < 0.2) { hi = +(hi + 0.1).toFixed(1); lo = +(lo - 0.1).toFixed(1); }
      const X = t => L + (x1 === x0 ? 0.5 : (t - x0) / (x1 - x0)) * (W - L - R);
      const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
      const levels = 4;
      let grid = '';
      for (let i = 0; i <= levels; i++) {
        const v = lo + (hi - lo) * i / levels;
        const y = Y(v);
        grid += `<line x1="${L}" y1="${y.toFixed(1)}" x2="${W - R}" y2="${y.toFixed(1)}"/>`
          + `<text x="${L - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end">${v.toFixed(2)}</text>`;
      }
      const pts = chartPoints.map(p => `${X(p.t.getTime()).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
      const dots = chartPoints.map(p => `<circle cx="${X(p.t.getTime()).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.4"/>`).join('');
      const step = Math.max(1, Math.ceil(chartPoints.length / 6));
      let labels = '';
      chartPoints.forEach((p, i) => {
        if (i % step === 0 || i === chartPoints.length - 1) {
          labels += `<text x="${X(p.t.getTime()).toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.t.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</text>`;
        }
      });
      return `<section class="panel rating-chart">
        <div class="chart-title">Rating 走势</div>
        <div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rating 走势">
          <g class="chart-grid">${grid}</g>
          <polyline points="${pts}" fill="none" stroke="#7d8b9a" stroke-width="2"/>
          <g class="chart-dots">${dots}</g>
          <g class="chart-labels">${labels}</g>
        </svg></div>
      </section>`;
    })();

    app.innerHTML = `<section class="panel profile">${badge(id)}
      <div><h1>${esc(nick)} ${code ? `<img class="flag" src="https://flagcdn.com/w40/${code}.png" alt="${code.toUpperCase()}">` : ''}</h1><p class="muted">${esc(p.name || '')}</p>
      ${age != null ? line('年龄', age == null || isNaN(age) ? '–' : age + ' 岁') : ""}${line('所属战队', teamName)}</div></section>
      <div class="tabs">${['资料', '比赛', '荣誉'].map((t, i) => `<button data-t="${i}" aria-pressed="${!i}">${t}</button>`).join('')}</div>
      <div data-v="0" class="grid">${ratingPanel}${chartPanel}<section><h2>${esc(nick)} 的数据</h2><div class="panel">${line('Rating', rating)}${line('出场场次', played.length)}
        ${line('场均击杀', avg(1))}${line('场均死亡', avg(2))}${line('场均助攻', avg(3))}${line('K/D', played.length ? (sum(1) / Math.max(sum(2), 1)).toFixed(2) : '–')}</div></section>
        <section><h2>近期比赛</h2>${matches}</section></div>
      <div data-v="1" hidden>${matches}</div>
      <div data-v="2" class="panel" hidden>${won.map(t => `<p>🏆 ${esc(t.name)}</p>`).join('') || '<p class="muted">暂无荣誉。</p>'}</div>`;

    const avgCheck = app.querySelector('.avg-check');
    if (avgCheck) avgCheck.onchange = e => {
      const panel = app.querySelector('.rating-panel');
      if (panel) panel.classList.toggle('show-avg', e.target.checked);
    };

    app.querySelector('.tabs').onclick = e => {
      const t = e.target.dataset.t;
      if (!t) return;
      app.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
      app.querySelectorAll('[data-v]').forEach(v => v.hidden = v.dataset.v !== t);
    };
  } else if (new URLSearchParams(location.search).get('view') !== 'stats') {
    const ids = [...new Set([...profiles.map(p => p.id), ...teams.flatMap(membersOf)])]
      .sort((a, b) => nickOf(a).localeCompare(nickOf(b)));
    const regions = new Intl.DisplayNames(['zh-Hans'], { type: 'region' });

    const card = id => {
      const p = byId.get(id) || {};
      const code = /^[a-z]{2}$/i.test(p.country) ? p.country.toUpperCase() : '';
      return `<a class="card" href="${link(id)}"><div><h2>${esc(nickOf(id))}</h2><p>${esc(p.name || '')}</p><p>${code ? `<img class="flag" src="https://flagcdn.com/w40/${code.toLowerCase()}.png" alt=""> ${esc(regions.of(code))}` : ''}</p></div>
        ${badge(id)}</a>`;
    };

    app.innerHTML = '<h1>选手</h1><p><a href="players.html?view=stats">查看数据表</a></p><input type="search" placeholder="搜索选手" aria-label="搜索选手"><div class="cards"></div>';

    const box = app.querySelector('.cards');
    const draw = q => {
      box.innerHTML = ids
        .filter(id => (nickOf(id) + ' ' + (byId.get(id)?.name || '')).toLowerCase().includes(q))
        .map(card).join('') || '<p>没有匹配的选手。</p>';
    };

    app.querySelector('input').oninput = e => draw(e.target.value.trim().toLowerCase());
    draw('');
  } else {
    const players = {};
    const blank = (id, teamName, teamId) => ({ id, name: nickOf(id), team: teamName, teamId, v: [0, 0, 0], games: 0, rated: 0, weight: 0 });
    const roster = id => teams.find(t => membersOf(t).includes(id));
    // 已禁用的队伍不出现在选手数据表的战队列里
    const teamLabel = p => {
      const t = teams.find(x => x.id === p.teamId);
      return t && !isEnabled(t) ? '–' : p.team;
    };
    teams.forEach(t => membersOf(t).forEach(id => players[id] = blank(id, t.name, t.id)));

    // 按时间正序遍历，选手换队后表里显示的是最近一次出场所属的队伍
    // 未开赛的比赛没有数据，不参与统计
    [...history]
      .filter(m => m.status !== 'upcoming')
      .sort((a, b) => new Date(a.time) - new Date(b.time))
      .forEach(m => {
        const r = rounds(m);
        // 评分是全场统一的，每行只算一次，再按该场回合数加权
        const rates = new Map(r ? (m.detail?.flat() || []).map(row => [row, +rate(row, r, m.detail)]) : []);
        m.detail?.forEach((rows, i) => {
          const current = sideRef(m, i).name;
          const currentId = sideId(m, i);
          rows.forEach(row => {
            const id = pid(row[0]);
            const p = players[id] ||= blank(id, roster(id)?.name || current, roster(id)?.id ?? currentId);
            if (!roster(id)) {
              p.team = current;
              p.teamId = currentId;
            }
            p.games++;
            row.slice(1, 4).forEach((x, j) => p.v[j] += x);
            if (r) {
              p.rated += rates.get(row) * r;
              p.weight += r;
            }
          });
        });
      });

    const cols = ['场次', ...STATS, 'K/D', 'Rating'];
    const vals = p => [
      p.games,
      ...p.v,
      +(p.v[0] / Math.max(p.v[1], 1)).toFixed(2),
      p.weight ? (p.rated / p.weight).toFixed(2) : '–',
    ];
    let sort = 1, query = '';

    app.innerHTML = '<h1>选手数据</h1><p><a href="players.html">查看选手卡片</a></p><input type="search" placeholder="搜索选手或战队" aria-label="搜索选手或战队"><div class="panel"></div>';

    const box = app.querySelector('.panel');
    const draw = () => {
      const list = Object.values(players)
        .filter(p => (p.name + p.team).toLowerCase().includes(query))
        .sort((a, b) => (parseFloat(vals(b)[sort]) || 0) - (parseFloat(vals(a)[sort]) || 0));
      box.innerHTML = `<table><tr><th>选手</th><th>战队</th>${cols.map((c, i) => `<th><button data-i="${i}">${c}${i === sort ? ' ▼' : ''}</button></th>`).join('')}</tr>
        ${list.map(p => `<tr><td><a href="${link(p.id)}">${esc(p.name)}</a></td><td>${esc(teamLabel(p))}</td>${vals(p).map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>${list.length ? '' : '<p>没有匹配的选手。</p>'}`;
    };

    app.querySelector('input').oninput = e => {
      query = e.target.value.trim().toLowerCase();
      draw();
    };
    box.onclick = e => {
      if (e.target.dataset.i) {
        sort = +e.target.dataset.i;
        draw();
      }
    };
    draw();
  }
}

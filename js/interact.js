// Walk up to people and shops and press E: talk, ask the way, buy food and goods with copper cash, sit, stay the night.
const pick = (a, r = Math.random()) => a[Math.floor(r * a.length) % a.length];
const DIRS = ['东', '东南', '南', '西南', '西', '西北', '北', '东北'];
// world: +x east, +z south
const dirWord = (dx, dz) => DIRS[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8];
const LANDMARKS = [
  { n: '城门', x: -257, z: 8, d: '出了城门便是城外的街市' }, { n: '虹桥', x: 2.7, z: -24, d: '虹桥底下船来船往，最是热闹' }, { n: '孙羊正店', x: -306, z: -17, d: '城里头一等的大酒楼' },
  { n: '十千脚店', x: -45, z: 19, d: '桥头那家脚店的酒也不差' }, { n: '赵太丞家', x: -376, z: -14, d: '看病抓药就去那儿' }, { n: '汴河码头', x: 140, z: -20, d: '卸粮的船都泊在那边' },
];

function greet(h) {
  if (h < 5) return pick(['这般时辰了，客官还不歇息？', '夜深了，路上当心。']);
  if (h < 8) return pick(['起得早啊。', '客官早。', '天刚亮，城门才开。']);
  if (h < 11) return pick(['客官好。', '今儿天气好，出来走走？', '清明时节，城里城外都是人。']);
  if (h < 13.5) return pick(['晌午了，吃过饭没有？', '日头正好。']);
  if (h < 17) return pick(['客官好。', '午后了，人还多着呢。']);
  if (h < 19) return pick(['天要黑了，客官早些找个落脚处。', '日头偏西了。']);
  return pick(['这么晚了还在外头走？', '夜市还开着呢，去逛逛？', '天黑路滑，提个灯笼好走些。']);
}

const ROLE_LINES = {
  laborer: ['借过借过，担子重得很！', '今儿船到得多，搬一天也搬不完。', '一天下来挣个百十文，够一家吃饭就成。', '虹桥那边又有船要过桥，好些人在喊呢。'],
  porter: ['这一担粮食要送到城里米铺去。', '脚夫的活计，靠的就是一副肩膀。', '前头路窄，客官让一让。'],
  boat: ['客官，要搭船么？往东水门去，十文钱。', '这船从江南来，一路运粮进京。', '水急，过虹桥得放倒桅杆，不然要撞上。'],
  scholar: ['清明出城扫墓踏青，正是好时候。', '“清明时节雨纷纷”，今年倒是晴天。', '汴京城里，百万人家，天下货物都往这里聚。', '在下进京赶考，暂住城中客店。'],
  merchant: ['小本生意，一年到头奔波。', '江南的丝绸、川中的药材，都要经汴河进京。', '城里的铺子租钱贵得很。'],
  elder: ['老汉在这汴河边住了一辈子了。', '早年间河上船没这么多。', '清明要插柳戴柳，图个吉利。'],
  woman: ['官人可是外乡来的？', '去孙羊店买点果子，家里来客人了。', '今儿出城上坟，顺路逛逛街市。'],
  child: ['看杂耍去咯！', '我娘叫我去买炊饼。', '你的衣裳真好看。'],
  watch: ['天干物燥，小心火烛！', '更夫巡夜，客官早些回去。', '三更了，夜市也该散了。'],
  rider: ['赶了一天路，总算到汴京了。', '这驴是赁来的，一程几十文。'],
  tavern: ['客官里面请！楼上雅座，新酒刚开坛。', '本店的羊肉，城里有名。', '要几角酒？'],
  vendor: ['新出炉的，热乎着呢！', '客官看看，便宜卖了。', '尝一个？不好吃不要钱。'],
  tracker: ['嘿哟——嘿哟——', '这船逆水，得拉到码头。'],
};
const STALL_GOODS = [
  [['炊饼', 3], ['羊肉包子', 6], ['胡饼', 4]], [['鲜果一兜', 8], ['枣儿', 5]], [['香饮子', 6], ['甘豆汤', 4]], [['煎鱼', 10], ['糍糕', 4]],
  [['糖果子', 5], ['麻团', 3]], [['草鞋', 15], ['竹篮', 20]], [['灯笼', 25], ['蜡烛', 10]], [['纸钱', 8], ['柳枝', 2]],
];
const SHOPS = {
  tavern: { who: '酒保', items: [['新酒一角', 60], ['羊肉一盘', 80], ['下酒菜', 30], ['茶饭', 20]], sit: true },
  jiaodian: { who: '酒保', items: [['酒一角', 30], ['小菜', 15], ['面一碗', 12]], sit: true },
  tea: { who: '茶博士', items: [['茶汤', 5], ['点心', 8], ['香饮子', 6]], sit: true },
  incense: { who: '香铺掌柜', items: [['檀香一两', 120], ['沉香一两', 300], ['线香一束', 20]] },
  medicine: { who: '大夫', items: [['把脉问诊', 50], ['伤风药三帖', 40], ['安神丸', 60]] },
  silk: { who: '帛铺掌柜', items: [['生绢一匹', 900], ['细罗一匹', 2200], ['手帕', 30]] },
  inn: { who: '店家', items: [['茶饭', 20]], inn: true },
  pawn: { who: '朝奉', items: [], pawn: true },
  wheel: { who: '车匠', items: [['修车轮', 80]] },
  shop: { who: '掌柜', items: [['杂货', 10], ['蜡烛', 10], ['竹扇', 25]] },
};
function shopKind(b, signText) {
  const t = (b.name || '') + (b.signs || []).map((s) => signText[s.id] || '').join('');
  if (/正店/.test(t)) return 'tavern'; if (/脚店|曹三郎|香醪|新酒|酒/.test(t)) return 'jiaodian'; if (/茶|饮子/.test(t)) return 'tea';
  if (/沉檀|拣香/.test(t)) return 'incense'; if (/太丞|应症/.test(t)) return 'medicine'; if (/匹帛/.test(t)) return 'silk'; if (/员外/.test(t)) return 'inn'; if (/^解$|解/.test(t)) return 'pawn';
  if (b.wheels) return 'wheel'; if (b.tables > 0) return b.type === 'shed' ? 'tea' : 'jiaodian'; return 'shop';
}

export class Interact {
  constructor({ world, ui, DN, signText, isActive }) {
    this.isActive = isActive || (() => true); this.W = world; this.DN = DN; this.signText = signText || {};
    this.el = { prompt: document.getElementById('prompt'), talk: document.getElementById('talk'), purse: document.getElementById('purse'), toast: document.getElementById('toast') };
    this.el.who = this.el.talk.querySelector('.who'); this.el.say = this.el.talk.querySelector('.say'); this.el.opts = this.el.talk.querySelector('.opts');
    this.coins = 300; this.bag = new Map(); this.target = null; this.open = false; this.t = 0; this.jade = true;
    // shop fronts
    this.shops = [];
    for (const b of world.plan.buildings) {
      if (!((b.signs && b.signs.length) || b.name || b.tables > 0 || b.wheels) || b.front === 'wall' || b.front === 'door') continue;
      const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); const lz = b.d / 2 + 1.2;
      this.shops.push({ b, x: b.x + lz * s, z: b.z + lz * c, kind: shopKind(b, this.signText), name: b.name || (b.signs && b.signs[0] && this.signText[b.signs[0].id]) || '' });
    }
    this.stalls = (world.plan.stalls || []).map((st, i) => ({ x: st.x, z: st.z, goods: STALL_GOODS[i % STALL_GOODS.length], night: st.night }));
    addEventListener('keydown', (e) => this.key(e));
    this.el.prompt.addEventListener('click', (e) => { e.stopPropagation(); if (this.target && !this.open) this.start(this.target); });
    this.renderPurse();
  }
  get player() { return this.W.player; }
  // ------------------------------------------------------------ targeting
  update(dt) {
    const P = this.player; if (!P || !this.isActive()) { this.el.prompt.hidden = true; return; }
    if (this.open) { if (this.npc && this.npc.on !== false) this.npc.talkT = 1.0; if (this.sitting && P.moved) this.stand(); return; }
    if (this.sitting && !P.sitting) this.sitting = false;
    this.t -= dt; if (this.t > 0) return; this.t = 0.15;
    const px = P.pos.x, pz = P.pos.z; const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    let best = null, bs = 1e9;
    const consider = (o, x, z, range, label) => { const dx = x - px, dz = z - pz; const d = Math.hypot(dx, dz); if (d > range) return; const f = d < 0.8 ? 1 : (dx * fx + dz * fz) / d; if (f < 0.35) return; const s = d * (1.6 - f); if (s < bs) { bs = s; best = { ...o, label }; } };
    for (const a of this.W.crowd.agents) {
      if (a.on === false || a.x == null || !a.tpl && !['man', 'laborer', 'scholar', 'porter', 'hat', 'woman'].includes(a.type)) continue;
      if (Math.abs(a.x - px) > 3 || Math.abs(a.z - pz) > 3) continue; const ay = a.mode === 'boat' ? a._y : null; if (ay != null && Math.abs(ay - P.pos.y) > 2.5) continue;
      consider({ type: 'npc', a }, a.x, a.z, 2.6, '交谈');
    }
    for (const s of this.shops) consider({ type: 'shop', s }, s.x, s.z, 4.2, s.name ? `进「${s.name}」` : '进店看看');
    for (const st of this.stalls) consider({ type: 'stall', st }, st.x, st.z, 2.4, '看看货摊');
    this.target = best;
    const pr = this.el.prompt;
    if (best) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd>${best.label}`; } else pr.hidden = true;
  }
  key(e) {
    if (!this.isActive() || !this.player) return;
    if (this.open) {
      if (e.code === 'Escape' || e.code === 'KeyE') { e.preventDefault(); this.close(); return; }
      const n = parseInt(e.key, 10); if (n >= 1 && n <= 9) { const b = this.el.opts.querySelectorAll('button')[n - 1]; if (b && !b.disabled) { e.preventDefault(); b.click(); } }
      return;
    }
    if (e.code === 'KeyE' && this.target) { e.preventDefault(); this.start(this.target); }
  }
  // ------------------------------------------------------------ dialogue
  show(who, say, opts) {
    this.open = true; this.el.prompt.hidden = true; this.el.talk.hidden = false; this.el.who.textContent = who; this.el.say.textContent = say;
    this.el.opts.textContent = '';
    opts.forEach(([label, fn, disabled], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `${i + 1}. ${label}`; b.disabled = !!disabled; b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); }); this.el.opts.appendChild(b); });
    if (document.pointerLockElement) document.exitPointerLock();
    this.player.enabled = false;
  }
  close() { this.open = false; this.el.talk.hidden = true; if (this.npc) { this.npc.talkT = 0.6; this.npc = null; } if (!this.sitting) this.player.enabled = true; }
  toast(msg) { const t = this.el.toast; t.textContent = msg; t.classList.add('show'); clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 2200); }
  renderPurse() { this.el.purse.querySelector('.c').textContent = this.coins; this.el.purse.querySelector('.bag').textContent = [...this.bag].map(([k, v]) => (v > 1 ? `${k}×${v}` : k)).join(' · '); }
  buy(name, price, eat) {
    if (this.coins < price) { this.toast('钱不够了'); return false; }
    this.coins -= price; if (!eat) this.bag.set(name, (this.bag.get(name) || 0) + 1); this.renderPurse(); this.toast(eat ? `${name}，${price} 文` : `买了${name}，${price} 文`); return true;
  }
  roleOf(a) {
    if (a.kind === 'watch') return 'watch'; if (a.mode === 'boat') return 'boat'; if (a.mode === 'tow') return 'tracker'; if (a.mode === 'ride') return 'rider';
    const bt = (a.tpl || '').replace(/^rb/, '').toLowerCase(); if (bt === 'child') return 'child'; if (a.type === 'woman') return 'woman'; if (bt === 'elder') return 'elder'; if (bt === 'merchant') return 'merchant';
    if (a.type === 'scholar') return 'scholar'; if (a.type === 'porter') return 'porter'; if (a.type === 'laborer') return 'laborer';
    if (a.kind === 'eat') return 'tavern'; if (a.mode === 'static' && (a.kind === 'market' || a.kind === 'night')) return 'vendor';
    return pick(['merchant', 'laborer', 'scholar']);
  }
  start(t) {
    const h = this.DN.hours;
    if (t.type === 'npc') {
      const a = t.a; this.npc = a; a.talkT = 1; const role = this.roleOf(a);
      if (a.bow && a.mode !== 'boat' && a.mode !== 'ride' && a.clip !== 'sit') { a.gesture = a.bow; a.gestureT = Math.min(3.2, (this.W.crowd.P && this.W.crowd.P.motion && this.W.crowd.P.motion.seconds[a.bow]) || 3); } // greets with a bow
      const who = { watch: '更夫', boat: '船家', tracker: '纤夫', rider: '行客', child: '小童', woman: '妇人', elder: '老汉', merchant: '客商', scholar: '士人', porter: '脚夫', laborer: '力夫', tavern: '酒保', vendor: '小贩' }[role] || '路人';
      const line = () => `${greet(h)}${pick(ROLE_LINES[role] || ROLE_LINES.merchant)}`;
      const opts = [['再聊两句', () => { this.el.say.textContent = pick(ROLE_LINES[role] || ROLE_LINES.merchant); }]];
      opts.push(['问路', () => this.askWay()]);
      if (role === 'vendor') { const st = this.nearStall(a); opts.push(['看看卖什么', () => this.stallMenu(st, who)]); }
      if (role === 'boat') opts.push(['搭船（十文）', () => { if (this.buy('船钱', 10, true)) this.el.say.textContent = '客官坐稳了。（船家撑篙，船在河心晃了晃）'; }]);
      opts.push(['告辞', () => this.close()]);
      this.show(who, line(), opts);
    } else if (t.type === 'shop') this.shopMenu(t.s);
    else if (t.type === 'stall') this.stallMenu(t.st, '小贩');
  }
  nearStall(a) { let best = this.stalls[0], bd = 1e9; for (const s of this.stalls) { const d = Math.hypot(s.x - a.x, s.z - a.z); if (d < bd) { bd = d; best = s; } } return best; }
  askWay() {
    const P = this.player.pos; const npc = this.npc; const opts = LANDMARKS.map((L) => [L.n, () => { const dx = L.x - P.x, dz = L.z - P.z; const d = Math.hypot(dx, dz); const li = d < 25 ? `${L.n}？就在跟前了。` : `${L.n}啊，往${dirWord(dx, dz)}走，${d < 120 ? '不远，' + Math.round(d / 1.6) + '步路' : '约莫' + (d / 576).toFixed(1).replace(/\.0$/, '') + '里地'}。${L.d}。`; this.el.say.textContent = li; if (npc && npc.guide) { npc.gesture = npc.guide; npc.gestureT = Math.min(3.5, (this.W.crowd.P && this.W.crowd.P.motion && this.W.crowd.P.motion.seconds[npc.guide]) || 3); } }]);
    opts.push(['谢过', () => this.close()]); this.show('问路', '客官要去哪儿？', opts);
  }
  stallMenu(st, who) {
    const h = this.DN.hours; if (!st) return;
    if ((h < 6 || h > 20) && !st.night) { this.show(who, '收摊了，明儿赶早吧。', [['好', () => this.close()]]); return; }
    const opts = st.goods.map(([n, p]) => [`${n}（${p} 文）`, () => { if (this.buy(n, p, /饮子|汤/.test(n))) this.el.say.textContent = pick(['拿好了您呐。', '慢走，下回再来。', '多谢照顾。']); }, this.coins < p]);
    opts.push(['不买了', () => this.close()]);
    this.show(who, pick(ROLE_LINES.vendor), opts);
  }
  shopMenu(s) {
    const K = SHOPS[s.kind] || SHOPS.shop; const h = this.DN.hours; const name = s.name ? `「${s.name}」` : '';
    const closed = s.kind === 'tavern' || s.kind === 'jiaodian' || s.kind === 'inn' ? h > 1 && h < 6 : h < 7 || h > 21;
    if (closed) { this.show(K.who, `${name}已经打烊了，${h < 6 ? '天亮再来吧' : '明儿请早'}。`, [['好', () => this.close()]]); return; }
    const say = s.kind === 'tavern' ? '客官里面请！楼上雅座，新酒刚开坛，羊肉是城里头一份。' : s.kind === 'tea' ? '客官喝碗茶歇歇脚？' : s.kind === 'medicine' ? '哪里不舒服？我给你把把脉。' : s.kind === 'silk' ? '上好的绢帛，江南新到的。' : s.kind === 'inn' ? '客官住店么？上房一宿一百文，管一顿早饭。' : s.kind === 'pawn' ? '有东西要典当？' : s.kind === 'incense' ? '上色沉檀，拣香都是好货。' : '客官要点什么？';
    const opts = K.items.map(([n, p]) => [`${n}（${p} 文）`, () => { if (this.buy(n, p, /酒|菜|茶|饭|面|汤|点心|饮子|羊肉|问诊|修车/.test(n))) this.el.say.textContent = s.kind === 'medicine' && /问诊/.test(n) ? '脉象平和，就是走路走多了，歇歇便好。' : pick(['好嘞！', '您慢用。', '多谢客官。']); }, this.coins < p]);
    if (K.sit) opts.push(['坐下歇脚', () => this.sit(false)], ['坐到天黑', () => this.sit(19.5)]);
    if (K.inn) opts.push(['住店（一百文），睡到天明', () => { if (this.coins < 100) { this.toast('钱不够了'); return; } this.coins -= 100; this.renderPurse(); this.sleep(); }, this.coins < 100]);
    if (K.pawn) { if (this.jade) opts.push(['当掉玉佩（得五百文）', () => { this.jade = false; this.coins += 500; this.renderPurse(); this.toast('当了玉佩，得钱五百文'); this.close(); }]); for (const [k] of this.bag) if (k !== '船钱') { opts.push([`当掉${k}`, () => { const v = this.bag.get(k); if (v > 1) this.bag.set(k, v - 1); else this.bag.delete(k); this.coins += 5; this.renderPurse(); this.toast(`当了${k}，得钱五文`); this.close(); }]); break; } }
    opts.push(['告辞', () => this.close()]);
    this.show(K.who, `${name ? name + '——' : ''}${say}`, opts);
  }
  sit(until) {
    const P = this.player; this.sitting = true; P.sitting = true; this.close(); P.enabled = true; P.moved = false;
    if (until != null) { const D = this.DN; const dh = (until - D.hours + 24) % 24; this.fade(() => { D.hours = until; }); this.toast(`歇了${Math.round(dh)}个时辰${dh > 2 ? '，天色已晚' : ''}`); }
    else this.toast('坐下歇脚（走动即起身）');
  }
  stand() { this.sitting = false; this.player.sitting = false; }
  sleep() { this.close(); this.fade(() => { this.DN.hours = 6.2; }); this.toast('一夜好眠，天亮了'); }
  fade(fn) { const m = document.getElementById('mist'); if (!m) { fn(); return; } m.classList.add('quick', 'on'); setTimeout(() => { fn(); setTimeout(() => m.classList.remove('on'), 350); setTimeout(() => m.classList.remove('quick'), 1200); }, 380); }
}

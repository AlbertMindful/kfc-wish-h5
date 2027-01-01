export const MAX_BUDGET_PULLS = 60;

export const FALLBACK_TRAVELER_NAMES = [
  '远方的旅行者',
  '初日的守望者',
  '星海的同行者',
  '未曾谋面的旅人',
  '提瓦特的过客'
];

export const HOST_FALLBACK_MESSAGES = [
  '2027 的第一束星光已为你送达，愿你在新一年的旅途中得偿所愿。',
  '岁首初日，在另一片星空下为你递上一发十连支援，愿好运常伴。',
  '旧岁已尽，把这份十连祝愿交给你——愿每一道金光都如期而至。',
  '素未谋面的同行者，愿这十枚星辉照亮你迈向 2027 的新旅程。',
  '新年伊始不必独行，收下这份支援，去点亮属于你的初日大吉签吧。'
];

const LEGACY_COPY_RE = /炸鸡|星期四|群里|群友|群主|请客|大餐|冰神|疯狂|炫耀/;

export function sanitizeBlessingMessage(msg, idx = 0) {
  const clean = String(msg || '').trim();
  if (!clean || LEGACY_COPY_RE.test(clean)) {
    return HOST_FALLBACK_MESSAGES[Math.abs(idx) % HOST_FALLBACK_MESSAGES.length];
  }
  return clean;
}

export function sanitizeHelperName(name, idx = 0) {
  const clean = String(name || '').trim();
  if (!clean || /群主|群友/.test(clean)) {
    return FALLBACK_TRAVELER_NAMES[Math.abs(idx) % FALLBACK_TRAVELER_NAMES.length];
  }
  return clean;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildFiveHelpers(rows, playerId) {
  const pool = (rows || []).map((r, i) => ({
    name: sanitizeHelperName(r.name, i),
    message: sanitizeBlessingMessage(r.message, i),
    isHost: false
  }));
  let seed = hashSeed(String(playerId || 'default'));
  for (let i = pool.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, 5);
  let fallbackIdx = 0;
  while (picked.length < 5) {
    picked.push({
      name: FALLBACK_TRAVELER_NAMES[fallbackIdx % FALLBACK_TRAVELER_NAMES.length],
      message: HOST_FALLBACK_MESSAGES[fallbackIdx % HOST_FALLBACK_MESSAGES.length],
      isHost: true
    });
    fallbackIdx += 1;
  }
  return picked;
}

const BLESSING_CACHE_TTL_MS = 60000;
let blessingCache = { ts: 0, rows: null };

export function invalidateBlessingCache() {
  blessingCache = { ts: 0, rows: null };
}

export async function getCachedBlessings(env) {
  const nowMs = Date.now();
  if (blessingCache.rows && (nowMs - blessingCache.ts) < BLESSING_CACHE_TTL_MS) {
    return blessingCache.rows;
  }
  const res = await env.DB.prepare(
    `SELECT player_id, player_name AS name, message FROM support_blessings ORDER BY created_at DESC LIMIT 40`
  ).all();
  const rows = res.results || [];
  blessingCache = { ts: nowMs, rows };
  return rows;
}

export const GOLD_ITEM = {
  id: 'gold_ny2027',
  rarity: 5,
  type: 'character',
  isCharacter: true,
  isNyPrize: true,
  name: '初日大吉签',
  shortName: '初日大吉签',
  title: '元旦限定 · 纪念五星道具',
  desc: '于 2027 岁首点亮的流金霄灯。灯火映雪，旧岁清零——愿你新的一年所念皆明朗，所行皆坦途，平安喜乐，万事胜意。',
  art: 'assets/gold_ny2027.png'
};

export const CHARACTER_5_POOL = {
  // 两位专属角色（绝不分配给其他人）
  raiden: {
    id: 'char_raiden',
    charKey: 'raiden',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '雷电将军',
    shortName: '雷电将军',
    element: 'electro',
    vision: 'electro',
    title: '一心净土 · 雷',
    desc: '“我命十方世界雷鸣平息，愿你新岁初日得享安宁。若今日得闲，便陪我在廊下玩两局歌牌吧——三彩团子已备好了，至于料理……咳，还是别让我进厨房了。”',
    winDesc: '“难得岁首这般清静。既然你记得我，这些相伴的光景便不会随旧年消散。新的一年，也请继续与我一同品尝甜点心，走过下一个『永恒』吧。”',
    iconType: 'char_electro',
    art: 'assets/gi/chars/raiden-shogun.webp',
    elementBg: 'assets/gi/bg/element-electro-bg.webp'
  },
  childe: {
    id: 'char_childe',
    charKey: 'childe',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '达达利亚',
    shortName: '达达利亚',
    element: 'hydro',
    vision: 'hydro',
    title: '公子 · 愚人众第十一席 · 水',
    desc: '“哟，伙伴！2027 新年快乐！外头雪光亮得跟老家一样，饭菜我亲手收拾了一桌子热腾腾的，快趁热吃——新的一年，无论如何都要好好活下去啊。”',
    winDesc: '“哈哈哈，新年第一天就这么痛快！冬妮娅和托克要是知道我今天和你一块儿过节，肯定也会高兴。吃饱了咱们出去活动一下，2027 继续并肩作战吧，伙伴！”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/tartaglia.webp',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  nahida: {
    id: 'char_nahida',
    charKey: 'nahida',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '纳西妲',
    shortName: '纳西妲',
    element: 'dendro',
    vision: 'dendro',
    title: '白草净华 · 草',
    desc: '“听见了吗？2027 的第一阵风正在轻声说『新年快乐哦』。枣椰蜜糖我只拿了一小块，罐子乖乖放远了——把旧年的疲惫都放下吧，我已经为你准备好甜甜的新年梦境啦。”',
    winDesc: '“以前我的梦里什么都有，唯独缺少来来往往的人，直到你成为我的『向导』。把闪闪发光的故事都收好吧，新的一年，也请继续牵着我的手往前走哦。”',
    iconType: 'char_dendro',
    art: 'assets/gi/chars/nahida.webp',
    elementBg: 'assets/gi/bg/element-dendro-bg.webp'
  },
  zhongli: {
    id: 'char_zhongli',
    charKey: 'zhongli',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '钟离',
    shortName: '钟离',
    element: 'geo',
    vision: 'geo',
    title: '尘世闲游 · 岩',
    desc: '“岁首寒深，找处暖和地方避避雪吧。长桌茶具已备好，文火慢炖的腌笃鲜也正出锅——新岁伊始，不必谈什么契约，只管坐下品茗闲谈便是。”',
    winDesc: '“旧岁更迭，人间灯火常新。契约无法丈量情谊的重量，但能与你这位『朋友』共迎新岁，已是难得美事。愿你在 2027 诸事顺遂，平安喜乐。”',
    iconType: 'char_geo',
    art: 'assets/gi/chars/zhongli.webp',
    elementBg: 'assets/gi/bg/element-geo-bg.webp'
  },
  kazuha: {
    id: 'char_kazuha',
    charKey: 'kazuha',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '枫原万叶',
    shortName: '枫原万叶',
    element: 'anemo',
    vision: 'anemo',
    title: '红叶逐荒波 · 风',
    desc: '“抬头见云，侧耳听风，壶中有酒，我心太平。岁首雪后格外安静，我刚烤好了鱼，也温了一壶清酒——不必急着赶路，今日且与故知共听新岁第一阵风吧。”',
    winDesc: '“方才风声轻快，便知你这里喜气盈门。人与人的『缘』不是那么容易断掉的东西，异乡有故知相伴迎新，便胜过世间无数风景。新年安康。”',
    iconType: 'char_anemo',
    art: 'assets/gi/chars/kaedehara-kazuha.webp',
    elementBg: 'assets/gi/bg/element-anemo-bg.webp'
  },
  hutao: {
    id: 'char_hutao',
    charKey: 'hutao',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '胡桃',
    shortName: '胡桃',
    element: 'pyro',
    vision: 'pyro',
    title: '雪霁梅香 · 火',
    desc: '“嘻嘻，旧年溜走喽，新年报到喽！水煮鱼配虾饺已经上桌，暖茶也沏好啦——早起身体好，今天可不许赖床。咱俩先吃饱喝足，再去红灯笼底下逛一圈！”',
    winDesc: '“新年伊始天朗气清，本堂主掐指一算——你今年必定诸事大吉！要是有谁敢在 2027 惹你不痛快，记得喊我，胡桃我定当全力以赴，绝不推辞！”',
    iconType: 'char_pyro',
    art: 'assets/gi/chars/hu-tao.webp',
    elementBg: 'assets/gi/bg/element-pyro-bg.webp'
  },
  ayaka: {
    id: 'char_ayaka',
    charKey: 'ayaka',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '神里绫华',
    shortName: '神里绫华',
    element: 'cryo',
    vision: 'cryo',
    title: '白鹭霜华 · 冰',
    desc: '“雪霁银妆素，新岁美景当前，我在茶室备好了热茶与偷偷做好的茶泡饭。稍微有点累了……在踏上新一年的旅途前，可以让我靠一下你的肩膀吗？一下就好。”',
    winDesc: '“像这样悠闲安稳、与你共度元旦的时光，如果再多一点就好了……我真贪心呀。愿新的一年里，我们还能一起去看更多异国的节日与风景。”',
    iconType: 'char_cryo',
    art: 'assets/gi/chars/kamisato-ayaka.webp',
    elementBg: 'assets/gi/bg/element-cryo-bg.webp'
  },
  yelan: {
    id: 'char_yelan',
    charKey: 'yelan',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '夜兰',
    shortName: '夜兰',
    element: 'hydro',
    vision: 'hydro',
    title: '兰生幽谷 · 水',
    desc: '“新年好啊，今天吃了点什么？……我就随口问问。岩上茶室的雅间替你留着，桌上有微辣不甜的点心和温好的牛奶。新的一年，偶尔也允许自己放松一会儿吧。”',
    winDesc: '“呵，看来新年的骰子和风向都偏心你这边呢。跟我相处不用警惕，我从来不算计自己认可的人——收好这份好运，2027 也请多多关照了。”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/yelan.webp',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  wanderer: {
    id: 'char_wanderer',
    charKey: 'wanderer',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '流浪者',
    shortName: '流浪者',
    element: 'anemo',
    vision: 'anemo',
    title: '久世浮倾 · 风',
    desc: '“呵，底下吵吵闹闹的有什么好看？把手给我——别紧张啊，只是带你去高处看看新年的第一道晴光而已。清苦热茶倒好了，你管好自己别饿着，谢来谢去的就免了。”',
    winDesc: '“无聊的一年总算翻篇了。既然说过要偿还你的恩情，新的一年我自然也不会随便消失。风大的话就站到我身后吧——这种小事，还不至于让我费心。”',
    iconType: 'char_anemo',
    art: 'assets/gi/chars/wanderer.webp',
    elementBg: 'assets/gi/bg/element-anemo-bg.webp'
  },
  xiao: {
    id: 'char_xiao',
    charKey: 'xiao',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '魈',
    shortName: '魈',
    element: 'anemo',
    vision: 'anemo',
    title: '护法夜叉 · 风',
    desc: '“凡人的节庆总是喧闹。不过……你若想看灯火，我便陪你在望舒客栈露台坐一会儿。这只梧桐树叶蝴蝶拿去吧，可以辟邪。你去安心迎新，我会在这里等你。”',
    winDesc: '“……杏仁豆腐的味道，像一场安稳的美梦。尘世的喜乐我虽不甚通晓，但见你眉间舒展，便知是好事。新的一年，只要唤我之名，我便一直都在。”',
    iconType: 'char_anemo',
    art: 'assets/gi/chars/xiao.webp',
    elementBg: 'assets/gi/bg/element-anemo-bg.webp'
  },
  venti: {
    id: 'char_venti',
    charKey: 'venti',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '温迪',
    shortName: '温迪',
    element: 'anemo',
    vision: 'anemo',
    title: '风色诗人 · 风',
    desc: '“欸嘿，新年快乐呀！苹果酒满上了，我还烤了只苹果蛋糕——虽然出炉时有点塌，但诚意十足！把你这一年的故事当稿费讲给我听吧，2027 的第一首歌，就叫『旅行者之风』！”',
    winDesc: '“以前我的愿望是游历整个世界，现在嘛，多了一条限定条件——那就是跟你一起。记叙者果然要和冒险者并肩迎新才完整呀，嘿嘿，趁雪还没化咱们去打雪仗吧！”',
    iconType: 'char_anemo',
    art: 'assets/gi/chars/venti.webp',
    elementBg: 'assets/gi/bg/element-anemo-bg.webp'
  },
  yaemiko: {
    id: 'char_yaemiko',
    charKey: 'yaemiko',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '八重神子',
    shortName: '八重神子',
    element: 'electro',
    vision: 'electro',
    title: '浮世笑百姿 · 雷',
    desc: '“岁首初日，不做些什么真是浪费。小家伙，热腾腾的狐狸乌冬已经端上来了，吃完随我一同去神社散散步吧——不许拒绝哦，权当为 2027 添个好彩头。”',
    winDesc: '“哎呀，看来连鸣神大社的大吉签都要让位了呢。你我共处之时，贵在互相观照。好了，收起宫司的客套话——祝你新的一年诸事顺遂，故事比去年更精彩，呵呵。”',
    iconType: 'char_electro',
    art: 'assets/gi/chars/yae-miko.webp',
    elementBg: 'assets/gi/bg/element-electro-bg.webp'
  },
  ganyu: {
    id: 'char_ganyu',
    charKey: 'ganyu',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '甘雨',
    shortName: '甘雨',
    element: 'cryo',
    vision: 'cryo',
    title: '循循守月 · 冰',
    desc: '“唔……谢谢你一直陪我说话。我试着做了清心花凉糕，还泡了清茶，虽然卖相有点青涩……安逸的新年氛围，我很喜欢。愿你今年每个梦都踏实而香甜。”',
    winDesc: '“欸、真的吗？看到你这么轻松开心，连我攒了一整年的公文疲惫都散去了呢。难得新年伊始，请允许自己安心歇一歇——2027 也请多多保重身体呀。”',
    iconType: 'char_cryo',
    art: 'assets/gi/chars/ganyu.webp',
    elementBg: 'assets/gi/bg/element-cryo-bg.webp'
  },
  alhaitham: {
    id: 'char_alhaitham',
    charKey: 'alhaitham',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '艾尔海森',
    shortName: '艾尔海森',
    element: 'dendro',
    vision: 'dendro',
    title: '诲韬诤言 · 草',
    desc: '“今天是假期，我不打算去广场凑热闹。如果你也不喜欢无意义的喧闹，就留在这里看书吧——咖啡和干食点心都在桌上，耳机我也摘下来了。”',
    winDesc: '“比起在元旦这一天倾注多余的热情，把 2027 的每一天都过得舒坦显然更实际。你这方面做得不错。新年快乐，明天照旧。”',
    iconType: 'char_dendro',
    art: 'assets/gi/chars/alhaitham.webp',
    elementBg: 'assets/gi/bg/element-dendro-bg.webp'
  },
  nilou: {
    id: 'char_nilou',
    charKey: 'nilou',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '妮露',
    shortName: '妮露',
    element: 'hydro',
    vision: 'hydro',
    title: '莲光落舞筵 · 水',
    desc: '“你看，窗外旋转的雪花像不像自然的精灵在跳舞？来，跟着我用右手画一个大大的圆，把去年的烦恼都放进去用力推出去——然后，让我为你跳一支 2027 的第一支舞吧！”',
    winDesc: '“那个……和你待在一起，总觉得心里暖洋洋的，像被照亮的绿洲一样。大巴扎的甜食已经备好啦，若还有想倾诉的心事，我很乐意一直当你的听众哦！”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/nilou.webp',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  yoimiya: {
    id: 'char_yoimiya',
    charKey: 'yoimiya',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '宵宫',
    shortName: '宵宫',
    element: 'pyro',
    vision: 'pyro',
    title: '琉焰华舞 · 火',
    desc: '“提问时间——！元旦怎么能少了烟花和甜团子呢？甜甜宝珠里的糖分你一半，跟你在一起，就算只是踩踩雪、聊聊天都怎么说不腻。准备好迎接 2027 的第一场烟花了吗！”',
    winDesc: '“烟花易逝，人情长存！我很想和你静静看完这场新年烟花，把今天的美景和你的心愿全记下来——放心，不是到此为止，我们的故事今年才更精彩呢！”',
    iconType: 'char_pyro',
    art: 'assets/gi/chars/yoimiya.webp',
    elementBg: 'assets/gi/bg/element-pyro-bg.webp'
  },
  eula: {
    id: 'char_eula',
    charKey: 'eula',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '优菈',
    shortName: '优菈',
    element: 'cryo',
    vision: 'cryo',
    title: '浪沫的旋舞 · 冰',
    desc: '“『愿柔风伴你，度过安详的一岁。』……旧贵族的问候里，难得有句中听的。冰镇番茄肉冻蛋卷和冰树莓薄荷酒我都备好了，去年没清算完的仇，就留到今年一起算吧。”',
    winDesc: '“哼，让我大老远陪你过元旦，这个仇我记下了。不过——在清算之前，2027 年你可要生龙活虎、平安无事才行，明白了吗？”',
    iconType: 'char_cryo',
    art: 'assets/gi/chars/eula.webp',
    elementBg: 'assets/gi/bg/element-cryo-bg.webp'
  },
  anastasya: {
    id: 'char_anastasya',
    charKey: 'anastasya',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '安娜丝塔夏',
    shortName: '安娜丝塔夏',
    element: 'cryo',
    vision: 'cryo',
    title: '霜冕昭苏 · 冰',
    desc: '“新年的第一场雪落下来了。在至冬，这种时候人们总是会聚在炉火旁取暖的……既然是你，叫我娜丝塔夏就好。浓咖啡还温着，今日破例替你也替自己加一匙糖吧。”',
    winDesc: '“既然风雪已经平息，旧年的纷扰便留在昨日吧。愿所有明亮澄澈的梦，都像柔软的雪一样落到你枕边——同行者，祝愿今年的你，比去年更幸福。”',
    iconType: 'char_cryo',
    art: 'assets/gi/chars/anastasya.webp',
    elementBg: 'assets/gi/bg/element-cryo-bg.webp'
  },
  danica: {
    id: 'char_danica',
    charKey: 'danica',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '达妮卡',
    shortName: '达妮卡',
    element: 'electro',
    vision: 'electro',
    title: '冬宫侍影 · 雷',
    desc: '“岁末的杂务已全部归置妥当。更衣室里备好了熨烫平整、清香如新的居家服，茶壶里的红茶也正合温度——即便没有女皇的旨意，新的一年，我也愿做那个在炉火旁为你添柴的人。”',
    winDesc: '“像这样安静地陪你迎来新岁，对我而言也是难得的放松。今日请不必为琐事费神，往后的风雪与路途，不会再是你一人独行。”',
    iconType: 'char_electro',
    art: 'assets/gi/chars/danica.webp?v=4',
    elementBg: 'assets/gi/bg/element-electro-bg.webp'
  },
  shenhe: {
    id: 'char_shenhe',
    charKey: 'shenhe',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '申鹤',
    shortName: '申鹤',
    element: 'cryo',
    vision: 'cryo',
    title: '孤辰茕怀 · 冰',
    desc: '“我将湖面冻成了明镜，好让新岁的晴云与人间灯火一同映在眼前。连心面刚出锅，清心茶也按你上次教的方子泡好了——放心歇息吧，我会一直替你守着。”',
    winDesc: '“我无意追求寿命的长度，却想与结缘之人相处得长久。你才是真正能锁住我的红绳——2027 年，无论欢喜还是烦恼，都请留在我身旁说给我听。”',
    iconType: 'char_cryo',
    art: 'assets/gi/chars/shenhe.webp',
    elementBg: 'assets/gi/bg/element-cryo-bg.webp'
  },
  furina: {
    id: 'char_furina',
    charKey: 'furina',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '芙宁娜',
    shortName: '芙宁娜',
    element: 'hydro',
    vision: 'hydro',
    title: '不休独舞 · 水',
    desc: '“咳，2027 的开场聚光灯可不能少了本大明星！今天的通心粉配什么酱我都挑好了，小蛋糕也切了双份——『我』的独舞早已落幕，新的一年，开场的就是『我们』的新故事啦！”',
    winDesc: '“跟你在一起时，我总能一直保持愉快的心情，真不可思议。呼……新年第一天不用起那么早也没关系吧？记得准时叫我起来吃蛋糕，可不许先溜哦！”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/furina.webp',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  keqing: {
    id: 'char_keqing',
    charKey: 'keqing',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '刻晴',
    shortName: '刻晴',
    element: 'electro',
    vision: 'electro',
    title: '霆霓快雨 · 雷',
    desc: '“新岁初启，去年的收尾清单我已经提前勾完了。难得工作告一段落，要不要陪我去璃月港逛逛？刚出锅的金丝虾球，吃一个就能把攒下的疲惫扫光。”',
    winDesc: '“不用和我太客气，有话直说才是我最欣赏你的地方。这盏雷元素小灯收好，需要光的时候就点亮它——2027 年，也请继续站在我身边，见证更好的明天吧。”',
    iconType: 'char_electro',
    art: 'assets/gi/chars/keqing.webp',
    elementBg: 'assets/gi/bg/element-electro-bg.webp'
  },
  columbina: {
    id: 'char_columbina',
    charKey: 'columbina',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '哥伦比娅',
    shortName: '哥伦比娅',
    element: 'hydro',
    vision: 'hydro',
    title: '月吟幽羽 · 水',
    desc: '“雪落下来的时候，世界好像悄悄安静了呢。你可以坐到我的摇椅上歇一会儿，我泡了温茶，还有带着麦香的面包……要是新年的夜晚睡不着，我轻声为你唱支歌，好不好？”',
    winDesc: '“我曾以为自己一直在流浪，月亮才是我的『家』。但现在，因为有你在，我的『家』变得更近、也更暖了。2027 年，我们一起去雪地里和月灵们玩吧。”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/columbina.webp?v=2',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  sandrone: {
    id: 'char_sandrone',
    charKey: 'sandrone',
    rarity: 5,
    type: 'character',
    isCharacter: true,
    name: '桑多涅',
    shortName: '桑多涅',
    element: 'geo',
    vision: 'geo',
    title: '机巧偶影 · 岩',
    desc: '“元旦也跑来找我？我这里可不是茶馆……算了，来都来了，让法洁欧端些热咖啡和我亲手烤的蛋糕出来。别误会，我只是讨厌大冷天看人在外头吹风罢了。”',
    winDesc: '“哼，勉强算是配得上今天这场新年茶会吧。你困了就先去歇着，我要趁安静再调校一会儿机关——我没有作息不规律！……新年快乐，啰嗦的家伙。”',
    iconType: 'char_geo',
    art: 'assets/gi/chars/sandrone.webp',
    elementBg: 'assets/gi/bg/element-geo-bg.webp'
  }
};

export const GENERAL_5_KEYS = [
  'nahida', 'zhongli', 'kazuha', 'hutao', 'ayaka', 'yelan',
  'wanderer', 'xiao', 'venti', 'yaemiko', 'ganyu', 'alhaitham',
  'nilou', 'yoimiya', 'eula', 'anastasya', 'danica', 'shenhe',
  'furina', 'keqing', 'columbina', 'sandrone'
];

export function getExclusiveKeyForPlayer(playerName) {
  const norm = String(playerName || '').trim().toLowerCase();
  if (norm === '酋长' || norm === '加冕' || norm === '相濡以沫') return 'raiden';
  if (norm === 'likailove' || norm === 'ining' || norm === 'eelisi') return 'childe';
  return null;
}

export const PURPLE_POOL = [
  { id: 'c4_barbara', rarity: 4, type: 'character', isCharacter: true, vision: 'hydro', name: '芭芭拉', shortName: '芭芭拉', art: 'assets/gi/chars4/barbara.webp' },
  { id: 'c4_noelle', rarity: 4, type: 'character', isCharacter: true, vision: 'geo', name: '诺艾尔', shortName: '诺艾尔', art: 'assets/gi/chars4/noelle.webp' },
  { id: 'c4_bennett', rarity: 4, type: 'character', isCharacter: true, vision: 'pyro', name: '班尼特', shortName: '班尼特', art: 'assets/gi/chars4/bennett.webp' },
  { id: 'c4_xingqiu', rarity: 4, type: 'character', isCharacter: true, vision: 'hydro', name: '行秋', shortName: '行秋', art: 'assets/gi/chars4/xingqiu.webp' },
  { id: 'c4_xiangling', rarity: 4, type: 'character', isCharacter: true, vision: 'pyro', name: '香菱', shortName: '香菱', art: 'assets/gi/chars4/xiangling.webp' },
  { id: 'c4_fischl', rarity: 4, type: 'character', isCharacter: true, vision: 'electro', name: '菲谢尔', shortName: '菲谢尔', art: 'assets/gi/chars4/fischl.webp' },
  { id: 'c4_sucrose', rarity: 4, type: 'character', isCharacter: true, vision: 'anemo', name: '砂糖', shortName: '砂糖', art: 'assets/gi/chars4/sucrose.webp' },
  { id: 'c4_layla', rarity: 4, type: 'character', isCharacter: true, vision: 'cryo', name: '莱依拉', shortName: '莱依拉', art: 'assets/gi/chars4/layla.webp' },
  { id: 'c4_shinobu', rarity: 4, type: 'character', isCharacter: true, vision: 'electro', name: '久岐忍', shortName: '久岐忍', art: 'assets/gi/chars4/kuki-shinobu.webp' },
  { id: 'c4_faruzan', rarity: 4, type: 'character', isCharacter: true, vision: 'anemo', name: '珐露珊', shortName: '珐露珊', art: 'assets/gi/chars4/faruzan.webp' },
  { id: 'c4_yaoyao', rarity: 4, type: 'character', isCharacter: true, vision: 'dendro', name: '瑶瑶', shortName: '瑶瑶', art: 'assets/gi/chars4/yaoyao.webp' },
  { id: 'c4_ningguang', rarity: 4, type: 'character', isCharacter: true, vision: 'geo', name: '凝光', shortName: '凝光', art: 'assets/gi/chars4/ningguang.webp' },
  { id: 'w4_fav_sword', rarity: 4, type: 'weapon', weaponType: 'sword', name: '西风剑', shortName: '西风剑', art: 'assets/gi/weapons/4star/favonius-sword.webp' },
  { id: 'w4_sac_sword', rarity: 4, type: 'weapon', weaponType: 'sword', name: '祭礼剑', shortName: '祭礼剑', art: 'assets/gi/weapons/4star/sacrificial-sword.webp' },
  { id: 'w4_fav_clay', rarity: 4, type: 'weapon', weaponType: 'claymore', name: '西风大剑', shortName: '西风大剑', art: 'assets/gi/weapons/4star/favonius-greatsword.webp' },
  { id: 'w4_sac_clay', rarity: 4, type: 'weapon', weaponType: 'claymore', name: '祭礼大剑', shortName: '祭礼大剑', art: 'assets/gi/weapons/4star/sacrificial-greatsword.webp' },
  { id: 'w4_fav_lance', rarity: 4, type: 'weapon', weaponType: 'polearm', name: '西风长枪', shortName: '西风长枪', art: 'assets/gi/weapons/4star/favonius-lance.webp' },
  { id: 'w4_drag_bane', rarity: 4, type: 'weapon', weaponType: 'polearm', name: '匣里灭辰', shortName: '匣里灭辰', art: 'assets/gi/weapons/4star/dragon_s-bane.webp' },
  { id: 'w4_fav_bow', rarity: 4, type: 'weapon', weaponType: 'bow', name: '西风猎弓', shortName: '西风猎弓', art: 'assets/gi/weapons/4star/favonius-warbow.webp' },
  { id: 'w4_stringless', rarity: 4, type: 'weapon', weaponType: 'bow', name: '绝弦', shortName: '绝弦', art: 'assets/gi/weapons/4star/the-stringless.webp' },
  { id: 'w4_widsith', rarity: 4, type: 'weapon', weaponType: 'catalyst', name: '流浪乐章', shortName: '流浪乐章', art: 'assets/gi/weapons/4star/the-widsith.webp' },
  { id: 'w4_sac_frag', rarity: 4, type: 'weapon', weaponType: 'catalyst', name: '祭礼残章', shortName: '祭礼残章', art: 'assets/gi/weapons/4star/sacrificial-fragments.webp' }
];

export const BLUE_POOL = [
  { id: 'w3_sharpshooter', rarity: 3, type: 'weapon', weaponType: 'bow', name: '神射手之誓', shortName: '神射手之誓', art: 'assets/gi/weapons/3star/sharpshooter_s-oath.webp' },
  { id: 'w3_raven', rarity: 3, type: 'weapon', weaponType: 'bow', name: '鸦羽弓', shortName: '鸦羽弓', art: 'assets/gi/weapons/3star/raven-bow.webp' },
  { id: 'w3_slingshot', rarity: 3, type: 'weapon', weaponType: 'bow', name: '弹弓', shortName: '弹弓', art: 'assets/gi/weapons/3star/slingshot.webp' },
  { id: 'w3_debate', rarity: 3, type: 'weapon', weaponType: 'claymore', name: '以理服人', shortName: '以理服人', art: 'assets/gi/weapons/3star/debate-club.webp' },
  { id: 'w3_blood', rarity: 3, type: 'weapon', weaponType: 'claymore', name: '沐浴龙血的剑', shortName: '沐浴龙血的剑', art: 'assets/gi/weapons/3star/bloodtained-greatsword.webp' },
  { id: 'w3_ferrous', rarity: 3, type: 'weapon', weaponType: 'claymore', name: '铁影阔剑', shortName: '铁影阔剑', art: 'assets/gi/weapons/3star/ferrous-shadow.webp' },
  { id: 'w3_cool_steel', rarity: 3, type: 'weapon', weaponType: 'sword', name: '冷刃', shortName: '冷刃', art: 'assets/gi/weapons/3star/cool-steel.webp' },
  { id: 'w3_harbinger', rarity: 3, type: 'weapon', weaponType: 'sword', name: '黎明神剑', shortName: '黎明神剑', art: 'assets/gi/weapons/3star/harbinger-of-dawn.webp' },
  { id: 'w3_skyrider', rarity: 3, type: 'weapon', weaponType: 'sword', name: '飞天御剑', shortName: '飞天御剑', art: 'assets/gi/weapons/3star/skyrider-sword.webp' },
  { id: 'w3_black_tassel', rarity: 3, type: 'weapon', weaponType: 'polearm', name: '黑缨枪', shortName: '黑缨枪', art: 'assets/gi/weapons/3star/black-tassel.webp' },
  { id: 'w3_thrilling', rarity: 3, type: 'weapon', weaponType: 'catalyst', name: '讨龙英杰谭', shortName: '讨龙英杰谭', art: 'assets/gi/weapons/3star/thrilling-tales-of-dragon-slayers.webp' },
  { id: 'w3_magic_guide', rarity: 3, type: 'weapon', weaponType: 'catalyst', name: '魔导绪论', shortName: '魔导绪论', art: 'assets/gi/weapons/3star/magic-guide.webp' },
  { id: 'w3_emerald', rarity: 3, type: 'weapon', weaponType: 'catalyst', name: '翡玉法球', shortName: '翡玉法球', art: 'assets/gi/weapons/3star/emerald-orb.webp' }
];

export function formatBeijingTime() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`;
}

export function genVerifyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `NY2027-${out}`;
}

const FACE_STEMS = new Set([
  'raiden-shogun', 'tartaglia', 'nahida', 'zhongli', 'kaedehara-kazuha', 'hu-tao',
  'kamisato-ayaka', 'yelan', 'wanderer', 'xiao', 'venti', 'yae-miko', 'ganyu',
  'alhaitham', 'nilou', 'yoimiya', 'eula', 'anastasya', 'danica', 'shenhe', 'furina', 'keqing', 'columbina', 'sandrone', 'barbara', 'noelle',
  'bennett', 'xingqiu', 'xiangling', 'fischl', 'sucrose', 'layla',
  'kuki-shinobu', 'faruzan', 'yaoyao', 'ningguang'
]);

const ITEM_CATALOG = (() => {
  const map = { [GOLD_ITEM.id]: GOLD_ITEM };
  for (const v of Object.values(CHARACTER_5_POOL)) map[v.id] = v;
  for (const v of PURPLE_POOL) map[v.id] = v;
  for (const v of BLUE_POOL) map[v.id] = v;
  return map;
})();

export function buildInventory(rows) {
  const inv = [];
  for (const r of rows || []) {
    const meta = ITEM_CATALOG[r.item_id];
    if (!meta) continue;
    const art = meta.art || '';
    const m = art.match(/\/([a-z0-9_-]+)\.webp(?:\?|$)/i);
    const stem = m ? m[1].toLowerCase() : '';
    const isChar = Boolean(meta.isCharacter || meta.type === 'character' || meta.id === 'gold_ny2027');
    const hasFace = isChar && FACE_STEMS.has(stem);
    inv.push({
      id: meta.id,
      charKey: meta.charKey || '',
      name: meta.name,
      shortName: meta.shortName || meta.name,
      rarity: meta.rarity,
      type: isChar ? 'character' : 'weapon',
      vision: meta.vision || meta.element || '',
      weaponType: meta.weaponType || '',
      art,
      face: hasFace ? `assets/gi/faces/${stem}.webp?v=4` : art,
      hasFace,
      elementBg: meta.elementBg || '',
      desc: meta.desc || '',
      winDesc: meta.winDesc || '',
      count: Number(r.cnt || 1),
      firstTime: r.first_time || ''
    });
  }
  inv.sort((a, b) => (b.rarity - a.rarity) || (b.count - a.count) || String(a.firstTime).localeCompare(String(b.firstTime)));
  return inv;
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

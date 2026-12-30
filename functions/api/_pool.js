export const MAX_BUDGET_PULLS = 60;

export const HOST_FALLBACK_MESSAGES = [
  '别放弃，群主给你送来一发十连支援，祝你下一发直接出金！',
  '群主再补一发十连支援，祝你欧气爆棚，冲就完了！',
  '群主亲自加码再送你一发十连，愿星光为你点亮！',
  '群主持续在线发力，这发十连必闪金光！',
  '再送你一发十连助威，愿欧气与好运常伴你左右！'
];

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildFiveHelpers(rows, playerId) {
  const pool = (rows || []).map((r) => ({
    name: r.name,
    message: r.message,
    isHost: false
  }));
  // Seeded shuffle per player so >5 donors randomly assigns 5 distinct helpers per player
  let seed = hashSeed(String(playerId || 'default'));
  for (let i = pool.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, 5);
  let hostIdx = 0;
  while (picked.length < 5) {
    picked.push({
      name: '群主',
      message: HOST_FALLBACK_MESSAGES[hostIdx % HOST_FALLBACK_MESSAGES.length],
      isHost: true
    });
    hostIdx += 1;
  }
  return picked;
}

export const GOLD_ITEM = {
  id: 'gold_kfc',
  rarity: 5,
  name: '¥50 疯狂星期四基金 · 群主请客券',
  shortName: '¥50疯狂星期四',
  desc: '群主亲自买单！凭核销码截图发群里直接找群主兑现 ¥50 疯狂星期四红包或代下单。',
  art: 'assets/gold_kfc.jpg'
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
    desc: '“不必为错过的星光耿耿于怀。稻妻的雷光常伴你身侧，若觉得遗憾，便随我一同喝杯团子牛奶吧。”',
    winDesc: '“难得的好光景，倒不必急着追究它能留存多久。既是值得欣喜的时刻，便好好收下吧——若顺路经过花见坂，不妨也替我带一份三彩团子。”',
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
    desc: '“怎么有点失落呀，伙伴？没等到想要的东西，心里空落落的也很正常。不过有我在呢，走吧，我陪你去逛逛，想吃什么都记在我账上。”',
    winDesc: '“哈哈，真有你的，伙伴！我就知道好运迟早会偏向你这边。今晚可别客气，想吃什么尽管挑，能看到你这么开心我也很高兴。”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/tartaglia.webp',
    elementBg: 'assets/gi/bg/element-hydro-bg.webp'
  },
  // 16 位人气 5★ 通用池（全局唯一出金分配，绝不重复，全部配备官方立绘）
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
    desc: '“偶尔没摘到最想要的那颗星，也没关系的。闭上眼深呼吸一下，我会一直在这里陪你，等下一个闪闪发光的梦境降临。”',
    winDesc: '“看呀，这就像在林间散步时，刚好接住了一片落下来的阳光。把这份雀跃藏进今天的记忆里吧，等夜深做梦的时候，它还会再亮起来的。”',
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
    desc: '“世事无常，偶有错肩亦是常理。不必挂怀，往后余途，且由我与你同行。待闲暇时，不妨同去茶馆小坐一叙。”',
    winDesc: '“难得遇上这般称心的机缘，倒真是桩美事。今日便不必为琐事费神了，寻一处清静去处，品茗尝鲜，好好享受这片刻闲适吧。”',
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
    desc: '“风有时会把期待吹向别处，但也正因如此，才将我带到了你身旁。别急，歇一歇，前面的路我陪你一起走。”',
    winDesc: '“方才风声轻快，我便猜到你这里必有喜讯。难得天朗气清，又有好心情相伴，不如就此放慢脚步，去尝尝想念已久的滋味吧。”',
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
    desc: '“哎呀，眉头皱起来可就不可爱啦！没遇上想要的那份好运气，这不还有本堂主嘛——走，我带你去吃顿热腾腾的，包你开心！”',
    winDesc: '“嘿嘿，瞧你这副眉开眼笑的样子，本堂主看了也跟着开心！今日诸事大吉，快去吃顿热腾腾的好吃的，把这份好心情从头暖到脚吧！”',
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
    desc: '“若是此刻心里有一点小失落，请不必强撑着。茶已经温好了，无论什么时候，绫华都会陪在你身边。”',
    winDesc: '“方才见你眉眼弯弯的模样，绫华也忍不住跟着高兴起来。这般称心的日子并不多见，请务必放宽心，好好享用这份属于你的馈赠。”',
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
    desc: '“牌局哪有次次都顺风的？放轻松，既然我都现身了，今天的底牌就稳了一半。剩下的，交给我来替你撑场子。”',
    winDesc: '“掷出了最漂亮的一点呢。难得今晚风向和骰子都站在你这边，别拘着了，收好这份好运，舒舒服服去吃顿喜欢的吧。”',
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
    desc: '“啧，就为了这点小事耷拉着脸？真是拿你没办法……行了，别一副天塌了的样子，好歹我也在这儿，还不至于让你吃亏。”',
    winDesc: '“……啧，看你笑得那么开心，倒也挺难得的。行了，难得撞上件顺心事，就别管别的了，去吃顿想吃的吧。”',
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
    desc: '“……不必在意一时的得失。若心绪烦闷，便去望舒客栈坐坐。只要唤我之名，我便一直都在。”',
    winDesc: '“……尘世间的喜乐，我虽不甚通晓，但见你眉间舒展，便知是件好事。今晚不必顾虑其他，去吃些喜欢的东西吧。”',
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
    desc: '“诶嘿，别叹气呀，叹气会把好运吹跑的！来，听我弹首小曲儿换换心情——不管风往哪儿吹，我都会陪着你的。”',
    winDesc: '“诶嘿，这可真是一段值得谱进诗里的好故事！既然今天风向这么偏心你，快去大快朵颐吧——要是能顺便请吟游诗人喝上一杯苹果酿，就再好不过啦！”',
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
    desc: '“哎呀，怎么露出这副表情，小家伙？既然我都亲自来赴约了，这点小小的遗憾，就当作故事里有趣的小插曲吧，有我在呢。”',
    winDesc: '“哦呀？看来连鸣神大社的御神签都要甘拜下风了呢，小家伙。难得有这般好兴致，可别辜负了今晚——至于我嘛，油豆腐就记在你的喜气上吧。”',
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
    desc: '“请别难过……如果今天觉得有些累了，不妨把烦恼先放一放。虽然我不太擅长哄人，但我会一直陪在你身边的。”',
    winDesc: '“太、太好了！看到你这么开心，连我处理公文时的疲惫都消散了不少。难得有这样轻松的夜晚，请一定要抛开琐事，好好享受美食呀。”',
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
    desc: '“为小概率事件消耗情绪并不划算。与其纠结没发生的结果，不如先去吃顿好的——至少现在，我就在这里。”',
    winDesc: '“能碰上这么顺心的结果，确实省了不少无谓的波折。既然心情正好，今晚就别想些费神的事了，安安心心去吃顿喜欢的晚饭吧。”',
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
    desc: '“没关系的，没关系的！你看，只要能遇见彼此就已经是很棒的事啦。如果还是有点小失落，我就为你跳一支舞吧！”',
    winDesc: '“哇，真的中了！感觉整座大巴扎都要跟着亮起来了呢！这么开心的日子，请务必让我为你跳一支祝福之舞——然后快去吃顿好吃的吧！”',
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
    desc: '“嘿！别灰心嘛，错过一次有什么大不了的！来来来，跟我一起看烟花去，保证把不开心全炸飞——有我在，今天绝不让你孤单！”',
    winDesc: '“哇哈哈！我就说嘛，好事总会挑最意想不到的时候砰地一下炸开！快去吃顿最香的，等吃完咱们再去海边放几支烟花，把今晚的运气全留下来！”',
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
    desc: '“哼，今天没能如愿这笔账，我先替你记下了。作为补偿，待会儿陪我去喝一杯——别想拒绝，有我在你身边，还怕什么？”',
    winDesc: '“哼，一个人悄悄撞上这么好的运气，这个仇我先记下了。不过看在你今天心情这么好的份上，就罚你去吃顿最合胃口的，别扫了兴致。”',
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
    desc: '“不必为短暂的错失而感伤。风雪之外总有新生的黎明，今夜便安心歇息吧——至少此刻，我会守在你身旁。”',
    winDesc: '“凛冬偶有晴光破云，今日这份馈赠，正是属于你的冠冕。不必拘礼，且安心接下这份偏爱，愿今夜的灯火为你久留。”',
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
    desc: '“不必失落。思绪混乱时，不妨先歇息片刻，喝杯温度刚好的红茶。风雪再大，我也愿做那个在炉火旁为你添柴的人——整理好心绪，随时再出发便是。”',
    winDesc: '“结果已定，正合心意。今夜就不必为琐事费神了，这份礼遇请安心收下；其余的收尾与守候，像往常一样交给我便好。”',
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
    desc: '“你似乎有些失落。我不太懂世俗的宽慰之词，但若你觉得难过，我便留在这里陪你——有我在，没人能让你受委屈。”',
    winDesc: '“你笑起来了。师父说过，世人遇上称心之事，便会寻些佳肴同乐。我虽不懂其中门道，但见你欢喜，便也觉得今日极好。”',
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
    desc: '“咳，别摆出那副提不起劲的表情嘛！哪怕这一幕没能如愿，本该谢幕的时候也还没到。要不要跟我去喝杯下午茶、吃块蛋糕？下一场演出，一定比刚才更精彩！”',
    winDesc: '“哇——看见了吗，聚光灯果然还是落在了你身上！既然迎来了这么漂亮的高潮，今天的大餐可要好好享用——当然，要是能顺便带我一块小蛋糕就更好啦！”',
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
    desc: '“机会稍纵即逝，但也不必为了这一时的结果停下脚步。要是累了，就先歇上三分钟——等调整好状态，我们再重新规划下一步，结果终究要靠自己争回来。”',
    winDesc: '“不错，没浪费这次机会。既然事情已经漂亮落幕，今天就不必赶着继续忙活了——劳逸结合也是合理规划的一部分，放心去吃顿好的吧。”',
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
    desc: '“没关系的……要是风太大睁不开眼，就把手给我吧。我的歌并不为谁而唱，但如果你此刻累了，我可以哼一会儿，陪你等片刻的安宁。”',
    winDesc: '“今天的月色好像格外明亮呢。愿望实现了吗？……嗯，那你可以坐到我的摇椅上歇一会儿，去享受属于你的好时光吧。我会记得这一刻的。”',
    iconType: 'char_hydro',
    art: 'assets/gi/chars/columbina.webp',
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
    desc: '“啧，这结果确实不怎么体面。算了，来都来了——先坐下喝杯浓咖啡、吃块点心吧。别误会，我只是讨厌看人垂头丧气地坐在我面前罢了。”',
    winDesc: '“……哼，勉强算是配得上今天这场茶会吧。既然难得碰上了称心的结果，就赶紧去兑现你的大餐，别在这里耽误我下午看书的时间了。”',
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
  if (norm === '酋长') return 'raiden';
  if (norm === 'likailove') return 'childe';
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
  return `KFC-50-${out}`;
}

const FACE_STEMS = new Set([
  'raiden-shogun', 'tartaglia', 'nahida', 'zhongli', 'kaedehara-kazuha', 'hu-tao',
  'kamisato-ayaka', 'yelan', 'wanderer', 'xiao', 'venti', 'yae-miko', 'ganyu',
  'alhaitham', 'nilou', 'yoimiya', 'eula', 'anastasya', 'danica', 'shenhe', 'furina', 'keqing', 'columbina', 'sandrone', 'barbara', 'noelle',
  'bennett', 'xingqiu', 'xiangling', 'fischl', 'sucrose', 'layla',
  'kuki-shinobu', 'faruzan', 'yaoyao', 'ningguang'
]);

const ITEM_CATALOG = (() => {
  const map = { [GOLD_ITEM.id]: { ...GOLD_ITEM, type: 'character', isCharacter: true } };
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
    const isChar = Boolean(meta.isCharacter || meta.type === 'character' || meta.id === 'gold_kfc');
    const hasFace = isChar && FACE_STEMS.has(stem);
    inv.push({
      id: meta.id,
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

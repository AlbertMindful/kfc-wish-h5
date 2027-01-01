#!/usr/bin/env python3
"""
本地全功能联调服务器（零第三方依赖，自带 SQLite 原子锁 + HTTP Range 视频流）。
运行：python3 server_local.py
"""
import datetime
import json
import mimetypes
import os
import random
import re
import sqlite3
import urllib.parse
from contextlib import closing, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")
DB_PATH = os.path.join(ROOT_DIR, "local_dev.sqlite3")
ADMIN_KEY = os.environ.get("ADMIN_KEY", "kfc-admin-2026")
DEFAULT_FATES = int(os.environ.get("DEFAULT_FATES", "10"))
MAX_BUDGET_PULLS = 60

HOST_FALLBACK_MESSAGES = [
    "别放弃，群主给你送来一发十连支援，祝你下一发直接出金！",
    "群主再补一发十连支援，祝你欧气爆棚，冲就完了！",
    "群主亲自加码再送你一发十连，愿星光为你点亮！",
    "群主持续在线发力，这发十连必闪金光！",
    "再送你一发十连助威，愿欧气与好运常伴你左右！",
]

GOLD_ITEM = {
    "id": "gold_kfc",
    "rarity": 5,
    "name": "¥50 疯狂星期四基金 · 群主请客券",
    "shortName": "¥50疯狂星期四",
    "desc": "群主亲自买单！凭核销码截图发群里直接找群主兑现 ¥50 疯狂星期四红包或代下单。",
    "art": "assets/gold_kfc.jpg",
}

CHARACTER_5_POOL = {
    # 两位专属角色（绝不分配给其他人）
    "raiden": {
        "id": "char_raiden", "charKey": "raiden", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "雷电将军", "shortName": "雷电将军", "element": "electro", "vision": "electro", "title": "一心净土 · 雷",
        "desc": "“不必为错过的星光耿耿于怀。稻妻的雷光常伴你身侧，若觉得遗憾，便随我一同喝杯团子牛奶吧。”",
        "winDesc": "“难得的好光景，倒不必急着追究它能留存多久。既是值得欣喜的时刻，便好好收下吧——若顺路经过花见坂，不妨也替我带一份三彩团子。”",
        "iconType": "char_electro",
        "art": "assets/gi/chars/raiden-shogun.webp",
        "elementBg": "assets/gi/bg/element-electro-bg.webp",
    },
    "childe": {
        "id": "char_childe", "charKey": "childe", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "达达利亚", "shortName": "达达利亚", "element": "hydro", "vision": "hydro", "title": "公子 · 愚人众第十一席 · 水",
        "desc": "“怎么有点失落呀，伙伴？没等到想要的东西，心里空落落的也很正常。不过有我在呢，走吧，我陪你去逛逛，想吃什么都记在我账上。”",
        "winDesc": "“哈哈，真有你的，伙伴！我就知道好运迟早会偏向你这边。今晚可别客气，想吃什么尽管挑，能看到你这么开心我也很高兴。”",
        "iconType": "char_hydro",
        "art": "assets/gi/chars/tartaglia.webp",
        "elementBg": "assets/gi/bg/element-hydro-bg.webp",
    },
    # 16 位人气 5★ 通用池（全局唯一出金分配，绝不重复，全部配备官方立绘）
    "nahida": {
        "id": "char_nahida", "charKey": "nahida", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "纳西妲", "shortName": "纳西妲", "element": "dendro", "vision": "dendro", "title": "白草净华 · 草",
        "desc": "“偶尔没摘到最想要的那颗星，也没关系的。闭上眼深呼吸一下，我会一直在这里陪你，等下一个闪闪发光的梦境降临。”",
        "winDesc": "“看呀，这就像在林间散步时，刚好接住了一片落下来的阳光。把这份雀跃藏进今天的记忆里吧，等夜深做梦的时候，它还会再亮起来的。”",
        "iconType": "char_dendro",
        "art": "assets/gi/chars/nahida.webp",
        "elementBg": "assets/gi/bg/element-dendro-bg.webp",
    },
    "zhongli": {
        "id": "char_zhongli", "charKey": "zhongli", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "钟离", "shortName": "钟离", "element": "geo", "vision": "geo", "title": "尘世闲游 · 岩",
        "desc": "“世事无常，偶有错肩亦是常理。不必挂怀，往后余途，且由我与你同行。待闲暇时，不妨同去茶馆小坐一叙。”",
        "winDesc": "“难得遇上这般称心的机缘，倒真是桩美事。今日便不必为琐事费神了，寻一处清静去处，品茗尝鲜，好好享受这片刻闲适吧。”",
        "iconType": "char_geo",
        "art": "assets/gi/chars/zhongli.webp",
        "elementBg": "assets/gi/bg/element-geo-bg.webp",
    },
    "kazuha": {
        "id": "char_kazuha", "charKey": "kazuha", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "枫原万叶", "shortName": "枫原万叶", "element": "anemo", "vision": "anemo", "title": "红叶逐荒波 · 风",
        "desc": "“风有时会把期待吹向别处，但也正因如此，才将我带到了你身旁。别急，歇一歇，前面的路我陪你一起走。”",
        "winDesc": "“方才风声轻快，我便猜到你这里必有喜讯。难得天朗气清，又有好心情相伴，不如就此放慢脚步，去尝尝想念已久的滋味吧。”",
        "iconType": "char_anemo",
        "art": "assets/gi/chars/kaedehara-kazuha.webp",
        "elementBg": "assets/gi/bg/element-anemo-bg.webp",
    },
    "hutao": {
        "id": "char_hutao", "charKey": "hutao", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "胡桃", "shortName": "胡桃", "element": "pyro", "vision": "pyro", "title": "雪霁梅香 · 火",
        "desc": "“哎呀，眉头皱起来可就不可爱啦！没遇上想要的那份好运气，这不还有本堂主嘛——走，我带你去吃顿热腾腾的，包你开心！”",
        "winDesc": "“嘿嘿，瞧你这副眉开眼笑的样子，本堂主看了也跟着开心！今日诸事大吉，快去吃顿热腾腾的好吃的，把这份好心情从头暖到脚吧！”",
        "iconType": "char_pyro",
        "art": "assets/gi/chars/hu-tao.webp",
        "elementBg": "assets/gi/bg/element-pyro-bg.webp",
    },
    "ayaka": {
        "id": "char_ayaka", "charKey": "ayaka", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "神里绫华", "shortName": "神里绫华", "element": "cryo", "vision": "cryo", "title": "白鹭霜华 · 冰",
        "desc": "“若是此刻心里有一点小失落，请不必强撑着。茶已经温好了，无论什么时候，绫华都会陪在你身边。”",
        "winDesc": "“方才见你眉眼弯弯的模样，绫华也忍不住跟着高兴起来。这般称心的日子并不多见，请务必放宽心，好好享用这份属于你的馈赠。”",
        "iconType": "char_cryo",
        "art": "assets/gi/chars/kamisato-ayaka.webp",
        "elementBg": "assets/gi/bg/element-cryo-bg.webp",
    },
    "yelan": {
        "id": "char_yelan", "charKey": "yelan", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "夜兰", "shortName": "夜兰", "element": "hydro", "vision": "hydro", "title": "兰生幽谷 · 水",
        "desc": "“牌局哪有次次都顺风的？放轻松，既然我都现身了，今天的底牌就稳了一半。剩下的，交给我来替你撑场子。”",
        "winDesc": "“掷出了最漂亮的一点呢。难得今晚风向和骰子都站在你这边，别拘着了，收好这份好运，舒舒服服去吃顿喜欢的吧。”",
        "iconType": "char_hydro",
        "art": "assets/gi/chars/yelan.webp",
        "elementBg": "assets/gi/bg/element-hydro-bg.webp",
    },
    "wanderer": {
        "id": "char_wanderer", "charKey": "wanderer", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "流浪者", "shortName": "流浪者", "element": "anemo", "vision": "anemo", "title": "久世浮倾 · 风",
        "desc": "“啧，就为了这点小事耷拉着脸？真是拿你没办法……行了，别一副天塌了的样子，好歹我也在这儿，还不至于让你吃亏。”",
        "winDesc": "“……啧，看你笑得那么开心，倒也挺难得的。行了，难得撞上件顺心事，就别管别的了，去吃顿想吃的吧。”",
        "iconType": "char_anemo",
        "art": "assets/gi/chars/wanderer.webp",
        "elementBg": "assets/gi/bg/element-anemo-bg.webp",
    },
    "xiao": {
        "id": "char_xiao", "charKey": "xiao", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "魈", "shortName": "魈", "element": "anemo", "vision": "anemo", "title": "护法夜叉 · 风",
        "desc": "“……不必在意一时的得失。若心绪烦闷，便去望舒客栈坐坐。只要唤我之名，我便一直都在。”",
        "winDesc": "“……尘世间的喜乐，我虽不甚通晓，但见你眉间舒展，便知是件好事。今晚不必顾虑其他，去吃些喜欢的东西吧。”",
        "iconType": "char_anemo",
        "art": "assets/gi/chars/xiao.webp",
        "elementBg": "assets/gi/bg/element-anemo-bg.webp",
    },
    "venti": {
        "id": "char_venti", "charKey": "venti", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "温迪", "shortName": "温迪", "element": "anemo", "vision": "anemo", "title": "风色诗人 · 风",
        "desc": "“诶嘿，别叹气呀，叹气会把好运吹跑的！来，听我弹首小曲儿换换心情——不管风往哪儿吹，我都会陪着你的。”",
        "winDesc": "“诶嘿，这可真是一段值得谱进诗里的好故事！既然今天风向这么偏心你，快去大快朵颐吧——要是能顺便请吟游诗人喝上一杯苹果酿，就再好不过啦！”",
        "iconType": "char_anemo",
        "art": "assets/gi/chars/venti.webp",
        "elementBg": "assets/gi/bg/element-anemo-bg.webp",
    },
    "yaemiko": {
        "id": "char_yaemiko", "charKey": "yaemiko", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "八重神子", "shortName": "八重神子", "element": "electro", "vision": "electro", "title": "浮世笑百姿 · 雷",
        "desc": "“哎呀，怎么露出这副表情，小家伙？既然我都亲自来赴约了，这点小小的遗憾，就当作故事里有趣的小插曲吧，有我在呢。”",
        "winDesc": "“哦呀？看来连鸣神大社的御神签都要甘拜下风了呢，小家伙。难得有这般好兴致，可别辜负了今晚——至于我嘛，油豆腐就记在你的喜气上吧。”",
        "iconType": "char_electro",
        "art": "assets/gi/chars/yae-miko.webp",
        "elementBg": "assets/gi/bg/element-electro-bg.webp",
    },
    "ganyu": {
        "id": "char_ganyu", "charKey": "ganyu", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "甘雨", "shortName": "甘雨", "element": "cryo", "vision": "cryo", "title": "循循守月 · 冰",
        "desc": "“请别难过……如果今天觉得有些累了，不妨把烦恼先放一放。虽然我不太擅长哄人，但我会一直陪在你身边的。”",
        "winDesc": "“太、太好了！看到你这么开心，连我处理公文时的疲惫都消散了不少。难得有这样轻松的夜晚，请一定要抛开琐事，好好享受美食呀。”",
        "iconType": "char_cryo",
        "art": "assets/gi/chars/ganyu.webp",
        "elementBg": "assets/gi/bg/element-cryo-bg.webp",
    },
    "alhaitham": {
        "id": "char_alhaitham", "charKey": "alhaitham", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "艾尔海森", "shortName": "艾尔海森", "element": "dendro", "vision": "dendro", "title": "诲韬诤言 · 草",
        "desc": "“为小概率事件消耗情绪并不划算。与其纠结没发生的结果，不如先去吃顿好的——至少现在，我就在这里。”",
        "winDesc": "“能碰上这么顺心的结果，确实省了不少无谓的波折。既然心情正好，今晚就别想些费神的事了，安安心心去吃顿喜欢的晚饭吧。”",
        "iconType": "char_dendro",
        "art": "assets/gi/chars/alhaitham.webp",
        "elementBg": "assets/gi/bg/element-dendro-bg.webp",
    },
    "nilou": {
        "id": "char_nilou", "charKey": "nilou", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "妮露", "shortName": "妮露", "element": "hydro", "vision": "hydro", "title": "莲光落舞筵 · 水",
        "desc": "“没关系的，没关系的！你看，只要能遇见彼此就已经是很棒的事啦。如果还是有点小失落，我就为你跳一支舞吧！”",
        "winDesc": "“哇，真的中了！感觉整座大巴扎都要跟着亮起来了呢！这么开心的日子，请务必让我为你跳一支祝福之舞——然后快去吃顿好吃的吧！”",
        "iconType": "char_hydro",
        "art": "assets/gi/chars/nilou.webp",
        "elementBg": "assets/gi/bg/element-hydro-bg.webp",
    },
    "yoimiya": {
        "id": "char_yoimiya", "charKey": "yoimiya", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "宵宫", "shortName": "宵宫", "element": "pyro", "vision": "pyro", "title": "琉焰华舞 · 火",
        "desc": "“嘿！别灰心嘛，错过一次有什么大不了的！来来来，跟我一起看烟花去，保证把不开心全炸飞——有我在，今天绝不让你孤单！”",
        "winDesc": "“哇哈哈！我就说嘛，好事总会挑最意想不到的时候砰地一下炸开！快去吃顿最香的，等吃完咱们再去海边放几支烟花，把今晚的运气全留下来！”",
        "iconType": "char_pyro",
        "art": "assets/gi/chars/yoimiya.webp",
        "elementBg": "assets/gi/bg/element-pyro-bg.webp",
    },
    "eula": {
        "id": "char_eula", "charKey": "eula", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "优菈", "shortName": "优菈", "element": "cryo", "vision": "cryo", "title": "浪沫的旋舞 · 冰",
        "desc": "“哼，今天没能如愿这笔账，我先替你记下了。作为补偿，待会儿陪我去喝一杯——别想拒绝，有我在你身边，还怕什么？”",
        "winDesc": "“哼，一个人悄悄撞上这么好的运气，这个仇我先记下了。不过看在你今天心情这么好的份上，就罚你去吃顿最合胃口的，别扫了兴致。”",
        "iconType": "char_cryo",
        "art": "assets/gi/chars/eula.webp",
        "elementBg": "assets/gi/bg/element-cryo-bg.webp",
    },
    "anastasya": {
        "id": "char_anastasya", "charKey": "anastasya", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "安娜丝塔夏", "shortName": "安娜丝塔夏", "element": "cryo", "vision": "cryo", "title": "霜冕昭苏 · 冰",
        "desc": "“不必为短暂的错失而感伤。风雪之外总有新生的黎明，今夜便安心歇息吧——至少此刻，我会守在你身旁。”",
        "winDesc": "“凛冬偶有晴光破云，今日这份馈赠，正是属于你的冠冕。不必拘礼，且安心接下这份偏爱，愿今夜的灯火为你久留。”",
        "iconType": "char_cryo",
        "art": "assets/gi/chars/anastasya.webp",
        "elementBg": "assets/gi/bg/element-cryo-bg.webp",
    },
    "danica": {
        "id": "char_danica", "charKey": "danica", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "达妮卡", "shortName": "达妮卡", "element": "electro", "vision": "electro", "title": "冬宫侍影 · 雷",
        "desc": "“请不必介怀，您已经做得很好了。热茶与点心都已备好，无论外头风雪多大，我都会为您添好炉火，一直陪在您身旁。”",
        "winDesc": "“能亲眼见证您如愿以偿，我由衷为您欣喜。外头的事暂且不必劳神，今夜请您尽管安心享用这份礼遇，其余的交给我来照看便好。”",
        "iconType": "char_electro",
        "art": "assets/gi/chars/danica.webp",
        "elementBg": "assets/gi/bg/element-electro-bg.webp",
    },
    "shenhe": {
        "id": "char_shenhe", "charKey": "shenhe", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "申鹤", "shortName": "申鹤", "element": "cryo", "vision": "cryo", "title": "孤辰茕怀 · 冰",
        "desc": "“你似乎有些失落。我不太懂世俗的宽慰之词，但若你觉得难过，我便留在这里陪你——有我在，没人能让你受委屈。”",
        "winDesc": "“你笑起来了。师父说过，世人遇上称心之事，便会寻些佳肴同乐。我虽不懂其中门道，但见你欢喜，便也觉得今日极好。”",
        "iconType": "char_cryo",
        "art": "assets/gi/chars/shenhe.webp",
        "elementBg": "assets/gi/bg/element-cryo-bg.webp",
    },
    "furina": {
        "id": "char_furina", "charKey": "furina", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "芙宁娜", "shortName": "芙宁娜", "element": "hydro", "vision": "hydro", "title": "不休独舞 · 水",
        "desc": "“呼呼，别摆出那副闷闷不乐的表情嘛！本大明星今天难得有空，就算这一幕没能如愿，就由我亲自为你加演一场——笑一个，观众可不能中途离场哦！”",
        "winDesc": "“哇啊——竟然真的让你抓住了全场最耀眼的聚光灯！既然是大团圆结局，那今天的大餐可要好好享受，替我多尝一口小蛋糕才算完美落幕！”",
        "iconType": "char_hydro",
        "art": "assets/gi/chars/furina.webp",
        "elementBg": "assets/gi/bg/element-hydro-bg.webp",
    },
    "keqing": {
        "id": "char_keqing", "charKey": "keqing", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "刻晴", "shortName": "刻晴", "element": "electro", "vision": "electro", "title": "霆霓快雨 · 雷",
        "desc": "“机会从来不会一直等在原地，但也用不着为了这一时的失利沮丧。休息片刻，把状态调整好——我陪你再走一程，下一次一定能把结果握在手里。”",
        "winDesc": "“效率不错，总算没辜负你的期待。既然事情已经漂亮落幕，今天就不必赶着忙活了，去好好吃一顿犒劳自己吧，这也是合理规划的一部分。”",
        "iconType": "char_electro",
        "art": "assets/gi/chars/keqing.webp",
        "elementBg": "assets/gi/bg/element-electro-bg.webp",
    },
    "columbina": {
        "id": "char_columbina", "charKey": "columbina", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "哥伦比娅", "shortName": "哥伦比娅", "element": "hydro", "vision": "hydro", "title": "月吟幽羽 · 水",
        "desc": "“嗯……没关系的，声音轻一点也听得见哦。如果觉得累了，就闭上眼睛听我哼一会儿歌吧，等风停下来，我还在你身边。”",
        "winDesc": "“啊……真是明亮又温暖的光呢。今天你的愿望实现了吧？真好，那就去享受属于你的好时光，我会在这里轻轻地为你记住这一刻。”",
        "iconType": "char_hydro",
        "art": "assets/gi/chars/columbina.webp",
        "elementBg": "assets/gi/bg/element-hydro-bg.webp",
    },
    "sandrone": {
        "id": "char_sandrone", "charKey": "sandrone", "rarity": 5, "type": "character", "isCharacter": True,
        "name": "桑多涅", "shortName": "桑多涅", "element": "geo", "vision": "geo", "title": "机巧偶影 · 岩",
        "desc": "“啧，真是笨拙的结果呢。行了，别垂头丧气的了——既然我难得亲自在茶会时间陪你浪费，坐好把红茶喝完，下一回我倒要看看你还能不能这么倒霉。”",
        "winDesc": "“……哼，勉强算你今天运气及格吧。既然碰上了这种难得的好事，就快去把那顿大餐兑现了，别让我觉得刚才替你端起的茶白喝了。”",
        "iconType": "char_geo",
        "art": "assets/gi/chars/sandrone.webp",
        "elementBg": "assets/gi/bg/element-geo-bg.webp",
    },
}

GENERAL_5_KEYS = [
    "nahida", "zhongli", "kazuha", "hutao", "ayaka", "yelan",
    "wanderer", "xiao", "venti", "yaemiko", "ganyu", "alhaitham",
    "nilou", "yoimiya", "eula", "anastasya", "danica", "shenhe",
    "furina", "keqing", "columbina", "sandrone",
]

PURPLE_POOL = [
    # 12 位官方四星角色
    {"id": "c4_barbara", "rarity": 4, "type": "character", "isCharacter": True, "vision": "hydro",
     "name": "芭芭拉", "shortName": "芭芭拉", "art": "assets/gi/chars4/barbara.webp"},
    {"id": "c4_noelle", "rarity": 4, "type": "character", "isCharacter": True, "vision": "geo",
     "name": "诺艾尔", "shortName": "诺艾尔", "art": "assets/gi/chars4/noelle.webp"},
    {"id": "c4_bennett", "rarity": 4, "type": "character", "isCharacter": True, "vision": "pyro",
     "name": "班尼特", "shortName": "班尼特", "art": "assets/gi/chars4/bennett.webp"},
    {"id": "c4_xingqiu", "rarity": 4, "type": "character", "isCharacter": True, "vision": "hydro",
     "name": "行秋", "shortName": "行秋", "art": "assets/gi/chars4/xingqiu.webp"},
    {"id": "c4_xiangling", "rarity": 4, "type": "character", "isCharacter": True, "vision": "pyro",
     "name": "香菱", "shortName": "香菱", "art": "assets/gi/chars4/xiangling.webp"},
    {"id": "c4_fischl", "rarity": 4, "type": "character", "isCharacter": True, "vision": "electro",
     "name": "菲谢尔", "shortName": "菲谢尔", "art": "assets/gi/chars4/fischl.webp"},
    {"id": "c4_sucrose", "rarity": 4, "type": "character", "isCharacter": True, "vision": "anemo",
     "name": "砂糖", "shortName": "砂糖", "art": "assets/gi/chars4/sucrose.webp"},
    {"id": "c4_layla", "rarity": 4, "type": "character", "isCharacter": True, "vision": "cryo",
     "name": "莱依拉", "shortName": "莱依拉", "art": "assets/gi/chars4/layla.webp"},
    {"id": "c4_shinobu", "rarity": 4, "type": "character", "isCharacter": True, "vision": "electro",
     "name": "久岐忍", "shortName": "久岐忍", "art": "assets/gi/chars4/kuki-shinobu.webp"},
    {"id": "c4_faruzan", "rarity": 4, "type": "character", "isCharacter": True, "vision": "anemo",
     "name": "珐露珊", "shortName": "珐露珊", "art": "assets/gi/chars4/faruzan.webp"},
    {"id": "c4_yaoyao", "rarity": 4, "type": "character", "isCharacter": True, "vision": "dendro",
     "name": "瑶瑶", "shortName": "瑶瑶", "art": "assets/gi/chars4/yaoyao.webp"},
    {"id": "c4_ningguang", "rarity": 4, "type": "character", "isCharacter": True, "vision": "geo",
     "name": "凝光", "shortName": "凝光", "art": "assets/gi/chars4/ningguang.webp"},
    # 10 把官方四星武器
    {"id": "w4_fav_sword", "rarity": 4, "type": "weapon", "weaponType": "sword",
     "name": "西风剑", "shortName": "西风剑", "art": "assets/gi/weapons/4star/favonius-sword.webp"},
    {"id": "w4_sac_sword", "rarity": 4, "type": "weapon", "weaponType": "sword",
     "name": "祭礼剑", "shortName": "祭礼剑", "art": "assets/gi/weapons/4star/sacrificial-sword.webp"},
    {"id": "w4_fav_clay", "rarity": 4, "type": "weapon", "weaponType": "claymore",
     "name": "西风大剑", "shortName": "西风大剑", "art": "assets/gi/weapons/4star/favonius-greatsword.webp"},
    {"id": "w4_sac_clay", "rarity": 4, "type": "weapon", "weaponType": "claymore",
     "name": "祭礼大剑", "shortName": "祭礼大剑", "art": "assets/gi/weapons/4star/sacrificial-greatsword.webp"},
    {"id": "w4_fav_lance", "rarity": 4, "type": "weapon", "weaponType": "polearm",
     "name": "西风长枪", "shortName": "西风长枪", "art": "assets/gi/weapons/4star/favonius-lance.webp"},
    {"id": "w4_drag_bane", "rarity": 4, "type": "weapon", "weaponType": "polearm",
     "name": "匣里灭辰", "shortName": "匣里灭辰", "art": "assets/gi/weapons/4star/dragon_s-bane.webp"},
    {"id": "w4_fav_bow", "rarity": 4, "type": "weapon", "weaponType": "bow",
     "name": "西风猎弓", "shortName": "西风猎弓", "art": "assets/gi/weapons/4star/favonius-warbow.webp"},
    {"id": "w4_stringless", "rarity": 4, "type": "weapon", "weaponType": "bow",
     "name": "绝弦", "shortName": "绝弦", "art": "assets/gi/weapons/4star/the-stringless.webp"},
    {"id": "w4_widsith", "rarity": 4, "type": "weapon", "weaponType": "catalyst",
     "name": "流浪乐章", "shortName": "流浪乐章", "art": "assets/gi/weapons/4star/the-widsith.webp"},
    {"id": "w4_sac_frag", "rarity": 4, "type": "weapon", "weaponType": "catalyst",
     "name": "祭礼残章", "shortName": "祭礼残章", "art": "assets/gi/weapons/4star/sacrificial-fragments.webp"},
]

BLUE_POOL = [
    {"id": "w3_sharpshooter", "rarity": 3, "type": "weapon", "weaponType": "bow",
     "name": "神射手之誓", "shortName": "神射手之誓", "art": "assets/gi/weapons/3star/sharpshooter_s-oath.webp"},
    {"id": "w3_raven", "rarity": 3, "type": "weapon", "weaponType": "bow",
     "name": "鸦羽弓", "shortName": "鸦羽弓", "art": "assets/gi/weapons/3star/raven-bow.webp"},
    {"id": "w3_slingshot", "rarity": 3, "type": "weapon", "weaponType": "bow",
     "name": "弹弓", "shortName": "弹弓", "art": "assets/gi/weapons/3star/slingshot.webp"},
    {"id": "w3_debate", "rarity": 3, "type": "weapon", "weaponType": "claymore",
     "name": "以理服人", "shortName": "以理服人", "art": "assets/gi/weapons/3star/debate-club.webp"},
    {"id": "w3_blood", "rarity": 3, "type": "weapon", "weaponType": "claymore",
     "name": "沐浴龙血的剑", "shortName": "沐浴龙血的剑", "art": "assets/gi/weapons/3star/bloodtained-greatsword.webp"},
    {"id": "w3_ferrous", "rarity": 3, "type": "weapon", "weaponType": "claymore",
     "name": "铁影阔剑", "shortName": "铁影阔剑", "art": "assets/gi/weapons/3star/ferrous-shadow.webp"},
    {"id": "w3_cool_steel", "rarity": 3, "type": "weapon", "weaponType": "sword",
     "name": "冷刃", "shortName": "冷刃", "art": "assets/gi/weapons/3star/cool-steel.webp"},
    {"id": "w3_harbinger", "rarity": 3, "type": "weapon", "weaponType": "sword",
     "name": "黎明神剑", "shortName": "黎明神剑", "art": "assets/gi/weapons/3star/harbinger-of-dawn.webp"},
    {"id": "w3_skyrider", "rarity": 3, "type": "weapon", "weaponType": "sword",
     "name": "飞天御剑", "shortName": "飞天御剑", "art": "assets/gi/weapons/3star/skyrider-sword.webp"},
    {"id": "w3_black_tassel", "rarity": 3, "type": "weapon", "weaponType": "polearm",
     "name": "黑缨枪", "shortName": "黑缨枪", "art": "assets/gi/weapons/3star/black-tassel.webp"},
    {"id": "w3_thrilling", "rarity": 3, "type": "weapon", "weaponType": "catalyst",
     "name": "讨龙英杰谭", "shortName": "讨龙英杰谭", "art": "assets/gi/weapons/3star/thrilling-tales-of-dragon-slayers.webp"},
    {"id": "w3_magic_guide", "rarity": 3, "type": "weapon", "weaponType": "catalyst",
     "name": "魔导绪论", "shortName": "魔导绪论", "art": "assets/gi/weapons/3star/magic-guide.webp"},
    {"id": "w3_emerald", "rarity": 3, "type": "weapon", "weaponType": "catalyst",
     "name": "翡玉法球", "shortName": "翡玉法球", "art": "assets/gi/weapons/3star/emerald-orb.webp"},
]


def get_exclusive_key(player_name: str):
    norm = (player_name or "").strip().lower()
    if norm == "酋长":
        return "raiden"
    if norm == "likailove":
        return "childe"
    return None


def claim_unique_c6(conn, pid: str, pname: str, now: str):
    ex_key = get_exclusive_key(pname)
    if ex_key:
        exists = conn.execute("SELECT player_id FROM c6_claims WHERE char_key = ?", (ex_key,)).fetchone()
        if not exists:
            c = conn.execute(
                "INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at) VALUES (?, ?, ?, ?)",
                (ex_key, pid, pname, now),
            )
            if c.rowcount == 1:
                return CHARACTER_5_POOL[ex_key]

    claimed = {r["char_key"] for r in conn.execute("SELECT char_key FROM c6_claims").fetchall()}
    available = [k for k in GENERAL_5_KEYS if k not in claimed]
    random.shuffle(available)
    for key in available:
        c = conn.execute(
            "INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at) VALUES (?, ?, ?, ?)",
            (key, pid, pname, now),
        )
        if c.rowcount == 1:
            return CHARACTER_5_POOL[key]

    # 最后兜底：当 16 位通用五星全被抽完后，允许重复抽取（仍不包含两位专属角色）
    owned_ids = {
        r["item_id"] for r in conn.execute(
            "SELECT DISTINCT item_id FROM pull_history WHERE player_id = ?", (pid,)
        ).fetchall()
    }
    unowned_general = [k for k in GENERAL_5_KEYS if CHARACTER_5_POOL[k]["id"] not in owned_ids]
    fallback_pool = unowned_general if unowned_general else GENERAL_5_KEYS
    return CHARACTER_5_POOL[random.choice(fallback_pool)]


def get_helpers_for(conn, pid: str):
    rows = conn.execute(
        "SELECT player_name AS name, message FROM support_blessings WHERE player_id != ? ORDER BY created_at ASC",
        (pid,),
    ).fetchall()
    pool = [{"name": r["name"], "message": r["message"], "isHost": False} for r in rows]
    rng = random.Random(pid or "default")
    rng.shuffle(pool)
    picked = pool[:5]
    host_idx = 0
    while len(picked) < 5:
        picked.append({
            "name": "群主",
            "message": HOST_FALLBACK_MESSAGES[host_idx % len(HOST_FALLBACK_MESSAGES)],
            "isHost": True,
        })
        host_idx += 1
    return picked


FACE_STEMS = {
    "raiden-shogun", "tartaglia", "nahida", "zhongli", "kaedehara-kazuha", "hu-tao",
    "kamisato-ayaka", "yelan", "wanderer", "xiao", "venti", "yae-miko", "ganyu",
    "alhaitham", "nilou", "yoimiya", "eula", "anastasya", "danica", "shenhe", "furina", "keqing", "columbina", "sandrone", "barbara", "noelle",
    "bennett", "xingqiu", "xiangling", "fischl", "sucrose", "layla",
    "kuki-shinobu", "faruzan", "yaoyao", "ningguang"
}


def _item_catalog():
    cat = {GOLD_ITEM["id"]: dict(GOLD_ITEM, type="character", isCharacter=True)}
    for v in CHARACTER_5_POOL.values():
        cat[v["id"]] = v
    for v in PURPLE_POOL:
        cat[v["id"]] = v
    for v in BLUE_POOL:
        cat[v["id"]] = v
    return cat


ITEM_CATALOG = _item_catalog()


def build_inventory(conn, pid: str):
    rows = conn.execute(
        "SELECT item_id, COUNT(*) AS cnt, MIN(created_at) AS first_time FROM pull_history WHERE player_id = ? GROUP BY item_id",
        (pid,),
    ).fetchall()
    inv = []
    for r in rows:
        meta = ITEM_CATALOG.get(r["item_id"])
        if not meta:
            continue
        art = meta.get("art", "")
        m = re.search(r"/([a-z0-9_-]+)\.webp$", art, re.I)
        stem = m.group(1).lower() if m else ""
        is_char = bool(meta.get("isCharacter") or meta.get("type") == "character" or meta.get("id") == "gold_kfc")
        face = f"assets/gi/faces/{stem}.webp" if (is_char and stem in FACE_STEMS) else art
        inv.append({
            "id": meta["id"],
            "name": meta["name"],
            "shortName": meta.get("shortName", meta["name"]),
            "rarity": meta["rarity"],
            "type": "character" if is_char else "weapon",
            "vision": meta.get("vision") or meta.get("element") or "",
            "weaponType": meta.get("weaponType") or "",
            "art": art,
            "face": face,
            "hasFace": bool(is_char and stem in FACE_STEMS),
            "elementBg": meta.get("elementBg") or "",
            "desc": meta.get("desc") or "",
            "winDesc": meta.get("winDesc") or "",
            "count": r["cnt"],
            "firstTime": r["first_time"],
        })
    inv.sort(key=lambda x: (-x["rarity"], -x["count"], x["firstTime"]))
    return inv


def now_str():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def gen_code():
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "KFC-50-" + "".join(random.choice(chars) for _ in range(4))


@contextmanager
def get_db():
    # SQLite's transaction context commits or rolls back but leaves the handle open.
    with closing(sqlite3.connect(DB_PATH, timeout=10)) as conn, conn:
        conn.row_factory = sqlite3.Row
        yield conn


def init_db():
    with open(os.path.join(ROOT_DIR, "schema.sql"), "r", encoding="utf-8") as f:
        schema = f.read()
    with get_db() as conn:
        conn.executescript(schema)
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(players)").fetchall()]
        if "nier_claimed" not in cols:
            conn.execute("ALTER TABLE players ADD COLUMN nier_claimed INTEGER NOT NULL DEFAULT 0")
        if "nier_declined" not in cols:
            conn.execute("ALTER TABLE players ADD COLUMN nier_declined INTEGER NOT NULL DEFAULT 0")
        if "donated_support" not in cols:
            conn.execute("ALTER TABLE players ADD COLUMN donated_support INTEGER NOT NULL DEFAULT 0")


class WishHandler(BaseHTTPRequestHandler):
    def send_json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/state":
            qs = urllib.parse.parse_qs(parsed.query)
            pid = (qs.get("playerId", [""])[0]).strip()[:64]
            raw_name = (qs.get("playerName", [""])[0]).strip()[:16]
            valid_name = raw_name if (raw_name and raw_name != "旅行者") else ""
            if not pid:
                return self.send_json({"error": "missing playerId"}, 400)
            now = now_str()
            with get_db() as conn:
                if valid_name:
                    conn.execute(
                        "INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at) VALUES (?, ?, ?, 0, 0, 0, 0, ?)",
                        (pid, valid_name, DEFAULT_FATES, now),
                    )
                    conn.execute("UPDATE players SET player_name = ?, updated_at = ? WHERE player_id = ?", (valid_name, now, pid))
                p = conn.execute(
                    "SELECT player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?",
                    (pid,),
                ).fetchone()
                if not p:
                    p = {
                        "player_id": pid, "player_name": "", "fates": DEFAULT_FATES,
                        "total_pulls": 0, "nier_claimed": 0, "nier_declined": 0, "donated_support": 0,
                    }
                kfc_hit = conn.execute("SELECT 1 FROM pull_history WHERE player_id = ? AND item_id = 'gold_kfc' LIMIT 1", (pid,)).fetchone()
                helpers = get_helpers_for(conn, pid)
                donor_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM support_blessings").fetchone()["cnt"]
                hist = [dict(r) for r in conn.execute(
                    "SELECT rarity, item_name AS name, player_name AS player, created_at AS time FROM pull_history WHERE player_id = ? ORDER BY id DESC LIMIT 100",
                    (pid,),
                ).fetchall()]
                inv = build_inventory(conn, pid)
            return self.send_json({
                "playerId": p["player_id"],
                "playerName": p["player_name"],
                "fates": p["fates"],
                "totalPulls": p["total_pulls"],
                "maxBudget": MAX_BUDGET_PULLS,
                "nierClaimed": p["nier_claimed"] or 0,
                "nierDeclined": bool(p["nier_declined"]),
                "donatedSupport": bool(p["donated_support"]),
                "wonKfc": bool(kfc_hit),
                "helpers": helpers,
                "donorCount": donor_cnt,
                "history": hist,
                "inventory": inv,
            })

        rel = parsed.path.lstrip("/") or "index.html"
        if rel == "replay":
            rel = "replay.html"
        file_path = os.path.normpath(os.path.join(PUBLIC_DIR, rel))
        if not file_path.startswith(PUBLIC_DIR) or not os.path.isfile(file_path):
            self.send_error(404)
            return

        size = os.path.getsize(file_path)
        ctype = mimetypes.guess_type(file_path)[0] or "application/octet-stream"
        range_hdr = self.headers.get("Range")
        if range_hdr:
            m = re.match(r"bytes=(\d+)-(\d*)", range_hdr)
            if m:
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else size - 1
                end = min(end, size - 1)
                length = end - start + 1
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(length))
                self.end_headers()
                with open(file_path, "rb") as f:
                    f.seek(start)
                    self.wfile.write(f.read(length))
                return

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(size))
        self.end_headers()
        with open(file_path, "rb") as f:
            self.wfile.write(f.read())

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return self.send_json({"error": "invalid json"}, 400)

        if parsed.path == "/api/wish":
            pid = str(body.get("playerId", "")).strip()[:64]
            pname = str(body.get("playerName", "")).strip()[:16]
            count = 10 if body.get("count") == 10 else 1
            if not pid:
                return self.send_json({"error": "missing playerId"}, 400)
            if not pname or pname == "旅行者":
                return self.send_json({"error": "invalid_nickname", "message": "“旅行者”为无效名称，请先设置你的真实昵称"}, 400)

            now = now_str()
            with get_db() as conn:
                conn.execute(
                    "INSERT OR IGNORE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at) VALUES (?, ?, ?, 0, 0, 0, 0, ?)",
                    (pid, pname, DEFAULT_FATES, now),
                )
                cur = conn.execute(
                    "UPDATE players SET fates = fates - ?, total_pulls = total_pulls + ?, player_name = ?, updated_at = ? WHERE player_id = ? AND fates >= ?",
                    (count, count, pname, now, pid, count),
                )
                if cur.rowcount == 0:
                    p = conn.execute("SELECT fates FROM players WHERE player_id = ?", (pid,)).fetchone()
                    return self.send_json({"error": "insufficient_fates", "fates": p["fates"] if p else 0}, 400)

                after_deduct = conn.execute("SELECT fates, total_pulls FROM players WHERE player_id = ?", (pid,)).fetchone()
                ten_pull_num = (after_deduct["total_pulls"] + 9) // 10

                # Phase 1: 4-player fair 25% Crazy Thursday lottery (4th player 100% if first 3 missed)
                kfc_gold_idx = -1
                kfc_vcode = None
                conn.execute("UPDATE global_pool SET total_pulls = total_pulls + ? WHERE id = 1", (count,))
                pool = conn.execute("SELECT total_pulls, gold_target_pull, gold_claimed FROM global_pool WHERE id = 1").fetchone()
                if pool and pool["gold_claimed"] == 0:
                    winner_slot = pool["gold_target_pull"]
                    if winner_slot < 1 or winner_slot > 4:
                        winner_slot = random.randint(1, 4)
                        conn.execute("UPDATE global_pool SET gold_target_pull = ? WHERE id = 1", (winner_slot,))
                    rank_row = conn.execute(
                        "SELECT COUNT(*) AS rk FROM players WHERE total_pulls > 0 AND rowid <= (SELECT rowid FROM players WHERE player_id = ?)",
                        (pid,),
                    ).fetchone()
                    player_rank = rank_row["rk"] if rank_row else 1
                    is_chosen_player = (player_rank == winner_slot) or (player_rank >= 4)
                    if is_chosen_player:
                        if count == 10:
                            drop_prob = 1.0 if ten_pull_num >= 4 else 1.0 / (5 - ten_pull_num)
                        else:
                            rem_pulls = max(1, 41 - after_deduct["total_pulls"])
                            drop_prob = 1.0 / rem_pulls
                        if random.random() < drop_prob:
                            code = gen_code()
                            c = conn.execute(
                                "UPDATE global_pool SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ? WHERE id = 1 AND gold_claimed = 0",
                                (pname, pid, code, now),
                            )
                            if c.rowcount == 1:
                                kfc_gold_idx = random.randint(0, count - 1)
                                kfc_vcode = code

                # Phase 2: 1st 10-pull fixed no-gold (unless Crazy Thursday); 2nd..9th either no-gold or unique 7-gold C6
                target_c6 = None
                if count == 10 and kfc_gold_idx == -1 and ten_pull_num >= 2:
                    own_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM c6_claims WHERE player_id = ?", (pid,)).fetchone()["cnt"]
                    if own_cnt == 0:
                        if ten_pull_num >= 4:
                            should_c6 = True
                        elif ten_pull_num == 3:
                            should_c6 = random.random() < 0.65
                        else:
                            should_c6 = random.random() < 0.50
                    else:
                        should_c6 = random.random() < 0.48
                    if should_c6:
                        target_c6 = claim_unique_c6(conn, pid, pname, now)

                results = []
                bonus_total = 0

                if target_c6:
                    slots = ["char5"] * 7 + [
                        "purple" if (k == 0 or random.random() < 0.25) else "blue"
                        for k in range(3)
                    ]
                    random.shuffle(slots)

                    copy_count = 0
                    for slot in slots:
                        bonus = 0
                        if slot == "char5":
                            copy_count += 1
                            constellation = copy_count - 1
                            if constellation == 0:
                                c_label = "获得角色（本体）"
                            elif constellation == 6:
                                c_label = "命之座 第6层 · 出金达成！"
                            else:
                                c_label = f"命之座 第{constellation}层"
                            item = dict(
                                target_c6,
                                constellation=constellation,
                                constellationLabel=c_label,
                                time=now,
                                player=pname,
                            )
                        elif slot == "purple":
                            pick = random.choice(PURPLE_POOL)
                            item = dict(pick, time=now, player=pname)
                            if pick.get("givesBonusFates"):
                                bonus = random.choice([1, 2])
                                bonus_total += bonus
                        else:
                            pick = random.choice(BLUE_POOL)
                            item = dict(pick, time=now, player=pname)
                        item["bonusFates"] = bonus
                        results.append(item)
                else:
                    has_4_plus = False
                    for i in range(count):
                        bonus = 0
                        if i == kfc_gold_idx:
                            item = dict(GOLD_ITEM, verifyCode=kfc_vcode, time=now, player=pname)
                            has_4_plus = True
                        else:
                            force_4 = (count == 10 and i == 9 and not has_4_plus)
                            if force_4 or random.random() < 0.16:
                                pick = random.choice(PURPLE_POOL)
                                item = dict(pick, time=now, player=pname)
                                has_4_plus = True
                                if pick.get("givesBonusFates"):
                                    bonus = random.choice([1, 2])
                                    bonus_total += bonus
                            else:
                                pick = random.choice(BLUE_POOL)
                                item = dict(pick, time=now, player=pname)
                        item["bonusFates"] = bonus
                        results.append(item)

                for item in results:
                    hist_name = item["name"]
                    conn.execute(
                        "INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                        (pid, pname, item["rarity"], item["id"], hist_name, now),
                    )

                if bonus_total > 0:
                    rem = max(0, MAX_BUDGET_PULLS - (after_deduct["total_pulls"] + after_deduct["fates"]))
                    capped = min(bonus_total, rem)
                    if capped > 0:
                        conn.execute("UPDATE players SET fates = fates + ?, updated_at = ? WHERE player_id = ?", (capped, now, pid))

                p = conn.execute(
                    "SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?",
                    (pid,),
                ).fetchone()
                kfc_hit = conn.execute("SELECT 1 FROM pull_history WHERE player_id = ? AND item_id = 'gold_kfc' LIMIT 1", (pid,)).fetchone()
                helpers = get_helpers_for(conn, pid)
                donor_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM support_blessings").fetchone()["cnt"]
                hist = [dict(r) for r in conn.execute(
                    "SELECT rarity, item_name AS name, player_name AS player, created_at AS time FROM pull_history WHERE player_id = ? ORDER BY id DESC LIMIT 100",
                    (pid,),
                ).fetchall()]
                inv = build_inventory(conn, pid)
            return self.send_json({
                "results": results,
                "fates": p["fates"],
                "totalPulls": p["total_pulls"],
                "maxBudget": MAX_BUDGET_PULLS,
                "nierClaimed": p["nier_claimed"] or 0,
                "nierDeclined": bool(p["nier_declined"]),
                "donatedSupport": bool(p["donated_support"]),
                "wonKfc": bool(kfc_hit),
                "helpers": helpers,
                "donorCount": donor_cnt,
                "history": hist,
                "inventory": inv,
            })

        if parsed.path == "/api/nier":
            pid = str(body.get("playerId", "")).strip()[:64]
            pname = str(body.get("playerName", "旅行者")).strip()[:16] or "旅行者"
            action = body.get("action")
            if not pid:
                return self.send_json({"error": "missing playerId"}, 400)
            now = now_str()
            granted = 0
            with get_db() as conn:
                if action == "accept":
                    p0 = conn.execute("SELECT fates, total_pulls, nier_declined FROM players WHERE player_id = ?", (pid,)).fetchone()
                    if p0 and not p0["nier_declined"]:
                        rem = max(0, MAX_BUDGET_PULLS - (p0["total_pulls"] + p0["fates"]))
                        granted = min(10, rem)
                        if granted > 0:
                            conn.execute(
                                "UPDATE players SET fates = fates + ?, nier_claimed = nier_claimed + 1, updated_at = ? WHERE player_id = ? AND nier_declined = 0 AND (total_pulls + fates + ?) <= ?",
                                (granted, now, pid, granted, MAX_BUDGET_PULLS),
                            )
                elif action == "decline":
                    conn.execute("UPDATE players SET nier_declined = 1, updated_at = ? WHERE player_id = ?", (now, pid))
                elif action == "donate":
                    p0 = conn.execute("SELECT donated_support FROM players WHERE player_id = ?", (pid,)).fetchone()
                    if not p0 or not p0["donated_support"]:
                        msg = str(body.get("message", "")).strip()[:48] or "祝你下一发十连直接出疯狂星期四，冲就完了！"
                        conn.execute(
                            "INSERT OR IGNORE INTO support_blessings (player_id, player_name, message, created_at) VALUES (?, ?, ?, ?)",
                            (pid, pname, msg, now),
                        )
                        conn.execute(
                            "UPDATE players SET donated_support = 1, player_name = ?, updated_at = ? WHERE player_id = ?",
                            (pname, now, pid),
                        )
                else:
                    return self.send_json({"error": "invalid action"}, 400)

                p = conn.execute(
                    "SELECT fates, total_pulls, nier_claimed, nier_declined, donated_support FROM players WHERE player_id = ?",
                    (pid,),
                ).fetchone()
                helpers = get_helpers_for(conn, pid)
                donor_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM support_blessings").fetchone()["cnt"]
            return self.send_json({
                "ok": True,
                "granted": granted,
                "fates": p["fates"] if p else 0,
                "totalPulls": p["total_pulls"] if p else 0,
                "maxBudget": MAX_BUDGET_PULLS,
                "nierClaimed": p["nier_claimed"] if p else 0,
                "nierDeclined": bool(p["nier_declined"]) if p else False,
                "donatedSupport": bool(p["donated_support"]) if p else False,
                "helpers": helpers,
                "donorCount": donor_cnt,
            })

        if parsed.path == "/api/admin":
            if body.get("key") != ADMIN_KEY:
                return self.send_json({"error": "unauthorized"}, 401)
            action = body.get("action", "status")
            with get_db() as conn:
                if action == "reset":
                    target = random.randint(1, 4)
                    conn.execute(
                        "UPDATE global_pool SET total_pulls = 0, gold_target_pull = ?, gold_claimed = 0, winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL WHERE id = 1",
                        (target,),
                    )
                    conn.execute("DELETE FROM players")
                    conn.execute("DELETE FROM c6_claims")
                    conn.execute("DELETE FROM support_blessings")
                    conn.execute("DELETE FROM pull_history")
                elif action == "add_fates":
                    pid = str(body.get("playerId", "")).strip()
                    raw_amt = int(body.get("amount", 10) or 10)
                    amt = max(10, round(raw_amt / 10) * 10)
                    if not pid:
                        return self.send_json({"error": "missing playerId"}, 400)
                    conn.execute(
                        "UPDATE players SET fates = fates + ?, updated_at = ? WHERE player_id = ?",
                        (amt, now_str(), pid),
                    )
                elif action == "add_fates_all":
                    raw_amt = int(body.get("amount", 10) or 10)
                    amt = max(10, round(raw_amt / 10) * 10)
                    conn.execute(
                        "UPDATE players SET fates = fates + ?, updated_at = ?",
                        (amt, now_str()),
                    )
                elif action == "archive_player":
                    pid = str(body.get("playerId", "")).strip()
                    if not pid:
                        return self.send_json({"error": "missing playerId"}, 400)
                    p_row = conn.execute("SELECT * FROM players WHERE player_id = ?", (pid,)).fetchone()
                    if not p_row:
                        return self.send_json({"error": "player_not_found"}, 404)
                    p_dict = dict(p_row)
                    c6_rows = [dict(r) for r in conn.execute("SELECT * FROM c6_claims WHERE player_id = ?", (pid,)).fetchall()]
                    b_row = conn.execute("SELECT * FROM support_blessings WHERE player_id = ?", (pid,)).fetchone()
                    h_rows = [dict(r) for r in conn.execute(
                        "SELECT player_id, player_name, rarity, item_id, item_name, created_at FROM pull_history WHERE player_id = ? ORDER BY id ASC",
                        (pid,),
                    ).fetchall()]
                    pool_row = conn.execute("SELECT * FROM global_pool WHERE id = 1").fetchone()
                    gold_win = None
                    if pool_row and pool_row["gold_claimed"] == 1 and pool_row["winner_player_id"] == pid:
                        gold_win = {
                            "winner_name": pool_row["winner_name"],
                            "winner_player_id": pool_row["winner_player_id"],
                            "verify_code": pool_row["verify_code"],
                            "claimed_at": pool_row["claimed_at"],
                        }
                    snap = {
                        "player": p_dict,
                        "c6Claims": c6_rows,
                        "blessing": dict(b_row) if b_row else None,
                        "history": h_rows,
                        "goldWin": gold_win,
                    }
                    conn.execute(
                        "INSERT INTO player_backups (player_id, player_name, total_pulls, fates, won_kfc, c6_count, snapshot_json, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (pid, p_dict["player_name"], p_dict["total_pulls"], p_dict["fates"], 1 if gold_win else 0, len(c6_rows), json.dumps(snap, ensure_ascii=False), now_str()),
                    )
                    conn.execute("DELETE FROM pull_history WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM c6_claims WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM support_blessings WHERE player_id = ?", (pid,))
                    conn.execute("DELETE FROM players WHERE player_id = ?", (pid,))
                    if gold_win:
                        conn.execute(
                            "UPDATE global_pool SET total_pulls = MAX(0, total_pulls - ?), gold_claimed = 0, winner_name = NULL, winner_player_id = NULL, verify_code = NULL, claimed_at = NULL WHERE id = 1",
                            (p_dict["total_pulls"] or 0,),
                        )
                    elif (p_dict["total_pulls"] or 0) > 0:
                        conn.execute(
                            "UPDATE global_pool SET total_pulls = MAX(0, total_pulls - ?) WHERE id = 1",
                            (p_dict["total_pulls"] or 0,),
                        )
                elif action == "restore_player":
                    bid = int(body.get("backupId", 0) or 0)
                    if not bid:
                        return self.send_json({"error": "missing backupId"}, 400)
                    b_rec = conn.execute("SELECT * FROM player_backups WHERE id = ?", (bid,)).fetchone()
                    if not b_rec:
                        return self.send_json({"error": "backup_not_found"}, 404)
                    snap = json.loads(b_rec["snapshot_json"])
                    p = snap["player"]
                    existing = conn.execute("SELECT total_pulls FROM players WHERE player_id = ?", (p["player_id"],)).fetchone()
                    prev_pulls = existing["total_pulls"] if existing else 0
                    conn.execute(
                        "INSERT OR REPLACE INTO players (player_id, player_name, fates, total_pulls, nier_claimed, nier_declined, donated_support, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (p["player_id"], p["player_name"], p.get("fates", 10), p.get("total_pulls", 0), p.get("nier_claimed", 0), p.get("nier_declined", 0), p.get("donated_support", 0), p.get("updated_at") or now_str()),
                    )
                    for c in snap.get("c6Claims") or []:
                        conn.execute(
                            "INSERT OR IGNORE INTO c6_claims (char_key, player_id, player_name, claimed_at) VALUES (?, ?, ?, ?)",
                            (c["char_key"], c["player_id"], c["player_name"], c.get("claimed_at") or now_str()),
                        )
                    if snap.get("blessing"):
                        bl = snap["blessing"]
                        conn.execute(
                            "INSERT OR REPLACE INTO support_blessings (player_id, player_name, message, created_at) VALUES (?, ?, ?, ?)",
                            (bl["player_id"], bl["player_name"], bl["message"], bl.get("created_at") or now_str()),
                        )
                    conn.execute("DELETE FROM pull_history WHERE player_id = ?", (p["player_id"],))
                    for h in snap.get("history") or []:
                        conn.execute(
                            "INSERT INTO pull_history (player_id, player_name, rarity, item_id, item_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            (h["player_id"], h["player_name"], h["rarity"], h["item_id"], h["item_name"], h.get("created_at") or now_str()),
                        )
                    pulls_delta = (p.get("total_pulls", 0) or 0) - prev_pulls
                    if pulls_delta != 0:
                        conn.execute("UPDATE global_pool SET total_pulls = MAX(0, total_pulls + ?) WHERE id = 1", (pulls_delta,))
                    if snap.get("goldWin"):
                        gw = snap["goldWin"]
                        conn.execute(
                            "UPDATE global_pool SET gold_claimed = 1, winner_name = ?, winner_player_id = ?, verify_code = ?, claimed_at = ? WHERE id = 1 AND gold_claimed = 0",
                            (gw["winner_name"], gw["winner_player_id"], gw["verify_code"], gw.get("claimed_at") or now_str()),
                        )
                    conn.execute("DELETE FROM player_backups WHERE id = ?", (bid,))

                pool = dict(conn.execute("SELECT * FROM global_pool WHERE id = 1").fetchone())
                p_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM players").fetchone()["cnt"]
                d_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM support_blessings").fetchone()["cnt"]
                c_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM c6_claims").fetchone()["cnt"]
                players_list = [dict(r) for r in conn.execute(
                    """SELECT p.player_id, p.player_name, p.fates, p.total_pulls, p.nier_claimed,
                              p.nier_declined, p.donated_support, p.updated_at,
                              COALESCE(SUM(CASE WHEN h.rarity = 5 THEN 1 ELSE 0 END), 0) AS star5_cnt,
                              COALESCE(SUM(CASE WHEN h.rarity = 4 THEN 1 ELSE 0 END), 0) AS star4_cnt,
                              COALESCE(MAX(CASE WHEN h.item_id = 'gold_kfc' THEN 1 ELSE 0 END), 0) AS won_kfc
                       FROM players p
                       LEFT JOIN pull_history h ON p.player_id = h.player_id
                       GROUP BY p.player_id
                       ORDER BY p.rowid ASC"""
                ).fetchall()]
                c6_list = [dict(r) for r in conn.execute(
                    "SELECT char_key, player_name, claimed_at FROM c6_claims ORDER BY claimed_at DESC"
                ).fetchall()]
                blessing_list = [dict(r) for r in conn.execute(
                    "SELECT player_name, message, created_at FROM support_blessings ORDER BY created_at DESC"
                ).fetchall()]
                history_list = [dict(r) for r in conn.execute(
                    "SELECT id, player_name, rarity, item_id, item_name, created_at FROM pull_history ORDER BY id DESC LIMIT 200"
                ).fetchall()]
                backups_list = [dict(r) for r in conn.execute(
                    "SELECT id, player_id, player_name, total_pulls, fates, won_kfc, c6_count, archived_at FROM player_backups ORDER BY id DESC LIMIT 100"
                ).fetchall()]
            return self.send_json({
                "pool": pool,
                "playerCount": p_cnt,
                "donorCount": d_cnt,
                "c6Count": c_cnt,
                "players": players_list,
                "c6Claims": c6_list,
                "blessings": blessing_list,
                "history": history_list,
                "backups": backups_list,
            })

        if parsed.path == "/api/replay":
            action = body.get("action", "upload")
            with get_db() as conn:
                conn.execute(
                    """CREATE TABLE IF NOT EXISTS replay_chunks (
                         id INTEGER PRIMARY KEY AUTOINCREMENT,
                         session_id TEXT NOT NULL,
                         player_id TEXT NOT NULL,
                         player_name TEXT NOT NULL DEFAULT '旅行者',
                         chunk_index INTEGER NOT NULL,
                         events_json TEXT NOT NULL,
                         created_at TEXT NOT NULL
                       )"""
                )
                if action == "upload":
                    sid = str(body.get("sessionId", "")).strip()[:80]
                    pid = str(body.get("playerId", "anon")).strip()[:64]
                    pname = str(body.get("playerName", "旅行者")).strip()[:24] or "旅行者"
                    cidx = max(0, int(body.get("chunkIndex", 0) or 0))
                    evs = body.get("events") if isinstance(body.get("events"), list) else []
                    if not sid or not evs:
                        return self.send_json({"ok": True, "skipped": True})
                    ev_json = json.dumps(evs, ensure_ascii=False)
                    if len(ev_json) > 900000:
                        return self.send_json({"error": "chunk_too_large"}, 413)
                    conn.execute(
                        "INSERT INTO replay_chunks (session_id, player_id, player_name, chunk_index, events_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                        (sid, pid, pname, cidx, ev_json, now_str()),
                    )
                    if pname and pname != "旅行者":
                        conn.execute(
                            "UPDATE replay_chunks SET player_name = ? WHERE session_id = ? AND player_name = '旅行者'",
                            (pname, sid),
                        )
                    return self.send_json({"ok": True, "saved": len(evs)})

                if body.get("key") != ADMIN_KEY:
                    return self.send_json({"error": "unauthorized"}, 401)

                if action == "list":
                    rows = [dict(r) for r in conn.execute(
                        """SELECT session_id,
                                  MAX(player_id) AS player_id,
                                  MAX(CASE WHEN player_name != '旅行者' THEN player_name ELSE '旅行者' END) AS player_name,
                                  COUNT(*) AS chunk_count,
                                  SUM(LENGTH(events_json)) AS total_bytes,
                                  MIN(created_at) AS started_at,
                                  MAX(created_at) AS ended_at
                           FROM replay_chunks
                           GROUP BY session_id
                           ORDER BY MAX(id) DESC
                           LIMIT 60"""
                    ).fetchall()]
                    return self.send_json({"sessions": rows})

                if action == "get":
                    sid = str(body.get("sessionId", "")).strip()
                    if not sid:
                        return self.send_json({"error": "missing sessionId"}, 400)
                    rows = conn.execute(
                        "SELECT chunk_index, events_json, player_name FROM replay_chunks WHERE session_id = ? ORDER BY chunk_index ASC, id ASC",
                        (sid,),
                    ).fetchall()
                    merged = []
                    pname = "旅行者"
                    for r in rows:
                        if r["player_name"] and r["player_name"] != "旅行者":
                            pname = r["player_name"]
                        try:
                            arr = json.loads(r["events_json"])
                            if isinstance(arr, list):
                                merged.extend(arr)
                        except Exception:
                            pass
                    merged.sort(key=lambda e: e.get("timestamp", 0))
                    return self.send_json({"sessionId": sid, "playerName": pname, "eventCount": len(merged), "events": merged})

                if action == "delete":
                    sid = str(body.get("sessionId", "")).strip()
                    if sid == "ALL":
                        conn.execute("DELETE FROM replay_chunks")
                    elif sid:
                        conn.execute("DELETE FROM replay_chunks WHERE session_id = ?", (sid,))
                    return self.send_json({"ok": True})

                return self.send_json({"error": "invalid action"}, 400)

        self.send_error(404)


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "8080"))
    print(f"2027 新年祈愿本地服务已启动，端口：{port}")
    print("回放控制台：/replay，使用 ADMIN_KEY 登录")
    ThreadingHTTPServer(("0.0.0.0", port), WishHandler).serve_forever()

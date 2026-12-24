'use strict';

const db = require('./db');
const { ensureCategories } = require('./models');

const daysAgo = (days, hour = 21) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, 24, 0, 0);
  return date.toISOString();
};

const POSTS = [
  {
    slug: 'hello-yuhexuan',
    title: '你好，雨弦轻站',
    summary: '一次很小声的开场：这里会有随笔、有照片、有账本，也有一些没头没尾的想法。',
    tags: ['随笔', '站点'],
    pinned: true,
    days: 0,
    content: `傍晚六点半，天从橘色慢慢变成紫色。我坐在窗边，忽然很想有一个自己的地方。

不是朋友圈，不是任何一个会被算法推送的广场，而是一个安静的小站：推门进来，只有几篇文章、一本账、和一盏一直亮着的灯。

于是有了**雨弦轻站**。

## 这里会有什么

- **随笔**：写写天气、街道、看完的书和突然冒出来的念头。
- **账本**：记录每天的花销，看看钱都流向了哪里。
- **留言板**：如果你路过，欢迎留下一点痕迹。

## 为什么叫「轻站」

「轻」是轻一点的轻。生活已经够重了，希望这个地方能让人喘口气：字不必多，账不必复杂，页面打开要快，读完要觉得舒服。

> 愿我们都能在忙碌里，留一点轻。

## 关于技术

站点用 Node.js 写成，数据放在自己的服务器上，没有广告，也不追踪你。以后会慢慢加东西：相册、书单、更细的账本统计……想到什么就加什么。

如果你愿意，注册一个账号，就可以使用自己的账本，也可以在文章下面留言。

欢迎来玩。🌙`,
  },
  {
    slug: 'writing-in-the-rain',
    title: '在雨天写字',
    summary: '雨声是一种白噪音，也是一把椅子。坐下来，很多话就自己出来了。',
    tags: ['随笔', '生活'],
    pinned: false,
    days: 7,
    content: `杭州的雨下了一整天。

雨落在空调外机上，是「嗒、嗒」的；落在楼下的香樟叶上，是「沙沙」的；落在没带伞的人身上，是一阵小跑。我喜欢这种层次感，像一首不需要歌词的歌。

## 写字这件事

以前总觉得，要等到「有东西可写」的时候才动笔。后来发现，写字本身就是那个开关。

- 先写一句今天最想记住的话；
- 再写一件具体的、带温度的小事；
- 最后写一句给明天的自己。

三句话，五分钟。写完不一定好，但心里会安静一点。

## 关于坚持

我不太相信「21 天养成习惯」这种说法。对我来说，能坚持下来的事情，通常都不需要咬牙。

比如泡茶，比如睡前读十页书，比如在这里敲下几行字。它们足够轻，轻到不会成为负担，所以才能一直做下去。

> 写作不是为了让别人看见，而是为了让自己看清。

雨还在下。今天就写到这里。☔️`,
  },
  {
    slug: 'ledger-first-cup',
    title: '记账第一课：从一杯咖啡开始',
    summary: '记账不是为了苛责自己，而是为了看清生活的形状。先记一个月，再谈省钱。',
    tags: ['记账', '生活'],
    pinned: false,
    days: 14,
    content: `我曾经很抗拒记账。

一想到要把每一笔支出都记下来，就觉得麻烦，好像生活被贴上价签。直到有一天，我发现月底账户里少了一千多块，却完全想不起花在哪。

于是我开始了第一次认真记账。

## 第一步：只记，不改

第一个月，我只做一件事：如实记录，不做任何评判。

- 早上的一杯拿铁，记 22 元；
- 地铁通勤，记 5 元；
- 临时起意买的书，记 68 元。

不用分类得很完美，也不用强迫自己节省。记账的第一目的，是**看见**。

## 第二步：给支出分类

一个月后，我把支出分成几类：餐饮、交通、居住、购物、娱乐、学习、人情。分类不用多，五到八类刚好。

分类之后，钱的流向一下子清楚了：原来「餐饮」里，外卖占了七成；原来「购物」大多是深夜下单。

## 第三步：设定一个温柔的预算

预算不是紧箍咒，而是一条提醒线。我给每月餐饮设了一个数，超了就下个月少点两次外卖，仅此而已。

> 记账的意义，不是让每一分钱都紧绷，而是把选择权拿回来。

站点里的「生活账本」就是按这个思路做的：记一笔、看一眼分类、月底回顾。希望它对你也有用。☕️`,
  },
  {
    slug: 'late-autumn-list',
    title: '深秋清单：把生活调成喜欢的频道',
    summary: '换季的时候，总想做一点小小的整理。列一张不着急完成的清单。',
    tags: ['生活', '清单'],
    pinned: false,
    days: 22,
    content: `天气转凉，衣柜、书架、手机相册，都到了该整理的时候。

我列了一张清单，不设截止日期，做到哪算哪。

## 要做的小事

1. 把夏天的衣服收进箱子，顺便丢掉三件不会再有 if 的 T 恤。
2. 给窗台的绿萝换一个更大的盆。
3. 删掉手机里 200 张模糊的截图。
4. 重读《小王子》，只读不写笔记。
5. 找一个晴天，去江边走到天黑。

## 想尝试的新东西

- 学做一次手冲咖啡，接受它可能很难喝。
- 用胶片相机拍完一卷，再去冲洗。
- 给自己做一顿完整的晚饭，从买菜开始。

## 一句话

> 生活不会突然变好，但可以一点点变顺眼。

这个秋天，希望你有热汤、有好梦、有可以慢慢浪费的黄昏。🍂`,
  },
];

function seedForUser(user) {
  const now = new Date().toISOString();
  POSTS.forEach((item) => {
    db.insert('posts', {
      slug: item.slug,
      title: item.title,
      summary: item.summary,
      content: item.content,
      tags: item.tags,
      cover: '',
      status: 'published',
      pinned: Boolean(item.pinned),
      views: Math.floor(Math.random() * 40) + 8,
      authorId: user.id,
      authorName: user.displayName || user.username,
      createdAt: daysAgo(item.days),
      updatedAt: daysAgo(item.days),
    });
  });

  db.insert('messages', {
    userId: user.id,
    name: user.displayName || user.username,
    content: '小站开张啦，欢迎随便坐坐，留下你想说的话。🍵',
    createdAt: now,
  });

  ensureCategories(user.id);
}

module.exports = { seedForUser };

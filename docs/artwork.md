# 追火车 · 插画、字体与地图素材

## 主视觉

标题右侧的远山、桥和列车由 [index.html](../index.html) 中的 `#railPanorama` 绘制。[styles.css](../styles.css) 控制傍晚和月夜两套配色。目的地地图和环线海报使用同一份 SVG 的日间配色。[车头标志](../assets/locomotive.svg) 也使用 SVG。单程行程单沿用项目的[夜车水彩画](../assets/kiki-postcard-hero.jpg)。

目的地和收藏列表使用文字排版。地图上，圆点表示直达城市，数字标记沿途游玩顺序。环线各段在车站处共用切线，虚线连接最后一站与出发地。海报使用同一套路线与地名避让逻辑，取景独立于屏幕缩放和拖动位置。

## 标题字体

[assets/journal.woff2](../assets/journal.woff2) 是 [Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) 的本地可变字体子集。源字体为 `NotoSerifSC-VF.ttf` 2.02，使用 fontTools 保留品牌名和模式标题所需字形及标点字距信息。项目附有[随字体提供的许可声明](../assets/NotoSerifSC-OFL.txt)和[上游许可原文](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/OFL.txt)。添加新标题时请确认相应字形已包含。城市、数字和正文使用系统字体。

## 备用插画

以下五张原画由内置 imagegen 生成，使用 FFmpeg 转为本地 WebP。文件保留作为设计存档，页面和海报均无需加载。

| 项目文件 | 内容 |
| --- | --- |
| [assets/spring-train.webp](../assets/spring-train.webp) | 最初的春日绿皮火车封面 |
| [assets/city-stamps.webp](../assets/city-stamps.webp) | 4 × 4 城市小图，如西安、天津、北京 |
| [assets/travel-stamps.webp](../assets/travel-stamps.webp) | 4 × 4 城市和沿途风景，如广州、成都、重庆 |
| [assets/region-stamps.webp](../assets/region-stamps.webp) | 4 × 4 地域风景，如河西走廊、江南水乡、沿江峡谷 |
| [assets/map-art.webp](../assets/map-art.webp) | 早期的地图装饰图集 |

## 示意地图

沿用项目的 `assets/china-geo.json` 和 `data/city_coords.json`。后者可直接匹配 677 个出发地中的 301 个。新增 [assets/station-points.json](../assets/station-points.json) 仅为地图补齐 376 个出发地和仅作目的地的元龙，原有城市坐标优先。环线计算仍读取原项目的城市坐标。曲线连接起讫点，不能据此判断铁路实际走向。

- 有 376 个补充点来自 wensimehrp 维护的[中国铁路 GTFS](https://github.com/wensimehrp/chinese-railway-gtfs) 的 [coordinates.csv](https://github.com/wensimehrp/chinese-railway-gtfs/blob/main/coordinates.csv)。该项目以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布数据，坐标来源为 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。按站名或主站电报码匹配，统一为项目的经度、纬度顺序，四舍五入至小数点后五位。
- [大柴旦东站](https://zh.wikipedia.org/wiki/大柴旦东站) 沿用坐标表中的旧站名「饮马峡」。另一个补充点取自[天桥站（凤城市）](https://zh.wikipedia.org/wiki/天桥站_%28凤城市%29)的公开坐标，已从度分秒换算为十进制度数。

## 备用插画的生成提示词

下列五段为生成原画时的完整输入，按项目文件列出。仅地图装饰图使用透明背景。

### spring-train.webp

```text
Use case: illustration-story. Asset type: a wide painted banner illustration behind a small travel journal app heading. Landscape aspect ratio 3:1, panoramic. Original, sophisticated and sunny Chinese rail travel art. A nostalgic forest-green Chinese diesel passenger locomotive with ivory horizontal stripe, gold trim, rounded dark windshields, tiny circular headlight and warm vermilion lower bumper, with two attached green passenger cars, in three-quarter perspective, comes round a gentle bend from the far right edge heading towards the lower left. The train nose is at 69% of the image width, 60% of the image height. Whole train confined to rightmost 42%. Behind it are blue-green layered hazy mountains, a few pines, white towering summer cumulus, a small warm persimmon orange sun and 3 tiny swooping birds. Bottom has a thin sweep of sunlit meadow with tiny buttery wildflowers, sloping down to the left. The leftmost 53% of the picture MUST be very light ivory blank paper sky, only wisps of very faint pale washed blue, for later text, gently blending with the right landscape. No subject in left half. Keep the train big, charming, graphic, strongly readable as a small thumbnail, entirely inside the middle 70% vertically. Retro Chinese picture-book, handmade gouache and watercolor on textured ivory paper with fine dark teal colored pencil contours, cheerful blocks of pine green, apricot, sky blue and mustard, subtle print grain. A beautifully composed authentic illustration, bright spring day, crisp, not sepia. Borderless full-bleed. NO lettering or numbers of any kind, NO text, no typography, no symbols, no human, no watermark, no frame. Only the landscape illustration.
```

### city-stamps.webp

```text
Use case: illustration-story. A SQUARE sprite atlas for a premium illustrated Chinese train journey journal. 16 small independent city travel paintings in a precise 4 by 4 square grid. Full bleed, equal sized square panels joined directly edge to edge. Absolutely NO margins, gutters, lettering, labels, captions, text, frames or borders. Four equal columns and four equal rows. Each square must feel like an expertly art directed, colorful hand-painted travel stamp, a recognizable big single central landmark amid scenic nature with a clear silhouette and gently textured paper. Charming lively vintage gouache travel poster miniature with fine dark watercolor pencil detail, natural sunlight, storybook ink and pigment, bold blocks of sky blue, warm vermilion, cream clouds, sage, teal pine green, golden sunshine. Different times of day, distinct colors in adjacent paintings. Keep each readable at 65px.
Top row, left to right: 1. Xi'an's ornate Chinese triple-roofed Bell Tower on tall arch, warm red walls and jade green roofs with a golden apricot sunset. 2. the huge white Tianjin Eye ferris wheel on a bridge and the river with blue sky and cumulus clouds. 3. Beijing's Temple of Heaven blue circular tiled roofs against pale peach sky with flowering branches. 4. blue-green Qinling mountain peaks at Baoji with a tiny golden pagoda and pine.
Second row: 1. a Chinese stone segmental arch bridge with poplars reflected in water like Zhaozhou Bridge. 2. warm vermilion sunrise above blue sea with a few gulls, a sailboat and a green promontory at Qinhuangdao. 3. a traditional red Chinese arched bridge and pagoda in autumn woods, Tangshan. 4. the huge serene carved stone Buddha at Longmen grottoes in Luoyang.
Third row: 1. Taiyuan's Jinci classical Chinese pavilion with weeping willows and reflective water. 2. imperial red walls and golden roofs of Shenyang palace in snow. 3. Hangzhou's West Lake pagoda hills and willow fringed lake with a little boat. 4. Nanchang's red Tengwang tower and river at rosy dusk.
Bottom row: 1. Nanjing's white Sun Yat-sen mausoleum with blue tiled roof on a steep staircase with pine trees. 2. Shanghai skyline with Oriental Pearl tower on the waterfront at sunset. 3. yellow and red Yellow Crane Tower in Wuhan on a hill. 4. a white seagull over blue waves near a fishing boat and a coastal red and white lighthouse.
Do not substitute text for illustrations. No writing of any kind. Each of the 16 panels square, flush tiles, evenly spaced at 25% intervals, no blend between adjacent panels.
```

### travel-stamps.webp

```text
Use case: illustration-story. Asset type: A SQUARE sprite atlas for a premium illustrated Chinese train journey journal. 16 small independent travel paintings in a precise 4 by 4 square grid. Full bleed, equal sized square panels joined directly edge to edge. Absolutely NO margins, gutters, lettering, labels, captions, text, frames or borders. Four equal columns and four equal rows. Each square reads like an expertly art directed, colorful hand-painted travel stamp, a recognizable big single central landmark amid scenic nature with a clear silhouette and gently textured paper. Charming lively vintage gouache travel poster miniature with fine dark watercolor pencil detail, bright natural sunlight, storybook ink and pigment, bold blocks of sky blue, warm vermilion, cream clouds, sage, teal pine green, golden sunshine. Different times of day, distinct colors in adjacent paintings. Legible at 65px. Exactly these:
Top row from left to right: 1. Tall graceful Canton Tower on the waterfront in Guangzhou against soft orange pink sunset sky. 2. a giant panda bear cub eating bamboo on a tree in a lush dark green bamboo forest for Chengdu. 3. brightly illuminated vermilion hillside timber buildings at Hongyadong in Chongqing with gold windows reflected on dark blue river at night. 4. a Chinese traditional fisherman with a small raft on Li River between iconic tall karst peaks in green mist, Guilin.
Second row: 1. white and red Potala palace with mountains and blue cloud sky in Tibet. 2. green pine branches above a sea of mist with a bright red sun over jagged mountain peaks, Huangshan. 3. Suzhou ancient white houses with tiled roofs and an arch bridge over a grand canal, willows. 4. Russian red brick cathedral of Harbin with green onion dome under powder blue sky and snow.
Third row: 1. a pretty white sailboat with Qingdao red rooftops and a turquoise sea. 2. Yellow trees and a pretty traditional scarlet red Chinese pavilion in autumn on Mount Yuelu, Changsha. 3. ancient Chinese drum tower along a canal with a boat under a golden sky. 4. a white stone pagoda on mountainside with colorful pink flowers and snowy peaks in Dali.
Bottom row: 1. palm leaves and coconut trees on a beach with waves and pure turquoise water. 2. grasslands with wildflowers, snow capped mountains, one yurt and a horse. 3. tiny green train winding along a mountain river, red maple trees. 4. white clouds in a blue sky above endless yellow rapeseed flower fields with a white farmhouse and cypress trees.
No writing of any kind. Each panel square, flush tiles, evenly spaced at exactly 25% intervals, no blend between adjacent panels.
```

### region-stamps.webp

```text
Use case: illustration-story. Asset type: A SQUARE sprite atlas for a premium illustrated Chinese train journey journal. 16 small independent travel paintings in a precise 4 by 4 square grid. Full bleed, equal sized square panels joined directly edge to edge. Absolutely NO margins, gutters, lettering, labels, captions, text, frames or borders. Four equal columns and four equal rows. Each square reads like an expertly art directed, colorful hand-painted travel stamp: a big graphic central subject with a clear silhouette amid scenic nature, delicately textured paper. Charming lively vintage gouache travel poster miniatures with fine dark watercolor pencil detail, bright natural sunlight, storybook ink and pigment, bold blocks of sky blue, warm vermilion, cream clouds, sage, teal pine green, golden sunshine. Different times of day and distinct colors in adjacent paintings. Legible at 65px. Exactly these:
Top row, left to right: 1. two camels against golden orange wind swept sand dunes, dramatic blue sky over Silk Road desert. 2. vibrant striped red orange and yellow rainbow mountains at Zhangye in Gansu under puffy clouds. 3. bright turquoise sparkling salt lake with tiny white sand island under jagged snowy western mountains, a white gull. 4. brightly sunlit majestic fortified brown adobe pass with Chinese gate tower at Jiayuguan and a distant snowcapped mountain beyond the ocher walls.
Second row: 1. an iron truss bridge spans the Yellow River at Lanzhou at dusk, amber lights reflecting in the river, bare brown mountains behind. 2. red berries, white snow and evergreens, dark green passenger locomotive emerging from a pine forest after a snowfall, up close. 3. a Chinese countryside landscape of sunlit wheat fields with a scarlet persimmon tree and white farmhouses. 4. the delicate silhouette of a tan many-storied tall traditional Chinese brick pagoda above pink spring blossoms at a temple under a rich sunny blue sky.
Third row: 1. the elegant spiky silhouettes of a modern metropolis on the southern bay, sunset glass skyscrapers above turquoise water and a palm frond. 2. a traditional black-sailed wooden boat with two glowing red lanterns in a narrow blue water town canal at twilight, white houses and reflections. 3. brightly lit tea plantations on emerald terraced hills with little white cottages in morning mist. 4. soaring cliffs either side of the Three Gorges, a small white boat cuts through an epic deep turquoise river.
Bottom row: 1. nostalgic vintage dark green locomotive with gold stripe at a small rural station, round white clock on iron post with no numerals, sunny and bright yellow. 2. a beautiful calm park with swaying willow branches, sky reflected in a lake with round lotus leaves and big pink lotus flowers in sunlight. 3. a tiny red and white Chinese passenger train on a long graceful bridge above a river in the bright persimmon orange setting sun. 4. southern Chinese mountain village: a big dark timber stilt-house with dramatic blue-black tiled roofs and crimson red lanterns surrounded by a lush emerald bamboo forest.
No writing of any kind. Each of the 16 panels square, flush tiles, evenly spaced at exactly 25% intervals. Crisp, bold pigment, rich colors. No blend between adjacent panels.
```

### map-art.webp

```text
Use case: illustration-story. Asset type: decorative miniature illustrations for a hand painted fold-out travel map of China. A square atlas of TWELVE separate isolated map illustration cutouts on a genuinely TRANSPARENT background. Arrange precisely in a regular grid of 3 equal columns and 4 equal rows, each cell landscape. Keep each object separate and CENTERED inside its own cell, plenty of transparent space between subjects and around outer edges. No grid lines, labels, lettering, backdrop, panels, sky, no white sticker border, no cast shadows, no text anywhere. No more than one grouping per cell. Dry watercolor, finely sketched colored pencil and opaque gouache, poetic summery Chinese picture-book style. Artisan travel journal. Simple iconic silhouettes with delicate texture, sage green and muted cool teal with little burnt sienna details, buttery yellow. Draw exactly these 12 small unconnected objects:
Row one: on left, a little cluster of three pointy pale moss green mountain peaks with some hand drawn contour lines and dark green pines at bottom. In center, soft blue layered mountain range with tiny white snowcaps. On right, little group of pine trees and ochre deciduous trees on a mound of grass.
Row two: on left, a horizontal puffy white cloud group with muted pale blue-grey underside shading and thin delicate outline. In center, a tiny antique sailboat with two ivory and burnt orange sails, dark hull, and a few rippling cyan lines under it. On right, a little red and white striped lighthouse on a tiny green rocky island with teal ripples.
Row three: on left, a small traditional Chinese multi-roofed red watchtower on a gray city wall flanked by two trees. In center, a thin winding segment of the Great Wall climbing two green hilltops. On right, a little Chinese southern riverside village of white houses with dark tiled roofs, an arched bridge and two willow trees.
Row four: on left, distant misty overlapping sage hills with a few trees. In center, a couple of blue-green karst hills and a short winding blue river at their base. On right, a tiny alpine mountain meadow with a few dark emerald firs, bushes and yellow daisies.
No other objects. All objects fully visible, consistently drawn and small enough for map symbols. No continuous scenery.
```

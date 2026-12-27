# 牌桌风格与素材

网页的分区和模式映射见 [salons.js](../web/js/shared/salons.js)，桌面材质见 [salons.css](../web/salons.css)。安卓原生菜单在 [WesternHome.kt](../android/app/src/main/kotlin/com/gupc/westernpokerlan/WesternHome.kt) 中使用相同分区和本地贴图。联机只显示支持联机的玩法。吹牛B和麻将馆各保留一个本地入口，进入后再选择具体桌规。分组不改变游戏 ID 和存档键。

| 分区 | 本地玩法 | 材质 | 默认曲库 |
| --- | --- | --- | --- |
| 西部酒馆 | 荒野赌徒、吹牛B纸牌与骰子、快刀戳指缝、多米诺骨牌 | 胡桃木、棕皮革 | 5 首 · 西部吉他、乡村和 8-bit |
| 摩登牌室 | 德州扑克、21 点、桥牌 | 藏蓝皮纹、菱格嵌线 | 4 首 · 摇摆、布鲁斯和钢琴 |
| 中式茶楼 | 斗地主、掼蛋、斗牛、炸金花、拖拉机、升级 80 分 | 红木色边框、青绿桌面 | 4 首 · 琵琶、古筝、二胡和竹笛 |
| 竹影麻将 | 经典、血流成河、红中赖子、武汉卡五星 | 竹青织纹、木质边框 | 4 首 · 慢速拨弦与笛声 |

## 材质出处

以下 4 张 WebP 由 Poly Haven 提供的颜色贴图缩放、压缩而来，加载时在本地叠色。合计 108,778 字节。素材授权见 [Poly Haven 官方许可说明](https://polyhaven.com/license) 和 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。这份说明仅适用于表中列出的贴图。

| 项目文件 | 来源与原图 | 分辨率 |
| --- | --- | --- |
| `web/art/walnut.webp` | [Wood Table 001](https://polyhaven.com/a/wood_table_001) · wood_table_001 | 576 × 576 |
| `web/art/saddle.webp` | [Leather Red 02](https://polyhaven.com/a/leather_red_02) · leather_red_02_coll1 | 384 × 384 |
| `web/art/grain.webp` | [Leather Red 02](https://polyhaven.com/a/leather_red_02) · leather_red_02_coll2 | 384 × 384 |
| `web/art/weave.webp` | [Fabric Pattern 05](https://polyhaven.com/a/fabric_pattern_05) · fabric_pattern_05_col_01 | 384 × 384 |

## 音乐与麻将牌面

[配乐目录和播放器](../web/js/shared/bgm.js) 随包提供 13 首 MP3，另用 Web Audio 实时演奏 4 首。录音统一为 32 kHz、64 kbps、单声道，并做响度调整。文件总计 15,296,526 字节。安卓离线游玩使用和网页相同的默认曲库。

各分区独立打乱播放顺序，播完一轮再重新洗牌，前后两轮的交界处也会避开上一首。已播放或主动跳过的曲目会计入本轮。浏览器和安卓 WebView 在本机保存剩余顺序，和云端牌局存档分开。录音无法解码时会尝试其他曲目，整组录音不可用时回到合成配乐。

### 录音清单与许可

表中链接指向作者的作品页或许可原文。Kevin MacLeod（incompetech.com）的录音依据 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用，处理包括单声道转换、响度调整与 MP3 压缩。另三首来自本地西部配乐合集的 `stylized-original` 目录，按合集随附声明采用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。客户端可从「我的酒馆 → 唱片架」查看曲目和署名。

| 分区 | 名称和来源 | 作者及许可 | 本地文件 |
| --- | --- | --- | --- |
| 西部酒馆 | [Neo Western](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100615) | Kevin MacLeod · CC BY 4.0 | [neo-western.mp3](../web/audio/bgm/western/neo-western.mp3) |
| 西部酒馆 | 荒野开场（Dusty Outlaws Guitar Harmonica） | 西部配乐合集 · CC0 1.0 | [dusty-outlaws.mp3](../web/audio/bgm/western/dusty-outlaws.mp3) |
| 西部酒馆 | [Cattails](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100743) | Kevin MacLeod · CC BY 4.0 | [cattails.mp3](../web/audio/bgm/western/cattails.mp3) |
| 西部酒馆 | [Bama Country](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100359) | Kevin MacLeod · CC BY 4.0 | [bama-country.mp3](../web/audio/bgm/western/bama-country.mp3) |
| 西部酒馆 | 荒野追踪 · 8-bit（Outlaw Trail 8bit） | 西部配乐合集 · CC0 1.0 | [outlaw-trail.mp3](../web/audio/bgm/western/outlaw-trail.mp3) |
| 摩登牌室 | [Porch Blues](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100108) | Kevin MacLeod · CC BY 4.0 | [porch-blues.mp3](../web/audio/bgm/club/porch-blues.mp3) |
| 摩登牌室 | 酒馆牌桌（Saloon Tabletop Shuffle Guitar Harmonica） | 西部配乐合集 · CC0 1.0 | [tabletop-shuffle.mp3](../web/audio/bgm/club/tabletop-shuffle.mp3) |
| 摩登牌室 | [Fig Leaf Rag](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100701) | Kevin MacLeod · CC BY 4.0 | [fig-leaf-rag.mp3](../web/audio/bgm/club/fig-leaf-rag.mp3) |
| 摩登牌室 | [Porch Swing Days - slower](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100715) | Kevin MacLeod · CC BY 4.0 | [porch-swing.mp3](../web/audio/bgm/club/porch-swing.mp3) |
| 中式茶楼 | [Shenyang](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1600066) | Kevin MacLeod · CC BY 4.0 | [shenyang.mp3](../web/audio/bgm/chinese/shenyang.mp3) |
| 中式茶楼 | [Guzheng City](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN2100001) | Kevin MacLeod · CC BY 4.0 | [guzheng-city.mp3](../web/audio/bgm/chinese/guzheng-city.mp3) |
| 竹影麻将 | [Ripples](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100691) | Kevin MacLeod · CC BY 4.0 | [ripples.mp3](../web/audio/bgm/jade/ripples.mp3) |
| 竹影麻将 | [Ishikari Lore](https://incompetech.com/music/royalty-free/index.html?Search=Search&isrc=USUAN1100192) | Kevin MacLeod · CC BY 4.0 | [ishikari-lore.mp3](../web/audio/bgm/jade/ishikari-lore.mp3) |

茶楼另有合成曲《欢快开局》《喜气洋洋》，麻将另有《竹影过窗》《小院听雨》。西部、牌室保留原有合成音色供异常时使用。网页版的 `web/audio/bgm/playlist.json` 与 `web/audio/bgm/doudizhu/playlist.json` 是可选的自备歌单，分别覆盖西部与茶楼，留空则使用以上曲库。

### 麻将牌面

[麻将牌面](../web/js/games/mahjongView.js) 使用内嵌 SVG。筒子用空心圆和双线，条子用竹节和单线。手牌附数字与花色，缩小后仍可按轮廓区分。

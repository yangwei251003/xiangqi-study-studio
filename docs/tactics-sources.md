# 中局战术与阵型专题来源

`public/data/tactics.json` 收录十二类战术，每类五个不同的实战根局面。`public/data/strategies.json` 收录十三个阵型与局势判断专题。每道题从第一着之前的局面开始，给出实际应着和后续展开。战术题内的红黑子力、轮次与合法着法均可在棋盘上复核。

## 赛事依据与讲解

每条记录保存象棋百科全书棋谱仓库的原局链接、赛事、红黑双方、结果及原谱半回合编号。打开来源后，可以从开局走到同一局面。实现提取少量着法事实，练习问题、注释与检验程序由本项目编写。术语参照世界象棋联合会刊载的中文棋学资料。[赛事棋谱仓库](https://www.xqbase.com/xqbase/) · [世象联术语对照](https://www.wxf-xiangqi.org/images/hangzhou-chess/202002_8.pdf#page=17) · [腾挪与顿挫讨论](https://www.wxf-xiangqi.org/images/hangzhou-chess/0126_4-___20161015.pdf#page=23)

- **捉双的实例**。李望祥对张强一局，红先挺七兵引黑车进逼，再挺中兵赶炮。到最后一拍，红兵横到 d5，同时攻到 c5 的车与 d6 的炮。其中较早的根局面用于训练均势求变，战术题从能够实施捉双的节点开始。[2004 年象甲原局](https://www.xqbase.com/xqbase/?gameid=3187)
- **多子联攻的实例**。蒋川对李家华一局，f8 献车改变黑将站位，红马配合 f2 炮形成将军，另一马接着照将，原炮最终在 f7 吃车。专题保留七个连续的实战半回合。[2007 年象甲原局](https://www.xqbase.com/xqbase/?gameid=7295)
- **巡河炮的口径**。「沿河十八打」用作巡河炮灵活运用的棋谚。本库选择真实的河沿平炮和兑换实战，逐着核对炮架、受攻子及换子后开放的线路。给定棋型没有统一的十八着必走序列。[原局](https://www.xqbase.com/xqbase/?gameid=329) · [巡河炮专题材料](https://www.xiangqiqipu.com/Category/View-32268.html)

## 战术筛选依据

| 主类 | 局面中能检验的事实 |
| --- | --- |
| 抽将 | 先照将，实战解将后确实吃到第二目标。 |
| 闪将 | 遮线子或堵马腿的子移开，另一枚留在原位的子开始照将。 |
| 牵制 | 车或炮与敌将同线，撤掉中间被牵制的大子会暴露将位。 |
| 拦截 | 对方车原本直指目标，插入棋子后这条攻击线中断。 |
| 兑子争先 | 两步完成同值子力交换，下一拍实际照将或产生新的大子威胁。 |
| 弃子抢攻 | 真实献子被接受，随后的实战出现将军及后续攻击，另用引擎检查补偿。 |
| 顿挫 | 原位可以直接到目标格，实战先插入叫将，待对手应对后再到该格。 |
| 等着 | 可往返的缓着保留后续手段。守方改变站位后出现新的将军机会，或原可反吃的守子离开。用固定盘面交换行棋方作反事实比较；各谱只主张所示实战发生了这个变化。 |
| 捉双 | 同一子对两枚大子同时构成攻击，随后实战吃到其中之一。 |
| 串击 | 车沿同一直线先攻前子，对手把前子移开，车沿同线实际吃后子。 |
| 引离 | 被引动的守子先前守护特定目标，离开后失去这一保护，实战随即取子。 |
| 诱入 | 对方被吸引或被逼进入可点名的目标格，随后在该格受制或被吃。 |

## 阵型与局势专题

题目覆盖破担子炮、空头炮防守反击、窝心马解围与进攻、巡河炮、马炮配合、车炮联动、过河兵卒价值、多子联攻、优势换子扩优、均势求变、劣势谋和及中残过渡。每个专题的一段局面讲解对应指定原局。物质数量、有限深度的引擎判断、整盘赛事结果分别保存。「实战走和」并不构成残局例和证明。

## 构建与复核

在同一 Python 环境中安装 `pyffish==0.0.91`。与主项目的 `scripts/library/board.py`、`analysis_engine.py` 配套使用。设置 `XIANGQI_LIBRARY_ENGINE` 为支持中国象棋的 Fairy-Stockfish 14 LargeBoard 可执行文件；当共享脚本位于另一工作树时，通过 `XIANGQI_LIBRARY_SCRIPTS` 指向该目录。

```sh
python scripts/tactics/mine.py ARCHIVE_DIR tactical-candidates.json
python scripts/tactics/plans.py ARCHIVE_DIR strategy-candidates.json
python scripts/tactics/build.py ARCHIVE_DIR tactical-candidates.json public/data/tactics.json
python scripts/tactics/build.py ARCHIVE_DIR strategy-candidates.json public/data/strategies.json --kind strategy
python scripts/tactics/verify.py ARCHIVE_DIR
```

本次选择先比较首着与同一引擎深度下的推荐，再从原局初始局面回放至题目前一着。记录中的 `evidence.root`、`evidence.played` 含根局面行棋方视角的评分、实际分析深度与可回放短变化。经典评估的有限深度搜索属于质量筛查，不能替代职业棋手审稿，也不能证明某着唯一。验收脚本逐条核对根局面、原局前缀、实际续着、局面去重、题量、注释长度，以及两条引擎变化的合法性。

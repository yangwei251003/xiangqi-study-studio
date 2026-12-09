# 开局与赛事棋谱的来历

## 课程里三种线路的读法

「实战全谱」从标准阵列一直走到赛事记录的最后一着。每盘有棋手、日期、轮次、结果、谱页链接和坐标序列的 SHA-256。原谱在认输或议和处结束时，课程也停在该处。52 盘选自 2002–2004 年有明确轮次的记录，全国赛与象甲各 26 盘，共 5,552 个半回合。结果分布为红胜 18、黑胜 15、和局 19。两盘可从第八回合对读。[申鹏对尚威，2003 年全国个人赛第 5 轮](https://www.xqbase.com/xqbase/?gameid=1692) · [景学义对苗永鹏，2004 年象甲第 20 轮](https://www.xqbase.com/xqbase/?gameid=3472)

「开局对照」在 17 章各提供一条十回合主变，以及三至五种出处明确的同局面选择，共 57 个分支。每个分支展示分岔后的五回合。转序的两谱按子力分布和行棋方相同判断。两翼镜像时，棋手和红黑颜色均保持。第一课从第四回合黑方走毕的节点授课。车二平三这一路按教材辨认头两着，随后八个半回合由引擎另算，线路介绍标明分界。[ECCO 原始目录](https://www.xqbase.com/ecco/ecco_contents.htm) · [中炮屏风马分类](https://www.xqbase.com/ecco/ecco_c.htm) · [世界象棋联合会所载教材，第 85、89 页](https://www.wxf-xiangqi.org/images/free_download_books/xiangqi_introduction_chessplayers_20150323.pdf#page=85)

常规开局样本按 ECCO 类别定向搜集，再按实际抵达的局面去重。比例的分母是 1,141 张来源卡中抵达该局面的不同棋局数，每个变例只报告自己的分子与分母。列在同一章的选择可转入另一开局类别。年代和选谱方式都会影响样本分布。敢死炮、铁滑车各取四段可追溯的网络对局与布局谱，未取得足以估计职业赛使用率的比赛样本。[敢死炮主谱](https://www.xqipu.com/qipu/b4be46ba-4651-4596-8330-efea5edd1a06) · [铁滑车主谱](https://www.xqipu.com/qipu/4d572e96-fe80-4544-a265-5b2319fe4c3a)

「另算」记录在指定局面重新计算的候选。52 盘名局设置 156 个对照节点，使用 Fairy-Stockfish 14 大盘经典评估的深度 9、MultiPV 3。17 个开局易错例分别在深度 8、11 重新比较主谱和备选，两次评估均更倾向主谱。第 11 层的分值和续着写入数据，以走子方为视角。分值受引擎、搜索深度与候选集合影响。示例在搜索范围内说明对手可利用的机会；它们没有人类失误频率调查，也没有每个分支全局最优的证明。[Fairy-Stockfish 原始项目](https://github.com/fairy-stockfish/Fairy-Stockfish) · [版本 14](https://github.com/fairy-stockfish/Fairy-Stockfish/releases/tag/fairy_sf_14)

## 编注与权利

本项目自行编选训练节点、转录公开记录中的赛事事实与坐标着法，独立组织分支并生成中文评注。注解比较落子前后的直接攻防、保护、照将和所列续着。几何保护列出能抵达目标的守子，具体交换还需算牵制、将军次序和对手回吃。人类教练尚未逐条审订这批注解。

每条外来谱例保留原来源链接。公开访问页面本身未表明整站棋库、书页、原评注或图像获得再分发许可。仓库的开源授权仅覆盖项目有权许可的部分。构建输入提取棋局元数据与坐标，未打包第三方页面、软件、书页、图片、原作者评注及整站数据库。冷门教学谱只选取解释分岔所需的短段。第三方权利仍归原权利人。按章节追溯全部谱源可查看 [开局数据](../public/data/openings.json) 与 [全谱数据](../public/data/masters.json)。

## 复验

Python 工具只在离线编课时使用。验证环境使用 cchess 1.25.5、pyffish 0.0.91、requests 2.33.1、Beautiful Soup 4.14.3。独立引擎使用官方 Windows 现代指令集大盘文件，SHA-256 为 `09e76dd58fe366c55acc53677599511b8a1ab2ff7724cb248c0bf060a2cfefeb`，单线程、16 MB 哈希、关闭 NNUE。可通过环境变量 `XIANGQI_LIBRARY_ENGINE` 指向已取得的引擎。网页只需生成后的 JSON。

在仓库根目录运行下列命令可用两套规则实现核对交付数据。首次带 `--fetch-missing` 可按所引用的赛事卡补充本地缓存。后续相同缓存可离线验证。若需重新向原站核对，先改用新的临时目录，让操作系统将本次缓存与之前分开。

```sh
python -m pip install cchess==1.25.5 pyffish==0.0.91 requests==2.33.1 beautifulsoup4==4.14.3
python scripts/library/verify_library.py --fetch-missing
```

本批次逐着通过 cchess 合法走子与自陷将军检查。pyffish 对整个序列再次推演，两套实现的终局棋子分布及行棋方一致。共回放 301 条线路、13,015 个半回合，此数包括多条线路重复的共同前缀。另将 52 份全谱整段与原始赛事记录比较，将 65 条常规开局线与实际源谱中同一局面后的续着比较。8 个社区谱短段与坐标转录比较，教材路线核验开头两着和独立计算标注。

完整生成流程先按编号获取锁定样本，再生成两种课程。样本事实缓存保存在操作系统临时目录；公开仓库提交选中来源的编号和讲解结果。

```sh
python scripts/library/fetch_games.py --locked
python scripts/library/compile_masters.py
python scripts/library/curate.py masters
python scripts/library/compile_openings.py
python scripts/library/curate.py openings
python scripts/library/opening_errors.py
python scripts/library/verify_library.py
```


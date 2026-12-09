# 第三方来源

| 部件 | 版本与许可 | 本项目用途 |
| --- | --- | --- |
| [Three.js](https://github.com/mrdoob/three.js/) | MIT。实际版本见 package-lock.json | WebGL 画面与 OrbitControls，棋具几何、木纹和字面由本项目生成 |
| [pikafish-js rules](https://github.com/Maicarons/pikafish-js/tree/3868fdf5ad0a7c5eeefd1dc23479832fadf7aba8/packages/rules) | @pikafish-js/rules 1.0.0，AGPL-3.0-or-later | 规则、走子合法性和中文记谱 |
| [Pikafish](https://github.com/official-pikafish/Pikafish) · [WASM v0.1.0](https://github.com/brianhliou/pikafish-wasm) | 代码 GPL-3.0，NNUE 权重另有许可，商用须获授权 | 本机神经评估与主变搜索。[确切源码、重建方式、权重校验与许可](public/engine/pikafish-v1/README.md) |
| [Fairy-Stockfish WASM](https://github.com/fairy-stockfish/fairy-stockfish.wasm/tree/b2e693ef1e111233ce3fb40685921708b3276ed6) | fairy-stockfish-nnue.wasm 1.1.12，GPL-3.0，上游版本带 AUTHORS 与 Copying.txt | 实时本机象棋搜索，使用经典评估。源码及构建说明在所链上游提交，二进制按锁文件原样复制 |
| [Supabase JS](https://github.com/supabase/supabase-js) | MIT | 学习记录同步、设备或邮箱认证 |
| [微软中文神经语音](https://learn.microsoft.com/azure/ai-services/speech-service/language-support?tabs=tts) | zh-CN-XiaoxiaoNeural | 棋评与报着在微软服务端合成，站内只含生成的音频。录制工具使用 [edge-tts](https://github.com/rany2/edge-tts)，重制脚本见 scripts/record-xiaoxiao.py。 |
| [Vite](https://github.com/vitejs/vite) · [TypeScript](https://github.com/microsoft/TypeScript) | MIT / Apache-2.0 | 开发与构建 |

源码依赖及间接依赖由 npm 锁文件固定。发布版在 `licenses/` 保留直接依赖的许可与声明，在 `engine/vendor/` 保留运行时引擎作者和许可。

走子动效参考了天天象棋的落子声体验、PyChess 中国象棋分析盘的连续位移和起终点标记，以及 SA 象棋开发者对 3D 吃子与语音的说明。本项目的动画曲线、棋盘材质与碰子音效为独立实现。[天天象棋体验记录](https://game.xiaomi.com/viewpoint/1403972829_1646639605648_9) · [PyChess 中国象棋分析盘](https://www.pychess.org/analysis/xiangqi) · [SA 象棋功能说明](https://sachess.com/xiangqi-help/)

跳跃与吃子的节奏另参考了季哥象棋视频约 00:39 处的实战画面。棋子的弧线、投影、冲击波及声音由棋室自行绘制或合成。[季哥象棋对局片段](https://www.douyin.com/video/7684189539657010895)

研读变例时的共同前缀和当前节点设计参考了开源棋类工程的走法树实现。借鉴范围为数据组织思路，界面、棋具与交互由本项目独立实现。[Hnefatafl 的局面树参考](https://github.com/dcampbell24/hnefatafl/blob/e4dc633352c9b0ecaa85524779105ab5effbf11d/src/game_tree.rs)

赛事数据记录棋手、赛事、结果及坐标着法。项目独立编写讲解与练习，原站页面、教材图版和原评注归原权利人。每条棋谱可在界面追溯到原局或教材。数据目录与复验方法见 README 中的三份来源说明。

# Pikafish browser engine

This directory distributes the browser engine and its corresponding source. Engine code is GPL-3.0. The neural weights have their own terms in NNUE-License.md, including permission for commercial use being required. The studio uses the pretrained weights without modification.

* Pikafish source revision [6a59ee2](https://github.com/official-pikafish/Pikafish/tree/6a59ee2f7b105bff64d9efc2692591107787e2b1) is included as pikafish-source.zip. Unzip, apply source.patch in the extracted root with `git apply`, copy build.sh into its `wasm/` directory and run `bash wasm/build.sh` inside the emsdk 3.1.74 environment.
* The WASM, JavaScript loader, native source patch and build script are from [brianhliou/pikafish-wasm v0.1.0](https://github.com/brianhliou/pikafish-wasm/releases/tag/v0.1.0). The studio adapted worker.js to load and verify the local weight chunks. The generated pikafish.js and pikafish.wasm are unmodified.
* The model comes from the [official September 2026 release](https://github.com/official-pikafish/Pikafish/releases/tag/Pikafish-2026-09-06). Concatenate weights/part-0.bin through part-12.bin in numeric order to reconstruct pikafish.nnue. Length 50,706,378 bytes. SHA-256 `7d13d73569a9b571ba0eb20cf1596247bc2a42738967e61afef6482b231e900e`.
* Loader SHA-256 `17bc398028450c4c56df27812324cca8e5af9e2c86662f4a0d7f5b328270df3a`. WASM SHA-256 `b437f89ca16a1ff9181878813d1991f60b22067dca6b3feb79a26033224a83b1`.
缓慢连接按实际收到的字节更新进度。分片失败时自动从同一仓库固定提交的公开镜像重试。镜像只接收静态模型文件请求。

# 独立下载站

2026-10-31：下载站迁入现有公开发行仓库，使用 GitHub Pages：

https://baoxiaopai.github.io/susu-downloads/

静态源码在 BAOXIAOPAI/susu-downloads 仓库 main 分支 docs/，Pages 自动发布该目录。分享网址和二维码均指向此地址；APK 仍在同仓库 Releases。网站及安装包的托管不依赖 GPT / ChatGPT / Sites 账号。仓库保留网站版本历史；寝室业务数据仍在 Supabase，未放入公开仓库。

发布顺序：先上传签署 APK 并核对远端 SHA-256，再修改 docs/latest.json 中的版本、下载地址、大小和校验值，推送 main，等待 Pages 成功。不要只修改网页而未上传对应安装包。

兼容边界：已发出的 0.3.4 APK 内置更新地址仍是旧 chatgpt.site。源码已改为 GitHub Pages，下一次 APK 发布后应用内更新检查与分享入口才会改用新地址。本次不重建同版本 APK；旧站暂时保留，新地址可直接下载现有 0.3.4，不能宣称旧安装包已消除旧更新入口依赖。

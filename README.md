# 苏宿 · 宿舍清洁协作

最新发布的安卓安装包是 **苏宿 CVM 0.3.8 / build 2**。截至 2026 年 12 月 9 日，原 CVM 服务器已停服。该包的多人同步和后台推送依赖原服务器。本机演示仍可从源码运行。[项目状态](CURRENT_STATE.md) · [0.3.8 安装包与发布记录](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)

公开源码中的 CVM 地址、测试 CA、云环境和推送应用标识均为示例值。本机演示可直接运行。自行部署联网版时，请在私有构建副本中统一配置自己的 HTTPS 地址、受信任的 CA、云环境和推送应用，并核对主机公钥。历史 APK 的签名与安装包校验以原发行文件为准。

React Native + Expo 52 + TypeScript 编写的宿舍清洁管理应用。任务按人员顺序轮换，室友发起投票，赞成达到半数（`ceil(N / 2)`）或舍长同意后进入待打扫，完成后记录历史并轮到下一人。

当前交付目标是让用户先体验完整流程，再按实际反馈迭代。Web 和 Android 使用同一套业务代码。

0.3.1 使用任务优先的紧凑首页：打开即可查看任务，新寝室默认空任务，由舍长按需添加。保留暖纸色、衬线标题和手机底部导航；说明与轮值详情按需打开。独立设计稿仍保留在 `front_redesign/`，当前真实应用使用 `src/` 下的 React Native 页面。验收范围见 [项目记录](docs/STATUS.md)。

## 快速体验

历史安卓安装包分别保存在 [CVM 0.3.8 下载页](https://baoxiaopai.github.io/susu-downloads/cvm/) 和 [CloudBase 0.3.7 下载页](https://baoxiaopai.github.io/susu-downloads/)。下方步骤可在电脑上体验本机演示。

普通用户的安装、创建寝室、邀请室友和日常操作见 [用户指南](docs/USER_GUIDE.md)。

使用 Node.js 24.18 和 pnpm 11.5.1：

```bash
pnpm install --frozen-lockfile
pnpm web --host lan --port 8081
```

浏览器打开终端给出的地址。同一 Wi-Fi 下的手机也可以访问电脑的局域网地址，例如 `http://192.168.1.10:8081`。手机无法访问时，检查电脑防火墙、访客 Wi-Fi 隔离和终端显示的地址。

未填写 Supabase 配置时，使用本机演示数据。首次进入后，点击 **“体验602演示寝室”** 即可开始。预置宿舍为 **602 神仙居**，邀请码 **60201**，预设昵称为 **老王 (舍长)、小李、阿强、大明**，PIN 均为 **1234**。在预置宿舍中可点击顶部身份切换室友，模拟多人投票。自己创建的宿舍按昵称和 PIN 登录。

建议先这样体验：切换到阿强发起厕所清洁投票，再切换到大明投赞成票，最后切换到小李完成打扫，查看历史与下一位负责人。刷新网页或重启应用后，数据应保留。

## Supabase 云端体验

工作区已配置云端时，重启开发服务后直接进入云端模式。先选择“创建新宿舍”，设置自己的昵称和 PIN，再把生成的 6 位邀请码分享给室友；室友用各自昵称加入。`60201` 和顶部快捷身份切换只属于本机演示，不能用于真实云端。

其他电脑部署需将 `.env.example` 复制为 `.env.local` 并填写公开配置，不能只克隆仓库就连接同一项目。数据库初始化和已有工作区的验收结果见 [Supabase 接入记录](docs/SUPABASE_SETUP.md)。

## 已有能力与边界

- 宿舍创建、凭邀请码加入、任务创建、排班排序、投票、舍长裁决、完成打扫、清洁历史。
- 本机演示数据持久化到当前浏览器或手机的本地存储；不同设备、不同浏览器和不同网页来源的数据相互独立。清除站点数据或卸载应用会删除本机数据。
- 云端实现使用 Supabase 匿名身份、服务端 PIN 校验、宿舍数据隔离和事务 RPC；需要按 [数据库说明](docs/DATABASE.md) 部署新数据库并开启匿名登录，不能只填 Key。
- CloudBase 0.3.7 云端体验包已开启服务端后台推送，用户同意后登记设备；投票与待办支持系统横幅，结果与完成使用普通渠道。华为厂商通道已启用，工作事项提醒分类已获批；进程清除后的实际送达仍待真机验收。旧 Supabase 体验包仍不承诺可靠后台送达，Web 主要体验应用内提示。
- 群机器人联动、拍照存证和可靠后台推送尚未交付，不作为本轮验收能力。

## 开发检查与打包

```bash
pnpm check
pnpm export:web
pnpm export:android
```

导出目录分别为 `dist/web` 和 `dist/android`。Android 导出只验证 JS/资源打包，**不是可安装 APK**。CloudBase 体验包由 GitHub Actions 构建，使用独立包名 `com.dorm.cleaner.cloudbaseverify` 并沿用 build3 模板测试签名。原 `com.dorm.cleaner.preview` 包使用独立私有签名，两者不能互相覆盖。见 [Android 体验包指南](docs/ANDROID_PREVIEW.md)；EAS 备用路线见 [部署指南](docs/DEPLOY_GUIDE.md)。

GitHub Actions 另建一次性 PostgreSQL 17 测试库，执行云端权限与事务回归，不连接真实 Supabase。已有本地 PostgreSQL 时，可在独立的临时空库运行同一脚本：

```bash
psql 'postgresql://postgres:postgres@127.0.0.1:5432/dorm_cleaner_ci' -v ON_ERROR_STOP=1 -f tests/cloud.integration.sql
```

该脚本会创建模拟的 Supabase 角色、认证表和测试数据，仅适用于可丢弃的测试数据库；不要对生产库或真实 Supabase 项目执行。

## 项目结构

```text
App.tsx                  应用入口与底部导航
src/screens/             加入宿舍、看板、排班、历史
src/components/          任务卡片、投票弹窗、顶部信息
src/context/             会话与实时刷新
src/api/                 本机数据源与 Supabase 数据源
src/utils/               本地存储与通知
docs/DATABASE.sql        新版云端数据库定义
tests/                   业务流程回归测试
.github/workflows/       自动检查
eas.json                 APK / AAB 构建配置
```

`docs/PRD.md` 和 `docs/ARCHITECTURE.md` 保留了最初规划，部分内容属于后续目标；当前能力以本说明和实际验证结果为准。

## 体验反馈

反馈时说明手机型号或浏览器、操作步骤、预期结果和实际结果。优先确认：投票是否实时变化、完成打扫是否只推进一次、刷新后是否保留数据、非舍长是否会看到管理按钮，以及提示是否容易理解。

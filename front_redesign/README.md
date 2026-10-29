# 合住 · 独立前端设计预览

当前是第二版：按用户选择的 Claude 官网方向，采用中文大衬线标题、暖纸底和陶土色动作。第一版已由 `front-redesign-preview.1` 标签保留。

这一目录是供体验、比较的视觉与交互原型。未修改原 App 的 `App.tsx`、`src/`、依赖、环境变量或 Supabase 数据。

## 打开

在项目根目录运行：

```sh
node front_redesign/serve.mjs
```

打开 <http://localhost:8083/>。使用 Node 标准库，无需安装依赖。端口被占用时可以 `PORT=8084 node front_redesign/serve.mjs`。

这是浏览器中的设计原型，使用 HTML/CSS/ES modules 单独呈现，不是原 App 的框架迁移。设计确认后再把组件、样式和交互移植到 Expo / React Native；目前没有生成 APK。

## 体验路线

1. 默认以小李进入 602 演示寝室，点击“我打扫好了”，填写备注并确认；阳台轮到阿强，记录归小李。
2. 卫生间正在投票。小李选择“需要打扫”后达到 2/4 半数，进入待打扫。
3. 右上角头像切换阿强，可完成卫生间；普通室友无法代确认别人的任务。
4. 切换老王体验舍长：新增项目、调整空闲项目顺序、代确认、关闭投票。
5. “记录”切换我的/全部和项目筛选；刷新后仍保留本次演示操作。
6. 点击宿舍名，可复制演示邀请码、查看约定、查看入舍表单或恢复初始演示。

## 范围与数据

- 首次演示有 4 位虚构室友、3 项清洁任务、6 条示例历史。初始状态同时展示待打扫、投票中、目前整洁。
- 独立缓存键：`dorm-cleaner.front-redesign.v1`，仅保存此浏览器里的虚构演示数据。
- 不读取主体 AsyncStorage，不连接 Supabase，不模拟已经邀请、推送或注册成功。
- 入舍页可体验加入/创建表单及校验，但不会创建真实账号或宿舍；请使用虚构 PIN，PIN 不保存或发送。
- 当前只提供浅色主题。原生系统字体缩放、软键盘、安全区和 Android 返回手势仍需移植后真机验收。
- 缓存损坏时保留旧缓存，使用临时演示；只有主动“恢复演示”才替换该原型的缓存。
- 这里的业务模型只服务演示。真实应用的认证、权限、事务仍由原来的 provider/RPC 处理。

## 检查

```sh
node --test front_redesign/model.test.mjs
node --check front_redesign/app.mjs
pnpm check
```

设计依据、实测与未验收项见 [DESIGN.md](./DESIGN.md)。字体来自 Google Fonts 官方 Instrument Sans 与 Noto Serif SC；两个 OFL 许可证均保存在 `assets/`。当前样式层在 `editorial.css`，数据模型与独立存储键保持不变。

# Pixel Journey Desktop

桌面背景级高清像素漫游应用（macOS），基于 **Tauri v2 (Rust) + TypeScript + PixiJS v8** 构建。

## 核心特性

- **桌面背景级形态与性能护栏 (`PerformanceGuard`)**
  - 无边框透明窗口置于普通应用窗口下方，不抢占 Dock 焦点（`ActivationPolicy::Accessory`）。
  - `640×360` 高清逻辑像素画布 + 最近邻整数倍缩放（Nearest-Neighbor）。
  - 全局默认鼠标穿透（`ignoreCursorEvents = true`），仅在主角碰撞盒与右上角复古温度计区域动态开启局部命中检测。
  - 动态帧率控制：活跃推进/景点演出/回放时 `60 FPS`，静默看景自动降至 `18 FPS`。
- **双源推进与平滑缓冲 (`PropulsionScaler`)**
  - 全局纯打字计步（Rust `CGEventTap`），严格过滤 `Cmd/Ctrl+V` 与 `< 80ms` 内突发 `> 15` 字符的批量粘贴，不存储任何文本内容。
  - 隐藏步数接口（`step_bridge.rs`）支持读取本地 JSON 步数快照与调试注入。
  - 所有缩放系数与单日软上限均抽离在 [`config/balance.json`](config/balance.json)。
- **空间触发景点与完整内部演出 (`JourneyDirector` + `LandmarkInteriorStage`)**
  - 走到景点 `triggerTU` 门口精准停靠并切入室内场景；室内演出脱离字数限制按现实时间轴完整播放 `behaviorSequence`，期间打字安全囤积在 `pendingTU`。
- **今日旅途回放与 DLC 跨国航班 (`ReplayRecorder` + `AirportCutsceneStage`)**
  - 轻量轨迹事件记录（不录屏），支持倍速回放并在同步离线步数后顺着新增步数续演。
  - 离线激活码校验（`license_verifier.rs`）：内置示例激活码 `PJ-KYOTO-DEMO`（解锁京都城市包）与 `PJ-BIKE-DEMO`（解锁复古单车坐骑）。
- **实时天气同步与复古像素温度计 (`weather_bridge.rs` + `WeatherEnvironment` + `RetroThermometerHUD`)**
  - 每 30 分钟异步拉取 Open-Meteo 实时天气，断网静默回退，雨天自动切换旅人雨具帧。

## 快速运行

```bash
# 1. 安装前端依赖
npm install

# 2. 浏览器预览模式（含内置菜单栏面板与键盘打字测试）
npm run dev

# 3. 启动完整 macOS Tauri v2 桌面背景应用（需已安装 Rust toolchain）
npm run tauri dev
```

## 外部资产包热插拔

无需修改核心代码，直接向 `packs/maps/<city_id>/`（含 `manifest.json` + `route.json`）或 `packs/mounts/<mount_id>/`（含 `manifest.json` + `mount.json`）放入新目录即可由 `AssetPackRegistry` 自动发现注册。

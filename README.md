<div align="center">

# ✨ WanderDesk

**A cozy, 100% silent typing desktop companion — every word you type moves a little witch across hand-painted anime worlds.**

**一款 100% 静音的治愈系桌面打字伴游应用——你在电脑上敲下的每一个字，都会推动小魔女在手绘动画长卷中前行。**

[![Download on itch.io](https://img.shields.io/badge/Download_FREE-itch.io-FA5C5C?style=for-the-badge&logo=itch.io&logoColor=white)](https://9thpreacher.itch.io/wanderdesk)
[![Watch 60s Trailer](https://img.shields.io/badge/Watch_60s_Trailer-YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/h08JC9rxWpk)
[![Platform](https://img.shields.io/badge/Platform-macOS_%26_Windows-2B3137?style=for-the-badge)](#download--install)
[![100% Silent](https://img.shields.io/badge/Audio-100%25_Silent-2E8B57?style=for-the-badge)](#highlights)

<img src="docs/screenshots/cover.jpg" alt="WanderDesk Chapter I — Sanxingdui" width="860" />

</div>

---

## 🌟 What is WanderDesk?

*Think Bongo Cat meets a Studio Ghibli road trip — right along the bottom of your desktop.*

**WanderDesk** sits transparently at the bottom edge of your screen while you code, write, study, or chat. Every word you type in any app gently walks **Juni** — a clumsy little witch who crash-landed with a broken broom — across seamless, hand-painted anime panoramas filled with lighthearted comedy, ancient legends, and live weather.

### ✨ Highlights

- **⌨️ Typing-Driven Story Journey** — Every word you type moves Juni forward from misty bamboo forests and ancient bronze markets to martial arenas and the towering Bronze Sacred Tree.
- **🔇 100% Silent & Full Mouse Click-Through** — Zero audio, zero pop-ups, zero focus stealing. Comic-style visual popups (`CLUNK!`, `BOING!`, `BONNNNNNNNNG!`) keep it lively while staying 100% office- and library-friendly.
- **🌦️ Live Local Weather & Day/Night Sync** — Automatically matches your real-time local weather and sky (clear, overcast, rain, snow, dusk, night) via Open-Meteo — Juni even opens an umbrella when it rains outside.
- **🔒 Privacy-First (Zero Keylogging)** — WanderDesk **only counts typing rhythm**. It never records, inspects, stores, or uploads what you type.
- **🔥 Playful Desktop HUD Skills** — Trigger Juni's **Mini Fireball** or **Head-Toss Art** directly from the subtle desktop HUD whenever you need a quick smile during work.
- **🌐 Bilingual (`English` & `中文`)** — Switch languages anytime from the menu bar / system tray.

---

## 🖼️ Chapter I: Ancient Sanxingdui (Free & Playable Now!)

<table>
  <tr>
    <td><img src="docs/screenshots/bamboo_typing.jpg" alt="Bamboo Forest Typing" /><br/><sub><b>Every word moves Juni forward</b> through seamless hand-painted panoramas</sub></td>
    <td><img src="docs/screenshots/live_weather_rain.jpg" alt="Live Weather Rain Sync" /><br/><sub><b>Live local weather sync</b> — rain, snow, dusk & umbrella animation</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/market.jpg" alt="Ancient Sanxingdui Market" /><br/><sub><b>Ancient Bronze Market</b> — meet quirky villagers & your tiny floating bronze spirit</sub></td>
    <td><img src="docs/screenshots/arena_fireball.jpg" alt="Sanxingdui Arena Mini Fireball" /><br/><sub><b>Martial Arena Showdown</b> — 100% silent comic popups & Mini Fireball</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/sacred_tree.jpg" alt="Bronze Sacred Tree Finale" width="760" /><br/>
  <sub><b>The Bronze Sacred Tree</b> — awaken the nine sun-birds and earn Juni's first Golden Feather</sub>
</p>

---

## 📥 Download & Install

Pre-built installers for **Chapter I (Sanxingdui)** are available **FREE** on [itch.io](https://9thpreacher.itch.io/wanderdesk):

- **macOS (Apple Silicon — Signed & Apple Notarized)**:
  1. Download `WanderDesk_0.1.0_macOS_arm64.dmg` from [itch.io](https://9thpreacher.itch.io/wanderdesk).
  2. Drag **WanderDesk** into `Applications` and launch.
  3. Grant **Accessibility** permission in `System Settings → Privacy & Security → Accessibility` so WanderDesk can count your typing rhythm across apps (zero keylogging).
- **Windows (x64)**:
  1. Download `WanderDesk_0.1.0_x64-setup.exe` from [itch.io](https://9thpreacher.itch.io/wanderdesk).
  2. Run the installer and launch WanderDesk.

---

## 🗺️ Roadmap

- ✅ **Chapter I — Ancient Sanxingdui** *(Free, Playable Now)*
- 🚧 **Chapter II — Chengdu Panda Base** *(Coming soon as a FREE update!)*
- 🌍 **Chapters III–VI & World Tour** — Jinli Ancient Street, Mt. Siguniang, and a cozy world journey across the **Top 10 National Geographic Countries**!

---

## 🛠️ Build From Source

Built with **Tauri v2 (Rust)** + **TypeScript** + **React** + **PixiJS v8**.

```bash
# 1. Install frontend dependencies
npm install

# 2. Run browser preview mode
npm run dev

# 3. Run full desktop app (requires Rust toolchain)
npm run tauri dev

# 4. Typecheck & production build
npm run typecheck && npm run build
```

---

<details>
<summary><h2>🇨🇳 中文简介（点击展开）</h2></summary>

### 什么是 WanderDesk（旅行桌面）？

**WanderDesk** 是一款 **100% 静音、零打扰** 的治愈系桌面打字伴游应用（支持 **macOS** 与 **Windows**）。

它以无边框透明画幅安静停靠在屏幕底部，全程默认鼠标穿透、绝不抢占工作焦点。你在任何软件里（写代码、写文档、聊天、回邮件）敲下的每一个字，都会化作旅途步数，带着丢了扫帚的小魔女 **朱妮（Juni）** 与巴掌大的三星堆青铜纵目小精灵 **瞪眼（Goggle）**，一路漫游手绘动画长卷。

### 核心亮点

- **⌨️ 办公打字驱动旅行**：每一行文字都在悄悄推进剧情，从雾霭竹林、古蜀集市、演武场一路走向青铜神树。
- **🔇 100% 静音 & 全局穿透**：零音效、零弹窗，采用漫画感视觉拟声气泡（`CLUNK!`、`BOING!`、`BONNNNNNNNNG!`），办公室/图书馆放心常驻。
- **🌦️ 实时本地天气 & 昼夜同步**：自动同步所在地晴雨雪与昼夜天色，窗外下雨时朱妮会自动撑起小雨伞。
- **🔒 隐私优先（零键盘记录）**：仅统计敲击节奏，**绝不读取、存储或上传**任何输入内容。
- **🔥 桌面趣味互动技能**：工作累了可以直接点开右侧小图标，释放「迷你火球术」或「丢头术」解压一下。
- **🌐 中英双语切换**：随时在菜单栏 / 系统托盘一键切换中文或英文。

### 免费下载

- 👉 **itch.io 免费下载（macOS Apple 公证版 + Windows 安装包）**：https://9thpreacher.itch.io/wanderdesk
- 🎬 **60 秒官方静音预告片（YouTube）**：https://youtu.be/h08JC9rxWpk

### 后续更新路线

- ✅ **第一章 · 古蜀三星堆**（免费，现已开放游玩）
- 🚧 **第二章 · 成都熊猫基地**（即将免费更新）
- 🌍 **第三章起 & 环球之旅**：锦里古街、四姑娘山，以及后续环游 **国家地理排名前十国家** 的桌面长途旅程！

</details>

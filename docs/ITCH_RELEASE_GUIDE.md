# WanderDesk — Chapter I (Sanxingdui) itch.io Release Kit

## 1. Before You Upload (3-Minute Checklist)
1. **Set your itch.io URL**: Update `itchPageUrl` in `src/config/release.ts` to your live `https://<yourname>.itch.io/<project>` URL.
2. **Build both macOS & Windows installers**:
   - **Locally on macOS**: run `npm run tauri build` → grab `src-tauri/target/release/bundle/dmg/*.dmg`.
   - **Cloud dual-OS build (macOS + Windows `.exe`/`.msi`)**: push to GitHub and trigger **Actions → Build Release Installers (macOS + Windows)** (or push tag `v0.1.0`) → download both artifacts from the workflow run!
   - *(Tip: test the Windows `.exe` on a Windows 10/11 PC or cloud desktop once before publishing to verify transparent click-through & global typing counter.)*
3. **itch.io Pricing Setting (Recommended to Measure Willingness to Pay)**:
   - Choose **"$0 or donate" (Pay What You Want)** — players download Chapter I completely free, while supporters can tip \$2 / \$5 / \$10 if they love Juni & Goggle.
   - Enable **Comments** and ask players to click **Follow** for the **free Chapter II (Chengdu Panda Base)** update!

---

## 2. Ready-to-Paste English itch.io Description

### Tagline
> A 100% silent, cozy anime desktop companion story. Every word you type walks a clumsy little witch through Ancient Sanxingdui.

### Description
**Work, write, or code — and let a tiny witch walk across your desktop.**

*WanderDesk* is a **100% silent**, zero-distraction desktop companion adventure inspired by cozy anime travelogues and ancient Shu mythology.

Crash-landed in the starry ruins of **Sanxingdui** with a broken broom and zero cowries in her pocket, **Juni** meets **Goggle** — a dramatic, palm-sized bronze mask spirit who has been stuck in a pit for 3,000 years. Together, they banter through glowing bamboo trails, bargain at a bustling bronze night market, ring a giant champion's mask like a temple bell in the Martial Arena, and uncover an ancient coven pact beneath the **Sacred Bronze Tree**.

### Features in Chapter I (Free!)
- **Typing-Powered Stroll**: Every word you type in *any* app gently walks Juni forward — zero clicking required during story scenes.
- **Live Local Weather Sync**: Connected to real-time weather — sunshine, clouds, wind, falling snow, or sudden rain transform the sky and atmosphere right on your desktop (and Juni even pops open her umbrella when it rains!), paired with a draggable retro glass thermometer HUD.
- **100% Silent & Cozy**: Comic visual popups (`CLUNK!`, `BOING!`, `BONNNNNNNNNG!`, `POP!`) and hand-crafted cinematics with zero audio clutter.
- **Fullscreen & Click-Through Desktop Mode**: Press `Esc` or click the system tray icon anytime to switch between immersive fullscreen and transparent click-through desktop mode.
- **Playful HUD Skills**: Unlock **🔥 Mini Fireball** and **☄️ Head-Toss Art**, and click the icons below the thermometer anytime for a quick laugh.
- **Travel Journal**: Automatically saves every story beat so you can replay your favorite moments anytime.
- **Full Bilingual Support**: Switch between **English** and **中文** with one click.

### 🔒 100% Privacy Promise
We **ONLY** count typing rhythm (`+1`) locally to animate Juni walking.
We **NEVER** read, log, store, or transmit what you type — and copy-paste bursts are automatically ignored.
- **macOS**: To walk while typing in other apps, enable *WanderDesk* in `System Settings → Privacy & Security → Accessibility`.
- **Windows**: Works automatically out of the box.

### 🗺 Roadmap — From Chengdu to the World
- ✅ **Chapter I · Sanxingdui (China)** — Playable now (Free!)
- 🔜 **Chapter II · Chengdu Panda Base** — **Free Update** (Coming Soon — hit **Follow** to get notified!)
- 🔒 **Chapters III–VI · Jinli, Skyline Hotel, Dujiangyan & Mt. Siguniang** — Full Chengdu Pass
- 🌍 **Future World Tour · Top 10 National Geographic Countries** — After completing Chengdu, Juni & Goggle will board flights across **National Geographic's Top 10 iconic travel countries**, bringing each destination's architecture, local legends, seasonal weather, and whimsical encounters right to your desktop!

---

## 3. 中文宣传简介（小红书 / B 站 / 爱发电 / itch 中文段）

**一款 100% 静音的桌面治愈漫步故事：你敲下的每一个字，都会陪小女巫朱妮向前迈出一步。**

迫降在星夜笼罩的**广汉三星堆**，飞行扫帚缩水成小竹枝、兜里一分海贝也没有的小女巫**朱妮**，意外唤醒了在土坑里埋了三千年的巴掌大青铜嘴贫跟宠**「瞪眼」**。从幽深竹林、古蜀青铜夜市，到演武场一发迷你火球敲响大巴铜钟，再到通天青铜神树揭开女巫一族与古蜀的三千年试炼之约——全程零点击自动演绎，陪你安静码字、写代码、摸鱼。

- **实时天气联动系统**：桌面场景与右上角复古玻璃温度计会跟随当地真实天气动态变化——晴朗暖阳、微风、飘雪或下雨（下雨时朱妮还会自动撑起雨伞继续漫步！）。
- **第一章《广汉·三星堆》完全免费开放**（支持 macOS & Windows，中英双语一键切换）
- **第二章《成都·熊猫基地》将作为免费更新上线**，点个关注不错过更新！
- **未来世界环游计划**：走完《成都篇》后，后续将陆续开放**国家地理排名前十的国家**跨国旅途扩展包，陪朱妮与瞪眼飞往世界各地打卡风土人情。
- **100% 隐私承诺**：仅在本地统计打字频率（+1）驱动行走，绝不读取、存储或上传你输入的任何内容。

---

## 4. Recommended 60-Second Trailer / GIF Shot List (for itch.io Cover)
1. **0–8s**: Typing in a code editor / notes app while Juni strolls peacefully along the glowing bamboo trail (`hepan` → `zulin`).
2. **8–18s**: The `CLUNK!` head-drop villager easter egg & Goggle waking up (`BOING!`) on Juni's shoulder.
3. **18–32s**: Bustling Bronze Night Market (`jishi.jpeg`) — Auntie Lo shooing broke Juni away + Standing Statue `"It was a sandwich"` gag.
4. **32–44s**: Martial Arena slow-mo Mini Fireball (`BONNNNNNNNNG!`) & scorched Big Ba handing over 50 cowries.
5. **44–54s**: Sacred Bronze Tree lighting up all 9 sun-birds + First Golden Feather.
6. **54–60s**: Post-credits Head-Toss (`POP!` + `咻——！`) & clicking the top-right HUD skill icons live!

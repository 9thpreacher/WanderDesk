# 第一章结尾过场序列帧（T5.5 → 第二幕·熊猫基地 · 已接入实机抽帧）

本目录已接入《第一章 · 广汉三星堆》结尾「九只太阳神鸟觉醒成金色光冠 → 第一根金羽飘落掌心 → 摘面具道别神树 → 穿过金雾悬浮飞向竹林」的无声实机序列帧：

- 当前帧文件：`outro_0001.jpg` ~ `outro_0111.jpg`（截取自 `video1.mp4` 后半段最优版本 `10.75s ~ 20.0s`，约 `9.25` 秒 @ `12 fps`，`1280×720`，无音轨）。
- 播放机制：`StoryActionLayer` 采用滑动窗口按需流式解码并即时释放已播帧显存，搭配双语起止幕布在 `T5.5` 对白结束后全屏铺满播放，播完自动进入第二幕熊猫基地并开启悬浮飞行。
- 如需重新替换抽帧，请清空旧帧并执行：
  ```bash
  ffmpeg -y -i your_outro_video.mp4 -an -vf "fps=12,scale=1280:720:flags=lanczos" -q:v 3 assets/zone1/video_frames/outro/outro_%04d.jpg
  ```
- 替换完成后重启 `npm run tauri dev`（或重新执行 `npm run build`）使 Vite 资产索引更新。

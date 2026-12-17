# 演武场战斗动画序列帧（T3.4 · 已接入实机抽帧）

本目录已接入《第一章 · 广汉三星堆》演武场决战（大巴登场挥斧 → 朱妮闪避 → 迷你火球术命中 `BONNNNNNNNNG!` → 大巴晕倒 → 朱妮瘫软）的无声实机序列帧：

- 当前帧文件：`arena_0001.jpg` ~ `arena_0240.jpg`（共 240 帧，20.0 秒 @ `12 fps`，`1280×720`，无音轨）。
- 播放机制：`StoryActionLayer` 采用滑动窗口按需流式加载并即时释放已播帧显存，搭配**入战场**与**出战场**双过渡幕布自动衔接剧情。
- 如需重新替换视频抽帧，请清空旧帧并执行：
  ```bash
  ffmpeg -y -i your_arena_video.mp4 -an -vf "fps=12,scale=1280:720:flags=lanczos" -q:v 3 assets/zone1/video_frames/arena/arena_%04d.jpg
  ```
- 替换完成后重启 `npm run tauri dev`（或重新执行 `npm run build`）使 Vite 资产索引更新。

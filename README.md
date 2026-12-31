# 羌塘无人区 · 高原骑行

[在线骑行](https://pantao.ink/changthang/) · [原开源项目](https://github.com/www222fff/changthang-drive)

免费基础版 · [ISC 代码许可](LICENSE) · [素材与授权](ASSETS.md) · [商业使用说明](COMMERCIAL.md)

![从经幡旁出发，沿湖驶向北岸垭口](preview.jpg)

骑上升仕 368G、铃木 GSX-8S、升仕 175V 或春风 450SR，从山坡的风马旗出发，沿右手边的湖岸行驶，穿过垭口的经幡。路面以外的砂石会降低抓地力；入弯前收油，回到车辙后再加速。路线约 2.4 公里，为虚构场景，海拔和距离仅用于游戏。

## 开始骑行

可直接在线玩，也可在本地构建后用支持 WebGL 2 的浏览器打开 `羌塘无人区.html`。离线版无需联网、安装或启动服务器。源码中的 `index.html` 是构建模板，不是游戏入口。

| 操作 | 按键 |
| --- | --- |
| 起点或暂停时切换座驾 | B 或点击车型 |
| 加速 / 刹车、低速后移 | W / S 或 ↑ / ↓ |
| 转向 | A / D 或 ← / → |
| 后刹 / 回到路面或湖岸 | 空格 / R |
| 骑手、跟随视角切换 | C |
| 跟随视角环视 / 调整距离 | 鼠标拖动 / 滚轮 |
| 显示或隐藏仪表 / 全屏 | H / F |
| 声音 / 暂停 | M / P 或 Esc |

### 湖中游泳

向公路右侧的湖面骑行，进入浅水后会减速。水深达到约 0.82 米时，车会浮起并向前漂，镜头转到游泳的骑手身后。

- 用 W / S 前后游，A / D 转向。按 C 或点击水面提示中的箭头对准摩托。手柄用油门和刹车前后游，左摇杆转向，Y / △ 对准车身。
- 游到距车中心约 1.45 米内自动上车。车头会转向近岸，继续加油即可骑回干地。上岸前不会再次落水。
- 水中按 R、手柄 X / □ 或点「回岸」，人和车会一起回到当前路段的湖岸，保留计时。在岸上再按一次可回到公路。

### 手柄

用蓝牙或 USB 连接手柄，点击游戏画面，按一下手柄按键后松开。首次连接或切回游戏时，先让摇杆回中、松开所有按键，再开始驾驶。游戏支持浏览器标准布局（`standard`）以及下方列出的非标准手柄。

| 操作 | Xbox | PlayStation |
| --- | --- | --- |
| 起点或暂停时切换座驾 | B | ○ |
| 转向 / 环视 | 左摇杆 / 右摇杆 | 左摇杆 / 右摇杆 |
| 油门 / 刹车，停稳后低速后移 | RT / LT | R2 / L2 |
| 后刹 | A | × |
| 回到路面 | X | □ |
| 切换视角 | Y | △ |
| 暂停 / 继续 | Menu | Options |
| 隐藏或显示仪表 | View | Create / Share |
| 暂停时继续、到达后再来一程 | A | × |

摇杆和扳机支持按幅度控制，也可以用十字键左右转向、上下加速或制动。浏览器若未放行声音，请点击游戏画面。

**山湾 SHANWAN PS3/PC Gamepad（USB 2563:0575）**：在 Mac Chrome 中，即使浏览器没有给它分配标准布局，也能使用原始轴和按键。左摇杆向前推加速、向后拉刹车或低速后移，左右转向；也可以按 R1 / R2 加速、L1 / L2 制动。右摇杆环视，Start 暂停，Select 显隐仪表。面键按上表的 PlayStation 布局使用。

## 车型与骑行

在起点直接点击车型即可预览。途中按 P 暂停可以换车，保留车速、位置和计时。浏览器允许本地存储时会记住上一次的选择。

| 车型 | 配色 | 发动机与游戏换挡方式 | 轴距 | 前轮 / 后轮 |
| --- | --- | --- | --- | --- |
| [升仕 368G](https://zontessg.com/model/368g/) | 钢琴黑 | 单缸，CVT | 1,560 mm | 110/70-17 / 150/70-14 |
| [铃木 GSX-8S](https://www.globalsuzuki.com/motorcycle/smgs/products/2024gsx-8s/) | 珍珠宇宙蓝 | 并列双缸，模拟六挡自动换挡 | 1,465 mm | 120/70-17 / 180/55-17 |
| [升仕 175V](https://www.tieqiwang.com/models/3034.html) | [星空灰](https://www.ithome.com/0/981/455.htm) | 单缸，CVT | 1,375 mm | 110/70-14 / 130/70-13 |
| [春风 450SR](https://cn.cfmoto.com/400CC/18751.html) | 红白 | 并列双缸，模拟六挡自动换挡 | 1,365 mm | 110/70-17 / 150/60-17 |

![铃木 GSX-8S 与红蚂蚁头盔](gsx8s.jpg)

![星空灰升仕 175V](175v.jpg)

![红白配色春风 450SR](450sr.jpg)

四款车的骑手均采用 [SHOEI Z-8](https://www.shoei.com/products/helmet/fullface/z-8/index.html) 红蚂蚁风格全盔和 Alpinestars 黑白红骑行服。车辆、装备及声效均由代码生成，属于非官方风格化改编。加速和换挡按游戏路线调校，低速后移用于挪车。450SR 为仿赛骑姿，骑行时上身大幅前倾伏在油箱上方。

起步前可以拖动画面环视，起步后镜头自动跟随。骑手视角可看到实时仪表与左右后视镜。车身按车速与转弯角速度向弯内倾斜，停车后骑手放下左脚。

## 修改与验收
使用 Node.js 22 或更高版本。在此目录运行 `npm ci`，再运行 `npm run build` 生成可独立分发的 HTML。`npm test` 需要本机 Chrome，检查驾驶方向和相机、暂停、复位及抵达终点，并在本地留存游戏画面。

运行 `npm run build -- --web` 生成 `dist/`。把其中的 `index.html` 和 `assets/` 一起放入静态站点子目录，入口使用相对路径。

路线以米为单位，`s = -z`，右侧为世界坐标 +X，湖面高度为 0。`route.js` 定义路程和中心线，`terrain.js` 中 `heightAt(x,z)` 是地面高度的统一入口。加长路线时，同时检查地貌覆盖、地标与终点位置、远景接缝及导航里程。车型参数见 `bike.js`，涉水和游泳逻辑见 `drive.js` 与 `lake.js`，共用几何组件见 `bike-parts.js`，GSX-8S、175V 和 450SR 的车身分别在 `suzuki.js`、`zontes175v.js` 和 `cfmoto450sr.js`，骑手在 `rider.js`。车辆、驾驶与声音、相机、仪表分别在 `vehicle.js`、`drive.js`、`main.js` 与 `ui.js`。

## 素材来源
- [Everestpanoram.jpg](https://commons.wikimedia.org/wiki/File:Everestpanoram.jpg)，W. Mason Fuller，公有领域。
- [Kloppenheim 06](https://polyhaven.com/a/kloppenheim_06)，Greg Zaal / Poly Haven，CC0。
- 云层：[Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy)，Poly Haven，CC0。
- 地表：[Dry Ground Rocks](https://polyhaven.com/a/dry_ground_rocks)、[Rocky Trail](https://polyhaven.com/a/rocky_trail)、[Gravelly Sand](https://polyhaven.com/a/gravelly_sand)、[Cliff Side](https://polyhaven.com/a/cliff_side)、[Brown Mud Rocks 01](https://polyhaven.com/a/brown_mud_rocks_01)，Poly Haven，CC0。

远景为照片经选取、拼接和调色后的游戏环境贴图，并非对某一具体地点的测绘还原。构建时直接使用烘焙后的贴图，不需要原始照片。

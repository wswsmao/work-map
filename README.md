# work-map

租房通勤地图：在地图上选一个住处，同时查看两个人来回各自的公交路线和耗时，方便权衡住哪里合适。

## 功能

- 搜索小区或直接在地图上点选位置
- 对每个住处自动查询 4 组路线：每个人的去程和回程分开计算
- 每组路线按耗时从短到长排列，显示步行距离、票价和乘坐线路
- 地图上画出选中方案：蓝色和玫红色区分两个人，深色为去程、浅色为回程；地铁是实线，公交是双线，步行是点线
- 自动记住上次选的住处

## 使用前提

- 一个高德开放平台的 **Web服务** 类型 key，在[高德开放平台控制台](https://console.amap.com/dev/key/app)免费申请
- Chrome 或 Edge 浏览器

## 使用步骤

1. 克隆仓库到本地：

   ```bash
   git clone https://github.com/wswsmao/work-map.git
   ```

2. 配置高德 key 和两个人的上班地，二选一：

   **方式一：写配置文件**

   把 `config.example.js` 复制一份，改名为 `config.local.js`，填入 key、上班地名称、地址和坐标。坐标为经纬度，可在高德开放平台的坐标拾取器中查询。

   **方式二：在页面里填写**

   直接双击 `index.html`，页面会弹出设置面板，填入 key 和两个上班地地址后保存。地址会自动解析成坐标，设置保存在当前浏览器里。

   两种方式都用了时，页面里保存的设置优先于 `config.local.js`。

3. 双击 `index.html`，在 Chrome 或 Edge 中打开。

## 配置项说明

`config.local.js` 的结构如下：

| 字段 | 说明 |
|---|---|
| `amapKey` | 高德 Web服务 类型的 key |
| `city` | 高德城市编码，`021` 为上海，其它城市见高德文档 |
| `workplaces.me` | 第一个人的上班地：`name` 显示名、`label` 地点名、`address` 地址、`location` 经纬度 `[经度, 纬度]` |
| `workplaces.partner` | 第二个人的上班地，字段同上 |

## 注意事项

- `config.local.js` 存放个人 key 和地址，已在 `.gitignore` 中忽略，不会被提交。
- 本工具全部在浏览器中运行，没有后端，不收集任何数据。
- 请勿在有网页安全策略限制外域的内嵌预览面板中打开，地图会加载失败。

## 目录结构

```
index.html            页面入口
css/style.css         样式
js/config.js          配置读取
js/amap-service.js    高德接口封装
js/app.js             页面逻辑
config.example.js     配置模板
docs/requirements.md  需求与验证记录
```

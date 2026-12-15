// 配置模板。复制为 config.local.js 并填入真实值；config.local.js 已被 .gitignore 忽略，不会提交。
// workplaces 是可选的初始上班地，只需填地址，页面打开时会自动解析坐标。
// 在页面上添加、删除或改名后，以页面里保存的列表为准。
window.WORK_MAP_CONFIG = {
  // 高德 Web服务 类型的 key，只用于浏览器直连 restapi.amap.com
  amapKey: "YOUR_AMAP_WEB_SERVICE_KEY",
  // 高德城市编码，021 为上海
  city: "021",
  workplaces: [
    { name: "我", address: "上海市黄浦区人民广场地铁站" },
    { name: "对象", address: "上海市静安区静安寺" },
  ],
};

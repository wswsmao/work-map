// 配置模板。复制为 config.local.js 并填入真实值；config.local.js 已被 .gitignore 忽略，不会提交。
window.WORK_MAP_CONFIG = {
  // 高德 Web服务 类型的 key，只用于浏览器直连 restapi.amap.com
  amapKey: "YOUR_AMAP_WEB_SERVICE_KEY",
  // 高德城市编码，021 为上海
  city: "021",
  workplaces: {
    me: {
      name: "我",
      label: "人民广场地铁站",
      address: "上海市黄浦区人民广场地铁站",
      location: [121.459702, 31.159720],
    },
    partner: {
      name: "对象",
      label: "静安寺",
      address: "上海市静安区静安寺",
      location: [121.445419, 31.188217],
    },
  },
};

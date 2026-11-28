/* 电视台后台 · 安装入口用的极简 service worker
 * 刻意不做任何缓存：所有请求原样走网络，避免部署新版本后手机上仍显示旧页面。
 * 存在的唯一目的是让浏览器认为本页可安装（安卓 Chrome 需要有 SW 才给安装入口）。
 */
self.addEventListener('install', function (e) {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (e) {
  /* 不调用 respondWith，请求按浏览器默认行为走网络，无缓存、无离线。 */
});

const businessFiles = /^apps\/backend\/src\/(?!realtime\/)(?!main\.ts$)(?!.*(?:\.module|\.controller|-realtime-publisher\.service|\.test)\.ts$).*\.ts$/;

export const moduleBoundaryRules = [
  {
    name: '上传业务写入不得反向依赖上传编排服务',
    from: /^apps\/backend\/src\/(?:album|drive|subscriptions|files)\/.*-upload\.ts$/,
    disallow: /^apps\/backend\/src\/uploads\/uploads\.service\.ts$/,
  },
  { name: '前端数据与缓存不能依赖界面或工作区状态', from: /^apps\/frontend-react\/src\/lib\//, disallow: /^apps\/frontend-react\/src\/(?:components|store|auth|hooks)\// },
  { name: '共享包不能依赖具体应用实现', from: /^packages\//, disallow: /^apps\// },
  { name: '业务模块通过窄接口发布实时事件', from: businessFiles, disallow: /^apps\/backend\/src\/realtime\/realtime\.service\.ts$/ },
  { name: '业务模块不能调用 HTTP controller', from: businessFiles, disallow: /\.controller\.ts$/ },
  {
    name: '迁移期 Category 服务不得被新的业务模块引用',
    from: /^apps\/backend\/src\/(?!groups\/)(?!.*\.test\.ts$).*\.ts$/,
    disallow: /^apps\/backend\/src\/groups\/group-category\.service\.ts$/,
  },
];

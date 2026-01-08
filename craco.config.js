module.exports = {
  webpack: {
    configure: (webpackConfig) => {
      // 添加 fallback 配置来解决 Node.js 核心模块问题
      webpackConfig.resolve.fallback = {
        ...webpackConfig.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };

      return webpackConfig;
    },
  },
};

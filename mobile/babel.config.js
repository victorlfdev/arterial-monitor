module.exports = function (api) {
  const isTest = api.env('test');
  return {
    presets: ['expo'],
    plugins: [
      ...(isTest ? ['dynamic-import-node'] : []),
      'react-native-reanimated/plugin',
    ],
  };
};

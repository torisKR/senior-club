// Firebase Analytics is Android-only at the first iOS launch. In addition to
// hiding analytics controls, leave Firebase out of the iOS native dependency graph.
module.exports = {
  dependencies: {
    '@react-native-firebase/app': { platforms: { ios: null } },
    '@react-native-firebase/analytics': { platforms: { ios: null } },
  },
};

import {AppRegistry, Image} from 'react-native';
import {PluginManager} from 'sn-plugin-lib';
import App from './App';
AppRegistry.registerComponent('InkSearch', () => App);
PluginManager.init();
PluginManager.registerButton(1, ['NOTE'], {
  id: 4101, name: 'InkSearch',
  icon: Image.resolveAssetSource(require('./assets/inksearch.png')).uri,
  showType: 1,
});

import { BasePage } from './base-page.js';
import { buildProfile, readFalconEnv } from './services/device_profile.js';

const bootProfile = buildProfile({ env: readFalconEnv() });
const DESIGN_WIDTH = bootProfile.cfg.width;

class App extends $falcon.App {
  constructor() {
    super();
  }

  onLaunch(options) {
    super.onLaunch(options);
    this.setViewPort(DESIGN_WIDTH);
    $falcon.useDefaultBasePageClass(BasePage);
  }

  onShow() {
    super.onShow();
  }

  onHide() {
    super.onHide();
    if (typeof globalThis !== 'undefined' && typeof globalThis.__kazumiOnHide === 'function') {
      try { globalThis.__kazumiOnHide(); } catch (e) { /* 忽略 */ }
    }
  }

  onDestroy() {
    super.onDestroy();
  }
}

export default App;

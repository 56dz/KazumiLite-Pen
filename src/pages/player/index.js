import PlayerComponent from './index.vue';
import { BasePage } from '../../base-page.js';

class PagePlayer extends BasePage {
  constructor() {
    super();
  }

  onLoad(options) {
    super.onLoad(options);
    this.setRootComponent(PlayerComponent);
  }

  onNewOptions(options) {
    super.onNewOptions(options);
    if (this.$root && typeof this.$root.loadFromOptions === 'function') {
      this.$root.loadFromOptions(options);
    }
  }
}

export default PagePlayer;

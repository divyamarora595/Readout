import { withGuidepup } from '@guidepup/playwright';
import config from './playwright.config.ts';

// Real screen readers need a visible browser and run one test at a time.
export default withGuidepup({
  ...config,
  testMatch: 'speech.ts',
  timeout: 240_000,
  use: { ...config.use, channel: undefined },
});

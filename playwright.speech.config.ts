import { withGuidepup } from '@guidepup/playwright';
import config from './playwright.config.ts';

// Real screen readers need a visible browser and run one test at a time.
export default withGuidepup({
  ...config,
  testMatch: 'speech.ts',
  timeout: 20 * 60_000, // all recordings in one test, at speaking speed
  use: { ...config.use, channel: undefined },
});

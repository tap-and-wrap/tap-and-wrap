import {test} from '@playwright/test';
import {restartScenario} from './checkout-restart-fixture.js';
test('guest changed issued amount restarts safely',({page,context})=>restartScenario({page,context},false));

test('new storefront recovers a genuine legacy transfer without issuing another', ({ page, context }) => restartScenario({ page, context }, false, { manualRecovery: true }));

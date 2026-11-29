/**
 * Prints a new pair of VAPID keys for phone notifications. Run once, put the lines in
 * .env (or the host's environment), and keep the private key secret. Changing the keys
 * later means everyone has to turn notifications on again.
 *
 *   npm run push:keys
 */
import { generateVapidKeys } from "../src/lib/push";

const { publicKey, privateKey } = generateVapidKeys();
console.log(`VAPID_PUBLIC_KEY="${publicKey}"`);
console.log(`VAPID_PRIVATE_KEY="${privateKey}"`);
console.log(`VAPID_SUBJECT="mailto:you@example.com"   # who push services can contact`);
console.log(`CRON_SECRET="${crypto.randomUUID()}"   # for /api/cron/push`);

// Runs the app over HTTPS so other devices on your home Wi-Fi (a housemate's, say) can use it.
//   npm run build && npm run cert && npm run serve:lan
// Listens on all network interfaces (default port 3443). Stop it with Ctrl+C. Your Mac must stay awake.
import { createServer } from 'node:https';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import next from 'next';

const certDir = process.env.CERT_DIR ?? resolve(process.cwd(), 'data', 'certs');
const keyFile = resolve(certDir, 'server.key');
const certFile = resolve(certDir, 'server.pem');
if (!existsSync(keyFile) || !existsSync(certFile)) {
  console.error(`No certificate found in ${certDir}. Run:  npm run cert`);
  process.exit(1);
}
if (!existsSync(resolve(process.cwd(), '.next', 'BUILD_ID'))) {
  console.error('The app is not built yet. Run:  npm run build');
  process.exit(1);
}

const port = Number(process.env.PORT ?? 3443);
const host = process.env.HOST ?? '0.0.0.0';
process.env.BUDGET_HTTPS = '1'; // the login cookie is then only ever sent over HTTPS
// Anyone on the Wi-Fi can reach this server, so every profile needs a password here (a one-click profile would let them in).
process.env.BUDGIE_REQUIRE_PASSWORD ??= '1';

const app = next({ dev: false, hostname: host, port });
await app.prepare();
const handle = app.getRequestHandler();

createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (req, res) => handle(req, res)).listen(port, host, () => {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Budget is running over HTTPS on port ${port}.`);
  console.log('Open it from this computer or from a device on the same Wi-Fi:');
  console.log(`  https://localhost:${port}`);
  for (const ip of ips) console.log(`  https://${ip}:${port}`);
  console.log('Press Ctrl+C to stop. Each person logs in with their own password.');
});

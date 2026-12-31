import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
const webDir = join(__dirname, 'web');

const app = createApp({
  webDir: existsSync(webDir) ? webDir : undefined,
  maxRooms: Number(process.env.MAX_ROOMS ?? 500),
});
app.http.listen(port, () => console.log(`Tombala hazır: http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

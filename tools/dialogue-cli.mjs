// Writes new dialogue for a solar system:  npm run dialogue -- first-light --theme "a lost letter" --story
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { runnerImport } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { theme: { type: 'string' }, story: { type: 'boolean', default: false } } });
const load = async (path) => (await runnerImport(path)).module;
const [{ FILES, loadSystems }, { writeDialogue }] = await Promise.all([load('/src/data/systems.ts'), load('/tools/dialogue.ts')]);

const found = FILES.find((f) => f.system.id === positionals[0]);
if (!found) {
  console.error(`Which system? One of: ${FILES.map((f) => f.system.id).join(', ')}`);
  process.exit(1);
}
try {
  const file = await writeDialogue(new Anthropic(), {
    ...found, others: loadSystems().filter((s) => s.id !== found.system.id), theme: values.theme, newStory: values.story,
  }, console.log);
  const path = `src/data/dialogue/${file.system}.json`;
  await writeFile(path, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Theme: ${file.theme}\nSaved to ${path}. Read it before you share it: git diff ${path}`);
} catch (error) {
  console.error(error instanceof Anthropic.AuthenticationError || /auth|api.?key|credential/i.test(String(error?.message))
    ? 'You are not signed in to the Claude API. Run `ant auth login`, or set ANTHROPIC_API_KEY. The README says how.' : error?.message ?? error);
  process.exit(1);
}

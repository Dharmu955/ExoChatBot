import { spawn } from 'node:child_process';

type OllamaTags = {
  models?: Array<{ name?: string; model?: string }>;
};

const STARTUP_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 1_000;

function getOllamaHost(): string {
  return (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

async function readTags(host: string): Promise<OllamaTags> {
  const response = await fetch(`${host}/api/tags`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status} from ${host}/api/tags`);
  }
  return await response.json() as OllamaTags;
}

async function probeOllama(host: string): Promise<OllamaTags | undefined> {
  try {
    return await readTags(host);
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException && error.name === 'TimeoutError')
    ) {
      return undefined;
    }
    throw error;
  }
}

function isLocalHost(host: string): boolean {
  const { hostname } = new URL(host);
  return ['localhost', '127.0.0.1', '::1'].includes(hostname);
}

async function startOllama(host: string): Promise<OllamaTags> {
  const child = spawn('ollama', ['serve'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env,
  });
  let spawnError: Error | undefined;
  child.once('error', (error) => {
    spawnError = error;
  });

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  let lastError: unknown;

  while (Date.now() < deadline) {
    if (spawnError) {
      throw new Error(
        'Could not start Ollama. Install it and ensure the ollama command is on PATH.',
        { cause: spawnError },
      );
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `ollama serve exited before ${host} became ready (code ${child.exitCode ?? 'none'}, signal ${child.signalCode ?? 'none'}).`,
      );
    }

    try {
      const tags = await probeOllama(host);
      if (tags) {
        child.unref();
        console.log(`Started Ollama server at ${host}.`);
        return tags;
      }
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  child.kill();
  throw new Error(
    `Ollama did not become ready at ${host} within ${STARTUP_TIMEOUT_MS / 1000} seconds.`,
    { cause: lastError },
  );
}

export async function ensureOllamaReady(): Promise<void> {
  const host = getOllamaHost();
  new URL(host);

  let tags = await probeOllama(host);
  if (!tags) {
    if (!isLocalHost(host)) {
      throw new Error(
        `Ollama is not reachable at ${host}. Automatic startup is only supported for a local Ollama server.`,
      );
    }
    tags = await startOllama(host);
  } else {
    console.log(`Ollama is already running at ${host}.`);
  }

  const model = process.env.OLLAMA_MODEL || 'llama3.2:latest';
  const installedModels = new Set(
    (tags.models ?? []).flatMap(({ name, model: modelName }) =>
      [name, modelName].filter((value): value is string => Boolean(value)),
    ),
  );
  if (!installedModels.has(model)) {
    throw new Error(
      `Ollama model "${model}" is not installed. Run "ollama pull ${model}" once, then rerun the judge.`,
    );
  }

  console.log(`Ollama model ready: ${model}.`);
}

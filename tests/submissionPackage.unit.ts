import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function main(): Promise<void> {
  if (process.platform !== 'win32') {
    console.log('Submission archive checks require Windows PowerShell; skipped.');
    return;
  }

  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'exo-submission-test-'));
  const sourceRoot = path.join(temporaryRoot, 'source');
  const archivePath = path.join(temporaryRoot, 'submission.zip');
  const addFixtureFile = async (relativePath: string): Promise<void> => {
    const filePath = path.join(sourceRoot, relativePath);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, 'synthetic fixture only', 'utf8');
  };

  try {
    const fixtureFiles = [
      'README.md',
      '.env.example',
      'tests/checks.unit.ts',
      'runs/TC-001__1.json',
      'tests/.env',
      'tests/.env.local',
      'tests/auth.json',
      'tests/session-storage.json',
      'tests/.wa-session/session.json',
      'tests/node_modules/example/index.js',
      'tests/test-results/result.txt',
      'tests/playwright-report/index.html',
      'tests/.git/config',
      'runs/message-budget.json',
      'runs/message-budget.json.lock',
    ];
    await Promise.all(fixtureFiles.map(addFixtureFile));

    const scriptPath = path.resolve(__dirname, '../scripts/create-submission.ps1');
    const createArchive = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-SourceRoot',
        sourceRoot,
        '-OutputPath',
        archivePath,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(
      createArchive.status,
      0,
      `Submission archive creation failed: ${createArchive.stderr || createArchive.stdout}`,
    );

    const quotedArchivePath = archivePath.replace(/'/g, "''");
    const listEntries = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -AssemblyName System.IO.Compression.FileSystem; $archive = [System.IO.Compression.ZipFile]::OpenRead('${quotedArchivePath}'); try { $entries = @($archive.Entries | ForEach-Object { $_.FullName }); ConvertTo-Json -InputObject $entries -Compress } finally { $archive.Dispose() }`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(
      listEntries.status,
      0,
      `Could not inspect submission archive: ${listEntries.stderr || listEntries.stdout}`,
    );
    const archiveEntries = JSON.parse(listEntries.stdout.trim()) as string[];

    for (const includedPath of [
      'README.md',
      '.env.example',
      'tests/checks.unit.ts',
      'runs/TC-001__1.json',
    ]) {
      assert.ok(
        archiveEntries.includes(includedPath),
        `Expected ${includedPath} in the archive; found: ${archiveEntries.join(', ')}`,
      );
    }

    for (const excludedPath of [
      'tests/.env',
      'tests/.env.local',
      'tests/auth.json',
      'tests/session-storage.json',
      'tests/.wa-session/session.json',
      'tests/node_modules/example/index.js',
      'tests/test-results/result.txt',
      'tests/playwright-report/index.html',
      'tests/.git/config',
      'runs/message-budget.json',
      'runs/message-budget.json.lock',
    ]) {
      assert.ok(!archiveEntries.includes(excludedPath), `Unexpected ${excludedPath} in the archive.`);
    }

    console.log('Submission archive safety checks passed.');
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

void main();

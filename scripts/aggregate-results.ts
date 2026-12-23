import fs from 'node:fs';
import path from 'node:path';
import { aggregateSavedRuns } from '../utils/resultAggregator';

const summary = aggregateSavedRuns();
const outputDirectory = path.join(process.cwd(), 'reports');
const outputPath = path.join(outputDirectory, 'result_summary.json');

fs.mkdirSync(outputDirectory, { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2));
console.log(
  `Aggregated ${summary.total_runs} transcript(s): ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.warn} WARN, ${summary.inconclusive} INCONCLUSIVE. Saved ${outputPath}.`,
);

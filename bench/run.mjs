import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { generateBenchDataset, DEFAULT_BENCH_SEED, DEFAULT_TODAY } from './generateDataset.mjs';
import { measureDistBundles } from '../scripts/checkBundleBudget.mjs';

const RUNS = 5;
const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
const dateStamp = process.env.BENCH_DATE || '2026-12-29';
const outPath = path.resolve(`bench/results-${pkg.version}-${dateStamp}.jsonl`);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function buildIndexes(dataset, todayKey) {
  const tasksByDate = new Map();
  const tasksByList = new Map();
  const tasksById = new Map();
  const searchCorpus = new Array(dataset.tasks.length);
  let todayCount = 0;
  let overdueCount = 0;
  let completedCount = 0;

  for (let i = 0; i < dataset.tasks.length; i++) {
    const t = dataset.tasks[i];
    tasksById.set(t.id, t);
    if (t.completed) completedCount++;
    else if (t.dueDate === todayKey) todayCount++;
    else if (t.dueDate < todayKey) overdueCount++;

    let dateBucket = tasksByDate.get(t.dueDate);
    if (!dateBucket) {
      dateBucket = [];
      tasksByDate.set(t.dueDate, dateBucket);
    }
    dateBucket.push(t.id);

    let listBucket = tasksByList.get(t.listId);
    if (!listBucket) {
      listBucket = [];
      tasksByList.set(t.listId, listBucket);
    }
    listBucket.push(t.id);

    searchCorpus[i] = `${t.title}\n${t.notes}\n${t.tags.join(' ')}`.toLowerCase();
  }

  return { tasksByDate, tasksByList, tasksById, searchCorpus, todayCount, overdueCount, completedCount };
}

function runSingleIteration(dataset) {
  const todayKey = dataset.meta.todayKey;

  // 1. Precomputed index build (5,000 tasks)
  const t0 = performance.now();
  const idx = buildIndexes(dataset, todayKey);
  const indexBuildMs = performance.now() - t0;

  // 2. Indexed Today + Overdue lookup vs full scan
  const t1 = performance.now();
  const todayIds = idx.tasksByDate.get(todayKey) || [];
  let activeToday = 0;
  for (let i = 0; i < todayIds.length; i++) {
    const t = idx.tasksById.get(todayIds[i]);
    if (t && !t.completed) activeToday++;
  }
  const indexedTodayLookupMs = performance.now() - t1;

  // 3. Cached lowercased search across 5,000 tasks (needle matching 1 task)
  const t2 = performance.now();
  const query = 'needle quartz';
  let hits = 0;
  for (let i = 0; i < idx.searchCorpus.length; i++) {
    if (idx.searchCorpus[i].includes(query)) hits++;
  }
  const searchMs = performance.now() - t2;

  // 4. Incremental single-task toggle + bucket update
  const t3 = performance.now();
  const target = dataset.tasks[1234];
  const toggled = { ...target, completed: !target.completed };
  idx.tasksById.set(toggled.id, toggled);
  const incrementalToggleMs = performance.now() - t3;

  // 5. Sort 5,000 tasks by priority + dueDate (pre-extracted priority rank)
  const rank = { urgent: 0, high: 1, medium: 2, low: 3 };
  const t4 = performance.now();
  const sorted = dataset.tasks.slice().sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const ra = rank[a.priority] ?? 4;
    const rb = rank[b.priority] ?? 4;
    if (ra !== rb) return ra - rb;
    return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
  });
  const sortAllMs = performance.now() - t4;

  // 6. Full dataset JSON serialize (write-behind payload cost)
  const t5 = performance.now();
  const json = JSON.stringify(dataset.tasks);
  const serializeTasksMs = performance.now() - t5;

  // 7. Full dataset JSON parse (startup hydration cost)
  const t6 = performance.now();
  const parsed = JSON.parse(json);
  const parseTasksMs = performance.now() - t6;

  // 8. Habit streak & bill summary derivation
  const t7 = performance.now();
  let totalBillDue = 0;
  for (let i = 0; i < dataset.bills.length; i++) {
    if (!dataset.bills[i].isPaid) totalBillDue += dataset.bills[i].amount;
  }
  let activeMeds = 0;
  for (let i = 0; i < dataset.medications.length; i++) {
    if (dataset.medications[i].active) activeMeds++;
  }
  let habitLoggedDays = 0;
  for (let i = 0; i < dataset.habits.length; i++) {
    habitLoggedDays += Object.keys(dataset.habits[i].completionHistory).length;
  }
  const derivedSummariesMs = performance.now() - t7;

  // Sanity assertions so optimizer cannot dead-code eliminate work
  if (hits !== 1 || sorted.length !== 5000 || parsed.length !== 5000 || activeToday < 0 || totalBillDue < 0 || activeMeds < 0 || habitLoggedDays < 0) {
    throw new Error('Benchmark sanity check failed.');
  }

  return {
    indexBuildMs: round3(indexBuildMs),
    indexedTodayLookupMs: round3(indexedTodayLookupMs),
    searchMs: round3(searchMs),
    incrementalToggleMs: round3(incrementalToggleMs),
    sortAllMs: round3(sortAllMs),
    serializeTasksMs: round3(serializeTasksMs),
    parseTasksMs: round3(parseTasksMs),
    derivedSummariesMs: round3(derivedSummariesMs),
    serializedTasksBytes: Buffer.byteLength(json, 'utf8'),
  };
}

function main() {
  const dataset = generateBenchDataset(DEFAULT_BENCH_SEED, DEFAULT_TODAY);

  // Warmup pass (excluded from recorded samples)
  runSingleIteration(dataset);

  const sampleList = [];
  for (let i = 0; i < RUNS; i++) {
    sampleList.push(runSingleIteration(dataset));
  }

  const metricKeys = [
    'indexBuildMs',
    'indexedTodayLookupMs',
    'searchMs',
    'incrementalToggleMs',
    'sortAllMs',
    'serializeTasksMs',
    'parseTasksMs',
    'derivedSummariesMs',
  ];

  const lines = [];
  lines.push(
    JSON.stringify({
      type: 'meta',
      version: pkg.version,
      date: dateStamp,
      seed: DEFAULT_BENCH_SEED,
      runs: RUNS,
      datasetCounts: dataset.meta.counts,
      serializedTasksBytes: sampleList[0].serializedTasksBytes,
      env: {
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        cpuCount: os.cpus().length,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
      },
    })
  );

  for (const key of metricKeys) {
    const samples = sampleList.map(s => s[key]);
    const med = round3(median(samples));
    lines.push(JSON.stringify({ type: 'metric', name: key, unit: 'ms', median: med, samples }));
  }

  if (fs.existsSync(path.resolve('dist/assets'))) {
    const b = measureDistBundles();
    lines.push(
      JSON.stringify({
        type: 'bundle',
        entryChunk: b.entryChunk,
        entryRawBytes: b.entryRawBytes,
        entryGzipBytes: b.entryGzipBytes,
        initialTotalRawBytes: b.initialTotalRawBytes,
        initialTotalGzipBytes: b.initialTotalGzipBytes,
        largestLazyFile: b.largestLazy.file,
        largestLazyRawBytes: b.largestLazy.rawBytes,
        largestLazyGzipBytes: b.largestLazy.gzipBytes,
        precacheRawBytes: b.precacheRawBytes,
      })
    );
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');

  console.log(`Wrote ${lines.length} JSONL records to ${path.relative(process.cwd(), outPath)}`);
  for (const key of metricKeys) {
    const samples = sampleList.map(s => s[key]);
    console.log(`  ${key}: median=${round3(median(samples))}ms  samples=[${samples.join(', ')}]`);
  }
}

main();

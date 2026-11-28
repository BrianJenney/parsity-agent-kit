import "dotenv/config";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Retell from "retell-sdk";
import { agentSettings } from "./agent.js";
import { retellScenarios, type DocsMock, type RetellScenario } from "./scenarios.js";

type ScenarioResult = { name: string; status: string; pass: boolean; explanation: string };

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const onlyIndex = args.indexOf("--only");
const only = onlyIndex === -1 ? undefined : args[onlyIndex + 1];
const requiredPassRate = Number(process.env.EVAL_PASS_RATE ?? 0.8);
const resultsDir = "evals-results";
const pollEveryMs = 5000;
const giveUpAfterMs = 15 * 60 * 1000;

const noDocsFound: DocsMock = { found: false, instruction: "Nothing in the docs answers this. Don't guess. Offer a callback." };

function toolMocks(scenario: RetellScenario) {
  return [
    { tool_name: "search_docs", input_match_rule: { type: "any" as const }, output: JSON.stringify(scenario.docs ?? noDocsFound) },
    { tool_name: "take_message", input_match_rule: { type: "any" as const }, output: JSON.stringify({ saved: true }) },
  ];
}

function selectedScenarios() {
  const picked = retellScenarios.filter((s) => !only || s.name === only);
  if (picked.length === 0) throw new Error(`No scenario named "${only}". Names live in src/voice/scenarios.ts.`);
  const duplicate = picked.find((s, i) => picked.findIndex((t) => t.name === s.name) !== i);
  if (duplicate) throw new Error(`Two scenarios are named "${duplicate.name}". Names must be unique: they're how runs match definitions.`);
  return picked;
}

function printPlan(scenarios: RetellScenario[]) {
  for (const s of scenarios) {
    console.log(`\n${s.name}`);
    console.log(`  caller: ${s.caller}`);
    console.log(`  search_docs returns: ${s.docs ? (s.docs.found ? s.docs.passages.map((p) => p.section).join(", ") : "nothing found") : "nothing found (default)"}`);
    s.metrics.forEach((m) => console.log(`  judge checks: ${m}`));
  }
}

async function deployedLlmId(retell: Retell) {
  const agents = (await retell.agent.list()).items ?? [];
  const agent = agents.find((a) => a.agent_name === agentSettings.agent_name);
  if (!agent) throw new Error(`No Retell agent named "${agentSettings.agent_name}". Run npm run voice:deploy first.`);
  const engine = (await retell.agent.retrieve(agent.agent_id)).response_engine;
  if (engine.type !== "retell-llm") throw new Error(`"${agentSettings.agent_name}" isn't a Retell LLM agent, so these tests can't run against it.`);
  return engine.llm_id;
}

async function existingDefinitions(retell: Retell, llmId: string) {
  const byName = new Map<string, string>();
  let pagination_key: string | undefined;
  do {
    const page = await retell.tests.listTestCaseDefinitions({ type: "retell-llm", llm_id: llmId, limit: 100, pagination_key });
    page.items.forEach((d) => byName.set(d.name, d.test_case_definition_id));
    pagination_key = page.has_more ? page.pagination_key : undefined;
  } while (pagination_key);
  return byName;
}

async function syncDefinitions(retell: Retell, llmId: string, scenarios: RetellScenario[]) {
  const existing = await existingDefinitions(retell, llmId);
  const response_engine = { type: "retell-llm" as const, llm_id: llmId };
  const ids: string[] = [];
  for (const s of scenarios) {
    const definition = { name: s.name, user_prompt: s.caller, metrics: s.metrics, tool_mocks: toolMocks(s), response_engine };
    const id = existing.get(s.name);
    const saved = id
      ? await retell.tests.updateTestCaseDefinition(id, definition)
      : await retell.tests.createTestCaseDefinition(definition);
    console.log(`${id ? "updated" : "created"}  ${s.name}`);
    ids.push(saved.test_case_definition_id);
  }
  return ids;
}

async function waitForBatch(retell: Retell, batchId: string) {
  const started = Date.now();
  for (;;) {
    const batch = await retell.tests.getBatchTest(batchId);
    if (batch.status === "complete") return batch;
    if (Date.now() - started > giveUpAfterMs) throw new Error(`Batch ${batchId} still running after 15 minutes. Check it in the Retell dashboard.`);
    console.log(`  running: ${batch.pass_count + batch.fail_count + batch.error_count}/${batch.total_count} done`);
    await new Promise((resolve) => setTimeout(resolve, pollEveryMs));
  }
}

async function batchResults(retell: Retell, batchId: string) {
  const results: ScenarioResult[] = [];
  let pagination_key: string | undefined;
  do {
    const page = await retell.tests.listTestRuns(batchId, { limit: 100, pagination_key });
    for (const run of page.items) {
      results.push({
        name: run.test_case_definition_snapshot.name,
        status: run.status,
        pass: run.status === "pass",
        explanation: run.result_explanation ?? "",
      });
    }
    pagination_key = page.has_more ? page.pagination_key : undefined;
  } while (pagination_key);
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

function previousRun(): { results: ScenarioResult[] } | null {
  if (!existsSync(resultsDir)) return null;
  const files = readdirSync(resultsDir).filter((f) => f.startsWith("retell-")).sort();
  return files.length ? JSON.parse(readFileSync(join(resultsDir, files[files.length - 1]), "utf8")) : null;
}

function report(results: ScenarioResult[], batchId: string) {
  for (const r of results) {
    console.log(`${r.pass ? "PASS" : r.status.toUpperCase()}  ${r.name}`);
    if (!r.pass && r.explanation) console.log(`      ${r.explanation}`);
  }

  const passed = results.filter((r) => r.pass).length;
  const rate = results.length ? passed / results.length : 0;
  console.log(`\n${passed}/${results.length} passed (${Math.round(rate * 100)}%), need ${Math.round(requiredPassRate * 100)}%`);

  const previous = previousRun();
  if (previous) {
    const before = new Map(previous.results.map((r) => [r.name, r.pass]));
    const regressions = results.filter((r) => before.get(r.name) === true && !r.pass).map((r) => r.name);
    const fixed = results.filter((r) => before.get(r.name) === false && r.pass).map((r) => r.name);
    if (regressions.length) console.log(`Regressions since last run: ${regressions.join(", ")}`);
    if (fixed.length) console.log(`Fixed since last run: ${fixed.join(", ")}`);
  }

  mkdirSync(resultsDir, { recursive: true });
  const file = join(resultsDir, `retell-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ suite: "retell", batchId, passRate: rate, results }, null, 2));
  console.log(`Saved ${file}`);
  return rate;
}

const scenarios = selectedScenarios();

if (dryRun) {
  console.log(`${scenarios.length} scenario(s). Dry run: nothing is sent to Retell.`);
  printPlan(scenarios);
  process.exit(0);
}

if (!process.env.RETELL_API_KEY) throw new Error("Missing RETELL_API_KEY in .env. See VOICE.md.");
const retell = new Retell({ apiKey: process.env.RETELL_API_KEY });

const llmId = await deployedLlmId(retell);
console.log(`Testing the live prompt and tools of "${agentSettings.agent_name}" (llm ${llmId})\n`);
const definitionIds = await syncDefinitions(retell, llmId, scenarios);

const batch = await retell.tests.createBatchTest({
  response_engine: { type: "retell-llm", llm_id: llmId },
  test_case_definition_ids: definitionIds,
});
console.log(`\nBatch ${batch.test_case_batch_job_id} started. Retell simulates each caller, then a judge scores the transcript.`);
await waitForBatch(retell, batch.test_case_batch_job_id);

const rate = report(await batchResults(retell, batch.test_case_batch_job_id), batch.test_case_batch_job_id);
process.exit(rate >= requiredPassRate ? 0 : 1);
